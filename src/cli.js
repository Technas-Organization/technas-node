// The `technas` command: host the code of your bot from a terminal.
//
//   technas guide                            # everything, offline: steps, classes, commands, limits, errors
//   technas init my_bot                      # technas.json and a bot written with objects (never replaces a file)
//   technas run my_bot --message "42"        # play it on this machine: no key, nothing sent
//   technas run my_bot --call-speech "Où est ma commande ?"       # one turn of a voice call
//   technas run my_bot --tool-call rembourser --arg montant=150   # the AI is about to call a tool
//   technas run my_bot --media ./photo.jpg --message "Ma facture" # a person sends a file, with its caption
//   technas run my_bot --message "Oui" --reply-to wamid.1         # a person answers one message in particular
//   technas run my_bot --location 6.13,1.22                       # a person shares a place
//   technas chat my_bot                      # talk to it on this machine, live
//   technas check my_bot                     # everything deploy checks, nothing sent
//   technas deploy my_bot                    # a new version in service
//   technas secrets set my_bot CLE_API       # the value is read on standard input, never an argument
//   technas invoke my_bot --message "42"     # run the hosted version once, as WhatsApp would
//   technas logs my_bot -n 20                # --follow keeps watching
//   technas rollback my_bot
//   technas handoffs                         # who is with your team after a hand-off
//   technas handback +22890000001            # the bot answers that person again (--all: everyone)
//
// The secret comes from TECHNAS_SECRET, like the rest of the SDK. --json prints data, for a program.
// What is drawn on a terminal (colours, steps, conversations, questions) lives in tui.js, with its rules.
// Exit code: 0 when it worked, 1 on an error, 2 on a wrong command line. Neither your Technas secret
// nor the value of a function secret is ever printed.
import { HandoffBy, LOCAL_DIRECTORY, MANIFEST, RUNTIMES, VERSION, TechnasError, afterReplyEvent, beforeReplyEvent, callEndEvent, callSpeechEvent, callStartEvent, check,
  createTechnasFunctions, mediaFromFile, mediaFromUrl, messageEvent, readManifest, run, toolCallEvent, toolEvent, unknownEvent } from "./functions.js";
import { GUIDE, commandHelp, guideText, remedy } from "./guide.js";
import * as tui from "./tui.js";
import { installSpec, notice, upgrade } from "./update.js";

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const NAME_RULE = "a lowercase letter, then 1 to 31 lowercase letters, digits or underscores";
const ENTRIES = { node: "bot.mjs", python: "bot.py" };
/** The name of the bot of the complete model, when none is given. */
const COMPLETE_NAME = "mon_bot_exhaustif";
// What `init` writes, by runtime and by model: [template, file created].
const TEMPLATES = {
  node: [["node/bot.mjs", "bot.mjs"]],
  python: [["python/bot.py", "bot.py"]],
  "node more": [["node-more/bot.mjs", "bot.mjs"], ["node-more/boutique/livraison.mjs", "boutique/livraison.mjs"], ["node-more/bot.test.mjs", "bot.test.mjs"]],
};
/** What a person writes in `technas chat` to send a file, to forget the memory, and to leave. */
const CHAT = Object.freeze({ Media: "/media", Reset: "/reset", Handback: "/handback", Quit: "/quit", Exit: "/exit" });
/** How long Technas keeps a file a person sent, and how long its link lives: what `check` says. */
const MEDIA_KEPT = "received (kept 24 h, link valid 15 min)";
/** Said in `technas chat` when a file is sent to a bot that reads none. */
const NO_MEDIA = "this bot does not receive files: add bot.onMedia (node) or @bot.on_media (python), then start the chat again";
/**
 * How long the bot stays silent for a person after a hand-off, as `run`, `invoke` and `chat` say it. Written here
 * because these commands do not ask Technas: `technas handoffs` reads the real duration (`pause_s`) instead.
 */
