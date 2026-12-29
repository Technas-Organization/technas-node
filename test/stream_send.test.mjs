// 0.69.0: what a server SENDS into a call, on the stream it reads. `bot.callStream({ sendAudio: true, sendVideo: true })`
// declares it, `call.stream.send` and `stream.format.send` say what Technas grants, and `stream.sendAudio(pcm)`,
// `stream.sendVideo(jpeg)`, `stream.flush()` send. No test here places a call or reaches a real network.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, BotError, CallStream, localStream } from "../src/bot.mjs";
import { readManifest } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import * as stream from "../src/stream.js";
import { Flush, FrameType, StreamError, TEST_JPEG, Unknown, _cut, connect, decode, encode, formatToWire, parseFormat, replay } from "../src/stream.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-stream-send-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

const SECRET = "s3cr3t-of-the-stream-0123456789abcdefghijklmnopq";
const IDENT = "public-id-of-the-stream-0123456789abcdefghijklm";
const URL_ = `wss://bot.technas.fr/fonctions/flux/${IDENT}`;
const OFFER = { id: IDENT, url: URL_, secret: SECRET, audio: true, video: false, images_par_s: 5 };
const TRACK = { format: "s16le", rate: 16000, channels: 1, frame_ms: 20 };
const TAKEN = { format: "s16le", rate: 16000, channels: 1, frameMs: 20 };
const SENDS = { audio: TRACK, video: { format: "jpeg", max_fps: 15 } };
const header = (send = SENDS, more = {}) => JSON.stringify({ v: 1, audio: TRACK, video: null, ...(send === undefined ? {} : { send }), ...more });
const NO_SEND = JSON.stringify({ v: 1, audio: TRACK, video: null });
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const frame = (kind, atMs, payload = Buffer.alloc(0)) => {
  const head = Buffer.alloc(5);
  head[0] = kind;
  head.writeUInt32BE(atMs, 1);
  return Buffer.concat([head, payload]);
};

// A WebSocket server of this machine, written apart from the SDK: it says `first`, then keeps every message the reader sends.
async function taking(first, { closeWith = null } = {}) {
  const got = [];
  const sockets = new Set();
  const server = http.createServer((request, response) => { response.writeHead(400); response.end(); });
  server.on("upgrade", (request, socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const text = Buffer.from(first);
    socket.write(Buffer.concat([text.length < 126 ? Buffer.from([0x81, text.length]) : Buffer.from([0x81, 126, text.length >> 8, text.length & 0xff]), text]));
    if (closeWith !== null) {
      socket.write(Buffer.from([0x88, 2, closeWith >> 8, closeWith & 0xff]));
      socket.end();
      return;
    }
    let pending = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        if (pending.length < 2) return;
        const opcode = pending[0] & 0x0f;
        let length = pending[1] & 0x7f;
        let offset = 2;
        if (length === 126) { if (pending.length < 4) return; length = pending.readUInt16BE(2); offset = 4; }
        else if (length === 127) { if (pending.length < 10) return; length = Number(pending.readBigUInt64BE(2)); offset = 10; }
        assert.ok(pending[1] & 0x80, "a client masks what it sends");
        if (pending.length < offset + 4 + length) return;
        const mask = pending.subarray(offset, offset + 4);
        const payload = Buffer.from(pending.subarray(offset + 4, offset + 4 + length));
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
        pending = pending.subarray(offset + 4 + length);
        if (opcode === 0x8) { socket.end(Buffer.from([0x88, 0])); return; }
        if (opcode === 0x2) got.push(payload);
        else if (opcode === 0x1) got.push(payload.toString("utf8"));
      }
    });
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return { url: `ws://127.0.0.1:${server.address().port}/fonctions/flux/${IDENT}`, got,
    stop: () => new Promise((resolve) => { for (const socket of sockets) socket.destroy(); server.close(resolve); }) };
}

// What a hub received from a reader that runs `act(stream)`.
async function sending(first, act) {
  const served = await taking(first);
  try {
    const reading = await connect(served.url, SECRET).open();
    try {
      await act(reading);
    } finally {
      await reading.close();
    }
    await sleep(60);                                 // the hub reads what was sent before the reader left
    return served.got;
  } finally {
    await served.stop();
  }
}

async function refusedSend(first, act) {
  let told = null;
  const got = await sending(first, async (reading) => {
    try {
      await act(reading);
    } catch (error) {
      told = error;
    }
  });
  assert.ok(told instanceof StreamError, `should have thrown a StreamError: ${told}`);
  assert.ok(!told.message.includes(SECRET));
  return [told, got];
}

async function withReplay(options, use) {
  const played = await replay(options);
  try {
    return await use(played);
  } finally {
    await played.close();
  }
}

// Reads a stream to its end; the close code when it broke.
async function toTheEnd(reading) {
  try {
    for await (const one of reading) void one;
    return null;
  } catch (error) {
    if (!(error instanceof StreamError)) throw error;
    return error.closeCode;
  }
}

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

const listens = (options) => new Bot("ecoute", { timeout: 5, ...options }).onCallStart(() => "Bonjour, je vous écoute.").onCallSpeech(() => "Je note.");
const fluxOf = (options) => listens().callStream(options).manifest().flux;
const refusedBot = (build, ...words) => {
  assert.throws(build, (error) => {
    assert.ok(error instanceof BotError, String(error));
    for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
    return true;
  });
};

