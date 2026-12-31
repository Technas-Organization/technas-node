// The guide of hosted bots, as data: `technas guide` prints it, `technas guide --json` gives it to a
// program or a coding agent, and each `technas <command> --help` is cut from it. Offline: no call.
// The data has the same shape as the guide of the python command (`technas guide --json` there).
import { LIMITS } from "./bot.mjs";
import * as CANVAS from "./canvas.mjs";
import { LIMITS as WEB } from "./web.mjs";
import { MAX_ARCHIVE_BYTES, MAX_FILES, MAX_UNPACKED_BYTES, VERSION, WEB_PORT } from "./functions.js";

const MB = 1024 * 1024;
const n = (value) => value.toLocaleString("en-US");
const JSON_OPTION = { flags: ["--json"], help: "print the result as JSON, for a program (never coloured, byte for byte the same on every machine)", takes_value: false, repeatable: false };
const COLOR_OPTION = { flags: ["--no-color"], help: "no colour. Colours are written on a terminal only; also off with NO_COLOR, TERM=dumb or CI, "
  + "forced with FORCE_COLOR=1; TECHNAS_PLAIN=1: no colour, no animation, no closing line", takes_value: false, repeatable: false };
// The live stream of a call: the bot hands the offer to the server of its owner, which reads it.
const STREAM_BOT = `import { Bot, Say } from "technas/bot";

const bot = new Bot("ecoute", { timeout: 5, network: ["api.example.com"] });
bot.callStream({ audio: true, video: true, fps: 5 });

bot.onCallStart(async (call, ctx) => {
  if (call.stream) {                                   // your server reads the stream, not the hosted bot
    await fetch("https://api.example.com/calls", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + ctx.secret("API_KEY") },
      body: JSON.stringify({ call: call.id, url: call.stream.url, secret: call.stream.secret }),
    });
  }
  return new Say("Bonjour, je vous écoute.");
});

bot.onCallSpeech((turn, ctx) => new Say("Je note."));

export const handle = bot.handle;
`;
const STREAM_READER = `import { connect } from "technas/stream";

export async function follow(url, secret) {
  let seconds = 0;
  let images = 0;
  const stream = connect(url, secret);                 // the secret goes in Authorization: Bearer
  for await (const frame of stream) {
    // audio: 16-bit PCM, mono, 16 kHz, 20 ms a frame; video: frame.jpeg is one whole JPEG
    if (frame.type === "audio") seconds += frame.pcm.length / 2 / stream.format.audio.rate;
    else if (frame.type === "video") images += 1;
    else if (frame.type === "camera") console.log(\`camera \${frame.on ? "on" : "off"} at \${frame.atMs} ms\`);
    else if (frame.type === "microphone") console.log(frame.on ? "microphone open" : "microphone muted");
    else if (frame.type === "interrupted") console.log(\`the caller cut the assistant off at \${frame.atMs} ms\`);
  }
  console.log(\`call over: \${seconds.toFixed(1)} s of sound, \${images} images\`);
}
`;
const CANVAS_BOT = `import { Bot, Say } from "technas/bot";
import { ExamPanel, ExamQuestion, Shown } from "technas/canvas";

const bot = new Bot("examen", { fallback: "Un instant, je vous passe quelqu'un." });
bot.callShow();                                  // this bot draws the screen of its video calls

bot.onCallSpeech((turn) => {
  // An audio call, WhatsApp, a phone number: say it all.
  if (!turn.canShow) return new Say("Question 3 : quelle est la capitale du Togo ? 1, Lomé. 2, Accra. 3, Cotonou.");
  if (turn.text.toLowerCase().includes("fini")) {
    return new Say("C'est fini, bravo.").show(new ExamPanel("Examen fini", ["8 bonnes réponses sur 10"]));
  }
  const question = new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?",
    choices: ["Lomé", "Accra", "Cotonou"], shown: Shown.TEXT, seconds: 20, elapsed: 95 });
  // The clocks and the bar move by themselves: nothing to send again.
  return new Say("Question 3.").show(question);
});

export const handle = bot.handle;
`;
const CANVAS_OWN = `import { Say } from "technas/bot";
import { Align, Bar, Box, Canvas, Clock, ClockFormat, Image, Text, Weight } from "technas/canvas";

const screen = new Canvas({ width: 720, height: 720, background: "#0F1B2D", items: [
  new Text("Votre commande", { x: 36, y: 30, size: 34, weight: Weight.BOLD, width: 648, minSize: 22 }),
  new Box({ x: 36, y: 110, width: 648, height: 94, color: "#1B2B45", radius: 20 }),
  new Text("Livraison dans", { x: 60, y: 138, size: 30, width: 360, minSize: 20 }),
  Clock.remaining(90, { x: 660, y: 138, size: 30, align: Align.RIGHT, format: ClockFormat.MINUTES }),
  new Image("https://example.com/boutique/pagne.png", { x: 36, y: 230, width: 648, height: 400 }),
  Bar.remaining(90, { x: 36, y: 668, width: 648, height: 22, color: "#F2B441", track: "#1B2B45", radius: 11,
    alertBelow: 10, alertColor: "#F26D5B" }),
] });
export const answer = new Say("Voici votre commande.").show(screen, { seconds: 90 });
`;
const SHOW_BOT = `import { Bot, Say } from "technas/bot";

const bot = new Bot("quiz", { fallback: "Un instant, je vous passe quelqu'un." });
bot.callShow();                                  // this bot shows images in its video calls

const QUESTION = "https://example.com/quiz/question-3.png";

bot.onCallSpeech((turn) => {
  // An audio call, WhatsApp, a phone number: say it instead.
  if (!turn.canShow) return new Say("Question 3 : quelle est la capitale du Togo ?");
  // The face of the assistant comes back.
  if (turn.text.toLowerCase().includes("lomé")) return new Say("Bravo, c'est Lomé.").show(null);
  // Stays 60 seconds, or until the next one.
  return new Say("Regardez la question 3.").show(QUESTION, { seconds: 60 });
});

export const handle = bot.handle;
`;

const STREAM_SENDER = `import { StreamError, connect } from "technas/stream";

export async function talk(url, secret, pcm) {         // pcm: 16-bit PCM, mono, 16 kHz, any length
  const stream = await connect(url, secret).open();
  try {
    if (stream.format.send.audio === null) return;     // not declared by the bot, or not granted for this call
    await stream.sendAudio(pcm);                       // cut in frames of 20 ms, sent at the pace of a call
    // The caller cut in: an "interrupted" frame comes, your sound not played yet is dropped. Send no more of it.
    // await stream.flush();                           // drop it yourself (interruptible: false)
  } catch (error) {
    if (!(error instanceof StreamError)) throw error;
    console.log("not sent:", error.code);              // not_granted, invalid_frame, closed
  } finally {
    await stream.close();
  }
}
`;
const option = (flag, help, { value = false, repeatable = false, choices } = {}) =>
  ({ flags: [flag], help, takes_value: value !== false, repeatable, ...(choices ? { choices } : {}), ...(value ? { value } : {}) });
const NAME = { name: "name", help: "the name of the bot", required: true };
const DIRECTORY = (help) => ({ name: "directory", help, required: false });
const RAW_OPTION = option("--raw", "print only what the bot answered, as it travels to Technas (JSON), instead of the conversation");
const EVENT_OPTIONS = (local) => [
  option("--message", "a person writes this text", { value: "TEXT" }),
  option("--choice", "a person picks this choice (the id given to Reply.choices)", { value: "ID" }),
  option("--media", local ? "a person sends this file of your machine (bot.onMedia); its caption with --message. The kind is read from the end of the name"
    : "a person sends the file at this https address (bot.onMedia): the hosted bot downloads it from there; its caption with --message", { value: local ? "FILE" : "URL" }),
  option("--reply-to", "the person answers this message in particular (message.replyTo.id); goes with --message, --media or --location", { value: "ID" }),
  option("--location", "a person shares this place (message.location): the latitude, a comma, the longitude", { value: "LAT,LON" }),
  option("--state", local ? "the memory of the conversation to start from, as JSON. Without it, the memory of the last run is reused "
    + "(kept in .technas/state.json, per sender); --state '{}' starts over"
    : "the memory of the conversation to start from, as JSON (default: the one the server keeps for the sender)", { value: "JSON" }),
  option("--tool", "the AI calls this tool", { value: "NAME" }),
  option("--arg", "one argument of the tool (repeat it); the bot reads the text as the declared type", { value: "KEY=VALUE", repeatable: true }),
  option("--sender", "the number of the person, digits only (default 22890000000)", { value: "NUMBER" }),
  option("--sender-name", "their first name (default Test)", { value: "NAME" }),
  option("--call-start", "a voice call: a person calls the number (bot.onCallStart)"),
  option("--call-speech", "a voice call: the caller says this (bot.onCallSpeech)", { value: "TEXT" }),
  option("--call-keys", "a voice call: the caller presses these keys, 0-9, * and #, 32 at most, then # (bot.onCallKeys); \"\" for a # alone", { value: "KEYS" }),
  option("--keys-end", "with --call-keys: how the keys ended, terminator (the caller pressed #, default), timeout (3 seconds without a key) or max (32 keys)",
    { value: "END" }),
  option("--call-video", "a video call: the bot receives this image of the camera of the caller, a JPEG file of this machine (bot.onCallVideo). "
    + "No camera is opened, the image is never printed", { value: "FILE" }),
  option("--video-at", "with --call-video: seconds since the call started when the image was taken (image.at)", { value: "SECONDS" }),
  option("--call-camera", "a video call: the caller turns the camera off, or back on (bot.onCallCamera): on or off. No camera is opened", { value: "ON|OFF" }),
  option("--camera-at", "with --call-camera: seconds since the call started when the camera changed (camera.at)", { value: "SECONDS" }),
  option("--call-microphone", "a call, audio or video: the caller mutes the microphone, or opens it again (bot.onCallMicrophone): on or off. No microphone is opened", { value: "ON|OFF" }),
  option("--microphone-at", "with --call-microphone: seconds since the call started when the microphone changed (microphone.at)", { value: "SECONDS" }),
  option("--call-interrupted", "a call: the caller cuts the assistant off, by speaking over it or with a key (bot.onCallInterrupted). Nobody speaks"),
  option("--interrupted-at", "with --call-interrupted: seconds since the call started when the caller cut in (interrupted.at)", { value: "SECONDS" }),
  option("--call-stream-state", "a call: your server connected to the live stream, left it, another client was refused, or a person stopped it (bot.onCallStream): "
    + "connected, disconnected, refused or stopped. No call is placed", { value: "STATE" }),
  option("--can-show", "with a turn of a call: the call can show an image (canShow), as a video call on Technas Chat for a bot with bot.callShow(). The answer says what the bot shows"),
  ...(local ? [
    option("--call-stream", "a call starts and its live stream is served on this machine, as Technas sends it, for the reader of your server (bot.callStream). "
      + "bot.onCallStart receives call.stream; the secret is never printed. No call is placed"),
    option("--stream-audio", "with --call-stream: the sound replayed, a WAV file of this machine (16-bit PCM, mono, 16,000 Hz); silence without it", { value: "FILE.wav" }),
    option("--stream-video", "with --call-stream: the image repeated, a JPEG file of this machine; a small grey image without it", { value: "FILE.jpg" }),
    option("--stream-seconds", "with --call-stream: how long the stream plays once your reader connects (the length of the WAV file, else 10)", { value: "SECONDS" }),
    option("--stream-port", "with --call-stream: the port of this machine the stream is served on (a free one without it)", { value: "PORT" }),
  ] : []),
  option("--call-end", "a voice call: the call is over (bot.onCallEnd); --reason says why"),
  option("--before-reply", "the AI is about to answer this message (bot.beforeReply)", { value: "TEXT" }),
  option("--tool-call", "the AI is about to call this tool (bot.onToolCall); its arguments with --arg, where a number, true or false "
    + "is read as such; the question of the person with --message", { value: "NAME" }),
  option("--after-reply", "the AI wrote this answer (bot.afterReply); the question of the person with --message", { value: "ANSWER" }),
  option("--unknown", "the AI does not answer this message (bot.onUnknown); --reason says why", { value: "TEXT" }),
  option("--reason", "with --call-end: hangup (default), silence, bot, handoff, limit or error; with --unknown: unknown (default), "
    + "unavailable, no_credits or off", { value: "REASON" }),
  option("--due", "a reminder asked with ctx.later is due (bot.onDue): its data as JSON, e.g. --due '{\"job\": \"a1\"}' (null for none)", { value: "DATA_JSON" }),
  option("--callback", "a return address asked with ctx.callback was called (bot.onCallback): the body your server sends, as JSON, e.g. "
    + "--callback '{\"ok\": true}'; alone, null. --data gives its data, --expired plays it expired (no body)", { value: "BODY_JSON" }),
  option("--expired", "with --callback: nobody called the address in time (result.expired, no body)"),
  option("--attempt", "with --due or --callback: its place in the chain, 1 (default) to 100", { value: "N" }),
  option("--key", "with --due, --callback or --status: the key it was asked with (due.key, result.key, status.key)", { value: "KEY" }),
  option("--status", "Meta says how a message sent with .track(key) went (bot.onStatus): sent, delivered, read or failed, e.g. --status read --key q1. "
    + "read may never come: never wait for it", { value: "sent|delivered|read|failed" }),
  ...(local ? [option("--channel-connected", "an Instagram account, a Facebook page or a WhatsApp number was just connected with a link (bot.onChannelConnected). Nothing is connected",
    { value: "instagram|messenger|whatsapp" })] : []),
  option("--schedule", local ? "a scheduled task runs now (bot.onSchedule): its name, e.g. --schedule morning; alone, the only task of the bot. Nobody is behind it: "
    + "no --sender, no --state, no --profile" : "a scheduled task runs now (bot.onSchedule): its name, e.g. --schedule morning. The next run in production stays where it is",
  { value: "NAME" }),
  option("--channel", "where the person writes: whatsapp (default), instagram, messenger or telegram (a bot that declares them: new Bot(name, { channels: [...] })); "
    + "what changes there is listed. With --due or --callback, also call (the person is still on the call that asked it: the voice says the answer; "
    + "technas run only)", { value: "whatsapp|instagram|messenger|telegram|call" }),
];

// A request of a web app, played once: the same options for `run` (here) and `invoke` (the version in service).
const WEB_OPTIONS = [
  option("--get", "a web app: a visitor asks this path with GET; a query may follow the path (\"/api/tarifs?jour=2026-12-20\")", { value: "PATH" }),
  option("--post", "a web app: a visitor sends a POST to this path; its body with --data", { value: "PATH" }),
  option("--put", "a web app: a PUT to this path; its body with --data", { value: "PATH" }),
  option("--patch", "a web app: a PATCH to this path; its body with --data", { value: "PATH" }),
  option("--delete", "a web app: a DELETE on this path", { value: "PATH" }),
  option("--data", "the body of the request as JSON, an object or a list; goes with --post, --put or --patch", { value: "JSON" }),
  option("--origin", "the site the request comes from, as a browser sends it (request.origin when the app allows it)", { value: "ORIGIN" }),
];

function command(name, summary, { args = [], options = [], examples, secret = true }) {
  const all = [JSON_OPTION, COLOR_OPTION, ...options];
  const usage = ["technas", name, "[-h]", ...all.map((o) => `[${o.flags[0]}${o.value ? ` ${o.value}` : ""}]`),
    ...args.map((a) => (a.required ? a.name : `[${a.name}]`))].join(" ");
  return { name, summary, usage, arguments: args, options: all.map(({ value, ...rest }) => rest), examples, needs_secret: secret };
}

const COMMANDS = [
  command("guide", "print the whole guide, offline: classes, commands, limits, errors and what to do",
    { examples: ["technas guide", "technas guide --json"], secret: false }),
  command("init", "create a bot to start from: technas.json and its code (never replaces a file). Without any argument, on a terminal, it asks: "
    + "the name, node or python, the simple model, the complete one or a menu", {
    args: [DIRECTORY("the folder to create or fill (default: here; with --more and no name: mon_bot_exhaustif)")],
    options: [option("--runtime", "node (default) or python", { value: "RUNTIME", choices: ["node", "python"] }),
      option("--name", "the name of the bot (default: the name of the folder)", { value: "NAME" }),
      option("--more", "the complete, commented model: several messages, link, choices, memory of the conversation, hand-off, typed tools, "
        + "secret, logs, outbound call, error caught, the SDK inside the bot, a second file imported, a voice call, the four steps around the AI and its "
        + "instructions, a file received and answered with a quote, an image and a document sent, a place, a long job that calls the bot back (ctx.later), a document a partner server sends back (ctx.callback), and its tests"),
      option("--menu", "a menu: the person picks a choice, a function answers; a sub-menu, a number kept in ctx.db, and its tests"),
      option("--web", "a web app instead of a bot (technas/web): web.mjs, three routes commented for a beginner, a typed body, and its tests in web.test.mjs")],
    examples: ["technas init my_bot", "technas init my_bot --menu", "technas init --more", "technas init my_bot --more", "technas init . --name suivi_commande", "technas init my_bot --runtime python",
      "technas init my_api --web"],
    secret: false }),
  command("run", "play the bot of a folder on THIS machine: no key, no deploy", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [...EVENT_OPTIONS(true),
      option("--secret", "a secret for this run only (repeat it). A test value: the real one goes through `technas secrets set`", { value: "KEY=VALUE", repeatable: true }),
      option("--setting", "a setting for this run only (repeat it), e.g. --setting images=couleur. Without it, the defaults of the bot. In service: technas settings set",
        { value: "NAME=VALUE", repeatable: true }),
      option("--profile", "what the bot keeps of this person (ctx.profile), as a JSON object, e.g. --profile '{\"niveau\": \"B1\"}'. Without it, the profile of the last run "
        + "is read again (kept in .technas/profile.json, per sender); --profile '{}' starts over", { value: "JSON" }),
      RAW_OPTION,
      option("--web", "a web app: serve it on this machine (127.0.0.1) until Ctrl-C, one line per request. It answers as Technas would: a preflight, "
        + "404, 405, 413, 400 and the CORS headers; the code is read again at each request"),
      option("--port", `with --web: the port to listen on (default ${WEB_PORT})`, { value: "PORT" }),
      ...WEB_OPTIONS],
    examples: ["technas run my_bot --message \"42\"", "technas run my_bot --message \"Bonjour\" --setting images=couleur",
      "technas run my_bot --message \"Bonjour\" --profile '{\"niveau\": \"B1\"}'", "technas run my_bot --choice oui", "technas run my_bot --tool etat_commande --arg numero=42",
      "technas run my_bot --message \"Bonjour\" --state '{}'", "technas run my_bot --media ./photo.jpg --message \"Ma facture\"",
      "technas run my_bot --message \"Oui\" --reply-to wamid.1", "technas run my_bot --location 6.13,1.22", "technas run my_bot --call-start", "technas run my_bot --call-speech \"Où est ma commande ?\"",
      "technas run my_bot --call-keys 1234", "technas run my_bot --call-keys 1234 --keys-end timeout", "technas run my_bot --call-video face.jpg --video-at 12.5",
      "technas run my_bot --call-camera off --camera-at 12.5", "technas run my_bot --call-microphone off --microphone-at 12.5", "technas run my_bot --call-interrupted --interrupted-at 12.5", "technas run my_bot --call-stream-state stopped", "technas run my_bot --call-speech \"la question\" --can-show", "technas run my_bot --call-stream --stream-audio hello.wav", "technas run my_bot --call-end --reason silence", "technas run my_bot --before-reply \"horaires\"",
      "technas run my_bot --due '{\"job\": \"a1\"}'", "technas run my_bot --due '{\"job\": \"a1\"}' --attempt 2",
      "technas run my_bot --due '{\"commande\": \"42\"}' --channel call", "technas run my_bot --message \"menu\" --channel instagram", "technas run my_bot --channel-connected instagram",
      "technas run my_bot --callback '{\"ok\": true}' --data '{\"job\": \"a1\"}'", "technas run my_bot --callback --expired --data '{\"job\": \"a1\"}'",
      "technas run my_bot --status read --key q1", "technas run my_bot --schedule morning",
      "technas run my_bot --tool-call rembourser --arg montant=150", "technas run my_bot --after-reply \"Votre commande part demain.\" --message \"Où est ma commande ?\"",
      "technas run my_bot --unknown \"Vous livrez sur Mars ?\" --reason unknown",
      "technas run my_bot --message \"42\" --raw", "technas run my_api --web", `technas run my_api --web --port ${WEB_PORT}`, "technas run my_api --get /api/tarifs",
      "technas run my_api --post /api/rendez-vous --data '{\"service\":\"vidange\",\"day\":\"2026-12-20\",\"phone\":\"90000001\"}'"],
    secret: false }),
  command("chat", "talk to the bot of a folder on THIS machine, live: write, pick a button with the arrows, see the memory and the journal after each answer, until Ctrl-C. "
    + "Needs a terminal; `/media FILE` sends a file of your machine (a caption may follow), `/reset` forgets the memory. After a hand-off the bot stays silent, "
    + "as in production (`with your team` in the margin): `/handback` gives the conversation back to it. A reminder asked with ctx.later plays "
    + "after its delay; `/due` plays it now. A return address asked with ctx.callback is on example.com: `/callback BODY_JSON` plays the call of your "
    + "server, `/callback` alone its expiry", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--sender", "the number of the person, digits only (default 22890000000)", { value: "NUMBER" }),
      option("--sender-name", "their first name (default Test)", { value: "NAME" }),
      option("--secret", "a secret for this conversation only (repeat it). A test value", { value: "KEY=VALUE", repeatable: true }),
      option("--setting", "a setting for this conversation only (repeat it), e.g. --setting images=couleur", { value: "NAME=VALUE", repeatable: true })],
    examples: ["technas chat my_bot", "technas chat my_bot --secret CLE_API=test"],
    secret: false }),
  command("check", "verify everything deploy verifies (the bot loads, manifest, limits, the rules of calls and of the steps around the AI, packages, archive) and send nothing", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--no-cache", "install the dependencies of package.json again")],
    examples: ["technas check my_bot", "technas check my_bot --json"], secret: false }),
  command("menus record", "record the menus of calls once in a voice, listen to each file again, and write menus.json: no AI is then spent to read them (AI credits)", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--dry-run", "what is missing: nothing recorded, nothing spent"), option("--voice", "the voice, the one of your calls (marin by default)", { value: "VOICE" }),
      option("--base-url", "the public https address of the folder where you put the files", { value: "URL" }),
      option("--out", "where the files are written (menus_audio by default)", { value: "FOLDER" }),
      option("--max-credits", "stop at this many AI credits (200 by default)", { value: "N" })],
    examples: ["technas menus record my_bot --dry-run", "technas menus record my_bot --voice marin --base-url https://media.example.com/menus"] }),
  command("deploy", "put the bot of a folder in service, as a new version", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--no-cache", "install the dependencies of package.json again"),
      option("--no-key", "for a bot with sdk: true: do not store TECHNAS_SECRET as a secret of the bot"),
      option("--note", "what this version changes, for you and your team (500 characters at most)", { value: "TEXT" }),
      option("--track", "give this version to the people of a test only: internal (you and your team) or external (the people you invite). Default: production", { value: "TRACK" })],
    examples: ["technas deploy my_bot", "technas deploy my_bot --track internal", "technas deploy my_bot --note \"Fixes the price on Mondays\"", "technas deploy my_bot --json"] }),
  command("list", "your bots in service", { examples: ["technas list"] }),
  command("versions", "the versions kept for a bot, and the one in service", { args: [NAME], examples: ["technas versions my_bot"] }),
  command("promote", "move the version of a test up, as it was tested, without a new deploy", {
    args: [NAME],
    options: [option("--from", "the test the version comes from: internal or external", { value: "TRACK" }),
      option("--to", "external or production (default: one step up)", { value: "TRACK" })],
    examples: ["technas promote my_bot --from internal", "technas promote my_bot --from external --to production"] }),
  command("tracks", "the tests of a bot and its production: versions, testers, link, what the testers wrote", {
    args: [NAME], options: [option("--add", "give the internal test to this number, with its country code, or to this account of Technas Chat, tc- then a UUID (repeat it)", { value: "NUMBER", repeatable: true })],
    examples: ["technas tracks my_bot", "technas tracks my_bot --add 22890000000"] }),
  command("rollback", "put an earlier version back in service (default: the previous one)", {
    args: [NAME, { name: "version", help: "the version to put back, as listed by `technas versions`", required: false }],
    examples: ["technas rollback my_bot", "technas rollback my_bot 2"] }),
  command("secrets set", "set a secret: the value is read on standard input, never an argument", {
    args: [NAME, { name: "key", help: "the name of the secret: capital letters, digits and underscores", required: true }],
    examples: ["technas secrets set my_bot CLE_API < key.txt", "printf %s \"$CLE_API\" | technas secrets set my_bot CLE_API"] }),
  command("secrets unset", "remove a secret", { args: [NAME, { name: "key", help: "the name of the secret", required: true }],
    examples: ["technas secrets unset my_bot CLE_API"] }),
  command("secrets list", "the names of the secrets (never their values)", { args: [NAME], examples: ["technas secrets list my_bot"] }),
  command("settings set", "change a setting of the bot (ctx.settings), without deploying: the next event carries it", {
    args: [NAME, { name: "setting", help: "the name of the setting, e.g. images", required: true },
      { name: "value", help: "the value: a text, a number, true or false (read as the type the bot declares)", required: true }],
    examples: ["technas settings set my_bot images couleur", "technas settings set my_bot questions 10"] }),
  command("settings unset", "give a setting back the default the bot declares", { args: [NAME, { name: "setting", help: "the name of the setting", required: true }],
    examples: ["technas settings unset my_bot images"] }),
  command("settings list", "each setting of the bot: type, choices, default, and the value now", { args: [NAME],
    examples: ["technas settings list my_bot", "technas settings list my_bot --json"] }),
  command("channels connect", "a link the owner of an Instagram account, of a Facebook page or of a WhatsApp number opens to connect it to a bot (opened account by account)", {
    args: [NAME, { name: "channel", help: "instagram, messenger or whatsapp (a number of its owner, who pays Meta: one per app)", required: true }],
    options: [option("--return-url", "the page of yours the person lands on afterwards, https://, on the list of your app; it receives ?channel=…&result=…", { value: "URL" }),
      option("--expires-in", "seconds the link stays valid, 300 to 86400", { value: "SECONDS" }),
      option("--reference", "whose account it is on your side, when one bot answers for many customers (Instagram and Messenger): it comes back in message.receiver.reference", { value: "ID" }),
      option("--quiet-after-team-reply", "how long the bot stays silent for a person after the owner answered them, 0 to 1440 minutes (Instagram and Messenger)", { value: "MINUTES" })],
    examples: ["technas channels connect my_bot instagram --return-url https://example.com/connected"] }),
  command("channels disconnect", "the bot answers nothing on this account any more; its owner connects it again with a new link", {
    args: [NAME, { name: "channel", help: "instagram, messenger or whatsapp", required: true }, { name: "account", help: "the id of the account, as technas channels list gives it", required: true }],
    examples: ["technas channels disconnect my_bot instagram 17841400000000001"] }),
  command("channels list", "the Instagram accounts, Facebook pages and WhatsApp numbers connected to a bot", { args: [NAME],
    examples: ["technas channels list my_bot", "technas channels list my_bot --json"] }),
  command("profile get", "what one bot keeps of one person (ctx.profile), by phone number: never a list of everyone", {
    args: [NAME, { name: "number", help: "the phone number of the person, with its country code, e.g. +22890000000", required: true }],
    examples: ["technas profile get my_bot +22890000000", "technas profile get my_bot +22890000000 --json"] }),
  command("profile delete", "forget what one bot keeps of one person", {
    args: [NAME, { name: "number", help: "the phone number of the person, with its country code", required: true }],
    examples: ["technas profile delete my_bot +22890000000"] }),
  command("profile export", "what EACH bot of the app keeps of one person: the answer to a person who asks what you keep of them", {
    args: [{ name: "number", help: "the phone number of the person, with its country code", required: true }],
    examples: ["technas profile export +22890000000", "technas profile export +22890000000 --json"] }),
  command("profile erase", "forget one person in every bot of the app", {
    args: [{ name: "number", help: "the phone number of the person, with its country code", required: true }],
    examples: ["technas profile erase +22890000000"] }),
  command("logs", "the last runs of a bot: outcome, duration, what ctx.log wrote", {
    args: [NAME], options: [option("-n", "how many runs (default 20)", { value: "N" }),
      option("--follow", "keep watching: read again every 2 seconds and print the new runs, until Ctrl-C")],
    examples: ["technas logs my_bot", "technas logs my_bot -n 5 --json", "technas logs my_bot --follow"] }),
  command("handoffs", "who is with your team after a hand-off, most recent first: the number, when, by whom (bot, AI, call, failure), what the person wrote, "
    + "then `with your team` and how long the bot stays silent for this person, or `bot answers`; what the person wrote since is listed under it", {
    examples: ["technas handoffs", "technas handoffs --json"] }),
  command("phone", "the real phone numbers your bot answers calls on, one per line: the number, then whose it is (shared: lent by Technas; own: yours). "
    + "A call there reaches the call handlers of the bot (call.channel is Channel.PHONE). Technas gives a number to an account for now", {
    examples: ["technas phone", "technas phone --json"] }),
  command("handback", "give a conversation back to the bot after a hand-off: it answers that person again, without waiting for the end of the silence", {
    args: [{ name: "number", help: "the number of the person, with its country code, with or without + (as `technas handoffs` lists it)", required: false }],
    options: [option("--all", "give every conversation back to the bot")],
    examples: ["technas handback +22890000001", "technas handback --all", "technas handback +22890000001 --json"] }),
  command("invoke", "run the version in service once, as the channel would, and print its answer (sends nothing to anyone)", {
    args: [NAME, { name: "event", help: "the raw event as JSON, for a case the options do not cover", required: false }],
    options: [...EVENT_OPTIONS(false), option("--track", "run the version of a test (internal or external) instead of production", { value: "TRACK" }), RAW_OPTION, ...WEB_OPTIONS],
    examples: ["technas invoke my_bot --message \"42\"", "technas invoke my_bot --choice oui", "technas invoke my_bot --tool etat_commande --arg numero=42",
      "technas invoke my_bot --media https://example.com/photo.jpg --message \"Ma facture\"", "technas invoke my_bot --message \"Oui\" --reply-to wamid.1",
      "technas invoke my_bot --call-start", "technas invoke my_bot --call-speech \"Où est ma commande ?\"", "technas invoke my_bot --call-keys 1234",
      "technas invoke my_bot --call-video face.jpg --video-at 12.5", "technas invoke my_bot --call-camera off --camera-at 12.5", "technas invoke my_bot --call-microphone off --microphone-at 12.5", "technas invoke my_bot --call-interrupted --interrupted-at 12.5", "technas invoke my_bot --call-stream-state stopped", "technas invoke my_bot --call-speech \"la question\" --can-show", "technas invoke my_bot --call-end --reason silence", "technas invoke my_bot --due '{\"job\": \"a1\"}'",
      "technas invoke my_bot --callback '{\"ok\": true}' --data '{\"job\": \"a1\"}'", "technas invoke my_bot --status read --key q1", "technas invoke my_bot --schedule morning",
      "technas invoke my_bot --before-reply \"horaires\"", "technas invoke my_bot --tool-call rembourser --arg montant=150",
      "technas invoke my_bot --after-reply \"Votre commande part demain.\" --message \"Où est ma commande ?\"", "technas invoke my_bot --unknown \"Vous livrez sur Mars ?\"",
      "technas invoke my_api --get /api/tarifs", "technas invoke my_api --get \"/api/tarifs?jour=2026-12-20\"",
      "technas invoke my_api --post /api/rendez-vous --data '{\"service\":\"vidange\",\"day\":\"2026-12-20\",\"phone\":\"90000001\"}'"] }),
  command("remove", "delete a bot, its versions and its secrets", { args: [NAME], examples: ["technas remove my_bot"] }),
  command("login", "connect this machine to your app with the line shown in the Console (Developers › Keys). The code changes every 30 seconds, works once, and is never "
    + "your secret: it is exchanged for a new key named after this machine, kept in ~/.technas/credentials.json (readable by you alone) and read by every command "
    + "when TECHNAS_SECRET is not set", {
    args: [{ name: "code", help: "the code of the Console, as pasted: 4821-7391-0264", required: true }],
    options: [option("--device", "the name of this machine in the Console (default: its host name)", { value: "NAME" })],
    examples: ["technas login 4821-7391-0264", "technas login 4821-7391-0264 --device ci-runner"], secret: false }),
  command("logout", "revoke the key of this machine at Technas and forget it here. When a hosted bot runs with this key (TECHNAS_SECRET of a bot with sdk: true), "
    + "the key is only forgotten here, and the command says which bots hold it", {
    options: [option("--keep-key", "only forget the key on this machine: it stays valid"), option("--revoke", "revoke the key even when a hosted bot runs with it")],
    examples: ["technas logout", "technas logout --keep-key"], secret: false }),
  command("upgrade", "install the latest version of the technas package with npm (in this project, or with -g where the command is installed globally)", {
    options: [option("--check", "only say whether a newer version exists")],
    examples: ["technas upgrade", "technas upgrade --check"], secret: false }),
  command("mcp", "serve these commands to an agent: an MCP server on standard input and output (no tool sets a secret)", { examples: ["technas mcp"], secret: false }),
];

