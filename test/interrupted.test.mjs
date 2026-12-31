// 0.71.0: the caller cuts the assistant off. `bot.onCallInterrupted` is told each time (`call.interrupted`), the live
// stream of a call says the same moment with a frame of type 6 (`Interrupted`, no payload), and
// `bot.callStream({ sendAudio: true, interruptible: false })` keeps the sound the server sends playing. The manifest,
// the answers accepted and refused, the local tries, run and check, the MCP tools, the frame, the replay, the guide,
// the types and the docs. No test here places a call or reaches a network: the hub is a server of this machine.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, BotError, CallInterrupted, Calls, Menu, MenuChoice, Reply, ReplyError, Say, Watched, t } from "../src/bot.mjs";
import { EVENTS, EventType, TechnasError, callInterruptedEvent, callMicrophoneEvent, readManifest, responseDefects } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { TOOLS } from "../src/mcp.js";
import { asked, answered } from "../src/tui.js";
import { Audio, FrameType, Interrupted, Microphone, Stream, StreamError, Unknown, connect, decode, encode, replay } from "../src/stream.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-interrupted-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

function refused(build, Kind, ...words) {
  let error = null;
  try {
    build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
  return error;
}

const listen = () => new Bot("accueil", { timeout: 5 }).onCallSpeech(() => new Say("Je vous écoute."));
const follow = (interrupted, ctx) => {
  ctx.state.cuts = (ctx.state.cuts ?? 0) + 1;
  return interrupted.at >= 30 ? new Say("Je vous écoute.") : undefined;
};

// ── The event: bot.onCallInterrupted ─────────────────────────────────────────────────────────────────────────

test("the names: the event after call.microphone, the class, the constant", () => {
  assert.equal(EventType.CALL_INTERRUPTED, "call.interrupted");
  assert.deepEqual(EVENTS.slice(EVENTS.indexOf("call.camera"), EVENTS.indexOf("call.end") + 1), ["call.camera", "call.microphone", "call.interrupted", "call.stream_state", "call.end"]);
});

test("CallInterrupted: when, in which call and turn; read only; no state to read", () => {
  const interrupted = CallInterrupted.fromEvent({ type: "call.interrupted", call: "k3", at: 12.4, turn: 4, elapsed: 12, from: "22890000000", country: "TG", language: "fr" });
  assert.deepEqual([interrupted.at, interrupted.id, interrupted.turn, interrupted.elapsed, interrupted.sender, interrupted.country, interrupted.language, interrupted.usage],
    [12.4, "k3", 4, 12, "22890000000", "TG", "fr", null]);
  assert.ok(Object.isFrozen(interrupted));
  // A moment, not a state: nothing is on or off, and a block of another event is not read.
  assert.deepEqual(["on" in interrupted, "toEvent" in interrupted], [false, false]);
  assert.equal("on" in CallInterrupted.fromEvent({ microphone: { on: true } }), false);
  assert.deepEqual([new CallInterrupted().at, new CallInterrupted().turn, new CallInterrupted().id], [0, 1, ""]);
  for (const loose of [null, "12", 7, undefined]) assert.deepEqual([CallInterrupted.fromEvent(loose).at, CallInterrupted.fromEvent(loose).turn], [0, 1], String(loose));
});

test("the manifest: call.interrupted after call.microphone, and nothing else for it: no stream, no camera", () => {
  const alone = listen().onCallInterrupted(follow);
  assert.deepEqual(alone.manifest().evenements, ["call.speech", "call.interrupted"]);
  assert.deepEqual(["flux" in alone.manifest(), "camera" in alone.manifest(), "coupure" in alone.manifest()], [false, false, false]);
  const full = listen().onCallStart(() => "Bonjour.").onCallKeys(() => "Oui.").onCallInterrupted(follow).onCallMicrophone(() => undefined).onCallCamera(() => undefined)
    .onCallVideo({ every: 10 }, () => undefined).onCallEnd(() => undefined);
  assert.deepEqual(full.manifest().evenements, ["call.start", "call.speech", "call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "call.end"]);
});

test("the manifest refuses the handler without a voice, a second handler, a slow bot and what is not a function", () => {
  refused(() => new Bot("accueil", { timeout: 5 }).onCallInterrupted(follow).manifest(), BotError, "has bot.onCallInterrupted but no bot.onCallSpeech");
  refused(() => listen().onCallInterrupted(follow).onCallInterrupted(follow), BotError, "bot.onCallInterrupted is already set");
  refused(() => new Bot("accueil", { timeout: 9 }).onCallInterrupted(follow), BotError, "A bot that answers calls has 6 seconds at most");
  refused(() => listen().onCallInterrupted("cut"), BotError, "bot.onCallInterrupted takes a function");
  // With our AI on the phone, the cut stays with your code.
  const ai = new Bot("accueil", { calls: Calls.AI, timeout: 5 }).instructions("Vouvoie toujours.").onCallInterrupted(follow);
  assert.deepEqual([ai.manifest().evenements, ai.manifest().appels, "flux" in ai.manifest()], [["call.interrupted"], { mode: "ia" }, false]);
});

test("a handler that returns nothing says nothing: {} on the wire, and the memory still kept", async () => {
  const bot = listen().onCallInterrupted(follow);
  const back = await bot.testCallInterrupted({ at: 4 });
  assert.ok(back instanceof Watched);
  assert.deepEqual([back.say, back.state, back.wire], [null, { cuts: 1 }, { etat: { cuts: 1 } }]);
  assert.deepEqual((await bot.testCallInterrupted({ at: 5, state: { cuts: 2 } })).state, { cuts: 3 });
  const quiet = listen().onCallInterrupted(() => undefined);
  assert.deepEqual((await quiet.testCallInterrupted()).wire, {});
  assert.deepEqual(await quiet.handle(callInterruptedEvent()), {});
  assert.deepEqual(await listen().onCallInterrupted(() => null).handle(callInterruptedEvent({ at: 2 })), {});
});

test("a sentence is said by the voice; .hangup() ends the call; a string is a sentence", async () => {
  const late = await listen().onCallInterrupted(follow).testCallInterrupted({ at: 42.5 });
  assert.deepEqual([late.say.sentence, late.say.hangsUp, late.state, late.wire], ["Je vous écoute.", false, { cuts: 1 }, { dire: "Je vous écoute.", etat: { cuts: 1 } }]);
  const leaves = listen().onCallInterrupted((interrupted) => (interrupted.at < 10 ? null : new Say("Rappelez-nous plus tard.").hangup()));
  assert.deepEqual(await leaves.handle(callInterruptedEvent({ at: 12 })), { dire: "Rappelez-nous plus tard.", fin: "raccrocher" });
  assert.deepEqual(await leaves.handle(callInterruptedEvent({ at: 3 })), {});
  assert.deepEqual(await listen().onCallInterrupted(() => "Oui ?").handle(callInterruptedEvent()), { dire: "Oui ?" });
});

test("the handler receives what the event says, and the cut and the microphone are two handlers told apart", async () => {
  const got = [];
  const bot = new Bot("accueil", { timeout: 5, language: "fr" }).onCallSpeech(() => "Oui.")
    .onCallInterrupted((interrupted) => { got.push(["interrupted", interrupted.at, interrupted.turn, interrupted.elapsed, interrupted.id, interrupted.sender, interrupted.language]); })
    .onCallMicrophone((microphone) => { got.push(["microphone", microphone.on, microphone.at]); });
  await bot.testCallInterrupted({ at: 12.5, turn: 3, sender: "33612345678", call: "k9" });
  await bot.testCallInterrupted({ at: 20, elapsed: 21 });
  // As Technas sends it, and as a developer tries it: at alone is enough.
  await bot.handle({ type: "call.interrupted", call: "k1", at: 4, turn: 2, elapsed: 4, from: "22890000000" });
  await bot.handle({ type: "call.interrupted", at: 0.0, from: "22890000000" });
  await bot.handle(callMicrophoneEvent(false, { at: 5 }));
  // An event that carries a `microphone` by mistake: the cut is read, nothing else.
  await bot.handle({ type: "call.interrupted", call: "k1", microphone: { on: false }, at: 6, turn: 2, elapsed: 6, from: "22890000000" });
  assert.deepEqual(got, [["interrupted", 12.5, 3, 12, "k9", "33612345678", "fr"], ["interrupted", 20, 1, 21, "essai", "22890000000", "fr"],
    ["interrupted", 4, 2, 4, "k1", "22890000000", "fr"], ["interrupted", 0, 1, 0, "", "22890000000", "fr"], ["microphone", false, 5],
    ["interrupted", 6, 2, 6, "k1", "22890000000", "fr"]]);
});

test("what makes no sense after a cut is refused, by name", async () => {
  const menu = new Menu("Bienvenue.", [new MenuChoice("1", "les horaires", "Ouvert de 8 h à 18 h.")]);
  const wrongs = [[() => new Say("Je vous passe quelqu'un.").handoff(), ".handoff()"], [() => new Say("À vous.").live("Parle du test."), ".live(…) or .endLive()"],
    [() => Say.silence(), "Say.silence()"], [() => new Say("Écoutez.").play("https://example.com/son.mp3"), ".play(…)"],
    [() => new Say("Noté.").text("Suivi envoyé."), "a written message or a file"]];
  for (const [returned, named] of wrongs) {
    await assert.rejects(listen().onCallInterrupted(returned).testCallInterrupted(), (error) => {
      assert.ok(error instanceof ReplyError, String(error));
      assert.ok(error.message.includes(`bot.onCallInterrupted returned ${named}: after the caller cuts the assistant off, the voice says a sentence`), error.message);
      return true;
    }, named);
  }
  await assert.rejects(listen().onCallInterrupted(() => menu).testCallInterrupted(), ReplyError);
  await assert.rejects(listen().onCallInterrupted(() => Reply.text("Bonjour")).testCallInterrupted(), ReplyError);
  await assert.rejects(listen().onCallInterrupted(() => 42).testCallInterrupted(), ReplyError);
  // The microphone keeps its own words.
  await assert.rejects(listen().onCallMicrophone(() => Say.silence()).testCallMicrophone(false), /after the microphone is muted or opened again, the voice says a sentence/);
});

test("the local try refuses a wrong instant, and a bot without the handler says what to add", async () => {
  const bot = listen().onCallInterrupted(follow);
  for (const at of [-1, "12", NaN, Infinity, null]) {
    await assert.rejects(bot.testCallInterrupted({ at }), /testCallInterrupted: at is the seconds since the call started when the caller cut the assistant off, 0 or more/);
  }
  for (const wrong of ["12", 12, null, false]) await assert.rejects(bot.testCallInterrupted(wrong), /testCallInterrupted: the options are an object/);
  await assert.rejects(listen().testCallInterrupted(), /onCallInterrupted/);
  await assert.rejects(listen().onCallMicrophone(() => undefined).testCallInterrupted(), /onCallInterrupted/);
});

test("callInterruptedEvent: the event of the wire, and what is wrong refused before any call", () => {
  assert.deepEqual(callInterruptedEvent(), { type: "call.interrupted", at: 0, turn: 1, elapsed: 0, from: "22890000000" });
  assert.deepEqual(callInterruptedEvent({ at: 12.5, turn: 3, from: "33612345678", state: { vu: 1 } }),
    { type: "call.interrupted", at: 12.5, turn: 3, elapsed: 12, from: "33612345678", state: { vu: 1 } });
  assert.ok(!("microphone" in callInterruptedEvent()) && !("camera" in callInterruptedEvent()));
  for (const at of [-2, "3", NaN]) {
    assert.throws(() => callInterruptedEvent({ at }), (error) => error instanceof TechnasError && error.code === "invalid_request"
      && error.message.includes("at is the seconds since the call started when the caller cut the assistant off"));
  }
  assert.throws(() => callInterruptedEvent(12.5), (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("callInterruptedEvent({ at: 12.5 })"));
});

const bare = "export const handle = async () => ({});\n";
const base = { runtime: "node", entree: "bot.mjs", nom: "accueil", delai_s: 5 };
const defectsOf = async (changes) => readManifest(folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) }))
  .then(() => [], (error) => { assert.ok(error instanceof TechnasError && error.code === "invalid_function", String(error)); return error.defects; });

test("a manifest written by hand: call.interrupted needs call.speech unless our AI leads, and nothing of the stream", async () => {
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.interrupted"] }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.microphone", "call.interrupted"] }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.interrupted"] }),
    ["`evenements`: \"call.interrupted\" needs \"call.speech\", the event that answers the caller. Without it nobody would speak"]);
  assert.deepEqual(await defectsOf({ evenements: ["connector.tool", "call.interrupted"], outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro." }],
    appels: { mode: "ia" } }), []);
});