// ── The names ────────────────────────────────────────────────────────────────────────────────

test("the new names", () => {
  assert.deepEqual([stream.VERSION, JSON.parse(read("package.json")).version], ["0.75.0", "0.75.0"]);
  assert.deepEqual([FrameType.FLUSH, stream.SEND_AUDIO_MIN_BYTES, stream.SEND_AUDIO_MAX_BYTES], [4, 640, 3200]);
  assert.deepEqual([stream.SEND_IMAGE_MAX_BYTES, stream.SEND_MAX_FPS, stream.SEND_AUDIO_AHEAD], [300000, 15, 1]);
});

// ── The declaration ──────────────────────────────────────────────────────────────────────────

test("the manifest carries entrant only when the server sends", () => {
  assert.deepEqual(fluxOf({ audio: true, video: true }), { audio: true, video: true, images_par_s: 5 });            // as before 0.69.0
  assert.ok(!("entrant" in fluxOf({ sendAudio: false, sendVideo: false })));
  assert.deepEqual(fluxOf({ sendAudio: true }), { audio: true, video: false, images_par_s: 5, entrant: { audio: true, video: false } });
  assert.deepEqual(fluxOf({ video: true, fps: 10, sendVideo: true, announce: "Cet appel est écouté par notre assistant." }),
    { audio: true, video: true, images_par_s: 10, annonce: "Cet appel est écouté par notre assistant.", entrant: { audio: false, video: true } });
  assert.deepEqual(fluxOf({ sendAudio: true, sendVideo: true }).entrant, { audio: true, video: true });
  assert.equal(listens().callStream({ sendAudio: true }).manifest().evenements.at(-1), "call.stream");
});

test("audio is true when left out, and a server that only talks writes false in full", () => {
  assert.equal(fluxOf({ sendAudio: true }).audio, true);                          // audio left out: the bot LISTENS, the caller is told
  assert.deepEqual(fluxOf({ audio: false, sendAudio: true }), { audio: false, video: false, images_par_s: 5, entrant: { audio: true, video: false } });
  assert.deepEqual(fluxOf({ audio: false, sendVideo: true }).entrant, { audio: false, video: true });
  refusedBot(() => listens().callStream({ audio: false }), "asks for nothing", "{ audio: false, sendAudio: true }");   // neither way: still refused
  refusedBot(() => listens().callStream({ audio: false, video: false, sendAudio: false, sendVideo: false }), "asks for nothing");
  const told = read("src/bot.mjs");
  for (const said of ["`audio` is true when you leave it out, with `sendAudio` too", "writes `audio: false` in full", "bot.callStream({ audio: false, sendAudio: true });"]) {
    assert.ok(told.includes(said), said);
  }
});

test("what is sent is true or false", () => {
  for (const [options, name] of [[{ sendAudio: 1 }, "sendAudio"], [{ sendAudio: "yes" }, "sendAudio"], [{ sendVideo: null }, "sendVideo"], [{ sendVideo: 0 }, "sendVideo"]]) {
    refusedBot(() => listens().callStream(options), `bot.callStream({ ${name} }): true or false`);
  }
});

test("the addresses allowed are not declared: Technas would refuse them", async () => {
  refusedBot(() => listens().callStream({ allow: ["203.0.113.4"] }), "bot.callStream({ allow }): the options are audio, video, fps, announce, sendAudio, sendVideo and interruptible");
  assert.ok(!("adresses" in fluxOf({ sendAudio: true, sendVideo: true })));
  const root = folder({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs", nom: "ecoute", evenements: ["call.start", "call.speech", "call.stream"],
    flux: { audio: true, adresses: ["203.0.113.4"] } }), "bot.mjs": "export const handle = () => ({});\n" });
  await assert.rejects(readManifest(root), (error) => error.message.includes("`flux` is {"));
});

test("a manifest that sends is checked like the hub checks it", async () => {
  const written = (flux) => folder({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs", nom: "ecoute", evenements: ["call.start", "call.speech", "call.stream"], flux }),
    "bot.mjs": "export const handle = () => ({});\n" });
  for (const [flux, said] of [[{ audio: true, entrant: [] }, "`flux.entrant` is {"], [{ audio: true, entrant: true }, "`flux.entrant` is {"],
    [{ audio: true, entrant: { audio: 1 } }, "`flux.entrant` is {"], [{ audio: true, entrant: { audio: true, video: "non" } }, "`flux.entrant` is {"],
    [{ audio: true, entrant: { audio: true, son: true } }, "`flux.entrant` is {"],
    [{ audio: false, entrant: { audio: false, video: false } }, "carries neither the sound nor the images"], [{ audio: false, entrant: {} }, "carries neither the sound nor the images"]]) {
    await assert.rejects(readManifest(written(flux)), (error) => { assert.ok(error.message.includes(said), `${JSON.stringify(flux)}: ${error.message}`); return true; });
  }
  for (const flux of [{ entrant: {} }, { entrant: { audio: true } }, { entrant: { video: true } }, { audio: false, video: false, entrant: { audio: true } },
    { audio: false, entrant: { audio: false, video: true } }, { audio: true, video: true, images_par_s: 15, annonce: "x".repeat(10), entrant: { audio: true, video: true } }]) {
    assert.deepEqual((await readManifest(written(flux))).flux, flux);
  }
});

