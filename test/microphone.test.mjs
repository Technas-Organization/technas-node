// 0.70.0: the microphone of the caller. `bot.onCallMicrophone` is told when the caller mutes the microphone or opens
// it again (`call.microphone`), in an audio call as in a video call, and the live stream of a call says the same state
// with a frame of type 5 (`Microphone`), with no sound sent while it is muted. The manifest, the answers accepted and
// refused, the local tries, run, invoke and check, the MCP tools, the frame, the replay, the guide, the types and the
// docs. No test here places a call, opens a microphone or reaches a network: the hub is a server of this machine.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, BotError, CallMicrophone, Calls, Menu, MenuChoice, Reply, ReplyError, Say, Watched, t } from "../src/bot.mjs";
import { EVENTS, EventType, TechnasError, callCameraEvent, callMicrophoneEvent, readManifest, responseDefects } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { TOOLS } from "../src/mcp.js";
import { asked, answered } from "../src/tui.js";
import { Audio, Camera, FrameType, Microphone, StreamError, Unknown, connect, decode, encode, replay } from "../src/stream.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-microphone-"));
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
const follow = (microphone, ctx) => {
  ctx.state.microphone = microphone.on;
  return microphone.on ? undefined : new Say("Je ne vous entends plus.");
};

// ── The event: bot.onCallMicrophone ──────────────────────────────────────────────────────────────────────────