test("responseDefects: {} or a sentence, then maybe raccrocher; nothing else", () => {
  const event = "call.interrupted";
  assert.deepEqual(responseDefects(event, {}), []);
  assert.deepEqual(responseDefects(event, { etat: { vu: 1 } }), []);
  assert.deepEqual(responseDefects(event, { dire: "Je vous écoute." }), []);
  assert.deepEqual(responseDefects(event, { dire: "Au revoir.", fin: "raccrocher" }), []);
  assert.deepEqual(responseDefects(event, { dire: "Un instant.", fin: "humain" }), [`\`fin\` is "raccrocher" after ${event}: no hand-off there`]);
  assert.deepEqual(responseDefects(event, { fin: "raccrocher" }), ["`fin` goes with `dire`: the voice says a sentence, then hangs up"]);
  assert.deepEqual(responseDefects(event, { dire: "" }), ["`dire` is what the voice says, 1 to 600 characters"]);
  assert.deepEqual(responseDefects(event, { dire: "Oui.", actions: [] }), [`${event} answers {} or { dire, fin, montrer }: \`actions\` does not go there`]);
  assert.deepEqual(responseDefects(event, { dire: "Oui.", jouer: [] }), [`${event} answers {} or { dire, fin, montrer }: \`jouer\` does not go there`]);
});

