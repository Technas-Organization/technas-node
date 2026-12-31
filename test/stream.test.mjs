// 0.66.0: the live stream of a call. `bot.callStream(...)` declares it, `bot.onCallStart` receives `call.stream`
// (`url`, `secret`, `audio`, `video`, `fps`), and the server of the bot's owner reads it with `connect(url, secret)` of
// `technas/stream`. The frames, the reader against servers of this machine, the replay, the declaration, the secret
// that is never shown, run and check, the MCP tools, the guide, the types and the docs. No test here places a call
// or reaches a real network.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, BotError, CallStart, CallStream, Calls, LIMITS, LOCAL_STREAM_URL, Say, localStream } from "../src/bot.mjs";
import { STREAM_WAIT } from "../src/cli.js";
import { EVENTS, EventType, STREAM_EVENT, TechnasError, callStartEvent, readManifest, run } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { TOOLS } from "../src/mcp.js";
import { asked, answered } from "../src/tui.js";
import * as stream from "../src/stream.js";
import { Audio, Camera, End, FrameType, Replay, Stream, StreamError, StreamRefused, TEST_JPEG, Unknown, Video, connect, decode, encode, formatToWire, parseFormat, replay } from "../src/stream.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-stream-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

const SECRET = "s3cr3t-of-the-stream-0123456789abcdefghijklmnopq";
const IDENT = "public-id-of-the-stream-0123456789abcdefghijklm";
const URL_ = `wss://bot.technas.fr/fonctions/flux/${IDENT}`;
const OFFER = { id: IDENT, url: URL_, secret: SECRET, audio: true, video: false, images_par_s: 5 };
const PCM = Buffer.concat([Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256)), Buffer.alloc(128)]);       // 640 bytes: 20 ms
const HEADER = JSON.stringify({ v: 1, audio: { format: "s16le", rate: 16000, channels: 1, frame_ms: 20 }, video: { format: "jpeg", fps: 5 } });

const frame = (kind, atMs, payload = Buffer.alloc(0)) => {
  const head = Buffer.alloc(5);
  head[0] = kind;
  head.writeUInt32BE(atMs, 1);
  return Buffer.concat([head, payload]);
};

async function refused(build, Kind, ...words) {
  let error = null;
  try {
    await build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
  assert.ok(!error.message.includes(SECRET), "the secret is never in a message");
  return error;
}

async function readAll(url, secret) {
  const frames = [];
  const reading = connect(url, secret);
  for await (const one of reading) frames.push(one);
  return [frames, reading];
}

// A WebSocket server of this machine, written apart from the SDK: it sends what a test says, and keeps what each reader asked.
function wsFrame(opcode, payload) {
  const head = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff]);
  return Buffer.concat([head, payload]);
}