// ── The offer ────────────────────────────────────────────────────────────────────────────────

test("the offer says what may be sent, and nothing when it says nothing", () => {
  const plain = CallStream.fromEvent(OFFER);
  assert.deepEqual(plain.send, { audio: false, video: false });
  assert.ok(!("send" in plain.toEvent()) && !("send" in plain.toJSON()) && !inspect(plain).includes("send"));
  for (const send of [null, "oui", [], {}, { audio: "true", video: 1 }, { audio: false, video: false }]) {
    assert.deepEqual(CallStream.fromEvent({ ...OFFER, send }).send, { audio: false, video: false }, JSON.stringify(send));
  }
  const talks = CallStream.fromEvent({ ...OFFER, send: { audio: true, video: false } });
  assert.deepEqual([talks.send.audio, talks.send.video], [true, false]);
  assert.deepEqual(talks.toEvent(), { ...OFFER, send: { audio: true, video: false } });
  assert.deepEqual(CallStream.fromEvent(talks.toEvent()).toEvent(), talks.toEvent());
  assert.ok(!inspect(talks).includes(SECRET) && inspect(talks).includes('"send":{"audio":true,"video":false}'), inspect(talks));
  const built = new CallStream({ url: URL_, secret: SECRET, sendAudio: true, sendVideo: true });
  assert.deepEqual([built.audio, built.send.audio, built.send.video], [false, true, true]);
  assert.deepEqual(new CallStream({ url: URL_, secret: SECRET, sendAudio: 1, sendVideo: "yes" }).send, { audio: false, video: false });      // only true grants
  assert.throws(() => { built.send = { audio: false, video: false }; }, TypeError);
  assert.throws(() => { built.send.audio = false; }, TypeError);
});

test("the local try offers to send what the bot declares", async () => {
  assert.ok(!("send" in localStream({ audio: true })));
  assert.deepEqual(localStream({ audio: false, entrant: { audio: true } }).send, { audio: true, video: false });
  assert.deepEqual(localStream({ entrant: { audio: true, video: true } }).send, { audio: true, video: true });
  const seen = [];
  const bot = new Bot("parle", { timeout: 5 }).onCallStart((call) => { seen.push(call.stream); return "Bonjour."; }).onCallSpeech(() => "Je note.")
    .callStream({ audio: false, sendAudio: true });
  await bot.testCallStart();
  assert.deepEqual([seen[0].audio, seen[0].send.audio, seen[0].send.video], [false, true, false]);
});

// ── The first message ────────────────────────────────────────────────────────────────────────

test("the first message says what may be sent", () => {
  const nothing = { audio: null, video: null };
  assert.deepEqual(parseFormat(NO_SEND).send, nothing);                                           // absent: nothing
  assert.deepEqual(parseFormat(header(null)).send, nothing);                                      // null: nothing
  assert.deepEqual(parseFormat(header({ audio: null, video: null })).send, nothing);              // declared, switched off
  assert.deepEqual(parseFormat(header("oui")).send, nothing);
  const both = parseFormat(header());
  assert.deepEqual(both.send, { audio: TAKEN, video: { format: "jpeg", maxFps: 15 } });
  assert.deepEqual(parseFormat(header({ audio: TRACK })).send, { audio: TAKEN, video: null });
  assert.deepEqual(parseFormat(header({ video: { format: "jpeg", max_fps: 10 } })).send.video, { format: "jpeg", maxFps: 10 });
  const only = parseFormat(JSON.stringify({ v: 1, audio: null, video: null, send: SENDS }));
  assert.deepEqual([only.audio, only.video, only.send.audio !== null], [null, null, true]);         // a server that only talks
  assert.deepEqual(formatToWire(both).send, SENDS);
  assert.deepEqual(parseFormat(JSON.stringify(formatToWire(both))), both);
  assert.ok(!("send" in formatToWire(parseFormat(NO_SEND))));                                      // as before 0.69.0
  assert.throws(() => { both.send.audio = null; }, TypeError);
});

test("a flush is a frame of type 4 with no payload", () => {
  assert.ok(encode(new Flush(7)).equals(Buffer.from([4, 0, 0, 0, 7])));
  const read1 = decode(Buffer.from([4, 0, 0, 0, 7]));
  assert.ok(read1 instanceof Flush && read1.type === "flush" && read1.atMs === 7 && inspect(read1) === "Flush { atMs: 7 }");
  const more = decode(frame(4, 7, Buffer.from("x")));
  assert.ok(more instanceof Unknown && more.code === 4);
});

// ── Sending ──────────────────────────────────────────────────────────────────────────────────

test("a sound of 20 ms leaves as one frame of type 1", async () => {
  const pcm = Buffer.from(Array.from({ length: 640 }, (_, i) => i % 251));
  for (const given of [pcm, new Uint8Array(pcm), pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)]) {
    const got = await sending(header(), (reading) => reading.sendAudio(given));
    assert.equal(got.length, 1);
    assert.deepEqual([got[0][0], got[0].subarray(5).equals(pcm)], [1, true]);
    assert.ok(got[0].readUInt32BE(1) < 5000, "the instant since the stream opened");
  }
});

