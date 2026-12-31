// The `technas` command: host the code of your bot from a terminal.
//
//   technas guide                            # everything, offline: steps, classes, commands, limits, errors
//   technas init my_bot                      # technas.json and a bot written with objects (never replaces a file)
//   technas run my_bot --message "42"        # play it on this machine: no key, nothing sent
//   technas run my_bot --call-speech "Où est ma commande ?"       # one turn of a voice call
//   technas run my_bot --call-keys 1234                           # the caller presses keys: 1234, then #
//   technas run my_bot --due '{"job": "a1"}'                      # a reminder asked with ctx.later is due
//   technas run my_bot --callback '{"ok": true}' --data '{"job": "a1"}'  # your server calls the address of ctx.callback
//   technas run my_bot --schedule morning                         # a scheduled task (bot.onSchedule) runs now
//   technas run my_bot --tool-call rembourser --arg montant=150   # the AI is about to call a tool
//   technas run my_bot --media ./photo.jpg --message "Ma facture" # a person sends a file, with its caption
//   technas run my_bot --message "Oui" --reply-to wamid.1         # a person answers one message in particular
//   technas run my_bot --location 6.13,1.22                       # a person shares a place
//   technas chat my_bot                      # talk to it on this machine, live
//   technas check my_bot                     # everything deploy checks, nothing sent
//   technas deploy my_bot                    # a new version in service
//   technas secrets set my_bot CLE_API       # the value is read on standard input, never an argument
//   technas settings set my_bot images couleur   # a setting of the bot (ctx.settings), changed without deploying
//   technas profile export +22890000000      # what each bot keeps of one person (ctx.profile); erase forgets it
//   technas invoke my_bot --message "42"     # run the hosted version once, as WhatsApp would
//   technas logs my_bot -n 20                # --follow keeps watching
//   technas rollback my_bot
//   technas handoffs                         # who is with your team after a hand-off
//   technas phone                            # the phone numbers your bot answers calls on
//   technas handback +22890000001            # the bot answers that person again (--all: everyone)
//   technas init my_api --web                # a web app instead of a bot: a request comes in, JSON goes out
//   technas run my_api --web                 # serve it on this machine (--port 8787), one line per request
//   technas invoke my_api --get /api/tarifs  # play a request on the hosted version (--post PATH --data '{…}')
//
//   technas login 4821-7391-0264             # once per machine: the line shown in the Console (Developers › Keys)
//   technas logout                           # revoke the key of this machine and forget it
//
// The secret comes from TECHNAS_SECRET when it is set (a CI, a server), else from the key kept by
// `technas login` (~/.technas/credentials.json, readable by you alone). --json prints data, for a program.
// What is drawn on a terminal (colours, steps, conversations, questions) lives in tui.js, with its rules.
// Exit code: 0 when it worked, 1 on an error, 2 on a wrong command line. Neither your Technas secret
// nor the value of a function secret is ever printed.
import { Duration, Track, localStream } from "./bot.mjs";
import { CALLBACK_EVENT, DUE_EVENT, HandoffBy, LOCAL_DIRECTORY, MANIFEST, RUNTIMES, VERSION, WEB_EVENT, WEB_PORT, TechnasError, afterReplyEvent, beforeReplyEvent, callCameraEvent, callEndEvent, callInterruptedEvent, callStreamEvent, callMicrophoneEvent, callKeysEvent, callVideoEvent, callSpeechEvent, callStartEvent, check,
  ChannelLinkResult, LINK_CHANNELS, callbackEvent, channelConnectedEvent, createTechnasFunctions, dueEvent, scheduleEvent, statusEvent, mediaFromFile, mediaFromUrl, messageEvent, qrText, readManifest, run, serve, toolCallEvent, toolEvent, trackName, unknownEvent, webEvent } from "./functions.js";
import { GUIDE, commandHelp, guideText, remedy } from "./guide.js";
import * as login from "./login.js";
import { NumberMode, PhoneError, createTechnasPhone } from "./phone.js";
import * as tui from "./tui.js";
import { match as matchTyped } from "./typed_choice.js";
import { fallbacks as channelFallbacks } from "./channels.js";
import { installSpec, notice, upgrade } from "./update.js";

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const NAME_RULE = "a lowercase letter, then 1 to 31 lowercase letters, digits or underscores";
const ENTRIES = { node: "bot.mjs", python: "bot.py", "node web": "web.mjs" };
/** The name of a web app, when the folder gives none. */
const WEB_NAME = "my_api";
/** The name of the bot of the complete model, when none is given. */
const COMPLETE_NAME = "mon_bot_exhaustif";
// What `init` writes, by runtime and by model: [template, file created].
const TEMPLATES = {
  node: [["node/bot.mjs", "bot.mjs"]],
  python: [["python/bot.py", "bot.py"]],
  "node more": [["node-more/bot.mjs", "bot.mjs"], ["node-more/boutique/livraison.mjs", "boutique/livraison.mjs"], ["node-more/bot.test.mjs", "bot.test.mjs"]],
  "node menu": [["node-menu/bot.mjs", "bot.mjs"], ["node-menu/bot.test.mjs", "bot.test.mjs"]],
  "node web": [["node-web/web.mjs", "web.mjs"], ["node-web/web.test.mjs", "web.test.mjs"]],
};
/** The options that play one request of a web app, and the method each one sends. */
const WEB_REQUESTS = Object.freeze({ get: "GET", post: "POST", put: "PUT", patch: "PATCH", delete: "DELETE" });
/** What `check`, `deploy` and `run --web` say of the origins of a web app. */
const ORIGINS_NONE = "none: no page of another site reads the answers";
const ORIGINS_ANY = "every site (a public API)";
// What waits, less what `which` names: true (all), or a list of keys.
function cancelled(waiting, which) {
  if (which !== true && !Array.isArray(which)) return waiting;
  return waiting.filter((one) => !(which === true || (one.key && which.includes(one.key))));
}

// The shortest delay Technas lets a reminder of this place in its chain wait.
function laterInterval(attempt) {
  return (LATER_INTERVALS.find(([upTo]) => attempt <= upTo) ?? LATER_INTERVALS.at(-1))[1];
}

/** What `check` says of what a web app receives and answers. */
const WEB_LIMITS_ROW = "16 KB received, 64 KB answered, 20 requests a minute per visitor for now";
/** What a person writes in `technas chat` to send a file, to forget the memory, and to leave. */
const CHAT = Object.freeze({ Media: "/media", Keys: "/keys", Due: "/due", Callback: "/callback", Reset: "/reset", Handback: "/handback", Quit: "/quit", Exit: "/exit" });
/** Reminders and return addresses in one chain from one message: the 100th cannot ask again (LIMITS.laterChain of technas/bot). */
const LATER_CHAIN = 100;
/** The shortest delay of a chain, [up to this attempt, seconds] (LIMITS.laterIntervals of technas/bot): Technas pushes a shorter one back. */
const LATER_INTERVALS = [[10, 5], [30, 30], [100, 60]];
/** Where a return address points in `technas chat`: nothing listens there. */
const LOCAL_CALLBACK = "https://example.com/technas/callbacks/";
/** How long Technas keeps a file a person sent, and how long its link lives: what `check` says. */
const MEDIA_KEPT = "received (kept 24 h, link valid 15 min)";
/** Said in `technas chat` when a file is sent to a bot that reads none. */
const NO_KEYS = "this bot does not receive the keys of a call: add the handler of the keys (bot.onCallKeys in node), then start the chat again";
const NO_MEDIA = "this bot does not receive files: add bot.onMedia (node) or @bot.on_media (python), then start the chat again";
/**
 * How long the bot stays silent for a person after a hand-off, as `run`, `invoke` and `chat` say it. Written here
 * because these commands do not ask Technas: `technas handoffs` reads the real duration (`pause_s`) instead.
 */
const LOCAL_PAUSE = "2 hours";
/** The minutes of silence the team of a manifest declares (`equipe.silence_min`), or null: the default. */
const silenceOf = (team) => (Number.isInteger(team?.silence_min) ? team.silence_min : null);
/** How long the bot stays silent, in words: the one the team declares, else the default of Technas. */
const pauseWords = (minutes) => (minutes === null ? LOCAL_PAUSE
  : minutes % 60 === 0 && minutes ? `${minutes / 60} hour${minutes > 60 ? "s" : ""}` : `${minutes} minute${minutes > 1 ? "s" : ""}`);
/** Who handed a conversation over, as `technas handoffs` writes it. */
const BY = Object.freeze({ [HandoffBy.BOT]: "bot", [HandoffBy.AI]: "AI", [HandoffBy.CALL]: "call", [HandoffBy.FAILURE]: "failure" });
/** What `check` and `deploy` say of the team of a bot. */
const TEAM_TOLD = "(told by e-mail at each hand-off)";
const TEAM_NONE = "none declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads";
/** Said by `technas handoffs` when nobody can be told on the account (no team, no owner to write to). */
const NO_TEAM_ADDRESS = "Nobody can be told on this account, so the bot does not hand over. Add team: new Team({ email: \"…\" }) to your bot.";
/** The most characters of the id given to --reply-to. */
const MAX_QUOTE = 200;
/** Milliseconds between two looks of `logs --follow`: the server has no stream. */
const FOLLOW_EVERY_MS = 2000;

// The commands of the help, by what one does with them: [name and arguments, what it does].
const GROUPS = [
  ["Write", "on this machine, no secret", [
    ["guide", "the whole guide: steps, classes, commands, limits, errors"],
    ["init [directory] [--runtime node|python] [--name NAME] [--more|--menu]", "create technas.json and a bot (never replaces a file); --more: every case, commented.\n--menu: a menu with a sub-menu and its tests, the shortest start\nWithout argument, on a terminal: it asks\n--web: a web app instead of a bot (a request comes in, JSON goes out), with its tests"],
  ]],
  ["Try", "on this machine, no secret (invoke: the version in service)", [
    ["run [directory] --message \"42\"", "play the bot once here, shown as a conversation (also --choice ID, --tool NAME --arg KEY=VALUE, --raw)\n"
      + "a file, a quote, a place: --media FILE [--message \"CAPTION\"], --reply-to ID, --location LAT,LON\n"
      + "a voice call: --call-start, --call-speech \"TEXT\", --call-keys 1234 [--keys-end timeout],\n"
      + "--call-end [--reason silence]\n"
      + "a video call, an image of the camera: --call-video FILE.jpg [--video-at 12.5]\n"
      + "a video call, the camera turned off or back on: --call-camera off [--camera-at 12.5]\n"
      + "a call, the microphone muted or opened again: --call-microphone off [--microphone-at 12.5]\n"
      + "a call, the caller cuts the assistant off: --call-interrupted [--interrupted-at 12.5]\n"
      + "a call, what becomes of its live stream: --call-stream-state connected|disconnected|refused|stopped\n"
      + "a call that can show an image (a video call on Technas Chat): add --can-show to a turn of a call\n"
      + "the live stream of a call, served here for your reader (run only): --call-stream\n"
      + "[--stream-audio hello.wav] [--stream-video face.jpg] [--stream-seconds 10] [--stream-port 8788]\n"
      + "around the AI: --before-reply \"TEXT\", --tool-call NAME --arg KEY=VALUE,\n"
      + "--after-reply \"ANSWER\" [--message \"QUESTION\"], --unknown \"TEXT\" [--reason off]\n"
      + "a reminder asked with ctx.later: --due '{\"job\": \"a1\"}' [--attempt 2] [--key report] [--channel call]\n"
      + "a return address of ctx.callback: --callback '{\"ok\": true}' --data '{\"job\": \"a1\"}',\n"
      + "or --callback --expired --data '{\"job\": \"a1\"}'\n"
      + "what became of a message sent with .track(key): --status read [--key q1]\n"
      + "a scheduled task of bot.onSchedule, now: --schedule [NAME] (alone: the only task of the bot)\n"
      + "a web app: --web [--port 8787] serves it here, one line per request;\n"
      + "--get PATH, --post PATH --data '{…}' (also --put, --patch, --delete) play one request"],
    ["chat [directory]", "talk to the bot here, live: write, pick a button, send a file (/media FILE), press keys of a call (/keys 1234),\nsee its memory and its journal; a reminder plays after its delay, /due plays it now;\n"
      + "/callback BODY_JSON plays the call of your server to ctx.callback, /callback its expiry"],
    ["check [directory]", "everything deploy checks, without sending"],
    ["menus record [directory] --dry-run", "the menus of calls to record, then --voice marin --base-url https://…: record them (AI credits)"],
    ["invoke <name> --message \"42\"", "run the hosted bot once (also --choice ID, --tool NAME --arg KEY=VALUE, --raw, or '<json>',\nand the same options as run, --due, --callback, --status and --schedule NAME included; --media takes an https address)\n"
      + "a web app: --get PATH, --post PATH --data '{…}' (also --put, --patch, --delete)"],
  ]],
  ["Connect", "this machine to your app, once", [
    ["login <code>", "paste the line shown in the Console (Developers › Keys): the code works once, for 30 seconds.\nThe key of this machine is kept in ~/.technas/credentials.json, readable by you alone;\na CI sets TECHNAS_SECRET instead, and it always wins"],
    ["logout [--keep-key|--revoke]", "revoke the key of this machine and forget it (--keep-key: only forget it here)"],
  ]],
  ["Ship", "at Technas, once connected", [
    ["deploy [directory] [--note TEXT] [--track TRACK]", "put the code of a folder in service, as a new version;\n--track internal or external: for the people of a test only"],
    ["secrets set <name> <KEY>", "set a secret: the value is read on standard input, never an argument"],
    ["secrets unset <name> <KEY>", "remove a secret"],
    ["secrets list <name>", "the names of the secrets (never their values)"],
    ["settings set <name> <setting> <value>", "change a setting of the bot (ctx.settings), without deploying"],
    ["settings unset <name> <setting>", "give a setting back its default"],
    ["settings list <name>", "the settings of the bot: type, choices, default, value now"],
    ["profile get <name> <number>", "what a bot keeps of one person (ctx.profile)"],
    ["profile delete <name> <number>", "forget what a bot keeps of one person"],
    ["profile export <number>", "what each bot of the app keeps of one person"],
    ["profile erase <number>", "forget one person in every bot of the app"],
    ["channels connect <name> <instagram|messenger|whatsapp> --return-url URL", "a link the owner of the account opens to connect it to the bot"],
    ["channels disconnect <name> <channel> <account>", "the bot answers nothing on this account any more"],
    ["channels list <name>", "the Instagram accounts, Facebook pages and WhatsApp numbers connected to a bot"],
    ["promote <name> --from internal|external", "move a tested version up: internal, external, then production"],
    ["rollback <name> [version]", "put an earlier version back in service (default: the previous one)"],
    ["remove <name>", "delete a bot, its versions and its secrets"],
  ]],
  ["Watch", "at Technas, once connected", [
    ["list", "your bots"],
    ["versions <name>", "the versions kept for a bot"],
    ["tracks <name> [--add NUMBER]", "the tests of a bot: versions, testers, link, what the testers wrote"],
    ["logs <name> [-n 20] [--follow]", "the last runs of a bot; --follow keeps watching"],
    ["handoffs", "who the bot handed over to your team, and whether it is silent for them"],
    ["handback <number> | --all", "give a conversation back to the bot: it answers this person again"],
    ["phone", "the phone numbers your bot answers calls on"],
    ["upgrade [--check]", "install the latest version of technas (--check: only say whether one exists)"],
    ["mcp", "serve these commands to a coding agent, as an MCP server"],
  ]],
];
const EXAMPLES = ["technas init my_bot --more", "technas chat my_bot", "technas login 4821-7391-0264", "technas run my_bot --message \"42\"", "technas run my_bot --media ./photo.jpg --message \"Ma facture\"",
  "technas run my_bot --call-speech \"Où est ma commande ?\"",
  "technas run my_bot --tool-call rembourser --arg montant=150", "technas deploy my_bot", "technas logs my_bot --follow", "technas handoffs",
  "technas handback +22890000001", "technas init my_api --web", "technas run my_api --web", "technas invoke my_api --get /api/tarifs"];
const OPTIONS = [
  ["--json", "print data as JSON (errors too): never coloured"],
  ["--no-color", "no colour (also: NO_COLOR, TERM=dumb, CI, or an output that is not a terminal)"],
  ["--version", "print the version"],
  ["-h, --help", "print this help; after a command, its options and examples: technas run --help"],
];