test("the names: the event after call.camera, the class, the constant", () => {
  assert.equal(EventType.CALL_MICROPHONE, "call.microphone");
  assert.deepEqual(EVENTS.slice(EVENTS.indexOf("call.keys"), EVENTS.indexOf("call.end") + 1), ["call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "call.stream_state", "call.end"]);
});

test("CallMicrophone: on only when the event says true; at; read only", () => {
  const microphone = CallMicrophone.fromEvent({ type: "call.microphone", call: "k3", microphone: { on: false }, at: 12.4, turn: 4, elapsed: 12, from: "22890000000",
    country: "TG", language: "fr" });
  assert.deepEqual([microphone.on, microphone.at, microphone.id, microphone.turn, microphone.elapsed, microphone.sender, microphone.country, microphone.language, microphone.usage],
    [false, 12.4, "k3", 4, 12, "22890000000", "TG", "fr", null]);
  assert.ok(Object.isFrozen(microphone));
  assert.equal(CallMicrophone.fromEvent({ microphone: { on: true } }).on, true);
  for (const loose of [{ on: 1 }, { on: "true" }, { on: "on" }, {}, null, "on"]) assert.equal(CallMicrophone.fromEvent({ microphone: loose }).on, false, JSON.stringify(loose));
  // The state of the camera is another event: it says nothing of the microphone.
  assert.equal(CallMicrophone.fromEvent({ camera: { on: true } }).on, false);
  assert.deepEqual([microphone.toEvent(), CallMicrophone.fromEvent({ microphone: { on: true } }).toEvent()], [{ on: false }, { on: true }]);
  assert.deepEqual([new CallMicrophone().on, new CallMicrophone().at, new CallMicrophone().turn], [false, 0, 1]);
});

test("the manifest: call.microphone after call.camera, in an audio bot as in a video one, and nothing else for it", () => {
  // An audio call: no call.video, no call.camera, and no key of the manifest for the microphone.
  const alone = listen().onCallMicrophone(follow);
  assert.deepEqual(alone.manifest().evenements, ["call.speech", "call.microphone"]);
  assert.deepEqual(["camera" in alone.manifest(), "microphone" in alone.manifest()], [false, false]);
  const full = listen().onCallStart(() => "Bonjour.").onCallKeys(() => "Oui.").onCallMicrophone(follow).onCallCamera(() => undefined)
    .onCallVideo({ every: 10 }, () => undefined).onCallEnd(() => undefined);
  assert.deepEqual(full.manifest().evenements, ["call.start", "call.speech", "call.keys", "call.video", "call.camera", "call.microphone", "call.end"]);
  assert.deepEqual([full.manifest().camera, "microphone" in full.manifest()], [{ intervalle_s: 10 }, false]);
});

test("the manifest refuses the microphone without a voice, a second handler, a slow bot and what is not a function", () => {
  refused(() => new Bot("accueil", { timeout: 5 }).onCallMicrophone(follow).manifest(), BotError, "has bot.onCallMicrophone but no bot.onCallSpeech");
  refused(() => listen().onCallMicrophone(follow).onCallMicrophone(follow), BotError, "bot.onCallMicrophone is already set");
  refused(() => new Bot("accueil", { timeout: 9 }).onCallMicrophone(follow), BotError, "A bot that answers calls has 6 seconds at most");
  refused(() => listen().onCallMicrophone("off"), BotError, "bot.onCallMicrophone takes a function");
  // With our AI on the phone, the microphone stays with your code, and still asks nothing of the camera.
  const ai = new Bot("accueil", { calls: Calls.AI, timeout: 5 }).instructions("Vouvoie toujours.").onCallMicrophone(follow);
  assert.deepEqual([ai.manifest().evenements, ai.manifest().appels, "camera" in ai.manifest()], [["call.microphone"], { mode: "ia" }, false]);
});

test("a handler that returns nothing says nothing: {} on the wire, and the memory still kept", async () => {
  const bot = listen().onCallMicrophone(follow);
  const back = await bot.testCallMicrophone(true, { at: 40 });
  assert.ok(back instanceof Watched);
  assert.deepEqual([back.say, back.state, back.wire], [null, { microphone: true }, { etat: { microphone: true } }]);
  const quiet = listen().onCallMicrophone(() => undefined);
  assert.deepEqual((await quiet.testCallMicrophone(false)).wire, {});
  assert.deepEqual(await quiet.handle(callMicrophoneEvent(false)), {});
  assert.deepEqual(await listen().onCallMicrophone(() => null).handle(callMicrophoneEvent(true)), {});
});

test("a sentence is said by the voice; .hangup() ends the call; a string is a sentence", async () => {
  const off = await listen().onCallMicrophone(follow).testCallMicrophone(false, { at: 12.5 });
  assert.deepEqual([off.say.sentence, off.say.hangsUp, off.state, off.wire],
    ["Je ne vous entends plus.", false, { microphone: false }, { dire: "Je ne vous entends plus.", etat: { microphone: false } }]);
  const leaves = listen().onCallMicrophone((microphone) => (microphone.on ? null : new Say("Sans micro, l'appel s'arrête.").hangup()));
  assert.deepEqual(await leaves.handle(callMicrophoneEvent(false, { at: 3 })), { dire: "Sans micro, l'appel s'arrête.", fin: "raccrocher" });
  assert.deepEqual(await leaves.handle(callMicrophoneEvent(true, { at: 3 })), {});
  assert.deepEqual(await listen().onCallMicrophone(() => "Vous êtes là ?").handle(callMicrophoneEvent(false)), { dire: "Vous êtes là ?" });
});

test("the handler receives what the event says, and the microphone and the camera are two handlers told apart", async () => {
  const got = [];
  const bot = new Bot("accueil", { timeout: 5, language: "fr" }).onCallSpeech(() => "Oui.")
    .onCallMicrophone((microphone) => { got.push(["microphone", microphone.on, microphone.at, microphone.turn, microphone.elapsed, microphone.id, microphone.sender, microphone.language]); })
    .onCallCamera((camera) => { got.push(["camera", camera.on, camera.at]); });
  await bot.testCallMicrophone(false, { at: 12.5, turn: 3, sender: "33612345678", call: "k9" });
  await bot.testCallMicrophone(true, { at: 20, elapsed: 21 });
  await bot.handle({ type: "call.microphone", call: "k1", microphone: { on: true }, at: 4, turn: 2, elapsed: 4, from: "22890000000" });
  await bot.handle(callCameraEvent(false, { at: 5 }));
  // An event of microphone that carries a `camera` by mistake: the microphone is read, nothing else.
  await bot.handle({ type: "call.microphone", call: "k1", microphone: { on: false }, camera: { on: true }, at: 6, turn: 2, elapsed: 6, from: "22890000000" });
  assert.deepEqual(got, [["microphone", false, 12.5, 3, 12, "k9", "33612345678", "fr"], ["microphone", true, 20, 1, 21, "essai", "22890000000", "fr"],
    ["microphone", true, 4, 2, 4, "k1", "22890000000", "fr"], ["camera", false, 5], ["microphone", false, 6, 2, 6, "k1", "22890000000", "fr"]]);
});

test("what makes no sense after a change of microphone is refused, by name", async () => {
  const menu = new Menu("Bienvenue.", [new MenuChoice("1", "les horaires", "Ouvert de 8 h à 18 h.")]);
  const wrongs = [[() => new Say("Je vous passe quelqu'un.").handoff(), ".handoff()"], [() => new Say("À vous.").live("Parle du test."), ".live(…) or .endLive()"],
    [() => Say.silence(), "Say.silence()"], [() => new Say("Écoutez.").play("https://example.com/son.mp3"), ".play(…)"],
    [() => new Say("Noté.").text("Suivi envoyé."), "a written message or a file"]];
  for (const [returned, named] of wrongs) {
    await assert.rejects(listen().onCallMicrophone(returned).testCallMicrophone(false), (error) => {
      assert.ok(error instanceof ReplyError, String(error));
      assert.ok(error.message.includes(`bot.onCallMicrophone returned ${named}: after the microphone is muted or opened again, the voice says a sentence`), error.message);
      return true;
    }, named);
  }
  await assert.rejects(listen().onCallMicrophone(() => menu).testCallMicrophone(false), ReplyError);
  await assert.rejects(listen().onCallMicrophone(() => Reply.text("Bonjour")).testCallMicrophone(false), ReplyError);
  await assert.rejects(listen().onCallMicrophone(() => 42).testCallMicrophone(false), ReplyError);
  // The camera keeps its own words.
  await assert.rejects(listen().onCallCamera(() => Say.silence()).testCallCamera(false), /after the camera goes off or back on, the voice says a sentence/);
});

test("the local try refuses what is not a change of microphone, and a bot without the handler says what to add", async () => {
  const bot = listen().onCallMicrophone(follow);
  for (const wrong of ["off", 0, 1, null, undefined]) {
    await assert.rejects(bot.testCallMicrophone(wrong), /testCallMicrophone: on is true when the caller opens the microphone again, false when they mute it, e\.g\. bot\.testCallMicrophone\(false\)/);
  }
  for (const at of [-1, "12", NaN, Infinity]) {
    await assert.rejects(bot.testCallMicrophone(false, { at }), /testCallMicrophone: at is the seconds since the call started when the microphone changed, 0 or more/);
  }
  await assert.rejects(bot.testCallMicrophone(false, "12"), /testCallMicrophone: the options are an object/);
  await assert.rejects(listen().testCallMicrophone(false), /onCallMicrophone/);
  await assert.rejects(listen().onCallCamera(() => undefined).testCallMicrophone(false), /onCallMicrophone/);
});

test("callMicrophoneEvent: the event of the wire, and what is wrong refused before any call", () => {
  assert.deepEqual(callMicrophoneEvent(false), { type: "call.microphone", microphone: { on: false }, at: 0, turn: 1, elapsed: 0, from: "22890000000" });
  assert.deepEqual(callMicrophoneEvent(true, { at: 12.5, turn: 3, from: "33612345678", state: { vu: 1 } }),
    { type: "call.microphone", microphone: { on: true }, at: 12.5, turn: 3, elapsed: 12, from: "33612345678", state: { vu: 1 } });
  for (const wrong of ["off", 1, null]) {
    assert.throws(() => callMicrophoneEvent(wrong), (error) => error instanceof TechnasError && error.code === "invalid_request"
      && error.message.includes("on is true when the caller opens the microphone again") && error.message.includes("callMicrophoneEvent(false)"));
  }
  assert.throws(() => callMicrophoneEvent(false, { at: -2 }), (error) => error instanceof TechnasError && error.message.includes("at is the seconds since the call started"));
});

test("a manifest written by hand: call.microphone needs call.speech unless our AI leads, and nothing of the camera", async () => {
  const bare = "export const handle = async () => ({});\n";
  const base = { runtime: "node", entree: "bot.mjs", nom: "accueil", delai_s: 5 };
  const defectsOf = async (changes) => readManifest(folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) }))
    .then(() => [], (error) => { assert.ok(error instanceof TechnasError && error.code === "invalid_function", String(error)); return error.defects; });
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.microphone"] }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.video", "call.camera", "call.microphone"], camera: { intervalle_s: 10 } }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.microphone"] }),
    ["`evenements`: \"call.microphone\" needs \"call.speech\", the event that answers the caller. Without it nobody would speak"]);
  assert.deepEqual(await defectsOf({ evenements: ["connector.tool", "call.microphone"], outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro." }],
    appels: { mode: "ia" } }), []);
  // `camera` is the interval of the images: it still goes with call.video, never with call.microphone alone.
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.microphone"], camera: { intervalle_s: 5 } }),
    ["`camera` goes with \"call.video\" in `evenements`: add bot.onCallVideo((image, ctx) => { ... })"]);
});