async function hub(messages, { close = 1000, status = null, location = null } = {}) {
  const requests = [];
  const sockets = new Set();
  const server = http.createServer((request, response) => { response.writeHead(400); response.end(); });
  server.on("upgrade", (request, socket) => {
    requests.push({ path: request.url, headers: request.headers });
    sockets.add(socket);
    socket.on("error", () => {});
    if (status !== null) {
      socket.end(`HTTP/1.1 ${status} No\r\n${location ? `Location: ${location}\r\n` : ""}Content-Length: 3\r\nConnection: close\r\n\r\nno\n`);
      return;
    }
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    for (const message of messages) socket.write(wsFrame(typeof message === "string" ? 1 : 2, Buffer.from(message)));
    if (close !== null) socket.write(wsFrame(8, Buffer.from([close >> 8, close & 0xff])));
    socket.end();                                    // close: null → the connection ends with no close frame
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return { url: `ws://127.0.0.1:${server.address().port}/fonctions/flux/${IDENT}`, requests,
    stop: () => new Promise((resolve) => { for (const socket of sockets) socket.destroy(); server.close(resolve); }) };
}

async function withHub(messages, options, use) {
  const served = await hub(messages, options);
  try {
    return await use(served);
  } finally {
    await served.stop();
  }
}

async function withReplay(options, use) {
  const played = await replay(options);
  try {
    return await use(played);
  } finally {
    await played.close();
  }
}

function wav(name, pcm, { rate = 16000, channels = 1, bits = 16 } = {}) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(channels, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE((rate * channels * bits) / 8, 28);
  head.writeUInt16LE((channels * bits) / 8, 32);
  head.writeUInt16LE(bits, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(pcm.length, 40);
  const path = join(tmp, name);
  writeFileSync(path, Buffer.concat([head, pcm]));
  return path;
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

const SOURCE = `import { writeFileSync } from "node:fs";
import { Bot, Say } from "technas/bot";
const bot = new Bot("ecoute", { timeout: 5 });
bot.callStream({ audio: true, video: true, fps: 5 });
bot.onCallStart((call, ctx) => {
  ctx.log("stream", call.stream, call.stream.secret, call.stream.url);
  console.log("printed", call.stream.secret);
  // what the bot gives to its server
  writeFileSync(ctx.secret("OUT"), JSON.stringify({ url: call.stream.url, secret: call.stream.secret, video: call.stream.video }));
  return new Say("Bonjour, je vous écoute.");
});
bot.onCallSpeech((turn, ctx) => new Say("Je note."));
export const handle = bot.handle;
`;
const PLAIN = `import { Bot, Say } from "technas/bot";
const bot = new Bot("ecoute", { timeout: 5 });
bot.onCallStart((call, ctx) => { ctx.log("stream", call.stream); return new Say("Bonjour, je vous écoute."); });
bot.onCallSpeech((turn, ctx) => new Say("Je note."));
export const handle = bot.handle;
`;

const listens = (options) => new Bot("ecoute", { timeout: 5, ...options }).onCallStart(() => "Bonjour, je vous écoute.").onCallSpeech(() => "Je note.");

// The server of the bot's owner, here in this process: it waits for what the bot hands over, then reads the stream.
async function readsWhenHanded(kept) {
  const deadline = Date.now() + 20000;
  while (!existsSync(kept) || !readFileSync(kept, "utf8").endsWith("}")) {
    if (Date.now() > deadline) throw new Error("the bot handed nothing over");
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  const handed = JSON.parse(readFileSync(kept, "utf8"));
  const [frames, reading] = await readAll(handed.url, handed.secret);
  return { handed, frames, reading };
}

// ── One frame, with no network ───────────────────────────────────────────────────────────────

test("the names: the event of the manifest, the class, the limits, the constants of a frame", () => {
  assert.deepEqual([EventType.CALL_STREAM, STREAM_EVENT], ["call.stream", "call.stream"]);
  assert.ok(!EVENTS.includes("call.stream"), "never received: it cannot be played");
  assert.deepEqual([LIMITS.callStreamFpsMin, LIMITS.callStreamFpsMax, LIMITS.callStreamFps, LIMITS.callStreamAnnounceMin, LIMITS.callStreamAnnounceMax], [1, 15, 5, 10, 300]);
  assert.deepEqual({ ...FrameType }, { END: 0, AUDIO: 1, VIDEO: 2, CAMERA: 3, FLUSH: 4, MICROPHONE: 5, INTERRUPTED: 6 });
  assert.deepEqual([stream.HEADER_BYTES, stream.AUDIO_FORMAT, stream.AUDIO_RATE, stream.AUDIO_CHANNELS, stream.AUDIO_FRAME_MS, stream.AUDIO_FRAME_BYTES], [5, "s16le", 16000, 1, 20, 640]);
  assert.deepEqual([stream.MIN_FPS, stream.MAX_FPS, stream.DEFAULT_FPS, stream.STREAM_PATH, stream.REPLAY_SECONDS, stream.REPLACED_CLOSE], [1, 15, 5, "/fonctions/flux/", 10, 4000]);
  assert.deepEqual([stream.VERSION, JSON.parse(read("package.json")).version], ["0.84.0", "0.84.0"]);
  assert.deepEqual(JSON.parse(read("package.json")).exports["./stream"], { types: "./src/stream.d.ts", default: "./src/stream.js" });
});

test("a frame is its type, its instant on four bytes big-endian and its payload", () => {
  const audio = decode(Buffer.concat([Buffer.from([1, 0, 0, 0, 20]), PCM]));
  assert.ok(audio instanceof Audio);
  assert.deepEqual([audio.type, audio.atMs, audio.pcm.equals(PCM)], ["audio", 20, true]);
  const video = decode(Buffer.concat([Buffer.from([2, 0, 1, 0, 0]), TEST_JPEG]));
  assert.ok(video instanceof Video);
  assert.deepEqual([video.type, video.atMs, video.jpeg.equals(TEST_JPEG)], ["video", 65536, true]);
  assert.deepEqual({ ...decode(Buffer.from([3, 0, 0, 0x30, 0x39, 1])) }, { type: "camera", on: true, atMs: 12345 });
  assert.deepEqual({ ...decode(Buffer.from([3, 0xff, 0xff, 0xff, 0xff, 0])) }, { type: "camera", on: false, atMs: 4294967295 });
  assert.deepEqual({ ...decode(Buffer.from([0, 0, 0, 0, 42])) }, { type: "end", atMs: 42 });
  assert.ok(decode(Buffer.from([0, 0, 0, 0, 42])) instanceof End && decode(Buffer.from([3, 0, 0, 0, 0, 1])) instanceof Camera);
  // A Uint8Array that is not a Buffer, a view in the middle of a larger buffer, an ArrayBuffer.
  const wide = Uint8Array.from([9, 9, 1, 0, 0, 0, 0, 1, 2, 9]);
  assert.deepEqual([...decode(new Uint8Array(wide.buffer, 2, 7)).pcm], [1, 2]);
  assert.deepEqual({ ...decode(Uint8Array.from([0, 0, 0, 0, 7]).buffer) }, { type: "end", atMs: 7 });
  assert.ok(Object.isFrozen(audio));
});

test("bytes that are not a frame are refused", async () => {
  for (const [bytes, said] of [[Buffer.alloc(0), "at least 5 bytes"], [Buffer.from([1, 0, 0, 0]), "this one has 4"], [Buffer.from([1, 0, 0, 0, 20]), "carries 0 bytes"],
    [Buffer.from([1, 0, 0, 0, 20, 1, 2, 3]), "2 bytes each; this one carries 3 bytes"], [Buffer.from([2, 0, 0, 0, 0]), "are not one"],
    [Buffer.concat([Buffer.from([2, 0, 0, 0, 0]), Buffer.from("GIF89a")]), "one whole JPEG"], [Buffer.from([3, 0, 0, 0, 0]), "carries 0 bytes"],
    [Buffer.from([3, 0, 0, 0, 0, 2]), "1 (on) or 0 (off)"], [Buffer.from([3, 0, 0, 0, 0, 1, 1]), "carries 2 bytes"], ["\u0001\u0000\u0000\u0000\u0014ab", "A frame is bytes"],
    [null, "received null"], [[1, 0, 0, 0, 20, 1, 2], "received an array"]]) {
    const error = await refused(() => decode(bytes), StreamError, said);
    assert.equal(error.code, "invalid_frame");
  }
});

test("a type of a newer Technas is an unknown frame, and encode is the inverse of decode", async () => {
  const unknown = decode(Buffer.from([7, 0, 0, 0, 9, 120, 121, 122]));
  assert.ok(unknown instanceof Unknown);
  assert.deepEqual([unknown.type, unknown.code, unknown.data.toString(), unknown.atMs], ["unknown", 7, "xyz", 9]);
  for (const one of [new Audio(PCM, 20), new Video(TEST_JPEG, 400), new Camera(true, 7), new Camera(false, 8), new End(60000), new Unknown(9, Buffer.from("?"), 1)]) {
    const back = decode(encode(one));
    assert.equal(back.constructor, one.constructor);
    assert.deepEqual(JSON.parse(JSON.stringify({ ...back })), JSON.parse(JSON.stringify({ ...one })));
  }
  assert.ok(encode(new Audio(PCM, 20)).equals(Buffer.concat([Buffer.from([1, 0, 0, 0, 20]), PCM])));
  assert.ok(encode(new End(0)).equals(Buffer.from([0, 0, 0, 0, 0])) && encode(new Camera(true, 258)).equals(Buffer.from([3, 0, 0, 1, 2, 1])));
  for (const wrong of [new Audio(PCM, -1), new Audio(PCM, 2 ** 32), new Audio(PCM, 1.5), "son", { type: "audio", pcm: PCM, atMs: 0 }]) {
    assert.equal((await refused(() => encode(wrong), StreamError)).code, "invalid_frame");
  }
});

test("a frame never shows its bytes", () => {
  assert.deepEqual([inspect(new Audio(PCM, 20)), String(new Audio(PCM, 20))], ["Audio { pcm: <640 bytes>, atMs: 20 }", "Audio { pcm: <640 bytes>, atMs: 20 }"]);
  assert.equal(inspect(new Video(TEST_JPEG, 400)), `Video { jpeg: <${TEST_JPEG.length} bytes>, atMs: 400 }`);
  assert.equal(inspect(new Unknown(7, Buffer.from("abc"), 1)), "Unknown { code: 7, data: <3 bytes>, atMs: 1 }");
  assert.equal(inspect(new Camera(true, 3)), "Camera { on: true, atMs: 3 }");
  assert.equal(JSON.stringify([new Audio(PCM, 20), new Video(TEST_JPEG, 400)]), `[{"type":"audio","bytes":640,"atMs":20},{"type":"video","bytes":${TEST_JPEG.length},"atMs":400}]`);
  assert.equal(inspect({ frames: [new Audio(PCM, 20)] }), "{ frames: [ Audio { pcm: <640 bytes>, atMs: 20 } ] }");
});

test("the first message says the format", async () => {
  const format = parseFormat(HEADER);
  assert.deepEqual(format, { version: 1, audio: { format: "s16le", rate: 16000, channels: 1, frameMs: 20 }, video: { format: "jpeg", fps: 5 }, send: { audio: null, video: null } });
  assert.deepEqual(formatToWire(format), JSON.parse(HEADER));
  assert.ok(Object.isFrozen(format) && Object.isFrozen(format.audio));
  const alone = parseFormat('{"v": 1, "audio": {"format": "s16le", "rate": 16000, "channels": 1, "frame_ms": 20}, "video": null}');
  assert.deepEqual([alone.video, alone.audio.rate], [null, 16000]);
  assert.deepEqual(parseFormat(Buffer.from('{"v": 2, "audio": null, "video": {"format": "jpeg", "fps": 12}, "new": 1}')), { version: 2, audio: null, video: { format: "jpeg", fps: 12 }, send: { audio: null, video: null } });
  for (const wrong of ["", "bonjour", "[]", '{"audio": {}}', '{"v": "1"}', '{"v": true}']) {
    assert.equal((await refused(() => parseFormat(wrong), StreamError, "its format")).code, "invalid_frame");
  }
});

// ── The reader: what it refuses before any network ───────────────────────────────────────────

test("a wrong address or secret is refused before any network", async () => {
  for (const [url, secret, said] of [[URL_, "", "secret is the secret of call.stream"], [URL_, null, "secret is the secret of call.stream"], [URL_, "deux mots", "secret is the secret of call.stream"],
    ["", SECRET, "url is the address of call.stream"], [null, SECRET, "url is the address of call.stream"], [`${URL_}?secret=${SECRET}`, SECRET, "The secret is in the address"],
    [`wss://user:${SECRET}@bot.technas.fr/fonctions/flux/x`, SECRET, "The secret is in the address"], [`${URL_}?token=abc`, SECRET, "nothing after its path"],
    [`${URL_}#abc`, SECRET, "nothing after its path"], [`${URL_}?`, SECRET, "nothing after its path"], ["wss://user:pass@bot.technas.fr/fonctions/flux/x", SECRET, "nothing after its path"],
    ["https://bot.technas.fr/fonctions/flux/x", SECRET, "a wss:// address"], ["bot.technas.fr/fonctions/flux/x", SECRET, "a wss:// address"],
    ["ws://bot.technas.fr/fonctions/flux/x", SECRET, "the secret would travel in clear"], ["ws://192.168.1.20:8788/fonctions/flux/x", SECRET, "the secret would travel in clear"]]) {
    const error = await refused(() => connect(url, secret), StreamError, said);
    assert.equal(error.code, "invalid_request", said);
  }
  assert.equal((await refused(() => connect(URL_, SECRET, { openTimeout: 0 }), StreamError, "openTimeout")).code, "invalid_request");
});

test("an address of this machine may be ws, nothing is opened before the loop, and the reader never shows the secret", async () => {
  for (const url of [URL_, "ws://127.0.0.1:8788/fonctions/flux/x", "ws://localhost:8788/fonctions/flux/x", "ws://[::1]:8788/fonctions/flux/x"]) {
    const reading = connect(url, SECRET);
    assert.ok(reading instanceof Stream);
    for (const shown of [inspect(reading), String(reading), JSON.stringify(reading), JSON.stringify({ ...reading })]) assert.ok(!shown.includes(SECRET), shown);
    assert.ok(inspect(reading).includes('"secret":"***"') && inspect(reading).includes("not open"), inspect(reading));
    assert.deepEqual([reading.url, reading.ended, reading.closeCode], [url, false, null]);
    assert.equal((await refused(() => reading.format, StreamError, "once the stream is open")).code, "invalid_request");
  }
});

// ── The reader, against a server of this machine ─────────────────────────────────────────────

test("the reader gives typed frames and ends on the end frame", async () => {
  const sent = [HEADER, frame(3, 0, Buffer.from([1])), frame(1, 20, PCM), frame(2, 200, TEST_JPEG), frame(1, 40, PCM), frame(3, 300, Buffer.from([0])), frame(0, 320)];
  await withHub(sent, {}, async (served) => {
    const [frames, reading] = await readAll(served.url, SECRET);
    assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["camera", 0], ["audio", 20], ["video", 200], ["audio", 40], ["camera", 300]]);
    assert.ok(frames[1].pcm.equals(PCM) && frames[2].jpeg.equals(TEST_JPEG));
    assert.deepEqual([frames[0].on, frames[4].on], [true, false]);
    assert.deepEqual([reading.ended, reading.closeCode], [true, 1000]);
    assert.deepEqual(reading.format, { version: 1, audio: { format: "s16le", rate: 16000, channels: 1, frameMs: 20 }, video: { format: "jpeg", fps: 5 }, send: { audio: null, video: null } });
    assert.ok(inspect(reading).includes("ended") && !inspect(reading).includes(SECRET));
  });
});

test("the secret travels in the Authorization header and never in the address", async () => {
  await withHub([HEADER, frame(0, 0)], {}, async (served) => {
    await readAll(served.url, SECRET);
    assert.equal(served.requests.length, 1);
    const [{ path, headers }] = served.requests;
    assert.equal(headers.authorization, `Bearer ${SECRET}`);
    assert.equal(path, `/fonctions/flux/${IDENT}`);
    assert.ok(!path.includes(SECRET));
    assert.equal(headers["user-agent"], `technas-node/${stream.VERSION}`);
    assert.deepEqual(Object.keys(headers).filter((name) => headers[name].includes(SECRET)), ["authorization"]);
    assert.deepEqual([headers.upgrade, headers["sec-websocket-version"]], ["websocket", "13"]);
  });
});

test("frames after the end frame are never read, and a loop that breaks leaves the stream", async () => {
  await withHub([HEADER, frame(1, 20, PCM), frame(0, 40), frame(1, 60, PCM)], {}, async (served) => {
    const reading = connect(served.url, SECRET);
    const frames = [];
    for await (const one of reading) frames.push(one);
    for await (const one of reading) frames.push(one);            // over: nothing more
    assert.deepEqual([frames.map((one) => one.atMs), reading.ended], [[20], true]);
  });
  await withReplay({ seconds: 5 }, async (played) => {
    const reading = connect(played.url, played.secret);
    let seen = 0;
    for await (const one of reading) {
      seen += 1;
      if (one.atMs >= 60) break;
    }
    assert.deepEqual([seen, reading.ended], [3, false]);
    for await (const one of reading) assert.fail(`read after the break: ${one}`);
    const deadline = Date.now() + 2000;
    while (played.reading && Date.now() < deadline) await new Promise((resolve) => { setTimeout(resolve, 10); });
    assert.equal(played.reading, 0, "the server saw the reader leave");
  });
});

test("a stream refused before it opens is a StreamRefused", async () => {
  for (const status of [404, 403, 401]) {
    await withHub([HEADER], { status }, async (served) => {
      const error = await refused(() => readAll(served.url, SECRET), StreamRefused, "unknown or already over");
      assert.ok(error instanceof StreamError);
      assert.deepEqual([error.code, error.name, error.closeCode], ["refused", "StreamRefused", null]);
    });
  }
  await withHub([], { close: 1008 }, async (served) => {
    assert.equal((await refused(() => readAll(served.url, SECRET), StreamRefused)).closeCode, 1008);
  });
});

test("another answer than a refusal is unavailable, and a redirection is never followed", async () => {
  await withHub([HEADER], { status: 503 }, async (served) => {
    const error = await refused(() => readAll(served.url, SECRET), StreamError, "HTTP 503");
    assert.ok(!(error instanceof StreamRefused));
    assert.equal(error.code, "unavailable");
  });
  const nowhere = await refused(() => readAll("ws://127.0.0.1:9/fonctions/flux/x", SECRET), StreamError, "could not be reached");
  assert.equal(nowhere.code, "unavailable");
  await withHub([HEADER, frame(0, 0)], {}, async (elsewhere) => {
    await withHub([HEADER], { status: 302, location: elsewhere.url }, async (served) => {
      const error = await refused(() => readAll(served.url, SECRET), StreamError, "HTTP 302");
      assert.equal(error.code, "unavailable");
      assert.deepEqual([served.requests.length, elsewhere.requests.length], [1, 0], "the secret goes nowhere else");
    });
  });
});

test("a connection that breaks before the end says so, and a clean close just ends", async () => {
  for (const [close, code] of [[null, 1006], [1011, 1011], [1008, 1008]]) {
    await withHub([HEADER, frame(1, 20, PCM)], { close }, async (served) => {
      const reading = connect(served.url, SECRET);
      const frames = [];
      const error = await refused(async () => { for await (const one of reading) frames.push(one); }, StreamError, "before the end of the call");
      assert.ok(!(error instanceof StreamRefused));
      assert.deepEqual([error.code, error.closeCode, reading.closeCode, reading.ended, frames.length], ["closed", code, code, false, 1], String(close));
    });
  }
  await withHub([HEADER, frame(1, 20, PCM)], { close: 1000 }, async (served) => {
    const [frames, reading] = await readAll(served.url, SECRET);
    assert.deepEqual([frames.length, reading.ended, reading.closeCode], [1, true, 1000], "a close 1000 with no end frame is the end of the call too");
  });
});

test("what a newer Technas adds is skipped", async () => {
  await withHub([HEADER, frame(9, 5, Buffer.from("new")), '{"later": "text"}', frame(1, 20, PCM), frame(0, 40)], {}, async (served) => {
    const [frames] = await readAll(served.url, SECRET);
    assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["audio", 20]]);
  });
});

test("a stream that does not open with its format is refused, and a frame that cannot be read stops the reader", async () => {
  for (const [first, said] of [[frame(1, 20, PCM), "opened with bytes"], ["bonjour", "its format"]]) {
    await withHub([first, frame(0, 0)], {}, async (served) => {
      assert.equal((await refused(() => readAll(served.url, SECRET), StreamError, said)).code, "invalid_frame");
    });
  }
  await withHub([], { close: 1000 }, async (served) => {
    assert.equal((await refused(() => readAll(served.url, SECRET), StreamError, "before it said its format (code 1000)")).code, "closed");
  });
  await withHub([HEADER, frame(1, 20, PCM), frame(2, 40, Buffer.from("not a jpeg")), frame(1, 60, PCM)], {}, async (served) => {
    const reading = connect(served.url, SECRET);
    const frames = [];
    const error = await refused(async () => { for await (const one of reading) frames.push(one); }, StreamError, "one whole JPEG");
    assert.deepEqual([error.code, frames.map((one) => one.atMs)], ["invalid_frame", [20]]);
    for await (const one of reading) assert.fail(`read after the wrong frame: ${one}`);
  });
});

test("a message cut in pieces by the network, or in several WebSocket frames, is read whole", async () => {
  const served = await new Promise((resolve) => {
    const server = http.createServer();
    server.on("upgrade", (request, socket) => {
      const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      socket.resume();                                                                       // what the reader answers (pong, close) is read and dropped
      const image = frame(2, 200, Buffer.concat([TEST_JPEG, Buffer.alloc(70000)]));          // more than 65,535 bytes: a 64-bit length
      const long = Buffer.alloc(10);
      long[0] = 0x82;
      long[1] = 127;
      long.writeBigUInt64BE(BigInt(image.length), 2);
      const sound = frame(1, 20, PCM);
      const all = Buffer.concat([wsFrame(1, Buffer.from(HEADER)),
        Buffer.from([0x02, 100]), sound.subarray(0, 100), Buffer.from([0x89, 2, 104, 105]),            // a first piece, then a ping in between
        Buffer.from([0x80, 126, (sound.length - 100) >> 8, (sound.length - 100) & 0xff]), sound.subarray(100),
        long, image, wsFrame(2, frame(0, 220)), wsFrame(8, Buffer.from([0x03, 0xe8]))]);
      let at = 0;
      const drip = () => {
        if (at >= all.length) return socket.end();
        socket.write(all.subarray(at, at + 997));
        at += 997;
        return setImmediate(drip);
      };
      drip();
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
  try {
    const [frames, reading] = await readAll(`ws://127.0.0.1:${served.address().port}/fonctions/flux/x`, SECRET);
    assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["audio", 20], ["video", 200]]);
    assert.ok(frames[0].pcm.equals(PCM));
    assert.equal(frames[1].jpeg.length, TEST_JPEG.length + 70000);
    assert.deepEqual([reading.ended, reading.closeCode], [true, 1000]);
  } finally {
    await new Promise((resolve) => { served.close(resolve); });
  }
});

// ── A stream replayed on this machine ────────────────────────────────────────────────────────

test("replay serves the format of Technas", async () => {
  const spoken = Buffer.from(Array.from({ length: 2000 }, (_, i) => (i % 250) + 1));               // 2,000 bytes: three frames and a bit
  const sound = wav("hello.wav", spoken);
  await withReplay({ audio: sound, video: TEST_JPEG, fps: 10, seconds: 0.5, cameraOff: [0.2, 0.4], speed: 0 }, async (played) => {
    assert.ok(played instanceof Replay);
    assert.ok(played.url.startsWith("ws://127.0.0.1:") && played.url.includes("/fonctions/flux/"));
    assert.deepEqual([played.id.length, played.secret.length, played.url.includes(played.secret)], [43, 43, false]);
    for (const shown of [inspect(played), String(played), JSON.stringify(played)]) assert.ok(!shown.includes(played.secret) && shown.includes('"secret":"***"'), shown);
    assert.deepEqual(played.toEvent(), { id: played.id, url: played.url, secret: played.secret, audio: true, video: true, images_par_s: 10 });
    const [frames, reading] = await readAll(played.url, played.secret);
    await played.finished;
    assert.deepEqual([reading.ended, reading.closeCode], [true, 1000]);
    assert.deepEqual(reading.format, { version: 1, audio: { format: "s16le", rate: 16000, channels: 1, frameMs: 20 }, video: { format: "jpeg", fps: 10 }, send: { audio: null, video: null } });
    const sounds = frames.filter((one) => one.type === "audio");
    assert.deepEqual([sounds.length, sounds.every((one) => one.pcm.length === 640)], [25, true]);
    assert.deepEqual(sounds.map((one) => one.atMs), Array.from({ length: 25 }, (_, i) => (i + 1) * 20));
    assert.ok(sounds[0].pcm.equals(spoken.subarray(0, 640)));
    assert.ok(sounds[3].pcm.equals(Buffer.concat([spoken.subarray(1920), Buffer.alloc(560)])), "the end of the file, then silence");
    assert.ok(sounds[4].pcm.equals(spoken.subarray(560, 1200)), "a short file starts again");
    const images = frames.filter((one) => one.type === "video");
    assert.deepEqual([images.map((one) => one.atMs), images.every((one) => one.jpeg.equals(TEST_JPEG))], [[0, 100, 400], true]);
    assert.deepEqual(frames.filter((one) => one.type === "camera").map((one) => [one.on, one.atMs]), [[false, 200], [true, 400]]);
    assert.deepEqual(frames.map((one) => one.atMs), frames.map((one) => one.atMs).sort((a, b) => a - b));
    assert.deepEqual([played.connections, played.refused, played.audioFrames, played.images], [1, 0, 25, 3]);
  });
});

test("replay plays silence for the length asked, only what is asked, at the pace of a call", async () => {
  await withReplay({ seconds: 0.1, speed: 0 }, async (played) => {
    const [frames, reading] = await readAll(played.url, played.secret);
    assert.deepEqual(frames.map((one) => [one.type, one.atMs, one.pcm.equals(Buffer.alloc(640))]), [20, 40, 60, 80, 100].map((at) => ["audio", at, true]));
    assert.equal(reading.format.video, null);
  });
  await withReplay({ audio: false, video: true, fps: 2, seconds: 1, speed: 0 }, async (played) => {
    const [frames, reading] = await readAll(played.url, played.secret);
    assert.deepEqual(frames.map((one) => [one.type, one.atMs]), [["video", 0], ["video", 500]]);
    assert.deepEqual(formatToWire(reading.format), { v: 1, audio: null, video: { format: "jpeg", fps: 2 } });
    assert.deepEqual([played.audio, played.video, played.fps, played.seconds], [false, true, 2, 1]);
  });
  await withReplay({ seconds: 0.3 }, async (played) => {
    const started = Date.now();
    const [frames] = await readAll(played.url, played.secret);
    const took = Date.now() - started;
    assert.equal(frames.length, 15);
    assert.ok(took >= 250 && took < 3000, `${took} ms`);
  });
});

test("replay refuses a wrong secret or address as Technas does, and the same reader coming back ends its old connection", async () => {
  await withReplay({ seconds: 0.1, speed: 0 }, async (played) => {
    for (const [url, secret] of [[played.url, `wrong${played.secret.slice(5)}`], [`${played.url}x`, played.secret], [played.url.replace("/fonctions/flux/", "/"), played.secret]]) {
      await refused(() => readAll(url, secret), StreamRefused);
    }
    const answer = await fetch(played.url.replace("ws://", "http://"), { headers: { authorization: `Bearer ${played.secret}` } });
    assert.equal(answer.status, 404, "a request that is not a WebSocket finds nothing");
    assert.equal((await readAll(played.url, played.secret))[0].length, 5);
    assert.deepEqual([played.refused, played.connections], [3, 1]);
  });
  await withReplay({ seconds: 0.4 }, async (played) => {
    const first = connect(played.url, played.secret);
    const early = [];
    const firstLoop = (async () => { for await (const one of first) early.push(one); })().then(() => null, (error) => error);
    while (!early.length) await new Promise((resolve) => { setTimeout(resolve, 5); });
    const [whole, second] = await readAll(played.url, played.secret);
    const told = await firstLoop;
    // The same process comes back with its resume token: its old connection closes with 4000, never a refusal.
    assert.ok(told instanceof StreamError && !(told instanceof StreamRefused) && told.message.includes("This reader connected again"), String(told));
    assert.deepEqual([told.code, told.closeCode, stream.REPLACED_CLOSE], ["closed", 4000, 4000]);
    assert.deepEqual([whole.length, second.ended, first.ended, first.closeCode], [20, true, false, 4000]);
    assert.ok(early.length < 20, `${early.length}`);
    assert.equal(played.connections, 2);
  });
});

test("a reader that sends more than 1 KB is closed", async () => {
  await withReplay({ seconds: 5 }, async (played) => {
    const { port } = new URL(played.url);
    const key = Buffer.alloc(16, 7).toString("base64");
    const closed = await new Promise((resolve, reject) => {
      const request = http.request({ host: "127.0.0.1", port, path: new URL(played.url).pathname,
        headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": key, Authorization: `Bearer ${played.secret}` } });
      request.on("error", reject);
      request.on("upgrade", (response, socket) => {
        const received = [];
        socket.on("data", (chunk) => received.push(chunk));
        socket.on("close", () => resolve(Buffer.concat(received)));
        socket.on("error", () => {});
        const body = Buffer.alloc(2048, 120);
        const mask = Buffer.from([1, 2, 3, 4]);
        for (let i = 0; i < body.length; i += 1) body[i] ^= mask[i % 4];
        socket.write(Buffer.concat([Buffer.from([0x82, 0x80 | 126, 2048 >> 8, 2048 & 0xff]), mask, body]));
      });
      request.end();
    });
    assert.ok(closed.includes(Buffer.from([0x88, 9, 0x03, 0xf1])), "closed with 1009: the message is too big");
  });
});

test("replay refuses what it cannot play", async () => {
  const other = (shape) => wav(`other_${Object.values(shape).join("_")}.wav`, Buffer.alloc(3200), shape);
  for (const [asked, said] of [[{ audio: false }, "the sound, the images, or both"], [{ audio: null, video: false }, "the sound, the images, or both"],
    [{ fps: 0 }, "from 1 to 15"], [{ fps: 16 }, "from 1 to 15"], [{ fps: 2.5 }, "from 1 to 15"], [{ fps: true }, "from 1 to 15"],
    [{ seconds: 0 }, "more than 0"], [{ seconds: 3601 }, "an hour at most"], [{ seconds: "10" }, "more than 0"],
    [{ cameraOff: [1, 2] }, "with video"], [{ video: true, cameraOff: [3, 2] }, "goes off and back on"], [{ audio: Buffer.from("RIFFnope") }, "is not a WAV file"],
    [{ audio: join(tmp, "missing.wav") }, "is not a file of this machine"], [{ video: Buffer.from("GIF89a") }, "is not a JPEG"],
    [{ video: join(tmp, "missing.jpg") }, "is not a file of this machine"], [{ speed: -1 }, "0 sends everything at once"], [{ port: 70000 }, "a port of this machine"],
    [{ audio: other({ rate: 44100 }) }, "1 channel, 16 bits and 44,100 Hz"], [{ audio: other({ channels: 2 }) }, "2 channels, 16 bits and 16,000 Hz"],
    [{ audio: other({ bits: 8 }) }, "1 channel, 8 bits and 16,000 Hz"], [{ audio: other({ rate: 8000 }) }, "ffmpeg -i in.wav -ac 1 -ar 16000 -sample_fmt s16 out.wav"]]) {
    assert.equal((await refused(() => replay(asked), StreamError, said)).code, "invalid_request", said);
  }
  assert.equal((await refused(() => replay("hello.wav"), StreamError, "the options are an object")).code, "invalid_request");
});

// ── The declaration ──────────────────────────────────────────────────────────────────────────

test("the declaration writes the event and the stream in the manifest", () => {
  assert.ok(!("flux" in listens().manifest()) && !listens().manifest().evenements.includes("call.stream"));
  const plain = listens();
  assert.equal(plain.callStream(), plain, "chained like the other declarations");
  assert.deepEqual(plain.manifest().evenements, ["call.start", "call.speech", "call.stream"]);
  assert.deepEqual(plain.manifest().flux, { audio: true, video: false, images_par_s: 5 });
  const full = listens().callStream({ audio: false, video: true, fps: 15 });
  assert.deepEqual(full.manifest().flux, { audio: false, video: true, images_par_s: 15 });
  const ai = new Bot("ecoute", { calls: Calls.AI, timeout: 5 }).instructions("Tu réponds au téléphone.").onCallStart(() => "Bonjour, je vous écoute.").callStream({ video: true, fps: 1 });
  assert.deepEqual([ai.manifest().flux, ai.manifest().evenements], [{ audio: true, video: true, images_par_s: 1 }, ["call.start", "call.stream"]]);
  for (const asked of [{ fps: 1 }, { fps: 15 }, { audio: false, video: true }, { announce: null }, undefined]) {
    assert.ok(listens().callStream(asked).manifest().evenements.includes("call.stream"), JSON.stringify(asked));
  }
});

test("what the hub would refuse is refused at the declaration", async () => {
  for (const [asked, said] of [[{ audio: false }, "the sound, the images, or both"], [{ audio: false, video: false }, "the sound, the images, or both"],
    [{ audio: 1 }, "bot.callStream({ audio }): true or false, received 1"], [{ video: "oui" }, "bot.callStream({ video }): true or false"], [{ audio: null }, "bot.callStream({ audio }): true or false"],
    [{ fps: 0 }, "a whole number from 1 to 15 (5 when you set nothing), received 0"], [{ fps: 16 }, "from 1 to 15"], [{ fps: -5 }, "from 1 to 15"], [{ fps: 2.5 }, "received 2.5"],
    [{ fps: true }, "from 1 to 15"], [{ fps: "5" }, "from 1 to 15"], [{ fps: null }, "from 1 to 15"],
    [{ announce: 12 }, "a text, received 12"],
    [{ every: 5 }, "the options are audio, video, fps, announce, sendAudio, sendVideo and interruptible"], ["audio", "takes its options"], [[true], "takes its options"]]) {
    const error = await refused(() => listens().callStream(asked), BotError, said);
    assert.equal(error.code, "invalid_bot", said);
  }
});

test("announce is obsolete: accepted with one warning, never in the manifest", async () => {
  const warned = [];
  const listen = (warning) => { if (warning.message.includes("bot.callStream")) warned.push(warning); };
  process.on("warning", listen);
  try {
    for (const announce of ["", "Trop", "Mais non, rien n'est transmis.", "x".repeat(900)]) {
      warned.length = 0;
      const bot = listens().callStream({ announce });
      await new Promise((resolve) => { setImmediate(resolve); });
      assert.deepEqual(warned.map((one) => [one.name, one.message]), [["DeprecationWarning",
        "bot.callStream({ announce }) is obsolete and is no longer said: Technas announces the stream itself; your bot can speak in its greeting. Leave it out."]]);
      assert.deepEqual(bot.manifest().flux, { audio: true, video: false, images_par_s: 5 });
    }
    warned.length = 0;
    listens().callStream();
    listens().callStream({ announce: null });
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.deepEqual(warned, [], "nothing to say to a bot that leaves it out");
  } finally {
    process.off("warning", listen);
  }
});

test("the stream is declared once and needs who receives it", async () => {
  await refused(() => listens().callStream().callStream({ video: true }), BotError, "called once");
  const alone = new Bot("ecoute", { timeout: 5 }).onCallSpeech(() => "Je note.").callStream();
  await refused(() => alone.manifest(), BotError, "no bot.onCallStart: the stream of a call is offered there (call.stream)");
  const written = new Bot("ecoute").onMessage(() => "Bonjour").callStream();
  await refused(() => written.manifest(), BotError, "no bot.onCallStart");
  const mute = new Bot("ecoute", { timeout: 5 }).onCallStart(() => "Bonjour, je vous écoute.").callStream();
  await refused(() => mute.manifest(), BotError, "has bot.onCallStart but no bot.onCallSpeech");
});

// ── What bot.onCallStart receives ────────────────────────────────────────────────────────────

test("the offer of the event is on the call", async () => {
  const seen = [];
  const bot = new Bot("ecoute", { timeout: 5 }).callStream().onCallSpeech(() => "Je note.").onCallStart((call) => { seen.push(call); return "Bonjour, je vous écoute."; });
  await bot.handle({ type: "call.start", call: "k3J9xQ2mZa", from: "22890000000", stream: OFFER }, {});
  const offered = seen[0].stream;
  assert.ok(seen[0] instanceof CallStart && offered instanceof CallStream);
  assert.deepEqual([offered.url, offered.secret, offered.audio, offered.video, offered.fps, offered.id], [URL_, SECRET, true, false, 5, IDENT]);
  assert.deepEqual(offered.toEvent(), OFFER);
  assert.ok(Object.isFrozen(offered));
  const video = CallStream.fromEvent({ ...OFFER, video: true, images_par_s: 12 });
  assert.deepEqual([video.video, video.fps], [true, 12]);
  await bot.handle({ type: "call.start", call: "k3J9xQ2mZa", from: "22890000000" }, {});
  assert.equal(seen[1].stream, null);
  assert.equal(new CallStart({ id: "x", stream: OFFER }).stream, null, "only a CallStream is a stream");
  for (const wrong of [null, undefined, "wss://…", [], {}, { url: URL_ }, { secret: SECRET }, { url: "", secret: SECRET }, { url: URL_, secret: 5 }]) {
    assert.equal(CallStream.fromEvent(wrong), null, JSON.stringify(wrong));
  }
  const lenient = CallStream.fromEvent({ url: URL_, secret: SECRET, audio: "yes", video: 1, images_par_s: "many" });
  assert.deepEqual([lenient.audio, lenient.video, lenient.fps, lenient.id], [false, false, 5, ""]);
  assert.throws(() => { "use strict"; offered.secret = "other"; }, TypeError);
  assert.equal(offered.secret, SECRET);
});

test("the secret is never shown", () => {
  const offered = CallStream.fromEvent(OFFER);
  const start = new CallStart({ id: "k3J9xQ2mZa", stream: offered });
  const shown = [inspect(offered), String(offered), `${offered}`, JSON.stringify(offered), inspect(start), JSON.stringify(start), inspect([offered]), inspect({ stream: offered }, { depth: 0 }),
    JSON.stringify({ ...offered }), JSON.stringify(Object.entries(offered)), inspect(offered, { showHidden: true, depth: 5 }), JSON.stringify({ call: start }, null, 2)];
  for (const text of shown) assert.ok(!text.includes(SECRET), text);
  for (const text of shown.slice(0, 6)) assert.ok(text.includes("***"), text);
  assert.equal(inspect(offered), `CallStream {"url":"${URL_}","secret":"***","audio":true,"video":false,"fps":5}`);
  assert.deepEqual(JSON.parse(JSON.stringify(offered)), { url: URL_, secret: "***", audio: true, video: false, fps: 5 });
  assert.ok(!Object.keys(offered).includes("secret") && !("secret" in { ...offered }));
  assert.throws(() => structuredClone(offered).secret.length, TypeError, "a copy holds no secret");
});

test("ctx.log never writes the secret nor the name of the stream", async () => {
  const bot = new Bot("ecoute", { timeout: 5 }).callStream().onCallSpeech(() => "Je note.").onCallStart((call, ctx) => {
    ctx.log("stream", call.stream, call.stream.secret, call.stream.url, { s: call.stream.secret }, `secret=${call.stream.secret}`, call.stream.toEvent());
    ctx.state.seen = call.stream.audio;
    return new Say("Bonjour, je vous écoute.");
  });
  const logged = [];
  const answer = await bot.handle({ type: "call.start", call: "k3J9xQ2mZa", from: "22890000000", stream: OFFER }, { log: (...parts) => logged.push(parts) });
  assert.deepEqual(answer, { dire: "Bonjour, je vous écoute.", etat: { seen: true } });
  const text = logged.flat().map((part) => (typeof part === "string" ? part : inspect(part))).join(" ");
  assert.ok(!text.includes(SECRET) && !text.includes(IDENT), text);
  assert.ok(text.split("***").length - 1 >= 6 && text.includes("wss://bot.technas.fr/fonctions/flux/***"), text);
  const lines = [];
  await bot.testCallStart({ stream: CallStream.fromEvent(OFFER), log: (...parts) => lines.push(parts) });
  const tried = lines.flat().map((part) => (typeof part === "string" ? part : inspect(part))).join(" ");
  assert.ok(!tried.includes(SECRET) && !tried.includes(IDENT) && tried.includes("***"), tried);
});

test("the local try offers a stream that nothing serves", async () => {
  const seen = [];
  const bot = new Bot("ecoute", { timeout: 5 }).callStream({ video: true, fps: 8 }).onCallSpeech(() => "Je note.").onCallStart((call) => { seen.push(call.stream); return "Bonjour, je vous écoute."; });
  assert.equal((await bot.testCallStart()).say.sentence, "Bonjour, je vous écoute.");
  await bot.testCallStart();
  const [first, second] = seen;
  assert.ok(first.url.startsWith(LOCAL_STREAM_URL) && first.url.endsWith(first.id) && LOCAL_STREAM_URL === "wss://example.com/technas/streams/");
  assert.deepEqual([first.audio, first.video, first.fps, first.secret.length, first.id.length], [true, true, 8, 43, 43]);
  assert.ok(first.secret !== second.secret && first.id !== second.id && !first.url.includes(first.secret));
  const given = new CallStream({ url: "ws://127.0.0.1:8788/fonctions/flux/abc", secret: SECRET, audio: true, id: "abc" });
  await bot.testCallStart({ stream: given });
  assert.deepEqual(seen.at(-1).toEvent(), given.toEvent());
  await refused(() => bot.testCallStart({ stream: OFFER }), BotError, "a CallStream");
  await refused(() => listens().testCallStart({ stream: given }), BotError, "declares no stream");
  const without = [];
  await new Bot("ecoute", { timeout: 5 }).onCallSpeech(() => "Je note.").onCallStart((call) => { without.push(call.stream); return "Bonjour, je vous écoute."; }).testCallStart();
  assert.deepEqual(without, [null]);
  const local = localStream({ audio: true, video: false, images_par_s: 3 });
  assert.deepEqual([Object.keys(local), local.audio, local.video, local.images_par_s], [["id", "url", "secret", "audio", "video", "images_par_s"], true, false, 3]);
  assert.deepEqual([localStream({}).audio, localStream({ audio: false, video: true }).audio], [true, false], "the sound is carried when nothing says no");
});

test("the module of the bot travels alone: it does not load the reader", () => {
  const source = read("src/bot.mjs");
  assert.ok(!/from "\.\/stream\.js"|import\("\.\/stream\.js"\)|node:http/.test(source), "technas/bot is packaged with a hosted bot, without technas/stream");
  assert.ok(!/from "\.\/(bot\.mjs|functions\.js|index\.js)"/.test(read("src/stream.js")), "technas/stream stands alone: a server reads a stream without the rest");
});

// ── The manifest, the events, the run on this machine ────────────────────────────────────────

test("a manifest with a stream is checked like the hub checks it", async () => {
  const bare = "export const handle = async () => ({});\n";
  const base = { runtime: "node", entree: "bot.mjs", nom: "ecoute", evenements: ["call.start", "call.speech", "call.stream"], flux: { audio: true, video: true, images_par_s: 5 } };
  const defectsOf = async (changes) => readManifest(folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) })).then(() => [], (error) => error.defects);
  for (const [changes, said] of [[{ flux: undefined }, "`evenements` lists \"call.stream\" without `flux`"],
    [{ evenements: ["call.start", "call.speech"] }, "`flux` goes with \"call.stream\" in `evenements`"], [{ flux: [] }, "`flux` is {"],
    [{ flux: { audio: true, video: false, images_par_s: 5, fps: 5 } }, "`flux` is {"], [{ flux: { audio: "oui", video: false } }, "`flux` is {"], [{ flux: { audio: true, video: 1 } }, "`flux` is {"],
    [{ flux: { audio: false, video: false, images_par_s: 5 } }, "carries neither the sound nor the images"], [{ flux: { audio: false } }, "carries neither the sound nor the images"],
    [{ flux: { audio: true, images_par_s: 0 } }, "`flux.images_par_s` is the images a second, a whole number from 1 to 15"], [{ flux: { audio: true, images_par_s: 16 } }, "`flux.images_par_s`"],
    [{ flux: { audio: true, images_par_s: 2.5 } }, "`flux.images_par_s`"], [{ flux: { audio: true, images_par_s: true } }, "`flux.images_par_s`"],
    [{ flux: { audio: true, annonce: "" } }, "`flux.annonce` has 10 to 300 characters"], [{ flux: { audio: true, annonce: "  court    " } }, "`flux.annonce`"], [{ flux: { audio: true, annonce: "a         b" } }, "`flux.annonce`"],
    [{ flux: { audio: true, annonce: "x".repeat(301) } }, "`flux.annonce`"], [{ flux: { audio: true, annonce: null } }, "`flux.annonce`"]]) {
    const defects = await defectsOf(changes);
    assert.equal(defects.length, 1, `${said}: ${JSON.stringify(defects)}`);
    assert.ok(defects[0].includes(said), `${said} | ${defects[0]}`);
  }
  for (const flux of [{}, { images_par_s: 5 }, { audio: true }, { video: true }, { audio: false, video: true }, { audio: true, video: true, images_par_s: 1 }, { audio: true, images_par_s: 15, annonce: "x".repeat(10) }, { audio: true, annonce: ` ${"x".repeat(300)}` }]) {
    assert.deepEqual(await defectsOf({ flux }), [], JSON.stringify(flux));
  }
});

test("the event builder carries the stream a try offers, and run offers one as the server does", async () => {
  assert.ok(!("stream" in callStartEvent()));
  assert.deepEqual(callStartEvent({ stream: CallStream.fromEvent(OFFER) }).stream, OFFER);
  assert.deepEqual(callStartEvent({ stream: OFFER }).stream, OFFER);
  for (const wrong of ["wss://…", { url: URL_ }, 5]) {
    const error = await refused(() => callStartEvent({ stream: wrong }), TechnasError, "CallStream");
    assert.equal(error.code, "invalid_request");
  }
  const root = folder({ "bot.mjs": SOURCE });
  const kept = join(tmp, "handed_run.json");
  let result = await run(root, callStartEvent(), { secrets: { OUT: kept } });
  assert.deepEqual([result.ok, result.response.dire], [true, "Bonjour, je vous écoute."]);
  let handed = JSON.parse(readFileSync(kept, "utf8"));
  assert.ok(handed.url.startsWith("wss://example.com/technas/streams/") && handed.secret.length === 43 && handed.video === true);
  assert.ok(result.logs.split("printed")[0].includes('"secret":"***"') && !result.logs.split("printed")[0].includes(handed.secret), "ctx.log hides it");
  result = await run(root, callStartEvent({ stream: { ...OFFER, video: true } }), { secrets: { OUT: kept } });
  handed = JSON.parse(readFileSync(kept, "utf8"));
  assert.deepEqual(handed, { url: URL_, secret: SECRET, video: true });
  const never = await run(root, { type: "call.stream", from: "22890000000" }, { secrets: { OUT: kept } });
  assert.deepEqual([never.ok, never.outcome], [false, "crash"]);
  assert.ok(never.logs.includes('Unknown event type "call.stream"'), "call.stream is never received: nothing plays it");
  const plain = folder({ "bot.mjs": PLAIN });
  result = await run(plain, callStartEvent());
  assert.ok(result.ok && result.logs.includes("stream null"), result.logs);
  const undeclared = await refused(() => run(plain, callStartEvent({ stream: OFFER })), TechnasError, "declares no stream");
  assert.equal(undeclared.code, "invalid_request");
});

// ── The command ──────────────────────────────────────────────────────────────────────────────

test("run never shows the secret, even when the code prints it", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  const kept = join(tmp, "handed_start.json");
  for (const more of [[], ["--json"], ["--raw"]]) {
    const r = await technas(["run", root, "--call-start", "--secret", `OUT=${kept}`, ...more], { env: { NO_COLOR: "1" } });
    const handed = JSON.parse(readFileSync(kept, "utf8"));
    assert.deepEqual([r.code, r.seen.length, handed.secret.length], [0, 0, 43], r.err);
    assert.ok(!(r.out + r.err).includes(handed.secret) && !(r.out + r.err).includes(handed.url.split("/").pop()), more.join(" "));
  }
  const r = await technas(["run", root, "--call-start", "--secret", `OUT=${kept}`], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.includes("Bot (voice) › Bonjour, je vous écoute.") && r.out.includes("printed ***"), r.out);
  assert.ok(r.out.includes('{"url":"wss://example.com/technas/streams/***","secret":"***","audio":true,"video":true,"fps":5}'), r.out);
});

test("run --call-stream serves the stream of a call for the reader of your server", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  const kept = join(tmp, "handed_stream.json");
  const spoken = Buffer.from(Array.from({ length: 6400 }, (_, i) => (i % 200) + 1));                 // 0.2 s
  const sound = wav("spoken.wav", spoken);
  const face = join(tmp, "face.jpg");
  writeFileSync(face, Buffer.concat([TEST_JPEG, Buffer.from("\u0000own")]));
  const [r, got] = await Promise.all([
    technas(["run", root, "--call-stream", "--stream-audio", sound, "--stream-video", face, "--secret", `OUT=${kept}`], { env: { NO_COLOR: "1" } }),
    readsWhenHanded(kept)]);
  assert.deepEqual([r.code, r.seen.length], [0, 0], r.err);
  const { handed, frames, reading } = got;
  assert.ok(handed.url.startsWith("ws://127.0.0.1:") && handed.url.includes("/fonctions/flux/") && handed.video === true);
  assert.deepEqual([reading.ended, reading.format.video.fps, reading.format.audio.rate], [true, 5, 16000]);
  const sounds = frames.filter((one) => one.type === "audio");
  assert.equal(sounds.length, 10);
  assert.ok(Buffer.concat(sounds.map((one) => one.pcm)).equals(spoken));
  const images = frames.filter((one) => one.type === "video");
  assert.deepEqual([images.length, images[0].jpeg.equals(readFileSync(face))], [1, true]);
  assert.ok(r.out.includes("Bot (voice) › Bonjour, je vous écoute."), r.out);
  for (const said of ["served at ws://127.0.0.1:", "/fonctions/flux/***", "on this machine only", "It carries the sound and 5 images a second, for 0.2 s once your reader connects",
    "stream ended · 1 reader, 10 frames of sound, 1 image\n"]) {
    assert.ok(r.err.includes(said), `${said} | ${r.err}`);
  }
  assert.ok(!(r.out + r.err).includes(handed.secret) && !(r.out + r.err).includes(handed.url.split("/").pop()));
});