/** The help of the command itself: a short header, the commands by group, examples, options. */
function help(paint = tui.PLAIN) {
  const lines = [`${tui.state(`${paint.bold("Technas")} ${VERSION}`, "host the code of your bot", "New here? Run: technas guide")}`,
    `${paint.bold("usage:")} technas [--json] [--no-color] <command>`,
    paint.dim("Everything offline: technas guide (`technas guide --json` for a program or a coding agent).")];
  const columns = 30;
  for (const [title, where, commands] of GROUPS) {
    lines.push("", `${paint.bold(title)}  ${paint.dim(where)}`);
    for (const [usage, text] of commands) {
      const [first, ...more] = text.split("\n");
      const wide = usage.length > columns;
      // The name of the command in bold: one word, two for `secrets set`, `settings set` and `profile get`.
      const name = usage.split(" ").slice(0, /^(secrets|settings|channels|profile) /.test(usage) ? 2 : 1).join(" ");
      lines.push(`  ${paint.bold(name)}${usage.slice(name.length)}${wide ? "" : `${" ".repeat(columns - usage.length)}  ${first}`}`);
      for (const next of wide ? [first, ...more] : more) lines.push(`  ${" ".repeat(columns)}  ${next}`);
    }
  }
  lines.push("", paint.bold("Examples"), ...EXAMPLES.map((example) => paint.dim(`  ${example}`)),
    "", paint.bold("Options"), ...OPTIONS.map(([flag, text]) => `  ${flag.padEnd(12)} ${text}`), "");
  return lines.join("\n");
}

class Usage extends Error {}

// How many arguments each command takes: [least, most].
const ARITY = { login: [0, 1], logout: [0, 0], upgrade: [0, 0], mcp: [0, 0], guide: [0, 0], init: [0, 1], run: [0, 1], chat: [0, 1], check: [0, 1], "menus record": [0, 1], deploy: [0, 1], list: [0, 0], versions: [1, 1], tracks: [1, 1], promote: [1, 1], rollback: [1, 2],
  logs: [1, 1], invoke: [1, 2], remove: [1, 1], handoffs: [0, 0], handback: [0, 1], phone: [0, 0], "secrets set": [2, 2], "secrets unset": [2, 2], "secrets list": [1, 1],
  "channels connect": [2, 2], "channels disconnect": [3, 3], "channels list": [1, 1], "settings set": [3, 3], "settings unset": [2, 2], "settings list": [1, 1],
  "profile get": [2, 2], "profile delete": [2, 2], "profile export": [1, 1], "profile erase": [1, 1] };
// Commands that work on this machine, without a secret.
const LOCAL = new Set(["guide", "init", "run", "chat", "check", "menus record", "upgrade"]);
const VALUED = { "--device": "device", "--runtime": "runtime", "--name": "name", "--message": "message", "-n": "n", "--tool": "tool", "--choice": "choice",
  "--state": "state", "--profile": "profile", "--sender": "from", "--from": "from", "--sender-name": "senderName", "--call-speech": "callSpeech", "--call-stream-state": "callStreamState", "--call-keys": "callKeys", "--keys-end": "keysEnd", "--stream-audio": "streamAudio", "--stream-video": "streamVideo", "--stream-seconds": "streamSeconds", "--stream-port": "streamPort", "--call-video": "callVideo", "--video-at": "videoAt", "--call-camera": "callCamera", "--camera-at": "cameraAt", "--call-microphone": "callMicrophone", "--microphone-at": "microphoneAt", "--interrupted-at": "interruptedAt", "--reason": "reason",
  "--due": "due", "--attempt": "attempt", "--key": "key", "--callback": "callback", "--channel": "channel", "--status": "status", "--channel-connected": "channelConnected", "--return-url": "returnUrl", "--expires-in": "expiresIn", "--reference": "reference", "--quiet-after-team-reply": "quietAfterTeamReply", "--schedule": "schedule",
  "--before-reply": "beforeReply", "--tool-call": "toolCall", "--after-reply": "afterReply", "--unknown": "unknown",
  "--media": "media", "--reply-to": "replyTo", "--location": "location",
  "--voice": "voice", "--base-url": "baseUrl", "--out": "out", "--max-credits": "maxCredits", "--note": "note", "--track": "track", "--to": "to", "--port": "port", "--get": "get", "--post": "post", "--put": "put", "--patch": "patch", "--delete": "delete", "--data": "data", "--origin": "origin" };
const REPEATED = { "--arg": "args", "--secret": "secrets", "--setting": "settings", "--add": "add" };
const SWITCHES = { "--keep-key": "keepKey", "--revoke": "revoke", "--json": "json", "--help": "help", "-h": "help", "--version": "version", "--more": "more", "--menu": "menu", "--no-cache": "noCache", "--no-key": "noKey", "--check": "check",
  "--no-color": "noColor", "--raw": "raw", "--all": "all", "--follow": "follow", "-f": "follow", "--call-start": "callStart", "--call-stream": "callStream", "--call-interrupted": "callInterrupted", "--can-show": "canShow", "--call-end": "callEnd", "--web": "web",
  "--expired": "expired", "--dry-run": "dryRun" };
// Options whose value may be left out: --callback alone is an empty body (null), --schedule alone the only task of the bot.
const OPTIONAL = { "--callback": "null", "--schedule": "" };

function parse(argv) {
  const flags = { args: [], secrets: [], settings: [], add: [] };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg in SWITCHES) flags[SWITCHES[arg]] = true;
    else if (arg in OPTIONAL && (i + 1 >= argv.length || /^--?[a-z]/i.test(argv[i + 1]))) flags[VALUED[arg]] = OPTIONAL[arg];
    else if (arg in VALUED || arg in REPEATED) {
      if (i + 1 >= argv.length) throw new Usage(`${arg} needs a value`);
      if (arg in VALUED) flags[VALUED[arg]] = argv[++i];
      else flags[REPEATED[arg]].push(argv[++i]);
    } else if (/^--[a-z-]+=/.test(arg) && arg.slice(0, arg.indexOf("=")) in VALUED) {
      flags[VALUED[arg.slice(0, arg.indexOf("="))]] = arg.slice(arg.indexOf("=") + 1);
    } else if (/^--?[a-z]/i.test(arg)) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("unknown option. Try: technas --help");
    } else rest.push(arg);
  }
  let command = rest.shift();
  if (["secrets", "settings", "channels", "profile", "menus"].includes(command)) command = rest.length ? `${command} ${rest.shift()}` : command;
  if (flags.track !== undefined && !flags.help && !["deploy", "invoke"].includes(command)) throw new Usage("--track goes with deploy and invoke");
  return { flags, command, args: rest };
}

// KEY=VALUE pairs, as an object. The value is everything after the first "=".
function pairs(list, option) {
  const found = {};
  for (const item of list) {
    const at = item.indexOf("=");
    // Not echoed: with --secret, the item holds a value.
    if (at < 1) throw new Usage(`${option} is written key=value, e.g. ${option} ${option === "--secret" ? "CLE_API=test" : option === "--setting" ? "images=couleur" : "numero=42"}`);
    found[item.slice(0, at)] = item.slice(at + 1);
  }
  return found;
}

const CALL_REASONS = ["hangup", "silence", "bot", "handoff", "limit", "error"];
/** How the keys of a call end, as --keys-end takes it: the KeysEnd values of technas/bot. */
const KEYS_ENDS = ["terminator", "timeout", "max"];
const KEYS_MOST = 32;
const UNKNOWN_REASONS = ["unknown", "unavailable", "no_credits", "off"];
// A number, true, false or null is read as such, the rest is text.
const typed = (value) => (/^(-?(0|[1-9]\d*)(\.\d+)?|true|false|null)$/.test(value) ? JSON.parse(value) : value);

// An argument of --tool-call: any JSON value ("42" in quotes is a text, 42 a number); what is not JSON is a text.
function jsonOr(value) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

// A value typed for a setting, read as the type the bot declares: "20" stays a text for a text setting.
const settingValue = (declared, text) => (declared?.type === "texte" || declared?.type === "string" ? text : typed(text));

// --setting NAME=VALUE: what ctx.settings holds for this run, over the defaults of the bot. Undefined without one.
async function settingsOf(flags, directory) {
  if (!flags.settings.length) return undefined;
  const given = pairs(flags.settings, "--setting");
  const reglages = (await readManifest(directory)).reglages;
  const declared = new Map((Array.isArray(reglages) ? reglages : []).map((x) => [String(x?.nom), x]));
  return Object.fromEntries(Object.entries(given).map(([name, text]) => [name, settingValue(declared.get(name), text)]));
}

// What the bot keeps of each person between runs on this machine (ctx.profile), per sender, as state.json keeps the memory.
const PROFILE_FILE = "profile.json";

// --profile '{"niveau": "B1"}': what ctx.profile holds for this run. Undefined without it.
function profileFlag(flags) {
  if (flags.profile === undefined) return undefined;
  let given;
  try {
    given = JSON.parse(flags.profile);
  } catch { /* said below */ }
  if (given === null || typeof given !== "object" || Array.isArray(given)) {
    throw new Usage("--profile is a JSON object, e.g. --profile '{\"niveau\": \"B1\"}' ('{}' starts over)");
  }
  return given;
}

// The profiles kept in .technas/profile.json, by sender ({} when none yet).
async function profilesKept(directory) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  try {
    const kept = JSON.parse(fs.readFileSync(path.join(directory, LOCAL_DIRECTORY, PROFILE_FILE), "utf8"));
    return kept !== null && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}

// Keeps the profile of one sender for the next run; an empty one (or null) is removed.
async function keepProfile(directory, sender, profile) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const kept = await profilesKept(directory);
  if (profile && Object.keys(profile).length) kept[sender] = profile;
  else delete kept[sender];
  const folder = path.join(directory, LOCAL_DIRECTORY);
  fs.mkdirSync(folder, { recursive: true });
  if (!fs.existsSync(path.join(folder, ".gitignore"))) fs.writeFileSync(path.join(folder, ".gitignore"), "*\n");
  fs.writeFileSync(path.join(folder, PROFILE_FILE), `${JSON.stringify(kept, null, 2)}\n`);
}

// The profile a run plays: --profile (kept for the next runs), else the one the last run of this sender left. A request has none.
async function profileFor(directory, event, given) {
  if (event.type === WEB_EVENT) return undefined;
  const sender = String(event.from ?? "22890000000");
  if (given !== undefined) {
    await keepProfile(directory, sender, given);
    return given;
  }
  const kept = (await profilesKept(directory))[sender];
  return kept !== null && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
}

// After a run: a changed profile (`profil`) is kept for the next one. Says what happened, or nothing.
async function profileAfter(directory, event, result) {
  if (event.type === WEB_EVENT || !result.ok || !result.response || typeof result.response !== "object" || !("profil" in result.response)) return null;
  const path = await import("node:path");
  const profile = result.response.profil;
  await keepProfile(directory, String(event.from ?? "22890000000"), profile);
  return profile && Object.keys(profile).length
    ? `profile kept in ${path.join(directory, LOCAL_DIRECTORY, PROFILE_FILE)} for the next run (start over: --profile '{}')` : "profile of the person: forgotten";
}

function senderOf(flags) {
  if (flags.from !== undefined && !/^[0-9]{6,15}$/.test(flags.from)) throw new Usage("--sender is a number with its country code, digits only, e.g. 22890000000");
  return flags.from === undefined ? {} : { from: flags.from };
}

// --location 6.13,1.22: the latitude, a comma, the longitude, in degrees.
function locationOf(value) {
  const found = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
  const [latitude, longitude] = found ? [Number(found[1]), Number(found[2])] : [NaN, NaN];
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) {
    throw new Usage("--location is the latitude, a comma, the longitude, in degrees, e.g. --location 6.13,1.22 (latitude from -90 to 90, longitude from -180 to 180)");
  }
  return { latitude, longitude };
}

// --media: a file of this machine for `run`, an https address for `invoke` (the hosted bot downloads it from there).
async function mediaOf(value, command) {
  try {
    return command === "invoke" ? mediaFromUrl(value) : await mediaFromFile(value);
  } catch (error) {
    if (!(error instanceof TechnasError)) throw error;
    throw new Usage(command === "invoke"
      ? "--media is an https address with invoke, e.g. --media https://example.com/photo.jpg: the hosted bot downloads the file from there. A file of this machine is played with technas run"
      : `--media is a file of this machine, e.g. --media ./photo.jpg: there is no file at ${value}`);
  }
}