test("responseDefects: {} or a sentence, then maybe raccrocher; nothing else", () => {
  const event = "call.microphone";
  assert.deepEqual(responseDefects(event, {}), []);
  assert.deepEqual(responseDefects(event, { etat: { vu: 1 } }), []);
  assert.deepEqual(responseDefects(event, { dire: "Je ne vous entends plus." }), []);
  assert.deepEqual(responseDefects(event, { dire: "Au revoir.", fin: "raccrocher" }), []);
  assert.deepEqual(responseDefects(event, { dire: "Un instant.", fin: "humain" }), [`\`fin\` is "raccrocher" after ${event}: no hand-off there`]);
  assert.deepEqual(responseDefects(event, { fin: "raccrocher" }), ["`fin` goes with `dire`: the voice says a sentence, then hangs up"]);
  assert.deepEqual(responseDefects(event, { dire: "" }), ["`dire` is what the voice says, 1 to 600 characters"]);
  assert.deepEqual(responseDefects(event, { dire: "Oui.", actions: [] }), [`${event} answers {} or { dire, fin, montrer }: \`actions\` does not go there`]);
  assert.deepEqual(responseDefects(event, { dire: "Oui.", jouer: [] }), [`${event} answers {} or { dire, fin, montrer }: \`jouer\` does not go there`]);
});