test("a longer sound is cut in frames of 20 ms and the last carries what is left", async () => {
  for (const [size, sizes] of [[640, [640]], [642, [642]], [1278, [1278]], [1280, [640, 640]], [2000, [640, 640, 720]], [3200, [640, 640, 640, 640, 640]],
    [3202, [640, 640, 640, 640, 642]], [6400, Array(10).fill(640)]]) {
    const pcm = Buffer.from(Array.from({ length: size }, (_, i) => i % 251));
    const got = await sending(header(), (reading) => reading.sendAudio(pcm));
    assert.deepEqual(got.map((one) => one.length - 5), sizes, String(size));
    assert.ok(got.every((one) => one[0] === 1) && Buffer.concat(got.map((one) => one.subarray(5))).equals(pcm), "nothing lost, nothing added, in order");
  }
});

test("no frame cut is outside what Technas takes", () => {
  for (let size = 640; size < 9000; size += 2) {
    const cut = _cut(Buffer.alloc(size));
    assert.equal(cut.reduce((sum, chunk) => sum + chunk.length, 0), size);
    assert.ok(cut.every((chunk) => chunk.length >= 640 && chunk.length <= 3200 && chunk.length % 2 === 0), String(size));
    assert.ok(cut.slice(0, -1).every((chunk) => chunk.length === 640) && cut.at(-1).length < 1280, String(size));
  }
});

test("a sound Technas would not take is refused and nothing is sent", async () => {
  for (const [pcm, said] of [[Buffer.alloc(641), "641 bytes is half a sample"], [Buffer.alloc(1), "1 bytes is half a sample"],
    [Buffer.alloc(638), "638 bytes is less than 20 ms of sound (640 bytes at 16,000 Hz)"], [Buffer.alloc(0), "0 bytes is less than 20 ms"],
    ["son", "pcm is bytes"], [null, "pcm is bytes"], [[1, 2], "pcm is bytes"]]) {
    const [told, got] = await refusedSend(header(), (reading) => reading.sendAudio(pcm));
    assert.deepEqual([told.code, got.length], ["invalid_frame", 0], said);
    assert.ok(told.message.includes(said), `${said} | ${told.message}`);
  }
});

test("an image Technas would not take is refused and nothing is sent", async () => {
  for (const [jpeg, said] of [[Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(100)]), "these 108 bytes are not a JPEG (a JPEG starts with FF D8)"],
    [Buffer.alloc(0), "these 0 bytes are not a JPEG"], [Buffer.from([0xff]), "not a JPEG"],
    [Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(300000 - 1)]), "this image has 300,001 bytes, Technas takes 300,000 at most"],
    ["image", "jpeg is the bytes of one whole JPEG"]]) {
    const [told, got] = await refusedSend(header(), (reading) => reading.sendVideo(jpeg));
    assert.deepEqual([told.code, got.length], ["invalid_frame", 0], said);
    assert.ok(told.message.includes(said), `${said} | ${told.message}`);
  }
});

test("an image leaves as one frame of type 2, up to 300,000 bytes", async () => {
  const largest = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(300000 - 2)]);
  const got = await sending(header(), async (reading) => {
    await reading.sendVideo(TEST_JPEG);
    await reading.sendVideo(largest);
    await reading.sendVideo(Buffer.from([0xff, 0xd8]));          // what starts as a JPEG is sent: Technas judges the rest
  });
  assert.deepEqual(got.map((one) => [one[0], one.length - 5]), [[2, TEST_JPEG.length], [2, 300000], [2, 2]]);
  assert.ok(got[0].subarray(5).equals(TEST_JPEG) && got[1].subarray(5).equals(largest));
});

test("what Technas did not grant is refused before anything is sent", async () => {
  const given = { sendAudio: [Buffer.alloc(640)], sendVideo: [TEST_JPEG], flush: [] };
  for (const [first, call, what] of [[NO_SEND, "sendAudio", "audio"], [header(null), "sendAudio", "audio"], [header({ audio: null, video: SENDS.video }), "sendAudio", "audio"],
    [header({ audio: null, video: SENDS.video }), "flush", "audio"], [NO_SEND, "flush", "audio"], [NO_SEND, "sendVideo", "video"],
    [header({ audio: TRACK, video: null }), "sendVideo", "video"], [header({ audio: TRACK }), "sendVideo", "video"]]) {
    const [told, got] = await refusedSend(first, (reading) => reading[call](...given[call]));
    assert.deepEqual([told.code, got.length], ["not_granted", 0], `${call} ${first}`);
    for (const said of [`stream.format.send.${what} is null`, `call.stream.send.${what}`, what === "audio" ? "bot.callStream({ sendAudio: true })" : "bot.callStream({ sendVideo: true })",
      "Nothing was sent"]) {
      assert.ok(told.message.includes(said), `${said} | ${told.message}`);
    }
    assert.equal(told.message.includes("video call on Technas Chat"), what === "video");
  }
});

test("flush sends a frame of type 4 and nothing else", async () => {
  const got = await sending(header({ audio: TRACK, video: null }), (reading) => reading.flush());
  assert.deepEqual(got.map((one) => [one[0], one.length]), [[4, 5]]);
});

