// `technas mcp`: the `technas` command for a coding agent, as an MCP server on standard input and output.
//
//   { "mcpServers": { "technas": { "command": "technas", "args": ["mcp"], "env": { "TECHNAS_SECRET": "tps_test_…" } } } }
//
// JSON-RPC 2.0, one message per line (`initialize`, `ping`, `tools/list`, `tools/call`). Written by hand: no dependency.
// Each tool runs the command of the same name with --json and returns what it printed.
//
// No tool sets a secret: the value of a secret must never pass through an agent. The agent gives the person the command
// to run (`technas secrets set <name> <KEY>`), and the person runs it.
import { Readable } from "node:stream";

import { VERSION } from "./functions.js";

/** The versions of the protocol this server speaks; the first is the one offered to an unknown client. */
export const PROTOCOLS = Object.freeze(["2025-06-18", "2025-03-26", "2024-11-05"]);

const NAME = { type: "string", description: "The name of the bot: a lowercase letter, then 1 to 31 lowercase letters, digits or underscores", pattern: "^[a-z][a-z0-9_]{1,31}$" };
const DIRECTORY = { type: "string", description: "The folder of the bot (absolute, or relative to where the server runs)" };
const text = (description, more = {}) => ({ type: "string", description, ...more });
const yes = (description) => ({ type: "boolean", description });