const PLAIN = { bold: (s) => s, dim: (s) => s, yellow: (s) => s, green: (s) => s, red: (s) => s, cyan: (s) => s };
test("the terminal: the microphone on or off and when, then the voice or nothing", () => {
  const paint = new Proxy(PLAIN, { get: (target, name) => target[name] ?? ((s) => s) });
  assert.deepEqual(asked(callMicrophoneEvent(false, { at: 12.5 }), paint), ["Caller › microphone off at 12.5 s"]);
  assert.deepEqual(asked(callMicrophoneEvent(true), paint), ["Caller › microphone on at 0 s"]);
  assert.deepEqual(asked(callCameraEvent(false), paint), ["Caller › camera off at 0 s"]);
  const event = callMicrophoneEvent(false);
  assert.deepEqual(answered({}, paint, event).map((line) => line.trim()), ["nothing said: the call goes on"]);
  assert.deepEqual(answered({ dire: "Rouvrez." }, paint, event), ["Bot (voice) › Rouvrez."]);
  assert.deepEqual(answered({ dire: "Au revoir.", fin: "raccrocher" }, paint, event).map((line) => line.trim()), ["Bot (voice) › Au revoir.", "hangs up"]);
  assert.ok(answered({ dire: "Oui.", fin: "humain" }, paint, event).join("\n").includes("\"fin\": \"humain\""), "an answer Technas does not know is shown as it is");
});