// --call-keys 1234 [--keys-end timeout]: what the caller pressed, and how it ended. Said before anything is played.
function keysOf(keys, end) {
  if (!/^[0-9*#]*$/.test(keys) || keys.length > KEYS_MOST) {
    throw new Usage(`--call-keys is what the caller pressed, ${KEYS_MOST} keys at most among 0-9, * and #, without the # that ends them, e.g. --call-keys 1234 ("" for a # alone)`);
  }
  if (end !== undefined && !KEYS_ENDS.includes(end)) {
    throw new Usage(`--keys-end is one of ${KEYS_ENDS.join(", ")}: the caller pressed # (default), 3 seconds without a key, or ${KEYS_MOST} keys`);
  }
}

// --video-at 12.5, --camera-at 12.5, --microphone-at 12.5, --interrupted-at 12.5: seconds since the call started.
function secondsOf(value, option) {
  const seconds = Number(value);
  if (!/^\d+(\.\d+)?$/.test(String(value).trim())) throw new Usage(`${option} is the seconds since the call started, 0 or more, e.g. ${option} 12.5`);
  return seconds;
}

// What an event builder refuses (a file that is not a JPEG…) is a wrong command line: said under the name of the option.
function built(option, build) {
  try {
    return build();
  } catch (error) {
    if (error instanceof TechnasError && error.code === "invalid_request") throw new Usage(`${option}: ${error.message}`);
    throw error;
  }
}

// The event the options describe: a message, a choice, a tool call, a call, a step around the AI, or the raw JSON.
// The event the command line describes, in a call that can show an image when --can-show says so.
async function eventOf(flags, json, command) {
  const event = await describedOf(flags, json, command);
  if (flags.canShow) {
    if (typeof event?.type !== "string" || !event.type.startsWith("call.") || event.type === "call.end") {
      throw new Usage("--can-show goes with a turn of a call: --call-start, --call-speech \"…\", --call-keys 1, --call-video face.jpg, --call-camera off, --call-microphone off, --call-interrupted or --call-stream-state connected");
    }
    event.can_show = true;
  }
  return event;
}

async function describedOf(flags, json, command) {
  const requested = Object.keys(WEB_REQUESTS).filter((name) => flags[name] !== undefined);
  // --data goes with --callback too: what ctx.callback({ data }) gave.
  if (requested.length || (flags.data !== undefined && flags.callback === undefined) || flags.origin !== undefined) return requestOf(flags, json, command, requested);
  // With --after-reply and --tool-call, --message is the question of the person, not an event of its own.
  const question = flags.afterReply !== undefined || flags.toolCall !== undefined;
  // What a person sends besides words: a file, a place, an answer to one message. Each one makes a written message.
  const sent = flags.media !== undefined || flags.location !== undefined;
  const others = { tool: flags.tool !== undefined, json: json !== undefined,
    callStart: Boolean(flags.callStart), callStream: Boolean(flags.callStream), callSpeech: flags.callSpeech !== undefined, callKeys: flags.callKeys !== undefined, callVideo: flags.callVideo !== undefined, callCamera: flags.callCamera !== undefined, callMicrophone: flags.callMicrophone !== undefined, callInterrupted: Boolean(flags.callInterrupted), callStreamState: flags.callStreamState !== undefined, callEnd: Boolean(flags.callEnd), beforeReply: flags.beforeReply !== undefined,
    toolCall: flags.toolCall !== undefined, afterReply: flags.afterReply !== undefined, unknown: flags.unknown !== undefined, due: flags.due !== undefined,
    callback: flags.callback !== undefined, status: flags.status !== undefined, channelConnected: flags.channelConnected !== undefined, schedule: flags.schedule !== undefined };
  const other = Object.values(others).some(Boolean);
  const kinds = { message: !question && (flags.message !== undefined || flags.choice !== undefined || (!other && (sent || flags.replyTo !== undefined))), ...others };
  const given = Object.keys(kinds).filter((kind) => kinds[kind]);
  if (given.length !== 1) {
    throw new Usage(`give one event: --message "text", --choice ID, --media FILE, --location LAT,LON, --tool NAME [--arg KEY=VALUE], --call-start, --call-speech "text", --call-keys 1234, --call-video FILE.jpg, --call-camera off, --call-microphone off, --call-interrupted, --call-stream (run only), --call-stream-state stopped, --call-end, `
      + `--before-reply "text", --tool-call NAME [--arg KEY=VALUE], --after-reply "answer", --unknown "text", --due '{"job": "a1"}' [--attempt 2] [--key report] [--channel call], --callback '{"ok": true}' [--data '{"job": "a1"}'], --status read [--key q1], --schedule ${command === "invoke" ? "NAME, or the event as JSON" : "[NAME]"}. `
      + `Try: technas ${command} --help`);
  }
  const [kind] = given;
  if (kind !== "message" && (sent || flags.replyTo !== undefined)) {
    throw new Usage("--media, --reply-to and --location go with a written message (--message \"text\", or alone), not with another event");
  }
  if (flags.replyTo !== undefined && flags.message === undefined && flags.choice === undefined && !sent) {
    throw new Usage("--reply-to goes with what the person sends: --message \"text\" --reply-to ID (also with --media or --location)");
  }
  if (flags.replyTo !== undefined && (!flags.replyTo.trim() || flags.replyTo.length > MAX_QUOTE)) {
    throw new Usage(`--reply-to is the id of the message the person answers, ${MAX_QUOTE} characters at most, e.g. --reply-to wamid.1`);
  }
  if (question && flags.choice !== undefined) throw new Usage("--choice goes with --message: a choice is a written message");
  if (flags.keysEnd !== undefined && kind !== "callKeys") throw new Usage("--keys-end goes with --call-keys: technas run . --call-keys 1234 --keys-end timeout");
  if (kind === "callKeys") keysOf(flags.callKeys, flags.keysEnd);
  if (flags.videoAt !== undefined && kind !== "callVideo") throw new Usage("--video-at goes with --call-video: technas run . --call-video face.jpg --video-at 12.5");
  if (flags.cameraAt !== undefined && kind !== "callCamera") throw new Usage("--camera-at goes with --call-camera: technas run . --call-camera off --camera-at 12.5");
  if (flags.microphoneAt !== undefined && kind !== "callMicrophone") throw new Usage("--microphone-at goes with --call-microphone: technas run . --call-microphone off --microphone-at 12.5");
  if (flags.interruptedAt !== undefined && kind !== "callInterrupted") throw new Usage("--interrupted-at goes with --call-interrupted: technas run . --call-interrupted --interrupted-at 12.5");
  for (const [name, option, example] of [["streamAudio", "--stream-audio", "hello.wav"], ["streamVideo", "--stream-video", "face.jpg"],
    ["streamSeconds", "--stream-seconds", "10"], ["streamPort", "--stream-port", "8788"]]) {
    if (flags[name] !== undefined && kind !== "callStream") throw new Usage(`${option} goes with --call-stream: technas run . --call-stream ${option} ${example}`);
  }
  if (kind === "callStream" && command !== "run") {
    throw new Usage("--call-stream serves the stream of a call on THIS machine, for a reader you write: it goes with technas run, e.g. technas run . --call-stream. "
      + "In production the stream comes with each real call (call.stream in bot.onCallStart)");
  }
  if (kind === "callCamera" && !["on", "off"].includes(flags.callCamera)) {
    throw new Usage("--call-camera is on (the caller turns the camera back on) or off (they turn it off), e.g. --call-camera off");
  }
  if (kind === "callMicrophone" && !["on", "off"].includes(flags.callMicrophone)) {
    throw new Usage("--call-microphone is on (the caller opens the microphone again) or off (they mute it), e.g. --call-microphone off");
  }
  if (flags.attempt !== undefined && kind !== "due" && kind !== "callback") throw new Usage("--attempt goes with --due or --callback: --due '{\"job\": \"a1\"}' --attempt 2");
  if (flags.key !== undefined && kind !== "due" && kind !== "callback" && kind !== "status") {
    throw new Usage("--key goes with --due, --callback or --status: --due '{\"job\": \"a1\"}' --key report");
  }
  if (flags.expired && kind !== "callback") throw new Usage("--expired goes with --callback: technas run . --callback --expired --data '{\"job\": \"a1\"}'");
  if (flags.channel !== undefined) {
    if (kind !== "message" && kind !== "due" && kind !== "callback") throw new Usage("--channel goes with --message, --due or --callback: --message \"menu\" --channel instagram");
    if (!["whatsapp", "instagram", "messenger", "telegram", "technas_chat", "call"].includes(flags.channel)) {
      throw new Usage("--channel is whatsapp (written, the default), instagram, messenger, telegram, technas_chat or call (the person is still on the call that asked it)");
    }
    if (flags.channel === "call" && kind === "message") throw new Usage("--channel call goes with --due or --callback. A caller speaks with --call-speech \"…\"");
    if (flags.channel === "call" && command === "invoke") {
      throw new Usage("--channel call is played on this machine only: technas run . --due '{\"job\": \"a1\"}' --channel call (a try at Technas is written, never on a call)");
    }
  }
  if (flags.args.length && kind !== "tool" && kind !== "toolCall") throw new Usage("--arg goes with --tool NAME or --tool-call NAME");
  if (flags.reason !== undefined) {
    const reasons = kind === "callEnd" ? CALL_REASONS : kind === "unknown" ? UNKNOWN_REASONS : null;
    if (!reasons) throw new Usage("--reason goes with --call-end (why the call ended) or --unknown (why the AI did not answer)");
    if (!reasons.includes(flags.reason)) throw new Usage(`--reason is one of ${reasons.join(", ")} with ${kind === "callEnd" ? "--call-end" : "--unknown"}`);
  }
  let state;
  if (flags.state !== undefined) {
    if (kind === "tool") throw new Usage("--state does not go with --tool: a tool has no conversation memory");
    try {
      state = JSON.parse(flags.state);
    } catch { /* said below */ }
    if (state === null || typeof state !== "object" || Array.isArray(state)) throw new Usage("--state is a JSON object, e.g. --state '{\"step\": \"waiting_number\"}' ('{}' forgets the memory)");
  }
  const from = senderOf(flags);
  const who = { ...from, state };
  if (kind === "tool") return toolEvent(flags.tool, pairs(flags.args, "--arg"), from);
  if (kind === "message") {
    return messageEvent(flags.message ?? "", { ...from, ...(flags.senderName === undefined ? {} : { name: flags.senderName }), choice: flags.choice, state,
      media: flags.media === undefined ? undefined : await mediaOf(flags.media, command), replyTo: flags.replyTo,
      location: flags.location === undefined ? undefined : locationOf(flags.location), channel: flags.channel ?? "whatsapp" });
  }
  // --call-stream: the run adds the stream it serves.
  if (kind === "callStart" || kind === "callStream") return callStartEvent(who);
  if (kind === "callSpeech") return callSpeechEvent(flags.callSpeech, who);
  if (kind === "callKeys") return callKeysEvent(flags.callKeys, { ...who, end: flags.keysEnd });
  if (kind === "callVideo") {
    const at = flags.videoAt === undefined ? 0 : secondsOf(flags.videoAt, "--video-at");
    return built("--call-video", () => callVideoEvent(flags.callVideo, { ...who, at }));
  }
  if (kind === "callCamera") {
    const at = flags.cameraAt === undefined ? 0 : secondsOf(flags.cameraAt, "--camera-at");
    return built("--call-camera", () => callCameraEvent(flags.callCamera === "on", { ...who, at }));
  }
  if (kind === "callMicrophone") {
    const at = flags.microphoneAt === undefined ? 0 : secondsOf(flags.microphoneAt, "--microphone-at");
    return built("--call-microphone", () => callMicrophoneEvent(flags.callMicrophone === "on", { ...who, at }));
  }
  if (kind === "callInterrupted") {
    const at = flags.interruptedAt === undefined ? 0 : secondsOf(flags.interruptedAt, "--interrupted-at");
    return built("--call-interrupted", () => callInterruptedEvent({ ...who, at }));
  }
  if (kind === "callStreamState") return built("--call-stream-state", () => callStreamEvent(flags.callStreamState, who));
  if (kind === "callEnd") return callEndEvent({ ...who, reason: flags.reason });
  if (kind === "beforeReply") return beforeReplyEvent(flags.beforeReply, who);
  if (kind === "toolCall") {
    const args = pairs(flags.args, "--arg");
    return toolCallEvent(flags.toolCall, Object.fromEntries(Object.entries(args).map(([key, value]) => [key, jsonOr(value)])), { ...who, text: flags.message });
  }
  if (kind === "afterReply") return afterReplyEvent(flags.afterReply, { ...who, question: flags.message });
  if (kind === "unknown") return unknownEvent(flags.unknown, { ...who, reason: flags.reason });
  if (kind === "due") return dueOf(flags, who);
  if (kind === "callback") return callbackOf(flags, who);
  if (kind === "schedule") return scheduleOf(flags, command);
  if (kind === "channelConnected") {
    if (command === "invoke") throw new Usage("--channel-connected is played here only: technas run . --channel-connected instagram");
    if (!LINK_CHANNELS.includes(flags.channelConnected)) throw new Usage("--channel-connected is instagram, messenger or whatsapp: only an Instagram account, a Facebook page or a WhatsApp number is connected with a link");
    if (flags.state !== undefined || flags.from !== undefined || flags.senderName !== undefined || flags.profile !== undefined) {
      throw new Usage("--channel-connected has no --sender, --sender-name, --state or --profile: nobody wrote");
    }
    return channelConnectedEvent(flags.channelConnected);
  }
  if (kind === "status") {
    // Meta says how a message sent with .track(key) went. read may never come: a bot never waits for it.
    try {
      return statusEvent(flags.status, { ...who, key: flags.key, ...(flags.senderName === undefined ? {} : { name: flags.senderName }) });
    } catch (error) {
      if (!(error instanceof TechnasError)) throw error;
      throw new Usage(`--status: ${error.message}`);
    }
  }
  let event;
  try {
    event = JSON.parse(json);
  } catch {
    throw new Usage("the event is not valid JSON. Simpler: --message \"42\", or --tool NAME --arg KEY=VALUE");
  }
  if (event === null || typeof event !== "object" || Array.isArray(event)) throw new Usage("the event is a JSON object");
  return event;
}

// --schedule [NAME]: a scheduled task of bot.onSchedule runs now. Nobody is behind it: no sender, no memory, no profile.
function scheduleOf(flags, command) {
  const personal = [["--state", flags.state], ["--sender", flags.from], ["--sender-name", flags.senderName], ["--profile", flags.profile]].find(([, value]) => value !== undefined);
  if (personal) throw new Usage(`${personal[0]} goes with a person, and a scheduled task has none: technas ${command} ${command === "invoke" ? "my_bot" : "."} --schedule morning`);
  if (flags.schedule === "" && command === "invoke") throw new Usage("--schedule needs the name of the task with invoke, e.g. technas invoke my_bot --schedule morning");
  if (flags.schedule !== "" && !/^[a-z][a-z0-9_]{0,31}$/.test(flags.schedule)) {
    throw new Usage("--schedule is the name of a scheduled task (bot.onSchedule), e.g. --schedule morning");
  }
  return scheduleEvent(flags.schedule === "" ? null : flags.schedule);
}

// --due '{"job": "a1"}' [--attempt 2]: a reminder asked with ctx.later, now due, with the data it carried.
function dueOf(flags, who) {
  let data;
  try {
    data = JSON.parse(flags.due);
  } catch {
    throw new Usage("--due is the data of the reminder as JSON, what ctx.later({ data }) gave, e.g. --due '{\"job\": \"a1\"}' (null for none)");
  }
  if (flags.attempt !== undefined && !/^[0-9]{1,3}$/.test(flags.attempt)) throw new Usage(`--attempt is the place of the reminder in its chain, 1 to ${LATER_CHAIN}, e.g. --attempt 2`);
  try {
    return dueEvent(data, { ...who, attempt: flags.attempt === undefined ? 1 : Number(flags.attempt), key: flags.key, channel: flags.channel,
      ...(flags.senderName === undefined ? {} : { name: flags.senderName }) });
  } catch (error) {
    if (!(error instanceof TechnasError)) throw error;
    throw new Usage(`--due: ${error.message}`);
  }
}

// --callback '{"ok": true}' [--data '{"job": "a1"}'] [--expired] [--attempt 2]: a return address asked with ctx.callback, called by your server.
function callbackOf(flags, who) {
  let body;
  let data = null;
  try {
    body = JSON.parse(flags.callback);
  } catch {
    throw new Usage("--callback is the body your server sends as JSON, e.g. --callback '{\"ok\": true}' (alone: no body)");
  }
  if (flags.data !== undefined) {
    try {
      data = JSON.parse(flags.data);
    } catch {
      throw new Usage("--data is what ctx.callback({ data }) gave, as JSON, e.g. --data '{\"job\": \"a1\"}'");
    }
  }
  if (flags.expired && body !== null) throw new Usage("an expired return address has no body: technas run . --callback --expired --data '{\"job\": \"a1\"}'");
  if (flags.attempt !== undefined && !/^[0-9]{1,3}$/.test(flags.attempt)) throw new Usage(`--attempt is the place of the address in its chain, 1 to ${LATER_CHAIN}, e.g. --attempt 2`);
  try {
    return callbackEvent(body, { ...who, data, expired: Boolean(flags.expired), attempt: flags.attempt === undefined ? 1 : Number(flags.attempt), key: flags.key,
      channel: flags.channel, ...(flags.senderName === undefined ? {} : { name: flags.senderName }) });
  } catch (error) {
    if (!(error instanceof TechnasError)) throw error;
    throw new Usage(`--callback: ${error.message}`);
  }
}

// --get PATH, --post PATH --data '{…}': one request of a web app, as a visitor would send it.
function requestOf(flags, json, command, requested) {
  const example = `technas ${command} ${command === "invoke" ? "my_api" : "."} --post /api/rendez-vous --data '{"service": "vidange"}'`;
  if (requested.length !== 1) {
    throw new Usage(requested.length ? "give one request: --get PATH, --post PATH, --put PATH, --patch PATH or --delete PATH"
      : `--data and --origin go with a request: ${example}`);
  }
  const bot = ["message", "choice", "tool", "state", "from", "senderName", "callStart", "callSpeech", "callKeys", "keysEnd", "callVideo", "videoAt", "callCamera", "cameraAt", "callMicrophone", "microphoneAt", "callInterrupted", "interruptedAt", "callStreamState", "canShow", "callStream", "streamAudio", "streamVideo", "streamSeconds", "streamPort", "callEnd", "beforeReply", "toolCall", "afterReply", "unknown", "reason",
    "media", "replyTo", "location", "due", "attempt", "key", "callback", "expired", "channel", "status", "schedule"].some((name) => flags[name] !== undefined) || flags.args.length > 0 || json !== undefined;
  if (bot) throw new Usage("a request of a web app (--get, --post…) does not go with the options of a bot (--message, --tool, --call-speech…): give one or the other");
  const [name] = requested;
  let body;
  if (flags.data !== undefined) {
    if (name === "get" || name === "delete") throw new Usage(`--data goes with --post, --put or --patch: a ${WEB_REQUESTS[name]} request carries no body`);
    try {
      body = JSON.parse(flags.data);
    } catch { /* said below */ }
    if (body === null || typeof body !== "object") throw new Usage(`--data is the body of the request as JSON, an object or a list, e.g. ${example}`);
  }
  try {
    return webEvent(WEB_REQUESTS[name], flags[name], { body, origin: flags.origin });
  } catch (error) {
    if (!(error instanceof TechnasError)) throw error;
    throw new Usage(`--${name}: ${error.message}`);
  }
}

function showSettings(name, settings) {
  if (!settings.length) return `${name} declares no setting: add new Bot(name, { settings: [new Setting("images", { default: "couleur" })] }) and deploy it once`;
  return settings.map((x) => `${x.name} = ${JSON.stringify(x.value)}${x.isSet ? "" : " (default)"}`
    + (x.choices ? ` (one of ${x.choices.map((c) => JSON.stringify(c)).join(", ")})` : ` (${x.type})`)).join("\n");
}

// As the python command writes it, for a program: the same keys.
const settingsWire = (settings) => settings.map((x) => ({ name: x.name, type: x.type, choices: x.choices, default: x.default, description: x.description,
  value: x.value, set: x.isSet }));

function settingSaid(out, name, setting, verb, found) {
  const now = found.find((x) => x.name === setting);
  out.say(`${setting} ${verb} on ${name}${now ? ` = ${JSON.stringify(now.value)}` : ""}. The next event of the bot carries it, no deploy needed.`,
    { settings: settingsWire(found) });
  return 0;
}

function output(io, ui) {
  const asJson = ui.json;
  const hidden = [];
  const clean = (text) => hidden.reduce((t, value) => t.split(value).join("***"), text);
  const red = ui.paintError;
  return {
    asJson,
    ui,
    /** The styles of what `say` writes. */
    paint: ui.paint,
    /** A value given here never leaves, whatever the server answers. */
    hide(value) {
      // Shorter than 4 characters, it is no secret, and hiding it would eat the output.
      if (typeof value === "string" && value.length >= 4) hidden.push(value);
      hidden.sort((a, b) => b.length - a.length);
    },
    clean,
    /** Human lines, or the data as JSON with --json. */
    say(text, data) {
      io.stdout.write(`${clean(asJson ? JSON.stringify(data, null, 2) : text)}\n`);
    },
    /** A text written as it is, with or without --json. */
    raw(text) {
      io.stdout.write(`${clean(text)}\n`);
    },
    /** What is said beside the result, on the error output: nothing with --json, whose output stays data. */
    beside(text) {
      if (!asJson) io.stderr.write(`${clean(text)}\n`);
    },
    /** Steps shown as they run; nothing with --json. `onlyLive`: nothing either when no line can be redrawn. */
    steps({ onlyLive = false } = {}) {
      return tui.progress({ stream: io.stdout, live: ui.live, paint: ui.paint, quiet: asJson || (onlyLive && !ui.live) });
    },
    /** What is wrong (the code, the message, one defect per line), then what to do. */
    fail(code, message, defects = [], fix = null) {
      const text = asJson ? JSON.stringify({ error: { code, message, defects, fix } }, null, 2)
        : [`${red.red("error:")} ${red.bold(`${code}:`)} ${message}`, ...defects.map((d) => `- ${d}`), ...(fix ? [`${red.bold("fix:")} ${fix}`] : [])].join("\n");
      io.stderr.write(`${clean(text)}\n`);
      return 1;
    },
  };
}

const when = (epoch) => (typeof epoch === "number" ? `${new Date(epoch * 1000).toISOString().slice(0, 19).replace("T", " ")}Z` : "-");

function summary(fn, paint = tui.PLAIN) {
  const parts = [fn.version == null ? "no version" : `v${fn.version}`, fn.runtime ?? "-"];
  if (fn.events.length) parts.push(`events: ${fn.events.join(", ")}`);
  if (fn.tools.length) parts.push(`tools: ${fn.tools.join(", ")}`);
  if (fn.web?.url) parts.push(fn.web.url);
  return `${paint.bold(fn.name)}  ${parts.join("  ")}${listingLines(fn, paint)}`;
}

// Under a bot that has a listing: its public name and status, its wa.me link, its page when Technas shows it, and the
// QR code of the link.
function listingLines(fn, paint = tui.PLAIN) {
  const listing = fn.listing;
  if (!listing) return "";
  const lines = [`  listing: ${listing.name ?? "-"} (${listing.slug ?? "-"}), ${listing.status ?? "draft"}`];
  lines.push(listing.link ? `  link:    ${listing.link}` : "  link:    none yet (the bot is not opened on a WhatsApp number)");
  if (listing.page) lines.push(`  page:    ${listing.page}`);
  if (listing.link && listing.qr.length) lines.push(qrText(listing.qr, { color: paint.on }).split("\n").map((row) => `  ${row}`).join("\n"));
  return `\n${lines.join("\n")}`;
}

// The three questions of `technas init`, asked on a terminal when the command is given nothing.
async function askInit(io, paint) {
  const keys = tui.keyboard(io.stdin);
  try {
    const name = await tui.ask(keys, io.stdout, "Name of the bot", { fallback: "my_bot", paint,
      check: (answer) => (NAME_RE.test(answer) ? null : NAME_RULE) });
    const runtime = ["node", "python"][await tui.pick(keys, io.stdout, "Language", ["node", "python"], { paint })];
    // The complete python model is written by the python command: here it is not offered.
    const model = runtime === "node" ? await tui.pick(keys, io.stdout, "Model", ["simple", "complete", "menu"], { paint }) : 0;
    return { name, runtime, more: model === 1, menu: model === 2 };
  } catch (error) {
    if (error instanceof tui.Cancelled) throw new Usage("cancelled");
    throw error;
  } finally {
    keys.close();
  }
}

async function init(flags, args, out, io) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { paint } = out;
  // Questions only when nothing was given, and only where they can be answered.
  const web = Boolean(flags.web);
  if (web && flags.more) throw new Usage("--web and --more are two models: a web app, or the complete bot. Choose one");
  if (flags.menu && (web || flags.more)) throw new Usage("--menu, --more and --web are three models: a menu, the complete bot, or a web app. Choose one");
  const bare = !args.length && flags.runtime === undefined && flags.name === undefined && !flags.more && !flags.menu && !web;
  const answers = bare && out.ui.interactive ? (io.stdout.write(`${tui.state(paint.bold("Technas"), "a new bot")}\n`), await askInit(io, paint)) : null;
  const more = answers ? answers.more : Boolean(flags.more);
  const menu = answers ? answers.menu : Boolean(flags.menu);
  const runtime = answers?.runtime ?? flags.runtime ?? "node";
  // The complete model without a name: its own folder, under its own name.
  const directory = answers?.name ?? args[0] ?? (more && flags.name === undefined ? COMPLETE_NAME : ".");
  if (!RUNTIMES.includes(runtime)) throw new Usage("--runtime is node or python");
  if (more && runtime !== "node") {
    throw new Usage("--more with --runtime python is written by the python command: pip install \"technas>=0.6.1\", then technas init --more");
  }
  if (menu && runtime !== "node") {
    throw new Usage("--menu with --runtime python is written by the python command: pip install \"technas>=0.76.0\", then technas init --menu");
  }
  if (web && runtime !== "node") {
    throw new Usage("--web with --runtime python is written by the python command: pip install \"technas>=0.11.0\", then technas init --web");
  }
  let name = answers?.name ?? flags.name ?? path.basename(path.resolve(directory)).toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!NAME_RE.test(name)) {
    if (flags.name !== undefined) throw new Usage(`--name is ${NAME_RULE}`);
    name = web ? WEB_NAME : "my_bot";
  }
  const model = web ? `${runtime} web` : more ? `${runtime} more` : menu ? `${runtime} menu` : runtime;
  const entry = ENTRIES[model] ?? ENTRIES[runtime];
  const read = (template) => fs.readFileSync(new URL(`./templates/${template}`, import.meta.url), "utf8").replaceAll("__NAME__", name);
  // The manifest holds only what the code cannot say: everything else is read from the Bot object.
  const files = [[MANIFEST, `${JSON.stringify({ runtime, entree: entry }, null, 2)}\n`],
    ...TEMPLATES[model].map(([template, file]) => [file, read(template)])];
  // Where the packages of the bot are listed: deploy installs its `dependencies` in the archive.
  if (more || web || menu) files.push(["package.json", `${JSON.stringify({ name, private: true, type: "module", scripts: { test: "node --test" }, dependencies: {} }, null, 2)}\n`]);
  const created = [];
  const kept = [];
  for (const [file, content] of files) {
    const target = path.join(directory, ...file.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      // "wx": the file is created only if it does not exist. An existing file is never replaced.
      fs.writeFileSync(target, content, { flag: "wx" });
      created.push(file);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      kept.push(file);
    }
  }
  const lines = [];
  if (!answers) lines.push(tui.state(paint.bold("Technas"), `${web ? "web app" : "bot"} ${paint.bold(name)}`, `${runtime}${more ? ", the complete model" : menu ? ", a menu" : ""}`));
  lines.push("", ...tui.tree(directory, files.map(([file]) => ({ path: file, note: kept.includes(file) ? "kept (already there)" : "" })), paint));
  if (created.length) {
    const first = more ? "livraison" : menu ? "bonjour" : "42";
    const next = web ? [`Try it here: ${paint.bold(`technas run ${directory} --web`)}   ${paint.dim(`(then: curl http://127.0.0.1:${WEB_PORT}/api/tarifs)`)}`,
      `One request: ${paint.bold(`technas run ${directory} --get /api/tarifs`)}`,
      `Check it:    ${paint.bold(`technas check ${directory}`)}`,
      `Deploy it:   ${paint.bold(`technas deploy ${directory}`)}`,
      `Its tests:   ${paint.bold("node --test")}   ${paint.dim("(in the folder, with technas installed in the project)")}`,
      `Everything:  ${paint.bold("technas guide")}`]
      : [...(runtime === "python" ? ["First: pip install technas   (the python package: the bot imports technas.bot)"] : []),
      `Try it here: ${paint.bold(`technas run ${directory} --message "${first}"`)}`,
      `Talk to it:  ${paint.bold(`technas chat ${directory}`)}`,
      `Check it:    ${paint.bold(`technas check ${directory}`)}`,
      `Deploy it:   ${paint.bold(`technas deploy ${directory}`)}`,
      ...(more || menu ? [`Its tests:   ${paint.bold("node --test")}   ${paint.dim("(in the folder, with technas installed in the project)")}`] : []),
      `Everything:  ${paint.bold("technas guide")}`];
    lines.push("", ...tui.box("Next", next, paint));
  }
  out.say(lines.join("\n"), { directory, name, runtime, entry, created, kept });
  return 0;
}