// What technas_run and technas_invoke play: the same keys as the python server.
const PLAY = {
  message: text("A person writes this text"),
  choice: text("A person picks this choice (the id given to Reply.choices)"),
  media: text("A person sends this file (bot.onMedia), `message` being its caption. With technas_run: the path of a file of this machine. "
    + "With technas_invoke: an https:// address the hosted bot reads"),
  reply_to: text("The person answers this message in particular: its id (message.replyTo.id)"),
  location: text("The person shares a place: a latitude, a comma, a longitude, e.g. 6.13,1.22"),
  state: { type: "object", description: "The memory of the conversation to start from" },
  tool: text("The AI calls this tool (instead of message or choice)"),
  arguments: { type: "object", description: "The arguments of the tool (`tool` or `tool_call`), e.g. {\"numero\": \"42\"}" },
  call_start: yes("A person calls the number (bot.onCallStart): reads the greeting. No call is placed"),
  call_speech: text("The caller says this (bot.onCallSpeech)"),
  call_keys: text("A voice call: the caller presses these keys, 0-9 and *, 32 at most, then # (bot.onCallKeys); \"\" for a # alone"),
  keys_end: text("With call_keys: how the keys ended, terminator (the caller pressed #, default), timeout (3 seconds without a key) or max (32 keys)",
    { enum: ["terminator", "timeout", "max"] }),
  call_video: text("A video call: the bot receives this image of the camera of the caller, the path of a JPEG file of this machine (bot.onCallVideo). The image is never printed"),
  video_at: { type: "number", minimum: 0, description: "With call_video: seconds since the call started when the image was taken" },
  call_camera: text("A video call: the caller turns the camera off, or back on (bot.onCallCamera)", { enum: ["on", "off"] }),
  camera_at: { type: "number", minimum: 0, description: "With call_camera: seconds since the call started when the camera changed" },
  call_microphone: text("A call, audio or video: the caller mutes the microphone, or opens it again (bot.onCallMicrophone)", { enum: ["on", "off"] }),
  microphone_at: { type: "number", minimum: 0, description: "With call_microphone: seconds since the call started when the microphone changed" },
  call_interrupted: yes("A call: the caller cuts the assistant off, by speaking over it or with a key (bot.onCallInterrupted). Nobody speaks"),
  can_show: yes("With a turn of a call: the call can show an image (canShow), as a video call on Technas Chat for a bot with bot.callShow(); the answer says what the bot shows"),
  interrupted_at: { type: "number", minimum: 0, description: "With call_interrupted: seconds since the call started when the caller cut in" },
  call_stream_state: text("A call: your server connected to the live stream, left it, another client was refused, or a person stopped it (bot.onCallStream). No call is placed",
    { enum: ["connected", "disconnected", "refused", "stopped"] }),
  call_stream: yes("technas_run only: a call starts and its live stream is served on this machine, as Technas sends it, for the reader of the person's server "
    + "(bot.callStream). The bot receives call.stream; the secret is never printed. It waits for the reader, up to two minutes"),
  stream_audio: text("With call_stream: the sound replayed, the path of a WAV file of this machine (16-bit PCM, mono, 16,000 Hz); silence without it"),
  stream_video: text("With call_stream: the image repeated, the path of a JPEG file of this machine; a small grey image without it"),
  stream_seconds: { type: "number", exclusiveMinimum: 0, maximum: 3600, description: "With call_stream: how long the stream plays once the reader connects (the length of the WAV file, else 10)" },
  call_end: yes("The call is over (bot.onCallEnd)"),
  due: { description: "A reminder asked with ctx.later is due (bot.onDue): its data, any JSON value, e.g. {\"job\": \"a1\"} (null for none)" },
  attempt: { type: "integer", minimum: 1, maximum: 100, description: "With due or callback: its place in the chain, 1 (default) to 100" },
  key: text("With due or callback: the key it was asked under (ctx.later({ key }), ctx.callback({ key })), e.g. report"),
  callback: { description: "A return address asked with ctx.callback was called (bot.onCallback): the body the server sent, any JSON value, e.g. {\"ok\": true} "
    + "(null for an empty body); its data in `data`" },
  expired: yes("With callback (null): nobody called the address in time"),
  channel: text("Where the person writes: whatsapp (default), instagram or messenger (a bot that declares them with new Bot(name, { channels: [...] })). "
    + "With due or callback, also call (the person is still on the call that asked it: the voice says the answer; technas_run only)",
  { enum: ["whatsapp", "instagram", "messenger", "telegram", "technas_chat", "call"] }),
  reason: text("With call_end: hangup, silence, bot, handoff, limit or error. With unknown: unknown, unavailable, no_credits or off"),
  before_reply: text("A message is about to reach the Technas AI (bot.beforeReply). No model is called"),
  tool_call: text("The Technas AI is about to call this tool (bot.onToolCall decides). The tool is not run. `message` is then the question of the person"),
  after_reply: text("The Technas AI wrote this answer (bot.afterReply). `message` is then the question of the person"),
  unknown: text("The Technas AI does not answer this message (bot.onUnknown)"),
  sender: text("The number of the person, digits only (default 22890000000)"),
  get: text("For a web app (technas/web): a visitor sends GET on this path, e.g. /api/tarifs?jour=2026-12-20 (what follows the ? is the query)"),
  post: text("For a web app: a visitor sends POST on this path, with `data` as the body"),
  put: text("For a web app: a visitor sends PUT on this path, with `data` as the body"),
  patch: text("For a web app: a visitor sends PATCH on this path, with `data` as the body"),
  delete: text("For a web app: a visitor sends DELETE on this path"),
  data: { description: "With post, put or patch: the body of the request, a JSON object or a list. With callback: what ctx.callback({ data }) gave" },
  origin: text("With a request of a web app: the site whose page asks, as a browser sends it, e.g. https://example.com"),
};
const TEXTS = ["message", "choice", "media", "reply_to", "location", "tool", "sender", "call_speech", "call_keys", "keys_end", "call_video", "call_camera", "call_microphone", "call_stream_state", "stream_audio", "stream_video", "reason", "channel", "key",
  "before_reply", "tool_call", "after_reply", "unknown", "get", "post", "put", "patch", "delete", "origin"];

const secretRefusal = (name, key) => "No MCP tool sets a secret: its value must never pass through an agent. Ask the person to run this "
  + "in their own terminal (the value is read on standard input, never an argument):\n"
  + `    technas secrets set ${name} ${key}\n`
  + `To remove one: technas secrets unset ${name} ${key}. To see the names: the technas_secrets_list tool.`;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const given = (args, key) => args[key] !== undefined && args[key] !== null;
const flag = (key) => `--${key.replaceAll("_", "-")}`;

// A tool call that cannot run, said in one sentence the agent can act on.
class Refused extends Error {}
// A tool that does not exist: an error of the protocol, not of a tool.
class UnknownTool extends Error {}