const PLAIN = { bold: (s) => s, dim: (s) => s, yellow: (s) => s, green: (s) => s, red: (s) => s, cyan: (s) => s };
test("the terminal: the cut and when, then the voice or nothing", () => {
  const paint = new Proxy(PLAIN, { get: (target, name) => target[name] ?? ((s) => s) });
  assert.deepEqual(asked(callInterruptedEvent({ at: 12.5 }), paint), ["Caller › cuts the assistant off at 12.5 s"]);
  assert.deepEqual(asked(callInterruptedEvent(), paint), ["Caller › cuts the assistant off at 0 s"]);
  assert.deepEqual(asked(callMicrophoneEvent(false), paint), ["Caller › microphone off at 0 s"]);
  const event = callInterruptedEvent();
  assert.deepEqual(answered({}, paint, event).map((line) => line.trim()), ["nothing said: the call goes on"]);
  assert.deepEqual(answered({ dire: "Oui ?" }, paint, event), ["Bot (voice) › Oui ?"]);
  assert.deepEqual(answered({ dire: "Au revoir.", fin: "raccrocher" }, paint, event).map((line) => line.trim()), ["Bot (voice) › Au revoir.", "hangs up"]);
  assert.ok(answered({ dire: "Oui.", fin: "humain" }, paint, event).join("\n").includes("\"fin\": \"humain\""), "an answer Technas does not know is shown as it is");
});

const SOURCE = `import { Bot, Say } from "technas/bot";
const bot = new Bot("accueil", { timeout: 5 });
bot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));
bot.onCallInterrupted((interrupted, ctx) => {
  ctx.state.cuts = (ctx.state.cuts ?? 0) + 1;
  if (interrupted.at >= 60) return new Say("L'appel s'arrête.").hangup();
  if (interrupted.at >= 30) return new Say("Je vous écoute.");
});
export const handle = bot.handle;
`;
const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line));