const SOURCE = `import { Bot, Say } from "technas/bot";
const bot = new Bot("accueil", { timeout: 5 });
bot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));
bot.onCallMicrophone((microphone, ctx) => {
  ctx.state.microphone = microphone.on;
  if (!microphone.on) return microphone.at >= 60 ? new Say("L'appel s'arrête.").hangup() : new Say("Je ne vous entends plus.");
});
export const handle = bot.handle;
`;
const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line));

test("run --call-microphone: the change as the caller sends it, then the voice; --json; the memory", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  let r = await technas(["run", root, "--call-microphone", "off", "--microphone-at", "12.5", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › microphone off at 12.5 s\nBot (voice) › Je ne vous entends plus.\nmemory · microphone=false\n"), r.out);
  r = await technas(["run", root, "--call-microphone", "on", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › microphone on at 0 s\n") && r.out.includes("nothing said: the call goes on") && r.out.includes("memory · microphone=true"), r.out);
  r = await technas(["run", root, "--call-microphone", "off", "--microphone-at", "61", "--state", "{}", "--json"]);
  assert.deepEqual([JSON.parse(r.out).ok, JSON.parse(r.out).response], [true, { dire: "L'appel s'arrête.", fin: "raccrocher", etat: { microphone: false } }]);
});

test("run refuses a wrong change of microphone before anything runs", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  for (const [argv, said] of [[["--call-microphone", "maybe"], "--call-microphone is on (the caller opens the microphone again) or off (they mute it)"],
    [["--call-microphone", "off", "--microphone-at", "-3"], "--microphone-at is the seconds since the call started, 0 or more"],
    [["--call-microphone", "off", "--microphone-at", "soon"], "--microphone-at is the seconds since the call started, 0 or more"],
    [["--message", "Bonjour", "--microphone-at", "3"], "--microphone-at goes with --call-microphone"],
    [["--call-camera", "off", "--microphone-at", "3"], "--microphone-at goes with --call-microphone"],
    [["--call-microphone", "off", "--camera-at", "3"], "--camera-at goes with --call-camera"],
    [["--call-microphone", "off", "--call-camera", "off"], "one event"]]) {
    const r = await technas(["run", root, ...argv]);
    assert.equal(r.code, 2, `${argv.join(" ")}: ${r.out}${r.err}`);
    assert.ok(r.err.includes(said), `${said} | ${r.err}`);
  }
});

test("check: the row `calls` says that the code follows the microphone; without a voice it is refused", async () => {
  let r = await technas(["check", folder({ "bot.mjs": SOURCE })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(rowOf(r.out).map((row) => row.replace(/^ {2}calls +/, "")),
    ["your code answers each turn (onCallSpeech); your code is told when the caller mutes the microphone or opens it again (onCallMicrophone)"]);
  assert.ok(r.out.includes("call.speech, call.microphone"), r.out);
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace(/bot\.onCallMicrophone\([\s\S]*?\n\}\);\n/, "") })]);
  assert.ok(rowOf(r.out).length === 1 && !rowOf(r.out)[0].includes("microphone"), r.out);
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace("bot.onCallSpeech((turn, ctx) => new Say(\"Je vous écoute.\"));\n", "") })]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("has bot.onCallMicrophone but no bot.onCallSpeech"), r.err);
});