test("nothing is sent before the stream is open, nor after it closed", async () => {
  const served = await taking(header());
  try {
    const reading = connect(served.url, SECRET);
    const early = await reading.sendAudio(Buffer.alloc(640)).catch((error) => error);
    assert.ok(early instanceof StreamError && early.code === "invalid_request" && early.message.includes("not open yet"), String(early));
    await reading.open();
    await reading.close();
    for (const late of [await reading.sendAudio(Buffer.alloc(640)).catch((error) => error), await reading.flush().catch((error) => error),
      await reading.sendVideo(TEST_JPEG).catch((error) => error)]) {
      assert.ok(late instanceof StreamError && late.code === "closed" && late.message.includes("nothing can be sent any more"), String(late));
    }
    await sleep(40);
    assert.deepEqual(served.got, []);
  } finally {
    await served.stop();
  }
});

test("a connection that broke says closed when the server sends", async () => {
  const served = await taking(header(), { closeWith: 4000 });
  try {
    const reading = await connect(served.url, SECRET).open();
    await sleep(150);
    let told = null;
    try {
      for (let i = 0; i < 50; i += 1) await reading.sendAudio(Buffer.alloc(640));
    } catch (error) {
      told = error;
    }
    assert.ok(told instanceof StreamError, String(told));
    assert.deepEqual([told.code, told.closeCode], ["closed", 4000]);
  } finally {
    await served.stop();
  }
});

test("a long sound is sent at the pace of a call, one second ahead", async () => {
  const timed = async (seconds) => {
    let took = 0;
    const got = await sending(header(), async (reading) => {
      const started = performance.now();
      await reading.sendAudio(Buffer.alloc(Math.floor(seconds * 32000)));
      took = performance.now() - started;
    });
    return [took, got.reduce((sum, one) => sum + one.length - 5, 0)];
  };
  let [took, sent] = await timed(1.0);
  assert.ok(took < 400 && sent === 32000, `a second or less: at once (${took} ms)`);
  [took, sent] = await timed(1.6);
  assert.ok(took >= 500 && took < 1500 && sent === 51200, `0.6 s past the second ahead: it waited for them (${took} ms)`);
});

test("the pace counts what earlier calls already sent", async () => {
  let took = 0;
  await sending(header(), async (reading) => {
    const started = performance.now();
    for (let i = 0; i < 4; i += 1) await reading.sendAudio(Buffer.alloc(12800));       // 4 × 0.4 s, back to back
    took = performance.now() - started;
  });
  assert.ok(took >= 500 && took < 1500, `1.6 s of sound, one second ahead (${took} ms)`);
});

test("flush stops a sound being sent, and the next one starts at once", async () => {
  let took = 0;
  const got = await sending(header(), async (reading) => {
    const long = reading.sendAudio(Buffer.alloc(32000 * 5));                           // 5 s
    await sleep(300);
    await reading.flush();
    await Promise.race([long, sleep(1000).then(() => { throw new Error("sendAudio did not stop"); })]);
    const started = performance.now();
    await reading.sendAudio(Buffer.alloc(16000, 7));                                   // 0.5 s: the clock of the pace starts again
    took = performance.now() - started;
  });
  const kinds = got.map((one) => one[0]);
  const at = kinds.indexOf(4);
  assert.equal(kinds.filter((kind) => kind === 4).length, 1);
  assert.ok(kinds.slice(0, at).every((kind) => kind === 1) && at >= 50 && at < 100, `about 1.3 s of the 5, never all (${at})`);
  assert.deepEqual(kinds.slice(at + 1), Array(25).fill(1));
  assert.ok(Buffer.concat(got.slice(at + 1).map((one) => one.subarray(5))).equals(Buffer.alloc(16000, 7)) && took < 300, `at once (${took} ms)`);
});

// ── The replay takes what is sent ────────────────────────────────────────────────────────────

test("replay takes and counts what the server sends", async () => {
  await withReplay({ seconds: 0.6, sendAudio: true, sendVideo: true }, async (played) => {
    assert.deepEqual([played.sendAudio, played.sendVideo, played.toEvent().send], [true, true, { audio: true, video: true }]);
    const reading = await connect(played.url, played.secret).open();
    assert.deepEqual(reading.format.send, { audio: TAKEN, video: { format: "jpeg", maxFps: 15 } });
    await reading.sendAudio(Buffer.alloc(2000));                  // 640, 640, 720
    await reading.sendVideo(TEST_JPEG);
    await reading.sendVideo(TEST_JPEG);
    await reading.flush();
    await reading.sendAudio(Buffer.alloc(640));
    const frames = [];
    for await (const one of reading) frames.push(one);
    assert.ok(frames.length === 30 && frames.every((one) => one.type === "audio") && reading.ended);
    assert.deepEqual([played.receivedAudioFrames, played.receivedImages, played.receivedFlushes, played.receivedIgnored, played.receivedDropped], [4, 2, 1, 0, 0]);
    assert.ok(Math.abs(played.receivedAudioSeconds - 2640 / 32000) < 1e-9);
    assert.ok(inspect(played).includes('"receivedAudioFrames":4,"receivedImages":2,"receivedFlushes":1') && !inspect(played).includes(played.secret));
  });
});

test("replay says nothing of sending when nothing is taken", async () => {
  await withReplay({ seconds: 0.1, speed: 0 }, async (played) => {
    const reading = await connect(played.url, played.secret).open();
    assert.ok(!("send" in played.toEvent()) && !("send" in formatToWire(reading.format)) && !inspect(played).includes("received"));
    assert.deepEqual([played.sendAudio, played.sendVideo, reading.format.send], [false, false, { audio: null, video: null }]);
    await reading.close();
  });
});