test("run --call-interrupted: the cut as the caller makes it, then the voice or nothing; --json; the memory", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  let r = await technas(["run", root, "--call-interrupted", "--interrupted-at", "30.5", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › cuts the assistant off at 30.5 s\nBot (voice) › Je vous écoute.\nmemory · cuts=1\n"), r.out);
  r = await technas(["run", root, "--call-interrupted", "--state", "{\"cuts\": 4}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › cuts the assistant off at 0 s\n") && r.out.includes("nothing said: the call goes on") && r.out.includes("memory · cuts=5"), r.out);
  r = await technas(["run", root, "--call-interrupted", "--interrupted-at", "61", "--state", "{}", "--json"]);
  assert.deepEqual([JSON.parse(r.out).ok, JSON.parse(r.out).response], [true, { dire: "L'appel s'arrête.", fin: "raccrocher", etat: { cuts: 1 } }]);
});

test("run refuses a wrong cut before anything runs", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  for (const [argv, said] of [[["--call-interrupted", "--interrupted-at", "-3"], "--interrupted-at is the seconds since the call started, 0 or more"],
    [["--call-interrupted", "--interrupted-at", "soon"], "--interrupted-at is the seconds since the call started, 0 or more"],
    [["--message", "Bonjour", "--interrupted-at", "3"], "--interrupted-at goes with --call-interrupted"],
    [["--call-microphone", "off", "--interrupted-at", "3"], "--interrupted-at goes with --call-interrupted"],
    [["--call-interrupted", "--microphone-at", "3"], "--microphone-at goes with --call-microphone"],
    [["--call-interrupted", "--call-microphone", "off"], "one event"],
    [["--call-interrupted", "--call-end"], "one event"],
    [["--web", "--call-interrupted"], "--web serves the app"]]) {
    const r = await technas(["run", root, ...argv]);
    assert.equal(r.code, 2, `${argv.join(" ")}: ${r.out}${r.err}`);
    assert.ok(r.err.includes(said), `${said} | ${r.err}`);
  }
  // The usage that lists the events names this one too.
  const r = await technas(["run", root]);
  assert.ok(r.code === 2 && r.err.includes("--call-microphone off, --call-interrupted, --call-stream (run only)"), r.err);
});

test("check: the row `calls` says that the code follows the cuts; without a voice it is refused", async () => {
  let r = await technas(["check", folder({ "bot.mjs": SOURCE })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(rowOf(r.out).map((row) => row.replace(/^ {2}calls +/, "")),
    ["your code answers each turn (onCallSpeech); your code is told when the caller cuts the assistant off (onCallInterrupted)"]);
  assert.ok(r.out.includes("call.speech, call.interrupted"), r.out);
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace(/bot\.onCallInterrupted\([\s\S]*?\n\}\);\n/, "") })]);
  assert.ok(rowOf(r.out).length === 1 && !rowOf(r.out)[0].includes("cuts"), r.out);
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace("bot.onCallSpeech((turn, ctx) => new Say(\"Je vous écoute.\"));\n", "") })]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("has bot.onCallInterrupted but no bot.onCallSpeech"), r.err);
});

test("the MCP tools take call_interrupted and interrupted_at, and refuse what is not a switch or a number", () => {
  const argv = (name, args) => TOOLS.find((tool) => tool.name === name).argv(args);
  for (const name of ["technas_run", "technas_invoke"]) {
    const properties = TOOLS.find((tool) => tool.name === name).describe().inputSchema.properties;
    assert.deepEqual([properties.call_interrupted.type, properties.interrupted_at.type, properties.interrupted_at.minimum], ["boolean", "number", 0], name);
    assert.ok(TOOLS.find((tool) => tool.name === name).description.includes("`call_interrupted` (with `interrupted_at`)"), name);
  }
  assert.deepEqual(argv("technas_run", { directory: "x", call_interrupted: true, interrupted_at: 12.5 }), ["run", "x", "--call-interrupted", "--interrupted-at", "12.5"]);
  assert.deepEqual(argv("technas_invoke", { name: "accueil", call_interrupted: true }), ["invoke", "accueil", "--call-interrupted"]);
  assert.deepEqual(argv("technas_invoke", { name: "accueil", call_interrupted: false, call_end: true }), ["invoke", "accueil", "--call-end"]);
  assert.throws(() => argv("technas_run", { directory: "x", call_interrupted: true, interrupted_at: "12" }), (error) => error.message === "`interrupted_at` is a number of seconds.");
  assert.throws(() => argv("technas_run", { directory: "x", call_interrupted: "yes" }), (error) => error.message === "`call_interrupted` is true or false.");
});

// ── The frame of the live stream: Interrupted, type 6 ────────────────────────────────────────────────────────

const frame = (kind, atMs, payload = Buffer.alloc(0)) => {
  const head = Buffer.alloc(5);
  head[0] = kind;
  head.writeUInt32BE(atMs, 1);
  return Buffer.concat([head, payload]);
};
const PCM = Buffer.concat([Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256)), Buffer.alloc(128)]);       // 640 bytes: 20 ms
const SECRET = "s3cr3t-of-the-stream-0123456789abcdefghijklmnopq";
const HEADER = JSON.stringify({ v: 1, audio: { format: "s16le", rate: 16000, channels: 1, frame_ms: 20 }, video: null });

// A WebSocket server of this machine, written apart from the SDK: it sends what a test says, as Technas would.
function wsFrame(opcode, payload) {
  const head = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff]);
  return Buffer.concat([head, payload]);
}