test("the MCP tools take call_microphone and microphone_at, and refuse a time that is not a number", () => {
  const argv = (name, args) => TOOLS.find((tool) => tool.name === name).argv(args);
  for (const name of ["technas_run", "technas_invoke"]) {
    const properties = TOOLS.find((tool) => tool.name === name).describe().inputSchema.properties;
    assert.deepEqual([properties.call_microphone.enum, properties.microphone_at.type], [["on", "off"], "number"], name);
    assert.ok(TOOLS.find((tool) => tool.name === name).description.includes("`call_microphone` (with `microphone_at`)"), name);
  }
  assert.deepEqual(argv("technas_run", { directory: "x", call_microphone: "off", microphone_at: 12.5 }), ["run", "x", "--call-microphone", "off", "--microphone-at", "12.5"]);
  assert.deepEqual(argv("technas_invoke", { name: "accueil", call_microphone: "on" }), ["invoke", "accueil", "--call-microphone", "on"]);
  assert.throws(() => argv("technas_run", { directory: "x", call_microphone: "off", microphone_at: "12" }), (error) => error.message === "`microphone_at` is a number of seconds.");
});

// ── The frame of the live stream: Microphone, type 5 ─────────────────────────────────────────────────────────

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

test("a frame of type 5 says the microphone of the caller: decode, encode, and what it shows", () => {
  assert.equal(FrameType.MICROPHONE, 5);
  assert.deepEqual({ ...decode(Buffer.from([5, 0, 0, 0x30, 0x39, 1])) }, { type: "microphone", on: true, atMs: 12345 });
  assert.deepEqual({ ...decode(Buffer.from([5, 0xff, 0xff, 0xff, 0xff, 0])) }, { type: "microphone", on: false, atMs: 4294967295 });
  assert.ok(decode(Buffer.from([5, 0, 0, 0, 0, 1])) instanceof Microphone && Object.isFrozen(decode(Buffer.from([5, 0, 0, 0, 0, 1]))));
  for (const one of [new Microphone(true, 7), new Microphone(false, 8)]) assert.deepEqual({ ...decode(encode(one)) }, { ...one });
  assert.ok(encode(new Microphone(false, 8)).equals(Buffer.from([5, 0, 0, 0, 8, 0])) && encode(new Microphone(true, 258)).equals(Buffer.from([5, 0, 0, 1, 2, 1])));
  assert.equal(inspect(new Microphone(true, 3)), "Microphone { on: true, atMs: 3 }");
  // The camera is not the microphone, and the next type stays unknown.
  assert.ok(decode(Buffer.from([3, 0, 0, 0, 0, 1])) instanceof Camera && !(decode(Buffer.from([3, 0, 0, 0, 0, 1])) instanceof Microphone));
  assert.ok(decode(Buffer.from([7, 0, 0, 0, 0, 1])) instanceof Unknown);
  assert.throws(() => encode({ type: "microphone", on: true, atMs: 3 }), (error) => error instanceof StreamError && error.message.includes("a Camera, a Microphone, an Interrupted or an End"));
});

test("a frame of microphone that is not one byte 0 or 1 is refused", () => {
  for (const [bytes, said] of [[[5, 0, 0, 0, 0], "carries 0 bytes"], [[5, 0, 0, 0, 0, 2], "1 (open) or 0 (muted); this one carries 1 byte."], [[5, 0, 0, 0, 0, 1, 1], "carries 2 bytes"]]) {
    assert.throws(() => decode(Buffer.from(bytes)), (error) => error instanceof StreamError && error.code === "invalid_frame"
      && error.message.startsWith("A frame of microphone carries one byte") && error.message.includes(said), said);
  }
});

test("the reader yields the state said at the connection, then each change", async () => {
  // As Technas sends it: the current state first, said to each reader, then one frame for each change.
  const sent = [HEADER, frame(5, 0, Buffer.from([1])), frame(1, 20, PCM), frame(5, 300, Buffer.from([0])), frame(5, 900, Buffer.from([1])), frame(1, 920, PCM), frame(0, 940)];
  const frames = await withHub(sent, (url) => readAll(url, SECRET));
  assert.deepEqual(frames.map((one) => [one.type, one.atMs, one.on]),
    [["microphone", 0, true], ["audio", 20, undefined], ["microphone", 300, false], ["microphone", 900, true], ["audio", 920, undefined]]);
  assert.ok(frames[0] instanceof Microphone && frames[1] instanceof Audio);
});