const LOCAL_PAUSE = "2 hours";
/** The number of a person on a command line: the country code then the number, with or without a "+". */
const NUMBER_RE = /^\+?[0-9]{6,15}$/;
/** Who handed a conversation over, as `technas handoffs` writes it. */
const BY = Object.freeze({ [HandoffBy.Bot]: "bot", [HandoffBy.AI]: "AI", [HandoffBy.Call]: "call", [HandoffBy.Failure]: "failure" });
/** What `check` and `deploy` say of the team of a bot. */
const TEAM_TOLD = "(told by e-mail at each hand-off)";
const TEAM_NONE = "none: nobody is told when the bot hands over";
/** Said by `technas handoffs` when the account declares no address. */
const NO_TEAM_ADDRESS = "No team address on this account: nobody is told. Add team: new Team({ email: \"…\" }) to your bot.";
/** The most characters of the id given to --reply-to. */
const MAX_QUOTE = 200;
/** Milliseconds between two looks of `logs --follow`: the server has no stream. */
const FOLLOW_EVERY_MS = 2000;

// The commands of the help, by what one does with them: [name and arguments, what it does].
const GROUPS = [
  ["Write", "on this machine, no secret", [
    ["guide", "the whole guide: steps, classes, commands, limits, errors"],
    ["init [directory] [--runtime node|python] [--name NAME] [--more]", "create technas.json and a bot (never replaces a file); --more: every case, commented.\nWithout argument, on a terminal: it asks"],
  ]],
  ["Try", "on this machine, no secret (invoke: the version in service)", [
    ["run [directory] --message \"42\"", "play the bot once here, shown as a conversation (also --choice ID, --tool NAME --arg KEY=VALUE, --raw)\n"
      + "a file, a quote, a place: --media FILE [--message \"CAPTION\"], --reply-to ID, --location LAT,LON\n"
      + "a voice call: --call-start, --call-speech \"TEXT\", --call-end [--reason silence]\n"
      + "around the AI: --before-reply \"TEXT\", --tool-call NAME --arg KEY=VALUE,\n"
      + "--after-reply \"ANSWER\" [--message \"QUESTION\"], --unknown \"TEXT\" [--reason off]"],
    ["chat [directory]", "talk to the bot here, live: write, pick a button, send a file (/media FILE), see its memory and its journal"],
    ["check [directory]", "everything deploy checks, without sending"],
    ["invoke <name> --message \"42\"", "run the hosted bot once (also --choice ID, --tool NAME --arg KEY=VALUE, --raw, or '<json>',\nand the same options as run; --media takes an https address)"],
  ]],
  ["Ship", "at Technas, with TECHNAS_SECRET", [
    ["deploy [directory]", "put the code of a folder in service, as a new version"],
    ["secrets set <name> <KEY>", "set a secret: the value is read on standard input, never an argument"],
    ["secrets unset <name> <KEY>", "remove a secret"],
    ["secrets list <name>", "the names of the secrets (never their values)"],
    ["rollback <name> [version]", "put an earlier version back in service (default: the previous one)"],
    ["remove <name>", "delete a bot, its versions and its secrets"],
  ]],
  ["Watch", "at Technas, with TECHNAS_SECRET", [
    ["list", "your bots"],
    ["versions <name>", "the versions kept for a bot"],
    ["logs <name> [-n 20] [--follow]", "the last runs of a bot; --follow keeps watching"],
    ["handoffs", "who is with your team after a hand-off, and for how long the bot stays silent"],
    ["handback <number> | --all", "give a conversation back to the bot: it answers that person again (--all: everyone)"],
    ["upgrade [--check]", "install the latest version of technas (--check: only say whether one exists)"],
  ]],
];
const EXAMPLES = ["technas init my_bot --more", "technas chat my_bot", "technas run my_bot --message \"42\"", "technas run my_bot --media ./photo.jpg --message \"Ma facture\"",
  "technas run my_bot --call-speech \"Où est ma commande ?\"",
  "technas run my_bot --tool-call rembourser --arg montant=150", "technas deploy my_bot", "technas logs my_bot --follow", "technas handoffs",
  "technas handback +22890000001"];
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
    paint.dim("Everything offline: technas guide (`technas guide --json` for a program or a coding agent). Pilot: access opens on request.")];
  const columns = 30;
  for (const [title, where, commands] of GROUPS) {
    lines.push("", `${paint.bold(title)}  ${paint.dim(where)}`);
    for (const [usage, text] of commands) {
      const [first, ...more] = text.split("\n");
      const wide = usage.length > columns;
      // The name of the command in bold: one word, two for `secrets set`.
      const name = usage.split(" ").slice(0, usage.startsWith("secrets ") ? 2 : 1).join(" ");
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
const ARITY = { upgrade: [0, 0], guide: [0, 0], init: [0, 1], run: [0, 1], chat: [0, 1], check: [0, 1], deploy: [0, 1], list: [0, 0], versions: [1, 1], rollback: [1, 2],
  logs: [1, 1], invoke: [1, 2], remove: [1, 1], handoffs: [0, 0], handback: [0, 1], "secrets set": [2, 2], "secrets unset": [2, 2], "secrets list": [1, 1] };
// Commands that work on this machine, without a secret.
const LOCAL = new Set(["guide", "init", "run", "chat", "check", "upgrade"]);
const VALUED = { "--runtime": "runtime", "--name": "name", "--message": "message", "-n": "n", "--tool": "tool", "--choice": "choice",
  "--state": "state", "--sender": "from", "--from": "from", "--sender-name": "senderName", "--call-speech": "callSpeech", "--reason": "reason",
  "--before-reply": "beforeReply", "--tool-call": "toolCall", "--after-reply": "afterReply", "--unknown": "unknown",
  "--media": "media", "--reply-to": "replyTo", "--location": "location" };
const REPEATED = { "--arg": "args", "--secret": "secrets" };
const SWITCHES = { "--json": "json", "--help": "help", "-h": "help", "--version": "version", "--more": "more", "--no-cache": "noCache", "--no-key": "noKey", "--check": "check",
  "--no-color": "noColor", "--raw": "raw", "--all": "all", "--follow": "follow", "-f": "follow", "--call-start": "callStart", "--call-end": "callEnd" };

function parse(argv) {
  const flags = { args: [], secrets: [] };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg in SWITCHES) flags[SWITCHES[arg]] = true;
    else if (arg in VALUED || arg in REPEATED) {
      if (i + 1 >= argv.length) throw new Usage(`${arg} needs a value`);
      if (arg in VALUED) flags[VALUED[arg]] = argv[++i];
      else flags[REPEATED[arg]].push(argv[++i]);
    } else if (/^--?[a-z]/i.test(arg)) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("unknown option. Try: technas --help");
    } else rest.push(arg);
  }
  let command = rest.shift();
  if (command === "secrets") command = rest.length ? `secrets ${rest.shift()}` : "secrets";
  return { flags, command, args: rest };
}