async function withHub(messages, use) {
  const sockets = new Set();
  const server = http.createServer((request, response) => { response.writeHead(400); response.end(); });
  server.on("upgrade", (request, socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    for (const message of messages) socket.write(wsFrame(typeof message === "string" ? 1 : 2, Buffer.from(message)));
    socket.write(wsFrame(8, Buffer.from([1000 >> 8, 1000 & 0xff])));
    socket.end();
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  try {
    return await use(`ws://127.0.0.1:${server.address().port}/fonctions/flux/public-id-of-the-stream-0123456789abcdefghijklm`);
  } finally {
    await new Promise((resolve) => { for (const socket of sockets) socket.destroy(); server.close(resolve); });
  }
}

async function readAll(url, secret) {
  const frames = [];
  for await (const one of connect(url, secret)) frames.push(one);
  return frames;
}

async function played(options) {
  const serving = await replay({ seconds: 0.5, speed: 0, ...options });
  try {
    return [await readAll(serving.url, serving.secret), serving];
  } finally {
    await serving.close();
  }
}

test("a frame of type 6 says that the caller cut the assistant off: decode, encode, and what it shows", () => {
  assert.equal(FrameType.INTERRUPTED, 6);
  assert.deepEqual({ ...decode(Buffer.from([6, 0, 0, 0x30, 0x39])) }, { type: "interrupted", atMs: 12345 });
  assert.deepEqual({ ...decode(Buffer.from([6, 0xff, 0xff, 0xff, 0xff])) }, { type: "interrupted", atMs: 4294967295 });
  const one = decode(Buffer.from([6, 0, 0, 0, 7]));
  assert.ok(one instanceof Interrupted && Object.isFrozen(one) && !("on" in one));
  assert.deepEqual({ ...decode(encode(new Interrupted(258))) }, { ...new Interrupted(258) });
  // Five bytes, and nothing after them.
  assert.ok(encode(new Interrupted(258)).equals(Buffer.from([6, 0, 0, 1, 2])));
  assert.equal(inspect(new Interrupted(3)), "Interrupted { atMs: 3 }");
  assert.equal(JSON.stringify(new Interrupted(3)), "{\"type\":\"interrupted\",\"atMs\":3}");
  assert.ok(!(decode(Buffer.from([5, 0, 0, 0, 0, 1])) instanceof Interrupted) && decode(Buffer.from([5, 0, 0, 0, 0, 1])) instanceof Microphone);
  assert.throws(() => encode({ type: "interrupted", atMs: 3 }), (error) => error instanceof StreamError && error.message.includes("a Microphone, an Interrupted or an End"));
  assert.throws(() => encode(new Interrupted(-1)), (error) => error instanceof StreamError && error.code === "invalid_frame");
});

test("a payload a newer Technas would add is ignored: the moment is read all the same", () => {
  for (const extra of [[1], [0], [9, 9, 9], Array.from({ length: 300 }, () => 7)]) {
    const read = decode(Buffer.from([6, 0, 0, 0, 5, ...extra]));
    assert.ok(read instanceof Interrupted, `${extra.length} bytes`);
    assert.deepEqual({ ...read }, { type: "interrupted", atMs: 5 });
  }
});

test("a type this version does not know yet is still Unknown, and a reader skips it without closing", async () => {
  const unknown = decode(Buffer.from([7, 0, 0, 0, 9, 1, 2]));
  assert.ok(unknown instanceof Unknown && unknown.code === 7 && unknown.data.length === 2 && unknown.atMs === 9);
  assert.ok(decode(Buffer.from([200, 0, 0, 0, 0])) instanceof Unknown);
  const sent = [HEADER, frame(1, 20, PCM), frame(7, 30, Buffer.from([1, 2, 3])), frame(7, 35), frame(1, 40, PCM), frame(6, 50), frame(1, 60, PCM), frame(0, 80)];
  const stream = await withHub(sent, async (url) => {
    const reading = connect(url, SECRET);
    const frames = [];
    for await (const one of reading) frames.push(one);
    return [frames, reading.ended, reading.closeCode];
  });
  assert.deepEqual(stream[0].map((one) => [one.type, one.atMs]), [["audio", 20], ["audio", 40], ["interrupted", 50], ["audio", 60]]);
  assert.deepEqual(stream.slice(1), [true, 1000]);
});

test("the reader yields each cut where it happened, with or without a payload, and none at the connection", async () => {
  // As Technas sends it: the state of the microphone first, then the sound; a cut is a moment, never a first frame.
  const sent = [HEADER, frame(5, 0, Buffer.from([1])), frame(1, 20, PCM), frame(6, 300), frame(1, 320, PCM), frame(6, 900, Buffer.from([1])), frame(1, 920, PCM), frame(0, 940)];
  const frames = await withHub(sent, (url) => readAll(url, SECRET));
  assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["microphone", 0], ["audio", 20], ["interrupted", 300], ["audio", 320], ["interrupted", 900], ["audio", 920]]);
  assert.ok(frames[2] instanceof Interrupted && frames[4] instanceof Interrupted && frames[1] instanceof Audio);
});