function word(args, key, required = true) {
  const value = args[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new Refused(`\`${key}\` is required.`);
    return null;
  }
  if (typeof value !== "string") throw new Refused(`\`${key}\` is a string.`);
  if (value.startsWith("-")) throw new Refused(`\`${key}\` cannot start with a dash.`);
  return value;
}

function whole(args, key) {
  const value = args[key];
  if (!Number.isInteger(value) || value < 1) throw new Refused(`\`${key}\` is a whole number, 1 or more.`);
  return String(value);
}

function play(args) {
  const argv = [];
  for (const key of TEXTS) {
    if (!given(args, key)) continue;
    if (typeof args[key] !== "string") throw new Refused(`\`${key}\` is a string.`);
    argv.push(flag(key), args[key]);
  }
  for (const key of ["call_start", "call_stream", "call_interrupted", "can_show", "call_end", "expired"]) {
    if (given(args, key) && typeof args[key] !== "boolean") throw new Refused(`\`${key}\` is true or false.`);
    if (args[key]) argv.push(flag(key));
  }
  // null is a value here: a reminder without data, a return address called with an empty body.
  for (const key of ["due", "callback"]) if (args[key] !== undefined) argv.push(flag(key), JSON.stringify(args[key]));
  if (given(args, "attempt")) argv.push("--attempt", whole(args, "attempt"));
  for (const key of ["video_at", "camera_at", "microphone_at", "interrupted_at", "stream_seconds"]) {
    if (!given(args, key)) continue;
    if (typeof args[key] !== "number" || !Number.isFinite(args[key])) throw new Refused(`\`${key}\` is a number of seconds.`);
    argv.push(flag(key), String(args[key]));
  }
  if (given(args, "data")) {
    if (typeof args.data !== "object") throw new Refused("`data` is an object or a list.");
    argv.push("--data", JSON.stringify(args.data));
  }
  if (given(args, "state")) {
    if (!isObject(args.state)) throw new Refused("`state` is an object.");
    argv.push("--state", JSON.stringify(args.state));
  }
  const values = args.arguments ?? {};
  if (!isObject(values)) throw new Refused("`arguments` is an object, e.g. {\"numero\": \"42\"}.");
  const guarded = given(args, "tool_call");
  for (const [key, value] of Object.entries(values)) {
    // With `tool`, the bot reads a text as the type the tool declares. With `tool_call`, the guard receives each value
    // with the type given here.
    argv.push("--arg", `${key}=${typeof value === "string" && !guarded ? value : JSON.stringify(value)}`);
  }
  return argv;
}

/** One MCP tool: the command it runs, and what it takes. */
class Tool {
  constructor(name, description, properties, argv, { required = [], readOnly = false, destructive = false } = {}) {
    this.name = name;
    this.description = description;
    this.properties = properties;
    /** The command line these arguments make. */
    this.argv = argv;
    this.required = required;
    /** True when the tool changes nothing, here or at Technas. */
    this.readOnly = readOnly;
    /** True when what it does cannot be undone. */
    this.destructive = destructive;
    Object.freeze(this);
  }

  describe() {
    return { name: this.name, description: this.description,
      inputSchema: { type: "object", properties: this.properties, additionalProperties: false, ...(this.required.length ? { required: this.required } : {}) },
      annotations: { readOnlyHint: this.readOnly, destructiveHint: this.destructive } };
  }
}

const valued = (args, key) => (args[key] ? [flag(key), word(args, key)] : []);
const switched = (args, key) => (args[key] === true ? [flag(key)] : []);
// Written --note=…: a note that starts with a dash stays a note.
function noted(args) {
  if (!given(args, "note")) return [];
  if (typeof args.note !== "string") throw new Refused("`note` is a string.");
  return args.note.trim() ? [`--note=${args.note}`] : [];
}
function tracked(args, key) {
  if (!given(args, key)) return [];
  if (!["internal", "external", "production"].includes(args[key])) throw new Refused(`\`${key}\` is internal, external or production.`);
  return [`--${key}=${args[key]}`];
}
const inFolder = { required: ["directory"] };
const ofBot = { required: ["name"] };