// One run, as the person lives it: who spoke, what the bot answered, then the state and the journal.
function showRun(result, where, out, { event = null, raw = false, more = [], handoff = null, directory = "." } = {}) {
  if (raw) {
    // What travels to Technas, and nothing else: already data, whatever --json says.
    out.raw(JSON.stringify(result.response ?? null, null, 2));
    return result.ok ? 0 : 1;
  }
  const { paint } = out;
  const lines = [...tui.asked(event, paint), ...tui.answered(result.response, paint, event, handoff)];
  // What Technas replaces to send this answer on the channel of the person: nothing on WhatsApp.
  const channel = typeof event?.type === "string" && event.type.endsWith(".message") ? event.type.slice(0, -".message".length) : event?.channel;
  lines.push(...channelFallbacks(result.response, channel).map((sentence) => paint.dim(`on ${channel}: ${sentence}`)));
  if (result.ok) {
    // A reminder asked with ctx.later: played here with --due; during a try at Technas, it is not kept.
    const following = event?.type === DUE_EVENT || event?.type === CALLBACK_EVENT ? (Number(event.attempt) || 1) + 1 : 1;
    // Asked during a call: played with --channel call, the person still on the line.
    const onCall = ["call.start", "call.speech", "call.keys"].includes(event?.type) || event?.channel === "call";
    lines.push(...(where === "local" ? tui.askedLater(result.response, paint, `technas run ${directory}`, following, onCall)
      : [...tui.askedLater(result.response, paint), ...(tui.later(result.response).length ? [paint.dim("a reminder asked during a try is not kept: nothing comes back")] : [])]));
    // A return address asked with ctx.callback: played here with --callback; during a try at Technas, it is not kept.
    lines.push(...(where === "local" ? tui.askedCallbacks(result.response, paint, `technas run ${directory}`, following, onCall)
      : [...tui.askedCallbacks(result.response, paint),
        ...(tui.callbacks(result.response).length ? [paint.dim("a return address asked during a try is not kept: nothing comes back")] : [])]));
  }
  lines.push(tui.state(tui.outcome(result.outcome ?? (result.ok ? "ok" : "failed"), paint), where, result.ms == null ? "" : paint.dim(`${result.ms} ms`)));
  if (result.logs) lines.push(paint.dim("logs:"), ...result.logs.split(/\r?\n/).filter(Boolean).map((line) => paint.dim(`  ${line}`)));
  out.say([...lines, ...more].join("\n"), result);
  return result.ok ? 0 : 1;
}

/** The colour of a status: green under 400, yellow under 500, red from 500. */
const statusPaint = (status, paint) => (status >= 500 ? paint.red(String(status)) : status >= 400 ? paint.yellow(String(status)) : paint.green(String(status)));

/** The method and the path of a request, with its query: "GET /api/tarifs?jour=2026-12-20". */
function requestLine(event) {
  const query = new URLSearchParams(event.query ?? {}).toString();
  return `${event.method} ${event.path}${query ? `?${query}` : ""}`;
}

// One request of a web app and its answer: the request, the status, the JSON, then the outcome and the journal.
function showRequest(result, where, out, { event, raw = false, more = [] }) {
  if (raw) {
    out.raw(JSON.stringify(result.response ?? null, null, 2));
    return result.ok ? 0 : 1;
  }
  const { paint } = out;
  const answered = result.ok && result.response !== null && typeof result.response === "object";
  const lines = [paint.bold(requestLine(event)), ...(event.body == null ? [] : [paint.dim(JSON.stringify(event.body))]),
    ...(answered ? [statusPaint(result.response.status, paint), ...JSON.stringify(result.response.json ?? null, null, 2).split("\n")]
      : [paint.yellow(`${tui.WARNING} the visitor would receive 502: { "error": "unavailable" }`)]),
    tui.state(tui.outcome(result.outcome ?? (result.ok ? "ok" : "failed"), paint), where, result.ms == null ? "" : paint.dim(`${result.ms} ms`))];
  if (result.logs) lines.push(paint.dim("logs:"), ...result.logs.split(/\r?\n/).filter(Boolean).map((line) => paint.dim(`  ${line}`)));
  out.say([...lines, ...more].join("\n"), result);
  return result.ok ? 0 : 1;
}

/** What `check` and `deploy` say of the routes and of the origins of a web app. */
function webRows(web) {
  const routes = Array.isArray(web?.routes) ? web.routes : [];
  const origins = Array.isArray(web?.origines) ? web.origines : [];
  return [["routes", routes.map((route) => `${route.method} ${route.path}`).join(", ") || "none"],
    ["origins", origins.includes("*") ? ORIGINS_ANY : origins.join(", ") || ORIGINS_NONE]];
}

/** The first request worth a try: a GET without a parameter when the app has one. */
function firstRequest(web) {
  const routes = Array.isArray(web?.routes) ? web.routes : [];
  const route = routes.find((one) => one.method === "GET" && !one.path.includes("{")) ?? routes.find((one) => !one.path.includes("{")) ?? routes[0];
  return route ? `--${route.method.toLowerCase()} ${route.path}` : "--get /";
}

// `technas run --web`: the web app of a folder, served on this machine until the person leaves.
async function serveWeb(flags, directory, out, io) {
  if (flags.port !== undefined && !/^[0-9]{1,5}$/.test(flags.port)) throw new Usage("--port is a whole number, e.g. --port 8787");
  const secrets = pairs(flags.secrets, "--secret");
  for (const value of Object.values(secrets)) out.hide(value);
  const { paint } = out;
  const write = (text, data) => io.stdout.write(`${out.clean(out.asJson ? JSON.stringify(data) : text)}\n`);
  const served = await serve(directory, { port: flags.port === undefined ? WEB_PORT : Number(flags.port), secrets,
    key: secretOf(io),
    onRequest(request) {
      const { logs, ...told } = request;
      const lines = [tui.state(`${paint.bold(request.method)} ${request.path}`, statusPaint(request.status, paint), request.note, paint.dim(`${request.ms} ms`)),
        ...logs.split(/\r?\n/).filter(Boolean).map((line) => paint.dim(`  ${line}`))];
      write(lines.join("\n"), { ...told, logs });
    } });
  const stop = io.stop ?? new AbortController();
  const onInterrupt = () => stop.abort();
  if (!io.stop) {
    process.once("SIGINT", onInterrupt);
    process.once("SIGTERM", onInterrupt);
  }
  try {
    const width = Math.max(...served.routes.map((route) => route.method.length));
    write([tui.state(paint.bold("Technas web"), paint.bold(served.name), "on this machine, nothing is sent"),
      `Listening on ${paint.bold(served.url)}`,
      ...served.routes.map((route) => `  ${route.method.padEnd(width)}  ${route.path}`),
      ...tui.table([["origins", served.origins.includes("*") ? ORIGINS_ANY : served.origins.join(", ") || ORIGINS_NONE]], paint),
      paint.dim(`Try it: curl ${served.url}${served.routes.find((route) => route.method === "GET" && !route.path.includes("{"))?.path ?? served.routes[0].path}`),
      paint.dim("The code is read again at each request. Ctrl-C stops."), ""].join("\n"),
    { url: served.url, port: served.port, name: served.name, routes: served.routes, origins: served.origins });
    await new Promise((resolve) => {
      if (stop.signal.aborted) resolve();
      else stop.signal.addEventListener("abort", resolve, { once: true });
    });
  } finally {
    if (!io.stop) {
      process.off("SIGINT", onInterrupt);
      process.off("SIGTERM", onInterrupt);
    }
    await served.close();
  }
  return 0;
}

/** True when the answer hands the conversation over: a written hand-off, or a call that ends with one. */
const handsOver = (response) => response !== null && typeof response === "object"
  && ((Array.isArray(response.actions) && response.actions.some((action) => action?.type === "humain")) || response.fin === "humain");

/** The sender of an event, without a "+" in front; null when the event has none. */
const personOf = (event) => String(event?.from ?? "").replace(/^\++/, "") || null;

/** True when our AI leads the voice calls of this bot: it was built with `calls: Calls.AI`. */
const ledByAi = (manifest) => manifest?.appels?.mode === "ia";

// How long `technas run . --call-stream` waits for a reader before it gives up, in milliseconds.
export const STREAM_WAIT = { ms: 120000 };

/**
 * `technas run . --call-stream`: a call starts, and its live stream is served on this machine, in the very format
 * of Technas, for the reader your server runs. The bot receives call.stream as in a real call.
 */