test("run --call-stream says when no reader came, and keeps standard output for the run with --json", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  const kept = join(tmp, "handed_none.json");
  const before = STREAM_WAIT.ms;
  STREAM_WAIT.ms = 200;
  try {
    const r = await technas(["run", root, "--call-stream", "--stream-seconds", "0.1", "--secret", `OUT=${kept}`], { env: { NO_COLOR: "1" } });
    assert.equal(r.code, 1, r.err);
    assert.ok(r.out.includes("Bot (voice) › Bonjour, je vous écoute."), r.out);
    assert.ok(r.err.includes("no reader came: in bot.onCallStart, give call.stream.url and call.stream.secret to your server"), r.err);
  } finally {
    STREAM_WAIT.ms = before;
  }
  const json = join(tmp, "handed_json.json");
  const [r, got] = await Promise.all([technas(["run", root, "--call-stream", "--stream-seconds", "0.1", "--secret", `OUT=${json}`, "--json"]), readsWhenHanded(json)]);
  assert.deepEqual([r.code, r.err, JSON.parse(r.out).response.dire], [0, "", "Bonjour, je vous écoute."]);
  assert.ok(got.frames.length === 5 && !r.out.includes(got.handed.secret));
});

test("run refuses a wrong stream before anything runs, and invoke has no stream to serve", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  const note = join(tmp, "note.txt");
  writeFileSync(note, "bonjour");
  for (const [argv, said] of [[["--call-start", "--stream-audio", "hello.wav"], "--stream-audio goes with --call-stream"], [["--message", "42", "--stream-video", "face.jpg"], "--stream-video goes with --call-stream"],
    [["--call-speech", "Allô", "--stream-seconds", "3"], "--stream-seconds goes with --call-stream"], [["--call-start", "--stream-port", "8788"], "--stream-port goes with --call-stream"],
    [["--call-stream", "--call-start"], "one event"], [["--call-stream", "--stream-audio", join(tmp, "missing.wav")], "is not a file of this machine"],
    [["--call-stream", "--stream-audio", note], "--stream-audio: "], [["--call-stream", "--stream-audio", note], "is not a WAV file"],
    [["--call-stream", "--stream-video", note], "--stream-video: "], [["--call-stream", "--stream-video", note], "is not a JPEG"],
    [["--call-stream", "--stream-seconds", "0"], "--stream-seconds is how long the stream plays"], [["--call-stream", "--stream-seconds", "bientôt"], "--stream-seconds is how long the stream plays"],
    [["--call-stream", "--stream-port", "70000"], "--stream-port is a port of this machine"], [["--call-stream", "--stream-port", "0"], "--stream-port is a port of this machine"],
    [["--web", "--call-stream"], "--web serves the app"]]) {
    const r = await technas(["run", root, ...argv]);
    assert.equal(r.code, 2, `${argv.join(" ")}: ${r.out}${r.err}`);
    assert.ok(r.err.includes(said), `${said} | ${r.err}`);
    assert.equal(r.out, "", "nothing ran");
  }
  let r = await technas(["run", folder({ "bot.mjs": PLAIN }), "--call-stream"]);
  assert.ok(r.code === 2 && r.err.includes("this bot declares no stream: add bot.callStream({ audio: true })"), r.err);
  const sound = wav("short.wav", Buffer.alloc(640));
  r = await technas(["run", folder({ "bot.mjs": SOURCE.replace("audio: true, video: true", "audio: false, video: true") }), "--call-stream", "--stream-audio", sound]);
  assert.ok(r.code === 2 && r.err.includes("--stream-audio: this bot asks for no sound"), r.err);
  r = await technas(["run", folder({ "bot.mjs": SOURCE.replace("audio: true, video: true", "audio: true, video: false") }), "--call-stream", "--stream-video", note]);
  assert.ok(r.code === 2 && r.err.includes("--stream-video: this bot asks for no image"), r.err);
  r = await technas(["invoke", "ecoute", "--call-stream"]);
  assert.deepEqual([r.code, r.seen.length], [2, 0]);
  assert.ok(r.err.includes("--call-stream serves the stream of a call on THIS machine") && r.err.includes("technas run . --call-stream"), r.err);
});