const member = (name, kind, signature, summary = "") => ({ name, kind, signature, summary });
const attribute = (name, summary = "", type) => member(name, "attribute", type ? `${name}: ${type}` : name, summary);
const method = (name, signature, summary = "") => member(name, "method", signature, summary);
// What every result of a test… carries: the profile of the person after the handler.
const PROFILE_AFTER = attribute("profile", "What the bot keeps of the person after the handler (ctx.profile): give it to the next test as { profile }.", "object");

const CLASSES = [
  { name: "Bot", summary: "The code of a bot, hosted by Technas.",
    constructor: "new Bot(name, { fallback, timeout = 3, timezone, language, network, sdk, media, team, calls, settings })",
    members: [
      attribute("name", "The identifier of the bot on your account: the name of `technas deploy/invoke/logs/remove <name>` and the one a flow names "
        + "(\"fonction\": \"<name>\", \"fonctions\": [...]). Never shown to the people who write. Changing it then deploying creates ANOTHER bot: "
        + "the old one stays in service, with its secrets and its memory (a bot, its secrets and its memory are kept by account and by name)."),
      attribute("fallback", "The sentence the person receives when the code fails or answers too late."),
      attribute("timeout", `How long one answer may take, in seconds: you choose, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax}. Past it, the person gets the fallback. `
        + `If this bot has at least one tool called by our AI (bot.tool), the most you can choose is ${LIMITS.toolsTimeoutMax}, for the whole bot (messages included): `
        + "the AI is waiting for the tool during a live conversation."),
      attribute("timezone", "The time zone ctx.now() reads in: a Timezone constant. Prefer a city (Timezone.EUROPE_PARIS): it follows daylight saving time; "
        + "a fixed offset (Timezone.offset(1)) does not."),
      attribute("language", "The language of the bot: a Language constant (Language.FR, Language.FR_FR)."),
      attribute("network", "The hosts your code calls, names only."),
      attribute("sdk", "True when the whole SDK travels with the code (`ctx.technas`)."),
      attribute("media", "True when the bot was built with { media: true }: the files people send then reach onMessage, in `message.media`."),
      attribute("receivesMedia", "True when files reach this bot: it has onMedia, or it was built with { media: true }. No other bot receives a file, and Technas keeps none for it."),
      attribute("team", "Who is told when the bot hands a conversation over: a `Team`, given as new Bot(name, { team: new Team({ email, whatsapp }) }). "
        + "Null: the owner of the account is told by e-mail (`technas check` says so, and `technas handoffs` lists who waits)."),
      attribute("channels", "Where people write to this bot: [Channel.WHATSAPP] unless it was built with "
        + "new Bot(name, { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] }). Nothing else changes in the code."),
      attribute("tools", "The names of the tools declared with `bot.tool`, in order."),
      attribute("settings", "The `Setting`s the bot declares: values the owner changes WITHOUT deploying (`technas settings set`), read with `ctx.settings`."),
      attribute("hasInstructions", "True when `bot.instructions(…)` was called."),
      method("onMessage", "onMessage((message, ctx) => Reply | string)", "This function answers what a person writes. It returns a `Reply` (or a string). May be async."),
      method("onMedia", "onMedia((message, ctx) => Reply | string)", "This function answers when a person sends a file: a photo, a voice note, a video, a document, a sticker. "
        + "`message.media` is the file, `message.text` its caption. A file that could not come arrives in onMessage instead, with `message.mediaRefused`. May be async."),
      method("onChoice", "onChoice(id, (message, ctx) => Reply | string)", "This function answers when the person picks this choice. Without it, onMessage receives the message, with `message.choice`."),
      method("onDue", "onDue((due, ctx) => Reply | Say | string | nothing)", "A reminder asked with `ctx.later` is due: `due.data`, `due.key`, `due.attempt`, `due.retry`, `due.canReply`. "
        + "It answers like onMessage, or returns nothing to send nothing; it may call ctx.later and ctx.cancel again. One per bot; needs onMessage. Asked during a call and the "
        + "person is still on the line (`due.onCall`): the voice says the texts returned, links, files and choices leave by message."),
      method("onSchedule", "onSchedule(schedule, { name }, (run, ctx) => nothing)", "Run this function on a schedule, with nobody behind it: "
        + "`bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: \"morning\" }, async (run, ctx) => { … })`. It receives a "
        + "`ScheduledRun` and returns nothing; ctx.db, ctx.settings and the secrets work, ctx.state does not; `ctx.send(number, reply)` writes to people whose 24 hours "
        + `of WhatsApp are open. \`name\`: 1 to ${LIMITS.scheduleName} of a-z 0-9 _, the name of the function when it has one. ${LIMITS.schedules} tasks per bot, `
        + `each ${LIMITS.scheduleGapMinutes} minutes apart at least. May be async.`),
      method("credits", "credits(new Credits({ prices, packs, free }))", "Sell and spend credits (`Credits`, `Pack`, `Free` from `technas/credits`): "
        + "`bot.credits(new Credits({ prices: { lesson: 5 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })], free: [Free.daily(\"lesson\")] }))`. Each turn then reads "
        + "`ctx.credits`. Declares the setting `credits_prix`, which changes the prices without deploying. Once per bot."),
      attribute("schedules", "The scheduled tasks of this bot, by name.", "Record<string, Schedule>"),
      method("onCallback", "onCallback((result, ctx) => Reply | Say | string | nothing)", "A return address asked with `ctx.callback` was called by your server, "
        + "or expired: `result.body`, `result.data`, `result.expired`, `result.canReply`. It answers like onDue; it may call ctx.later and ctx.callback again. "
        + "One per bot; needs onMessage. Asked during a call: said while the person is on the line (`result.onCall`), as for onDue."),
      method("keypad", "keypad(new Keypad({ maxKeys, sound }))", "How a keypad entry ends during a call, and the sound of a key: `bot.keypad(new Keypad({ maxKeys: 1 }))` for a menu or a quiz "
        + "(one key is the answer, at once). Without it: #, 3 seconds without a key or 32 keys. Once per bot. In French, `clavier`."),
      method("personas", "personas(new Persona(id, name, { … }), …, { default, live })", "The personalities a person can pick, 1 to 8, and the one used before any pick. "
        + "Technas adds the tone of the person's persona to the instructions and uses its voice, pace and warmth for the call, chosen when the call is answered. "
        + "live: true changes the way of speaking at once when the pick is made during a call. Once per bot."),
      method("personaQuestion", "personaQuestion(text)", "A written question with one button per persona, a list beyond 3: `return bot.personaQuestion(\"Who should talk with you?\")`. "
        + "Keep the pick with `ctx.choosePersona(message.choice)`."),
      method("personaMenu", "personaMenu(intro, { language })", "The same choice on a call: a `Menu` with one key per persona, `return bot.personaMenu(\"Who should talk with you?\", "
        + "{ language: Language.EN }).say()`. The options are those of a Menu; its ready sentences are French by default."),
      method("personaForKey", "personaForKey(entry.keys)", "The persona of the key typed on a call after personaMenu (1, 2, 3…), or null."),
      method("personaOf", "personaOf(ctx)", "The `Persona` of the person: their pick, else the default; null without personas."),
      method("preload", "preload(new Preload(\"memory\", { by: \"student\" }), …)", "Technas reads the caller's documents while the call opens (1 to 3 collections of ctx.db; `by` is the "
        + "field that holds their phone); `ctx.preloaded(\"memory\")` gives them in a call handler. Once per bot."),
      method("testLimit", "await testLimit(text, { choice, per, count, first, settings, … })", "Plays a message past the limit of messages, here: `.reply`, `.sent`, `.state`, `.granted`, `.wire`."),
      method("testCallLimit", "await testCallLimit({ calls, callMinutes, per, scope, first, … })", "Plays a call refused by a limit of calls, here. The same result as testLimit."),
      method("testLimitNear", "await testLimitNear(percent, { calls, callMinutes, per, scope, … })", "Plays an alert of `callAlerts`, here: `.state`, `.logs`, `.granted`."),
      method("tool", "tool(name, { description, params }, (args, ctx) => result)",
        "The AI of a flow may call this function. `params` is built with `t`; the function returns a string, an object, a list or a `ToolResult`. "
        + "The object may be one of your own classes: it is written with its own fields."),
      method("menu", "menu(tree, { written = true, calls = false, words = [\"menu\"] })", "The menu of the bot with its sub-menus, declared once for writing and for calls: "
        + "`bot.menu(new MenuTree(\"Que faire ?\", [new Option(\"Nos horaires\", hours)]), { calls: true })`, with `import { MenuTree, Option } from \"technas/menus\"`. "
        + "`calls: new CallSettings({ spoken: true, silence: 15 })` changes the rules of the call."),
      method("onCallStart", "onCallStart((call, ctx) => Say | string)", "A person calls the number: what the voice says first, 3 to 400 characters, nothing else. "
        + "Without it, the greeting of Technas. Needs onCallSpeech."),
      method("onCallSpeech", "onCallSpeech((turn, ctx) => Say | string)", "The caller just said something (`turn.text`): what the voice answers. Return a `Say` on every path: a call is never silent."),
      method("onCallKeys", "onCallKeys((turn, ctx) => Say | string)", "The caller pressed keys on the phone (`turn.keys`, `turn.end`, `turn.digits`): what the voice answers. "
        + "Return a `Say` on every path. Needs onCallSpeech, unless the bot is built with calls: Calls.AI (then your code answers the keys and our AI says your sentence). "
        + "Without it, the keys are not asked for."),
      method("onCallVideo", "onCallVideo({ every }, (image, ctx) => Say | string | nothing)", "An image of the camera of the caller, in a VIDEO call only (never an audio one), "
        + "on a channel that carries the camera: Technas Chat today. The person agreed before the call that the bot sees their camera. `image.data` (the bytes of a JPEG), "
        + `\`image.width\`, \`image.height\`, \`image.at\`. \`every\`: seconds between two images, ${LIMITS.callVideoEveryMin} to ${LIMITS.callVideoEveryMax} `
        + `(${LIMITS.callVideoEvery} when you set nothing, or with onCallVideo(handler)). One image at a time: the next one is skipped while your function has not returned. `
        + "Return nothing (the usual case), a `Say` or `new Say(…).hangup()`; nothing else. Needs onCallSpeech, or calls: Calls.AI. "
        + "The image is personal data: never log it, never keep it in ctx.state."),
      method("onCallCamera", "onCallCamera((camera, ctx) => Say | string | nothing)", "The caller turned the camera off, or back on, in a VIDEO call: `camera.on` "
        + "(true: back on; false: turned off) and `camera.at` (seconds since the call started). It is not a turn of the conversation. Return nothing, a `Say` or "
        + "`new Say(…).hangup()`; nothing else. Needs onCallSpeech, or calls: Calls.AI; it does not need onCallVideo."),
      method("onCallMicrophone", "onCallMicrophone((microphone, ctx) => Say | string | nothing)", "The caller muted the microphone, or opened it again, in any call, audio or video: "
        + "`microphone.on` (true: open again; false: muted) and `microphone.at` (seconds since the call started). It is not a turn of the conversation, and while the "
        + "microphone is muted no onCallSpeech comes. Return nothing, a `Say` or `new Say(…).hangup()`; nothing else. Needs onCallSpeech, or calls: Calls.AI; "
        + "it needs nothing of the camera."),
      method("onCallInterrupted", "onCallInterrupted((interrupted, ctx) => Say | string | nothing)", "The caller cut the assistant off, by speaking over it or with a key: its voice, a "
        + "sentence of the bot, or the sound your server sends on the live stream. `interrupted.at`: seconds since the call started. Never during the announcement. It is not a "
        + "turn of the conversation: what the caller says next comes to onCallSpeech. Return nothing, a `Say` or `new Say(…).hangup()`; nothing else. Needs onCallSpeech, or "
        + "calls: Calls.AI; it needs neither the live stream nor the camera."),
      method("onCallStream", "onCallStream((change, ctx) => Say | string | nothing)", "Your server connected to the live stream of the call, left it, another client was refused, or a "
        + "person stopped it: `change.state` (`CallStreamState.CONNECTED`, `DISCONNECTED`, `REFUSED`, `STOPPED`), `change.reason` (a `CallStreamEnd`), `change.duration` (seconds) and "
        + "`change.resumed`. `change.stream.close()` ends the stream. Technas has already told the caller, with its own sentence: what you return comes after, it neither replaces it "
        + "nor delays it. Return nothing, a `Say` or `new Say(…).hangup()`; nothing else. Needs callStream."),
      method("callShow", "callShow()", "Says that this bot shows images in its video calls: `new Say(\"…\").show(url)` then works on every answer of a call but onCallEnd, "
        + "without a server and without a stream. Technas says `canShow` in each event of a call: true in a video call on Technas Chat, false elsewhere, where `.show(…)` is "
        + "ignored without an error. Needs a handler of a call. Not open on every Technas yet: where it is not, the deploy is refused."),
      method("callStream", "callStream({ audio, video, fps, announce, sendAudio, sendVideo, interruptible })", "Asks for the live stream of each call, read by YOUR server while the call is on: the sound of the caller "
        + "(`audio`, true when you set nothing: 16-bit PCM, mono, 16,000 Hz) and, in a video call on Technas Chat whose caller agreed that the bot sees the camera, the images "
        + `(\`video\`, false; JPEG, \`fps\` a second, ${LIMITS.callStreamFpsMin} to ${LIMITS.callStreamFpsMax}, ${LIMITS.callStreamFps} when you set nothing). At least one of the two. `
        + "onCallStart then receives `call.stream` (`url`, `secret`): give them to your server, which reads the stream with `connect(url, secret)` of technas/stream. "
        + "The caller is always told, by Technas: when your server connects, a short sound, then a sentence in the language of the call; no byte leaves before its end. "
        + `\`announce\` (${LIMITS.callStreamAnnounceMin} to ${LIMITS.callStreamAnnounceMax} characters) is ADDED after that sentence and never replaces it: the announcement is mandatory, an empty \`announce\` is refused. `
        + "One client per call: the first keeps the place. "
        + "`sendAudio`, `sendVideo` (false): your server may also send on the same connection, sound played as the voice of the assistant and images shown as its video "
        + "(a video call on Technas Chat); `call.stream.send` says what is granted for each call. `audio` is true when you leave it out, with `sendAudio` too: a bot whose "
        + "server only talks writes `{ audio: false, sendAudio: true }` in full, else it listens and the announcement is said. "
        + "`interruptible` (true), with `sendAudio`: when the caller cuts in, Technas drops the sound your server sent that was not played yet and the reader receives an "
        + "`Interrupted` frame; `interruptible: false` keeps that sound playing, the frame still comes and `stream.flush()` still works. "
        + "Called once. Needs onCallStart, and onCallSpeech or calls: Calls.AI."),
      method("onCallEnd", "onCallEnd((call, ctx) => Reply | string | nothing)", "The call is over; `call.reason` says why (a long silence arrives here, as \"silence\"). "
        + "Return up to 3 texts and links sent on WhatsApp, or nothing. Needs onCallSpeech."),
      method("beforeReply", "beforeReply((message, ctx) => Reply | string | nothing)", "Before the Technas AI answers. A `Reply`: the bot answers, the AI is not called, no AI credit is spent. Nothing: the AI answers."),
      method("onToolCall", "onToolCall((call, ctx) => call.allow() | call.deny(reason) | call.replace({ … }) | nothing)",
        "The Technas AI is about to call a tool, yours or one of a Technas connector. Nothing: allowed. When this code fails, the tool is NOT called."),
      method("afterReply", "afterReply((reply, ctx) => Reply | string | nothing)", "The Technas AI wrote its answer (`reply.text`). A `Reply`: sent in its place. Nothing: it leaves as it is."),
      method("onUnknown", "onUnknown((message, ctx) => Reply | string | nothing)", "The Technas AI does not answer (`message.reason`). A `Reply`: the bot takes over. Nothing: the handoff of Technas is sent."),
      method("instructions", "instructions(text)", "Instructions for the Technas AI, ADDED after the rules of Technas, never in their place: those rules are not shown and cannot be changed. "
        + "Once, 1 to 2,000 characters."),
      method("manifest", "manifest()", "What `technas deploy` sends for this bot, in the format Technas reads. Nothing to write by hand."),
      method("handle", "handle(event, ctx)", "What Technas calls for each event. Already bound: `export const handle = bot.handle;`."),
      method("testMessage", "await testMessage(text, { choice, state, profile, sender, name, secrets, now, log, technas, id, replyTo, … })",
        "Play one message as the channel would, here. `after`: the result this message answers; a text that names one of its buttons arrives as the pick (`message.choiceTyped`), as on WhatsApp. `replyTo`: the id of the message the person answers; `location`: { latitude, longitude }; `id`: the id of this message, "
        + "what `.quote(message)` quotes; `channel`: Channel.INSTAGRAM or Channel.MESSENGER, when the bot declares it. Returns a `MessageResult`: `.reply`, `.state`, `.profile`, `.fallbacks`. Every test… takes `{ profile }` (what ctx.profile holds, {} by "
        + "default) and its result has `.profile`, the profile after the handler: give it to the next test."),
      method("testMedia", "await testMedia(path, { caption, kind, mime, fileName, id, replyTo, state, sender, … })",
        "Play a message that carries a file of this machine: `bot.testMedia(\"./photo.jpg\", { caption: \"Ma facture\" })`. Nothing is downloaded: `media.download()` reads the file itself. "
        + "Returns a `MessageResult`."),
      method("testTool", "await testTool(name, args, { secrets, sender, log, technas, profile })", "Call one tool as the AI would, here: `bot.testTool(\"etat_commande\", { numero: \"42\" })`. "
        + "Returns the `ToolResult`, with `.profile`."),
      method("testCallStart", "await testCallStart({ state, sender, country, secrets, now, log, technas })", "Play the start of a call, here. Returns a `Spoken`: `.say`, `.state`."),
      method("testCallSpeech", "await testCallSpeech(text, { turn, elapsed, state, sender, … })", "Play one turn of a call: the caller says `text`. Returns a `Spoken`: `.say`, `.state`."),
      method("testCallKeys", "await testCallKeys(keys, { end, turn, elapsed, state, sender, … })", "Play keys pressed during a call: "
        + "`bot.testCallKeys(\"1234\", { end: KeysEnd.TERMINATOR })`. Returns a `Spoken`: `.say`, `.state`."),
      method("testCallVideo", "await testCallVideo(image, { at, width, height, turn, elapsed, state, sender, … })", "Play one image of the camera: the bytes of a JPEG, "
        + "or the path of one. `await bot.testCallVideo(readFileSync(\"face.jpg\"), { at: 12.5 })`. Returns a `Watched`: `.say` (null when the bot only looked), `.state`, `.wire`."),
      method("testCallCamera", "await testCallCamera(on, { at, turn, elapsed, state, sender, … })", "Play the caller turning the camera off (false) or back on (true): "
        + "`await bot.testCallCamera(false, { at: 12.5 })`. Returns a `Watched`: `.say` (null when the bot says nothing), `.state`, `.wire`."),
      method("testCallMicrophone", "await testCallMicrophone(on, { at, turn, elapsed, state, sender, … })", "Play the caller muting the microphone (false) or opening it again (true): "
        + "`await bot.testCallMicrophone(false, { at: 12.5 })`. Returns a `Watched`: `.say` (null when the bot says nothing), `.state`, `.wire`."),
      method("testCallInterrupted", "await testCallInterrupted({ at, turn, elapsed, state, sender, … })", "Play the caller cutting the assistant off: "
        + "`await bot.testCallInterrupted({ at: 12.5 })`. Returns a `Watched`: `.say` (null when the bot says nothing), `.state`, `.wire`."),
      method("testCallStream", "await testCallStream(state, { reason, duration, resumed, turn, elapsed, state, sender, … })", "Play a change of the live stream, for bot.onCallStream: "
        + "`await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 })`. Returns a `Watched`: `.say` (null when the bot says nothing), `.closesStream`, `.state`, `.wire`."),
      method("testDue", "await testDue(data, { attempt, key, retry, canReply, blocked, late, origin, state, sender, … })", "Play a reminder asked with ctx.later, without waiting: "
        + "`bot.testDue({ job: \"a1\" }, { attempt: 2, key: \"report\", retry: 1, canReply: false })`. Returns a `DueResult`: `.reply` (or null), `.sent`, `.state`, `.later`, `.cancelled`. "
        + "`{ channel: Channel.CALL }` plays it during the call: `.say` is what the voice says."),
      method("testCallback", "await testCallback(body, { data, key, retry, expired, attempt, canReply, blocked, origin, state, sender, … })", "Play a return address "
        + "called by your server, without a server: `bot.testCallback({ ok: true }, { data: { job: \"a1\" } })`, or `bot.testCallback(null, { expired: true })`. "
        + "Returns a `CallbackTurn`: `.reply` (or null), `.sent`, `.state`, `.later`, `.callbacks`, `.cancelled`."),
      method("testSchedule", "await testSchedule(name, { at, retry, late, secrets, settings, … })", "Play a run of a scheduled task, here, now: "
        + "`await bot.testSchedule(\"morning\")` (the only task when the name is left out). `at`: the time it was due, a Date (default: its next run); `retry`: 0 to 2; "
        + "`late`: a Duration or seconds. Returns a `ScheduleResult`: `.run`, `.sends`, `.logs`, `.wire`. ctx.db is bot.testDb."),
      method("testCallEnd", "await testCallEnd({ reason, duration, turns, transcript, state, sender, … })", "Play the end of a call. Returns an `AfterCall`: `.reply` (or null), `.passed`, `.state`."),
      method("testBeforeReply", "await testBeforeReply(text, { state, sender, … })", "Play beforeReply. Returns a `Hooked`: `.reply` (or null), `.passed` (the AI answers), `.state`."),
      method("testToolCall", "await testToolCall(tool, args, { text, state, sender, … })", "Play onToolCall: `bot.testToolCall(\"rembourser\", { montant: 150 })`. "
        + "Returns a `Guarded`: `.decision`, `.reason`, `.arguments`, `.passed`, `.state`."),
      method("testAfterReply", "await testAfterReply(reply, { question, tools, state, sender, … })", "Play afterReply. Returns a `Hooked`: `.reply` (or null), `.passed` (the answer is unchanged), `.state`."),
      method("testUnknown", "await testUnknown(text, { reason, state, sender, … })", "Play onUnknown. Returns a `Hooked`: `.reply` (or null), `.passed` (the handoff of Technas is sent), `.state`."),
    ] },
  { name: "Setting", summary: "A value the owner of the bot changes WITHOUT deploying again (`technas settings set`, `t.functions.settings.set`, the Console): "
      + "the next event carries it. The type is the one of `default` (a text, a number, true/false); `choices` lists the values allowed and Technas refuses any other. "
      + "Not a secret: it is shown in the Console.",
    constructor: "new Setting(name, { default, choices, description })",
    members: [attribute("name", "A lowercase letter, then up to 39 lowercase letters, digits or underscores; not get, has nor constructor.", "string"),
      attribute("default", "The value when nobody set one; it gives the type.", "string | number | boolean"),
      attribute("choices", `The values allowed (1 to ${LIMITS.settingChoices}, of the type of the default, the default among them), or null.`, "Array | null"),
      attribute("description", `What the Console shows next to it, ${LIMITS.settingDescription} characters at most, or null.`, "string | null"),
      attribute("type", "\"string\", \"number\" or \"boolean\".", "string"),
      method("allows", "allows(value)", "Whether `value` may be set: its type, then its choices."),
      method("check", "check(value)", "`value` when allowed, else `SettingError`."),
      method("toWire", "toWire()")] },
  { name: "Settings", summary: "`ctx.settings`: the settings of the bot as they are set now, the default when nobody set one. Read-only, frozen.",
    constructor: "(in ctx.settings)",
    members: [method("get", "get(name, fallback)", "The value of a setting, or `fallback` when the bot declares none of that name: "
      + "`ctx.settings.get(\"images\", \"noir_et_blanc\")`. `ctx.settings.images` reads it too."),
      method("has", "has(name)", "Whether the bot declares that setting.")] },
  { name: "Team", summary: "The people behind the bot: who is told when it hands a conversation over. At each hand-off Technas tells the team, by e-mail and/or WhatsApp: "
      + "the first name of the person, the number, what the person wrote, a link to answer on WhatsApp, and how to give the conversation back. One contact at least. "
      + "WhatsApp only goes out when its 24 h window is open, else the notice goes by e-mail. The contacts are checked when the object is built, and are never shown "
      + "to the people who write.",
    constructor: "new Team({ email, whatsapp, notify, silence })",
    members: [attribute("email", "ONE e-mail address, 254 characters at most, or null. For several people: the address of a group or of a shared mailbox.", "string | null"),
      attribute("whatsapp", "The number of the team, digits only (8 to 15; a + given is taken off), or null.", "string | null"),
      attribute("notify", "Notify.BOTH (the default: both ways) or Notify.FIRST (WhatsApp first, else the e-mail).", "string"),
      attribute("silence", "How long the bot stays silent after a hand-off: a Duration from 0 to 24 hours, to the minute (Duration.minutes(30)), "
        + "or null: the default of Technas, 2 hours. Duration.ZERO: the team is told, the bot is never silent. Sent as equipe.silence_min.", "Duration | null"),
      method("toWire", "toWire()")] },
  { name: "Duration", summary: "A length of time, as an object, never a bare number: Duration.minutes(30), Duration.hours(2), Duration.ZERO. "
      + "Used by `new Team({ silence })`.",
    constructor: "Duration.seconds(n), Duration.minutes(n), Duration.hours(n), Duration.ZERO",
    members: [attribute("seconds", "The whole seconds of the duration.", "number"), attribute("minutes", "The minutes of the duration.", "number"),
      method("toString", "toString()", "`30 min`, `2 h`, `90 s`.")] },
  { name: "Notify", summary: "How a team with two contacts is told at a hand-off, as a constant: `new Team({ email, whatsapp, notify: Notify.FIRST })`.",
    constructor: "Notify.BOTH, Notify.FIRST",
    members: [attribute("Both", "\"les_deux\": a WhatsApp message (when its 24 h window is open) and an e-mail. The default."),
      attribute("First", "\"le_premier\": the first that works, WhatsApp first, else the e-mail.")] },
  { name: "Timezone", summary: "The time zones, as constants: the editor completes them and a typo is refused. Each one is the IANA name of the zone. "
      + "A string is still read (as in 0.6.0); an unknown one is refused by `technas check`, with the closest constant.",
    constructor: "Timezone.AFRICA_LOME, Timezone.EUROPE_PARIS, Timezone.AMERICA_NEW_YORK, Timezone.UTC…",
    members: [attribute("AfricaLome", "\"Africa/Lome\". One constant per city of the IANA list: the name without its separators (Timezone.AMERICA_ARGENTINA_BUENOS_AIRES)."),
      attribute("UTC", "Universal time."),
      method("offset", "Timezone.offset(hours)", "A fixed offset, in whole hours from -12 to 14: Timezone.offset(1) is one hour AHEAD of universal time. On the wire it is "
        + "\"Etc/GMT-1\": the norm writes the sign backwards, and the constant hides it. It does not follow daylight saving time: prefer a city.")] },
  { name: "Language", summary: "The languages, as constants: Language.FR is \"fr\", Language.FR_FR is \"fr-FR\" (the country, when dates and numbers differ).",
    constructor: "Language.FR, Language.EN, Language.PT, Language.EE, Language.FR_FR, Language.EN_US…",
    members: [attribute("Fr", "\"fr\"."), attribute("FrFR", "\"fr-FR\".")] },
  { name: "Channel", summary: "Where a message comes from, as a constant: `message.channel === Channel.WHATSAPP`. A bot answers on WhatsApp; "
      + "new Bot(name, { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] }) adds the direct messages of an Instagram account and of a Facebook page: "
      + "the same bot.onMessage, bot.onMedia and bot.onChoice answer them all. Channel.CALL is never the channel of a message: it is the one of a reminder (due.channel) or a return address "
      + "(result.channel) played while the person is still on the call that asked it.", constructor: "Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER, Channel.TELEGRAM, Channel.TECHNAS_CHAT, Channel.CALL",
    members: [attribute("WhatsApp", "\"whatsapp\"."), attribute("Instagram", "\"instagram\": the direct messages of an Instagram professional account."),
      attribute("Messenger", "\"messenger\": the messages of a Facebook page."),
      attribute("Telegram", "\"telegram\": the private messages of a Telegram bot. Not open yet on Technas."), attribute("TechnasChat", "\"technas_chat\": the conversations of a bot on Technas Chat. message.sender is tc- then a UUID, message.country is null."),
      attribute("Call", "\"call\": the voice says the answer.")] },
  { name: "Calls", summary: "Who answers when a person calls the number, as a constant: `new Bot(name, { calls: Calls.AI })`. Calls.AI: our AI leads the call with the tools "
      + "of the bot (declared once, for writing and for voice) and its instructions, ADDED to those of Technas; 8 tools at most, no bot.onCallSpeech (bot.onCallKeys stays possible). "
      + "Calls.CODE: your code answers each turn with bot.onCallSpeech, which is also what happens when `calls` is left out.", constructor: "Calls.AI, Calls.CODE",
    members: [attribute("AI", "\"ia\": our AI answers the phone with your tools and your instructions."), attribute("Code", "\"code\": your code answers each turn (onCallSpeech).")] },
  { name: "CallStreamState", summary: "What just happened to the live stream of a call, as a constant: `change.state === CallStreamState.CONNECTED` in bot.onCallStream. "
    + "CONNECTED: your server connected. DISCONNECTED: it left, or was lost. REFUSED: another client showed the secret while the place was taken. STOPPED: a person of the call stopped the stream.",
    constructor: "CallStreamState.CONNECTED, .DISCONNECTED, .REFUSED, .STOPPED",
    members: [attribute("CONNECTED", "\"connected\"", "string"), attribute("DISCONNECTED", "\"disconnected\"", "string"), attribute("REFUSED", "\"refused\"", "string"),
      attribute("STOPPED", "\"stopped\"", "string")] },
  { name: "CallStreamEnd", summary: "Why the live stream of a call is no longer read, as a constant: `change.reason === CallStreamEnd.LOST` in bot.onCallStream.",
    constructor: "CallStreamEnd.CLOSED, .LOST, .TOO_LARGE, .STOPPED, .CLOSED_BY_BOT",
    members: [attribute("CLOSED", "\"closed\": your server closed the connection.", "string"), attribute("LOST", "\"lost\": the connection broke.", "string"),
      attribute("TOO_LARGE", "\"too_large\": your server sent a message too big.", "string"), attribute("STOPPED", "\"stopped\": a person of the call stopped it.", "string"),
      attribute("CLOSED_BY_BOT", "\"closed_by_bot\": your bot ended it (call.stream.close()).", "string")] },
  { name: "KeysEnd", summary: "How the keys a caller pressed came to an end, as a constant: `turn.end === KeysEnd.TERMINATOR` in bot.onCallKeys.",
    constructor: "KeysEnd.TERMINATOR, KeysEnd.TIMEOUT, KeysEnd.MAX",
    members: [attribute("Terminator", "\"terminator\": the caller pressed #. The # itself is not in turn.keys."),
      attribute("Timeout", `"timeout": ${LIMITS.callKeysSilence} seconds without a key.`), attribute("Max", `"max": ${LIMITS.callKeys} keys, the most.`)] },
  { name: "KeySound", summary: "The short sound the caller hears as soon as a key is pressed, before your code is called: `new Keypad({ maxKeys: 1, sound: KeySound.SOFT })`.",
    constructor: "KeySound.CLICK, KeySound.SOFT, KeySound.RISING, KeySound.NONE",
    members: [attribute("Click", "\"touche\": a short, clear click. The default."), attribute("Soft", "\"touche_douce\": a softer, rounder note."),
      attribute("Rising", "\"touche_montante\": two rising notes."), attribute("None", "\"\": no sound.")] },
  { name: "Keypad", summary: "How the keypad of a call behaves, for the whole bot: `bot.keypad(new Keypad({ maxKeys: 1 }))`. In French, `bot.clavier(new Clavier({ touchesMax: 1, son }))`.",
    constructor: "new Keypad({ maxKeys, sound })",
    members: [attribute("maxKeys", `The entry reaches bot.onCallKeys as soon as this many keys are typed, 1 to ${LIMITS.callKeys}. 1 for a menu or a quiz.`, "number"),
      attribute("sound", "A `KeySound`, or null: the click of Technas."), method("toWire", "toWire()")] },
  { name: "Persona", summary: "A personality of the bot that the person picks: a tone, a voice, a way of speaking. See `bot.personas`.",
    constructor: "new Persona(id, name, { tone, voice, pace, warmth, manner })",
    members: [attribute("id", "1 to 32 lowercase letters, digits or underscores."), attribute("name", "What the person reads on a button, 20 characters at most."),
      attribute("tone", "Added to the instructions of the AI, in writing and on a call, 600 characters at most."),
      attribute("voice", "The voice of the call: `Voice.CALL` (the default), `Voice.CEDAR`… (FLORE, NINA and OSCAR exist for synthesis only)."),
      attribute("pace", "0.5 (slow) to 1.5 (fast), 0.9 by default.", "number"), attribute("warmth", "A `Warmth`, `Warmth.CALM` by default."),
      attribute("manner", "Its way of speaking on a call in your own words, in place of warmth, 300 characters at most."),
      method("choice", "choice()", "Its button in a written question: a `Choice`."), method("toWire", "toWire()")] },
  { name: "Warmth", summary: "How warm a `Persona` sounds on a call, as a constant.", constructor: "Warmth.CALM, Warmth.WARM, Warmth.LIVELY",
    members: [attribute("CALM", "\"calm\": the default."), attribute("WARM", "\"warm\"."), attribute("LIVELY", "\"lively\".")] },
  { name: "Preload", summary: "A collection of ctx.db that Technas reads as soon as it answers a call, for the caller. See `bot.preload`.",
    constructor: "new Preload(collection, { by })",
    members: [attribute("collection", "The name of the collection."), attribute("by", "The field of your documents that holds the phone of the person."), method("toWire", "toWire()")] },
  { name: "MediaKind", summary: "The kinds of file, as constants: `media.kind === MediaKind.IMAGE`. A person may send any of them; a bot sends an image, an audio, a video, a document or a sticker.",
    constructor: "MediaKind.IMAGE, MediaKind.AUDIO, MediaKind.VIDEO, MediaKind.DOCUMENT, MediaKind.STICKER",
    members: [attribute("Image", "\"image\"."), attribute("Audio", "\"audio\": a voice note, a sound."), attribute("Video", "\"video\"."), attribute("Document", "\"document\": a PDF, any other file."),
      attribute("Sticker", "\"sticker\": a WebP file, sent with `Reply.sticker`.")] },
  { name: "MediaRefused", summary: "Why a file a person sent did not reach the bot, as constants: what `message.mediaRefused` holds.",
    constructor: "MediaRefused.TOO_LARGE, MediaRefused.UNAVAILABLE",
    members: [attribute("TooLarge", "\"too_large\": more than 16 MB."), attribute("Unavailable", "\"unavailable\": the file could not be read or stored.")] },
  { name: "Message", summary: "What a person sent to the bot.", constructor: "(given to your handlers)",
    members: [attribute("text", "What the person wrote. With a file: its caption, or \"\".", "string"), attribute("sender", "", "string"), attribute("name", "", "string"), attribute("choice", "", "string | null"),
      attribute("choiceTyped", "What the person WROTE when Technas read it as a pick (« changer langue » for « Changer de langue »): `choice` is that option, `text` its title. Null for a tap and any other message.", "string | null"),
      attribute("id", "The id of this message. Give the message to `.quote(…)` to answer it in particular.", "string | null"),
      attribute("channel", "Where the message comes from: a `Channel` constant.", "string"),
      attribute("receiver", "The Instagram account or the Facebook page that received this message: `.id`, `.reference`. Null on the other channels.", "Receiver | null"),
      attribute("media", "The file the person sent, or null. Only for a bot with onMedia, or built with { media: true }.", "Media | null"),
      attribute("mediaRefused", "Why the file is not in `media`: a `MediaRefused` constant. Null when there was no file, or when it came.", "string | null"),
      attribute("replyTo", "The message the person answers, when they answer one in particular: `.id`. Null otherwise.", "Quoted | null"),
      attribute("location", "The place the person shared: `.latitude`, `.longitude`. Null otherwise.", "Location | null"),
      attribute("country", "", "string | null"), attribute("language", "", "string | null"),
      attribute("reason", "In onUnknown only: \"unknown\", \"unavailable\", \"no_credits\" or \"off\". Null everywhere else.", "string | null")] },
  { name: "Media", summary: "A file a person sent. Read its bytes with `await media.download()` while its link lives (15 minutes after the message); "
      + "Technas keeps the file 24 hours, then erases it. Never write `media.url` in the journal.", constructor: "(in message.media)",
    members: [attribute("kind", "A `MediaKind` constant.", "string"), attribute("mime", "\"image/jpeg\", \"audio/ogg\", \"application/pdf\"…", "string"),
      attribute("size", "Bytes.", "number"), attribute("name", "The name of the file (\"facture.pdf\"), or null: a photo has none.", "string | null"),
      attribute("url", "The signed link the file is read from, for your code only.", "string"), attribute("expiresAt", "When the link stops working.", "Date | null"), attribute("expired", "True once the link has stopped working.", "boolean"),
      method("download", "await media.download()", "The bytes of the file, as a Uint8Array. Past `expiresAt`: `MediaError` (\"media_expired\")."),
      method("fromFile", "await Media.fromFile(path, { kind, mime, name })", "A file of this machine as a Media, to try a bot. `bot.testMedia(path)` calls it for you."),
      method("typeOf", "Media.typeOf(name)", "What the end of a file name tells: { kind, mime }."),
      method("toWire", "toWire()")] },
  { name: "Location", summary: "A place a person shared.", constructor: "(in message.location)",
    members: [attribute("latitude", "Degrees north of the equator.", "number"), attribute("longitude", "Degrees east of Greenwich.", "number")] },
  { name: "Quoted", summary: "The message a person answers, when they answer one in particular.", constructor: "(in message.replyTo)",
    members: [attribute("id", "The id of the message answered: the `id` of an earlier message.", "string")] },
  { name: "Receiver", summary: "The Instagram account or the Facebook page that received a message, when one bot answers for several customers.", constructor: "new Receiver(id, { reference })",
    members: [attribute("id", "The id Meta gives the account or the page: the `account` of `channels.list(name)`.", "string"),
      attribute("reference", "Yours: the `reference` of the link that connected it (whose account it is on your side), or null.", "string | null"), method("toWire", "toWire()")] },
  { name: "Context", summary: "What Technas gives to each run: secrets, memory of the conversation, clock, logs.", constructor: "(given to your handlers as ctx)",
    members: [
      attribute("state", "The memory of this conversation: change it in place (ctx.state.step = \"address\"); what it holds when the handler returns is kept "
        + "for the next message of the same person. ctx.clearState() forgets everything.", "object"),
      method("clearState", "clearState()", "Forget the memory of this conversation."),
      attribute("function", "The name of the function that runs."), attribute("version", "The version in service."),
      attribute("track", "The track this run serves: `Track.PRODUCTION`, or `Track.INTERNAL` / `Track.EXTERNAL` for a tester (`technas deploy --track internal`). A tester has a memory, "
        + "a profile and documents apart from production. A live Technas key is never given to the code of a test: set the secret TECHNAS_SECRET_TEST for ctx.technas there."),
      attribute("secrets", "Every secret set with `technas secrets set`, read-only. Prefer `secret(name)`."),
      attribute("settings", "The settings of the bot as they are set now (`technas settings set`, without deploying), defaults included: "
        + "`ctx.settings.images`, `ctx.settings.get(\"images\", \"noir_et_blanc\")`. A `Settings`, read-only.", "Settings"),
      attribute("profile", `What the bot keeps of THIS person, with no end date: an object changed in place (ctx.profile.niveau = "B1", `
        + "ctx.profile.get(\"langue\", \"fr\"), ctx.profile.clear()). One per person and per bot, "
        + `${n(LIMITS.profile)} bytes of JSON at most (ProfileError beyond); kept only when it changed. ctx.state is forgotten after a day, the profile stays until `
        + "the code clears it or the owner deletes it (technas profile delete). Not for sensitive data (health, password, card). get and clear are methods, left out "
        + "of JSON: a key of that name throws ProfileError. Empty and never kept without a person (a web request).", "object"),
      attribute("persona", "The id of the persona of this person (`bot.personas`): their pick, else the default. `ctx.persona = \"max\"` keeps a pick in the profile, "
        + "`ctx.persona = null` forgets it.", "string | null"),
      method("choosePersona", "choosePersona(message.choice)", "Keeps the persona picked from `bot.personaQuestion`: true when the choice was a persona, false otherwise."),
      method("preloaded", "preloaded(collection)", "The caller's documents Technas read when it answered the call (`bot.preload`): a list of `Document`, or null when they are not there: "
        + "then read ctx.db."),
      attribute("limits", "`ctx.limits.usage(Period.DAY)`: what the person used of a limit of messages, this message included (`.used`, `.limit`, `.remaining`, `.resetsAt`), or null. "
        + "`ctx.limits.grant(person, { messages: 100 })` lifts a limit for one person.", "Limits"),
      attribute("db", "The documents of the bot, kept by Technas, for a list that grows (sessions, answers, orders): "
        + "`await ctx.db.collection(\"sessions\").insert({ student: message.sender, score: 15 }, { ttlDays: 7 })`, "
        + "`.find(new Where({ student: message.sender }), { sort: new Desc(\"created_at\"), limit: 20 })`, `.first`, `.get`, `.count`, "
        + "`.update(new Where({ id: doc.id }), new Set({ reviewed: true }))`, `.delete`, `.drop`; `await ctx.db.forgetPerson()` deletes what this person left. "
        + "Objects from `technas/db` (Where, Or, Gt, Gte, Lt, Lte, Ne, In, NotIn, Exists, Asc, Desc, Set, Unset, Inc, Push), never operator strings; every call is awaited. "
        + "32 KB a document, 20 collections, 10,000 documents per collection, 100 results. Also `ctx.db.cache` (get, set, incr, lock, unlock, acquire, withLock, scoped, delete, ttl), `ctx.history` (the conversation with the person: read, add, last, replace, clear; `Entry.user(…)`, `Entry.assistant(…)`), "
        + "`ctx.db.sql` (query, execute, transaction, tables) and `ctx.db.graph` (mergeNode, mergeEdge, neighbors, shortestPath), opened account by account. "
        + "In a test: `bot.testDb`, in memory with the same rules.", "Database"),
      attribute("credits", "The credits of this person, after `bot.credits(…)`: `const charge = ctx.credits.charge(\"lesson\")` BEFORE the activity, then "
        + "`if (!charge.ok) return charge.reply`; `charge.refund()` gives back once. `.balance`, `.freeLeft(activity)`, `.grant(credits, reason, reference)`, `.packsReply()`, "
        + "`.packOf(message.choice)`, `await ctx.credits.checkout(pack, { pay: ctx.technas.pay, customer })`, `.pending()`, `.settle(reference, status, amount, currency)`: "
        + "credited once, at the amount asked. Kept in `ctx.profile`.", "CreditsView"),
      attribute("media", "The files the bot makes, kept by Technas: `const link = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 })`, then "
        + "`Reply.audio(link)` (`FileType` from `technas/files`: MP3, OGG, PNG, JPEG). For bytes the bot built itself (a synthesized audio, a drawn image): a bot sends "
        + "a file by an https address only. 5 MB at most, 1 to 7 days, charged in AI credits (`link.creditsCharged`). The link opens the file without a key: never log it. "
        + "In a test: `bot.testFiles` (`.stored`, `.dataOf(link)`).", "Files"),
      attribute("preuves", "Public pages of share cards (`Proofs`), or null where Technas does not offer them: "
        + "`if (ctx.preuves) ctx.preuves.publier(card, { consentement: true })`. In a test: `bot.testMessage(\"oui\", { proofs: true })`.", "Proofs | null"),
      method("secret", "secret(name)", "The value of one secret. Not set: `MissingSecret`, with the command that sets it."),
      attribute("technas", "The Technas SDK, already connected: `ctx.technas.pay`, `ctx.technas.llm`, `ctx.technas.whatsapp`…"),
      method("log", "log(...parts)", "Write a line that `technas logs` shows. Never log a secret or a full message."),
      attribute("deadline", "When the run is cut, in milliseconds since 1970."),
      method("remaining", "remaining()", "Seconds left before the run is cut. Give it to the timeout of an outbound call."),
      method("later", "later({ after, data, key })", `Ask Technas to call bot.onDue back after \`after\` seconds (${LIMITS.laterMin} to 24 hours), with \`data\` `
        + `(${LIMITS.laterDataBytes.toLocaleString("en")} bytes of JSON at most). ${LIMITS.laterPerReply} per answer; returns a \`Later\`. \`key\`: a new reminder under the same key `
        + "replaces the one that waits. Works in the turns of a call too: the voice says the answer while the person is on the line."),
      method("callback", "callback({ expires, data, key, signed })", "A return address for a server of yours that calls back when it is done: `job.url`, a link to keep "
        + `like a secret. \`expires\`: ${LIMITS.callbackMin} seconds to 24 hours (3600 when left out); \`data\`: ${LIMITS.callbackDataBytes.toLocaleString("en")} bytes of JSON at most; `
        + `${LIMITS.callbackPerReply} per answer; returns a \`Callback\`. \`signed: true\` also gives \`job.secret\`. ctx.log writes the link …/***. Works in the turns of a call too.`),
      method("send", "send(to, reply)", "In a scheduled task (bot.onSchedule) only: write to `to` (the number, digits only, with the country code). Technas sends "
        + "it only to a person who wrote to this account less than 24 hours ago; the others receive nothing and technas logs counts them. "
        + `${LIMITS.sendsPerRun} people per run, one message each, never a hand-off; returns a \`Send\`. Elsewhere it throws: return the Reply.`),
      method("cancel", "cancel(...keys)", "Cancel what waits for this person under these keys (reminders and return addresses); `ctx.cancel()` alone: everything. "
        + `${LIMITS.cancelKeys} keys per answer. Works where ctx.later works.`),
      attribute("timezone", "The time zone of the conversation: the one of the bot, else the one of the number, else `UTC`."),
      attribute("language", "The language of the bot."),
      method("now", "now()", "The time it is for the person, as a `LocalTime`: .hour, .minute, .weekday (1 Monday to 7 Sunday), .isoDate, .format(options), .date. Everything else on the server is UTC."),
    ] },
  { name: "Proofs", summary: "Public pages of share cards, with the explicit consent of the person: `ctx.preuves`, or null where Technas does not offer them. Nothing is async.",
    constructor: "(ctx.preuves)",
    members: [method("publier", "publier(card, { consentement: true })", "Publish a card of family niveau or resultat, and get the address of its page at once. The first name only, "
        + "never the caption. Two per answer. `consentement` is exactly true (the person just said yes), or `ProofError`."),
      method("retirer", "retirer(tokenOrAddress)", "Take one of the person's pages down: true, or false for an unknown page or someone else's."),
      attribute("mine", "The tokens of the person's pages.", "string[]"), method("toWire", "toWire()")] },
  { name: "Reply", summary: "What the person receives. Start with `Reply.text(…)`, then chain: each call returns a NEW reply and leaves the one before as it was "
      + "(a reply never changes once built). The texts of a reply reach the person in ONE message, in the order written, a blank line between them. "
      + "For one message per text, ask for it: `.withBubbles(Bubbles.PER_TEXT)` (each message is billed by Meta and counted in your envelope). "
      + "For a simple line break, write ONE `Reply.text` with it: Reply.text(\"Line one\\nLine two\").", constructor: "Reply.text(text)",
    members: [
      attribute("actions"),
      method("text", "Reply.text(text) or reply.text(text)", "Add one text. `Reply.text(\"…\")` starts a reply; each `.text(\"…\")` after it adds a text to the SAME message, "
        + "after a blank line. One message per text: `.withBubbles(Bubbles.PER_TEXT)`, each one billed. A simple line break: a single text with \\n."),
      method("handoff", "Reply.handoff(text) or reply.handoff(text)", "Hand the conversation over to a person of your team, with this sentence. Ends the reply. "
        + "In production: the person receives the sentence; your team is told by e-mail and/or WhatsApp at the contacts of the bot (new Bot(name, { team: new Team({ email, whatsapp }) }); without it "
        + "the owner of the account is told by e-mail; when nobody can be told, the sentence is sent but the bot does not go silent); the bot stops answering THIS person for silence (2 hours by default; Duration.ZERO: never silent; a \"Continuer ici\" button gives it back at once), or until your team gives the conversation back (technas handback <number>). "
        + "A failure of the code is not a hand-off: the bot keeps answering. See the chapter on hand-offs."),
      method("choices", "Reply.choices(text, { id: \"Title\" }, ...) or reply.choices(text, new Choice(id, title), ...)", "Ask a question with 1 to 3 buttons. Ends the reply. A title WRITTEN instead of picked is read as the pick; `{ freeText: true }` among the choices turns that off (a written answer, the buttons only a way out)."),
      method("link", "link(text, { button, url })", "Add a button that opens a page (`https://` only). 2 links at most, after at least one text."),
      method("image", "Reply.image(url, { caption }) or reply.image(url, { caption })", "Send an image, by its https address. `caption`: the text under it, 1,000 characters at most. "
        + "3 files at most per reply, each one a separate message."),
      method("document", "Reply.document(url, { name, caption }) or reply.document(…)", "Send a document (a PDF, any file), by its https address. `name`: the file name the person sees."),
      method("audio", "Reply.audio(url) or reply.audio(url)", "Send a sound, by its https address. It has no caption."),
      method("video", "Reply.video(url, { caption }) or reply.video(…)", "Send a video, by its https address."),
      method("sticker", "Reply.sticker(url) or reply.sticker(url)", "Send a sticker, by its https address: a WebP file of 512 × 512, 100 KB at most, 500 KB when it moves. "
        + "It has no caption. Opened account by account. An image on Instagram and Messenger."),
      method("card", "Reply.card(model, { family, name, big, language, … }) or reply.card(…)", "Send a share card, an image Technas draws: "
        + "`Reply.card(CardModel.KENTE_VERTICAL, { family: CardFamily.LEVEL, name: \"Awa\", big: \"B2\", language: \"Anglais\" })`. Counts among the 3 files. Not after a call. Opened account by account."),
      method("quote", "Reply.quote(messageOrId) or reply.quote(messageOrId)", "Show the reply as the answer to one message in particular: its first message quotes that one. "
        + "Give the message itself, or an id (`message.id`, `message.replyTo.id`). Once per reply."),
      method("silence", "Reply.silence()", "Say nothing, on purpose: nothing is sent, not even the `fallback`, and in a private conversation the message is not counted in your envelope (the compute is). "
        + "Nothing can be chained after it. Returning nothing by mistake is still an error."),
      method("from", "Reply.from(value)", "What a handler may return: a `Reply`, or a string (the same as `Reply.text(string)`)."),
      attribute("texts", "Every sentence the person reads, in order (texts, captions, question, hand-off sentence)."), attribute("links"),
      attribute("attachments", "The files the reply sends, in order: `Attachment` objects."), attribute("quoted", "The id of the message the reply quotes, or null."),
      attribute("cards", "The share cards of the reply, in order: `Card` objects."),
      attribute("options", "The choices offered, when the reply ends with a question."),
      attribute("freeText", "True when the question was asked with `{ freeText: true }`: a text is never read as a typed pick."),
      attribute("handsOff", "True when the reply hands the conversation over to a person."), attribute("saysNothing", "True for `Reply.silence()`."),
      method("toWire", "toWire()", "The answer in the format Technas reads: `{\"actions\": […]}`."),
    ] },
  { name: "Card", summary: "A share card: an image Technas draws from the words of the bot, once the code answered. Sent with `Reply.card(model, { … })`. Opened account by account.",
    constructor: "new Card(model, { family, name, big, language, detail, figures, on, caption, … })",
    members: [attribute("model", "A style of CARD_STYLES, then -vertical or -carre: \"kente-vertical\". `cardModels()` lists them.", "string"),
      attribute("family", "\"niveau\", \"serie\", \"progression\", \"examen\", \"theme\" or \"resultat\". Only \"resultat\" takes overline, footer and note.", "string"),
      attribute("name", "The name written on the card, 120 characters.", "string"), attribute("big", "The big text, 24 characters: \"B2\".", "string"),
      attribute("language", "\"Anglais\", 30 characters.", "string"), attribute("figures", "3 pairs at most: [\"Écoute\", \"78 %\"]."),
      attribute("verifiable", "True: a QR code to a public page that confirms the card.", "boolean"),
      attribute("run", "A `TestRun`, or null. Also: detail, on, caption, overline, footer, note, uiLanguage."), method("toWire", "toWire()")] },
  { name: "Attachment", summary: "One file a reply sends: what `reply.attachments` lists.", constructor: "(in reply.attachments)",
    members: [attribute("kind", "A `MediaKind` constant.", "string"), attribute("url", "", "string"), attribute("caption", "", "string | null"), attribute("name", "", "string | null")] },
  { name: "Choice", summary: "One button of a question: `new Choice(\"oui\", \"Oui\")`. The person's pick comes back as `message.choice`.", constructor: "new Choice(id, title)",
    members: [attribute("id", "", "string"), attribute("title", "", "string"), method("toWire", "toWire()")] },
  { name: "Link", summary: "A button that opens a page: `new Link(\"Suivre ma commande\", { button: \"Ouvrir\", url: \"https://…\" })`.", constructor: "new Link(text, { button, url })",
    members: [attribute("text", "", "string"), attribute("button", "", "string"), attribute("url", "", "string"), method("toWire", "toWire()")] },
  { name: "ToolResult", summary: "What a tool gives back to the AI, with links to send as buttons. The content is a text, a list or an object; an object of your own class "
      + "is written with its own fields (nested objects and lists too, a Date as its ISO text, a Money as { amount, currency }, toJSON when the object has one). "
      + "The wire stays JSON, and the object costs nothing you could measure. A function, a symbol, a bigint or an object that contains itself is refused when the result is built.",
    constructor: "new ToolResult(content, { links })",
    members: [attribute("content", "The content as plain data: what the AI reads."), attribute("links"), method("link", "link(text, { button, url })", "Add a link sent to the person as a button. 2 at most."),
      method("from", "ToolResult.from(value)"), method("toWire", "toWire()", "The answer in the format Technas reads: `{\"contenu\": …, \"liens\": […]}`.")] },
  { name: "Say", summary: "What the voice says in one turn of a call, and what goes with it. Each call returns a new Say.", constructor: "new Say(text) or Say.text(text)",
    members: [
      attribute("sentence", "What the voice says: 1 to 600 characters (3 to 400 for the greeting).", "string"),
      attribute("ending", "\"hangup\", \"handoff\", or null when the call goes on."),
      method("text", "say.text(text)", "Send a written message to the caller during the call. 3 messages at most per turn."),
      method("link", "say.link(text, { button, url })", "Send a link to the caller during the call, as a button. 2 links at most."),
      method("image", "say.image(url, { caption })", "Send an image to the caller during the call. Also say.document(url, { name, caption }), say.audio(url), say.video(url, { caption }): "
        + "each one counts among the 3 messages of the turn."),
      method("document", "say.document(url, { name, caption })"), method("audio", "say.audio(url)"), method("video", "say.video(url, { caption })"),
      method("show", "say.show(url, { seconds }) or Say.show(url, { seconds })", "Shows an image in the video of the call, in place of the face of the assistant; `say.show(null)` "
        + `takes it away. It stays until the next one, \`.show(null)\`, the end of its \`seconds\` (${LIMITS.showSecondsMin} to ${LIMITS.showSecondsMax}) or the end of the call. `
        + "`Say.show(url)` alone says nothing. A public https address: JPEG, PNG, WebP or GIF. Needs bot.callShow(); ignored where `canShow` is false. "
        + "In place of the address, a `Canvas`, an `ExamQuestion` or an `ExamPanel` of technas/canvas: Technas draws the screen."),
      attribute("shown", "null (the image does not change), a `Show` after .show(url), or false after .show(null).", "Show | false | null"),
      method("silence", "Say.silence({ wait })", `Say nothing this turn: the caller goes on aloud. Written messages may follow it. \`wait\`: in a call without the voice line, up to ${LIMITS.wait} `
        + "seconds for an answer written on WhatsApp. Not in onCallStart."),
      method("withoutVoiceLine", "say.withoutVoiceLine()", "In onCallStart only: the whole call runs without the voice model. Your sentences are read word for word, what the caller says is transcribed."),
      method("withoutSounds", "say.withoutSounds()", "In onCallStart only: no opening jingle and no waiting music in this call."),
      method("hangup", "say.hangup()", "The voice says the sentence, then hangs up. Ends the turn."),
      method("handoff", "say.handoff()", "The voice says the sentence, the call ends, and what a written hand-off does happens: your team is told by e-mail (without a team, nobody is), "
        + "and the bot stops answering the WRITTEN messages of this person for silence (2 hours by default), or until technas handback <number>. Voice calls are still answered meanwhile. "
        + "The call is NOT transferred to a phone. Ends the turn."),
      attribute("actions"), attribute("texts"), attribute("links"), attribute("attachments"), attribute("hangsUp"), attribute("handsOff"),
      method("from", "Say.from(value)", "What a call handler may return: a `Say`, or a string (the same as `new Say(string)`)."),
      method("toWire", "toWire()", "The turn in the format Technas reads: `{\"dire\": …, \"fin\": …, \"actions\": […]}`."),
    ] },
  { name: "CallUsage", summary: "What the voice of a call has used so far: `turn.usage` in onCallSpeech and onCallKeys, `call.usage` in onCallEnd. Null when Technas does not say it.",
    constructor: "(given in turn.usage and call.usage)",
    members: [attribute("tokens", "Tokens by kind (audio_out, text_in…).", "object"), attribute("total", "All the tokens.", "number"), attribute("model", "The model of the voice.", "string")] },
  { name: "CallStart", summary: "A person calls the number of the bot.", constructor: "(given to bot.onCallStart)",
    members: [attribute("id", "The id of the call, the same in its three events.", "string"), attribute("sender", "", "string"), attribute("country", "", "string | null"),
      attribute("language", "", "string | null"),
      attribute("stream", "The live stream of this call, for a bot with bot.callStream; null otherwise.", "CallStream | null"), attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "CallStream", summary: "The live stream of a call, offered when the call is answered (`call.stream` in bot.onCallStart). Your code gives `url` and `secret` to your server. "
    + "console.log, String, JSON.stringify and ctx.log write the secret ***.", constructor: "(given in call.stream to bot.onCallStart)",
    members: [attribute("url", "The address of the stream, wss://…: a WebSocket. It holds no secret.", "string"),
      attribute("secret", "What opens the stream: it goes in the header Authorization: Bearer, never in an address. Never log it.", "string"),
      attribute("audio", "The stream carries the sound of the caller.", "boolean"),
      attribute("video", "The stream carries the images of the camera: a video call whose caller agreed.", "boolean"),
      attribute("fps", "Images a second, when the stream carries images.", "number"), attribute("id", "The public name of the stream: the end of its address.", "string"),
      attribute("send", "What your server may send into this call: send.audio, send.video. Both false unless the bot declared sendAudio or sendVideo and Technas grants it.",
        "{ audio: boolean, video: boolean }"),
      method("close", "call.stream.close()", "No stream for this call: nobody will be able to read it, and the caller is not told of one. The call goes on.")] },
  { name: "CallStreamLink", summary: "The live stream of the call an event belongs to: `turn.stream`, `change.stream`… in a bot that declared bot.callStream. It holds neither the address nor the secret.",
    constructor: "(given in the stream of every event of a call but its start and its end)",
    members: [method("close", "turn.stream.close()", "End the stream, once this handler returns: your server is disconnected, the caller hears that the call is no longer sent out, "
      + "and nobody can read it again in this call. The answer then carries flux: \"fermer\".")] },
  { name: "CallStreamChange", summary: "What becomes of the live stream of a call.", constructor: "(given to bot.onCallStream)",
    members: [attribute("state", "What happened: a CallStreamState constant.", "string"),
      attribute("reason", "Why it is no longer read: a CallStreamEnd constant; null for CONNECTED and REFUSED.", "string | null"),
      attribute("duration", "How long your server read, in seconds; null for CONNECTED and REFUSED.", "number | null"),
      attribute("resumed", "true when your server came back after a cut: the caller, already told, does not hear it again.", "boolean"),
      attribute("stream", "The live stream of this call, to end it with stream.close().", "CallStreamLink | null"), attribute("id", "", "string"),
      attribute("turn", "The turn of the call it happened in.", "number"), attribute("elapsed", "Seconds since the call started, whole.", "number"),
      attribute("sender", "", "string"), attribute("country", "", "string | null"), attribute("language", "", "string | null"),
      attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)).", "boolean")] },
  { name: "CallTurn", summary: "What the caller just said.", constructor: "(given to bot.onCallSpeech)",
    members: [attribute("id", "", "string"), attribute("text", "What the caller said, 1,000 characters at most.", "string"), attribute("turn", "From 1.", "number"),
      attribute("elapsed", "Seconds since the call started.", "number"), attribute("sender", "", "string"), attribute("country", "", "string | null"),
      attribute("language", "", "string | null"), attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("stream", "The live stream of this call, to end it with stream.close(); null for a bot without bot.callStream.", "CallStreamLink | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "CallKeys", summary: "The keys a caller pressed on the phone during a call.", constructor: "(given to bot.onCallKeys)",
    members: [attribute("id", "", "string"), attribute("keys", `The keys, in order, among 0-9, * and #, without the # that ends them ("" for a # alone). ${LIMITS.callKeys} at most.`, "string"),
      attribute("end", "How they ended: a KeysEnd constant.", "string"), attribute("digits", "The digits only, without * and #.", "string"),
      attribute("turn", "From 1: spoken turns and keys count together.", "number"), attribute("elapsed", "Seconds since the call started.", "number"),
      attribute("sender", "", "string"), attribute("country", "", "string | null"), attribute("language", "", "string | null"),
      attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("stream", "The live stream of this call, to end it with stream.close(); null for a bot without bot.callStream.", "CallStreamLink | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "CallVideo", summary: "An image of the camera of the caller, during a video call. Personal data: never log it, never keep it.", constructor: "(given to bot.onCallVideo)",
    members: [attribute("data", "The bytes of the JPEG. Never shown by console.log(image) nor JSON.stringify(image).", "Uint8Array"), attribute("mime", "\"image/jpeg\".", "string"),
      attribute("width", "Pixels.", "number"), attribute("height", "Pixels.", "number"), attribute("at", "Seconds since the call started when the image was taken.", "number"),
      attribute("id", "", "string"), attribute("turn", "From 1.", "number"), attribute("elapsed", "Seconds since the call started, whole.", "number"),
      attribute("sender", "", "string"), attribute("country", "", "string | null"), attribute("language", "", "string | null"),
      attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("stream", "The live stream of this call, to end it with stream.close(); null for a bot without bot.callStream.", "CallStreamLink | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "CallCamera", summary: "The caller turned the camera off, or back on, during a video call.", constructor: "(given to bot.onCallCamera)",
    members: [attribute("on", "true: the camera is back on; false: the caller turned it off.", "boolean"),
      attribute("at", "Seconds since the call started when the camera changed.", "number"), attribute("id", "", "string"), attribute("turn", "From 1.", "number"),
      attribute("elapsed", "Seconds since the call started, whole.", "number"), attribute("sender", "", "string"), attribute("country", "", "string | null"),
      attribute("language", "", "string | null"), attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("stream", "The live stream of this call, to end it with stream.close(); null for a bot without bot.callStream.", "CallStreamLink | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "CallMicrophone", summary: "The caller muted the microphone, or opened it again, during a call, audio or video.", constructor: "(given to bot.onCallMicrophone)",
    members: [attribute("on", "true: the microphone is open again; false: the caller muted it.", "boolean"),
      attribute("at", "Seconds since the call started when the microphone changed.", "number"), attribute("id", "", "string"), attribute("turn", "From 1.", "number"),
      attribute("elapsed", "Seconds since the call started, whole.", "number"), attribute("sender", "", "string"), attribute("country", "", "string | null"),
      attribute("language", "", "string | null"), attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("stream", "The live stream of this call, to end it with stream.close(); null for a bot without bot.callStream.", "CallStreamLink | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "CallInterrupted", summary: "The caller cut the assistant off during a call, by speaking over it or with a key.", constructor: "(given to bot.onCallInterrupted)",
    members: [attribute("at", "Seconds since the call started when the caller cut the assistant off.", "number"), attribute("id", "", "string"), attribute("turn", "From 1.", "number"),
      attribute("elapsed", "Seconds since the call started, whole.", "number"), attribute("sender", "", "string"), attribute("country", "", "string | null"),
      attribute("language", "", "string | null"), attribute("usage", "What the voice has used so far.", "CallUsage | null"),
      attribute("stream", "The live stream of this call, to end it with stream.close(); null for a bot without bot.callStream.", "CallStreamLink | null"),
      attribute("canShow", "true when this call can show an image (say.show(url)): a video call on Technas Chat, for a bot with bot.callShow().", "boolean")] },
  { name: "Show", summary: "An image shown in the video of a call, in place of the face of the assistant: what `say.show(url)` adds, in `say.shown`.",
    constructor: "new Show(url, { seconds }) (or say.show(url, { seconds }))",
    members: [attribute("url", "The https address of the image, or null when a canvas is shown.", "string | null"),
      attribute("canvas", "The `Canvas` of technas/canvas that Technas draws, or null when an image is shown.", "Canvas | null"),
      attribute("seconds", "How long the image stays, in whole seconds, or null: until the next image, .show(null) or the end of the call.", "number | null")] },
  { name: "CallEnd", summary: "A call is over.", constructor: "(given to bot.onCallEnd)",
    members: [attribute("id", "", "string"), attribute("reason", "\"hangup\", \"silence\", \"bot\", \"handoff\", \"limit\" or \"error\".", "string"),
      attribute("duration", "Seconds.", "number"), attribute("turns", "", "number"),
      attribute("transcript", "The last 40 lines, oldest first: `Line` objects with .who (\"caller\" or \"bot\") and .text.", "Line[]"), attribute("sender", "", "string"),
      attribute("usage", "What the voice has used so far.", "CallUsage | null")] },
  { name: "ToolCall", summary: "The Technas AI is about to call a tool. Decide with one of its three methods.", constructor: "(given to bot.onToolCall)",
    members: [attribute("tool", "The name of your tool (\"etat_commande\"), or the full name of a tool of a Technas connector (\"agenda__creer\").", "string"),
      attribute("arguments", "What the AI chose. Read only.", "object"), attribute("text", "What the person asked.", "string"), attribute("sender", "", "string"),
      method("allow", "call.allow()", "The tool is called as asked."),
      method("deny", "call.deny(reason)", "The tool is not called; the AI reads the reason, 300 characters at most."),
      method("replace", "call.replace({ … })", "The tool is called with other arguments: yours replace those of the same name, the others stay.")] },
  { name: "AiReply", summary: "What the Technas AI is about to answer.", constructor: "(given to bot.afterReply)",
    members: [attribute("text", "The answer of the AI.", "string"), attribute("question", "What the person asked.", "string"),
      attribute("tools", "The tools the AI called to answer.", "string[]"), attribute("sender", "", "string")] },
  { name: "MessageResult", summary: "What `bot.testMessage` returns: one exchange, as the person would live it.", constructor: "(returned by bot.testMessage)",
    members: [attribute("reply", "", "Reply"), attribute("state", "", "object"), PROFILE_AFTER, attribute("later", "The reminders asked with ctx.later, in order.", "Later[]"),
      attribute("callbacks", "The return addresses asked with ctx.callback.", "Callback[]"),
      attribute("cancelled", "The keys cancelled with ctx.cancel(key).", "string[]"), attribute("cancelledAll", "True after ctx.cancel().", "boolean"),
      attribute("channel", "The channel the message was played on: Channel.WHATSAPP unless testMessage(…, { channel }) says otherwise.", "string"),
      attribute("fallbacks", "What Technas replaces to send this answer on `channel`, one sentence each: a list that becomes quick replies, a caption that becomes a message… "
        + "Empty when it leaves as written, and always on WhatsApp.", "string[]")] },
  { name: "Later", summary: "A reminder asked with `ctx.later({ after, data })`: Technas calls bot.onDue back after `after` seconds, with `data`.", constructor: "(returned by ctx.later)",
    members: [attribute("after", `Seconds, ${LIMITS.laterMin} to ${LIMITS.laterMax}.`, "number"), attribute("data", "What comes back in due.data.", "JSON"),
      attribute("key", "Its key, or null.", "string | null"), method("toWire", "toWire()")] },
  { name: "Due", summary: "A reminder asked with ctx.later, now due: what bot.onDue receives.", constructor: "(given to bot.onDue)",
    members: [attribute("data", "What ctx.later({ data }) gave.", "JSON"), attribute("key", "The key of ctx.later({ key }), or null.", "string | null"),
      attribute("attempt", `Its place in the chain, 1 to ${LIMITS.laterChain}.`, "number"),
      attribute("retry", `0, then 1 to ${LIMITS.retries} when Technas plays it again after your code failed.`, "number"),
      attribute("task", "The id of this reminder.", "string"), attribute("canReply", "False: nothing returned is sent, the memory is kept.", "boolean"),
      attribute("blocked", "A Blocked constant, or null.", "string | null"), attribute("replyWindow", "Seconds the bot may still write to this person.", "number"),
      attribute("late", "Seconds after its moment.", "number"), attribute("origin", "The message that started the chain, or null.", "Quoted | null"),
      attribute("sender", "", "string"), attribute("name", "", "string"), attribute("country", "", "string | null"), attribute("language", "", "string | null"),
      attribute("channel", "Channel.CALL while the person is still on the call that asked it, else Channel.WHATSAPP.", "string"),
      attribute("callId", "The call that asked it, while it goes on, else null.", "string | null"),
      attribute("onCall", "True while the person is still on the call: the voice says the texts returned, links and files leave by message.", "boolean")] },
  { name: "Blocked", summary: "Why nothing a reminder returns can be sent, as a constant: `due.blocked === Blocked.WINDOW_CLOSED`.",
    constructor: "Blocked.WINDOW_CLOSED, Blocked.HANDED_OVER",
    members: [attribute("WindowClosed", "\"window_closed\": WhatsApp's 24 hours since the last message of the person are over."),
      attribute("HandedOver", "\"handed_over\": your team has the conversation.")] },
  { name: "DueResult", summary: "What `bot.testDue` returns.", constructor: "(returned by bot.testDue)",
    members: [attribute("reply", "What is written (during the call: the links, files and choices sent by message).", "Reply | null"),
      attribute("say", "What the voice says, with channel: Channel.CALL, else null.", "Say | null"),
      attribute("sent", "True when the person would receive it.", "boolean"), attribute("state", "", "object"), PROFILE_AFTER,
      attribute("later", "The reminders asked again.", "Later[]"), attribute("callbacks", "The return addresses asked with ctx.callback.", "Callback[]"),
      attribute("cancelled", "The keys cancelled with ctx.cancel(key).", "string[]"), attribute("cancelledAll", "True after ctx.cancel().", "boolean")] },
  { name: "Callback", summary: "A return address asked with `ctx.callback({ expires, data, key, signed })`: give `url` to the server that does the work, in a body; it "
    + "calls `POST url` with a JSON body, once, and nothing else.", constructor: "(returned by ctx.callback)",
    members: [attribute("url", "The address your server calls with POST, once. Keep it like a secret: console.log, JSON.stringify and ctx.log write it …/***.", "string"),
      attribute("expires", `Seconds it waits, ${LIMITS.callbackMin} to ${LIMITS.callbackMax}.`, "number"), attribute("data", "What comes back in result.data.", "JSON"),
      attribute("key", "Its key, or null.", "string | null"), attribute("signed", "True when the server signs its body (X-Technas-Signature).", "boolean"),
      attribute("secret", "The key the server signs with, when signed; else null. Never shown.", "string | null"),
      method("toWire", "toWire()")] },
  { name: "CallbackResult", summary: "A return address asked with ctx.callback was called, or expired: what bot.onCallback receives.", constructor: "(given to bot.onCallback)",
    members: [attribute("body", "The JSON your server sent, or null.", "JSON"), attribute("data", "What ctx.callback({ data }) gave.", "JSON"),
      attribute("key", "The key of ctx.callback({ key }), or null.", "string | null"),
      attribute("retry", `0, then 1 to ${LIMITS.retries} when Technas plays it again after your code failed (the body is kept).`, "number"),
      attribute("expired", "True: nobody called in time, body is null.", "boolean"), attribute("expires", "When it expires, seconds since 1970.", "number | null"),
      attribute("received", "When your server called, or null.", "number | null"), attribute("attempt", `Its place in the chain, 1 to ${LIMITS.laterChain}.`, "number"),
      attribute("task", "A mark of this return address (not its link).", "string"), attribute("canReply", "False: nothing returned is sent, the memory is kept.", "boolean"),
      attribute("blocked", "A Blocked constant, or null.", "string | null"), attribute("replyWindow", "Seconds the bot may still write to this person.", "number"),
      attribute("origin", "The message that started the chain, or null.", "Quoted | null"), attribute("sender", "", "string"), attribute("name", "", "string"),
      attribute("country", "", "string | null"), attribute("language", "", "string | null"),
      attribute("channel", "Channel.CALL while the person is still on the call that asked it, else Channel.WHATSAPP.", "string"),
      attribute("callId", "The call that asked it, while it goes on, else null.", "string | null"),
      attribute("onCall", "True while the person is still on the call: the voice says the texts returned.", "boolean")] },
  { name: "CallbackTurn", summary: "What `bot.testCallback` returns.", constructor: "(returned by bot.testCallback)",
    members: [attribute("reply", "What is written (during the call: the links, files and choices sent by message).", "Reply | null"),
      attribute("say", "What the voice says, with channel: Channel.CALL, else null.", "Say | null"),
      attribute("sent", "True when the person would receive it.", "boolean"), attribute("state", "", "object"), PROFILE_AFTER,
      attribute("later", "The reminders asked with ctx.later.", "Later[]"), attribute("callbacks", "The return addresses asked again.", "Callback[]"),
      attribute("cancelled", "The keys cancelled with ctx.cancel(key).", "string[]"), attribute("cancelledAll", "True after ctx.cancel().", "boolean")] },
  { name: "Schedule", summary: "When a scheduled task runs: a cron expression read in a time zone. A mistake throws a `ScheduleError` when it is built.",
    constructor: "Schedule.daily({ at, timezone }) | .weekly(day, { at }) | .monthly(day, { at }) | .hourly() | .cron(text)",
    members: [attribute("expression", "Five fields: minute, hour, day of the month, month, day of the week (numbers only, 0 or 7 = Sunday).", "string"),
      attribute("timezone", "A Timezone constant, or null: the one of the bot.", "string | null"),
      method("nextRuns", "nextRuns({ after, count, timezone })", "The next `count` runs (3 by default) after `after` (now by default), each a `LocalTime`."),
      method("toWire", "toWire(name, timezone)")] },
  { name: "TimeOfDay", summary: "A time of the day, on the minute, without a date or a time zone: what `Schedule.daily({ at })` takes.",
    constructor: "TimeOfDay.at(8) | TimeOfDay.at(8, 30)", members: [attribute("hour", "0 to 23.", "number"), attribute("minute", "0 to 59.", "number")] },
  { name: "Weekday", summary: "A day of the week, as cron counts it: what `Schedule.weekly` takes.", constructor: "(constants)",
    members: [attribute("Sunday", "0"), attribute("Monday", "1"), attribute("Tuesday", "2"), attribute("Wednesday", "3"), attribute("Thursday", "4"),
      attribute("Friday", "5"), attribute("Saturday", "6")] },
  { name: "ScheduledRun", summary: "One run of a scheduled task: what bot.onSchedule receives. Nobody is behind it.", constructor: "(given to bot.onSchedule)",
    members: [attribute("name", "The task.", "string"), attribute("scheduled", "The time it was due, in the time zone of the task.", "LocalTime"),
      attribute("late", "How late it is played.", "Duration"),
      attribute("retry", `0, then 1 to ${LIMITS.retries} when Technas plays it again after your code failed.`, "number"),
      attribute("id", "The same for the tries of one run, e.g. \"morning-1797310800\": keep it to do things once.", "string"),
      attribute("expression", "The cron expression of the task.", "string"), attribute("timezone", "The time zone of the task.", "string")] },
  { name: "Send", summary: "A message a scheduled task writes to someone, asked with `ctx.send(to, reply)`. It leaves only if the 24 hours of WhatsApp of that person "
    + "with this account are open.", constructor: "(returned by ctx.send)",
    members: [attribute("to", "The number, digits only, with the country code.", "string"), attribute("reply", "What is written. Never a hand-off.", "Reply"),
      method("toWire", "toWire()")] },
  { name: "ScheduleResult", summary: "What `bot.testSchedule` returns: one run, played as Technas would play it.", constructor: "(returned by bot.testSchedule)",
    members: [attribute("run", "The run the handler received.", "ScheduledRun"), attribute("sends", "What ctx.send asked, in order.", "Send[]"),
      attribute("logs", "What the handler logged.", "string[]"), attribute("wire", "The exact answer: {} or { envois: […] }.", "object")] },
  { name: "Spoken", summary: "What `bot.testCallStart`, `bot.testCallSpeech` and `bot.testCallKeys` return.",
    constructor: "(returned by bot.testCallStart, bot.testCallSpeech, bot.testCallKeys)",
    members: [attribute("say", "", "Say"), attribute("state", "", "object"), PROFILE_AFTER,
      attribute("later", "The reminders asked with ctx.later: play one on the call with testDue(data, { channel: Channel.CALL }).", "Later[]"),
      attribute("callbacks", "The return addresses asked with ctx.callback.", "Callback[]"),
      attribute("cancelled", "The keys cancelled with ctx.cancel(key).", "string[]"), attribute("cancelledAll", "True after ctx.cancel().", "boolean"),
      attribute("closesStream", "true when the handler ended the live stream of the call (stream.close()).", "boolean")] },
  { name: "Watched", summary: "What `bot.testCallVideo`, `bot.testCallCamera`, `bot.testCallMicrophone`, `bot.testCallInterrupted` and `bot.testCallStream` return.",
    constructor: "(returned by testCallVideo, testCallCamera, testCallMicrophone, testCallInterrupted, testCallStream)",
    members: [attribute("say", "What the voice says, or null when the bot only looked.", "Say | null"), attribute("state", "", "object"),
      attribute("wire", "The exact answer: {} when the bot says nothing.", "object"), PROFILE_AFTER,
      attribute("closesStream", "true when the handler ended the live stream of the call (stream.close()).", "boolean")] },
  { name: "AfterCall", summary: "What `bot.testCallEnd` returns.", constructor: "(returned by bot.testCallEnd)",
    members: [attribute("reply", "", "Reply | null"), attribute("passed", "True when nothing is sent.", "boolean"), attribute("state", "", "object"), PROFILE_AFTER] },
  { name: "Hooked", summary: "What `bot.testBeforeReply`, `bot.testAfterReply` and `bot.testUnknown` return.", constructor: "(returned by bot.testBeforeReply, …)",
    members: [attribute("reply", "", "Reply | null"), attribute("passed", "True when the handler returned nothing: Technas goes on.", "boolean"), attribute("state", "", "object"), PROFILE_AFTER] },
  { name: "Guarded", summary: "What `bot.testToolCall` returns.", constructor: "(returned by bot.testToolCall)",
    members: [attribute("decision", "\"allow\", \"deny\" or \"replace\".", "string"), attribute("reason", "", "string | null"), attribute("arguments", "", "object | null"),
      attribute("passed", "True when the tool is called as asked.", "boolean"), attribute("state", "", "object"), PROFILE_AFTER] },
  { name: "Param", summary: "One parameter of a tool, built with `t`.", constructor: "t.string(description) | t.number() | t.integer() | t.boolean() | t.enum([…], description)",
    members: [method("optional", "optional()", "The AI may leave it out: the function receives undefined."),
      method("default", "default(value)", "The AI may leave it out: the function receives this value."),
      attribute("required"), attribute("description"), method("toSchema", "toSchema()", "The parameter as JSON Schema, as the AI receives it.")] },
  { name: "LocalTime", summary: "What `ctx.now()` returns: a moment, read in the time zone of the conversation.", constructor: "(returned by ctx.now())",
    members: [attribute("hour"), attribute("minute"), attribute("weekday", "1 Monday to 7 Sunday."), attribute("isoDate", "\"2026-12-14\"."), attribute("date", "The moment, as a Date."),
      attribute("timezone"), method("format", "format(options)", "The moment as text in the language of the bot; `options` are those of Intl.DateTimeFormat.")] },
];

const LIMIT_LIST = [
  { name: "archive", value: MAX_ARCHIVE_BYTES / MB, unit: "MB",
    text: `The archive: ${MAX_ARCHIVE_BYTES / MB} MB zipped, ${MAX_UNPACKED_BYTES / MB} MB unzipped and ${n(MAX_FILES)} files at most, packages included. `
      + "Left out: .git, __pycache__, .venv, venv, .technas, .env*, .npmrc, *.pyc, .DS_Store and links." },
  { name: "archive_unzipped", value: MAX_UNPACKED_BYTES / MB, unit: "MB", text: "The archive once unzipped." },
  { name: "archive_files", value: MAX_FILES, unit: "files", text: "Files in the archive." },
  { name: "functions", value: 5, unit: "per account", text: "5 hosted bots per account." },
  { name: "versions", value: 10, unit: "kept", text: "10 versions kept per bot, for rollback." },
  { name: "timeout", value: [LIMITS.timeoutMin, LIMITS.timeoutMax], unit: "seconds",
    text: `timeout: how long one answer may take, in seconds: you choose, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax} (new Bot(name, { timeout }), 3 by default). `
      + `Past it, the person gets the fallback. With at least one tool called by our AI (bot.tool), ${LIMITS.toolsTimeoutMax} at most, for the whole bot (messages included); `
      + "the same for a bot that answers calls or steps in around the AI. "
      + "The timeout is ONE value per bot, and technas check refuses more with the value to write." },
  { name: "timeout_with_tools", value: LIMITS.toolsTimeoutMax, unit: "seconds", text: "The longest timeout of a bot that has tools." },
  { name: "memory", value: 128, unit: "MB", text: "Memory: 128 MB, fixed." },
  { name: "answer", value: LIMITS.responseBytes / 1024, unit: "KB", text: `One answer: ${LIMITS.responseBytes / 1024} KB of JSON at most.` },
  { name: "actions", value: LIMITS.actions, unit: "per reply",
    text: `A reply: ${LIMITS.actions} actions at most (texts, links, files, choices and hand-off together), with at least one text, file, question or hand-off.` },
  { name: "text", value: LIMITS.textLength, unit: "characters", text: `One text: ${n(LIMITS.textLength)} characters at most.` },
  { name: "links", value: LIMITS.links, unit: "per reply",
    text: `Links: ${LIMITS.links} per reply or tool result, a button of ${LIMITS.buttonLength} characters at most, https:// only.` },
  { name: "button", value: LIMITS.buttonLength, unit: "characters", text: "The button of a link." },
  { name: "choices", value: LIMITS.choices, unit: "per question",
    text: `Choices: 1 to ${LIMITS.choices}; up to ${LIMITS.buttons} they are buttons, beyond that a WhatsApp list whose pick comes back like a button; a choice may have a description (${LIMITS.listDescription} characters), which makes the choices a list even at ${LIMITS.buttons} or fewer, and { listButton } names the button that opens it (${LIMITS.listButton} characters); a title of 20 characters at most, a question of ${n(LIMITS.choicesTextLength)} characters at most, `
      + "an id of 1 to 40 lowercase letters, digits or underscores, each id once. Choices end the reply." },
  { name: "state", value: LIMITS.stateBytes, unit: "bytes", text: `ctx.state: ${n(LIMITS.stateBytes)} bytes of JSON at most, kept one day after the last message.` },
  { name: "profile", value: LIMITS.profile, unit: "bytes per person and bot",
    text: `ctx.profile: ${n(LIMITS.profile)} bytes of JSON per person and per bot, with no end date (ProfileError beyond). Not for sensitive data. `
      + "technas profile export|erase <number> answers the person who asks what you keep of them, or to be forgotten." },
  { name: "tools", value: LIMITS.tools, unit: "per bot",
    text: `Tools: ${LIMITS.tools} per bot, a description of ${LIMITS.descriptionMin} to ${LIMITS.descriptionMax} characters, parameters of ${n(LIMITS.schemaLength)} characters of JSON at most.` },
  { name: "fallback", value: LIMITS.fallbackLength, unit: "characters", text: `The fallback sentence: ${LIMITS.fallbackLength} characters at most.` },
  { name: "network", value: LIMITS.hosts, unit: "hosts",
    text: `Outbound network is open: name each host your code calls in new Bot(name, { network: […] }), ${LIMITS.hosts} at most. 10 MB sent on the network per run at most.` },
  { name: "network_sent", value: 10, unit: "MB per run", text: "Bytes sent on the network in one run." },
  { name: "secrets", value: 20, unit: "per bot", text: "Secrets: 20 per bot, 4 KB each; a name is capital letters, digits and underscores." },
  { name: "settings", value: LIMITS.settings, unit: "per bot",
    text: `Settings: ${LIMITS.settings} per bot, ${LIMITS.settingChoices} choices each, a text value of ${LIMITS.settingText} characters at most, a description of ${LIMITS.settingDescription}.` },
  { name: "calls", value: { at_once: 2, per_minute: 60, per_day: 2000 }, unit: "per account",
    text: "Calls: 2 at the same time, 60 a minute, 2,000 a day per account. Beyond: the fallback is sent." },
  { name: "not_from_code", value: null, unit: null, text: "From code: text, link, choices, hand-off, and a file by its https address (image, audio, video, document). "
    + "A file made by the code itself (its bytes, not an address) cannot be sent in this version: put it online first. Payment stays in the flow." },
  { name: "call_say", value: LIMITS.sayLength, unit: "characters", text: `A call turn: the voice says 1 to ${LIMITS.sayLength} characters. Never nothing.` },
  { name: "call_greeting", value: [LIMITS.greetingMin, LIMITS.greetingLength], unit: "characters",
    text: `The greeting of a call (onCallStart): ${LIMITS.greetingMin} to ${LIMITS.greetingLength} characters, one sentence, no message and no ending.` },
  { name: "call_messages", value: LIMITS.callActions, unit: "per turn",
    text: `Written messages during a call turn or after the call: ${LIMITS.callActions} at most, texts, links and files (${LIMITS.links} links at most). No choices; a hand-off is say.handoff().` },
  { name: "call_functions", value: 1, unit: "per account", text: "One bot per account answers the calls: a second one that declares a call handler is refused at deploy." },
  { name: "call_tools", value: LIMITS.callTools, unit: "tools",
    text: `A bot built with calls: Calls.AI has ${LIMITS.callTools} tools at most, the same as in writing; our hand-off to your team comes on top. It needs at least one tool, or instructions.` },
  { name: "call_tool_calls", value: LIMITS.callToolCalls, unit: "per call",
    text: `During one call led by our AI (calls: Calls.AI), the tools of the bot are called ${LIMITS.callToolCalls} times at most, keys pressed included. Past it, our AI answers with what it has.` },
  { name: "call_keys", value: LIMITS.callKeys, unit: "keys",
    text: `Keys pressed during a call (bot.onCallKeys): ${LIMITS.callKeys} at most among 0-9, * and #. They end on #, after ${LIMITS.callKeysSilence} seconds without a key, `
      + `or at ${LIMITS.callKeys} keys (turn.end says which). The voice answers with 1 to ${LIMITS.sayLength} characters, as for a spoken turn.` },
  { name: "call_keys_silence", value: LIMITS.callKeysSilence, unit: "seconds", text: "Seconds without a key that end the keys a caller presses." },
  { name: "call_video_every", value: [LIMITS.callVideoEveryMin, LIMITS.callVideoEveryMax], unit: "seconds",
    text: `bot.onCallVideo({ every }, …): ${LIMITS.callVideoEveryMin} to ${LIMITS.callVideoEveryMax} whole seconds between two images of the camera in a video call, `
      + `${LIMITS.callVideoEvery} when you set nothing.` },
  { name: "call_stream_fps", value: [LIMITS.callStreamFpsMin, LIMITS.callStreamFpsMax], unit: "images a second",
    text: `bot.callStream({ fps }): ${LIMITS.callStreamFpsMin} to ${LIMITS.callStreamFpsMax} images a second in the live stream of a video call, ${LIMITS.callStreamFps} when you set nothing.` },
  { name: "call_stream_announce", value: [LIMITS.callStreamAnnounceMin, LIMITS.callStreamAnnounceMax], unit: "characters",
    text: `bot.callStream({ announce }): ${LIMITS.callStreamAnnounceMin} to ${LIMITS.callStreamAnnounceMax} characters, a sentence of yours ADDED after the one Technas always says when your server connects. `
      + "It never replaces it: the announcement of Technas is mandatory." },
  { name: "call_stream_send_audio", value: [640, 3200], unit: "bytes",
    text: "stream.sendAudio(pcm): one frame of sound Technas takes is 20 to 100 ms of 16-bit PCM, mono, 16,000 Hz (640 to 3,200 bytes); a longer buffer is cut for you, a shorter one is refused." },
  { name: "call_stream_send_image", value: 300000, unit: "bytes", text: "stream.sendVideo(jpeg): one JPEG of 300,000 bytes at most, 15 a second at most." },
  { name: "call_silence_wait", value: LIMITS.wait, unit: "seconds", text: `Say.silence({ wait }): 1 to ${LIMITS.wait} seconds for an answer written on WhatsApp, in a call without the voice line.` },
  { name: "later_delay", value: [LIMITS.laterMin, LIMITS.laterMax], unit: "seconds", text: `ctx.later({ after }): ${LIMITS.laterMin} seconds to 24 hours, whole seconds.` },
  { name: "later_data", value: LIMITS.laterDataBytes, unit: "bytes", text: `ctx.later({ data }): ${LIMITS.laterDataBytes.toLocaleString("en")} bytes of JSON at most, given back in due.data.` },
  { name: "later_per_reply", value: LIMITS.laterPerReply, unit: "per answer", text: `ctx.later: ${LIMITS.laterPerReply} calls in one answer at most.` },
  { name: "later_chain", value: LIMITS.laterChain, unit: "per chain",
    text: `Reminders and return addresses in one chain from one message: ${LIMITS.laterChain} at most (due.attempt counts them).` },
  { name: "later_chain_time", value: LIMITS.laterChainTime / 3600, unit: "hours", text: `A chain lives ${LIMITS.laterChainTime / 3600} hours from the first one asked.` },
  { name: "later_interval", value: LIMITS.laterIntervals.map((step) => [...step]), unit: "seconds",
    text: "The shortest delay of a reminder in a chain: 5 seconds up to the 10th, 30 seconds up to the 30th, 60 seconds after. Technas pushes a shorter one back." },
  { name: "later_per_person", value: LIMITS.laterPerPerson, unit: "waiting",
    text: `Reminders waiting at the same time: ${LIMITS.laterPerPerson} per person and ${LIMITS.laterPerAccount} per account; past them the new one is refused.` },
  { name: "later_per_account", value: LIMITS.laterPerAccount, unit: "waiting",
    text: "Reminders waiting at the same time for the whole account, by default: adjustable by Technas for your account." },
  { name: "schedules", value: LIMITS.schedules, unit: "per bot", text: `bot.onSchedule: ${LIMITS.schedules} scheduled tasks per bot at most.` },
  { name: "schedule_gap", value: LIMITS.scheduleGapMinutes, unit: "minutes", text: `Two runs of one scheduled task are ${LIMITS.scheduleGapMinutes} minutes apart at least.` },
  { name: "schedule_sends", value: LIMITS.sendsPerRun, unit: "per run",
    text: `ctx.send in a scheduled task: ${LIMITS.sendsPerRun} people per run, one message each, only those whose 24 hours of WhatsApp are open.` },
  { name: "schedule_late", value: LIMITS.scheduleLateMinutes, unit: "minutes",
    text: "A run missed by more than this (Technas stopped) is not caught up: the next one plays." },
  { name: "callback_expires", value: [LIMITS.callbackMin, LIMITS.callbackMax], unit: "seconds", text: `ctx.callback({ expires }): ${LIMITS.callbackMin} seconds to 24 hours, whole seconds.` },
  { name: "callback_data", value: LIMITS.callbackDataBytes, unit: "bytes",
    text: `ctx.callback({ data }): ${LIMITS.callbackDataBytes.toLocaleString("en")} bytes of JSON at most, given back in result.data.` },
  { name: "callback_body", value: LIMITS.callbackBodyBytes / 1024, unit: "KB",
    text: `The JSON body a server sends to a return address: ${LIMITS.callbackBodyBytes / 1024} KB at most (413 above).` },
  { name: "callback_per_reply", value: LIMITS.callbackPerReply, unit: "per answer", text: `ctx.callback: ${LIMITS.callbackPerReply} calls in one answer at most.` },
  { name: "callback_per_person", value: LIMITS.callbackPerPerson, unit: "waiting",
    text: `Return addresses waiting at the same time: ${LIMITS.callbackPerPerson} per person and ${LIMITS.callbackPerAccount} per account; past them the new one is refused.` },
  { name: "callback_per_account", value: LIMITS.callbackPerAccount, unit: "waiting",
    text: "Return addresses waiting at the same time for the whole account, by default: adjustable by Technas for your account." },
  { name: "key", value: LIMITS.key, unit: "characters", text: `A key of ctx.later or ctx.callback: 1 to ${LIMITS.key} characters among A-Z a-z 0-9 _ . : -` },
  { name: "cancel_keys", value: LIMITS.cancelKeys, unit: "per answer", text: `ctx.cancel: ${LIMITS.cancelKeys} keys in one answer at most; ctx.cancel() cancels everything.` },
  { name: "hook_timeout", value: LIMITS.hooksTimeoutMax, unit: "seconds",
    text: `A bot that answers calls or steps in around the AI: a timeout of ${LIMITS.hooksTimeoutMax} seconds at most. Technas never waits longer.` },
  { name: "hook_reply", value: LIMITS.actions, unit: "per reply",
    text: `The reply of beforeReply, afterReply and onUnknown: 1 to ${LIMITS.actions} actions, texts, links, files and a hand-off. No choices in this version.` },
  { name: "deny_reason", value: LIMITS.denyLength, unit: "characters", text: `The reason of call.deny: ${LIMITS.denyLength} characters at most. The AI reads it.` },
  { name: "instructions", value: LIMITS.instructionsLength, unit: "characters",
    text: `bot.instructions: once per bot, 1 to ${n(LIMITS.instructionsLength)} characters, added after the rules of Technas, never in their place.` },
  { name: "media_sent", value: LIMITS.attachments, unit: "per reply",
    text: `Files sent: ${LIMITS.attachments} per reply (image, audio, video, document), each one by an https address of ${n(LIMITS.mediaUrlLength)} characters at most. `
      + "Each file is one message and counts among the actions of the reply." },
  { name: "media_caption", value: LIMITS.captionLength, unit: "characters",
    text: `The caption of an image, a video or a document: ${n(LIMITS.captionLength)} characters at most. An audio has none. The name of a document: ${LIMITS.mediaNameLength} characters at most.` },
  { name: "media_received", value: LIMITS.mediaBytes / MB, unit: "MB",
    text: `A file a person sends: ${LIMITS.mediaBytes / MB} MB at most (heavier: message.media is null and message.mediaRefused says "too_large"). `
      + `Its link lives ${LIMITS.mediaLinkMinutes} minutes; Technas keeps the file ${LIMITS.mediaKeptHours} hours, then erases it. Only a bot with onMedia, or built with { media: true }, receives files.` },
  { name: "handoff_silence", value: 2, unit: "hours",
    text: "After a hand-off the bot stays silent for the person for silence (2 hours by default, 0 to 24 h, Duration.ZERO: never), or until `technas handback <number>`; 20 of the messages written meanwhile are kept "
      + "and sent to your team. The duration may change: `technas handoffs` gives the real one." },
  { name: "handoff_emails", value: 30, unit: "per hour",
    text: `E-mails to your team: 30 an hour per account at most. The address of the team: one address, ${LIMITS.emailLength} characters at most.` },
  { name: "web_request", value: WEB.requestBytes / 1024, unit: "KB",
    text: `A web app (technas/web): ${WEB.requestBytes / 1024} KB received in the body of one request, ${WEB.responseBytes / 1024} KB answered, ${WEB.routes} routes and ${WEB.origins} origins `
      + `at most, a path of ${WEB.pathLength} characters at most. JSON only: no page, no cookie, no session. ${WEB.visitorRequestsPerMinute} requests a minute per visitor for now; `
      + "the requests of the web are counted apart from the messages of your bots: a busy site never silences WhatsApp." },
  { name: "quote", value: LIMITS.quoteLength, unit: "characters",
    text: `reply.quote: one message quoted per reply, by the first message of the reply; an id of ${LIMITS.quoteLength} characters at most.` },
];

export const GUIDE = Object.freeze({
  version: VERSION,
  summary: "Host the code of your bot at Technas: write it with objects (technas/bot), try it on your machine, deploy it with one command. "
    + "Open to every account. A web app (technas/web: a request comes in, JSON goes out) is hosted the same way: `technas init my_api --web`, and chapter 14.",
  steps: [
    { do: "Create the bot (never replaces a file). `technas init --more` writes the complete model, every case commented, with its tests, in mon_bot_exhaustif; `technas init my_menu --menu` a menu with a sub-menu and its tests; "
      + "`technas init` alone, on a terminal, asks", command: "technas init suivi_commande" },
    { do: "Write your logic in bot.mjs with Bot, Reply, bot.onMessage, bot.tool; the files people send with bot.onMedia; voice calls with Say, bot.onCallSpeech and bot.onCallKeys; "
      + "the steps around the AI with bot.beforeReply, bot.onToolCall, bot.afterReply, bot.onUnknown. The bot may be split over several files and folders: the whole folder travels. "
      + "Import your own files with a relative path and their extension: import { deliveryFees } from \"./boutique/livraison.mjs\"", command: null },
    { do: "Play it on your machine: no key, no deploy. One message with run (shown as a conversation; a file with --media, a quote with --reply-to, a place with "
      + "--location, a call with --call-speech or --call-keys, a step around the AI with --before-reply, --tool-call, --after-reply, --unknown), or a live conversation with `technas chat suivi_commande`",
      command: "technas run suivi_commande --message \"42\"" },
    { do: "Verify everything deploy verifies, without sending anything", command: "technas check suivi_commande" },
    { do: "Connect this machine, once: copy the line shown in the Console (Developers › Keys) and paste it. The code works once, for 30 seconds; the key of this machine is kept "
      + "in ~/.technas/credentials.json, readable by you alone (technas logout revokes it). In a CI, set the secret instead, and it always wins: export TECHNAS_SECRET=tps_test_…",
      command: "technas login 4821-7391-0264" },
    { do: "Put it in service, as a new version", command: "technas deploy suivi_commande" },
    { do: "Give a version to your team first, production not moving (then: technas promote suivi_commande --from internal)", command: "technas deploy suivi_commande --track internal" },
    { do: "Set the secrets the code reads with ctx.secret (the value on standard input, never an argument)", command: "technas secrets set suivi_commande CLE_API < cle.txt" },
    { do: "Run the version in service once, as the channel would", command: "technas invoke suivi_commande --message \"42\"" },
    { do: "Put the bot in a WhatsApp flow, in a step that waits for free text: replyWithFunction(\"suivi_commande\") (your code answers) "
      + "or aiWithFunctions(\"suivi_commande\") (the AI calls your tools)", command: null },
    { do: "Watch the last runs (--follow keeps watching)", command: "technas logs suivi_commande -n 20" },
    { do: "See the phone numbers your bot answers calls on", command: "technas phone" },
    { do: "Go back when a version misbehaves; see who is with your team after a hand-off with `technas handoffs`, and give a conversation back to the bot "
      + "with `technas handback <number>`", command: "technas rollback suivi_commande" },
  ],
  example: `import { Bot, Choice, Language, Reply, Timezone, t } from "technas/bot";

const Pick = Object.freeze({ Yes: "oui", No: "non" });      // a name used twice gets a constant
const Tool = Object.freeze({ OrderState: "etat_commande" });

// "suivi_commande" is the name of the bot on your account (technas deploy, a flow): people never see it.
const bot = new Bot("suivi_commande", {
  fallback: "Un conseiller vous répond dans un instant.",   // what the person receives if this code fails
  timeout: 3,                                               // seconds for one answer: 1 to 30 (6 with a tool)
  timezone: Timezone.AFRICA_LOME,                            // a city: it follows daylight saving time
  language: Language.FR,
});

bot.onMessage((message, ctx) => {
  if (!/^\\d+$/.test(message.text)) return Reply.text("Bonjour ! Écrivez votre numéro de commande.");
  ctx.state.order = message.text;                           // remembered for the next message
  return Reply.text(\`Commande \${message.text} : en préparation.\`)
    .text("Elle part demain.")                              // same WhatsApp message, after a blank line
    .link("Suivre ma commande", { button: "Ouvrir", url: \`https://example.com/c/\${message.text}\` })
    .choices("On vous la livre ?", new Choice(Pick.Yes, "Oui"), new Choice(Pick.No, "Non"));
});

bot.onChoice(Pick.Yes, (message, ctx) => Reply.text(\`C'est noté pour la commande \${ctx.state.order}.\`));

bot.tool(Tool.OrderState, {
  description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro de la commande") },
}, ({ numero }, ctx) => ({ numero, etat: "en préparation" }));

export const handle = bot.handle;      // Technas calls handle(event, ctx): keep this line
`,
  commands: COMMANDS,
  exit_codes: { 0: "it worked", 1: "an error (error: <code>: <message>, one defect per line, then what to do)", 2: "a wrong command line" },
  classes: CLASSES,
  exceptions: [
    { name: "BotError", summary: "The bot is written wrong, or received something it cannot answer." },
    { name: "ReplyError", summary: "A reply breaks a limit of WhatsApp or of Technas. Thrown where the reply is built." },
    { name: "ToolError", summary: "A tool is declared wrong (thrown when the file loads), or called with wrong arguments." },
    { name: "StateError", summary: "`ctx.state` cannot be kept: not plain data, or more than 4,096 bytes." },
    { name: "ProfileError", summary: "`ctx.profile` cannot be kept: not JSON, more than 4,096 bytes (the message gives the size and the limit), or a key named get or clear. "
      + "`code`: \"invalid_profile\"." },
    { name: "ProofError", summary: "`ctx.preuves.publier` refused: no explicit consent, a card that has no public page, or more than 2 pages in one answer." },
    { name: "DatabaseError", summary: "`ctx.db` refused or could not do something (from `technas/db`). `QueryError`: a query, a document or a change written wrong, "
      + "refused before any call. `DocumentTooLarge`: more than 32 KB. `LimitReached`, `QuotaExceeded`: a limit of the bot or of the account. "
      + "`DatabaseUnavailable`: try again. `DatabaseNotAvailable`: the run has no database (deploy the bot again, or it is not opened to the account)." },
    { name: "CreditsError", summary: "`technas/credits` was declared or called with something that cannot work: an unknown activity, a pack without a price, a payment asked "
      + "without a customer. The message says what to write." },
    { name: "FileError", summary: "`ctx.media.put` refused or could not keep a file (from `technas/files`). `FileTooLarge`: more than 5 MB. `UnsupportedFileType`: not a "
      + "FileType, or the bytes are something else. `FileQuotaExceeded`: the files of the day are used. `NoCreditsForFile`: no AI credits, nothing was kept. "
      + "`FilesUnavailable`: try again. `FilesNotAvailable`: outside a hosted turn, or a bot to deploy again." },
    { name: "SettingError", summary: "A setting declared wrong (thrown when the file loads), or a test given a setting the bot does not declare or a value it does not allow." },
    { name: "MissingSecret", summary: "The code read a secret that is not set. `command` is what to run to set it." },
    { name: "MediaError", summary: "A file a person sent cannot be read. `code`: \"media_expired\" (its link lived its 15 minutes: download it as soon as the message arrives) "
      + "or \"media_unavailable\"." },
  ],
  tool_parameters: {
    types: { "t.string()": "string", "t.integer()": "integer", "t.number()": "number", "t.boolean()": "boolean", ".optional() / .default(v)": "not required",
      "t.enum([…])": "one of these values" },
    rule: "The first argument of bot.tool is the name of the tool; `description` is what the AI reads to choose it; each key of `params` is a parameter, "
      + "built with t and described by its text; .optional() or .default(value) makes it optional; the function receives (args, ctx).",
  },
  flow: [
    { want: "Your code answers the message", node: "replyWithFunction(bot)  // or the name", action: { type: "ia", fonction: "suivi_commande" },
      note: "No model is called, no AI credit is spent." },
    { want: "The AI answers and calls your tools", node: "aiWithFunctions(bot)  // or names", action: { type: "ia", fonctions: ["suivi_commande"] },
      note: "The model sees each tool as fn__<tool>, e.g. fn__etat_commande." },
  ],
  calls: {
    summary: "The same bot answers voice calls on WhatsApp. A person calls the number; the voice says what your code returns, turn by turn; "
      + "ctx.state is the same memory as the written messages of this person.",
    honest: [
      "Voice calls are opened account by account by Technas: until yours is open, no call reaches your code. Everything below already runs with "
        + "`technas run` and `technas invoke`.",
      "The voice is a model that says what your code returns. It may rephrase a word: do not count on a word-for-word reading.",
      "A call is not transferred to a phone. say.handoff() says the sentence, ends the call and tells your team, as a written hand-off does: "
        + "the bot then stays silent for the written messages of this person for silence (2 hours by default), or until `technas handback <number>`. Calls are still answered meanwhile.",
      "Silence is not an event during the call. A long silence ends the call, and onCallEnd receives it with the reason \"silence\".",
      "A call on a real phone number reaches the same four handlers: call.channel is Channel.PHONE (Channel.WHATSAPP for a WhatsApp call, "
        + "Channel.TECHNAS_CHAT for a call in Technas Chat). Nothing is declared in new Bot(name, { channels: [...] }). There, call.sender is the "
        + "number of the caller, digits only, or tel-anonyme-… when the number is hidden; nothing can be written to the person during the call "
        + "(no text, link or file); Technas itself says that an automatic assistant is speaking, after your greeting. t.phone.numbers.list() and "
        + "`technas phone` give the numbers of the account (Technas gives a number to an account for now). Try it: "
        + "bot.testCallStart({ channel: Channel.PHONE }).",
    ],
    example: `import { Bot, Reply, Say } from "technas/bot";

const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un." });

bot.onCallStart((call, ctx) => new Say("Bonjour, ici la boutique. Je vous écoute."));

bot.onCallSpeech((turn, ctx) => {
  const said = turn.text.toLowerCase();
  if (said.includes("conseiller")) return new Say("Je préviens l'équipe, on vous rappelle.").handoff();
  if (said.includes("au revoir")) return new Say("Merci, à bientôt.").hangup();
  return new Say("Votre commande part demain.")
    .text("Le suivi de votre commande :")
    .link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" });
});

bot.onCallEnd((call, ctx) => Reply.text(\`Merci pour votre appel (\${call.duration} s).\`));

export const handle = bot.handle;
`,
    handlers: [
      { method: "onCallStart", receives: "CallStart", returns: "Say or string: the greeting, 3 to 400 characters", try: "technas run . --call-start" },
      { method: "onCallSpeech", receives: "CallTurn", returns: "Say or string, on every path; .text/.link send WhatsApp messages, .hangup()/.handoff() end the call",
        try: "technas run . --call-speech \"Où est ma commande ?\"" },
      { method: "onCallKeys", receives: "CallKeys", returns: "Say or string, on every path, as for onCallSpeech: the keys the caller pressed (turn.keys, turn.end, turn.digits)",
        try: "technas run . --call-keys 1234" },
      { method: "onCallVideo", receives: "CallVideo", returns: "nothing (the usual case), a Say or a string, or new Say(…).hangup(): an image of the camera, in a video call only",
        try: "technas run . --call-video face.jpg --video-at 12.5" },
      { method: "onCallCamera", receives: "CallCamera", returns: "nothing, a Say or a string, or new Say(…).hangup(): the caller turned the camera off (camera.on false) or back on",
        try: "technas run . --call-camera off --camera-at 12.5" },
      { method: "onCallMicrophone", receives: "CallMicrophone", returns: "nothing, a Say or a string, or new Say(…).hangup(): the caller muted the microphone (microphone.on false) or opened it again, in any call, audio or video",
        try: "technas run . --call-microphone off --microphone-at 12.5" },
      { method: "onCallInterrupted", receives: "CallInterrupted", returns: "nothing (the usual case), a Say or a string, or new Say(…).hangup(): the caller cut the assistant off, by speaking over it or with a key",
        try: "technas run . --call-interrupted --interrupted-at 12.5" },
      { method: "onCallStream", receives: "CallStreamChange", returns: "nothing, a Say or a string, or new Say(…).hangup(): your server connected to the live stream, left it, another client was refused, or a person stopped it (change.stream.close() ends the stream)",
        try: "technas run . --call-stream-state stopped" },
      { method: "onCallEnd", receives: "CallEnd", returns: "Reply or string (3 texts and links at most), or nothing", try: "technas run . --call-end --reason silence" },
    ],
    rules: [
      "onCallStart, onCallKeys, onCallVideo, onCallCamera, onCallMicrophone, onCallInterrupted, onCallStream or onCallEnd without onCallSpeech is refused: nobody would answer the caller (with calls: Calls.AI, onCallKeys goes alone: our AI answers the words).",
      `Keys are asked for only when the bot has onCallKeys. They end on #, after ${LIMITS.callKeysSilence} seconds without a key, or at ${LIMITS.callKeys} keys; the # that ends them is not in turn.keys. `
        + "A key may be a code: never write turn.keys in the journal.",
      "Without onCallStart, the voice says the greeting of Technas.",
      "One bot per account answers the calls.",
      "The timeout of the bot is 6 seconds at most.",
    ],
    canvas: {
      summary: "The canvas: the bot describes the screen of a video call in typed objects and Technas draws it. new Say(\"…\").show(canvas) in place of an address. "
        + "No picture to make, no font, no server: a Canvas holds Text, Box, Circle, Image, Clock and Bar. A clock and a bar MOVE by themselves, second after second, "
        + "with nothing sent again.",
      status: "Needs bot.callShow(), like an image. Not open on every Technas yet.",
      example: CANVAS_BOT,
      own: CANVAS_OWN,
      rules: [
        "import { Canvas, Text, Box, Circle, Image, Clock, Bar, Align, Weight, Fit, ClockFormat, Shown } from \"technas/canvas\". Objects and constants only: a plain object "
          + "in the list, an unknown option or a free string is refused with what to write (ReplyError). An object is checked when it is built, a position when its Canvas is built.",
        `new Canvas({ width, height, background: "#000000", items: […] }): ${CANVAS.MAX_CANVAS_SIDE} × ${CANVAS.MAX_CANVAS_SIDE} by default, each side even, from `
          + `${CANVAS.MIN_CANVAS_SIDE} to ${CANVAS.MAX_CANVAS_SIDE}. The objects are drawn in the order of the list, the last one on top. At least ${CANVAS.MIN_CANVAS_ITEMS} object (for a plain screen, one Box of the size of the canvas), ${CANVAS.MAX_CANVAS_ITEMS} objects at most, `
          + `${CANVAS.MAX_CANVAS_IMAGES} images, ${CANVAS.MAX_CANVAS_MOVING} clocks and bars, ${CANVAS.MAX_CANVAS_BYTES} bytes once written. x and y are whole numbers of points `
          + "from the top left corner; a color is \"#RRGGBB\".",
        `new Text(text, { x, y, size: 32, color: "#FFFFFF", weight: Weight.SEMIBOLD, align: Align.LEFT, width, maxLines: 1, minSize }): ${CANVAS.MAX_CANVAS_TEXT} signs at most. `
          + "A text that may be long takes width (its room), maxLines and minSize: Technas wraps it, shrinks it down to minSize, then cuts it with an ellipsis. Never place two "
          + "texts side by side by guessing where the first one ends: give each its width, or anchor one LEFT and the other RIGHT. align says which point x is: the left edge, "
          + "the center or the right edge of the text.",
        "new Box({ x, y, width, height, color, radius: 0 }), new Circle({ x, y, radius, color }) with x and y its center and a radius from 1 to 360, "
          + "new Image(url, { x, y, width, height, fit: Fit.CONTAIN, radius: 0 }) with the same address rules as .show(url).",
        "Clock.remaining(seconds, { x, y, … }) counts down from seconds (1 to 3600) and stops at zero; Clock.elapsed({ start: 0, x, y, … }) counts up from start. "
          + "format: ClockFormat.MINUTES writes 00:05, ClockFormat.SECONDS writes 5 s (Technas draws the unit next to the number), ClockFormat.NUMBER writes 5 alone. "
          + "Put the label in its own Text, never in the clock.",
        "Bar.remaining(seconds, { x, y, width, height, color, track, radius: 0, elapsed: 0 }) empties in seconds; Bar.elapsed(…) fills. "
          + "alertBelow: 7, alertColor: \"#F26D5B\" (both, or neither), on a clock or a bar: the color changes under 7 seconds.",
        "The clocks and bars start when Technas shows the canvas. new Say(\"…\").show(canvas, { seconds: n }) takes the whole canvas away after n seconds, like an image; "
          + ".show(null) too.",
        "new ExamQuestion({ number, total, text, choices: [2 to 4 answers], shown: Shown.TEXT, seconds, elapsed, picture, writeChoices: false, style: new ExamStyle(), "
          + "labels: ExamLabels.FRENCH }) and new ExamPanel(title, lines) are screens already laid out: give one to .show(…). seconds: the time to answer (a clock in seconds "
          + "under « Il reste » and a bar, in alert under 7 s), left out for none. elapsed: the seconds since the start of the exam (a clock that goes on), left out for none.",
        "Shown.TEXT writes the question and each answer next to its key. Shown.LISTEN writes NOTHING of the question nor of the answers, only the keys: the voice says them. "
          + "Shown.PICTURE shows picture (an https address or an Image) and the keys, and the answers under it with writeChoices: true.",
        "ExamLabels.FRENCH or ExamLabels.ENGLISH, or new ExamLabels({ number: \"Question {number} / {total}\" }) for your own words; "
          + "new ExamStyle({ background, card, ink, soft, accent, alert }) for your colors. .canvas() gives the Canvas of a template: read its items, add yours, build a new Canvas.",
        "Try it: (await bot.testCallSpeech(\"…\", { canShow: true })).say.shown.canvas is the Canvas; the wire carries montrer: { canevas: {…} }, never with url. "
          + "A bot that imports technas/canvas carries the module in its archive.",
      ],
      classes: [
        { name: "Canvas", constructor: "new Canvas({ width: 720, height: 720, background: \"#000000\", items: [] })" },
        { name: "Text", constructor: "new Text(text, { x, y, size: 32, color: \"#FFFFFF\", weight: Weight.SEMIBOLD, align: Align.LEFT, width, maxLines: 1, minSize })" },
        { name: "Box", constructor: "new Box({ x, y, width, height, color, radius: 0 })" },
        { name: "Circle", constructor: "new Circle({ x, y, radius, color })" },
        { name: "Image", constructor: "new Image(url, { x, y, width, height, fit: Fit.CONTAIN, radius: 0 })" },
        { name: "Clock", constructor: "Clock.remaining(seconds, { x, y, size: 32, color: \"#FFFFFF\", weight: Weight.SEMIBOLD, align: Align.LEFT, format: ClockFormat.MINUTES, "
          + "alertBelow, alertColor }) or Clock.elapsed({ start: 0, x, y, …the same })" },
        { name: "Bar", constructor: "Bar.remaining(seconds, { x, y, width, height, color, track, radius: 0, elapsed: 0, alertBelow, alertColor }) or Bar.elapsed(seconds, { …the same })" },
        ...["Align", "Weight", "Fit", "ClockFormat", "Shown"].map((name) => ({ name, constructor: Object.getOwnPropertyNames(CANVAS[name]).filter((key) => /^[A-Z0-9_]+$/.test(key)).map((key) => `${name}.${key}`).join(", ") })),
        { name: "ExamQuestion", constructor: "new ExamQuestion({ number, total, text, choices, shown: Shown.TEXT, seconds, elapsed, picture, writeChoices: false, "
          + "style: new ExamStyle(), labels: ExamLabels.FRENCH })" },
        { name: "ExamPanel", constructor: "new ExamPanel(title, lines = [], { style: new ExamStyle() })" },
        { name: "ExamStyle", constructor: "new ExamStyle({ background: \"#0F1B2D\", card: \"#1B2B45\", ink: \"#FFFFFF\", soft: \"#9FB3CC\", accent: \"#F2B441\", alert: \"#F26D5B\" })" },
        { name: "ExamLabels", constructor: "new ExamLabels({ number, since, remaining, answer, listen, once }), ExamLabels.FRENCH, ExamLabels.ENGLISH" },
      ],
    },
    show: {
      summary: "bot.callShow() lets the bot show an image in the video of a call, with what it answers: new Say(\"…\").show(url). No server and no stream: Technas fetches the "
        + "image and shows it in place of the face of the assistant. A quiz that shows its question, a shop that shows a product.",
      status: "Not open on every Technas yet: where it is not, a bot that declares it is refused at deploy.",
      example: SHOW_BOT,
      manifest: { evenements: ["call.speech", "call.show"] },
      rules: [
        "bot.callShow(), once. Technas then says canShow in each event of a call (call.canShow, turn.canShow, entry.canShow, and on an image, the camera, the microphone, "
          + "an interruption, a reminder played in the call): true in a video call on Technas Chat, false in an audio call, on WhatsApp and on a phone number.",
        "new Say(\"…\").show(url) on any answer of a call but bot.onCallEnd: the image takes the place of the face of the assistant and STAYS until another .show(url) "
          + "replaces it, .show(null) takes it away, or the call ends. Say.show(url) alone shows the image and says nothing.",
        `.show(url, { seconds: n }), a whole number from ${LIMITS.showSecondsMin} to ${LIMITS.showSecondsMax}: the image goes away by itself after n seconds and the face comes back. `
          + "A new .show before that cancels the count. There is no pile: to bring an image back, show it again.",
        "url: a public https:// address, a domain name, port 443 (JPEG, PNG, WebP or GIF, 10 MB at most). The link ctx.media.put returns works. Technas fetches it (no "
          + "redirect is followed), resizes it and shows it a moment after the sentence starts; an address it cannot read shows nothing, the call goes on, and the log of the "
          + "bot says so. The address is never written in a log.",
        "Where canShow is false, .show(…) is ignored, without an error: the log of the bot says so. Test canShow to say the same thing in words, or to send the image by "
          + "message instead.",
        "A bot whose server also sends images (bot.callStream({ sendVideo: true })): the images of the server come first while they arrive, the image shown comes back when "
          + "they stop.",
        "Try it: (await bot.testCallSpeech(\"…\", { canShow: true })).say.shown is the Show (url, seconds), false after .show(null), null when the answer changes nothing; "
          + "technas run my_bot --call-speech \"…\" --can-show; the wire carries montrer.",
      ],
    },
    stream: {
      summary: "The live stream of a call, read by your server. bot.callStream({ audio: true, video: false, fps: 5 }) asks for the sound of the caller and, in a video call, "
        + "the images of the camera, as bytes, while the call is on: a server of yours that transcribes, scores or records what is said.",
      status: "Not open on every Technas yet: where it is not, the deploy of a bot that declares a stream is refused.",
      example: STREAM_BOT,
      reader: STREAM_READER,
      sender: STREAM_SENDER,
      manifest: { evenements: ["call.start", "call.speech", "call.stream"], flux: { audio: true, video: true, images_par_s: 5 } },
      rules: [
        `bot.callStream({ audio: true, video: false, fps: 5, announce, sendAudio: false, sendVideo: false, interruptible: true }): at least one of audio, video, sendAudio and sendVideo; fps, the images a second, ${LIMITS.callStreamFpsMin} to ${LIMITS.callStreamFpsMax}. `
          + "Called once. Needs onCallStart, and onCallSpeech or calls: Calls.AI.",
        "The caller is always told, by Technas: when your server really connects, a short sound, then a sentence of Technas, in the language of the call, says that the call is "
          + "sent live to an outside service used by your bot. No byte leaves before the end of that sentence, nothing is said for a stream nobody reads, and another sound says when your "
          + `server leaves. announce (${LIMITS.callStreamAnnounceMin} to ${LIMITS.callStreamAnnounceMax} characters) is ADDED after that sentence and never replaces it: the announcement is not optional, `
          + "an empty announce is refused. If it cannot be said, nothing is streamed. In Technas Chat, a red band with a button that stops the stream stays on the screen of everyone in the call.",
        "bot.onCallStart receives call.stream (null for a bot without bot.callStream): url, secret, audio, video, fps. video is true only in a video call on Technas Chat whose "
          + "caller agreed that the bot sees the camera.",
        "Your code gives url and secret to YOUR server, in the body of a request. The secret opens the stream: it goes in the header Authorization: Bearer of the WebSocket, "
          + "never in an address. console.log, JSON.stringify and ctx.log write it ***; never log it yourself.",
        "On your server (never in the hosted bot): import { connect } from \"technas/stream\"; for await (const frame of connect(url, secret)) yields the frames until the call "
          + "ends: frame.type is \"audio\" (frame.pcm: 16-bit PCM, little-endian, mono, 16,000 Hz, 20 ms), \"video\" (frame.jpeg: one whole JPEG), \"camera\" (frame.on), \"microphone\" (frame.on) or \"interrupted\" (the caller cut the assistant off); "
          + "frame.atMs is the milliseconds since the call started. No dependency. StreamRefused: unknown or finished stream, wrong secret.",
        "One client per call: the first one that shows the secret keeps the place; any other is refused (StreamTaken), even after the first left. After a cut, call "
          + "connect(url, secret) again from the same process: the module shows the resume token it received, and the caller is not told twice. From another process: "
          + "connect(url, secret, { resume: stream.resumeToken }); the token is a secret, never log it.",
        "A person of the call can stop the stream, and so can your bot: the loop ends without an error, stream.stopped is true (stream.stoppedBy: \"person\" or \"bot\"), and "
          + "connecting again throws StreamStopped: do not try again in this call.",
        "bot.onCallStream((change, ctx) => …) tells your code: change.state (CallStreamState.CONNECTED, DISCONNECTED, REFUSED, STOPPED), change.reason (CallStreamEnd), change.duration, "
          + "change.resumed. change.stream.close(), like call.stream.close() and turn.stream.close(), ends the stream. REFUSED means that another client has the secret: if it is not "
          + "yours, end the stream. Try it: await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 }), technas run my_bot --call-stream-state stopped.",
        "A reader too slow loses frames, the images first. "
          + "Nothing is kept for a reader that connects late.",
        "On a real call: call.stream can be null even for a bot that declares a stream; the sound starts after the announcement, so its "
          + "first instant is above 0; a Camera frame says the current state, said again to each new reader; a Microphone frame does the same for the "
          + "microphone of the caller, and while it is muted no sound is sent at all (no audio frame until a microphone frame with on true): that silence is the "
          + "caller's, not a broken stream; StreamRefused means no "
          + "stream for this call, never retry it in a loop.",
        "The sound and the images show a person: never log them, keep them no longer than you need.",
        "Try it without a call: technas run my_bot --call-stream serves the same stream on this machine and plays onCallStart with it; "
          + "in a test, const played = await replay({ video: true, seconds: 2 }) of technas/stream (played.url, played.secret, await played.close()).",
        "Your server may also SEND into the call, on the same connection. sendAudio: true: its sound is played as the voice of the assistant. sendVideo: true: its images "
          + "are shown as the video of the assistant, in a video call on Technas Chat only. call.stream.send (.audio, .video) says what Technas grants for each call, "
          + "stream.format.send says it again on the connection (null for what is not taken); both are false when the event says nothing.",
        "audio is true when you leave it out, with sendAudio too: the bot then listens and the caller hears the announcement. A bot whose server only talks writes "
          + "audio: false in full: bot.callStream({ audio: false, sendAudio: true }). Nothing is listened to, nothing is announced, and call.stream is null on a call "
          + "where nothing is granted.",
        "await stream.sendAudio(pcm): 16-bit signed PCM, little-endian, mono, 16,000 Hz, 640 bytes (20 ms) at least, an even number of bytes, as long as you like. A longer "
          + "buffer is cut for you in frames of 20 ms and sent at the pace of a call, one second ahead at most: Technas drops, without a word, what comes faster than "
          + "1.5 times the pace of a call with 3 seconds ahead. One sendAudio at a time.",
        "await stream.sendVideo(jpeg): one whole JPEG (it starts with FF D8), 300,000 bytes at most, 15 a second at most; Technas brings it down to 640 pixels. Two seconds "
          + "without an image and the face of the assistant comes back.",
        "await stream.flush(): drop the sound sent and not played yet. It stops a sendAudio in progress, and takes with it the sound that waits "
          + "at Technas: sound sent right before a flush may never be played. When the caller cuts in, Technas drops it by itself (see the interrupted frame).",
        "When the caller cuts the assistant off, by speaking over it or with a key (its voice, a sentence of the bot, or the sound your server sends), your reader receives "
          + "an interrupted frame (frame.type is \"interrupted\", frame.atMs), whether the stream carries the sound of the caller or not, and never during the announcement. "
          + "It is a moment, not a state: it is not said again to a reader that connects later. Technas has then dropped the sound your server sent that was not played yet: "
          + "stop sending the rest of that sentence, or it is played after the cut. In a test, replay({ interruptedAt: 2 }) plays one at 2 s, "
          + "replay({ interruptedAt: [1, 2.5] }) several.",
        "bot.callStream({ sendAudio: true, interruptible: false }): the caller speaking does NOT drop the sound your server sent, which keeps playing; the interrupted frame "
          + "still comes, and stream.flush() still drops the sound when your server decides. Refused without sendAudio: true. The manifest then carries "
          + "flux.entrant.coupure: false; it carries nothing more when interruptible is true or left out.",
        "What is refused is refused on your server, before anything is sent, with a StreamError: not_granted (this stream does not take it for this call), invalid_frame "
          + "(half a sample, less than 20 ms, not a JPEG, an image too big), closed.",
        "What you cannot count on when you send. The very first frames can be lost: nothing is kept before the voice of the call is there, nor while your own "
          + "connection comes back after a cut. Sound sent while the assistant says something else waits for the end of its sentence, 3 seconds at most. The sound stops when the caller cuts in "
          + "(unless interruptible: false). Of all this Technas tells your server one thing only: the cut, with the interrupted frame.",
        "Try what you send without a call: for a bot that declares sendAudio or sendVideo, technas run my_bot --call-stream takes what your server sends with the bounds of "
          + "Technas, plays none of it and counts it (received: seconds of sound, images, flushes, ignored, sent too fast); in a test, "
          + "replay({ sendAudio: true, sendVideo: true }) and played.receivedAudioFrames, played.receivedImages, played.receivedFlushes, played.receivedIgnored, "
          + "played.receivedDropped.",
      ],
      frame: "The first message is one text, the format: {\"v\": 1, \"audio\": {\"format\": \"s16le\", \"rate\": 16000, \"channels\": 1, \"frame_ms\": 20}, \"video\": {\"format\": \"jpeg\", \"fps\": 5} or null, \"resume\": \"…\"} (resume: what lets the same reader come back after a cut, a secret). "
        + "Then only binary frames: byte 0, the type (1 sound, 2 image, 3 camera, 5 the microphone of the caller open (1) or muted (0), 6 the caller cut the assistant off (no payload), 0 end of the call); bytes 1 to 4, the milliseconds since the call started (4 bytes, unsigned, big-endian); "
        + "then the payload. decode(bytes) of technas/stream reads one. What your server sends has the same shape: 1 the sound, 2 an image, 4 a flush (no payload).",
    },
    modes: {
      summary: "Two ways to answer the phone. new Bot(name, { calls: Calls.CODE }), or nothing: your code answers each turn, with bot.onCallSpeech. "
        + "new Bot(name, { calls: Calls.AI }): our AI leads the call with the tools of the bot (bot.tool) and its instructions (bot.instructions).",
      choose: [
        { mode: "Calls.CODE", when: "every sentence must be yours: a script, a menu, a fixed path" },
        { mode: "Calls.AI", when: "the caller asks freely and the answer is in your tools: an order, a price, a slot" },
      ],
      example: `import { Bot, Calls, t } from "technas/bot";

const bot = new Bot("accueil", { calls: Calls.AI, timeout: 5 });

bot.instructions("Vouvoie toujours. Ne promets jamais une date de livraison.");
bot.tool("etat_commande", {
  description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro de la commande") },
}, async ({ numero }, ctx) => ({ numero, etat: "expédiée" }));

export const handle = bot.handle;
`,
      rules: [
        "The tools are declared once, for writing and for voice: the same bot.tool, called with the same checked arguments.",
        "The same guard runs: bot.onToolCall decides before each tool call. During a call, call.text is what the caller said.",
        "bot.instructions are ADDED to the instructions of Technas for the voice, as in writing. They never replace them.",
        "A link a tool returns leaves on WhatsApp during the call.",
        "Our AI hands the caller to your team by itself when it cannot help.",
        "bot.onCallStart (your greeting) and bot.onCallEnd stay possible. bot.onCallSpeech is refused with Calls.AI: nobody would call it.",
        "A call is counted on the AI balance of your account, as writing is, within the same daily limit. When the AI is off, or the balance is empty, "
          + "the voice says the fallback of the bot and hangs up, and your team is told as for a failure.",
        "bot.onCallKeys stays possible: your code answers the keys the caller presses, and our AI says your sentence.",
        "bot.onCallVideo stays possible too: in a video call your code sees the images of the camera.",
        "bot.onCallCamera too: your code is told when the caller turns the camera off or back on.",
        "bot.onCallMicrophone too: your code is told when the caller mutes the microphone or opens it again.",
        "bot.onCallInterrupted too: your code is told when the caller cuts our AI off.",
        "bot.onCallStream too: your code is told what becomes of the live stream of the call.",
        "8 tools at most, the same as in writing (our hand-off to your team comes on top), at least one tool or instructions, 6 seconds per tool, "
          + "40 tool calls per call, keys pressed included (past it, our AI answers with what it has).",
        "On your machine a tool is played with `technas run . --tool NAME --arg KEY=VALUE`, or bot.testTool(name, args). The voice itself is not simulated.",
        "`technas check` and `technas deploy` say who answers, in the row `calls`.",
      ],
    },
    fallbacks: [
      { when: "onCallStart crashes, is too slow or answers wrong", then: "the voice says the greeting of Technas (\"Bonjour, je vous écoute.\", or in English by the country of the number)" },
      { when: "onCallSpeech or onCallKeys crashes, is too slow or answers wrong", then: "the voice says the fallback of the bot and the call goes on" },
      { when: "onCallSpeech or onCallKeys fails twice in a row", then: "the voice says the fallback and hangs up; onCallEnd receives the reason \"error\"" },
      { when: "onCallEnd crashes, is too slow or answers wrong", then: "nothing is sent: the call is already over" },
    ],
  },
  ai_hooks: {
    summary: "Step in around the Technas AI of a flow, without replacing it: answer before it, guard its tool calls, read its answer again, take over "
      + "when it does not know. They play on the AI step that lists your bot: aiWithFunctions(bot). The bot that steps in is the first of the list that "
      + "declares one of these handlers; it needs no tool of its own.",
    honest: [
      "bot.instructions ADDS your instructions after the rules of Technas. It never replaces them. The rules of Technas are not shown and cannot be changed.",
      "Your instructions are kept secret like ours: an answer that repeats them is held back.",
      "Each step is one run of your bot: it counts in the call limits of the account (60 a minute, 2,000 a day). No step spends AI credit by itself, "
        + "and a reply from beforeReply saves the AI call.",
      "No choices (buttons) in the reply of a step in this version: texts, links and a hand-off.",
    ],
    example: `import { Bot, Reply } from "technas/bot";

const Tool = Object.freeze({ Refund: "rembourser" });      // a name of yours gets a constant
const bot = new Bot("boutique", { fallback: "Un instant, je vous passe quelqu'un." });

bot.instructions("Vouvoie toujours. Ne parle jamais de la concurrence.");

bot.beforeReply((message, ctx) => {                       // nothing returned: the AI answers
  if (message.text.trim().toLowerCase() === "horaires") return Reply.text("Ouvert de 8 h à 18 h.");
});

bot.onToolCall((call, ctx) => {
  if (call.tool === Tool.Refund && call.arguments.montant > 100) {
    return call.deny("Un remboursement de plus de 100 est fait par une personne.");
  }
  return call.allow();                                    // or call.replace({ montant: 50 })
});

bot.afterReply((reply, ctx) => \`\${reply.text}\\n\\nBoutique Awa\`);     // nothing returned: unchanged

bot.onUnknown((message, ctx) => Reply.text("Je note votre question.").handoff("Un conseiller vous écrit."));

export const handle = bot.handle;
`,
    handlers: [
      { method: "beforeReply", receives: "Message", returns: "Reply or string: the bot answers, the AI is not called. Nothing: the AI answers", try: "technas run . --before-reply \"horaires\"" },
      { method: "onToolCall", receives: "ToolCall", returns: "call.allow(), call.deny(reason) or call.replace({ … }). Nothing: allowed",
        try: "technas run . --tool-call rembourser --arg montant=150" },
      { method: "afterReply", receives: "AiReply", returns: "Reply or string: sent in place of the answer. Nothing: unchanged",
        try: "technas run . --after-reply \"Votre commande part demain.\" --message \"Où est ma commande ?\"" },
      { method: "onUnknown", receives: "Message (with .reason)", returns: "Reply or string: the bot takes over. Nothing: the handoff of Technas is sent",
        try: "technas run . --unknown \"Vous livrez sur Mars ?\"" },
      { method: "instructions", receives: "a text, 1 to 2,000 characters", returns: "added after the rules of Technas", try: "technas check ." },
    ],
    fallbacks: [
      { when: "beforeReply crashes, is too slow or answers wrong", then: "the AI answers" },
      { when: "afterReply crashes, is too slow or answers wrong", then: "the answer of the AI leaves as it is" },
      { when: "onUnknown crashes, is too slow or answers wrong", then: "the handoff of Technas is sent" },
      { when: "onToolCall crashes, is too slow or answers wrong", then: "the tool is NOT called, and the AI is told the service does not answer: a guard that falls lets nothing through" },
    ],
  },
  media: {
    summary: "The bot reads the files people send (a photo, a voice note, a video, a document, a sticker), sends files back, answers one message in particular, "
      + "and reads a place a person shares. Every message says where it comes from: message.channel.",
    honest: [
      "Files reach a bot only when it asks for them: it has bot.onMedia, or it is built with { media: true } (the file is then in message.media, in onMessage). "
        + "For any other bot nothing changes, and Technas keeps no file.",
      "A received file is kept 24 hours by Technas, then erased; its link (media.url) lives 15 minutes. Download it as soon as the message arrives, and keep "
        + "what you need in your own storage. These two durations may change.",
      "A received file weighs 16 MB at most. A heavier one does not come: message.media is null and message.mediaRefused is MediaRefused.TOO_LARGE.",
      "A bot sends a file by its https address: Technas sends what the address gives. A file made by the code itself (bytes) cannot be sent in this version: put it online first.",
      "A sticker is received, never sent. An audio has no caption.",
      "A bot answers on WhatsApp. Instagram and Messenger: new Bot(name, { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] }), and nothing else changes: "
        + "the same bot.onMessage, bot.onMedia and bot.onChoice, the same Reply. Technas opens these two channels account by account: until then, technas deploy refuses "
        + "instagram.message in evenements. message.channel says where the person wrote; message.sender is then an id (instagram-…, messenger-…), never a phone number, "
        + "and message.country is null.",
      "Technas Chat: Channel.TECHNAS_CHAT in channels, same code. message.sender is the account of the person (tc- then a UUID), never a phone number; message.country is null. "
        + "No 24-hour window, no bot.onStatus, no calls. Groups there: bot.groupChats() once, then message.group (a GroupChat: id, name, size, addressed) says where a message was written; the bot receives only what names it (Addressed.MENTION), answers one of its messages (Addressed.REPLY) or taps one of its buttons (Addressed.CHOICE); null in private. (await bot.testMessage(\"menu\", { channel: Channel.TECHNAS_CHAT })).fallbacks and technas run . --message menu --channel technas_chat.",
      "In a group of Technas Chat: reply.privately({ notice }) sends the reply to the person who just wrote, in private, and to nobody else (the code says where, never who; "
        + "notice is the sentence left in the group; what is chained after it goes to the group; nothing changes outside a group). reply.onlyToSender() (0.79.0) shows it IN the group to that person only, nobody else receives it (it leaves in private when message.group.canShowToSender is not true). message.group.senderIsAdmin and "
        + "message.group.canReachPrivately are said by Technas. Reply.closeGroup() and Reply.openGroup() work in an admin's turn. { silent: true } on .choices: a tap writes "
        + "nothing in the group. reply.keep(new Handle(\"question-3\")) then ctx.update(handle, Reply.text(\"…\")) replaces a message where ctx.canUpdate is true (Technas Chat); "
        + "elsewhere nothing is sent in service and bot.testMessage throws: test ctx.canUpdate. 30 turns an hour in one group (Limit.GROUP_TURNS_PER_HOUR).",
      "What the channel does not have is replaced, never dropped: a list becomes quick replies, a caption a message of its own, *bold* plain text, a long text several "
        + "messages, a file Instagram does not take its address. (await bot.testMessage(\"menu\", { channel: Channel.INSTAGRAM })).fallbacks and "
        + "technas run . --message menu --channel instagram list what changes for one reply.",
      "Not on Instagram nor Messenger: voice calls, bot.onStatus, referral links, and the limits by country "
        + "(the person picks \"Continuer ici\", or the silence of the team ends). Nothing leaves after the 24 hours that follow the last message of the person, as on WhatsApp.",
      "One person on several channels: bot.linkAccounts() (two channels at least), then ctx.account.proposeLink() in an answer to a written message. Technas sends the code, "
        + "checks it on the other channel, asks to confirm and tells the first one: never write a code yourself. Read ctx.account.linked and ctx.account.id (acc_..., the same on "
        + "every linked channel, a key for your database); ctx.account.manage() shows the screen of Technas (linked channels, link another, unlink each): one line, prefer it. "
        + "ctx.account.unlink() leaves now; unlink(Channel.TELEGRAM) removes another channel and unlinkAll() all the others, after a confirmation. bot.onAccountChange receives "
        + "AccountChange (.kind linked, unlinked or cancelled, .channel, .accountId, .sender), once per conversation: update your database, return nothing. ctx.account.available false means not opened by Technas, or not readable now, never not "
        + "linked: say nothing about accounts. Profile and state stay those of each channel; the credits of bot.credits become ONE balance 24 hours after the link (ctx.credits.shared, new Credits({ shared: false }) to keep one per channel; your own balance: AccountBalance of technas/credits). await bot.testLinking() plays the whole journey here "
        + "(technas/linking, for tests only).",
      "Telegram only allows its own Stars for digital goods: never write a price or a payment link by hand on Channel.TELEGRAM (bot.testMessage refuses the reply, Technas hides the link).",
      "Take a payment (technas/sales): bot.sell([new Product(\"exam\", \"Mock exam\", { stars: 77 }), new Product(\"book\", \"Workbook\", { kind: Kind.OBJECT })], { support, terms }), "
        + "then return ctx.sales.request(\"exam\", { data }).reply. Digital: Telegram Stars on Telegram, refused on WhatsApp, Instagram and Messenger. Object or appointment: Technas Pay "
        + "everywhere, with { payment: await ctx.technas.pay.payments.create({ … }) }. .ok false: .reason is a RefusalReason and .reply a sentence without a price; never work around it "
        + "with a link, never declare a digital product as an object. bot.onPaid receives a Sale once per payment in Stars: deliver there; bot.onRefunded when it is given back. "
        + "new Pack(100, { cfa: 500, stars: 77 }) sells credits there. Test: bot.testPaid(\"exam\"), bot.testRefunded(\"exam\"). Outside: t.functions.sales.get, open, close, history, "
        + "receipt, refund. Off until Technas opens Stars for the account and the owner calls open. Stars (XTR) are never euros received.",
    ],
    example: `import { Bot, Reply } from "technas/bot";

const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un." });

bot.onMedia(async (message, ctx) => {                     // a photo, a voice note, a video, a document
  const media = message.media;                            // .kind, .mime, .size, .name, .expiresAt
  const data = await media.download();                    // its bytes, while the link lives
  ctx.log("file", media.kind, data.length);
  return Reply.text("Bien reçu.").quote(message);         // shown as an answer to that message
});

bot.onMessage((message, ctx) => {
  if (message.mediaRefused) return "Je n'ai pas pu lire ce fichier.";    // too heavy, or unreadable
  if (message.location) return \`Noté : \${message.location.latitude}, \${message.location.longitude}.\`;
  if (message.replyTo) ctx.log("answers", message.replyTo.id);
  return Reply.image("https://example.com/menu.jpg", { caption: "Le menu" })
    .document("https://example.com/facture.pdf", { name: "facture.pdf" });
});

export const handle = bot.handle;
`,
    handlers: [
      { method: "onMedia", receives: "Message (with .media)", returns: "Reply or string", try: "technas run . --media ./photo.jpg --message \"Ma facture\"" },
      { method: "onMessage", receives: "Message (with .replyTo, .location, .channel, .mediaRefused; .media with { media: true })", returns: "Reply or string",
        try: "technas run . --message \"Oui\" --reply-to wamid.1" },
    ],
    rules: [
      "Without bot.onMedia, a file reaches bot.onMessage only when the bot is built with { media: true }.",
      "A reply sends 3 files at most; each one is a message and counts among its 5 actions.",
      "One quote per reply: the FIRST message of the reply quotes the message.",
      "Files and a quote also go in the reply of beforeReply, afterReply and onUnknown; files in the reply of onCallEnd and in a Say (3 messages at most).",
    ],
    fallbacks: [
      { when: "a received file cannot be read or stored", then: "the message arrives in onMessage, with message.media null and message.mediaRefused \"unavailable\"" },
      { when: "a received file weighs more than 16 MB", then: "the message arrives in onMessage, with message.media null and message.mediaRefused \"too_large\"" },
      { when: "a file of the reply cannot be sent (an address that does not answer, a format the channel refuses)", then: "the other messages of the reply are sent, and the journal of the bot says which file failed" },
      { when: "media.download() is called after the link expired", then: "it throws MediaError (\"media_expired\"): if you do not catch it, the person receives the fallback" },
    ],
    // Come back later (ctx.later, bot.onDue): drawn after this chapter. Here, so that the guide keeps the shape of the python one.
    later: {
      summary: "A long job: answer now, come back later. In bot.onMessage (or onMedia, onChoice), ctx.later({ after: 300, data: { job } }) asks Technas to call "
        + `bot.onDue back after that delay (${LIMITS.laterMin} seconds to 24 hours), with that data (${LIMITS.laterDataBytes.toLocaleString("en")} bytes of JSON at most; `
        + `${LIMITS.laterPerReply} calls per answer). A mistake throws at the call, not when the answer leaves; so does ctx.later in a bot without onDue.`,
      honest: [
        "When the code fails at that moment (an error, too late, an answer refused), Technas plays it again 2 times at most, after 30 seconds then 2 minutes "
          + "(due.retry is 1, then 2), only when nothing left: never the same message twice. After 3 failures it is lost: write the work so that doing it again does no harm.",
        "A key names the reminder (ctx.later({ after, data, key: \"report\" }), 1 to 64 characters among A-Z a-z 0-9 _ . : -): a new one under the same key replaces "
          + "the one waiting for this person, due.key gives it back, ctx.cancel(\"report\") cancels it and ctx.cancel() cancels everything that waits for this person "
          + `(reminders and return addresses, this bot only; ${LIMITS.cancelKeys} keys per answer).`,
        "Nothing is sent when WhatsApp's 24 hours since the last message of the person are over, or when your team has the conversation (due.canReply is false). "
          + "ctx.state is kept: keep the result there and give it at the next message.",
        `${LIMITS.laterPerPerson} reminders wait at the same time per person and ${LIMITS.laterPerAccount} per account (adjustable by Technas for your account); past them the new `
          + "one is refused (the journal says so, the messages still leave).",
        `A chain (reminders and return addresses asked one after the other from one message) lasts ${LIMITS.laterChainTime / 3600} hours and ${LIMITS.laterChain} at most; `
          + "the shortest delay grows with it: 5 seconds up to the 10th, 30 seconds up to the 30th, 60 seconds after (Technas pushes a shorter one back). "
          + "To give up, count the time: keep when the job started in data, and stop after a duration you choose.",
        "During a voice call too: ctx.later in onCallStart, onCallSpeech or onCallKeys keeps the person on the line while your server works. If the call is still "
          + "going on when the reminder is due, due.onCall is true (due.channel is Channel.CALL, due.callId the call): the voice says the texts returned (a Say works "
          + "too, with .hangup() or .handoff()), the links, files and choices leave by message. The call is over, or the voice cannot say it: the same answer is "
          + "written, if WhatsApp's 24 hours are open, else nothing leaves. The code is called once either way (unless it fails).",
        "The voice does not tell the person to wait: say it yourself, e.g. new Say(\"Je regarde, restez en ligne.\").",
        "Not available in a tool, at the end of a call or in a step around the Technas AI.",
        `Never sleep in the code to wait: one run has ${LIMITS.timeoutMax} seconds at most.`,
      ],
      example: `import { Bot, Reply } from "technas/bot";

  const bot = new Bot("analyses");

  bot.onMessage((message, ctx) => {
    ctx.later({ after: 60, data: { job: "a1" } });            // call me back in one minute, with this
    return Reply.text("Je lance l'analyse, je reviens vers vous.");
  });

  bot.onDue(async (due, ctx) => {
    const result = await readTheJob(due.data.job);            // your own server
    if (!result) {
      ctx.later({ after: 60, data: due.data });               // not ready: once more, later
      return undefined;                                       // nothing sent this time
    }
    if (!due.canReply) {
      ctx.state.result = result;                              // given at the next message
      return undefined;
    }
    return Reply.text(\`C'est prêt : \${result}.\`);
  });

  export const handle = bot.handle;
  `,
      handlers: [
        { method: "onDue", receives: "Due", returns: "Reply or string, or nothing to send nothing", try: "technas run . --due '{\"job\": \"a1\"}'" },
      ],
      rules: [
        "bot.onDue needs bot.onMessage (or onMedia, onChoice): a reminder follows a written conversation.",
        "The answer of onDue is that of a message: texts, links, files, choices, a hand-off, a quote (.quote(due.origin)).",
        "In technas chat a reminder plays after its delay; /due plays it now.",
        "Asked during a call: technas run . --due '{\"job\": \"a1\"}' --channel call, or bot.testDue(data, { channel: Channel.CALL }): .say is what the voice says, "
          + ".reply what leaves by message.",
      ],
      fallbacks: [
        { when: "onDue crashes or is too slow", then: "nothing is sent; Technas plays it again after 30 s, then 2 min (2 times at most), then it is lost" },
        { when: "the person is past WhatsApp's 24 hours, or with your team", then: "onDue runs with due.canReply false: nothing is sent, ctx.state is kept" },
        { when: "a limit of reminders waiting is reached", then: "the new reminder is refused, the rest of the answer leaves" },
        { when: "ctx.later is called out of bounds, more than 3 times, or in a bot without onDue", then: "it throws at the call: if you do not catch it, the person receives the fallback" },
      ],
    },
    // On a schedule (bot.onSchedule, ctx.send): drawn after "callback", with the same shape.
    schedule: {
      summary: "A task that runs on a schedule, with nobody behind it (a report, cleaning ctx.db, a message to the people who wrote today): "
        + "bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: \"morning\" }, async (run, ctx) => { … }). Other schedules: "
        + "Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) }), Schedule.monthly(1, { at: TimeOfDay.at(7) }), Schedule.hourly({ minute: 30 }), "
        + "Schedule.cron(\"0 8 * * 1-5\", { timezone }) (five fields, numbers only, 0 or 7 = Sunday). No timezone: the one of the bot. Something to do after a message "
        + "of one person? ctx.later.",
      honest: [
        "ctx.send(number, Reply…) writes to someone: WhatsApp forbids a free message outside the 24 hours after the person's last message, so Technas sends it ONLY to a "
          + "person who wrote to this account less than 24 hours ago, from the number they wrote to; the others receive nothing (that needs a template approved by Meta, "
          + "which hosted bots do not send yet) and technas logs counts them, without their numbers.",
        "Technas plays each run ONCE whatever the number of its servers, plays it again 2 times after a failure (30 s then 2 min, run.retry), does not catch up a run "
          + `missed by more than ${LIMITS.scheduleLateMinutes} minutes, and writes each run in technas logs (schedule.run: when it was due, how late, how many messages left).`,
        "run.id is the same for the tries of one run: write the work so that doing it again does no harm.",
        `Limits: ${LIMITS.schedules} tasks per bot, ${LIMITS.scheduleGapMinutes} minutes between two runs of a task at least (bot.onSchedule throws otherwise), `
          + `${LIMITS.sendsPerRun} people per run (ctx.send throws past it; at Technas, Limit.SCHEDULED_SENDS_PER_RUN: nothing more leaves and the account is told).`,
        "A run is a call of the bot, counted and charged like any other.",
      ],
      example: `import { Bot, Reply, Schedule, TimeOfDay, Timezone } from "technas/bot";

  const bot = new Bot("mot_du_jour", { timezone: Timezone.AFRICA_LOME });

  bot.onMessage(async (message, ctx) => {
    await ctx.db.collection("students").insert({ number: message.sender });
    return Reply.text("C'est noté : le mot du jour arrive chaque matin où vous m'avez écrit la veille.");
  });

  bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: "morning" }, async (run, ctx) => {
    for (const student of await ctx.db.collection("students").find()) {
      ctx.send(student.data.number, Reply.text("Le mot du jour : persévérance."));
    }
    ctx.log(\`\${run.name} \${run.scheduled.isoDate}\`);
  });

  export const handle = bot.handle;
  `,
      handlers: [
        { method: "onSchedule", receives: "ScheduledRun", returns: "nothing (nobody wrote: there is nobody to answer)", try: "technas run . --schedule morning" },
      ],
      rules: [
        "The name of a task is the name of the function when it has one, else { name }: 1 to 32 of a-z 0-9 _, a letter first. Renaming a task then deploying replaces it.",
        "ScheduledRun: .name, .scheduled (a LocalTime in the time zone of the task), .late (a Duration), .retry, .id.",
        "ctx.db, ctx.settings and the secrets work; ctx.state, ctx.later and ctx.limits do not: nobody is behind a run. Keep what you need in ctx.db.",
        "schedule.nextRuns({ count: 3 }) gives the next times; await bot.testSchedule(\"morning\") gives .run, .sends, .logs and .wire ({ at, retry, late }); "
          + "technas invoke my_bot --schedule morning plays it in production now, and the next run stays where it is.",
      ],
      fallbacks: [
        { when: "the handler crashes or is too slow", then: "nothing is sent; Technas plays the run again after 30 s, then 2 min (2 times at most), then it is lost" },
        { when: "a person of ctx.send is past WhatsApp's 24 hours", then: "nothing leaves for that person, the others receive theirs, and technas logs counts it" },
        { when: "Technas was stopped at the time of a run", then: "the run is played late (run.late) within the hour, and skipped past it: the next one plays" },
        { when: "ctx.send is called past 50 people, twice for one person, with a hand-off, or outside a scheduled task", then: "it throws at the call" },
      ],
    },
    // A server that calls back (ctx.callback, bot.onCallback): drawn after "later", with the same shape.
    callback: {
      summary: "A long job at a server that knows how to call back when it is done. In bot.onMessage (or onMedia, onChoice, onDue, onCallback), "
        + "const job = ctx.callback({ expires: 3600, data: { job } }) gives a return address: job.url, to hand to that server in the body of a request, never in an "
        + `address. It sends POST job.url with a JSON body of ${LIMITS.callbackBodyBytes / 1024} KB at most, once, and no other header; bot.onCallback receives it. `
        + "Keep job.url like a secret: whoever knows it can hand in a result, once, until it expires, and only to the code of this bot. Choose ctx.later when your server cannot call back (the bot looks itself), ctx.callback when it can.",
      honest: [
        "Asked during a call (onCallStart, onCallSpeech, onCallKeys), the answer is said while the person is on the line (result.onCall), as for ctx.later.",
        "Technas answers the server 202 (taken), 404 (unknown, expired, cancelled or already used: the same answer for all; do not try again), "
          + "413 (body too large), 429 and 503 (try again after Retry-After), 400 (not JSON: the address still waits), 401 (a signed address without its right signature).",
        "Signature, as an option: ctx.callback({ …, signed: true }) also gives job.secret, and the server sends X-Technas-Signature: sha256=<hex of the HMAC-SHA256 "
          + "of the raw body, keyed with job.secret>; await callbackSignature(job.secret, body) computes it.",
        "key works as for ctx.later: a new address under the same key replaces the old one (which answers 404), ctx.cancel(key) cancels it; result.key gives it back.",
        "When onCallback fails, Technas plays it again as a reminder is (result.retry, the body kept), and nothing is sent twice.",
        "An address takes ONE call. Nobody called before it expires: onCallback is called once with result.expired true and a null body.",
        "Nothing is sent when WhatsApp's 24 hours since the last message of the person are over, or when your team has the conversation (result.canReply is false). "
          + "ctx.state is kept: keep the result there and give it at the next message.",
        `Expires from ${LIMITS.callbackMin} seconds to 24 hours; data ${LIMITS.callbackDataBytes.toLocaleString("en")} bytes of JSON; ${LIMITS.callbackPerReply} per answer; `
          + `${LIMITS.callbackPerPerson} addresses wait at the same time per person and ${LIMITS.callbackPerAccount} per account (adjustable by Technas for your account), `
          + "past them the new one is refused; an address expires within the 24 hours of its chain.",
        "console.log, JSON.stringify and ctx.log write the address …/*** and never show the secret.",
      ],
      example: `import { Bot, Reply } from "technas/bot";

  const bot = new Bot("documents");

  bot.onMessage(async (message, ctx) => {
    const job = ctx.callback({ expires: 3600, data: { doc: "a1" }, key: "document" });   // one hour
    await fetch("https://api.example.com/documents", {                  // your partner keeps the url, like a secret
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callback_url: job.url }),
    });
    return Reply.text("Je m'en occupe, je vous écris dès que c'est prêt.");
  });

  bot.onCallback((result, ctx) => {
    if (result.expired) return Reply.text("Cela n'a pas abouti.");     // nobody called in time
    if (!result.canReply) {
      ctx.state.document = result.body.link;                            // given at the next message
      return undefined;
    }
    return Reply.text(\`Votre document est prêt : \${result.body.link}\`);
  });

  export const handle = bot.handle;
  `,
      handlers: [
        { method: "onCallback", receives: "CallbackResult", returns: "Reply or string, or nothing to send nothing",
          try: "technas run . --callback '{\"ok\": true}' --data '{\"job\": \"a1\"}'" },
      ],
      rules: [
        "bot.onCallback needs bot.onMessage (or onMedia, onChoice): a return address follows a written conversation.",
        "The answer of onCallback is that of onDue: texts, links, files, choices, a hand-off, a quote, or nothing.",
        "In technas chat the address is on example.com: /callback BODY_JSON plays the call of your server, /callback alone its expiry.",
      ],
      fallbacks: [
        { when: "onCallback crashes or is too slow", then: "nothing is sent; Technas plays it again after 30 s, then 2 min (2 times at most), the body kept" },
        { when: "the person is past WhatsApp's 24 hours, or with your team", then: "onCallback runs with result.canReply false: nothing is sent, ctx.state is kept" },
        { when: "a limit of addresses waiting is reached", then: "the new address is refused, the rest of the answer leaves" },
        { when: "ctx.callback is called out of bounds, more than 2 times, or in a bot without onCallback", then: "it throws at the call: if you do not catch it, the person receives the fallback" },
      ],
    },
  },
  handoffs: {
    summary: "A hand-off does what it says: the person is told, your team is told, and the bot steps aside for this person until your team gives the conversation back. "
      + "It starts when your code returns Reply.handoff(…), when a call ends with say.handoff(), or when the Technas AI has no answer.",
    what_happens: [
      "The person receives the sentence of the hand-off.",
      "Your team is told by e-mail and/or WhatsApp, at the contacts the bot declares: new Bot(name, { team: new Team({ email: \"equipe@example.com\", whatsapp: \"+22890000000\", "
        + "notify: Notify.BOTH }) }) (one contact at least; Notify.BOTH, the default, both ways; Notify.FIRST, WhatsApp first, else the e-mail). The notice gives the first name, "
        + "the number, what the person wrote, a link to answer on WhatsApp, and how to give the conversation back. 30 e-mails an hour per account at most. "
        + "WhatsApp only goes out when the 24 h window is open between the number of the team and the line of the bot, else the notice goes by e-mail; each day the bot "
        + "sends that number a summary of the hand-offs and asks for an answer (one word is enough) to keep the window open. Your team answers the e-mail of the notice, "
        + "or quotes the notice on WhatsApp: the bot sends the answer to the person (\"Réponse de l'équipe : …\") and takes the conversation back.",
      "The bot stops answering THIS person (the others are not touched) for silence (2 hours by default; Duration.ZERO: never silent), or until your team gives the conversation back. "
        + "Right after the hand-off the person receives a \"Continuer ici\" button, in their language (the langue of their profile, else of the bot): it gives the conversation back to the bot at once, and your team stays told. What the person writes meanwhile "
        + "is kept (20 messages) and sent to your team by e-mail.",
      "The bot answers again when your team gives the conversation back (technas handback <number>), or by itself after silence.",
    ],
    honest: [
      "Without a team (no `team` given to the Bot), the owner of the account is told by e-mail (the address they sign in to the Technas Console with): `technas check` and "
        + "`technas deploy` say so in yellow. Declare `team` anyway, with a mailbox your team reads: the owner is not always the one who answers your customers.",
      "When nobody can be told (no team, no owner to write to), there is no hand-off: the Technas AI says it does not have the answer and the person can ask something "
        + "else; a Reply.handoff sends its sentence as it is, but the bot does not go silent.",
      "A failure is not a hand-off: when the code crashes or is too slow, the person receives the fallback and your team is told (the e-mail says \"a failure\"), "
        + "but the bot does not go silent: the next message is played again.",
      "Voice calls are still answered during the silence (nobody else would answer them): only the written messages go to your team.",
      "The default 2 hours may change: `technas handoffs` and functions.handoffs() give the real duration (pauseS, in seconds).",
      "On your machine nothing is silent: `technas run` plays every message, and says under a hand-off what happens in production. `technas chat` shows the silence: "
        + "after a hand-off the messages are not played until /handback.",
    ],
    example: `import { Bot, Duration, Notify, Reply, Team } from "technas/bot";

const bot = new Bot("accueil", {
  fallback: "Un instant, je vous passe quelqu'un.",
  team: new Team({ email: "equipe@example.com",            // who is told at each hand-off
                   whatsapp: "+22890000000",                // on WhatsApp when its 24 h window is open
                   notify: Notify.BOTH,                     // or Notify.FIRST: WhatsApp first, else the e-mail
                   silence: Duration.minutes(30) }),        // silent 30 min after a hand-off (Duration.ZERO: never)
});

bot.onMessage((message, ctx) =>
  message.text.toLowerCase().includes("conseiller")
    ? Reply.handoff("Je préviens l'équipe : un conseiller vous répond ici.")   // then silent for this person
    : Reply.text("Bonjour ! Écrivez « conseiller » pour parler à une personne."));

export const handle = bot.handle;
`,
    commands: [
      { command: "technas handoffs", does: "who is with your team: the number, when, by whom (bot, AI, call, failure), what the person wrote, then "
        + "`with your team · bot silent for 1 h 30 more` or `bot answers`" },
      { command: "technas handback +22890000001", does: "the bot answers this person again" },
      { command: "technas handback --all", does: "the bot answers everyone again" },
    ],
    sdk: {
      summary: "The same from code, with the client of technas/functions: objects, no JSON to read.",
      example: `import { HandoffBy, createTechnasFunctions } from "technas/functions";

const functions = createTechnasFunctions();                 // reads TECHNAS_SECRET
const { handoffs, pauseS, team } = await functions.handoffs();
for (const handoff of handoffs) {                           // one per person, most recent first
  if (!handoff.waiting || handoff.by !== HandoffBy.BOT) continue;
  console.log(handoff.number, handoff.at, handoff.said, handoff.silentFor);
}
await functions.handBack("+22890000001");                   // true: the bot answers again; false: it already did
await functions.handBackAll();                              // how many people the bot answers again
`,
      members: [
        "functions.handoffs(): { handoffs, pauseS, team, toWire() }. handoffs: Handoff objects; pauseS: how long the silence lasts, in seconds; team: true when an address is declared.",
        "Handoff: .number (digits), .at (a Date), .by (a HandoffBy constant), .said, .silentFor (seconds; 0: the bot answers), .waiting (true while the bot is silent), "
          + ".since (what the person wrote since: objects with .at and .said).",
        "HandoffBy.BOT (your code), HandoffBy.AI (the Technas AI had no answer), HandoffBy.CALL (a voice call), HandoffBy.FAILURE (the code failed: the team is told, the bot keeps answering).",
        "functions.handBack(number): true or false. functions.handBackAll(): a number. A malformed number is refused before any call (invalid_request).",
      ],
    },
  },
  web: {
    summary: "A web app is the other kind of hosted function: a request comes in, JSON goes out. Write it with technas/web (App, Request, Json, Origin, Field, Status, Method), "
      + "try it on your machine, deploy it with the same command; Technas gives it a public address, without a key. JSON only: no page, no cookie, no session, no domain of your own. "
      + "A function is EITHER a bot OR a web app: two functions of the same account, two entry files.",
    example: `import { App, Field, Json, Origin, Status } from "technas/web";

const Path = Object.freeze({ Prices: "/api/tarifs", Price: "/api/tarifs/{code}", Bookings: "/api/rendez-vous" });

class Booking {                            // the body of a booking: refused (422) before your code
  static fields = { service: Field.text(), day: Field.text(), phone: Field.text() };
}

const app = new App("garage_api", { origins: [new Origin("https://example.com")] });

app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));

app.get(Path.Price, (request, ctx) =>
  request.params.code === "vidange" ? new Json({ price: 15000 }) : Json.error(Status.NOT_FOUND, "unknown service"));

app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
  const booking = request.body;            // a Booking
  ctx.log("booking", booking.service, booking.day);
  return new Json({ number: request.id }, { status: Status.CREATED });
});

export const handle = app.handle;          // Technas calls handle(event, ctx): keep this line
`,
    classes: [
      { name: "App", summary: "The code of a web app, hosted by Technas.",
        constructor: "new App(name, { origins = [], timeout = 3, timezone = Timezone.AFRICA_LOME, language, network, sdk })",
        members: [
          attribute("name", "The identifier of the app on your account: the name of `technas deploy/invoke/logs/remove <name>`. Visitors never see it: the public address is random. "
            + "Changing it then deploying creates ANOTHER app, at another address."),
          attribute("origins", `The sites whose pages may read the answers from a browser: Origin objects, ${WEB.origins} at most, or Origin.Any alone. `
            + "None: no page of another site reads the answers (a call from a server always passes)."),
          attribute("timeout", `How long one answer may take, in seconds: ${WEB.timeoutMin} to ${WEB.timeoutMax}. Past it the visitor receives 502.`),
          method("get", "get(path, handler)", "What the app answers to GET on this path. `path`: \"/api/tarifs\", or with a parameter \"/api/tarifs/{code}\" (request.params.code). "
            + "The handler: (request, ctx) => new Json(…); plain data returned as it is gets Status.OK."),
          method("post", "post(path, { body: Type }, handler)", "The same for POST. `body`: a class that lists its fields (static fields = { service: Field.text() }); "
            + "the handler then reads request.body as an object of that class, and a body that does not fit is answered 422 before the code. Without it: post(path, handler), the JSON as it came."),
          method("put", "put(path, { body: Type }, handler)", "The same for PUT."),
          method("patch", "patch(path, { body: Type }, handler)", "The same for PATCH."),
          method("delete", "delete(path, handler)", "The same for DELETE."),
          attribute("routes", "The routes declared, in order: { method, path }."),
          attribute("handle", "The function Technas calls: export const handle = app.handle;"),
          method("manifest", "manifest()", "What deploy sends: name, routes, origins, timeout. Built from the object."),
          method("testRequest", "testRequest(method, path, { query, body, headers, origin, visitor, id, secrets, now, log, technas })",
            "Plays a request on your machine: no network, no key. Gives a Json: .status, .value, .ok."),
        ] },
      { name: "Request", summary: "One request, as the handler receives it. Read only.", constructor: "(built by the app)",
        members: [attribute("id", "A random id for this request."), attribute("method", "A Method constant."), attribute("path", "The path asked: \"/api/tarifs/vidange\"."),
          attribute("route", "The route that answers, as declared: \"/api/tarifs/{code}\"."), attribute("params", "The parameters of the path, texts: request.params.code."),
          attribute("query", "What follows the \"?\": one text per key (the last one wins)."),
          method("queryAs", "queryAs(Type)", "The query as an object of this class: numbers and booleans are read from their text; a query that does not fit is answered 422."),
          attribute("headers", "Three headers, no more: accept-language, content-type, user-agent. Never a cookie, never an address."),
          attribute("body", "An object of the class the route declares, or the JSON as it came (an object, a list, or null)."),
          attribute("visitor", "An opaque id, the same for one visitor during one day. Never an address."),
          attribute("origin", "The site the request comes from when it is one of the origins of the app, else null.")] },
      { name: "Json", summary: "The answer: a value written as JSON, and a status. An object of your own class is written with its own fields, by the same rule as a ToolResult "
          + "of technas/bot (nested objects and lists, a Date as its ISO text, a Money as { amount, currency }, toJSON when the object has one). The wire stays JSON, and the object "
          + "costs nothing you could measure. A function, a symbol, a bigint or an object that contains itself is refused when the Json is built.",
        constructor: "new Json(value, { status = Status.OK })",
        members: [attribute("status", "A Status constant."), attribute("value", "The value as plain data: an object, a list, a text, a number, true, false or null."),
          attribute("ok", "True under 400."),
          method("error", "error(status, message)", "Json.error(Status.NOT_FOUND, \"…\"): an error said the same way everywhere: { \"error\": \"not_found\", \"message\": \"…\" }. \"error\" is the name of the status, in lowercase.")] },
      { name: "Origin", summary: "A site whose pages may read the answers from a browser.", constructor: "new Origin(\"https://example.com\")",
        members: [attribute("address", "The origin as a browser sends it."), attribute("Any", "Origin.Any: every site, for a public API. Alone in `origins`."),
          method("local", "local(port)", "Origin.local(port): a page served by your machine, for a try: Origin.local(5173) is http://localhost:5173.")] },
      { name: "Field", summary: "One field of a typed body or of a typed query.", constructor: "Field.text(), Field.number(), Field.integer(), Field.boolean()",
        members: [method("optional", "optional()", "The request may leave the field out: the code then reads undefined.")] },
      { name: "Status", summary: "The status of an answer, as constants: Ok (200), Created (201), Accepted (202), BadRequest (400), Unauthorized (401), Forbidden (403), NotFound (404), "
        + "Conflict (409), Gone (410), Unprocessable (422), TooManyRequests (429), ServerError (500), Unavailable (503).", constructor: "Status.CREATED", members: [] },
      { name: "Method", summary: "The method of a request, as constants: GET, POST, PUT, PATCH, DELETE.", constructor: "Method.POST", members: [] },
    ],
    context: "ctx is the Context of a bot (ctx.log, ctx.secret(name), ctx.now(), ctx.remaining(), ctx.technas with { sdk: true }) without the memory of a conversation: "
      + "reading or setting ctx.state throws WebError (\"no_state\"). Nothing is kept between two requests: keep what must last in your own database, behind your own API.",
    commands: [
      { command: "technas init garage_api --web", does: "Writes web.mjs (three routes commented for a beginner, a typed body), web.test.mjs, technas.json and package.json. Never replaces a file." },
      { command: "technas run garage_api --web", does: `Serves the app on http://127.0.0.1:${WEB_PORT} (--port for another one) until Ctrl-C, one line per request: the method, the path, the status, `
        + "how long it took, then what ctx.log wrote. The code is read again at each request: change a file, ask again." },
      { command: "technas run garage_api --get /api/tarifs", does: "Plays one request here, without a server: the status, the JSON, the journal. Also --post PATH --data '{…}', --put, --patch, --delete." },
      { command: "technas check garage_api", does: "Everything deploy checks, with the routes and the origins of the app. Nothing is sent." },
      { command: "technas deploy garage_api", does: "Puts the app in service and prints its public address: a random id, never your name nor the name of the app." },
      { command: "technas invoke garage_api --get /api/tarifs", does: "Plays a request on the version in service, with your key: the status and the JSON. Nothing is counted against the visitors." },
      { command: "technas logs garage_api", does: "The last requests: the method, the route as declared (never the values of its parameters), the status, the outcome, how long, and what ctx.log wrote." },
    ],
    refusals: [
      { when: "the body is typed ({ body: Type }) and a field is missing, is one too many or has the wrong type", then: "422 { \"error\": \"unprocessable\", \"message\": \"…\", \"fields\": [\"day\", \"phone\"] }, written by technas/web: your handler is not called" },
      { when: "the handler throws, or returns nothing", then: "500 { \"error\": \"server_error\" }; the trace goes to the journal (technas logs), never to the visitor" },
      { when: "a browser asks first (OPTIONS, the preflight)", then: "204, with the CORS headers when its origin is one of the app, without them otherwise: your code is not called" },
      { when: "the path is not one of the routes", then: "404 { \"error\": \"not_found\", \"message\": \"Not found\" }; 405 { \"error\": \"method_not_allowed\" } with an Allow header when the path answers another method" },
      { when: `the body weighs more than ${WEB.requestBytes / 1024} KB, or is not a JSON object or list on POST, PUT or PATCH`, then: "413 { \"error\": \"payload_too_large\" }, or 400 { \"error\": \"bad_request\" }; on GET and DELETE a body is not read" },
      { when: "a visitor sends too many requests, or the account is at its limit", then: "429 { \"error\": \"rate_limited\" } with Retry-After, or 503 { \"error\": \"busy\" }" },
      { when: "the code is too slow, crashes before answering, or answers something that is not { status, json }", then: "502 { \"error\": \"unavailable\" }" },
    ],
    honest: [
      "JSON only. No HTML page, no file, no cookie, no session, no header of your own, no domain of your own: the address is the one Technas gives.",
      `The limits: ${WEB.requestBytes / 1024} KB received, ${WEB.responseBytes / 1024} KB answered, ${WEB.routes} routes, ${WEB.origins} origins, ${WEB.visitorRequestsPerMinute} requests a minute per visitor for now. `
        + "They are small on purpose, and may change.",
      "The web has its own counters: a busy site never silences your WhatsApp bots, and the reverse.",
      "The public address needs no key: anyone who has it can call the app. Check what must be checked in your code; never answer a secret.",
      "The local server (technas run --web) does not play the limits per visitor and per account: only what is decided from the request itself.",
      "Web apps are a pilot: Technas opens the web account by account.",
    ],
  },
  server: {
    python: "3.13", node: "22", architecture: "Linux x86_64", memory_mb: 128,
    clock: "UTC everywhere, except ctx.now() which is the time of the person",
    packages: "The server installs nothing. `technas deploy` installs the `dependencies` of package.json INTO the archive, for Linux x64 "
      + "(npm install --omit=dev --ignore-scripts --os=linux --cpu=x64, in a temporary copy: your folder is never changed; kept in .technas/deps until "
      + "package.json changes; --no-cache installs again). Without dependencies in package.json, a node_modules folder leaves with the code as it is. "
      + "`technas run` uses the packages of your own machine.",
    module: "The whole folder is packed: a bot may be split over several files and folders, imported with a relative path and their extension "
      + "(import { deliveryFees } from \"./boutique/livraison.mjs\"; `technas init --more` shows it). "
      + "The hosted function has no SDK installed: `technas deploy` copies technas/bot (one file, nothing but the standard library) into the archive. "
      + "With new Bot(name, { sdk: true }) the whole technas package and what it needs go in instead.",
    sdk: "new Bot(name, { sdk: true }) gives ctx.technas: the Technas SDK already connected (ctx.technas.pay, ctx.technas.llm, ctx.technas.whatsapp…), "
      + "the same client as on your machine, created the first time you read it. It connects with the secret TECHNAS_SECRET of the bot, which "
      + "`technas deploy` stores by itself (--no-key leaves it to you; the value is never shown). Each call to a Technas service from the bot counts as "
      + "a call of your account: same quotas, same credits. Its network timeout is what is left of the run, and a run has 30 seconds at most (6 with tools). "
      + "ctx.technas is there in every handler: messages, tools, calls and the steps around the AI. "
      + "On your machine, `technas run` gives ctx.technas the TECHNAS_SECRET of your terminal (use a tps_test_… key), and a test gives a stand-in: "
      + "bot.testMessage(…, { technas: fake }).",
    payment: "A payment from the bot: import { Country, Currency, Customer, Money, PaymentMethod } from \"technas/pay\", then "
      + "ctx.technas.pay.payments.create({ amount: new Money(5000, Currency.XOF), reference: \"order-42\", "
      + "customer: new Customer({ email: \"awa@example.com\", name: \"Awa\", phone: \"+22890000000\", country: Country.TG }), "
      + "returnUrl: \"https://example.com/thanks\" }) gives payment.checkoutUrl. "
      + "Which currency applies, in this order: the one written (new Money(5000, Currency.XOF), or the option currency); "
      + "otherwise the country of the customer when it is in the CFA franc zone (Country.TG gives XOF, Country.CM "
      + "gives XAF); otherwise the payer chooses their country on the payment page (Money.cfa(5000) with no "
      + "country, which is what a bare number does). By card (method: PaymentMethod.CARD) the currency is always "
      + "written. The amount is in the main unit, never multiplied by 100: 5000 is 5 000 CFA francs, 12.5 is "
      + "12.50 euros; a whole number in CFA francs and for every mobile money payment, the decimals of the "
      + "currency by card (Currency.EUR.decimals is 2). XOF and XAF: the same amount in both. Money and Customer "
      + "refuse a wrong value when they are built; String(new Money(5000, Currency.XOF)) reads 5 000 FCFA (Currency.XOF.label; the code stays in .currency.code). "
      + "`technas/pay` travels with the whole SDK: a bot that imports it is built with { sdk: true }, and `technas check` refuses it otherwise.",
  },
  limits: LIMIT_LIST,
  errors: [
    { code: "usage", where: "command", meaning: "The command line is wrong (exit code 2).", fix: "Read the examples: technas <command> --help" },
    { code: "invalid_secret", where: "command, SDK", meaning: "No secret on this machine, or a malformed one.",
      fix: "Run: technas login <code> (the line is in the Console, Developers › Keys). In a CI: export TECHNAS_SECRET=tps_test_…" },
    { code: "invalid_code", where: "command", meaning: "The login code is unknown, older than 30 seconds, or already used.",
      fix: "Copy a new line from the Console (Developers › Keys) and paste it right away" },
    { code: "invalid_function", where: "command, SDK, server",
      meaning: "The folder cannot be deployed: read each defect (bot that does not load, manifest, limits, packages).", fix: "Fix each line listed, then run: technas check" },
    { code: "runtime_missing", where: "command", meaning: "What the command needs to run the bot (npm, or Python for a python bot) is not installed on this machine.",
      fix: "Install what the message names, then run the same command again" },
    { code: "not_found", where: "server", meaning: "No bot of that name on this account and in this mode (test or live), or a malformed name.", fix: "See the names: technas list" },
    { code: "tracks_closed", where: "server", meaning: "Technas has not opened the tests before production for this bot yet.", fix: "Ask Technas to open them, or deploy without --track: production" },
    { code: "unavailable", where: "server", meaning: "Not available for now: hosting is stopped at Technas, or the message names something opened account by account; with status 0, Technas could not be reached.",
      fix: "If the message names something to open for your account, ask Technas; otherwise run the same command again later" },
    { code: "invalid_request", where: "server, SDK", meaning: "An argument is wrong.", fix: "Fix the field named in the message" },
    { code: "rate_limited", where: "server", meaning: "Too many calls.", fix: "Wait a minute, then run the same command again" },
    { code: "io", where: "command", meaning: "A file or a folder could not be read or written.", fix: "Check the path and its permissions" },
    { code: "upgrade_failed", where: "command", meaning: "npm could not install the newer version.", fix: "Run the npm command the message gives, to see everything" },
  ],
  outcomes: [
    { outcome: "ok", meaning: "The code answered.", fix: null },
    { outcome: "crash", meaning: "The code threw. The person received the fallback.",
      fix: "Read the lines: technas logs <name>. Reproduce here: technas run <folder> --message \"…\"" },
    { outcome: "timeout", meaning: "The run took longer than the timeout of the bot. The person received the fallback.",
      fix: "Give outbound calls a timeout of ctx.remaining(), or raise timeout (30 at most; 6 with tools, calls or steps around the AI)" },
    { outcome: "memory", meaning: "The run needed more than 128 MB.", fix: "Load less at once" },
    { outcome: "invalid_response", meaning: "The code returned something Technas cannot send.",
      fix: "Return a Reply (messages), a Say (calls), call.allow()/deny()/replace() (onToolCall), or an object, a list, a string or a ToolResult (tools): they are checked when built" },
    { outcome: "suspended", meaning: "Three failures in a row: the bot rests 30 seconds, the fallback is sent meanwhile.",
      fix: "Fix the failure shown by technas logs, or go back: technas rollback <name>" },
    { outcome: "unavailable", meaning: "A call limit of the account was reached, or the host did not answer.", fix: "Nothing to change in the code; the fallback was sent" },
  ],
  wire: {
    note: "What travels between Technas and your code. The objects of technas/bot write and read it for you; you only need it for a bare handle(event, ctx).",
    "technas.json": { runtime: "python | node", entree: "bot.py | bot.mjs" },
    manifest: { nom: "suivi_commande", runtime: "node", entree: "bot.mjs", evenements: ["whatsapp.message", "connector.tool"],
      outils: [{ nom: "etat_commande", description: "…", parametres: { type: "object", properties: {} } }],
      delai_s: 3, reseau: ["api.example.com"], repli: "…", fuseau: "Africa/Lome", langue: "fr", consignes: "…", medias: true, equipe: { email: "equipe@example.com" },
      reglages: [{ nom: "images", type: "texte", defaut: "noir_et_blanc", choix: ["noir_et_blanc", "couleur"], description: "…" }] },
    manifest_rules: "reglages: optional, what the owner changes without deploying: up to 20 { nom (a lowercase letter, then up to 39 lowercase letters, digits or underscores), "
      + "type (texte, nombre or booleen), defaut (of that type), choix (optional, 1 to 20 values of that type, defaut among them), description (optional, 200 characters) }; "
      + "EVERY event then carries settings: { <nom>: the value set, else defaut }. "
      + "equipe: optional, who is told at each hand-off: { email?, whatsapp?, avis? }, one contact at least: one address of 254 characters at most, a number of 8 to 15 digits without +, avis \"le_premier\" (left out for \"les_deux\"), silence_min 0 to 1440 (the minutes of silence after a hand-off, left out for the default); { email } alone stays valid (without it the owner of the account is told by e-mail). medias: true when the bot reads the files people send (optional; without it no file is kept nor sent to the code). evenements also takes call.start, call.speech, call.keys, call.end, ai.before_reply, ai.tool_call, ai.after_reply, ai.unknown, task.due, task.callback and whatsapp.status (task.due and task.callback need a .message event, whatsapp.status needs whatsapp.message); instagram.message and messenger.message, for a bot built with channels: [...]; statuts: optional, with whatsapp.status, a list among sent, delivered, read, failed, each once (none: the four); call.start, call.keys or call.end "
      + "needs call.speech, unless appels is { mode: \"ia\" }; with a call.* or ai.* event, delai_s is 6 at most; consignes: optional, 1 to 2,000 characters.",
    profile: "EVERY event with a person carries profile: what this bot keeps of THIS person, {} when nothing, null without a person (web). The answer may carry "
      + "profil: an object replaces it (only the keys this run changed are applied), null or {} erases it, absent leaves it. 4096 bytes of JSON at most, no end date. "
      + "The code uses ctx.profile, an object changed in place: the SDK sends profil only when it changed.",
    events: [
      { event: { type: "whatsapp.message", channel: "whatsapp", id: "wamid.1", text: "42", choice: null, from: "22890000000", name: "Awa", country: "TG", language: "fr",
        timezone: "Africa/Lome", now: 1797000000, state: {}, settings: { images: "couleur" }, profile: { niveau: "B1" },
        media_refused: null, media: { kind: "image", mime: "image/jpeg", size: 123456, name: null, url: "https://media.technas.fr/…", expires: 1797000900 },
        reply_to: { id: "wamid.0" }, location: { latitude: 6.13, longitude: 1.22 } },
      answer: { actions: [{ type: "texte", texte: "…" }, { type: "lien", texte: "…", bouton: "Ouvrir", url: "https://…" },
        { type: "media", genre: "document", url: "https://…", legende: "…", nom: "facture.pdf" },
        { type: "choix", texte: "…", options: [{ id: "oui", titre: "Oui" }] }, { type: "humain", texte: "…" }], etat: { order: "42" }, profil: { niveau: "B2" }, citer: "wamid.1" },
      rules: "1 to 5 actions; 2 links at most; 3 media at most (genre: image, audio, video, document or sticker; url in https; legende optional, not for audio nor sticker; nom for a document); carte (Reply.card) and rapport (Reply.report) are drawn by Technas and count among the 3 media; "
        + "choix and humain are last; citer: optional, the id of the message the first message quotes; etat: an object replaces the memory, null erases it, absent leaves it; "
        + "profil: the same for what the bot keeps of the person, sent only when it changed. "
        + "preuves: [{ jeton, carte, consentement: true }] and preuves_retirees: [jeton] only when the event carries proofs: { offers: [{ token, url }], mine: [token] }. "
        + "In the event: channel is always there; media is null without a file (and for a bot without medias: true), and media_refused says why (\"too_large\", \"unavailable\"; null otherwise) "
        + "when a file could not come; text is then the caption; reply_to and location are null when absent. Every type that ends with .message has this shape." },
      ...["instagram", "messenger", "telegram"].map((where) => ({
        event: { type: `${where}.message`, channel: where, text: "42", from: `${where}-1784…`, name: "Awa", country: null, timezone: "UTC" },
        answer: { actions: [{ type: "texte", texte: "…" }] },
        rules: "Only for a function whose manifest lists it, on an account where Technas opened the channel. The same event and the same answer as whatsapp.message; "
          + "from is an id, never a phone number. suivre does nothing here." })),
      { event: { type: "technas_chat.message", channel: "technas_chat", text: "42", from: "tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b", name: "Awa", country: null, timezone: "UTC" },
        answer: { actions: [{ type: "texte", texte: "…" }] },
        rules: "A message of Technas Chat. A function whose manifest lists technas_chat.message receives it under this type; another one under whatsapp.message, channel being "
          + "technas_chat either way. from is the account of the person (tc- then a UUID), never a phone number; country is null. No 24-hour window, no status (suivre does "
          + "nothing here), no calls. A function whose manifest also lists technas_chat.groups receives the messages written to the bot in a group, with "
          + "group: {id: tcg- then a UUID, name, size, addressed: mention | reply | choice, sender_is_admin, can_reach_privately}; from and name are then the person who "
          + "wrote, the answer goes to the group, state is the state of the group. In a turn of a group the answer may say audience: prive on an action (it goes to the "
          + "person who wrote, in private; never an id of a person) or, where group.can_show_to_sender is present, audience: auteur (shown in the group to that person only), avis_prive (the sentence left in the group, 200 characters), silencieux: true on choix, and "
          + "{type: groupe, ecriture: fermee | ouverte} (an admin's turn). Where the event says can_update: true, poignee (a handle on the first message) and "
          + "modifier: [{poignee, actions: [one texte or one choix]}] (5 at most; alone, with actions: [], when nothing new is posted)." },
      { event: { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "22890000000" },
        answer: { contenu: { numero: "42", etat: "…" }, liens: [{ texte: "…", bouton: "Ouvrir", url: "https://…" }] },
        rules: "contenu: a text, an object or a list the AI reads; liens: optional, 2 at most." },
      { event: { type: "call.start", call: "k3J9xQ2mZa", channel: "whatsapp | phone | technas_chat", from: "22890000000", country: "TG", language: "fr", timezone: "Africa/Lome", now: 1797000000, state: {} },
        answer: { dire: "Bonjour, ici la boutique. Je vous écoute." }, rules: "dire: 3 to 400 characters, required. sans_ligne: true, the call without the voice model; sans_sons: true, no jingle and no waiting music. etat as for a message. "
          + "channel, in the four call events: where the call takes place (left out by an older Technas: whatsapp). On phone, from is the number of the caller in digits, or "
          + "tel-anonyme-… when it is hidden, and the actions of an answer are not delivered: nothing can be written during a phone call. "
          + "For a bot whose manifest lists call.stream (with flux: { audio, video, images_par_s: 1 to 15, annonce: 10 to 300 characters, optional }), the event also carries "
          + "stream: { id, url: \"wss://bot.technas.fr/fonctions/flux/<id>\", secret, audio, video, images_par_s }: the live stream of the call, read by a WebSocket that sends "
          + "the secret in its Authorization header. call.stream is never sent as an event. When flux carries entrant: { audio, video } (what the server of the bot may send "
          + "into the call), stream also carries send: { audio, video }, what is granted for this call. entrant may carry coupure: false (bot.callStream({ interruptible: false })): "
          + "the sound the server sends keeps playing when the caller cuts in; left out, it is dropped." },
      { event: { type: "call.speech", call: "k3J9xQ2mZa", text: "Où est ma commande ?", turn: 3, elapsed: 42, from: "22890000000", state: {} },
        answer: { dire: "Votre commande part demain.", fin: "raccrocher", actions: [{ type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://…" }] },
        rules: "dire: 1 to 600 characters, required. fin: optional, \"raccrocher\" or \"humain\". actions: optional, 3 texte, lien or media at most. "
          + "silence: true, with dire \"\": nothing is said; attente_s: with it only, 1 to 900. In the event, usage: null or { jetons: { audio_out: 1500 }, modele }. "
          + "With call.show in the manifest, every event of a call carries can_show (true or false), and every answer of a call but the one of call.end may carry "
          + "montrer: { url: \"https://…\", secondes: 1 to 600, optional } to show an image in the video of the call, or montrer: false to take it away; montrer alone "
          + "(no dire) is an answer where nothing has to be said. In place of url, montrer: { canevas: { largeur, hauteur, fond, elements: […] }, secondes } shows a canvas "
          + "that Technas draws (technas/canvas writes it); never url and canevas together." },
      { event: { type: "call.keys", call: "k3J9xQ2mZa", keys: "1234", end: "terminator", turn: 4, elapsed: 50, from: "22890000000", state: {} },
        answer: { dire: "Votre commande 1234 part demain." },
        rules: "keys: 0-9, * and #, 32 at most, without the # that ends them. end: terminator (#), timeout (3 s without a key) or max (32 keys). "
          + "turn: the same counter as call.speech. The answer is that of call.speech." },
      { event: { type: "call.video", call: "k3J9xQ2mZa", image: { data: "<JPEG, base64>", mime: "image/jpeg", width: 640, height: 480 }, at: 12.4, turn: 4, elapsed: 12,
        from: "22890000000", state: {} },
      answer: { dire: "…", fin: "raccrocher" },
      rules: "A video call only. image: one JPEG of the camera of the caller; at: seconds since the call started. The answer is usually {} (nothing to say); "
          + "dire: 1 to 600 characters, said by the voice; fin: optional, raccrocher only. The manifest lists call.video, and may carry camera: { intervalle_s: 1 to 60 }, "
          + "the seconds between two images (5 when absent). One image at a time: the next is skipped while the code has not answered." },
      { event: { type: "call.camera", call: "k3J9xQ2mZa", camera: { on: false }, at: 12.4, turn: 4, elapsed: 12, from: "22890000000", state: {} },
        answer: { dire: "…", fin: "raccrocher" },
        rules: "A video call only. camera.on: false when the caller turned the camera off, true when it is back on; at: seconds since the call started. "
          + "Sent only when the manifest lists call.camera. It is not a turn of the conversation. The answer is the one of call.video." },
      { event: { type: "call.microphone", call: "k3J9xQ2mZa", microphone: { on: false }, at: 12.4, turn: 4, elapsed: 12, from: "22890000000", state: {} },
        answer: { dire: "…", fin: "raccrocher" },
        rules: "Any call, audio or video. microphone.on: false when the caller muted the microphone, true when it is open again; at: seconds since the call started. "
          + "Sent only when the manifest lists call.microphone, which needs neither call.video nor call.camera. It is not a turn of the conversation. "
          + "The answer is the one of call.camera." },
      { event: { type: "call.interrupted", call: "k3J9xQ2mZa", at: 12.4, turn: 4, elapsed: 12, from: "22890000000", state: {} },
        answer: { dire: "…", fin: "raccrocher" },
        rules: "Any call. The caller cut the assistant off, by speaking over it or with a key; at: seconds since the call started. Never during the announcement. "
          + "Sent only when the manifest lists call.interrupted, which needs neither call.stream nor the camera. It is not a turn of the conversation. "
          + "The answer is the one of call.microphone, usually {}." },
      { event: { type: "call.stream_state", call: "k3J9xQ2mZa", stream: { state: "stopped", reason: "stopped", duration: 12 }, turn: 4, elapsed: 31, from: "22890000000", state: {} },
        answer: { dire: "…", flux: "fermer" },
        rules: "A call whose bot asked for the live stream. stream.state: connected, disconnected, refused (another client showed the secret) or stopped (by a person); reason: closed, lost, "
          + "too_large, stopped or closed_by_bot, and duration (seconds), with disconnected and stopped; resumed, with connected. Sent only when the manifest lists "
          + "call.stream_state, which needs call.stream. It is not a turn of the conversation. The answer is the one of call.interrupted, usually {}. "
          + "flux: \"fermer\" ends the live stream; it goes in the answer of every event of a call but call.end." },
      { event: { type: "call.end", call: "k3J9xQ2mZa", reason: "hangup", duration: 95, turns: 6, transcript: [{ who: "caller", text: "…" }, { who: "bot", text: "…" }],
        from: "22890000000", state: {} },
      answer: { actions: [{ type: "texte", texte: "Merci pour votre appel." }] },
      rules: "reason: hangup, silence, bot, handoff, limit or error. An empty object is a valid answer. actions: optional, 3 texte, lien or media at most." },
      { event: { type: "ai.before_reply", text: "horaires", from: "22890000000", state: {} }, answer: { passer: true },
        rules: "{ passer: true }: the AI answers. { actions: […] }: the bot answers (1 to 5 texte, lien, media, humain; no choix; citer as for a message)." },
      { event: { type: "ai.tool_call", tool: "rembourser", arguments: { montant: 150 }, text: "Remboursez-moi", from: "22890000000", state: {} },
        answer: { decision: "refuser", raison: "Un remboursement de plus de 100 est fait par une personne." },
        rules: "decision: \"permettre\", \"refuser\" (with raison, 300 characters at most) or \"modifier\" (with arguments)." },
      { event: { type: "ai.after_reply", text: "Où est ma commande ?", reply: "Elle part demain.", tools: ["etat_commande"], from: "22890000000", state: {} },
        answer: { actions: [{ type: "texte", texte: "Elle part demain.\n\nBoutique Awa" }] },
        rules: "{ passer: true }: the answer leaves as it is. { actions: […] }: replaces it." },
      { event: { type: "ai.unknown", text: "Vous livrez sur Mars ?", reason: "unknown", from: "22890000000", state: {} },
        answer: { actions: [{ type: "texte", texte: "Je note votre question." }, { type: "humain", texte: "Un conseiller vous écrit." }] },
        rules: "reason: unknown, unavailable, no_credits or off. { passer: true }: the handoff of Technas is sent. { actions: […] }: the bot takes over." },
      { event: { type: "task.due", channel: "whatsapp", task: "tsk_…", data: { job: "a1" }, key: "report", attempt: 1, retry: 0, scheduled: 1797000000, due: 1797000300,
        late: 2, can_reply: true, reply_window_s: 85000, blocked: "window_closed | handed_over | null", origin_id: "wamid.…", from: "22890000000", name: "Awa", state: {} },
        answer: { actions: [{ type: "texte", texte: "…" }], citer: "wamid.…", etat: {}, plus_tard: [{ dans_s: 60, data: { job: "a1" }, cle: "report" }],
          annuler: { rappels: ["report"], retours: true } },
        rules: "A reminder asked with plus_tard in the answer to a written message (or to task.due): 1 to 3 { dans_s: 5 to 86400, data: any JSON of 4,096 bytes at most }, "
          + "nothing else. The answer to task.due is the one of whatsapp.message, except that actions may be empty: nothing is sent. etat is kept even when can_reply "
          + "is false. attempt: 1 to 100 in a chain of 24 hours at most; the shortest dans_s is 5 up to the 10th, 30 up to the 30th, 60 after (a shorter one is "
          + "pushed back). cle: optional, 1 to 64 characters among A-Z a-z 0-9 _ . : -, once per list; a new request under a cle that waits for the same person "
          + "replaces it; the event gives it back in key. annuler: { rappels: true or 1 to 20 cle, retours: true or 1 to 20 cle }, read before plus_tard and "
          + "retours, for the person of the event and this function only. retry: 0, then 1 and 2 when the code failed (error, timeout, answer refused) and "
          + "nothing left: played again after 30 s then 120 s, the same event otherwise. plus_tard is also read in the answers to call.start, call.speech and call.keys, never in "
          + "call.end, ai.* and connector.tool. A reminder asked during a call that is still going on comes with channel \"call\" and call (the id of the call): its "
          + "answer is a turn of the voice, { dire: 600 characters at most, fin: absent, raccrocher or humain (with a dire), actions: written messages that leave by "
          + "message if the 24 hours are open, etat, citer, plus_tard, retours }. The voice cannot say it, or the call is over: the dire is written, under the same 24 hours." },
      { event: { type: "task.callback", channel: "whatsapp", task: "9b1e0c47aa21f3d0", data: { job: "a1" }, key: "document", body: { ok: true }, expired: false,
        expires: 1797003600, received: 1797001234, attempt: 1, retry: 0, scheduled: 1797000000, can_reply: true, reply_window_s: 85000,
        blocked: "window_closed | handed_over | null", origin_id: "wamid.…", from: "22890000000", name: "Awa", state: {},
        callbacks: [{ id: "hUE_…", url: "https://bot.technas.fr/fonctions/retours/hUE_…", secret: "…" }] },
        answer: { actions: [{ type: "texte", texte: "…" }], etat: {}, retours: [{ id: "hUE_…", expire_s: 3600, data: { job: "a1" }, cle: "document", signe: false }] },
        rules: "callbacks: 2 return addresses Technas prepares in whatsapp.message, call.start, call.speech, call.keys, task.due and task.callback, when the manifest "
          + "lists task.callback. They are worth "
          + "nothing until the answer claims them in retours: 1 or 2 { id: one of the callbacks of THIS event, once each, expire_s: 30 to 86400, data: any JSON of 4,096 "
          + "bytes at most, cle: optional, signe: true or false }, nothing else. The server then sends POST url with a JSON body (16 KB at most) and no other header; "
          + "the url is the secret (keep it like one). With signe true it also sends X-Technas-Signature: sha256=<hex of the HMAC-SHA256 of the raw body, keyed with "
          + "the secret of the callback> (401 otherwise). task is an opaque mark, never the id. task.callback is the event "
          + "of task.due without due nor late, with body, expired (true: body and received are null), expires and received. Its answer is the one of task.due, "
          + "on the call too (channel \"call\"). The events call.start, call.speech and call.keys also carry callbacks." },
      { event: { type: "whatsapp.status", channel: "whatsapp", id: "wamid.…", key: "q1", status: "sent | delivered | read | failed", at: 1797000060, sent_at: 1797000000,
        error: { code: 131047, title: "Re-engagement message" }, reply_window_until: 1797085500, from: "22890000000", name: "Awa", country: "TG", language: "fr",
        timezone: "Africa/Lome", now: 1797000000, state: {} },
        answer: { etat: {} },
        rules: "Only for a function whose manifest lists whatsapp.status (with whatsapp.message), and only for a reply that asked for it with suivre: \"<key>\" "
          + "(1 to 64 characters among A-Z a-z 0-9 _ . : -) in its answer to whatsapp.message, task.due or task.callback. Meta then tells how the LAST message of that "
          + "reply went: sent, delivered, read, failed (error: its code and title; null otherwise). statuts in the manifest keeps only some (none: the four). Each status "
          + "comes once, in the order Meta sends them, which is not always sent then delivered then read. read NEVER comes when the person turned read receipts off: "
          + "never wait for it, never make it a condition. The answer sends nothing: {} or {etat}. reply_window_until (also in whatsapp.message, task.due and "
          + "task.callback): until when a free message may still go, in seconds since 1970, null once closed." },
      { event: { type: "channel.connected", channel: "instagram | messenger | whatsapp", account: { id: "17841400000000001", name: "salon.awa" }, timezone: "UTC", now: 1797000000 },
        answer: {},
        rules: "Only for a function whose manifest lists channel.connected, when the owner of an account accepted a link of functions.channels.link. Nobody wrote: "
          + "there is no from, and the answer sends nothing ({} or {etat})." },
      { event: { type: "account.changed", change: "linked | unlinked | cancelled", channel: "telegram", account_id: "acc_0123456789abcdef01234567",
        account: { id: "acc_0123456789abcdef01234567", linked: true, channels: ["whatsapp", "telegram"] }, from: "telegram-5550001234", language: "fr",
        timezone: "Africa/Lome", now: 1797000000, state: {} },
        answer: {},
        rules: "Only for a function whose manifest has liaison: true and lists account.changed. One call per conversation (from) that joined or left account_id, once more "
          + "when the code failed; account is what it has now. The answer sends nothing: {} or {etat, profil}. In the answer to a written message, liaison is proposer "
          + "(send a code), gerer (the screen of Technas), delier (this channel leaves), delier:<channel> or delier_tout (Technas asks to confirm)." },
      { event: { type: "schedule.run", schedule: "morning", run: "morning-1797321600", scheduled: 1797321600, cron: "0 8 * * *", late: 2, retry: 0,
        timezone: "Africa/Lome", language: "fr", now: 1797321602 },
        answer: { envois: [{ a: "22890000001", actions: [{ type: "texte", texte: "Good morning Awa." }] }] },
        rules: "Only for a function whose manifest lists planifiees (1 to 5 tasks { nom, cron, fuseau }, 15 minutes apart at least) and schedule.run. Nobody wrote: "
          + "no text, no state, no profile. The answer is {} (nothing to send) or { envois: [{ a: \"<number>\", actions: […] }] }: 50 people at most, each once, "
          + "the actions of whatsapp.message without humain. A send goes only to a person whose 24 hours of WhatsApp are open with this account; the others are "
          + "counted in technas logs, never sent. run is the same for the tries of one run (retry 0, then 1 and 2 after a failure); a run more than 1 hour late "
          + "is skipped, not caught up." },
      { event: { type: "web.request", id: "3f9a…", method: "GET", path: "/api/tarifs", query: { jour: "2026-12-20" },
        headers: { "accept-language": "fr", "content-type": "application/json", "user-agent": "…" }, body: null, visitor: "v_3f9a…", origin: "https://example.com",
        language: "fr", timezone: "Africa/Lome", now: 1797000000 },
      answer: { status: 200, json: [{ code: "vidange", price: 15000 }] },
      rules: `A web app (technas/web), never mixed with the events above. In the manifest, web.routes: 1 to ${WEB.routes}, method among GET, POST, PUT, PATCH, DELETE, no route twice; `
        + `web.origines: 0 to ${WEB.origins} addresses (https://host, or http://localhost:PORT for a try), or ["*"] alone. status: a whole number from 200 to 599, except 204 and 304; `
        + `json: required (null is allowed), ${WEB.responseBytes / 1024} KB at most; nothing else in the answer (no etat: a request has no conversation).` },
    ],
    web_manifest: { nom: "garage_api", runtime: "node", entree: "web.mjs", evenements: ["web.request"],
      web: { routes: [{ method: "GET", path: "/api/tarifs" }, { method: "GET", path: "/api/tarifs/{code}" }, { method: "POST", path: "/api/rendez-vous" }],
        origines: ["https://example.com"] }, delai_s: 3, fuseau: "Africa/Lome", langue: "fr", reseau: [] },
    ctx: ["secrets", "log(...)", "deadline", "function", "version"],
  },
  mcp: {
    command: "technas mcp",
    config: { mcpServers: { technas: { command: "technas", args: ["mcp"], env: { TECHNAS_SECRET: "tps_test_…" } } } },
    note: "No MCP tool sets a secret: its value never passes through an agent. The agent gives the person the command to run: "
      + "technas secrets set <name> <KEY>.",
  },
  update: {
    notice: "After a command, at most once a day, the command reads the tags of the public repository and says on stderr when a newer version exists. "
      + "Nothing about you is sent. Never with --json, never when stderr is not a terminal, never for guide and mcp. Off: TECHNAS_NO_UPDATE_CHECK=1, or CI.",
    command: "technas upgrade",
  },
});

/** What to do about an error code, in one sentence. */
export function remedy(code, status = 0) {
  if (code === "unavailable") {
    return status ? "Not available for now. If the message names something to open for your account (the web, calls, handoffs), ask Technas; otherwise run the same command again later." : "Check your connection, then run the same command again.";
  }
  const found = GUIDE.errors.find((error) => error.code === code);
  return found ? `${found.fix}.` : null;
}

const wrap = (text, indent, width = 100) => {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      lines.push(indent + line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(indent + line);
  return lines.join("\n");
};
const label = (o) => `${o.flags.join(", ")}`;

const NO_STYLE = { bold: (text) => text, dim: (text) => text };

/** The help of one command: usage, arguments, options, examples. `paint`: the styles of a terminal (titles in bold, examples dim). */
export function commandHelp(name, paint = NO_STYLE) {
  const found = GUIDE.commands.find((c) => c.name === name);
  if (!found) return null;
  const rows = [...found.arguments.map((a) => [a.name, a.help]), ...found.options.map((o) => [label(o), o.help])];
  const width = Math.max(0, ...rows.map(([left]) => left.length));
  return [`${paint.bold("usage:")} ${found.usage}`, "", wrap(found.summary, ""),
    "", paint.bold("arguments and options:"), ...rows.map(([left, help]) => wrap(help, " ".repeat(width + 4)).replace(/^ +/, `  ${left.padEnd(width)}  `)),
    "", paint.bold("examples:"), ...found.examples.map((e) => paint.dim(`  ${e}`)), "",
    found.needs_secret ? "Reads the secret from TECHNAS_SECRET, else the key kept by `technas login`." : "Works without a secret.", ""].join("\n");
}

// One of the two chapters that share a shape: voice calls, and the steps around the AI.
function section(out, part, fallbacks, code) {
  out.push(wrap(part.summary, ""), "", ...part.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")));
  for (const h of part.handlers) out.push(wrap(`bot.${h.method} receives ${h.receives}. Returns: ${h.returns}.`, "    ").replace(/^ {4}/, "  "), code(`      $ ${h.try}`));
  if (part.rules) out.push("", ...part.rules.map((rule) => wrap(rule, "  ").replace(/^ {2}/, "- ")));
  out.push("", "To know before you build on it:", ...part.honest.map((line) => wrap(line, "  ").replace(/^ {2}/, "- ")),
    "", fallbacks, ...part.fallbacks.map((f) => wrap(`${f.when}: ${f.then}.`, "  ").replace(/^ {2}/, "- ")));
}

/** The whole guide, as text. `paint`: the styles of a terminal (titles in bold, code dim). */
export function guideText(paint = NO_STYLE) {
  const g = GUIDE;
  const code = (line) => (line.trim() ? paint.dim(line) : line);
  const out = [paint.bold(`TECHNAS HOSTED BOTS, THE GUIDE (technas ${g.version}, node)`), "", wrap(g.summary, ""), ""];
  const title = (name) => out.push("", paint.bold(name.toUpperCase()), paint.bold("=".repeat(name.length)));

  title("1. From the empty folder to the rollback");
  g.steps.forEach((step, i) => {
    out.push(wrap(step.do, "    ").replace(/^ {4}/, `${String(i + 1).padStart(2)}. `));
    if (step.command) out.push(code(`      ${step.command}`));
  });

  title("2. The bot you write");
  out.push("", ...g.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")), wrap(g.tool_parameters.rule, ""),
    wrap(`Types: ${Object.entries(g.tool_parameters.types).map(([js, schema]) => `${js} (${schema})`).join(", ")}.`, ""));
  for (const cls of g.classes) {
    out.push("", `${paint.bold(cls.name)}: ${cls.constructor}`, wrap(cls.summary, "    "));
    for (const m of cls.members) out.push(`  .${m.signature}`, ...(m.summary ? [wrap(m.summary, "        ")] : []));
  }
  out.push("", "Errors of technas/bot (each message says what is wrong and what to do):", ...g.exceptions.map((e) => wrap(`${e.name}: ${e.summary}`, "  ")));

  title("3. The commands");
  out.push(wrap("Every command takes --json (the result as data) and exits with 0 (worked), 1 (error) or 2 (wrong command line). "
    + "`technas <command> --help` shows one command.", ""),
  wrap("A run is shown as a conversation: `Test › …` then `Bot › …` for a message; a file a person sends as `[image photo.jpg · 120.4 KB]` before its caption, "
    + "a place as `[location 6.13, 1.22]`; a file the bot sends as `[image] https://…` with its caption under it; `replying to <id>` under a message that answers "
    + "one message in particular; `Caller › …` then `Bot (voice) › …` for a call, with the written messages it "
    + "sends and how the call goes on; `AI › tool(arguments)` then allowed, denied or replaced for a tool call; and what Technas does when your code "
    + "returns nothing (left to the Technas AI, sent as it is, the Technas handover is sent). Under a hand-off, `handed to your team` says what happens next in production. --raw prints the answer as it travels.", ""),
  wrap(`On a terminal the command draws: colours, steps that tick as they finish, a run shown as a conversation. --no-color: ${COLOR_OPTION.help.slice("no colour. ".length)}. `
    + "In a pipe, a file or CI the same lines are written without any control character.", ""));
  for (const c of g.commands) {
    out.push("", paint.bold(wrap(c.usage.replace(" [-h] [--json] [--no-color]", ""), "        ").replace(/^ {8}/, "")), wrap(c.summary, "    "));
    for (const o of c.options) if (!["--json", "--no-color"].includes(o.flags[0])) out.push(wrap(`${label(o)}: ${o.help}`, "      ").replace(/^ {6}/, "    "));
    out.push(...c.examples.map((e) => code(`    $ ${e}`)));
  }

  title("4. In a WhatsApp flow");
  out.push("import { replyWithFunction, aiWithFunctions } from \"technas/whatsapp\";   (in a step that waits for free text)");
  for (const way of g.flow) out.push(wrap(`${way.want}: ${way.node}. ${way.note}`, "    ").replace(/^ {4}/, "  "));

  title("5. Voice calls");
  section(out, g.calls, "What happens when your code is slow or crashes (Technas decides, never silence):", code);
  const { modes, stream, show, canvas } = g.calls;
  out.push("", paint.bold("An image in the video of a call, shown by the bot itself"), wrap(show.summary, ""), wrap(show.status, ""),
    "", ...show.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    ...show.rules.map((rule) => wrap(rule, "    ").replace(/^ {4}/, "  - ")));
  out.push("", paint.bold("The canvas: the screen of a call, drawn from your code"), wrap(canvas.summary, ""), wrap(canvas.status, ""),
    "", ...canvas.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    "Your own screen, object by object:", "", ...canvas.own.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    ...canvas.rules.map((rule) => wrap(rule, "    ").replace(/^ {4}/, "  - ")),
    "", "The objects of technas/canvas:", ...canvas.classes.map((one) => wrap(`${one.name}: ${one.constructor}`, "    ").replace(/^ {4}/, "  ")));
  out.push("", paint.bold("The live stream of a call, read by your server"), wrap(stream.summary, ""), wrap(stream.status, ""),
    "", ...stream.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    "Your server (not the hosted bot):", "", ...stream.reader.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    "Your server talks in the call (bot.callStream({ sendAudio: true })):", "", ...stream.sender.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    ...stream.rules.map((rule) => wrap(rule, "    ").replace(/^ {4}/, "  - ")), wrap(stream.frame, ""));
  out.push("", paint.bold("Your code, or our AI with your tools"), wrap(modes.summary, ""),
    ...modes.choose.map((one) => wrap(`${one.mode}: choose it when ${one.when}.`, "    ").replace(/^ {4}/, "  ")),
    "", ...modes.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    ...modes.rules.map((rule) => wrap(rule, "    ").replace(/^ {4}/, "  - ")));

  title("6. Around the Technas AI");
  section(out, g.ai_hooks, "What happens when your code is slow or crashes:", code);

  title("7. Files, quotes, places and channels");
  section(out, g.media, "What happens when a file fails:", code);

  out.push("", paint.bold("Come back later: ctx.later and bot.onDue"));
  section(out, g.media.later, "What happens when a reminder fails:", code);

  out.push("", paint.bold("A server that calls back: ctx.callback and bot.onCallback"));
  section(out, g.media.callback, "What happens when a return address fails:", code);

  out.push("", paint.bold("On a schedule: bot.onSchedule and ctx.send"));
  section(out, g.media.schedule, "What happens when a run fails:", code);

  title("8. Hand-offs to your team");
  const h = g.handoffs;
  out.push(wrap(h.summary, ""), "", "What happens in production, exactly:", ...h.what_happens.map((line, i) => wrap(line, "     ").replace(/^ {5}/, `  ${i + 1}. `)),
    "", ...h.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    ...h.commands.flatMap((c) => [code(`    $ ${c.command}`), wrap(c.does, "        ")]),
    "", "To know before you build on it:", ...h.honest.map((line) => wrap(line, "  ").replace(/^ {2}/, "- ")),
    "", wrap(h.sdk.summary, ""), "", ...h.sdk.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")),
    ...h.sdk.members.map((line) => wrap(line, "  ").replace(/^ {2}/, "- ")));

  title("9. On the server");
  const s = g.server;
  out.push(`Node ${s.node} or Python ${s.python}, ${s.architecture}, ${s.memory_mb} MB.`, `The clock: ${s.clock}.`, wrap(s.packages, ""), wrap(s.module, ""), wrap(s.sdk, ""), wrap(s.payment, ""),
    wrap("When the code crashes, is too slow or answers wrong, the person receives the fallback of the bot: never silence.", ""));

  title("10. The limits");
  out.push(...g.limits.filter((l) => l.text.split(" ").length > 5).map((l) => wrap(l.text, "  ").replace(/^ {2}/, "- ")));

  title("11. Errors and what to do");
  out.push(...g.errors.map((e) => wrap(`${e.code} (${e.where}): ${e.meaning} Do: ${e.fix}.`, "  ").replace(/^ {2}/, "- ")),
    "", "The outcome of a run (technas logs, technas invoke):",
    ...g.outcomes.map((o) => wrap(`${o.outcome}: ${o.meaning}${o.fix ? ` Do: ${o.fix}.` : ""}`, "  ").replace(/^ {2}/, "- ")));

  title("12. From an agent (MCP), and staying up to date");
  out.push(wrap("technas mcp is an MCP server on standard input and output. Configuration:", ""), code(`    ${JSON.stringify(g.mcp.config)}`), wrap(g.mcp.note, ""), wrap(g.update.notice, ""), code(`    ${g.update.command}`));

  title("13. The wire format");
  out.push(wrap(g.wire.note, ""), `technas.json: ${JSON.stringify(g.wire["technas.json"])}`, `The manifest sent (written by the Bot): ${JSON.stringify(g.wire.manifest)}`,
    wrap(g.wire.manifest_rules, ""), wrap(g.wire.profile, ""));
  for (const exchange of g.wire.events) out.push(`Receives: ${JSON.stringify(exchange.event)}`, `Answers:  ${JSON.stringify(exchange.answer)}`, wrap(exchange.rules, "          "));
  out.push(`A bare handle receives ctx with: ${g.wire.ctx.join(", ")}.`);

  title("14. A web app: a request comes in, JSON goes out");
  const w = g.web;
  out.push(wrap(w.summary, ""), "", ...w.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")));
  for (const cls of w.classes) {
    out.push("", `${paint.bold(cls.name)}: ${cls.constructor}`, wrap(cls.summary, "    "));
    for (const m of cls.members) out.push(`  .${m.signature}`, ...(m.summary ? [wrap(m.summary, "        ")] : []));
  }
  out.push("", wrap(w.context, ""), "", ...w.commands.flatMap((c) => [code(`    $ ${c.command}`), wrap(c.does, "        ")]),
    "", "What the visitor receives when a request is not answered by your handler:", ...w.refusals.map((r) => wrap(`${r.when}: ${r.then}.`, "  ").replace(/^ {2}/, "- ")),
    "", "To know before you build on it:", ...w.honest.map((line) => wrap(line, "  ").replace(/^ {2}/, "- ")),
    "", `The manifest sent (written by the App): ${JSON.stringify(g.wire.web_manifest)}`,
    "What the code receives and answers is in chapter 13, under \"web.request\".", "");
  return out.join("\n");
}