test("a stream the server only talks on stays open for its length", async () => {
  await withReplay({ audio: false, sendAudio: true, seconds: 0.5 }, async (played) => {
    assert.deepEqual([played.toEvent().audio, played.toEvent().send], [false, { audio: true, video: false }]);
    const started = performance.now();
    const reading = await connect(played.url, played.secret).open();
    await reading.sendAudio(Buffer.alloc(6400));
    const frames = [];
    for await (const one of reading) frames.push(one);
    const took = performance.now() - started;
    assert.ok(took >= 400 && took < 3000, String(took));
    assert.deepEqual([frames.length, reading.ended, reading.format.audio, reading.format.video], [0, true, null, null]);
    assert.deepEqual([played.receivedAudioFrames, played.audioFrames], [10, 0]);
    await played.finished;
  });
});

test("replay refuses what it cannot take", async () => {
  for (const [options, said] of [[{ audio: false }, "a stream carries the sound, the images, or both"],
    [{ audio: false, video: false, sendAudio: false }, "a stream carries the sound, the images, or both"],
    [{ sendAudio: 1 }, "replay({ sendAudio }): true or false"], [{ sendVideo: "yes" }, "replay({ sendVideo }): true or false"]]) {
    await assert.rejects(replay(options), (error) => {
      assert.ok(error instanceof StreamError && error.code === "invalid_request" && error.message.includes(said), `${said} | ${error.message}`);
      return true;
    });
  }
});

// A reader that writes what it likes on the wire: the SDK's own reader, with its checks left aside.
async function raw(played, messages) {
  const { default: net } = await import("node:net");
  const { randomBytes } = await import("node:crypto");
  const target = new URL(played.url);
  const socket = net.connect(Number(target.port), "127.0.0.1");
  await new Promise((resolve) => { socket.once("connect", resolve); });
  socket.write(`GET ${target.pathname} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n`
    + `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\nAuthorization: Bearer ${played.secret}\r\n\r\n`);
  let received = Buffer.alloc(0);
  socket.on("data", (chunk) => { received = Buffer.concat([received, chunk]); });
  socket.on("error", () => {});
  const ended = new Promise((resolve) => { socket.once("close", resolve); });
  await sleep(50);
  for (const message of messages) {
    const payload = Buffer.from(message);
    const mask = randomBytes(4);
    const head = payload.length < 126 ? Buffer.from([typeof message === "string" ? 0x81 : 0x82, 0x80 | payload.length])
      : payload.length < 65536 ? Buffer.from([typeof message === "string" ? 0x81 : 0x82, 0x80 | 126, payload.length >> 8, payload.length & 0xff])
        : (() => { const wide = Buffer.alloc(10); wide[0] = typeof message === "string" ? 0x81 : 0x82; wide[1] = 0x80 | 127; wide.writeBigUInt64BE(BigInt(payload.length), 2); return wide; })();
    const hidden = Buffer.from(payload);
    for (let i = 0; i < hidden.length; i += 1) hidden[i] ^= mask[i % 4];
    socket.write(Buffer.concat([head, mask, hidden]));
  }
  await ended;
  // The close code the replay sent: the last frame of the connection is a close frame (0x88, length, code).
  const at = received.lastIndexOf(Buffer.from([0x88]));
  return at >= 0 && received.length >= at + 4 ? received.readUInt16BE(at + 2) : null;
}

test("replay ignores and counts what Technas would ignore", async () => {
  const messages = [frame(1, 0, Buffer.alloc(641)),                       // half a sample
    frame(1, 0, Buffer.alloc(638)),                                       // less than 20 ms
    frame(1, 0, Buffer.alloc(3200)),                                      // taken when the sound is: 100 ms
    frame(2, 0, Buffer.concat([Buffer.from("\x89PNG", "latin1"), Buffer.alloc(60)])),   // not a JPEG
    frame(2, 0, TEST_JPEG),                                               // taken when the images are
    frame(4, 0),                                                          // taken when the sound is
    frame(4, 0, Buffer.from("x")),                                        // a flush carries nothing
    frame(9, 0, Buffer.from("later")),                                    // a type nobody knows
    frame(3, 0, Buffer.from([1])),                                        // the camera is not the server's to say
    Buffer.from([1, 0]),                                                  // not even a header
    "hello"];                                                             // a text
  for (const [options, counted] of [[{ sendAudio: true, sendVideo: true }, [1, 1, 1, 8]], [{ sendAudio: true }, [1, 0, 1, 9]], [{ sendVideo: true }, [0, 1, 0, 10]]]) {
    await withReplay({ seconds: 0.4, ...options }, async (played) => {
      assert.equal(await raw(played, messages), 1000);
      assert.deepEqual([played.receivedAudioFrames, played.receivedImages, played.receivedFlushes, played.receivedIgnored], counted, JSON.stringify(options));
      if (options.sendAudio) assert.ok(Math.abs(played.receivedAudioSeconds - 0.1) < 1e-9);
    });
  }
});

test("a sound of more than 100 ms is ignored even when images raise the bound", async () => {
  await withReplay({ seconds: 0.3, sendAudio: true, sendVideo: true }, async (played) => {
    assert.equal(await raw(played, [frame(1, 0, Buffer.alloc(3202)), frame(1, 0, Buffer.alloc(3200))]), 1000);
    assert.deepEqual([played.receivedAudioFrames, played.receivedIgnored, played.receivedDropped], [1, 1, 0]);
  });
});