// KEY=VALUE pairs, as an object. The value is everything after the first "=".
function pairs(list, option) {
  const found = {};
  for (const item of list) {
    const at = item.indexOf("=");
    // Not echoed: with --secret, the item holds a value.
    if (at < 1) throw new Usage(`${option} is written key=value, e.g. ${option} ${option === "--secret" ? "CLE_API=test" : "numero=42"}`);
    found[item.slice(0, at)] = item.slice(at + 1);
  }
  return found;
}

const CALL_REASONS = ["hangup", "silence", "bot", "handoff", "limit", "error"];
const UNKNOWN_REASONS = ["unknown", "unavailable", "no_credits", "off"];
// An argument of --tool-call, as the AI would send it: a number, true, false or null is read as such, the rest is text.
const typed = (value) => (/^(-?(0|[1-9]\d*)(\.\d+)?|true|false|null)$/.test(value) ? JSON.parse(value) : value);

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

// The event the options describe: a message, a choice, a tool call, a call, a step around the AI, or the raw JSON.
async function eventOf(flags, json, command) {
  // With --after-reply and --tool-call, --message is the question of the person, not an event of its own.
  const question = flags.afterReply !== undefined || flags.toolCall !== undefined;
  // What a person sends besides words: a file, a place, an answer to one message. Each one makes a written message.
  const sent = flags.media !== undefined || flags.location !== undefined;
  const others = { tool: flags.tool !== undefined, json: json !== undefined,
    callStart: Boolean(flags.callStart), callSpeech: flags.callSpeech !== undefined, callEnd: Boolean(flags.callEnd), beforeReply: flags.beforeReply !== undefined,
    toolCall: flags.toolCall !== undefined, afterReply: flags.afterReply !== undefined, unknown: flags.unknown !== undefined };
  const other = Object.values(others).some(Boolean);
  const kinds = { message: !question && (flags.message !== undefined || flags.choice !== undefined || (!other && (sent || flags.replyTo !== undefined))), ...others };
  const given = Object.keys(kinds).filter((kind) => kinds[kind]);
  if (given.length !== 1) {
    throw new Usage(`give one event: --message "text", --choice ID, --media FILE, --location LAT,LON, --tool NAME [--arg KEY=VALUE], --call-start, --call-speech "text", --call-end, `
      + `--before-reply "text", --tool-call NAME [--arg KEY=VALUE], --after-reply "answer", --unknown "text"${command === "invoke" ? ", or the event as JSON" : ""}. `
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
      location: flags.location === undefined ? undefined : locationOf(flags.location) });
  }
  if (kind === "callStart") return callStartEvent(who);
  if (kind === "callSpeech") return callSpeechEvent(flags.callSpeech, who);
  if (kind === "callEnd") return callEndEvent({ ...who, reason: flags.reason });
  if (kind === "beforeReply") return beforeReplyEvent(flags.beforeReply, who);
  if (kind === "toolCall") {
    const args = pairs(flags.args, "--arg");
    return toolCallEvent(flags.toolCall, Object.fromEntries(Object.entries(args).map(([key, value]) => [key, typed(value)])), { ...who, text: flags.message });
  }
  if (kind === "afterReply") return afterReplyEvent(flags.afterReply, { ...who, question: flags.message });
  if (kind === "unknown") return unknownEvent(flags.unknown, { ...who, reason: flags.reason });
  let event;
  try {
    event = JSON.parse(json);
  } catch {
    throw new Usage("the event is not valid JSON. Simpler: --message \"42\", or --tool NAME --arg KEY=VALUE");
  }
  if (event === null || typeof event !== "object" || Array.isArray(event)) throw new Usage("the event is a JSON object");
  return event;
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
  return `${paint.bold(fn.name)}  ${parts.join("  ")}`;
}