test("check says that your server reads the stream, and the help knows the options", async () => {
  const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line)).join("");
  let r = await technas(["check", folder({ "bot.mjs": SOURCE })], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("call.start, call.speech, call.stream"), r.out);
  assert.ok(rowOf(r.out).includes("your code answers each turn (onCallSpeech); your server reads the sound and 5 images a second of each call live (callStream), "
    + "and the caller is told first that the call is listened to"), rowOf(r.out));
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace("audio: true, video: true", "audio: true, video: false") })], { env: { NO_COLOR: "1" } });
  assert.ok(rowOf(r.out).includes("your server reads the sound of each call live (callStream)"), rowOf(r.out));
  r = await technas(["run", "--help"]);
  for (const option of ["--call-stream", "--stream-audio FILE.wav", "--stream-video FILE.jpg", "--stream-seconds SECONDS", "--stream-port PORT",
    "technas run my_bot --call-stream --stream-audio hello.wav"]) {
    assert.ok(r.out.includes(option), option);
  }
  r = await technas(["invoke", "--help"]);
  assert.ok(!/--call-stream(?!-state)/.test(r.out) && !r.out.includes("--stream-audio"), "invoke serves no stream");
  r = await technas(["--help"]);
  assert.ok(r.out.includes("--call-stream") && r.out.includes("[--stream-audio hello.wav]"), r.out);
});