test("a server cannot send a cut: Technas says it, the reader only reads it", async () => {
  const senders = Object.getOwnPropertyNames(Stream.prototype).filter((name) => /^(send|flush|interrupt)/i.test(name));
  assert.deepEqual(senders.sort(), ["flush", "sendAudio", "sendVideo"]);
  const typed = read("src/stream.d.ts");
  assert.ok(!/\binterrupt\w*\(/.test(typed.slice(typed.indexOf("export declare class Stream"), typed.indexOf("export declare function connect"))));
});

test("replay({ interruptedAt }) plays the cut where it is asked, with or without sound", async () => {
  let [frames, serving] = await played({ interruptedAt: 0.2 });
  assert.deepEqual(frames.filter((one) => one.type === "interrupted").map((one) => one.atMs), [200]);
  // The sound goes on: a cut drops what the SERVER sent, never what the caller says.
  assert.deepEqual(frames.filter((one) => one.type === "audio").map((one) => one.atMs), Array.from({ length: 25 }, (_, n) => 20 * (n + 1)));
  assert.equal(serving.audioFrames, 25);
  const order = frames.map((one) => one.type);
  assert.deepEqual([order.indexOf("interrupted"), order[9], order[11]], [10, "audio", "audio"]);                 // after the sound of 200 ms
  // Whole seconds are not asked: 0.137 s is 137 ms; 0 and the very end are moments too.
  [frames] = await played({ interruptedAt: 0.137 });
  assert.deepEqual(frames.filter((one) => one.type === "interrupted").map((one) => one.atMs), [137]);
  [frames] = await played({ interruptedAt: 0 });
  assert.deepEqual([frames[0].type, frames[0].atMs], ["interrupted", 0]);
  [frames] = await played({ interruptedAt: 0.5 });
  assert.deepEqual([frames.at(-1).type, frames.at(-1).atMs], ["interrupted", 500]);
  // A stream the server only talks on carries no sound of the caller: the cut comes all the same.
  [frames, serving] = await played({ audio: false, sendAudio: true, interruptedAt: 0.3 });
  assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["interrupted", 300]]);
  assert.equal(serving.audioFrames, 0);
  // With the microphone and the camera: three things told apart.
  [frames] = await played({ video: true, fps: 10, microphoneOff: [0.2, 0.4], cameraOff: [0.1, 0.2], interruptedAt: 0.3 });
  assert.deepEqual(frames.filter((one) => one.type !== "audio" && one.type !== "video").map((one) => [one.type, one.atMs]),
    [["camera", 100], ["camera", 200], ["microphone", 200], ["interrupted", 300], ["microphone", 400]]);
  // Without it, nothing changes: no frame of that type at all.
  [frames, serving] = await played({});
  assert.deepEqual([frames.some((one) => one.type === "interrupted"), serving.audioFrames], [false, 25]);
});

test("replay({ interruptedAt: [..] }) plays several cuts, sorted, one frame for each", async () => {
  const given = [0.4, 0.1];
  let [frames, serving] = await played({ interruptedAt: given });
  assert.deepEqual(frames.filter((one) => one.type === "interrupted").map((one) => one.atMs), [100, 400]);
  assert.deepEqual(given, [0.4, 0.1], "the list given is not sorted in place");
  assert.equal(serving.audioFrames, 25);
  const order = frames.map((one) => [one.type, one.atMs]);
  assert.deepEqual([order[4], order[5], order[6]], [["audio", 100], ["interrupted", 100], ["audio", 120]]);
  // One moment in a list is the number alone; the same moment twice is two cuts; the bounds are moments too.
  [frames] = await played({ interruptedAt: [0.2] });
  assert.deepEqual(frames.filter((one) => one.type === "interrupted").map((one) => one.atMs), [200]);
  [frames] = await played({ interruptedAt: [0.5, 0, 0.2, 0.2] });
  assert.deepEqual(frames.filter((one) => one.type === "interrupted").map((one) => one.atMs), [0, 200, 200, 500]);
  // Without sound: only the cuts.
  [frames] = await played({ audio: false, sendAudio: true, interruptedAt: [0.3, 0.1] });
  assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["interrupted", 100], ["interrupted", 300]]);
  const typed = read("src/stream.d.ts");
  assert.ok(typed.includes("interruptedAt?: number | readonly number[] | null;"));
});

test("after a cut the reader may still flush, and the replay counts it", async () => {
  const serving = await replay({ seconds: 0.4, sendAudio: true, interruptedAt: 0.1 });                 // at the pace of a call: the flush has time to arrive
  try {
    const reading = connect(serving.url, serving.secret);
    let cuts = 0;
    for await (const one of reading) {
      if (one.type !== "interrupted") continue;
      cuts += 1;
      await reading.flush();
    }
    await serving.finished;
    assert.deepEqual([cuts, serving.receivedFlushes, serving.receivedIgnored], [1, 1, 0]);
  } finally {
    await serving.close();
  }
});

test("replay refuses a wrong interruptedAt", async () => {
  for (const options of [{ interruptedAt: -1 }, { interruptedAt: "2" }, { interruptedAt: NaN }, { interruptedAt: true }, { seconds: 2, interruptedAt: 2.5 },
    { interruptedAt: [] }, { seconds: 2, interruptedAt: [1, 2.5] }, { interruptedAt: [1, -0.5] }, { interruptedAt: [1, "2"] }, { interruptedAt: [true] }, { interruptedAt: [1, NaN] },
    { interruptedAt: [[1]] }, { interruptedAt: { at: 1 } }]) {
    // A replay that starts by mistake is closed, so that a wrong guard fails this test instead of keeping it open.
    const starting = replay(options).then(async (serving) => { await serving.close(); return serving; });
    await assert.rejects(starting, (error) => error instanceof StreamError && error.code === "invalid_request"
      && error.message.includes("replay({ interruptedAt: 2 }) or replay({ interruptedAt: [1, 2.5] })") && error.message.includes("from 0 to the length of the stream"), JSON.stringify(options));
  }
});