async function runStream(flags, directory, out, event, play) {
  const stream = await import("./stream.js");
  const manifest = await readManifest(directory);
  const declared = (manifest.evenements ?? []).includes("call.stream") && manifest.flux !== null && typeof manifest.flux === "object" ? manifest.flux : null;
  if (declared === null) throw new Usage("this bot declares no stream: add bot.callStream({ audio: true }) (and video: true for the images), then technas run . --call-stream");
  if (flags.streamAudio !== undefined && declared.audio === false) throw new Usage("--stream-audio: this bot asks for no sound, bot.callStream({ audio: false }). Write audio: true");
  if (flags.streamVideo !== undefined && !declared.video) throw new Usage("--stream-video: this bot asks for no image. Write bot.callStream({ video: true })");
  let seconds;
  if (flags.streamSeconds !== undefined) {
    seconds = Number(flags.streamSeconds);
    if (!/^\d+(\.\d+)?$/.test(String(flags.streamSeconds).trim()) || !(seconds > 0) || seconds > 3600) {
      throw new Usage("--stream-seconds is how long the stream plays, more than 0 and an hour at most, e.g. --stream-seconds 10");
    }
  }
  let port = 0;
  if (flags.streamPort !== undefined) {
    port = Number(flags.streamPort);
    if (!/^\d+$/.test(String(flags.streamPort).trim()) || port < 1 || port > 65535) throw new Usage("--stream-port is a port of this machine, e.g. --stream-port 8788");
  }
  const sendAudio = declared.entrant?.audio === true;
  const sendVideo = declared.entrant?.video === true;
  let played;
  try {
    played = await stream.replay({ audio: declared.audio !== false ? flags.streamAudio ?? true : false, video: declared.video ? flags.streamVideo ?? true : false,
      fps: declared.images_par_s ?? stream.DEFAULT_FPS, seconds, port, sendAudio, sendVideo });
  } catch (error) {
    if (!(error instanceof stream.StreamError)) throw error;
    // What is wrong is said under the name of its option.
    const option = /WAV|sound/.test(error.message) && flags.streamAudio !== undefined ? "--stream-audio: "
      : /JPEG/.test(error.message) && flags.streamVideo !== undefined ? "--stream-video: " : /port/.test(error.message) ? "--stream-port: " : "";
    throw new Usage(`${option}${error.message.replace(/^replay\(\{ port: \d+ \}\): /, "").replace(/\.$/, "")}`);
  }
  out.hide(played.secret);
  out.hide(played.id);
  const paint = out.ui.paintError;
  try {
    const code = await play({ ...event, stream: played.toEvent() });
    if (code !== 0) return code;
    const carried = [played.audio ? "the sound" : null, played.video ? `${played.fps} images a second` : null].filter(Boolean).join(" and ");
    const taken = [sendAudio ? "sound (stream.sendAudio, stream.flush)" : null, sendVideo ? "images (stream.sendVideo)" : null].filter(Boolean).join(" and ");
    out.beside(`${tui.state(paint.bold("stream"), `served at ${played.url}`, "on this machine only")}\n`
      + `${paint.dim(`It ${carried ? `carries ${carried}` : "carries nothing, your server only sends"}, for ${played.seconds} s once your reader connects: connect(url, secret) of technas/stream, with the url and the secret `
        + `your bot.onCallStart just received in call.stream. ${taken ? `It takes the ${taken} your server sends, with the bounds of Technas, and counts them; it plays none. ` : ""}Ctrl-C stops.`)}\n`);
    const giveUp = Date.now() + STREAM_WAIT.ms;
    let over = false;
    played.finished.then(() => { over = true; });
    while (!over) {
      if (!played.reading && (played.connections || Date.now() > giveUp)) break;      // the reader left before the end, or none came
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    if (!played.connections) {
      out.beside(`${paint.yellow(`no reader came${played.refused ? ` (${played.refused} refused: wrong address or secret)` : ""}: in bot.onCallStart, give call.stream.url and `
        + "call.stream.secret to your server, which calls connect(url, secret) of technas/stream.")}\n`);
      return 1;
    }
    out.beside(`${tui.state(over ? "stream ended" : "stream stopped", `${played.connections} reader${played.connections === 1 ? "" : "s"}, `
      + `${played.audioFrames.toLocaleString("en-US")} frames of sound, ${played.images.toLocaleString("en-US")} image${played.images === 1 ? "" : "s"}`)}\n`);
    if (sendAudio || sendVideo) {
      out.beside(`${tui.state("received", `${played.receivedAudioSeconds.toFixed(2)} s of sound in ${played.receivedAudioFrames.toLocaleString("en-US")} `
        + `frame${played.receivedAudioFrames === 1 ? "" : "s"}, ${played.receivedImages.toLocaleString("en-US")} image${played.receivedImages === 1 ? "" : "s"}, `
        + `${played.receivedFlushes.toLocaleString("en-US")} flush${played.receivedFlushes === 1 ? "" : "es"}`,
      `${played.receivedIgnored.toLocaleString("en-US")} ignored, ${played.receivedDropped.toLocaleString("en-US")} sent too fast`)}\n`);
    }
    return 0;
  } finally {
    await played.close();
  }
}

// What `check` says of the stream of a call: what your server reads, and what it may send.
function streamRow(manifest) {
  if (!(manifest?.evenements ?? []).includes("call.stream")) return "";
  const flux = manifest.flux ?? {};
  const carried = [flux.audio !== false ? "the sound" : null, flux.video ? `${flux.images_par_s ?? 5} images a second` : null].filter(Boolean).join(" and ");
  const sent = [flux.entrant?.audio === true ? "sound" : null, flux.entrant?.video === true ? "images" : null].filter(Boolean).join(" and ");
  return (carried || !sent ? `; your server reads ${carried || "the stream"} of each call live (callStream)${flux.audio !== false ? ", and the caller is told first that the call is listened to" : ""}` : "")
    + (sent ? `; your server may send ${sent} into each call (callStream)` : "")
    + (flux.entrant?.audio === true && flux.entrant.coupure === false ? "; that sound keeps playing when the caller cuts in (interruptible: false)" : "");
}

/** What `check` and `deploy` say of voice calls: who answers the phone. No row for a bot that takes no call. */
function callsRow(manifest) {
  const keys = (manifest?.evenements ?? []).includes("call.keys");
  const video = ((manifest?.evenements ?? []).includes("call.video")
    ? `; in a video call your code sees an image of the camera every ${manifest.camera?.intervalle_s ?? 5} s (onCallVideo)` : "")
    + ((manifest?.evenements ?? []).includes("call.camera") ? "; your code is told when the caller turns the camera off or back on (onCallCamera)" : "")
    + ((manifest?.evenements ?? []).includes("call.microphone") ? "; your code is told when the caller mutes the microphone or opens it again (onCallMicrophone)" : "")
    + ((manifest?.evenements ?? []).includes("call.interrupted") ? "; your code is told when the caller cuts the assistant off (onCallInterrupted)" : "")
    + ((manifest?.evenements ?? []).includes("call.stream_state") ? "; your code is told when your server connects to the live stream or leaves it, when another client is refused and when a person stops it (onCallStream)" : "")
    + ((manifest?.evenements ?? []).includes("call.show") ? "; your code may show an image in a video call on Technas Chat (callShow)" : "")
    + streamRow(manifest);
  if (ledByAi(manifest)) {
    const tools = (manifest.outils ?? []).length;
    const parts = [...(tools ? [`your ${tools} tool${tools === 1 ? "" : "s"}`] : []), ...(manifest.consignes ? ["your instructions"] : [])];
    return [["calls", `our AI answers the phone with ${parts.join(" and ")}${keys ? "; your code answers the keys pressed (onCallKeys)" : ""}${video}`]];
  }
  if (!(manifest?.evenements ?? []).includes("call.speech")) return [];
  return [["calls", `your code answers each turn (onCallSpeech)${keys ? " and the keys pressed (onCallKeys)" : ""}${video}`]];
}

/**
 * What `check` and `deploy` say of a bot called back by its reminders (ctx.later, onDue) or by a server of yours
 * (ctx.callback, onCallback). No row without them.
 */
function laterRow(manifest, deployed = false) {
  const events = manifest?.evenements ?? [];
  return [...(events.includes(DUE_EVENT) ? [["reminders", "your code is called back after ctx.later (onDue); played again 2 times at most if it fails"]] : []),
    ...(events.includes(CALLBACK_EVENT) ? [["callbacks", "a server of yours calls the address of ctx.callback once, or it expires (onCallback)"]] : [])];
}

/** What `run` and `chat` say, once, of a bot whose calls are led by our AI: what is played on this machine. */
const callsHere = (directory) => `calls: our AI answers the phone with the tools of this bot. Play a tool here: technas run ${directory} --tool NAME --arg KEY=VALUE. The voice itself is not simulated.`;
/** The same for `invoke`, said when Technas refuses a call turn: the bot in service may be one whose calls are led by our AI. */
const callsInService = (name) => `When our AI answers the phone (calls: Calls.AI), no call turn reaches your code. Play a tool of the version in service: technas invoke ${name} --tool NAME --arg KEY=VALUE. The voice itself is not simulated.`;

/** What `check` and `deploy` say of the team: its contacts, or, in yellow, that the account owner is told. */
const teamRow = (manifest, paint) => {
  const email = typeof manifest?.equipe?.email === "string" ? manifest.equipe.email : null;
  const number = typeof manifest?.equipe?.whatsapp === "string" ? manifest.equipe.whatsapp : null;
  if (!email && !number) return ["team", paint.yellow(TEAM_NONE)];
  const minutes = silenceOf(manifest.equipe);
  const silence = minutes === null ? "" : minutes === 0 ? ", never silent" : `, silent ${minutes} min`;
  if (!number) return ["team", `${email} ${TEAM_TOLD}${silence}`];
  const told = `+${number} (WhatsApp when its 24 h window is open)`;
  if (!email) return ["team", told + silence];
  return ["team", `${email} · ${told}, ${manifest.equipe.avis === "le_premier" ? "first" : "both"}${silence}`];
};

const size = tui.weight;
const ARCHIVE_MOST = 10 * 1024 * 1024;
const STEPS = { read: "Read the bot", install: "Install the packages", pack: "Pack", send: "Send", serve: "Put in service", key: "Store the key",
  latest: "Read the latest version", upgrade: "Install with npm" };

/** True when the entry file of this folder is written with technas/web: what `check` and `deploy` read is then an app, not a bot. */
async function holdsWebApp(directory) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  try {
    const { entree } = JSON.parse(fs.readFileSync(path.join(directory, MANIFEST), "utf8"));
    return /["']technas\/web["']/.test(fs.readFileSync(path.join(directory, String(entree)), "utf8"));
  } catch {
    return false;
  }
}
const WEB_STEPS = { ...STEPS, read: "Read the app" };

/** What `check`, `deploy` and `upgrade` tell as they go, drawn as steps. */
function watcher(out, { onlyLive = false, labels = STEPS } = {}) {
  const steps = out.steps({ onlyLive });
  const { paint } = out;
  let step = null;
  let turning = null;
  const settle = () => {
    if (turning) clearInterval(turning);
    turning = null;
  };
  const detail = (name, d) => {
    if (name === "read") return d.manifest ? tui.state(paint.bold(d.manifest.nom), `${d.manifest.runtime} (${d.manifest.entree})`) : "";
    if (name === "install") return !d.packages?.length ? "none to install" : `${d.packages.join(", ")}${d.cached ? " (kept from the last time)" : ""}`;
    if (name === "pack") return tui.state(`${tui.bar(d.bytes ?? 0, ARCHIVE_MOST)} ${size(d.bytes ?? 0)} of ${size(ARCHIVE_MOST)}`, `${d.files} files`);
    if (name === "send") return size(d.bytes ?? 0);
    if (name === "serve") return d.version == null ? "" : `v${d.version}`;
    if (name === "key") return "TECHNAS_SECRET, for ctx.technas";
    if (name === "latest") return d.latest ?? "";
    if (name === "upgrade") return d.latest ? `technas ${d.latest}` : "";
    return "";
  };
  return {
    stop() {
      settle();
      steps.stop();
    },
    /** The command worked: the steps held (when nothing could be redrawn) are written now. */
    shown() {
      steps.flush();
    },
    onStep(name, state, details = {}) {
      if (state === "start") {
        step = steps.start(labels[name] ?? name);
        // The names of the packages pass one by one while npm works.
        const names = details.packages ?? [];
        if (names.length) {
          let at = 0;
          step.note(names[0]);
          turning = setInterval(() => step?.note(names[++at % names.length]), 600);
          turning.unref?.();
        } else if (details.command) step.note(details.command);
        return;
      }
      settle();
      const mine = step ?? steps.start(labels[name] ?? name);
      step = null;
      if (state === "done") mine.done(detail(name, details), { timed: name !== "serve" && !(name === "install" && !details.packages?.length) });
      else mine.fail();
    },
  };
}

// The closing line of a deploy: one of these, never the same joke twice in a row by design of chance.
const CLOSING = [
  "It is live. WhatsApp will not know what hit it.",
  "In service. Go write it a message, it gets lonely.",
  "Shipped. The bot says thanks, in under three seconds.",
  "Deployed. No server was harmed: there was none to mind.",
  "Up and answering. You may now take the credit.",
  "Live. If it misbehaves: technas rollback, and nobody saw a thing.",
];

/** The files of `ctx.db` on this machine, as they are now: compared before and after a run ("" when there is none). */
async function databaseMarks(directory) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  return ["db.json", "db.sqlite"].map((name) => fs.statSync(path.join(directory, LOCAL_DIRECTORY, name), { throwIfNoEntry: false }))
    .map((found) => (found ? `${found.mtimeMs}:${found.size}` : "")).join("|").replace(/^\|$/, "");
}

/** The memory `run` keeps for local conversations: forget the one of this number. */
async function forget(directory, sender) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const file = path.join(directory, LOCAL_DIRECTORY, "state.json");
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    delete kept[sender];
    fs.writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
  } catch { /* nothing kept yet */ }
}