/** The tools of the server: the same fourteen as the python command. */
export const TOOLS = Object.freeze([
  new Tool("technas_guide",
    "Read this first. The whole guide to hosted WhatsApp bots, offline: how to write a bot with technas/bot (Bot, Reply, tools, memory, choices, voice "
      + "calls with Say, steps into the Technas AI), every command, every limit, every error and what to do about it.",
    { format: text("text (default) or json (the same as data)", { enum: ["text", "json"] }) },
    (a) => ["guide", ...(a.format === "json" ? ["--json"] : [])], { readOnly: true }),
  new Tool("technas_init",
    "Create a bot to start from in a folder: technas.json and its code. Never replaces a file. `more` writes the complete, commented model (several "
      + "messages, link, choices, memory, hand-off, typed tools, secret, a voice call, the steps into the Technas AI, a second file, tests), written with "
      + "constants (Timezone, Language) and no magic string.",
    { directory: DIRECTORY, runtime: text("node (default) or python", { enum: ["node", "python"] }),
      name: { ...NAME, description: "The name of the bot (default: the name of the folder)" }, more: yes("Write the complete, commented model"), menu: yes("Write a menu instead: choices, a sub-menu, a number kept, its tests. Not with `more` or `web`"),
      web: yes("A JSON API instead of a bot (technas/web): web.mjs with three routes, a typed body and its tests. Not with `more`") },
    (a) => ["init", word(a, "directory"), ...valued(a, "runtime"), ...valued(a, "name"), ...switched(a, "more"), ...switched(a, "menu"), ...switched(a, "web")], inFolder),
  new Tool("technas_check",
    "Verify everything deploy verifies for the bot of a folder (it loads, manifest, limits, packages, archive) and send nothing. Run it after each change, "
      + "before technas_deploy.",
    { directory: DIRECTORY }, (a) => ["check", word(a, "directory")], { ...inFolder, readOnly: true }),
  new Tool("technas_run",
    "Play the bot of a folder on this machine, with no key and no deploy: give `message` and/or `choice`, or `tool` with `arguments`; for a file a person "
      + "sends, `media` (a path here), with `reply_to` and `location` when wanted; for a voice call, `call_start`, `call_speech`, `call_keys` (with "
      + "`keys_end`), `call_video` (with `video_at`), `call_camera` (with `camera_at`), `call_microphone` (with `microphone_at`), `call_interrupted` (with `interrupted_at`), `call_stream_state`, each with `can_show` for a call that can show an image, `call_stream` (the live stream of a call served here, with `stream_audio`, `stream_video`, `stream_seconds`) or `call_end`; for a step into the Technas AI, `before_reply`, `tool_call` with `arguments`, `after_reply` or `unknown`; for a reminder "
      + "asked with ctx.later, `due` (its data) with `attempt`; for a return address of ctx.callback, `callback` (the body) with `data`, or `expired`. No call "
      + "is placed and no model is called. The memory of the conversation is kept between two runs (per sender) unless `state` is given. Secrets are not taken "
      + "here: a bot that reads one is run by the person, with `technas run <folder> --secret KEY=test-value`. For a web app (technas/web): one request, with "
      + "`get`, or `post`, `put` or `patch` with `data`, or `delete`; the answer is {\"status\", \"json\"}. The local server (`technas run <folder> --web`) is "
      + "started by the person: it runs until stopped.",
    { directory: DIRECTORY, ...PLAY }, (a) => ["run", word(a, "directory"), ...play(a)], inFolder),
  new Tool("technas_deploy", "Put the bot of a folder in service, as a new version (needs TECHNAS_SECRET). Run technas_check first.",
    { directory: DIRECTORY, no_key: yes("For a bot with { sdk: true }: do not store TECHNAS_SECRET as a secret of the bot"),
      note: text("What this version changes, for the person and their team", { maxLength: 500 }),
      track: text("Give the version to a test only: internal (the team) or external (invited people). Default: production", { enum: ["internal", "external", "production"] }) },
    (a) => ["deploy", word(a, "directory"), ...switched(a, "no_key"), ...noted(a), ...tracked(a, "track")], inFolder),
  new Tool("technas_list", "The bots in service on this account.", {}, () => ["list"], { readOnly: true }),
  new Tool("technas_versions", "The versions kept for a bot, and the one in service.", { name: NAME }, (a) => ["versions", word(a, "name")], { ...ofBot, readOnly: true }),
  new Tool("technas_tracks", "The tests of a bot and its production: the version, the testers and the last 30 days of each, the link to share, and what the testers wrote.",
    { name: NAME }, (a) => ["tracks", word(a, "name")], { ...ofBot, readOnly: true }),
  new Tool("technas_promote", "Move the version of a test up, as it was tested, without a new deploy. To production, everyone gets it: ask the person first.",
    { name: NAME, from: text("The test it comes from", { enum: ["internal", "external"] }), to: text("Where it goes", { enum: ["external", "production"] }) },
    (a) => ["promote", word(a, "name"), ...tracked(a, "from"), ...tracked(a, "to")], { required: ["name", "from", "to"] }),
  new Tool("technas_rollback", "Put an earlier version of a bot back in service (default: the previous one).",
    { name: NAME, version: { type: "integer", minimum: 1, description: "The version to go back to" } },
    (a) => ["rollback", word(a, "name"), ...(given(a, "version") ? [whole(a, "version")] : [])], ofBot),
  new Tool("technas_logs", "The last runs of a bot: outcome, duration, what ctx.log wrote.",
    { name: NAME, limit: { type: "integer", minimum: 1, maximum: 100, description: "How many runs (default 20)" } },
    (a) => ["logs", word(a, "name"), ...(given(a, "limit") ? ["-n", whole(a, "limit")] : [])], { ...ofBot, readOnly: true }),
  new Tool("technas_invoke",
    "Run the version in service once, as a person's message would, and read its answer. Sends nothing to anyone. Give `message` and/or `choice`, or `tool` "
      + "with `arguments`; for a file a person sends, `media` (an https:// address); for a voice call, `call_start`, `call_speech`, `call_keys` (with "
      + "`keys_end`), `call_video` (with `video_at`), `call_camera` (with `camera_at`), `call_microphone` (with `microphone_at`), `call_interrupted` (with `interrupted_at`), `call_stream_state`, each with `can_show` for a call that can show an image, or `call_end`; for a step into the Technas AI, `before_reply`, `tool_call` with `arguments`, `after_reply` or `unknown`; for a reminder "
      + "asked with ctx.later, `due` (its data) with `attempt`; for a return address of ctx.callback, `callback` (the body) with `data`, or `expired`. No call "
      + "is placed and no model is called. For a web app (technas/web): one request, with `get`, or `post`, `put` or `patch` with `data`, or `delete`.",
    { name: NAME, ...PLAY }, (a) => ["invoke", word(a, "name"), ...play(a)], ofBot),
  new Tool("technas_remove", "Delete a bot, its versions and its secrets. This cannot be undone: ask the person first.",
    { name: NAME }, (a) => ["remove", word(a, "name")], { ...ofBot, destructive: true }),
  new Tool("technas_secrets_list",
    "The NAMES of the secrets of a bot (never their values). To set one, the person runs `technas secrets set <name> <KEY>` in their own terminal: no tool does it.",
    { name: NAME }, (a) => ["secrets", "list", word(a, "name")], { ...ofBot, readOnly: true }),
]);