test("the MCP tool technas_run takes call_stream and its options", () => {
  const tool = (name) => TOOLS.find((one) => one.name === name);
  const properties = tool("technas_run").describe().inputSchema.properties;
  assert.deepEqual([properties.call_stream.type, properties.stream_audio.type, properties.stream_video.type, properties.stream_seconds.type], ["boolean", "string", "string", "number"]);
  assert.ok(properties.call_stream.description.includes("technas_run only") && properties.call_stream.description.includes("never printed"));
  assert.ok(tool("technas_run").description.includes("`call_stream` (the live stream of a call served here"), tool("technas_run").description);
  assert.deepEqual(tool("technas_run").argv({ directory: "x", call_stream: true, stream_audio: "hello.wav", stream_video: "face.jpg", stream_seconds: 2.5 }),
    ["run", "x", "--stream-audio", "hello.wav", "--stream-video", "face.jpg", "--call-stream", "--stream-seconds", "2.5"]);
  assert.deepEqual(tool("technas_run").argv({ directory: "x", call_stream: false }), ["run", "x"]);
  assert.throws(() => tool("technas_run").argv({ directory: "x", call_stream: "yes" }), (error) => error.message === "`call_stream` is true or false.");
  assert.throws(() => tool("technas_run").argv({ directory: "x", call_stream: true, stream_seconds: "3" }), (error) => error.message === "`stream_seconds` is a number of seconds.");
  assert.throws(() => tool("technas_run").argv({ directory: "x", call_stream: true, stream_audio: 5 }), (error) => error.message === "`stream_audio` is a string.");
});