test("replay({ microphoneOff }) mutes the microphone and sends no sound meanwhile", async () => {
  let [frames, serving] = await played({ microphoneOff: [0.2, 0.4] });
  assert.deepEqual(frames.filter((one) => one.type === "microphone").map((one) => [one.on, one.atMs]), [[false, 200], [true, 400]]);
  const sounds = frames.filter((one) => one.type === "audio").map((one) => one.atMs);
  assert.deepEqual(sounds, [...Array.from({ length: 10 }, (_, n) => 20 * (n + 1)), ...Array.from({ length: 5 }, (_, n) => 20 * (n + 21))]);      // nothing from 200 to 400 ms
  assert.equal(serving.audioFrames, 15);
  const order = frames.map((one) => one.type);
  assert.deepEqual([order.indexOf("microphone"), order[11], order[12]], [10, "microphone", "audio"]);
  // Muted until the end: the microphone never opens again, and no sound comes after it.
  [frames] = await played({ microphoneOff: [0.3, 9] });
  assert.deepEqual(frames.filter((one) => one.type === "microphone").map((one) => [one.on, one.atMs]), [[false, 300]]);
  assert.equal(Math.max(...frames.filter((one) => one.type === "audio").map((one) => one.atMs)), 300);
  // With the camera: the two states are told apart, and the images go on while the microphone is muted.
  [frames] = await played({ video: true, fps: 10, microphoneOff: [0.2, 0.4], cameraOff: [0.1, 0.2] });
  assert.deepEqual(frames.filter((one) => one.type === "camera" || one.type === "microphone").map((one) => [one.type, one.on, one.atMs]),
    [["camera", false, 100], ["camera", true, 200], ["microphone", false, 200], ["microphone", true, 400]]);
  assert.deepEqual(frames.filter((one) => one.type === "video").map((one) => one.atMs), [0, 200, 300, 400]);
  // Without it, nothing changes: no frame of microphone at all.
  [frames, serving] = await played({});
  assert.deepEqual([frames.some((one) => one.type === "microphone"), serving.audioFrames], [false, 25]);
});

test("replay refuses a wrong microphoneOff", async () => {
  for (const [options, said] of [[{ audio: false, video: true, microphoneOff: [1, 2] }, "with audio"], [{ microphoneOff: [3, 2] }, "muted and opened again"],
    [{ microphoneOff: [-1, 2] }, "muted and opened again"], [{ microphoneOff: [1] }, "muted and opened again"], [{ microphoneOff: "2-3" }, "muted and opened again"]]) {
    // A replay that starts by mistake is closed, so that a wrong guard fails this test instead of keeping it open.
    const starting = replay(options).then(async (serving) => { await serving.close(); return serving; });
    await assert.rejects(starting, (error) => error instanceof StreamError && error.code === "invalid_request"
      && error.message.includes("replay({ microphoneOff: [2, 3] })") && error.message.includes(said), JSON.stringify(options));
  }
});

// ── The guide, the types, the docs ───────────────────────────────────────────────────────────────────────────