// `technas chat`: the bot of a folder, played here message after message, until the person leaves.
async function chat(flags, [directory = "."], out, io) {
  const { paint, ui } = out;
  if (!ui.interactive) {
    return out.fail("not_a_terminal", "`technas chat` is a live conversation: it needs a terminal, on the input and on the output, and no --json.", [],
      `Play one message instead: technas run ${directory} --message "…" (add --json for a program).`);
  }
  const secrets = pairs(flags.secrets, "--secret");
  for (const value of Object.values(secrets)) out.hide(value);
  const { from = "22890000000" } = senderOf(flags);
  const who = flags.senderName ?? "Test";
  const key = secretOf(io);
  // Read once before the first word: a bot that does not load says so now.
  const manifest = await readManifest(directory);
  const settings = await settingsOf(flags, directory);
  const write = (lines) => io.stdout.write(`${out.clean(lines.join("\n"))}\n`);
  write([tui.state(paint.bold("Technas chat"), paint.bold(manifest.nom), "on this machine, nothing is sent"),
    paint.dim(`Write a message and press enter. ${CHAT.Media} FILE sends a file, ${CHAT.Reset} forgets the memory, Ctrl-C leaves.`),
    ...(await databaseMarks(directory) ? [paint.dim(`ctx.db starts with what the last tries left (start over: rm ${directory}/${LOCAL_DIRECTORY}/db.*).`)] : []),
    ...((manifest.evenements ?? []).includes("call.keys") ? [paint.dim(`${CHAT.Keys} 1234 plays keys pressed during a call (then timeout or max to end them otherwise than by #).`)] : []),
    ...((manifest.evenements ?? []).includes(DUE_EVENT) ? [paint.dim(`A reminder (ctx.later) plays after its delay; ${CHAT.Due} plays it now.`)] : []),
    ...((manifest.evenements ?? []).includes(CALLBACK_EVENT) ? [paint.dim(`A return address (ctx.callback) is on example.com: ${CHAT.Callback} BODY_JSON plays the call `
      + `of your server, ${CHAT.Callback} alone its expiry.`)] : []),
    ...(ledByAi(manifest) ? [paint.dim(callsHere(directory))] : []), ""]);
  const keys = tui.keyboard(io.stdin);
  const steps = tui.progress({ stream: io.stdout, live: ui.live, paint });
  let buttons = [];
  // The question of `buttons` is answered in words ({ freeText: true }): nothing typed is read as one of them.
  let free = false;
  let turns = 0;
  // After a hand-off the team has the conversation, as in production: the bot stays silent until /handback.
  let handed = false;
  // The reminders asked with ctx.later, as Technas keeps them: { at: when it is due (ms), attempt, data, key }.
  let reminders = [];
  // The return addresses asked with ctx.callback: { at: when it expires (ms), attempt, data, key }.
  let returns = [];

  // One run of the bot, shown as the person lives it. `attempt`: the place of a reminder in its chain (0: a message).
  const play = async (event, attempt = 0) => {
    // Played by Technas, not written by the person.
    const due = event.type === DUE_EVENT || event.type === CALLBACK_EVENT;
    const waiting = steps.start(`${tui.BOT} is writing`);
    let result;
    try {
      result = await run(directory, event, { secrets, key, settings, profile: await profileFor(directory, event, undefined) });
      await profileAfter(directory, event, result);
    } finally {
      waiting.clear();
    }
    turns += 1;
    const options = result.response?.actions?.at?.(-1);
    const offered = result.ok && options?.type === "choix" && Array.isArray(options.options) ? options.options : [];
    // A reminder that says nothing keeps the buttons of the last answer; one that is not sent too.
    if (!due || (result.ok && !handed && offered.length)) {
      buttons = offered;
      free = offered.length > 0 && options.libre === true;
    }
    const answer = [...(due ? tui.asked(event, paint) : []), ...tui.answered(result.response, paint, event.type === "call.keys" || due ? event : null)];
    const handsNow = result.ok && handsOver(result.response) && !(due && handed);
    if (handsNow) {
      handed = silenceOf(manifest.equipe) !== 0;     // 0: the team is told, the bot is never silent
      buttons = [];
    }
    // The memory goes to the margin with the journal: what the person reads stays on its own.
    const said = result.response && "etat" in result.response ? answer.slice(0, -1) : answer;
    const aside = [...(result.response && "etat" in result.response ? [tui.strip(tui.memory(result.response.etat))] : []),
      ...result.logs.split(/\r?\n/).filter(Boolean).map((text) => tui.state("log", text))];
    let asked = result.ok ? tui.later(result.response) : [];
    let claimed = result.ok ? tui.callbacks(result.response) : [];
    const cancel = result.ok && result.response?.annuler;
    if (cancel && typeof cancel === "object") {
      // As Technas reads the answer: what it cancels first, then what it asks.
      const before = reminders.length + returns.length;
      reminders = cancelled(reminders, cancel.rappels);
      returns = cancelled(returns, cancel.retours);
      const gone = before - reminders.length - returns.length;
      aside.push(gone ? `cancelled: ${gone} waiting` : "cancelled: nothing was waiting under it");
    }
    if ((asked.length || claimed.length) && attempt >= LATER_CHAIN) {
      aside.push(paint.yellow(`${tui.WARNING} this one is the ${LATER_CHAIN}th of its chain: Technas refuses the reminder or return address it asks`));
      asked = [];
      claimed = [];
    }
    for (const [asks, data, key] of asked) {
      const replaced = key ? reminders.length - (reminders = cancelled(reminders, [key])).length : 0;
      // Technas pushes a delay too short for the chain.
      const seconds = Math.max(asks, laterInterval(attempt + 1));
      reminders.push({ at: Date.now() + seconds * 1000, attempt: attempt + 1, data, key });
      aside.push(`reminder in ${tui.spanSeconds(seconds)}${replaced ? `, replaces ${key}` : ""}  (${CHAT.Due} plays it now)`);
    }
    for (const [seconds, data, key] of claimed) {
      const replaced = key ? returns.length - (returns = cancelled(returns, [key])).length : 0;
      returns.push({ at: Date.now() + seconds * 1000, attempt: attempt + 1, data, key });
      aside.push(`callback waits ${tui.spanSeconds(seconds)} at ${LOCAL_CALLBACK}***${replaced ? `, replaces ${key}` : ""}  `
        + `(${CHAT.Callback} BODY_JSON plays the call, ${CHAT.Callback} its expiry)`);
    }
    write([...said, ...tui.margin(aside, paint),
      `  ${paint.dim("│")} ${tui.state(tui.outcome(result.outcome, paint), result.ms == null ? "" : paint.dim(`${result.ms} ms`), handsNow ? paint.yellow(tui.WITH_TEAM) : "")}`,
      ...(handsNow && !manifest.equipe ? [`  ${paint.dim("│")} ${paint.yellow(tui.NO_TEAM)}`] : []),
      ...(result.ok ? [] : [`  ${paint.dim("│")} ${paint.yellow(due ? `${tui.WARNING} nothing is sent: Technas plays it again after 30 s, then 2 min (2 times at most)`
        : `${tui.WARNING} the person would receive the fallback: ${manifest.repli ?? "the default sentence of Technas"}`)}`]), ""]);
  };

  // Plays the reminders that are due (`every`: all of them, now), in the order they fall due.
  const remind = async (every = false) => {
    reminders.sort((a, b) => a.at - b.at);
    while (reminders.length && (every || reminders[0].at <= Date.now())) {
      const { attempt, data, key: named } = reminders.shift();
      // After a hand-off the team has the conversation: the bot runs, nothing it returns is sent.
      const event = { ...dueEvent(data, { from, attempt, key: named ?? undefined, name: who }), can_reply: !handed, blocked: handed ? "handed_over" : null, reply_window_s: handed ? 0 : 85500 };
      await play(event, attempt);
    }
    // A return address nobody called before it expires: played once, expired.
    returns.sort((a, b) => a.at - b.at);
    while (returns.length && returns[0].at <= Date.now()) {
      const { attempt, data, key: named } = returns.shift();
      await callBack(null, attempt, data, true, named);
    }
  };

  // Plays a return address: called by your server with this body, or expired.
  const callBack = async (body, attempt, data, expired = false, named = null) => {
    const event = { ...callbackEvent(body, { from, data, expired, attempt, key: named ?? undefined, name: who }), can_reply: !handed, blocked: handed ? "handed_over" : null,
      reply_window_s: handed ? 0 : 85500 };
    await play(event, attempt);
  };

  try {
    for (;;) {
      await remind();
      const waiting = [...reminders, ...returns];
      const wakeAt = waiting.length ? Math.min(...waiting.map((one) => one.at)) : null;
      const typed = await tui.line(keys, io.stdout, who, buttons.map((button) => button.titre), { paint, wakeAt });
      if (typed === null) break;
      // A reminder is due: it speaks, then the person writes again.
      if (typed.woken) continue;
      if (typed.text === CHAT.Quit || typed.text === CHAT.Exit) break;
      if (typed.text === CHAT.Due) {
        if (!reminders.length) write([...tui.margin(["no reminder is waiting: ctx.later(…) asks one"], paint), ""]);
        await remind(true);
        continue;
      }
      if (typed.text === CHAT.Callback || typed.text?.startsWith(`${CHAT.Callback} `)) {
        // /callback {"ok": true}: your server calls the oldest address waiting; /callback alone: it expires.
        const written = typed.text.slice(CHAT.Callback.length).trim();
        let body = null;
        try {
          body = written ? JSON.parse(written) : null;
        } catch {
          write([...tui.margin([paint.yellow(`${tui.WARNING} ${CHAT.Callback} is followed by the body your server sends, as JSON: ${CHAT.Callback} {"ok": true}`)], paint), ""]);
          continue;
        }
        if (!returns.length) {
          write([...tui.margin(["no return address is waiting: ctx.callback(…) asks one"], paint), ""]);
          continue;
        }
        returns.sort((a, b) => a.at - b.at);
        const { attempt, data, key: named } = returns.shift();
        try {
          await callBack(body, attempt, data, !written, named);
        } catch (error) {
          if (!(error instanceof TechnasError)) throw error;
          returns.push({ at: Date.now() + 60_000, attempt, data, key: named });
          write([...tui.margin([paint.yellow(`${tui.WARNING} ${error.message}`)], paint), ""]);
        }
        continue;
      }
      if (typed.text === CHAT.Reset) {
        await forget(directory, from);
        buttons = [];
        reminders = [];
        returns = [];
        write(tui.margin([tui.state("memory", "forgotten")], paint));
        continue;
      }
      if (typed.text === CHAT.Handback) {
        write(tui.margin([handed ? tui.state("handed back", "the bot answers again") : "no one is with your team: the bot answers"], paint));
        handed = false;
        continue;
      }
      if (handed) {
        // Not played: in production the bot would stay silent, and the message would go to the team.
        write([...tui.margin([`${tui.WITH_TEAM}: the bot stays silent  (${CHAT.Handback} gives it back)`], paint), ""]);
        continue;
      }
      let event;
      if (typed.text === CHAT.Keys || typed.text?.startsWith(`${CHAT.Keys} `)) {
        // /keys 1234 [timeout|max]: keys pressed during a call, as onCallKeys receives them.
        const [pressed = "", end, ...more] = typed.text.slice(CHAT.Keys.length).trim().split(/\s+/);
        const wrong = !(manifest.evenements ?? []).includes("call.keys") ? NO_KEYS
          : more.length || (end !== undefined && !KEYS_ENDS.includes(end)) || !/^[0-9*#]*$/.test(pressed) || pressed.length > KEYS_MOST
            ? `${CHAT.Keys} 1234 plays the keys 1234 then #; ${CHAT.Keys} 1234 timeout or max ends them otherwise (${KEYS_MOST} keys at most, among 0-9, * and #)` : null;
        if (wrong) {
          write([...tui.margin([`${tui.WARNING} ${wrong}`], paint), ""]);
          continue;
        }
        event = callKeysEvent(pressed, { from, end });
        write(tui.asked(event, paint));
      } else if (typed.text === CHAT.Media || typed.text?.startsWith(`${CHAT.Media} `)) {
        // /media FILE, then a caption if one follows. A name with spaces is read whole when the file exists.
        const rest = typed.text.slice(CHAT.Media.length).trim();
        const [first = "", ...words] = rest.split(/\s+/);
        const found = !rest ? null : await mediaFromFile(rest).then((media) => ({ media, caption: "" }),
          () => mediaFromFile(first).then((media) => ({ media, caption: words.join(" ") }), () => null));
        if (!found) {
          write([...tui.margin([`${tui.WARNING} ${rest ? `there is no file at ${first}` : "name a file of this machine"}: ${CHAT.Media} ./photo.jpg (a caption may follow)`], paint), ""]);
          continue;
        }
        if (manifest.medias !== true) {
          write([...tui.margin([`${tui.WARNING} ${NO_MEDIA}`], paint), ""]);
          continue;
        }
        event = messageEvent(found.caption, { from, name: who, media: found.media });
        // What the person sent, as the bot receives it: its kind, its name, its weight.
        write(tui.asked(event, paint));
      } else {
        let picked = typed.choice === undefined ? null : buttons[typed.choice];
        let written = null;
        if (!picked && buttons.length && !free && typed.text) {
          // As on WhatsApp: the title of a button written instead of tapped is read as the tap (no AI).
          const found = matchTyped(typed.text, buttons.map((b) => ({ id: b.id, title: b.titre })));
          if (found) {
            [picked, written] = [buttons.find((b) => b.id === found.option.id), typed.text];
            write(tui.margin([`typed, read as the button [ ${picked.titre} ] (as on WhatsApp)`], paint));
          }
        }
        // As the channel sends a button: its title as the text, its id as the choice.
        event = messageEvent(picked ? picked.titre : typed.text, { from, name: who, choice: picked?.id, choiceTyped: written });
      }
      await play(event);
    }
  } finally {
    steps.stop();
    keys.close();
  }
  write([paint.dim(tui.state("Conversation over", `${turns} message${turns === 1 ? "" : "s"}`, `next: technas check ${directory}`))]);
  return 0;
}

// The commands that need neither a secret nor Technas.
const LOCAL_COMMANDS = {
  async guide(flags, args, out) {
    out.say(guideText(out.paint), GUIDE);
    return 0;
  },
  init,
  chat,
  async run(flags, [directory = "."], out, io) {
    if (flags.web) {
      const given = ["message", "choice", "tool", "media", "location", "callSpeech", "callKeys", "keysEnd", "callVideo", "videoAt", "callCamera", "cameraAt", "callMicrophone", "microphoneAt", "interruptedAt", "callStreamState", "streamAudio", "streamVideo", "streamSeconds", "streamPort", "due", "attempt", "key", "callback", "expired", "status", "schedule", "beforeReply", "toolCall", "afterReply", "unknown", "data", ...Object.keys(WEB_REQUESTS)]
        .some((name) => flags[name] !== undefined) || flags.callStart || flags.callStream || flags.callInterrupted || flags.canShow || flags.callEnd || flags.raw;
      if (given) throw new Usage("--web serves the app and waits for requests: it goes alone (with --port and --secret). One request without a server: technas run . --get /api/tarifs");
      return serveWeb(flags, directory, out, io);
    }
    if (flags.port !== undefined) throw new Usage("--port goes with --web: technas run . --web --port 8787");
    const first = await eventOf(flags, undefined, "run");
    const secrets = pairs(flags.secrets, "--secret");
    for (const value of Object.values(secrets)) out.hide(value);
    if (flags.callStream) return runStream(flags, directory, out, first, (event) => LOCAL_COMMANDS.runOnce(flags, directory, out, io, event, secrets));
    let event = first;
    if (event.type === "call.start" && !("stream" in event)) {
      // As Technas offers it to a bot with bot.callStream: on example.com here. Its secret is never shown.
      let declared = null;
      try { declared = (await readManifest(directory)).flux; } catch { /* the run says what is wrong with the folder */ }
      if (declared !== null && typeof declared === "object") {
        const offer = localStream(declared);
        out.hide(offer.secret);
        out.hide(offer.id);
        event = { ...event, stream: offer };
      }
    }
    return LOCAL_COMMANDS.runOnce(flags, directory, out, io, event, secrets);
  },
  // One event played in the folder, and what it gave: the exit code.
  async runOnce(flags, directory, out, io, event, secrets) {
    const settings = await settingsOf(flags, directory);
    // What the bot keeps of this person: given with --profile (and kept), else the one of the last run.
    const profile = await profileFor(directory, event, profileFlag(flags));
    // A bot built with { sdk: true } connects ctx.technas with the secret of this machine.
    const before = await databaseMarks(directory);
    const result = await run(directory, event, { secrets, key: secretOf(io), settings, profile });
    if (event.type === WEB_EVENT) {
      return showRequest(result, "local", out, { event, raw: flags.raw,
        more: result.ok || out.asJson ? [] : [`${out.paint.bold("fix:")} read the last line above, correct the code, run the same command again.`] });
    }
    const more = [];
    if (await databaseMarks(directory) !== before) {
      const path = await import("node:path");
      const kept = path.join(directory, LOCAL_DIRECTORY);
      more.push(out.paint.dim(`database kept in ${path.join(kept, "db.json")} for the next run (start over: rm ${kept}/db.*)`));
    }
    if (result.ok && event.type !== "connector.tool" && result.response && "etat" in result.response) {
      const path = await import("node:path");
      more.push(out.paint.dim(result.response.etat && Object.keys(result.response.etat).length
        ? `memory kept in ${path.join(directory, ".technas", "state.json")} for the next run (start over: --state '{}')` : "memory of the conversation: forgotten"));
    }
    const profiled = await profileAfter(directory, event, result);
    if (profiled) more.push(out.paint.dim(profiled));
    if (!result.ok && !out.asJson) more.push(`${out.paint.bold("fix:")} read the last line above, correct the code, run the same command again.`);
    if (result.calls === "ia") more.push(out.paint.dim(callsHere(directory)));
    // A hand-off: what happens next in production, and whether a team is told. The bot is read once more for its team.
    const handoff = result.ok && handsOver(result.response) && !out.asJson && !flags.raw
      ? await (async () => {
        const team = (await readManifest(directory)).equipe;
        return { number: personOf(event), pause: pauseWords(silenceOf(team)), never: silenceOf(team) === 0, team: Boolean(team) };
      })() : null;
    return showRun(result, "local", out, { event, raw: flags.raw, more, handoff, directory });
  },
  async upgrade(flags, args, out, io) {
    const watch = watcher(out, { onlyLive: true, labels: { latest: STEPS.latest, install: STEPS.upgrade } });
    let result;
    try {
      result = await upgrade({ check: Boolean(flags.check), fetch: io.fetch, env: io.env, cwd: io.cwd, global: io.global,
        onStep: (name, state, details) => watch.onStep(name, state, name === "install" ? { latest: details.latest, command: details.command } : details) });
    } finally {
      watch.stop();
    }
    if (result.latest === null) {
      return out.fail("unavailable", "The latest version could not be read from GitHub.", [],
        "Check your connection and run the same command again. By hand: npm install technas@latest.");
    }
    if (!result.update_available) {
      out.say(`technas ${VERSION} is up to date.`, result);
      return 0;
    }
    if (flags.check) {
      out.say(`technas ${result.latest} is available (you have ${VERSION}).\nUpdate: ${out.paint.bold("technas upgrade")}`, result);
      return 0;
    }
    if (!result.upgraded) {
      return out.fail("upgrade_failed", `npm could not install technas ${result.latest}: ${result.failure}`, [],
        `Run it yourself to see everything: npm install ${result.global ? "-g " : ""}${installSpec(result.latest)}`);
    }
    out.say(`technas ${result.latest} is installed (you had ${VERSION}), ${result.global ? "for the whole machine (npm -g)" : "in this project"}.`, result);
    return 0;
  },
  async "menus record"(flags, [directory = "."], out, io) {
    const path = await import("node:path");
    const { missing, record } = await import("./menus_record.js");
    const { menuSentences } = await import("./functions.js");
    const sentences = await menuSentences(directory);
    if (!sentences?.length) {
      throw new TechnasError("invalid_request", "this bot has no menu on calls: declare it with bot.menu(TREE, { calls: true })", 0);
    }
    const { voice = "marin", out: folder = "menus_audio", baseUrl = "" } = flags;
    const maxCredits = flags.maxCredits === undefined ? 200 : Number(flags.maxCredits);
    if (!Number.isInteger(maxCredits) || maxCredits < 1) throw new Usage("--max-credits is a whole number of AI credits");
    const where = { registry: path.join(directory, "menus.json"), out: folder, voice };
    const left = missing(sentences, where);
    const characters = left.reduce((sum, [, words]) => sum + words.length, 0);
    if (flags.dryRun || !left.length) {
      out.say([`${sentences.length} menu(s), ${left.length} to record (${characters} characters)`, ...left.map(([language, words]) => `  ${language}  ${words}`)].join("\n"),
        { menus: sentences.length, missing: left.map(([language, text]) => ({ language, text })), characters });
      return 0;
    }
    if (!baseUrl.startsWith("https://")) {
      throw new Usage("--base-url is missing: the public https address of the folder where you put the files, e.g. --base-url https://media.example.com/menus");
    }
    const speech = io.speech ?? (await import("./speech.js")).createTechnasSpeech({ secret: secretOf(io) || "" });
    const done = await record(sentences, speech, { ...where, baseUrl: baseUrl.replace(/\/+$/, ""), maxCredits,
      tell: (line) => { if (!out.asJson) io.stdout.write(`${line}\n`); } });
    out.say(`${done.recorded.length} menu(s) recorded in ${folder} for ${done.credits} AI credits. Now put these files at ${baseUrl}, then \`technas deploy ${directory}\`.`,
      { ...done, registry: where.registry });
    return 0;
  },
  async check(flags, [directory = "."], out) {
    const watch = watcher(out, await holdsWebApp(directory) ? { labels: WEB_STEPS } : {});
    let found;
    try {
      found = await check(directory, { cache: !flags.noCache, onStep: watch.onStep });
      watch.shown();
    } finally {
      watch.stop();
    }
    const { paint } = out;
    const { manifest } = found;
    if (manifest.web) {
      const rows = [["runtime", `${manifest.runtime} (${manifest.entree})${found.bot ? "" : ", a bare handle(event, ctx)"}`],
        ["events", (manifest.evenements ?? []).join(", ")],
        ...webRows(manifest.web),
        ["timeout", `${manifest.delai_s ?? 3} s`],
        ["network", (manifest.reseau ?? []).join(", ") || "no host named"],
        ["clock", `${manifest.fuseau ?? "UTC"}, language ${manifest.langue ?? "not set"}`],
        ["limits", WEB_LIMITS_ROW],
        ["sdk", found.sdk ? "the whole SDK is packed; deploy stores TECHNAS_SECRET for ctx.technas" : "technas/web only (new App(name, { sdk: true }) adds ctx.technas)"],
        ["archive", `${found.files.length} files, ${size(found.bytes)} of ${size(ARCHIVE_MOST)}`]];
      out.say(["", `${paint.green(tui.CHECK)} ${paint.bold(manifest.nom)} is ready to deploy. Nothing was sent.`, ...tui.table(rows, paint),
        paint.dim(`Next: technas deploy ${directory}`)].join("\n"),
      { ok: true, manifest, archive: { bytes: found.bytes, files: found.files.length }, bot: found.bot, sdk: found.sdk, files: found.files,
        bytes: found.bytes, unpackedBytes: found.unpackedBytes, warnings: [] });
      return 0;
    }
    const tools = (manifest.outils ?? []).map((tool) => `${tool.nom}(${Object.keys(tool.parametres?.properties ?? {}).join(", ")})`);
    const hooks = (manifest.evenements ?? []).filter((e) => e.startsWith("ai."));
    const rows = [["runtime", `${manifest.runtime} (${manifest.entree})${found.bot ? "" : ", a bare handle(event, ctx)"}`],
      ["events", (manifest.evenements ?? ["whatsapp.message"]).join(", ")],
      ["tools", tools.join(", ") || "none"],
      ["timeout", `${manifest.delai_s ?? 3} s`],
      ["network", (manifest.reseau ?? []).join(", ") || "no host named"],
      ["clock", `${manifest.fuseau ?? "the time zone of each number"}, language ${manifest.langue ?? "not set"}`],
      ["fallback", manifest.repli ?? "the default sentence of Technas"],
      ...callsRow(manifest),
      ...laterRow(manifest),
      ...(hooks.length ? [["ai", `your code steps in: ${hooks.map((e) => e.slice(3)).join(", ")}`]] : []),
      ...(manifest.consignes ? [["instructions", "yes"]] : []),
      ...(manifest.medias === true ? [["media", MEDIA_KEPT]] : []),
      teamRow(manifest, paint),
      ["sdk", found.sdk ? "the whole SDK is packed; deploy stores TECHNAS_SECRET for ctx.technas" : "technas/bot only (new Bot(name, { sdk: true }) adds ctx.technas)"],
      ["archive", `${found.files.length} files, ${size(found.bytes)} of ${size(ARCHIVE_MOST)}`]];
    out.say(["", `${paint.green(tui.CHECK)} ${paint.bold(manifest.nom)} is ready to deploy. Nothing was sent.`, ...tui.table(rows, paint),
      paint.dim(`Next: technas deploy ${directory}`)].join("\n"),
    { ok: true, manifest, archive: { bytes: found.bytes, files: found.files.length }, bot: found.bot, sdk: found.sdk, files: found.files,
      bytes: found.bytes, unpackedBytes: found.unpackedBytes, warnings: [] });
    return 0;
  },
};

async function readAll(stdin) {
  let text = "";
  stdin.setEncoding?.("utf8");
  for await (const chunk of stdin) text += chunk;
  // One trailing line break is the terminal's, not the secret's.
  return text.replace(/\r?\n$/, "");
}

/** Asks on the terminal without showing what is typed. */
function askHidden(prompt, io) {
  return new Promise((resolve, reject) => {
    const { stdin } = io;
    let value = "";
    const done = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      io.stderr.write("\n");
    };
    function onData(chunk) {
      for (const ch of String(chunk)) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          done();
          return resolve(value);
        }
        if (ch === "\u0003") {
          done();
          return reject(new Usage("cancelled"));
        }
        value = ch === "\u007f" || ch === "\b" ? value.slice(0, -1) : value + ch;
      }
      return undefined;
    }
    io.stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

// One run of the journal: when, which version, what happened, how long; then what the code wrote, indented.
function logBlock(l, paint) {
  // A request of a web app: its method, its route as declared, the status answered.
  const what = l.method ? `${l.method} ${l.path ?? "-"}  ${l.status == null ? "-" : statusPaint(l.status, paint)}` : l.event ?? "-";
  return [`${paint.dim(when(l.at))}  v${l.version}  ${what}  ${tui.outcome(l.outcome, paint)}  ${paint.dim(`${l.ms ?? "-"} ms`)}`,
    ...l.lines.split(/\r?\n/).filter(Boolean).map((line) => paint.dim(`  ${line}`))].join("\n");
}

// "+22890000001", or "instagram-1784…" as it is: a person who has no phone number there.
const whoOf = (number) => (/^[0-9]+$/.test(String(number)) ? `+${number}` : String(number));

// One person handed to the team: the number, when, by whom, what the person wrote, then where the conversation is;
// what the person wrote since, indented.
function handoffBlock(handoff, paint) {
  const where = handoff.waiting ? paint.yellow(tui.state(tui.WITH_TEAM, `bot silent for ${tui.span(handoff.silentFor)} more`)) : paint.dim("bot answers");
  return [[paint.bold(whoOf(handoff.number)), paint.dim(when(handoff.at.getTime() / 1000)), BY[handoff.by] ?? (handoff.by || "-"), tui.oneLine(handoff.said), where].join("  "),
    ...handoff.since.map((message) => `    ${paint.dim(when(message.at.getTime() / 1000))}  ${tui.oneLine(message.said)}`)];
}

/** Waits, or stops waiting when the person leaves. */
function pause(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

// A track typed after an option: `internal`, `external`, `production`, or the French words.
function trackTyped(option, text, ...allowed) {
  try {
    return trackName(text.trim().toLowerCase(), ...allowed);
  } catch (error) {
    throw new Usage(`${option}: ${error.message}`);
  }
}

function tracksText(name, tracks, paint) {
  const test = (track) => (track.version === null ? "no version"
    : `v${track.version}  ${track.testers.length}/${track.maxTesters ?? "-"} testers  ${track.stats.messages} messages in 30 days`
      + (track.ended ? "  ended" : track.endsAt ? `  until ${when(track.endsAt)}` : ""));
  const rows = [["internal", test(tracks.internal)], ["external", test(tracks.external)],
    ["production", tracks.production === null ? "no version: testers only" : `v${tracks.production}`],
    ...(tracks.external.link ? [["link", tracks.external.link]] : tracks.external.code ? [["to join", `write « test ${tracks.external.code} » to the bot`]] : [])];
  return [paint.bold(name), ...tui.table(rows, paint),
    ...tracks.feedback.map((said) => `v${said.version ?? "-"}  ${when(said.at)}  ${said.text.trim().split(/\s+/).join(" ")}`)].join("\n");
}

const COMMANDS = {
  async deploy(functions, flags, [directory = "."], out, io) {
    const track = flags.track === undefined ? undefined : trackTyped("--track", flags.track);
    const tested = track === Track.INTERNAL || track === Track.EXTERNAL;
    const trackRow = tested ? [["track", `${track} test: production has not moved`]] : [];
    const watch = watcher(out, await holdsWebApp(directory) ? { labels: WEB_STEPS } : {});
    let fn;
    // What was read from the bot before it left: the answer of Technas never gives the address of the team back.
    let manifest = null;
    const onStep = (name, state, details = {}) => {
      if (name === "read" && state === "done" && details.manifest) manifest = details.manifest;
      watch.onStep(name, state, details);
    };
    try {
      fn = await functions.deploy(directory, { cache: !flags.noCache, key: !flags.noKey, note: flags.note, track, onStep });
      watch.shown();
    } finally {
      watch.stop();
    }
    const { paint } = out;
    if (manifest?.web) {
      // A web app: its routes, who may read it from a browser, and the address visitors call.
      const url = fn.web?.url ?? null;
      const rows = [...(fn.events.length ? [["events", fn.events.join(", ")]] : []), ...webRows(manifest.web),
        ...(fn.timeoutS == null ? [] : [["timeout", `${fn.timeoutS} s`]]),
        ["address", url ?? paint.yellow("not given by Technas yet: technas list shows it")], ...trackRow];
      const first = manifest.web.routes.find((route) => route.method === "GET" && !route.path.includes("{"));
      out.say(["", `${paint.green(tui.CHECK)} Deployed ${tui.state(paint.bold(fn.name), fn.version == null ? "no version" : `v${fn.version}`, fn.runtime ?? "-")}`,
        ...tui.table(rows, paint),
        ...(fn.keyStored ? ["TECHNAS_SECRET stored as a secret of this app, so ctx.technas works"] : []),
        ...(fn.keyStored === false && !fn.secrets.includes("TECHNAS_SECRET")
          ? [`${paint.yellow(tui.WARNING)} TECHNAS_SECRET is not a secret of this app yet, and ctx.technas needs it: technas secrets set ${fn.name} TECHNAS_SECRET`] : []),
        `Try it: ${paint.bold(`technas invoke ${fn.name} ${firstRequest(manifest.web)}`)}`,
        ...(url && first ? [`From anywhere: ${paint.bold(`curl ${url.replace(/\/+$/, "")}${first.path}`)}`] : [])].join("\n"), fn);
      return 0;
    }
    const rows = [...(fn.events.length ? [["events", fn.events.join(", ")]] : []), ...(fn.tools.length ? [["tools", fn.tools.join(", ")]] : []),
      ...(fn.timeoutS == null ? [] : [["timeout", `${fn.timeoutS} s`]]), ...callsRow(manifest), ...laterRow(manifest, true), ...(manifest ? [teamRow(manifest, paint)] : []), ...trackRow];
    const closing = out.ui.humor ? CLOSING[Math.floor((io.random ?? Math.random)() * CLOSING.length) % CLOSING.length] : null;
    out.say(["", `${paint.green(tui.CHECK)} Deployed ${tui.state(paint.bold(fn.name), fn.version == null ? "no version" : `v${fn.version}`, fn.runtime ?? "-")}`,
      ...tui.table(rows, paint),
      ...(fn.keyStored ? ["TECHNAS_SECRET stored as a secret of this bot, so ctx.technas works"] : []),
      ...(fn.keyStored === false && !fn.secrets.includes("TECHNAS_SECRET")
        ? [`${paint.yellow(tui.WARNING)} TECHNAS_SECRET is not a secret of this bot yet, and ctx.technas needs it: technas secrets set ${fn.name} TECHNAS_SECRET`] : []),
      `Try it: ${paint.bold(`technas invoke ${fn.name} --message "42"${tested ? ` --track ${track}` : ""}`)}`,
      ...(tested ? [`When it is good: ${paint.bold(`technas promote ${fn.name} --from ${track}`)}`] : []), ...(closing ? [paint.dim(closing)] : [])].join("\n"), fn);
    return 0;
  },
  async list(functions, flags, args, out) {
    const found = await functions.list();
    out.say(found.map((fn) => summary(fn, out.paint)).join("\n") || "No function yet. Start with: technas init", found);
    return 0;
  },
  async versions(functions, flags, [name], out) {
    const fn = await functions.get(name);
    const lines = fn.versions.map((v) => `v${v.version}  ${when(v.createdAt)}  ${(v.digest ?? "-").slice(0, 12)}${v.active ? `  ${out.paint.green("in service")}` : ""}`
      + (v.note ? `  ${v.note.trim().split(/\s+/).join(" ")}` : ""));
    out.say(lines.join("\n") || `${fn.name} has no version`, fn.versions);
    return 0;
  },
  async tracks(functions, flags, [name], out) {
    const tracks = flags.add.length ? await functions.addTesters(name, flags.add) : await functions.tracks(name);
    out.say(tracksText(name, tracks, out.paint), tracks);
    return 0;
  },
  async promote(functions, flags, [name], out) {
    if (flags.from === undefined) throw new Usage(`promote needs the test the version comes from: technas promote ${name} --from internal`);
    const from = trackTyped("--from", flags.from, Track.INTERNAL, Track.EXTERNAL);
    // Without --to: one step up, never straight from the internal test to everyone.
    const to = flags.to === undefined ? (from === Track.INTERNAL ? Track.EXTERNAL : Track.PRODUCTION) : trackTyped("--to", flags.to, Track.EXTERNAL, Track.PRODUCTION);
    const tracks = await functions.promote(name, from, to);
    const live = to === Track.PRODUCTION;
    out.say(`${out.paint.bold(name)} v${live ? tracks.production : tracks.external.version} is now ${live ? "in production, for everyone" : "in the external test"}`, tracks);
    return 0;
  },
  async rollback(functions, flags, [name, version], out) {
    if (version !== undefined && !/^[0-9]+$/.test(version)) throw new Usage("version is a whole number, as listed by `technas versions`");
    const fn = await functions.rollback(name, version === undefined ? undefined : Number(version));
    out.say(`${out.paint.bold(fn.name)} is back on v${fn.version}`, fn);
    return 0;
  },
  async remove(functions, flags, [name], out) {
    const done = await functions.remove(name);
    out.say(`Removed ${out.paint.bold(name)}`, done);
    return 0;
  },
  async "secrets list"(functions, flags, [name], out) {
    const { secrets } = await functions.get(name);
    out.say(secrets.join("\n") || `${name} has no secret`, { secrets });
    return 0;
  },
  async "secrets set"(functions, flags, [name, key], out, io) {
    const value = io.stdin.isTTY ? await (io.ask ?? askHidden)(`Value of ${key} (hidden): `, io) : await readAll(io.stdin);
    if (!value) throw new Usage("no value received: pipe it on standard input, e.g. `technas secrets set NAME KEY < key.txt`");
    out.hide(value);
    const secrets = await functions.secrets.put(name, { [key]: value });
    out.say(`${key} set on ${name}. Secrets: ${secrets.join(", ") || "none"}`, { secrets });
    return 0;
  },
  async "secrets unset"(functions, flags, [name, key], out) {
    const secrets = await functions.secrets.put(name, { [key]: null });
    out.say(`${key} unset on ${name}. Secrets: ${secrets.join(", ") || "none"}`, { secrets });
    return 0;
  },
  async "channels connect"(functions, flags, [name, channel], out) {
    if (!LINK_CHANNELS.includes(channel)) throw new Usage("the channel is instagram, messenger or whatsapp, e.g. technas channels connect my_bot instagram --return-url https://example.com/connected");
    if (flags.returnUrl === undefined) {
      throw new Usage(`--return-url is missing: the page of yours the person lands on afterwards, e.g. technas channels connect ${name} ${channel} --return-url https://example.com/connected`);
    }
    if (flags.expiresIn !== undefined && !/^[0-9]{1,6}$/.test(flags.expiresIn)) throw new Usage("--expires-in is a whole number of seconds, 300 to 86400");
    if (flags.quietAfterTeamReply !== undefined && !/^[0-9]{1,4}$/.test(flags.quietAfterTeamReply)) throw new Usage("--quiet-after-team-reply is a whole number of minutes, 0 to 1440");
    const link = await functions.channels.link(name, channel, { returnUrl: flags.returnUrl, ...(flags.expiresIn === undefined ? {} : { expiresIn: Number(flags.expiresIn) }), ...(flags.reference === undefined ? {} : { reference: flags.reference }),
      ...(flags.quietAfterTeamReply === undefined ? {} : { quietAfterTeamReply: Duration.minutes(Number(flags.quietAfterTeamReply)) }) });
    const [where, account] = { instagram: ["Instagram", "Instagram account"], messenger: ["Messenger", "Facebook page"], whatsapp: ["WhatsApp", "WhatsApp number"] }[channel];
    out.say(`Send this link to the owner of the ${account}: they open this link to connect it to ${name} on ${where}. It is valid for ${tui.span(link.expiresIn)}.\n${link.url}\n`
      + `Your return page then receives ?channel=${channel}&result=… (${Object.values(ChannelLinkResult).join(", ")}).`,
    { url: link.url, expires_in: link.expiresIn, channel: link.channel, function: link.function });
    return 0;
  },
  async "channels disconnect"(functions, flags, [name, channel, account], out) {
    if (!LINK_CHANNELS.includes(channel)) throw new Usage("the channel is instagram, messenger or whatsapp, e.g. technas channels disconnect my_bot instagram 17841400000000001");
    const disconnected = await functions.channels.disconnect(name, channel, account);
    const where = { instagram: "Instagram", messenger: "Messenger", whatsapp: "WhatsApp" }[channel];
    out.say(disconnected ? `${name}: ${account} is disconnected from ${where}` : `${account} is not connected to ${name} on ${where}`, { disconnected });
    return 0;
  },
  async "channels list"(functions, flags, [name], out) {
    const found = await functions.channels.list(name);
    out.say(found.length ? found.map((x) => `${x.channel.padEnd(10)} ${x.name ?? "-"} (${x.account})  ${x.open ? "open" : "not open"}`
      + `${x.quietAfterTeamReplyMin ? `, silent ${x.quietAfterTeamReplyMin} min after your team answers` : ""}${x.reference ? `  reference ${x.reference}` : ""}`).join("\n")
      : `${name} has no Instagram account, no Facebook page and no WhatsApp number connected`,
    { accounts: found.map((x) => ({ channel: x.channel, account: x.account, name: x.name, function: x.function, open: x.open, connected_at: x.connectedAt,
      quiet_after_team_reply_min: x.quietAfterTeamReplyMin, reference: x.reference })) });
    return 0;
  },
  async "settings list"(functions, flags, [name], out) {
    const found = await functions.settings.list(name);
    out.say(showSettings(name, found), { settings: settingsWire(found) });
    return 0;
  },
  async "settings set"(functions, flags, [name, setting, value], out) {
    const declared = (await functions.settings.list(name)).find((x) => x.name === setting);
    const found = await functions.settings.set(name, setting, settingValue(declared, value));
    return settingSaid(out, name, setting, "set", found);
  },
  async "settings unset"(functions, flags, [name, setting], out) {
    return settingSaid(out, name, setting, "back to its default", await functions.settings.unset(name, setting));
  },
  async "profile get"(functions, flags, [name, number], out) {
    const found = await functions.profiles.get(name, number);
    out.say(Object.keys(found).length ? JSON.stringify(found, null, 2) : `${name} keeps nothing of this person`, { profile: found });
    return 0;
  },
  async "profile delete"(functions, flags, [name, number], out) {
    const gone = await functions.profiles.delete(name, number);
    out.say(gone ? `${name}: profile of this person deleted` : `${name} kept nothing of this person`, { deleted: gone });
    return 0;
  },
  async "profile export"(functions, flags, [number], out) {
    const found = await functions.profiles.export(number);
    out.say(Object.keys(found).length ? JSON.stringify(found, null, 2) : "no bot keeps anything of this person", { profiles: found });
    return 0;
  },
  async "profile erase"(functions, flags, [number], out) {
    const gone = await functions.profiles.erase(number);
    out.say(gone.length ? `forgotten in ${gone.length} bot${gone.length === 1 ? "" : "s"}: ${gone.join(", ")}` : "no bot kept anything of this person", { deleted: gone });
    return 0;
  },
  async logs(functions, flags, [name], out, io) {
    if (flags.n !== undefined && !/^[0-9]+$/.test(flags.n)) throw new Usage("-n is a whole number");
    const limit = flags.n === undefined ? 20 : Number(flags.n);
    const logs = await functions.logs(name, { limit });
    if (!flags.follow) {
      out.say(logs.map((l) => logBlock(l, out.paint)).join("\n") || `${name} has not run yet`, logs);
      return 0;
    }
    // The server has no stream: read again every 2 seconds, print what is new, oldest first, until Ctrl-C.
    const stop = io.stop ?? new AbortController();
    const onInterrupt = () => stop.abort();
    if (!io.stop) process.once("SIGINT", onInterrupt);
    const mark = (l) => JSON.stringify([l.at, l.version, l.event, l.outcome, l.ms, l.lines]);
    const seen = new Set();
    const show = (list) => {
      for (const l of [...list].reverse()) {
        if (seen.has(mark(l))) continue;
        seen.add(mark(l));
        io.stdout.write(`${out.clean(out.asJson ? JSON.stringify(l) : logBlock(l, out.paint))}\n`);
      }
    };
    try {
      show(logs);
      if (!out.asJson) io.stderr.write(`${out.ui.paintError.dim(`Watching ${name}: read again every ${FOLLOW_EVERY_MS / 1000} s. Ctrl-C stops.`)}\n`);
      while (!stop.signal.aborted) {
        await (io.sleep ?? pause)(FOLLOW_EVERY_MS, stop.signal);
        if (stop.signal.aborted) break;
        show(await functions.logs(name, { limit }));
      }
    } finally {
      if (!io.stop) process.off("SIGINT", onInterrupt);
    }
    return 0;
  },
  async handoffs(functions, flags, args, out) {
    const found = await functions.handoffs();
    const { paint } = out;
    const lines = found.handoffs.flatMap((handoff) => handoffBlock(handoff, paint));
    if (!lines.length) lines.push("No one is with your team.");
    const first = found.handoffs.find((handoff) => handoff.waiting && /^[0-9]+$/.test(String(handoff.number)));
    if (!found.team) lines.push(paint.yellow(NO_TEAM_ADDRESS));
    if (first) lines.push(paint.dim(`Hand a conversation back: technas handback +${first.number}`));
    out.say(lines.join("\n"), found.toWire());
    return 0;
  },
  async handback(functions, flags, [number], out) {
    const { paint } = out;
    if (flags.all ? number !== undefined : number === undefined) {
      throw new Usage("say who the bot answers again: technas handback +22890000001, or everyone: technas handback --all");
    }
    if (flags.all) {
      const returned = await functions.handBackAll();
      out.say(returned ? `${paint.green(tui.CHECK)} The bot answers ${returned} ${returned === 1 ? "person" : "people"} again.` : "No one was with your team.", { returned });
      return 0;
    }
    // A malformed number is refused by the client before any call, and is not echoed.
    const returned = await functions.handBack(number);
    // A person of another channel has an id, not a number: no "+" in front of instagram-… or tc-….
    const whom = /^[a-z]+-/.test(number) ? number : `+${number.replace(/^\+/, "")}`;
    out.say(returned ? `${paint.green(tui.CHECK)} The bot answers ${whom} again.` : `The bot was already answering ${whom}.`, { returned });
    return 0;
  },
  async invoke(functions, flags, [name, json], out) {
    const track = flags.track === undefined ? undefined : trackTyped("--track", flags.track);
    const event = await eventOf(flags, json, "invoke");
    let result;
    try {
      result = await functions.invoke(name, event, { track });
    } catch (error) {
      // A call turn Technas refuses to play: say what is played instead when our AI leads the calls.
      const refused = error instanceof TechnasError && event.type === "call.speech" && error.status >= 400 && error.status < 500 && ![401, 403, 404].includes(error.status);
      if (!refused) throw error;
      return out.fail(error.code, error.message, error.defects, callsInService(name));
    }
    if (event.type === WEB_EVENT) return showRequest(result, `v${result.version}`, out, { event, raw: flags.raw });
    // The hosted bot does not say whether it declares a team: `technas handoffs` does.
    const handoff = result.ok && handsOver(result.response) ? { number: personOf(event), pause: LOCAL_PAUSE } : null;
    return showRun(result, `v${result.version}`, out, { event, raw: flags.raw, handoff });
  },
};

/**
 * Runs the command and returns its exit code.
 *
 * @param {string[]} argv
 * @param {{ stdin?: any, stdout?: any, stderr?: any, env?: Record<string, string | undefined>, functions?: any, ask?: Function,
 *   platform?: string, random?: () => number, sleep?: Function, stop?: AbortController }} [io] for tests
 */
export async function main(argv, io = {}) {
  io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env: process.env, ...io };
  const code = await command(argv, io);
  // After the command, never before: say when a newer version exists (at most one look a day).
  const named = argv.filter((a) => !a.startsWith("-"));
  await notice(named[0] === "secrets" ? "secrets" : named[0], { json: argv.includes("--json"), stderr: io.stderr, env: io.env, fetch: io.fetch });
  return code;
}

const NUMBER_MODES = { [NumberMode.SHARED]: "shared (lent by Technas)", [NumberMode.OWN]: "own (your number)" };

// `technas phone`: the phone numbers of the account, one per line.
async function phoneCommand(phone, out) {
  const { paint } = out;
  const found = await phone.numbers.list();
  const lines = found.numbers.map((one) => `${paint.bold(one.number)}  ${NUMBER_MODES[one.mode] ?? one.mode}`);
  if (lines.length) {
    lines.push(paint.dim(lines.length === 1 ? "A call to this number reaches the call handlers of your bot (call.channel is Channel.PHONE)."
      : "A call to one of these numbers reaches the call handlers of your bot (call.channel is Channel.PHONE)."));
  } else {
    lines.push("No phone number on this account. Technas gives a number to an account for now: ask Technas for one.");
  }
  out.say(lines.join("\n"), found);
  return 0;
}

// What to do about an error of `technas phone`: the remedies of the guide speak of hosted bots, not of numbers.
function phoneRemedy(error) {
  if (error.code === "not_found") return "Ask Technas to open phone numbers for your account.";
  if (error.code === "unavailable") {
    return error.status ? "Phone numbers could not be read at Technas. Run the same command again in a moment."
      : "Check your connection, then run the same command again.";
  }
  return remedy(error.code, error.status);
}

/** The secret of a command: TECHNAS_SECRET first (a CI), else the key kept by `technas login`. */
const secretOf = (io) => login.resolveSecret(io.env);

const LOGIN_REMEDIES = {
  invalid_code: "Copy a new line from the Console (Developers › Keys) and paste it right away: a code lasts 30 seconds and works once.",
  rate_limited: "Wait a minute, then copy a new line from the Console.",
  too_many_codes: "Wait a minute, then copy a new line from the Console.",
  key_unrestricted: "A production key must be limited first: in the Console, open API access and add an IP address or a domain. Or log in with the test mode.",
  unreachable: "Check your connection, then copy a new line from the Console.",
  unavailable: "Run the same command in a moment, with a new line from the Console.",
  last_live_key: "This is the last production key of the app: create another one in the Console first, or run: technas logout --keep-key",
  not_a_login_key: "Revoke it in the Console (Developers › Keys).",
  no_home: "Set TECHNAS_CONFIG_DIR to a folder only you can read, then run the same command with a new line from the Console.",
};
const loginFail = (out, error) => out.fail(error.code, error.message, [], LOGIN_REMEDIES[error.code] ?? LOGIN_REMEDIES.unavailable);

async function loginCommand(flags, [code], out, io) {
  out.hide(code);                                          // never printed back, whatever comes next
  if (!code) throw new Usage("the code is missing. Copy the whole line from the Console (Developers › Keys): technas login 4821-7391-0264");
  const session = await login.Session.open(code, { device: flags.device, fetch: io.loginFetch, env: io.env });
  out.hide(session.secret);
  const place = login.credentialsPath(io.env);
  const lines = [`${out.paint.green(tui.CHECK)} Connected to ${session.app || "your app"} (${session.mode})${session.account ? `, account ${session.account}` : ""}`,
    `The key of this machine (${session.device}) is kept in ${place}, readable by you alone.`,
    "Revoke it: technas logout, or the Console (Developers › Keys)."];
  if (login.secretSource(io.env) === login.SecretSource.ENVIRONMENT) {
    lines.push(`${out.paint.yellow(tui.WARNING)} TECHNAS_SECRET is set in this terminal and wins over the login: unset TECHNAS_SECRET`);
  }
  out.say(lines.join("\n"), { app: session.app, account: session.account, mode: session.mode, device: session.device, key_id: session.keyId, stored_in: place });
  return 0;
}

async function logoutCommand(flags, out, io) {
  const session = login.Session.current(io.env);
  if (!session) {
    out.say("Nobody is logged in on this machine: nothing to do.", { logged_out: false, revoked: false });
    return 0;
  }
  out.hide(session.secret);
  const result = { logged_out: true, revoked: false, app: session.app, mode: session.mode, device: session.device, bots: [] };
  let bots = [];
  if (!flags.keepKey && !flags.revoke) {
    // Read with the key itself, whatever the environment holds: it is THIS key we are about to revoke.
    try {
      const functions = io.functions ?? createTechnasFunctions({ secret: session.secret });
      bots = (await functions.list()).filter((fn) => fn.secrets.includes("TECHNAS_SECRET")).map((fn) => fn.name).sort();
    } catch (error) {
      if (!(error instanceof TechnasError)) throw error;
      bots = [];                                           // no access to hosted bots: no bot can hold the key
    }
  }
  const where = `${session.app || "your app"} (${session.mode})`;
  if (flags.keepKey || bots.length) {
    login.Session.forget(io.env);
    result.bots = bots;
    const why = bots.length
      ? `${bots.join(", ")} may run with it (TECHNAS_SECRET of a bot with sdk: true). Once they have another key, revoke it in the Console (Developers › Keys), or: technas login <code>, then technas logout --revoke`
      : "Revoke it in the Console (Developers › Keys) when you want.";
    out.say(`${out.paint.green(tui.CHECK)} Logged out of ${where} on this machine.\n${out.paint.yellow(tui.WARNING)} The key is still valid. ${why}`, result);
    return 0;
  }
  try {
    await login.Session.close({ fetch: io.loginFetch, env: io.env });
  } catch (error) {
    if (!(error instanceof login.LoginError)) throw error;
    out.beside("Logged out on this machine, but the key is not revoked.");   // the file is gone already
    return loginFail(out, error);
  }
  result.revoked = true;
  out.say(`${out.paint.green(tui.CHECK)} Logged out of ${where}: the key of this machine (${session.device}) is revoked and forgotten.`, result);
  return 0;
}

async function command(argv, io) {
  const ui = tui.createTui({ stdout: io.stdout, stderr: io.stderr, stdin: io.stdin, env: io.env, json: argv.includes("--json"),
    noColor: argv.includes("--no-color"), platform: io.platform });
  const out = output(io, ui);
  out.hide(io.env.TECHNAS_SECRET);
  out.hide(io.env.TECHNAS_PAY_SECRET);
  out.hide(login.Session.current(io.env)?.secret);
  try {
    const { flags, command, args } = parse(argv);
    if (flags.version) {
      io.stdout.write(`technas ${VERSION}\n`);
      return 0;
    }
    if (flags.help) {
      io.stdout.write(commandHelp(command, ui.paint) ?? help(ui.paint));
      return 0;
    }
    if (command === undefined || command === "secrets" || command === "settings" || command === "channels" || command === "profile") throw new Usage("a command is missing. Try: technas --help (or: technas guide)");
    if (!(command in ARITY)) throw new Usage("unknown command. Try: technas --help");
    const [least, most] = ARITY[command];
    if (args.length < least) {
      throw new Usage(`\`technas ${command}\` needs ${least === 3 ? (command.startsWith("channels") ? "a name, a channel (instagram, messenger or whatsapp) and the id of the account" : "a name, a setting and a value")
        : least === 2 ? (command.startsWith("settings") ? "a name and a setting" : command.startsWith("channels") ? "a name and a channel (instagram, messenger or whatsapp)" : command.startsWith("profile") ? "a name and a phone number" : "a name and a key")
          : command.startsWith("profile") ? "a phone number" : "a name"}. `
        + `Try: technas ${command} --help`);
    }
    if (args.length > most) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("too many arguments (the value of a secret is never an argument: it is read on standard input)");
    }
    if (command === "mcp") {
      const { serve: serveAgent } = await import("./mcp.js");          // loaded here: only an agent needs it
      return await serveAgent(io);
    }
    if (command === "login") return await loginCommand(flags, args, out, io);
    if (command === "logout") return await logoutCommand(flags, out, io);
    if (LOCAL.has(command)) return await LOCAL_COMMANDS[command](flags, args, out, io);
    if (command === "phone") {
      // Its own client: the numbers are not read through the hosted bots.
      return await phoneCommand(io.phone ?? createTechnasPhone({ secret: secretOf(io) || "" }), out);
    }
    const functions = io.functions ?? createTechnasFunctions({ secret: secretOf(io) || "" });
    return await COMMANDS[command](functions, flags, args, out, io);
  } catch (error) {
    if (error instanceof Usage) {
      const named = argv.find((a) => !a.startsWith("-"));
      const known = GUIDE.commands.some((c) => c.name === named || c.name.startsWith(`${named} `)) ? named : null;
      out.fail("usage", error.message, [], known ? `See the examples: technas ${known} --help.` : "See: technas --help, or technas guide.");
      // `technas` alone: the help follows, where the error went.
      if (named === undefined && !ui.json && !argv.length) io.stderr.write(`\n${help(ui.paintError)}`);
      return 2;
    }
    if (error instanceof login.LoginError) return loginFail(out, error);
    if (error instanceof PhoneError) return out.fail(error.code, error.message, [], phoneRemedy(error));
    if (error instanceof TechnasError) return out.fail(error.code, error.message, error.defects, remedy(error.code, error.status));
    if (error?.code && typeof error.code === "string" && error.syscall) {
      return out.fail("io", `the file or folder could not be read or written (${error.code})`, [], remedy("io"));
    }
    throw error;
  }
}