test("the terminal shows nothing of the offer", () => {
  const event = { type: "call.start", call: "k3J9xQ2mZa", from: "22890000000", stream: OFFER };
  const drawn = [...asked(event), ...answered({ dire: "Bonjour, je vous écoute." }, undefined, event)].join("\n");
  assert.ok(!drawn.includes(SECRET) && !drawn.includes(IDENT) && drawn.includes("Bonjour, je vous écoute."), drawn);
});

// ── The guide, the types, the docs ───────────────────────────────────────────────────────────

test("the guide tells the stream, and its two examples run", async () => {
  const told = GUIDE.calls.stream;
  assert.deepEqual(Object.keys(told), ["summary", "status", "example", "reader", "sender", "manifest", "rules", "frame"]);
  const rules = told.rules.join(" ");
  for (const said of ["bot.callStream({ audio: true, video: false, fps: 5, announce, sendAudio: false, sendVideo: false, interruptible: true })", "1 to 15", "announce is obsolete", "The caller is always told", "the announcement is not optional",
    "call.stream (null for a bot without", "Authorization: Bearer", "never in an address", "for await (const frame of connect(url, secret))", "No dependency", "One client per call",
    "technas run my_bot --call-stream", "16,000 Hz", "never log them", "StreamRefused",
    "On a real call: call.stream can be null", "its first instant is above 0", "says the current state", "Nothing is kept for a reader that connects late"]) {
    assert.ok(rules.includes(said), said);
  }
  assert.ok(told.frame.includes("4 bytes, unsigned, big-endian") && told.status.includes("Not open on every Technas yet"));
  const all = JSON.stringify(GUIDE);
  for (const word of ["callStream({ audio, video, fps, announce, sendAudio, sendVideo, interruptible })", "\"name\":\"CallStream\"", "\"name\":\"call_stream_fps\"", "--call-stream", "--stream-audio",
    "--stream-video", "--stream-seconds", "--stream-port", "technas run my_bot --call-stream --stream-audio hello.wav", "call.stream is never sent as an event"]) {
    assert.ok(all.includes(word), word);
  }
  assert.deepEqual([GUIDE.limits.find((limit) => limit.name === "call_stream_fps").value, GUIDE.limits.some((limit) => limit.name === "call_stream_announce")], [[1, 15], false]);
  assert.ok(GUIDE.classes.find((one) => one.name === "CallStart").members.some((member) => member.name === "stream"));
  assert.ok(!all.includes("Bearer <"), "the guide of the callbacks forbids that spelling");
  const text = guideText();
  for (const said of ["The live stream of a call, read by your server", "Your server (not the hosted bot):", "    bot.callStream({ audio: true, video: true, fps: 5 });",
    "      for await (const frame of stream) {"]) {
    assert.ok(text.includes(said), said);
  }
  // The bot of the guide, in a folder: its manifest is the one the guide shows, and it hands the stream to its server.
  const root = folder({ "bot.mjs": told.example });
  const manifest = await readManifest(root);
  assert.deepEqual({ evenements: manifest.evenements, flux: manifest.flux }, told.manifest);
  const received = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => { received.push({ authorization: request.headers.authorization, path: request.url, body: JSON.parse(body) }); response.end("{}"); });
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  try {
    const local = folder({ "bot.mjs": told.example.replace("https://api.example.com/calls", `http://127.0.0.1:${server.address().port}/calls`) });
    const result = await run(local, callStartEvent({ stream: { ...OFFER, video: true } }), { secrets: { API_KEY: "cle" } });
    assert.deepEqual([result.ok, result.response.dire], [true, "Bonjour, je vous écoute."], result.logs);
    assert.deepEqual(received, [{ authorization: "Bearer cle", path: "/calls", body: { call: "essai", url: URL_, secret: SECRET } }]);
  } finally {
    await new Promise((resolve) => { server.close(resolve); });
  }
  // The reader of the guide, against a replay.
  const reader = join(tmp, "reader.mjs");
  writeFileSync(reader, told.reader.replace('"technas/stream"', JSON.stringify(new URL("../src/stream.js", import.meta.url).href)));
  const { follow } = await import(reader);
  const said = [];
  const log = console.log;
  console.log = (...parts) => said.push(parts.join(" "));
  try {
    await withReplay({ video: true, fps: 5, seconds: 1, cameraOff: [0.2, 0.6], speed: 0 }, (played) => follow(played.url, played.secret));
  } finally {
    console.log = log;
  }
  assert.deepEqual(said, ["camera off at 200 ms", "camera on at 600 ms", "call over: 1.0 s of sound, 3 images"]);
});