// ── The setting: bot.callStream({ interruptible }) ───────────────────────────────────────────────────────────

const streams = () => listen().onCallStart(() => "Bonjour.");
const fluxOf = (options) => streams().callStream(options).manifest().flux;

test("interruptible: false writes coupure: false in entrant; true or left out writes nothing, to the byte", () => {
  assert.deepEqual(fluxOf({ sendAudio: true, interruptible: false }), { audio: true, video: false, images_par_s: 5, entrant: { audio: true, video: false, coupure: false } });
  assert.deepEqual(fluxOf({ audio: false, sendAudio: true, sendVideo: true, interruptible: false }).entrant, { audio: true, video: true, coupure: false });
  // The manifest of a bot that sets nothing is the one of 0.70.2: no key, not even `coupure: true`.
  const before = "{\"audio\":true,\"video\":false,\"images_par_s\":5,\"entrant\":{\"audio\":true,\"video\":false}}";
  assert.equal(JSON.stringify(fluxOf({ sendAudio: true })), before);
  assert.equal(JSON.stringify(fluxOf({ sendAudio: true, interruptible: true })), before);
  assert.equal(JSON.stringify(streams().callStream({ sendAudio: true }).manifest()), JSON.stringify(streams().callStream({ sendAudio: true, interruptible: true }).manifest()));
  assert.equal(JSON.stringify(fluxOf({ audio: true, video: true })), "{\"audio\":true,\"video\":true,\"images_par_s\":5}");
  assert.equal(JSON.stringify(fluxOf({ audio: true, interruptible: true })), "{\"audio\":true,\"video\":false,\"images_par_s\":5}");
  // The hub takes booleans only under entrant, and three keys.
  const entrant = fluxOf({ sendAudio: true, sendVideo: true, interruptible: false }).entrant;
  assert.deepEqual(Object.keys(entrant), ["audio", "video", "coupure"]);
  assert.ok(Object.values(entrant).every((value) => typeof value === "boolean"));
  // The setting asks for no event: the frame comes to any stream, and the handler is declared apart.
  assert.ok(!streams().callStream({ sendAudio: true, interruptible: false }).manifest().evenements.includes("call.interrupted"));
});

test("interruptible: false without sendAudio: true is refused on the machine, as is what is not true or false", () => {
  for (const options of [{ interruptible: false }, { audio: true, video: true, interruptible: false }, { sendVideo: true, interruptible: false },
    { sendAudio: false, interruptible: false }]) {
    refused(() => streams().callStream(options), BotError, "bot.callStream({ interruptible: false }) goes with sendAudio: true",
      "bot.callStream({ sendAudio: true, interruptible: false })");
  }
  for (const wrong of ["no", 0, null, 1]) refused(() => streams().callStream({ sendAudio: true, interruptible: wrong }), BotError, "bot.callStream({ interruptible }): true or false");
  assert.equal(refused(() => streams().callStream({ interruptible: false }), BotError).code, "invalid_bot");
  refused(() => streams().callStream({ interruptable: false }), BotError, "the options are audio, video, fps, announce, sendAudio, sendVideo and interruptible");
});

test("a manifest written by hand: entrant takes coupure, a boolean, and false only with the sound sent", async () => {
  const stream = (entrant) => ({ evenements: ["call.start", "call.speech", "call.stream"], flux: { audio: true, video: false, images_par_s: 5, entrant } });
  assert.deepEqual(await defectsOf(stream({ audio: true, video: false, coupure: false })), []);
  assert.deepEqual(await defectsOf(stream({ audio: true, video: false, coupure: true })), []);
  assert.deepEqual(await defectsOf(stream({ audio: true, video: false })), []);
  for (const wrong of [{ audio: true, video: false, coupure: "non" }, { audio: true, video: false, coupure: 0 }, { audio: true, video: false, couper: false }]) {
    const defects = await defectsOf(stream(wrong));
    assert.ok(defects.length === 1 && defects[0].startsWith("`flux.entrant` is {\"audio\": true or false, \"video\": true or false, \"coupure\": true or false}"), JSON.stringify(defects));
  }
  for (const alone of [{ audio: false, video: true, coupure: false }, { video: true, coupure: false }]) {
    const defects = await defectsOf(stream(alone));
    assert.ok(defects.length === 1 && defects[0].startsWith("`flux.entrant.coupure` false keeps the sound your server sends playing") && defects[0].includes("interruptible: false"), JSON.stringify(defects));
  }
});