test("the guide: the handler, the try, the class, the options, the wire, the frame, and the rule with our AI", () => {
  const told = JSON.stringify(GUIDE);
  for (const word of ["onCallMicrophone((microphone, ctx) => Say | string | nothing)", "await testCallMicrophone(on,", "\"name\":\"CallMicrophone\"", "--call-microphone",
    "--microphone-at", "\"type\":\"call.microphone\"", "\"microphone\":{\"on\":false}", "in any call, audio or video", "it needs nothing of the camera",
    "needs neither call.video nor call.camera", "bot.onCallMicrophone too: your code is told when the caller mutes the microphone or opens it again.",
    "5 the microphone of the caller open (1) or muted (0)", "while it is muted no sound is sent at all", "not a broken stream", "frame.type === \\\"microphone\\\""]) {
    assert.ok(told.includes(word), word);
  }
  const handlers = GUIDE.calls.handlers.map((handler) => handler.method);
  assert.deepEqual(handlers.slice(handlers.indexOf("onCallKeys"), handlers.indexOf("onCallEnd") + 1), ["onCallKeys", "onCallVideo", "onCallCamera", "onCallMicrophone", "onCallInterrupted", "onCallStream", "onCallEnd"]);
  assert.deepEqual(GUIDE.calls.handlers.find((handler) => handler.method === "onCallMicrophone").try, "technas run . --call-microphone off --microphone-at 12.5");
  const text = guideText();
  for (const word of ["onCallMicrophone", "--call-microphone"]) assert.ok(text.includes(word), word);
});

test("the types: the class, the handler, the try, the event, the frame, the option of replay", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["export declare class CallMicrophone {", "export type CallMicrophoneHandler = (microphone: CallMicrophone, ctx: Context) => MaybePromise<Say | string | void | null>;",
    "onCallMicrophone(handler: CallMicrophoneHandler): this;", "testCallMicrophone(on: boolean, options?: TestCallMicrophoneOptions): Promise<Watched>;",
    "static fromEvent(event: Record<string, unknown>): CallMicrophone;"]) {
    assert.ok(types.includes(word), word);
  }
  const wire = read("src/functions.d.ts");
  for (const word of ["export interface CallMicrophoneEvent extends EventCommon {", 'type: "call.microphone";', "microphone: { on: boolean };", 'readonly CALL_MICROPHONE: "call.microphone";',
    "| CallCameraEvent | CallMicrophoneEvent | CallInterruptedEvent |", "export declare function callMicrophoneEvent(on: boolean,"]) {
    assert.ok(wire.includes(word), word);
  }
  const frames = read("src/stream.d.ts");
  for (const word of ["readonly MICROPHONE: 5", "export declare class Microphone {", 'readonly type: "microphone";', "export type Frame = Audio | Video | Camera | Microphone | Interrupted | End | Flush | Unknown;",
    "[Symbol.asyncIterator](): AsyncIterableIterator<Audio | Video | Camera | Microphone | Interrupted>;", "microphoneOff?: [number, number] | null;"]) {
    assert.ok(frames.includes(word), word);
  }
});

test("the docs tell the microphone: the handler, its try, the frame of the stream, and that no sound comes while it is muted", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt", "CHANGELOG.md"]) {
    const text = read(name);
    for (const word of ["bot.onCallMicrophone((microphone, ctx) => …)", "microphone.on", "microphone.at", "bot.testCallMicrophone(false, { at: 12.5 })", "--call-microphone off",
      "frame.type === \"microphone\"", "microphoneOff: [2, 3]", "0.70.0"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    assert.ok(/no sound|aucun son/.test(text), `${name}: no sound while muted`);
  }
  const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.70.0\n"));
  for (const word of ["onCallMicrophone", "CallMicrophone", "testCallMicrophone", "callMicrophoneEvent", "Microphone", "type 5", "microphoneOff", "audio call"]) assert.ok(top.includes(word), word);
  assert.ok(!top.includes("—"));
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) assert.ok(/onCallCamera`, `onCallMicrophone`, `onCallInterrupted`, `onCallStream` (or|ou) `onCallEnd`/.test(read(name)), name);
});

test("a bot written with t and tools still has no microphone unless it asks for it", () => {
  const bot = new Bot("accueil", { timeout: 5 }).tool("etat", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro") } }, () => ({}))
    .onCallSpeech(() => "Oui.");
  assert.deepEqual([bot.manifest().evenements.includes("call.microphone"), "microphone" in bot.manifest()], [false, false]);
});