test("a message past the bound of what is taken closes the connection", async () => {
  for (const [options, size, closes] of [[{}, 1024, 1000], [{}, 1025, 1009], [{ sendAudio: true }, 5 + 3200, 1000], [{ sendAudio: true }, 5 + 3201, 1009],
    [{ sendVideo: true }, 5 + 300000, 1000], [{ sendVideo: true }, 5 + 300001, 1009], [{ sendAudio: true, sendVideo: true }, 5 + 300000, 1000],
    [{ sendAudio: true, sendVideo: true }, 5 + 300001, 1009]]) {
    await withReplay({ seconds: 0.3, ...options }, async (played) => {
      const message = Buffer.alloc(size);
      message[0] = 9;                                             // a type nobody knows, of this size
      assert.equal(await raw(played, [message]), closes, `${JSON.stringify(options)} ${size}`);
    });
  }
});

test("a text stays bounded to 1 KB even when the server may send", async () => {
  for (const [text, closes, ignored] of [["x".repeat(1024), 1000, 1], ["x".repeat(1025), 1009, 0], ["é".repeat(513), 1009, 0]]) {      // bytes, not characters
    await withReplay({ seconds: 0.3, sendAudio: true, sendVideo: true }, async (played) => {
      assert.equal(await raw(played, [text]), closes, String(text.length));
      assert.equal(played.receivedIgnored, ignored);
    });
  }
});

test("replay counts as dropped what is sent faster than Technas takes", async () => {
  await withReplay({ seconds: 0.4, sendAudio: true, sendVideo: true }, async (played) => {
    await raw(played, [...Array.from({ length: 50 }, () => frame(1, 0, Buffer.alloc(3200))),          // 5 s of sound at once
      ...Array.from({ length: 10 }, () => frame(2, 0, TEST_JPEG))]);                                  // 10 images at once
    assert.ok(played.receivedAudioFrames >= 30 && played.receivedAudioFrames <= 36, `3 s ahead, and what the clock gave meanwhile (${played.receivedAudioFrames})`);
    assert.ok(played.receivedImages >= 3 && played.receivedImages <= 8, `a burst of 3, then 15 a second (${played.receivedImages})`);
    assert.equal(played.receivedDropped, 60 - played.receivedAudioFrames - played.receivedImages);
    assert.ok(played.receivedDropped >= 16 && played.receivedIgnored === 0);
  });
});

test("sendAudio never sends faster than the replay takes", async () => {
  await withReplay({ audio: false, sendAudio: true, seconds: 1.2 }, async (played) => {
    const reading = await connect(played.url, played.secret).open();
    await reading.sendAudio(Buffer.alloc(Math.floor(32000 * 1.8)));
    await reading.close();
    await sleep(60);
    assert.deepEqual([played.receivedDropped, played.receivedAudioFrames], [0, 90]);
  });
});

// ── technas run . --call-stream ──────────────────────────────────────────────────────────────

const TALKING = `import { writeFileSync } from "node:fs";
import { Bot, Say } from "technas/bot";
const bot = new Bot("parle", { timeout: 5 });
bot.callStream(OPTIONS);
bot.onCallStart((call, ctx) => {
  writeFileSync(ctx.secret("OUT"), JSON.stringify({ url: call.stream.url, secret: call.stream.secret, send: call.stream.send }));
  return new Say("Bonjour, je vous écoute.");
});
bot.onCallSpeech((turn, ctx) => new Say("Je note."));
export const handle = bot.handle;
`;

test("run --call-stream takes and counts what the server sends", async () => {
  const root = folder({ "bot.mjs": TALKING.replace("OPTIONS", "{ audio: false, sendAudio: true, sendVideo: true }") });
  const kept = join(tmp, "handed_send.json");
  const talks = async () => {
    const deadline = Date.now() + 20000;
    while (!existsSync(kept) || !readFileSync(kept, "utf8").endsWith("}")) {
      if (Date.now() > deadline) throw new Error("the bot handed nothing over");
      await sleep(20);
    }
    const handed = JSON.parse(readFileSync(kept, "utf8"));
    const reading = await connect(handed.url, handed.secret).open();
    await reading.sendAudio(Buffer.alloc(6400));
    await reading.sendVideo(TEST_JPEG);
    await reading.flush();
    await toTheEnd(reading);
    return [handed, reading];
  };
  const [r, [handed, reading]] = await Promise.all([
    technas(["run", root, "--call-stream", "--stream-seconds", "0.5", "--secret", `OUT=${kept}`], { env: { NO_COLOR: "1" } }), talks()]);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual([handed.send, reading.ended, reading.format.audio, reading.format.send.audio !== null, reading.format.send.video !== null],
    [{ audio: true, video: true }, true, null, true, true]);
  const err = r.err.replace(/\s+/g, " ");
  for (const said of ["It carries nothing, your server only sends, for 0.5 s once your reader connects",
    "It takes the sound (stream.sendAudio, stream.flush) and images (stream.sendVideo) your server sends, with the bounds of Technas, and counts them; it plays none.",
    "received · 0.20 s of sound in 10 frames, 1 image, 1 flush · 0 ignored, 0 sent too fast"]) {
    assert.ok(err.includes(said), `${said} | ${r.err}`);
  }
});