// Where a command writes when a tool runs it: never a terminal.
function sink() {
  let written = "";
  return { isTTY: false, write(chunk) { written += chunk; return true; }, get text() { return written.trim(); } };
}

const result = (said, failed = false) => ({ content: [{ type: "text", text: said }], isError: failed });

// Runs one tool and gives an MCP tool result.
async function call(name, args, io) {
  if (!isObject(args)) return result("`arguments` is an object.", true);
  if (typeof name === "string" && name.startsWith("technas_secret") && name !== "technas_secrets_list") {
    return result(secretRefusal(typeof args.name === "string" ? args.name : "<name>", typeof args.key === "string" ? args.key : "<KEY>"), true);
  }
  const tool = TOOLS.find((one) => one.name === name);
  if (!tool) throw new UnknownTool(`Unknown tool: ${JSON.stringify(name)}. The tools: ${TOOLS.map((one) => one.name).join(", ")}`);
  const unknown = Object.keys(args).filter((key) => !Object.hasOwn(tool.properties, key)).sort();
  if (unknown.length) {
    const hint = unknown.some((key) => key.toLowerCase().includes("secret")) ? " A secret never goes through a tool." : "";
    return result(`${tool.name} does not take \`${unknown[0]}\`. It takes: ${Object.keys(tool.properties).join(", ") || "nothing"}.${hint}`, true);
  }
  let argv;
  try {
    argv = tool.argv(args);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return result(`${tool.name}: ${error.message}`, true);
  }
  const { main } = await import("./cli.js");              // loaded here: the command loads this module
  const [stdout, stderr] = [sink(), sink()];
  const asText = tool.name === "technas_guide";
  // TECHNAS_PLAIN: an agent reads this, so never a colour nor a control character, whatever the environment says.
  const code = await main(asText || argv.includes("--json") ? argv : [...argv, "--json"],
    { ...io, stdin: Readable.from([]), stdout, stderr, env: { ...io.env, TECHNAS_PLAIN: "1" } });
  if (code === 0) return result(stdout.text || "{}");
  // A run that failed still printed its answer (outcome, logs): the agent needs both.
  return result([stdout.text, stderr.text].filter(Boolean).join("\n"), true);
}