// The three questions of `technas init`, asked on a terminal when the command is given nothing.
async function askInit(io, paint) {
  const keys = tui.keyboard(io.stdin);
  try {
    const name = await tui.ask(keys, io.stdout, "Name of the bot", { fallback: "my_bot", paint,
      check: (answer) => (NAME_RE.test(answer) ? null : NAME_RULE) });
    const runtime = ["node", "python"][await tui.pick(keys, io.stdout, "Language", ["node", "python"], { paint })];
    // The complete python model is written by the python command: here it is not offered.
    const more = runtime === "node" && await tui.pick(keys, io.stdout, "Model", ["simple", "complete"], { paint }) === 1;
    return { name, runtime, more };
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
  const bare = !args.length && flags.runtime === undefined && flags.name === undefined && !flags.more;
  const answers = bare && out.ui.interactive ? (io.stdout.write(`${tui.state(paint.bold("Technas"), "a new bot")}\n`), await askInit(io, paint)) : null;
  const more = answers ? answers.more : Boolean(flags.more);
  const runtime = answers?.runtime ?? flags.runtime ?? "node";
  // The complete model without a name: its own folder, under its own name.
  const directory = answers?.name ?? args[0] ?? (more && flags.name === undefined ? COMPLETE_NAME : ".");
  if (!RUNTIMES.includes(runtime)) throw new Usage("--runtime is node or python");
  if (more && runtime !== "node") {
    throw new Usage("--more with --runtime python is written by the python command: pip install \"technas>=0.6.1\", then technas init --more");
  }
  let name = answers?.name ?? flags.name ?? path.basename(path.resolve(directory)).toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!NAME_RE.test(name)) {
    if (flags.name !== undefined) throw new Usage(`--name is ${NAME_RULE}`);
    name = "my_bot";
  }
  const read = (template) => fs.readFileSync(new URL(`./templates/${template}`, import.meta.url), "utf8").replaceAll("__NAME__", name);
  // The manifest holds only what the code cannot say: everything else is read from the Bot object.
  const files = [[MANIFEST, `${JSON.stringify({ runtime, entree: ENTRIES[runtime] }, null, 2)}\n`],
    ...TEMPLATES[more ? `${runtime} more` : runtime].map(([template, file]) => [file, read(template)])];
  // Where the packages of the bot are listed: deploy installs its `dependencies` in the archive.
  if (more) files.push(["package.json", `${JSON.stringify({ name, private: true, type: "module", scripts: { test: "node --test" }, dependencies: {} }, null, 2)}\n`]);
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
  if (!answers) lines.push(tui.state(paint.bold("Technas"), `bot ${paint.bold(name)}`, `${runtime}${more ? ", the complete model" : ""}`));
  lines.push("", ...tui.tree(directory, files.map(([file]) => ({ path: file, note: kept.includes(file) ? "kept (already there)" : "" })), paint));
  if (created.length) {
    const first = more ? "livraison" : "42";
    const next = [...(runtime === "python" ? ["First: pip install technas   (the python package: the bot imports technas.bot)"] : []),
      `Try it here: ${paint.bold(`technas run ${directory} --message "${first}"`)}`,
      `Talk to it:  ${paint.bold(`technas chat ${directory}`)}`,
      `Check it:    ${paint.bold(`technas check ${directory}`)}`,
      `Deploy it:   ${paint.bold(`technas deploy ${directory}`)}`,
      ...(more ? [`Its tests:   ${paint.bold("node --test")}   ${paint.dim("(in the folder, with technas installed in the project)")}`] : []),
      `Everything:  ${paint.bold("technas guide")}`];
    lines.push("", ...tui.box("Next", next, paint));
  }
  out.say(lines.join("\n"), { directory, name, runtime, entry: ENTRIES[runtime], created, kept });
  return 0;
}