test("check says what your server may send, and nothing of sending for a bot that only listens", async () => {
  const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line)).join("").replace(/\s+/g, " ");
  let r = await technas(["check", folder({ "bot.mjs": TALKING.replace("OPTIONS", "{ audio: false, sendAudio: true, sendVideo: true }") })], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  const said = (r.out + r.err).replace(/\s+/g, " ");
  assert.ok(said.includes("your server may send sound and images into each call (callStream)"), said);
  assert.ok(!said.includes("is told first that the call is listened to"), "nothing is listened to: no announcement");
  r = await technas(["check", folder({ "bot.mjs": TALKING.replace("OPTIONS", "{ sendAudio: true }") })], { env: { NO_COLOR: "1" } });
  assert.ok((r.out + r.err).replace(/\s+/g, " ").includes("the caller is told first that the call is listened to; your server may send sound into each call"), r.out);
  r = await technas(["check", folder({ "bot.mjs": TALKING.replace("OPTIONS", "{ audio: true }") })], { env: { NO_COLOR: "1" } });
  assert.ok(!(r.out + r.err).includes("may send"), rowOf(r.out));
});

// ── The guide, the types, the docs ───────────────────────────────────────────────────────────

test("the guide tells what a server sends, and its example runs", async () => {
  const told = GUIDE.calls.stream;
  const rules = told.rules.join(" ");
  for (const said of ["sendAudio: false, sendVideo: false", "audio: false in full", "call.stream.send", "stream.format.send", "await stream.sendAudio(pcm)",
    "await stream.sendVideo(jpeg)", "await stream.flush()", "640 bytes", "300,000 bytes", "FF D8", "not_granted", "one second ahead", "may never be played",
    "The very first frames can be lost", "the caller cuts in", "receivedAudioFrames"]) {
    assert.ok(rules.includes(said), said);
  }
  assert.ok(!rules.includes("allow") && !rules.includes("adresses"));
  assert.ok(guideText().includes("await stream.sendAudio(pcm);") && told.frame.includes("4 a flush"));
  assert.ok(GUIDE.classes.find((one) => one.name === "CallStream").members.some((member) => member.name === "send"));
  assert.deepEqual([GUIDE.limits.find((limit) => limit.name === "call_stream_send_audio").value, GUIDE.limits.find((limit) => limit.name === "call_stream_send_image").value],
    [[640, 3200], 300000]);
  const sender = join(tmp, "sender.mjs");
  writeFileSync(sender, told.sender.replace('"technas/stream"', JSON.stringify(new URL("../src/stream.js", import.meta.url).href)));
  const { talk } = await import(sender);
  await withReplay({ audio: false, sendAudio: true, seconds: 0.5 }, async (played) => {
    await talk(played.url, played.secret, Buffer.alloc(6400));
    await sleep(60);
    assert.deepEqual([played.receivedAudioFrames, played.receivedFlushes, played.receivedIgnored], [10, 0, 0]);
  });
  // Without the grant, the example sends nothing and says nothing.
  await withReplay({ seconds: 0.2 }, async (played) => {
    await talk(played.url, played.secret, Buffer.alloc(6400));
    assert.equal(played.receivedIgnored, 0);
  });
});

test("the types: what is sent, the offer, the format, the replay", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["callStream(options?: { audio?: boolean; video?: boolean; fps?: number; announce?: string; sendAudio?: boolean; sendVideo?: boolean; interruptible?: boolean }): this;",
    "readonly send: { readonly audio: boolean; readonly video: boolean };", "sendAudio?: boolean; sendVideo?: boolean });"]) {
    assert.ok(types.includes(word), word);
  }
  assert.ok(read("src/functions.d.ts").includes("send?: { audio: boolean; video: boolean };"));
  const reader = read("src/stream.d.ts");
  for (const word of ["sendAudio(pcm: Uint8Array | ArrayBuffer): Promise<void>;", "sendVideo(jpeg: Uint8Array | ArrayBuffer): Promise<void>;", "flush(): Promise<void>;",
    "export declare class Flush {", "readonly FLUSH: 4", '| "not_granted";', "readonly maxFps: number", "readonly receivedAudioFrames: number;", "readonly receivedDropped: number;",
    "export declare const SEND_AUDIO_MIN_BYTES: 640;", "export declare const SEND_IMAGE_MAX_BYTES: 300000;"]) {
    assert.ok(reader.includes(word), word);
  }
  assert.ok(!reader.includes("allow") && !types.includes("allow?:"));
});

test("the docs tell what a server sends, and the version", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["sendAudio: true", "sendVideo: true", "audio: false", "call.stream.send", "stream.sendAudio(", "stream.sendVideo(", "stream.flush()", "not_granted",
      "0.69.0", "receivedAudioFrames", "FF D8", "300"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    assert.ok(!text.includes("allow:") && !text.includes("flux.adresses") && !text.includes(SECRET), name);
  }
  const log = read("CHANGELOG.md");
  assert.ok(log.includes("\n## 0.69.0\n"));
  const entry = log.split("\n## ").find((part) => part.startsWith("0.69.0\n"));
  for (const word of ["sendAudio", "sendVideo", "flush", "audio: false", "not_granted", "technas-python 0.87.0", "certificates"]) assert.ok(entry.includes(word), word);
});