test("the types: the class, the declaration, the offer, the reader", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["export declare class CallStream {", "readonly secret: string;", "readonly stream: CallStream | null;",
    "callStream(options?: { audio?: boolean; video?: boolean; fps?: number; /** @deprecated Accepted with a warning, never said: your bot can speak in its greeting. */ announce?: string; sendAudio?: boolean; sendVideo?: boolean; interruptible?: boolean }): this;", "testCallStart(options?: TestCallOptions & { stream?: CallStream }): Promise<Spoken>;",
    "callStreamFpsMin: number;", "callStreamFpsMax: number;", "callStreamFps: number;", "callStreamAnnounceMin: number;", "callStreamAnnounceMax: number;",
    'export declare const LOCAL_STREAM_URL: "wss://example.com/technas/streams/";']) {
    assert.ok(types.includes(word), word);
  }
  const wire = read("src/functions.d.ts");
  for (const word of ['readonly CALL_STREAM: "call.stream";', 'export declare const STREAM_EVENT: "call.stream";', "stream?: CallStreamOffer;", "export interface CallStreamOffer {", "images_par_s: number;"]) {
    assert.ok(wire.includes(word), word);
  }
  const reader = read("src/stream.d.ts");
  for (const name of Object.keys(stream).filter((name) => !name.startsWith("_"))) assert.ok(new RegExp(`export declare (const|class|function) ${name}\\b`).test(reader), `${name} is typed`);
  for (const word of ["export declare function connect(url: string, secret: string, options?: { openTimeout?: number; resume?: string | null }): Stream;", "export declare function decode(frame: Uint8Array | ArrayBuffer): Frame;",
    "[Symbol.asyncIterator](): AsyncIterableIterator<Audio | Video | Camera | Microphone | Interrupted>;", "readonly atMs: number;"]) {
    assert.ok(reader.includes(word), word);
  }
});

test("the docs tell the stream, the announcement that is mandatory, and the version", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["bot.callStream(", "call.stream", "technas/stream", "connect(url, secret)", "frame.pcm", "frame.jpeg", "frame.on", "Authorization: Bearer", "technas run . --call-stream",
      "0.66.0", "replay(", "StreamRefused"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    assert.ok(text.includes(name === "README.md" ? "the announcement is mandatory" : "l'annonce est obligatoire"), `${name}: the announcement`);
    assert.ok(!text.includes(SECRET) && !text.includes("Bearer <"), name);
  }
  const log = read("CHANGELOG.md");
  assert.ok(log.includes("\n## 0.66.0\n"));
  const entry = log.split("\n## ").find((part) => part.startsWith("0.66.0\n"));
  for (const word of ["bot.callStream", "technas/stream", "the announcement is mandatory", "--call-stream", "technas-python 0.84.0"]) assert.ok(entry.includes(word), word);
});