// One run, as the person lives it: who spoke, what the bot answered, then the state and the journal.
function showRun(result, where, out, { event = null, raw = false, more = [], handoff = null } = {}) {
  if (raw) {
    // What travels to Technas, and nothing else: already data, whatever --json says.
    out.raw(JSON.stringify(result.response ?? null, null, 2));
    return result.ok ? 0 : 1;
  }
  const { paint } = out;
  const lines = [...tui.asked(event, paint), ...tui.answered(result.response, paint, event, handoff),
    tui.state(tui.outcome(result.outcome ?? (result.ok ? "ok" : "failed"), paint), where, result.ms == null ? "" : paint.dim(`${result.ms} ms`))];
  if (result.logs) lines.push(paint.dim("logs:"), ...result.logs.split(/\r?\n/).filter(Boolean).map((line) => paint.dim(`  ${line}`)));
  out.say([...lines, ...more].join("\n"), result);
  return result.ok ? 0 : 1;
}

/** True when the answer hands the conversation over: a written hand-off, or a call that ends with one. */
const handsOver = (response) => response !== null && typeof response === "object"
  && ((Array.isArray(response.actions) && response.actions.some((action) => action?.type === "humain")) || response.fin === "humain");

/** The number of the person of an event, when it is one: digits only. */
const personOf = (event) => (typeof event?.from === "string" && /^[0-9]{6,15}$/.test(event.from) ? event.from : null);

/** What `check` and `deploy` say of the team: its address, or, in yellow, that nobody is told. */
const teamRow = (manifest, paint) => ["team", typeof manifest?.equipe?.email === "string" ? `${manifest.equipe.email} ${TEAM_TOLD}` : paint.yellow(TEAM_NONE)];