test("check says that the sound of the server keeps playing, only for a bot that asked for it", async () => {
  const source = (options) => `import { Bot, Say } from "technas/bot";
const bot = new Bot("accueil", { timeout: 5 });
bot.callStream(${options});
bot.onCallStart((call, ctx) => new Say("Bonjour, je vous écoute."));
bot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));
export const handle = bot.handle;
`;
  let r = await technas(["check", folder({ "bot.mjs": source("{ sendAudio: true, interruptible: false }") })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(rowOf(r.out)[0].includes("your server may send sound into each call (callStream); that sound keeps playing when the caller cuts in (interruptible: false)"), r.out);
  r = await technas(["check", folder({ "bot.mjs": source("{ sendAudio: true }") })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(rowOf(r.out)[0].includes("your server may send sound into each call (callStream)") && !rowOf(r.out)[0].includes("interruptible"), r.out);
  r = await technas(["check", folder({ "bot.mjs": source("{ interruptible: false }") })]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("bot.callStream({ interruptible: false }) goes with sendAudio: true"), r.err);
});

// ── The guide, the types, the docs ───────────────────────────────────────────────────────────────────────────

test("the guide: the handler, the try, the class, the options, the wire, the frame, the setting, and the rule with our AI", () => {
  const told = JSON.stringify(GUIDE);
  for (const word of ["onCallInterrupted((interrupted, ctx) => Say | string | nothing)", "await testCallInterrupted({ at,", "\"name\":\"CallInterrupted\"", "--call-interrupted",
    "--interrupted-at", "\"type\":\"call.interrupted\"", "by speaking over it or with a key", "it needs neither the live stream nor the camera",
    "needs neither call.stream nor the camera", "bot.onCallInterrupted too: your code is told when the caller cuts our AI off.",
    "6 the caller cut the assistant off (no payload)", "It is a moment, not a state", "never during the announcement", "stop sending the rest of that sentence",
    "frame.type === \\\"interrupted\\\"", "callStream({ audio, video, fps, announce, sendAudio, sendVideo, interruptible })", "interruptible: false",
    "flux.entrant.coupure: false", "Refused without sendAudio: true", "replay({ interruptedAt: [1, 2.5] })"]) {
    assert.ok(told.includes(word), word);
  }
  const handlers = GUIDE.calls.handlers.map((handler) => handler.method);
  assert.deepEqual(handlers.slice(handlers.indexOf("onCallCamera"), handlers.indexOf("onCallEnd") + 1), ["onCallCamera", "onCallMicrophone", "onCallInterrupted", "onCallStream", "onCallEnd"]);
  assert.deepEqual(GUIDE.calls.handlers.find((handler) => handler.method === "onCallInterrupted").try, "technas run . --call-interrupted --interrupted-at 12.5");
  for (const name of ["run", "invoke"]) {
    const options = GUIDE.commands.find((command) => command.name === name).options;
    assert.deepEqual([options.find((option) => option.flags[0] === "--call-interrupted").takes_value, options.find((option) => option.flags[0] === "--interrupted-at").takes_value], [false, true], name);
  }
  const text = guideText();
  for (const word of ["onCallInterrupted", "--call-interrupted", "interruptible"]) assert.ok(text.includes(word), word);
});

test("the types: the class, the handler, the try, the event, the frame, the options", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["export declare class CallInterrupted {", "export type CallInterruptedHandler = (interrupted: CallInterrupted, ctx: Context) => MaybePromise<Say | string | void | null>;",
    "onCallInterrupted(handler: CallInterruptedHandler): this;", "testCallInterrupted(options?: TestCallInterruptedOptions): Promise<Watched>;",
    "static fromEvent(event: Record<string, unknown>): CallInterrupted;", "sendVideo?: boolean; interruptible?: boolean }): this;"]) {
    assert.ok(types.includes(word), word);
  }
  const wire = read("src/functions.d.ts");
  for (const word of ["export interface CallInterruptedEvent extends EventCommon {", 'type: "call.interrupted";', 'readonly CALL_INTERRUPTED: "call.interrupted";',
    "| CallMicrophoneEvent | CallInterruptedEvent |", "export declare function callInterruptedEvent(options?:"]) {
    assert.ok(wire.includes(word), word);
  }
  const frames = read("src/stream.d.ts");
  for (const word of ["readonly INTERRUPTED: 6", "export declare class Interrupted {", 'readonly type: "interrupted";', "export type Frame = Audio | Video | Camera | Microphone | Interrupted | End | Flush | Unknown;",
    "[Symbol.asyncIterator](): AsyncIterableIterator<Audio | Video | Camera | Microphone | Interrupted>;", "interruptedAt?: number | readonly number[] | null;"]) {
    assert.ok(frames.includes(word), word);
  }
});

test("the docs tell the cut: the handler, its try, the frame of the stream, the setting, and to stop sending", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt", "CHANGELOG.md"]) {
    const text = read(name);
    for (const word of ["bot.onCallInterrupted((interrupted, ctx) => …)", "interrupted.at", "bot.testCallInterrupted({ at: 12.5 })", "--call-interrupted",
      "frame.type === \"interrupted\"", "interruptedAt: 2", "interruptedAt: [1, 2.5]", "bot.callStream({ sendAudio: true, interruptible: false })", "0.71.0"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    assert.ok(/stop sending|cesse[rz] d'envoyer/.test(text), `${name}: stop sending the rest`);
    assert.ok(!text.includes("\u2014"), `${name}: no long dash`);
  }
  assert.ok(read("CHANGELOG.md").includes("\n## 0.71.0\n"));
  const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.71.0\n"));
  for (const word of ["onCallInterrupted", "CallInterrupted", "testCallInterrupted", "callInterruptedEvent", "Interrupted", "type 6", "interruptedAt", "interruptible: false",
    "call_interrupted", "EventType.CALL_INTERRUPTED", "0.70.2 or before skips", "technas-python 0.89.0"]) assert.ok(top.includes(word), word);
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) assert.ok(/onCallMicrophone`, `onCallInterrupted`, `onCallStream` (or|ou) `onCallEnd`/.test(read(name)), name);
});

test("a bot written with t and tools is told of no cut unless it asks for it", () => {
  const bot = new Bot("accueil", { timeout: 5 }).tool("etat", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro") } }, () => ({}))
    .onCallSpeech(() => "Oui.");
  assert.deepEqual([bot.manifest().evenements.includes("call.interrupted"), "flux" in bot.manifest()], [false, false]);
});