const INSTRUCTIONS = "Write, try and host the code of a WhatsApp bot at Technas. Call technas_guide first. Work in this order: technas_init, edit the code, "
  + "technas_run, technas_check, technas_deploy, technas_invoke, technas_logs. Never ask for, read or write the value of a secret: give the person the "
  + "command `technas secrets set <name> <KEY>` to run themselves.";

// The answer to one JSON-RPC message, or null for a notification.
async function answer(message, io) {
  const error = (code, said, id = null) => ({ jsonrpc: "2.0", id, error: { code, message: said } });
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return error(-32600, "Invalid request: a JSON-RPC 2.0 object with a method is expected", isObject(message) ? message.id ?? null : null);
  }
  if (!("id" in message)) return null;                    // a notification (notifications/initialized…): nothing to answer
  const { id, method } = message;
  const params = isObject(message.params) ? message.params : {};
  const done = (value) => ({ jsonrpc: "2.0", id, result: value });
  if (method === "initialize") {
    return done({ protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: { listChanged: false } }, serverInfo: { name: "technas", title: "Technas hosted bots", version: VERSION }, instructions: INSTRUCTIONS });
  }
  if (method === "ping") return done({});
  if (method === "tools/list") return done({ tools: TOOLS.map((tool) => tool.describe()) });
  if (method === "tools/call") {
    try {
      return done(await call(params.name, params.arguments ?? {}, io));
    } catch (failure) {
      if (failure instanceof UnknownTool) return error(-32602, failure.message, id);
      // The server must answer whatever a tool does.
      return done(result(`${failure?.name ?? "Error"}: the tool failed. Run the same command in a terminal to see why.`, true));
    }
  }
  return error(-32601, `Method not found: ${method}`, id);
}

// The lines of a stream, whatever the size of its pieces.
async function* linesOf(stdin) {
  const decoder = new TextDecoder();
  let left = "";
  for await (const chunk of stdin) {
    const lines = (left + (typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true }))).split("\n");
    left = lines.pop();
    yield* lines;
  }
  yield left + decoder.decode();
}

/**
 * Answers JSON-RPC messages, one per line, in order, until standard input closes. Gives the exit code, 0.
 *
 * @param {{ stdin: AsyncIterable<string | Uint8Array>, stdout: { write(text: string): unknown }, env?: Record<string, string | undefined>,
 *   functions?: any }} io `functions`: the client the tools call Technas with, for tests
 * @returns {Promise<number>}
 */
export async function serve(io) {
  for await (const line of linesOf(io.stdin)) {
    if (!line.trim()) continue;
    let message;
    let said;
    try {
      message = JSON.parse(line);
    } catch {
      said = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: one JSON message per line" } };
    }
    said ??= await answer(message, io);
    if (said !== null) io.stdout.write(`${JSON.stringify(said)}\n`);
  }
  return 0;
}