const size = tui.weight;
const ARCHIVE_MOST = 10 * 1024 * 1024;
const STEPS = { read: "Read the bot", install: "Install the packages", pack: "Pack", send: "Send", serve: "Put in service", key: "Store the key",
  latest: "Read the latest version", upgrade: "Install with npm" };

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
  const key = io.env.TECHNAS_SECRET || io.env.TECHNAS_PAY_SECRET || undefined;
  // Read once before the first word: a bot that does not load says so now.
  const manifest = await readManifest(directory);
  const write = (lines) => io.stdout.write(`${out.clean(lines.join("\n"))}\n`);
  write([tui.state(paint.bold("Technas chat"), paint.bold(manifest.nom), "on this machine, nothing is sent"),
    paint.dim(`Write a message and press enter. ${CHAT.Media} FILE sends a file, ${CHAT.Reset} forgets the memory, Ctrl-C leaves.`), ""]);
  const keys = tui.keyboard(io.stdin);
  const steps = tui.progress({ stream: io.stdout, live: ui.live, paint });
  let buttons = [];
  let turns = 0;
  // After a hand-off the team has the conversation, as in production: the bot stays silent until /handback.
  let handed = false;
  try {
    for (;;) {
      const typed = await tui.line(keys, io.stdout, who, buttons.map((button) => button.titre), { paint });
      if (typed === null) break;
      if (typed.text === CHAT.Quit || typed.text === CHAT.Exit) break;
      if (typed.text === CHAT.Reset) {
        await forget(directory, from);
        buttons = [];
        write(tui.margin([tui.state("memory", "forgotten")], paint));
        continue;
      }
      if (typed.text === CHAT.Handback) {
        write([...tui.margin([tui.state("handback", handed ? "the bot answers again" : "the bot was already answering")], paint), ""]);
        handed = false;
        continue;
      }
      if (handed) {
        // Not played: in production the bot would stay silent, and the message would go to the team.
        write([...tui.margin([`${tui.WITH_TEAM}: the bot stays silent  (${CHAT.Handback} gives it back)`], paint), ""]);
        continue;
      }
      let event;
      if (typed.text === CHAT.Media || typed.text?.startsWith(`${CHAT.Media} `)) {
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
        const picked = typed.choice === undefined ? null : buttons[typed.choice];
        // As the channel sends a button: its title as the text, its id as the choice.
        event = messageEvent(picked ? picked.titre : typed.text, { from, name: who, choice: picked?.id });
      }
      const waiting = steps.start(`${tui.BOT} is writing`);
      let result;
      try {
        result = await run(directory, event, { secrets, key });
      } finally {
        waiting.clear();
      }
      turns += 1;
      const options = result.response?.actions?.at?.(-1);
      buttons = result.ok && options?.type === "choix" && Array.isArray(options.options) ? options.options : [];
      const answer = tui.answered(result.response, paint);
      if (result.ok && handsOver(result.response)) {
        handed = true;
        buttons = [];
      }
      // The memory goes to the margin with the journal: what the person reads stays on its own.
      const said = result.response && "etat" in result.response ? answer.slice(0, -1) : answer;
      const aside = [...(result.response && "etat" in result.response ? [tui.strip(tui.memory(result.response.etat))] : []),
        ...result.logs.split(/\r?\n/).filter(Boolean).map((text) => tui.state("log", text))];
      write([...said, ...tui.margin(aside, paint),
        `  ${paint.dim("│")} ${tui.state(tui.outcome(result.outcome, paint), result.ms == null ? "" : paint.dim(`${result.ms} ms`), handed ? paint.yellow(tui.WITH_TEAM) : "")}`,
        ...(handed ? [`  ${paint.dim(`│ in production the bot then stays silent for this person for ${LOCAL_PAUSE}  (${CHAT.Handback} gives it back)`)}`] : []),
        ...(handed && !manifest.equipe ? [`  ${paint.dim("│")} ${paint.yellow(tui.NO_TEAM)}`] : []),
        ...(result.ok ? [] : [`  ${paint.dim("│")} ${paint.yellow(`${tui.WARNING} the person would receive the fallback: ${manifest.repli ?? "the default sentence of Technas"}`)}`]), ""]);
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
    const event = await eventOf(flags, undefined, "run");
    const secrets = pairs(flags.secrets, "--secret");
    for (const value of Object.values(secrets)) out.hide(value);
    // A bot built with { sdk: true } connects ctx.technas with the secret of this machine.
    const result = await run(directory, event, { secrets, key: io.env.TECHNAS_SECRET || io.env.TECHNAS_PAY_SECRET || undefined });
    const more = [];
    if (result.ok && event.type !== "connector.tool" && result.response && "etat" in result.response) {
      const path = await import("node:path");
      more.push(out.paint.dim(result.response.etat && Object.keys(result.response.etat).length
        ? `memory kept in ${path.join(directory, ".technas", "state.json")} for the next run (start over: --state '{}')` : "memory of the conversation: forgotten"));
    }
    if (!result.ok && !out.asJson) more.push(`${out.paint.bold("fix:")} read the last line above, correct the code, run the same command again.`);
    // A hand-off: what happens next in production, and whether a team is told. The bot is read once more for its team.
    const handoff = result.ok && handsOver(result.response) && !out.asJson && !flags.raw
      ? { number: personOf(event), pause: LOCAL_PAUSE, team: Boolean((await readManifest(directory)).equipe) } : null;
    return showRun(result, "local", out, { event, raw: flags.raw, more, handoff });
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
  async check(flags, [directory = "."], out) {
    const watch = watcher(out);
    let found;
    try {
      found = await check(directory, { cache: !flags.noCache, onStep: watch.onStep });
      watch.shown();
    } finally {
      watch.stop();
    }
    const { paint } = out;
    const { manifest } = found;
    const tools = (manifest.outils ?? []).map((tool) => `${tool.nom}(${Object.keys(tool.parametres?.properties ?? {}).join(", ")})`);
    const calls = (manifest.evenements ?? []).filter((e) => e.startsWith("call."));
    const hooks = (manifest.evenements ?? []).filter((e) => e.startsWith("ai."));
    const rows = [["runtime", `${manifest.runtime} (${manifest.entree})${found.bot ? "" : ", a bare handle(event, ctx)"}`],
      ["events", (manifest.evenements ?? ["whatsapp.message"]).join(", ")],
      ["tools", tools.join(", ") || "none"],
      ["timeout", `${manifest.delai_s ?? 3} s`],
      ["network", (manifest.reseau ?? []).join(", ") || "no host named"],
      ["clock", `${manifest.fuseau ?? "the time zone of each number"}, language ${manifest.langue ?? "not set"}`],
      ["fallback", manifest.repli ?? "the default sentence of Technas"],
      teamRow(manifest, paint),
      ...(calls.length ? [["calls", `${calls.includes("call.start") ? "your greeting" : "the greeting of Technas"}, then your code answers each turn `
        + "(voice calls are opened account by account by Technas)"]] : []),
      ...(hooks.length ? [["ai", `your code steps in: ${hooks.map((e) => e.slice(3)).join(", ")}`]] : []),
      ...(manifest.consignes ? [["instructions", "yes"]] : []),
      ...(manifest.medias === true ? [["media", MEDIA_KEPT]] : []),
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
  return [`${paint.dim(when(l.at))}  v${l.version}  ${l.event ?? "-"}  ${tui.outcome(l.outcome, paint)}  ${paint.dim(`${l.ms ?? "-"} ms`)}`,
    ...l.lines.split(/\r?\n/).filter(Boolean).map((line) => paint.dim(`  ${line}`))].join("\n");
}

// One person handed to the team: the number, when, by whom, what the person wrote, then where the conversation is;
// what the person wrote since, indented.
function handoffBlock(handoff, paint) {
  const one = (text) => text.split(/\s*\r?\n\s*/).join(" ").trim();
  const where = handoff.waiting ? paint.yellow(tui.state(tui.WITH_TEAM, `bot silent for ${tui.span(handoff.silentFor)} more`)) : paint.dim("bot answers");
  return [[paint.bold(`+${handoff.number}`), paint.dim(when(handoff.at.getTime() / 1000)), BY[handoff.by] ?? handoff.by, one(handoff.said), where].filter(Boolean).join("  "),
    ...handoff.since.map((message) => paint.dim(`  ${when(message.at.getTime() / 1000)}  ${one(message.said)}`))];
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

const COMMANDS = {
  async deploy(functions, flags, [directory = "."], out, io) {
    const watch = watcher(out);
    let fn;
    // What was read from the bot before it left: the answer of Technas never gives the address of the team back.
    let manifest = null;
    const onStep = (name, state, details = {}) => {
      if (name === "read" && state === "done" && details.manifest) manifest = details.manifest;
      watch.onStep(name, state, details);
    };
    try {
      fn = await functions.deploy(directory, { cache: !flags.noCache, key: !flags.noKey, onStep });
      watch.shown();
    } finally {
      watch.stop();
    }
    const { paint } = out;
    const rows = [...(fn.events.length ? [["events", fn.events.join(", ")]] : []), ...(fn.tools.length ? [["tools", fn.tools.join(", ")]] : []),
      ...(fn.timeoutS == null ? [] : [["timeout", `${fn.timeoutS} s`]]), ...(manifest ? [teamRow(manifest, paint)] : [])];
    const closing = out.ui.humor ? CLOSING[Math.floor((io.random ?? Math.random)() * CLOSING.length) % CLOSING.length] : null;
    out.say(["", `${paint.green(tui.CHECK)} Deployed ${tui.state(paint.bold(fn.name), fn.version == null ? "no version" : `v${fn.version}`, fn.runtime ?? "-")}`,
      ...tui.table(rows, paint),
      ...(fn.keyStored ? ["TECHNAS_SECRET stored as a secret of this bot, so ctx.technas works"] : []),
      ...(fn.keyStored === false && !fn.secrets.includes("TECHNAS_SECRET")
        ? [`${paint.yellow(tui.WARNING)} TECHNAS_SECRET is not a secret of this bot yet, and ctx.technas needs it: technas secrets set ${fn.name} TECHNAS_SECRET`] : []),
      `Try it: ${paint.bold(`technas invoke ${fn.name} --message "42"`)}`, ...(closing ? [paint.dim(closing)] : [])].join("\n"), fn);
    return 0;
  },
  async list(functions, flags, args, out) {
    const found = await functions.list();
    out.say(found.map((fn) => summary(fn, out.paint)).join("\n") || "No function yet. Start with: technas init", found);
    return 0;
  },
  async versions(functions, flags, [name], out) {
    const fn = await functions.get(name);
    const lines = fn.versions.map((v) => `v${v.version}  ${when(v.createdAt)}  ${(v.digest ?? "-").slice(0, 12)}${v.active ? `  ${out.paint.green("in service")}` : ""}`);
    out.say(lines.join("\n") || `${fn.name} has no version`, fn.versions);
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
    const first = found.handoffs.find((handoff) => handoff.waiting);
    if (first) lines.push(paint.dim(`Hand a conversation back: technas handback +${first.number}`));
    if (!found.team) lines.push(paint.yellow(NO_TEAM_ADDRESS));
    out.say(lines.join("\n"), found.toWire());
    return 0;
  },
  async handback(functions, flags, [number], out) {
    const { paint } = out;
    if (flags.all ? number !== undefined : number === undefined) {
      throw new Usage("give the number of one person, e.g. technas handback +22890000001, or --all for everyone your team has");
    }
    if (flags.all) {
      const returned = await functions.handBackAll();
      out.say(returned ? `${paint.green(tui.CHECK)} The bot answers ${returned} ${returned === 1 ? "person" : "people"} again.` : "No one was with your team.", { returned });
      return 0;
    }
    // Not echoed, like every argument that is refused.
    if (!NUMBER_RE.test(number)) throw new Usage("the number is the country code then the number, digits only, e.g. technas handback +22890000001");
    const returned = await functions.handBack(number);
    const whom = `+${number.replace(/^\+/, "")}`;
    out.say(returned ? `${paint.green(tui.CHECK)} The bot answers ${whom} again.` : `The bot was already answering ${whom}.`, { returned });
    return 0;
  },
  async invoke(functions, flags, [name, json], out) {
    const event = await eventOf(flags, json, "invoke");
    const result = await functions.invoke(name, event);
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

async function command(argv, io) {
  const ui = tui.createTui({ stdout: io.stdout, stderr: io.stderr, stdin: io.stdin, env: io.env, json: argv.includes("--json"),
    noColor: argv.includes("--no-color"), platform: io.platform });
  const out = output(io, ui);
  out.hide(io.env.TECHNAS_SECRET);
  out.hide(io.env.TECHNAS_PAY_SECRET);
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
    if (command === "mcp") {
      return out.fail("not_in_node", "`technas mcp` (a server for coding agents) is in the python command: pip install \"technas>=0.6.0\", "
        + "then `technas mcp`. Here, `technas guide --json` gives an agent the same knowledge as data.");
    }
    if (command === undefined || command === "secrets") throw new Usage("a command is missing. Try: technas --help (or: technas guide)");
    if (!(command in ARITY)) throw new Usage("unknown command. Try: technas --help");
    const [least, most] = ARITY[command];
    if (args.length < least) throw new Usage(`\`technas ${command}\` needs ${least === 2 ? "a name and a key" : "a name"}. Try: technas ${command} --help`);
    if (args.length > most) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("too many arguments (the value of a secret is never an argument: it is read on standard input)");
    }
    if (LOCAL.has(command)) return await LOCAL_COMMANDS[command](flags, args, out, io);
    const functions = io.functions ?? createTechnasFunctions({ secret: io.env.TECHNAS_SECRET || io.env.TECHNAS_PAY_SECRET || "" });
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
    if (error instanceof TechnasError) return out.fail(error.code, error.message, error.defects, remedy(error.code, error.status));
    if (error?.code && typeof error.code === "string" && error.syscall) {
      return out.fail("io", `the file or folder could not be read or written (${error.code})`, [], remedy("io"));
    }
    throw error;
  }
}
