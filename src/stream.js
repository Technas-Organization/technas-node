// The live stream of a call, read by YOUR server (not by the hosted bot): the sound of the caller and, in a
// video call, the images of the camera, as bytes, while the call is on.
//
//   import { connect } from "technas/stream";
//
//   const stream = connect(url, secret);            // the url and the secret of call.stream (bot.onCallStart)
//   for await (const frame of stream) {
//     if (frame.type === "audio") feed(frame.pcm);                // 16-bit PCM, mono, 16,000 Hz, 20 ms
//     else if (frame.type === "video") look(frame.jpeg);          // one whole JPEG
//     else if (frame.type === "camera") console.log(frame.on ? "camera on" : "camera off", frame.atMs);
//     else if (frame.type === "microphone") console.log(frame.on ? "microphone open" : "microphone muted", frame.atMs);   // muted: no sound until it is open again
//     else if (frame.type === "interrupted") stopTalking();       // the caller cut the assistant off: send no more of that sentence
//   }                                                             // the loop ends when the call ends
//
// A bot asks for the stream with `bot.callStream({ audio: true, video: true, fps: 5 })`; its `bot.onCallStart` then
// receives `call.stream` (`url`, `secret`) and gives them to your server. The secret goes in the header
// `Authorization: Bearer`, never in the address.
//
// The format. The first message is one text, the format (`stream.format`). Then only binary frames: byte 0 the type
// (1 sound, 2 image, 3 camera, 5 the microphone of the caller, 6 the caller cut the assistant off, 0 end), bytes 1 to 4 the milliseconds since the call started (unsigned, big-endian),
// then the payload. `decode(bytes)` reads one frame with no network; `encode(frame)` writes one.
//
// Your server may also SEND on the same connection, when the bot declared it
// (`bot.callStream({ sendAudio: true, sendVideo: true })`) and Technas granted it for this call (`call.stream.send`,
// `stream.format.send`): the sound is played in the call as the voice of the assistant, the images are shown as its video.
//
//   await stream.sendAudio(pcm);            // 16-bit PCM, little-endian, mono, 16,000 Hz, any length from 20 ms
//   await stream.sendVideo(jpeg);           // one whole JPEG, 300,000 bytes at most
//   await stream.flush();                   // drop the sound not played yet
//
// When the caller cuts the assistant off, an `Interrupted` frame comes, and Technas has already dropped the sound you
// sent that was not played yet: stop sending the rest of that sentence. `bot.callStream({ sendAudio: true,
// interruptible: false })` keeps your sound playing instead; the frame still comes, and `stream.flush()` still works.
//
// One client per call: the first one keeps the place, and another that shows the secret is refused (`StreamTaken`).
// After a cut, `connect(url, secret)` again from the same process goes on: the resume token is kept here for you. In
// another process, `connect(url, secret, { resume: stream.resumeToken })`. When a person of the call, or the bot, stops
// the stream, the loop ends with no error: `stream.stopped` is true and `stream.stoppedBy` is "person" or "bot".
//
// To write a reader without a call: `const played = await replay({ audio: "hello.wav", video: true, seconds: 5 })`
// serves the same stream on this machine (`played.url`, `played.secret`, `await played.close()`), and
// `technas run . --call-stream` plays `bot.onCallStart` with it.
//
// No dependency: the WebSocket is written here over node:http and node:https (Node 18.19 and later).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";

export const VERSION = "0.84.0";

/** The type of a frame: its first byte. */
export const FrameType = Object.freeze({ END: 0, AUDIO: 1, VIDEO: 2, CAMERA: 3, FLUSH: 4, MICROPHONE: 5, INTERRUPTED: 6 });
/** Bytes before the payload of a frame: the type, then the instant on four bytes. */
export const HEADER_BYTES = 5;
/** The sound of a stream: signed 16-bit PCM, little-endian, mono, 16,000 Hz, 20 ms a frame (640 bytes). */
export const AUDIO_FORMAT = "s16le";
export const AUDIO_RATE = 16000;
export const AUDIO_CHANNELS = 1;
export const AUDIO_FRAME_MS = 20;
export const AUDIO_FRAME_BYTES = 640;
/** Images a second: least, most, and when nothing is said. */
export const MIN_FPS = 1;
export const MAX_FPS = 15;
export const DEFAULT_FPS = 5;
/** Where Technas serves a stream: `wss://bot.technas.fr/fonctions/flux/<id>`. */
export const STREAM_PATH = "/fonctions/flux/";
/** The close code of an old connection when the same reader came back on a new one. */
export const REPLACED_CLOSE = 4000;
/** The close code of a stream a person of the call stopped. */
export const STOPPED_CLOSE = 4003;
/** The close code of a stream the bot ended (`call.stream.close()`). */
export const CLOSED_BY_BOT_CLOSE = 4004;
/** How long `replay` plays when nothing says it, in seconds. */
export const REPLAY_SECONDS = 10;
/**
 * What your server may send. One frame of sound: 20 to 100 ms (640 to 3,200 bytes, whole samples);
 * `stream.sendAudio` cuts a longer buffer for you. One image: a JPEG of 300,000 bytes at most, 15 a second at most.
 */
export const SEND_AUDIO_MIN_BYTES = 640;
export const SEND_AUDIO_MAX_BYTES = 3200;
export const SEND_IMAGE_MAX_BYTES = 300000;
export const SEND_MAX_FPS = 15;
/**
 * Seconds of sound `stream.sendAudio` lets you be ahead of the clock: past it, it waits. Technas takes the sound at
 * 1.5 times the pace of a call with 3 seconds ahead at most, and drops the rest without a word.
 */
export const SEND_AUDIO_AHEAD = 1;
// What Technas takes of the sound and the images sent to it (`replay` counts the rest as dropped).
const TAKEN_AUDIO_PACE = 1.5;
const TAKEN_AUDIO_AHEAD = 3;
const TAKEN_IMAGES_BURST = 3;
// What a JPEG starts with, for an image your server sends: what Technas itself looks at.
const SENT_JPEG_START = Buffer.from([0xff, 0xd8]);

const MAX_AT_MS = 0xffffffff;
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
// A message of the stream is small (20 ms of sound, one image of 640 px): anything above this is not a stream.
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
// What a reader that may send nothing may send, at most; and any text, whatever the stream takes.
const MAX_READER_BYTES = 1024;
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const inspect = Symbol.for("nodejs.util.inspect.custom");

/**
 * What went wrong with a stream. `code`: `invalid_request` (a wrong address, secret or option, before any network),
 * `refused` (see `StreamRefused`), `taken` (see `StreamTaken`), `stopped` (see `StreamStopped`), `unavailable` (the stream could not be reached or opened), `closed` (the
 * connection ended before the end of the call; `closeCode` says how), `invalid_frame` (bytes that are not a frame,
 * or a sound or an image Technas would not take), `not_granted` (`sendAudio`, `sendVideo` or `flush` on a stream that
 * does not take it for this call). The message never holds the secret.
 */
export class StreamError extends Error {
  constructor(code, message, closeCode = null) {
    super(message);
    this.name = "StreamError";
    this.code = code;
    /** The close code of the WebSocket, when the connection was closed: 1006 when it broke without one. */
    this.closeCode = closeCode;
  }
}

/** Technas refused the stream: it is unknown or already over, or the secret is wrong. Trying again changes nothing. */
export class StreamRefused extends StreamError {
  constructor(closeCode = null, code = "refused", message = "Technas refused this stream: it is unknown or already over, or the secret is not the one of call.stream. "
    + "A stream lives as long as its call; give your server the url and the secret that bot.onCallStart received for THIS call.") {
    super(code, message, closeCode);
    this.name = "StreamRefused";
  }
}

/**
 * Another client reads this stream, or already read it: the secret of `call.stream` opens it once. `code` is `taken`.
 * The same reader comes back with its resume token, which this module keeps for you in the process that was reading;
 * in another process, give it: `connect(url, secret, { resume: token })` (`stream.resumeToken`).
 */
export class StreamTaken extends StreamRefused {
  constructor() {
    super(null, "taken", "This stream has a reader already, and it keeps the place: the secret of call.stream opens a stream once. "
      + "If the reader is yours, come back from the process that was reading, or with connect(url, secret, { resume: stream.resumeToken }). "
      + "If it is not, the secret leaked: end the stream from the bot, change.stream.close() in bot.onCallStream.");
    this.name = "StreamTaken";
  }
}

/**
 * This stream was stopped, by a person of the call or by your bot, and stays so until the call ends. `code` is
 * `stopped`. The call goes on without your server: do not try again.
 */
export class StreamStopped extends StreamRefused {
  constructor(closeCode = null) {
    super(closeCode, "stopped", "This stream was stopped, by a person of the call or by your bot: it stays closed until the call ends. Do not connect again.");
    this.name = "StreamStopped";
  }
}

// What each stream read by this process gave to come back after a cut: its address and secret -> its resume token.
/** @internal */
export const _RESUME = new Map();
/** @internal */
export const _RESUME_MAX = 1000;
/** @internal */
export const _resumeKey = (url, secret) => `${url}\n${secret}`;                  // neither holds a line break

const sized = (bytes) => `<${bytes.length} byte${bytes.length === 1 ? "" : "s"}>`;

class Frame {
  toString() {
    return this[inspect]();
  }
}

/** 20 ms of what the caller says: `pcm`, signed 16-bit samples, little-endian, mono, 16,000 Hz. `atMs`: milliseconds since the call started. */
export class Audio extends Frame {
  constructor(pcm, atMs) {
    super();
    this.type = "audio";
    this.pcm = pcm;
    this.atMs = atMs;
    Object.freeze(this);
  }

  /** Never the sound: its size. */
  toJSON() {
    return { type: this.type, bytes: this.pcm.length, atMs: this.atMs };
  }

  [inspect]() {
    return `Audio { pcm: ${sized(this.pcm)}, atMs: ${this.atMs} }`;
  }
}

/** One image of the camera of the caller: `jpeg`, a whole JPEG. `atMs`: milliseconds since the call started. */
export class Video extends Frame {
  constructor(jpeg, atMs) {
    super();
    this.type = "video";
    this.jpeg = jpeg;
    this.atMs = atMs;
    Object.freeze(this);
  }

  /** Never the image: its size. */
  toJSON() {
    return { type: this.type, bytes: this.jpeg.length, atMs: this.atMs };
  }

  [inspect]() {
    return `Video { jpeg: ${sized(this.jpeg)}, atMs: ${this.atMs} }`;
  }
}

/** The caller turned the camera off (`on` false) or back on (true). `atMs`: milliseconds since the call started. */
export class Camera extends Frame {
  constructor(on, atMs) {
    super();
    this.type = "camera";
    this.on = on;
    this.atMs = atMs;
    Object.freeze(this);
  }

  [inspect]() {
    return `Camera { on: ${this.on}, atMs: ${this.atMs} }`;
  }
}

/**
 * The caller muted the microphone (`on` false) or opened it again (true). `atMs`: milliseconds since the call
 * started. Technas says the current state to each reader that connects, then sends one frame for each change. While
 * the microphone is muted Technas sends no sound at all: no `Audio` frame comes until `Microphone { on: true }`.
 * That silence is the caller's, not a stream that broke.
 */
export class Microphone extends Frame {
  constructor(on, atMs) {
    super();
    this.type = "microphone";
    this.on = on;
    this.atMs = atMs;
    Object.freeze(this);
  }

  [inspect]() {
    return `Microphone { on: ${this.on}, atMs: ${this.atMs} }`;
  }
}

/**
 * The caller cut the assistant off, by speaking over it or with a key: its own voice, a sentence of the bot, or the
 * sound your server sends. `atMs`: milliseconds since the call started. It is a moment, not a state: one frame each
 * time it happens, never said again to a reader that connects later, and none during the announcement. It comes
 * whether the stream carries the sound of the caller or not.
 *
 * When it comes, Technas has already dropped the sound your server sent that was not played yet: stop sending the
 * rest of that sentence. With `bot.callStream({ sendAudio: true, interruptible: false })` nothing is dropped and your
 * sound keeps playing; the frame comes all the same, and `stream.flush()` is yours to call.
 */
export class Interrupted extends Frame {
  constructor(atMs) {
    super();
    this.type = "interrupted";
    this.atMs = atMs;
    Object.freeze(this);
  }

  [inspect]() {
    return `Interrupted { atMs: ${this.atMs} }`;
  }
}

/** The call is over: the last frame. A reader never receives it: its loop ends. */
export class End extends Frame {
  constructor(atMs) {
    super();
    this.type = "end";
    this.atMs = atMs;
    Object.freeze(this);
  }

  [inspect]() {
    return `End { atMs: ${this.atMs} }`;
  }
}

/**
 * What `stream.flush()` sends: drop the sound sent and not played yet. Your server sends it, Technas never does
 * (`replay` reads it). `atMs`: milliseconds since the stream opened, for information.
 */
export class Flush extends Frame {
  constructor(atMs) {
    super();
    this.type = "flush";
    this.atMs = atMs;
    Object.freeze(this);
  }

  [inspect]() {
    return `Flush { atMs: ${this.atMs} }`;
  }
}

/** A frame of a type this version does not know (`code`, its first byte): a newer Technas. A reader skips it. */
export class Unknown extends Frame {
  constructor(code, data, atMs) {
    super();
    this.type = "unknown";
    this.code = code;
    this.data = data;
    this.atMs = atMs;
    Object.freeze(this);
  }

  toJSON() {
    return { type: this.type, code: this.code, bytes: this.data.length, atMs: this.atMs };
  }

  [inspect]() {
    return `Unknown { code: ${this.code}, data: ${sized(this.data)}, atMs: ${this.atMs} }`;
  }
}

const isBytes = (value) => value instanceof Uint8Array || value instanceof ArrayBuffer;
const bufferOf = (value) => (Buffer.isBuffer(value) ? value : value instanceof ArrayBuffer ? Buffer.from(value) : Buffer.from(value.buffer, value.byteOffset, value.byteLength));
const named = (value) => (value === null ? "null" : Array.isArray(value) ? "an array" : typeof value === "object" ? value.constructor?.name ?? "an object" : typeof value);

/**
 * One binary message of the stream, as an object: `Audio`, `Video`, `Camera`, `Microphone`, `Interrupted` or `End`
 * (`Unknown` for a type of a newer Technas). No network. Throws a `StreamError` (`invalid_frame`) for bytes that are not a frame.
 *
 *   decode(bytes)        // Audio { pcm: <640 bytes>, atMs: 20 }
 */
export function decode(frame) {
  if (!isBytes(frame)) throw new StreamError("invalid_frame", `A frame is bytes (a binary message of the stream), received ${named(frame)}.`);
  const data = bufferOf(frame);
  if (data.length < HEADER_BYTES) {
    throw new StreamError("invalid_frame", `A frame has at least ${HEADER_BYTES} bytes (its type, then its instant on 4 bytes); this one has ${data.length}.`);
  }
  const kind = data[0];
  const atMs = data.readUInt32BE(1);
  const payload = data.subarray(HEADER_BYTES);
  if (kind === FrameType.AUDIO) {
    if (!payload.length || payload.length % 2) {
      throw new StreamError("invalid_frame", `A frame of sound carries 16-bit samples, 2 bytes each; this one carries ${payload.length} bytes.`);
    }
    return new Audio(payload, atMs);
  }
  if (kind === FrameType.VIDEO) {
    if (payload.length < JPEG_START.length || !payload.subarray(0, JPEG_START.length).equals(JPEG_START)) {
      throw new StreamError("invalid_frame", `A frame of video carries one whole JPEG; these ${payload.length} bytes are not one.`);
    }
    return new Video(payload, atMs);
  }
  if (kind === FrameType.CAMERA) {
    if (payload.length !== 1 || payload[0] > 1) {
      throw new StreamError("invalid_frame", `A frame of camera carries one byte, 1 (on) or 0 (off); this one carries ${payload.length} byte${payload.length === 1 ? "" : "s"}.`);
    }
    return new Camera(payload[0] === 1, atMs);
  }
  if (kind === FrameType.MICROPHONE) {
    if (payload.length !== 1 || payload[0] > 1) {
      throw new StreamError("invalid_frame", `A frame of microphone carries one byte, 1 (open) or 0 (muted); this one carries ${payload.length} byte${payload.length === 1 ? "" : "s"}.`);
    }
    return new Microphone(payload[0] === 1, atMs);
  }
  // No payload today. A newer Technas may add one: the moment is read all the same.
  if (kind === FrameType.INTERRUPTED) return new Interrupted(atMs);
  if (kind === FrameType.END) return new End(atMs);
  if (kind === FrameType.FLUSH && !payload.length) return new Flush(atMs);
  return new Unknown(kind, payload, atMs);
}

/** A frame as the bytes Technas sends: what `decode` reads. For a test, or a server that replays a stream. */
export function encode(frame) {
  let kind;
  let payload;
  if (frame instanceof Audio) [kind, payload] = [FrameType.AUDIO, bufferOf(frame.pcm)];
  else if (frame instanceof Video) [kind, payload] = [FrameType.VIDEO, bufferOf(frame.jpeg)];
  else if (frame instanceof Camera) [kind, payload] = [FrameType.CAMERA, Buffer.from([frame.on ? 1 : 0])];
  else if (frame instanceof Microphone) [kind, payload] = [FrameType.MICROPHONE, Buffer.from([frame.on ? 1 : 0])];
  else if (frame instanceof Interrupted) [kind, payload] = [FrameType.INTERRUPTED, Buffer.alloc(0)];
  else if (frame instanceof End) [kind, payload] = [FrameType.END, Buffer.alloc(0)];
  else if (frame instanceof Flush) [kind, payload] = [FrameType.FLUSH, Buffer.alloc(0)];
  else if (frame instanceof Unknown) [kind, payload] = [frame.code, bufferOf(frame.data)];
  else throw new StreamError("invalid_frame", `encode takes an Audio, a Video, a Camera, a Microphone, an Interrupted or an End, received ${named(frame)}.`);
  if (!Number.isInteger(frame.atMs) || frame.atMs < 0 || frame.atMs > MAX_AT_MS) {
    throw new StreamError("invalid_frame", `atMs is the milliseconds since the call started, a whole number from 0 to ${MAX_AT_MS}, received ${String(frame.atMs)}.`);
  }
  const head = Buffer.alloc(HEADER_BYTES);
  head[0] = kind;
  head.writeUInt32BE(frame.atMs, 1);
  return Buffer.concat([head, payload]);
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const whole = (found, key, fallback) => (Number.isInteger(found[key]) ? found[key] : fallback);

const trackOf = (raw) => (isObject(raw) ? Object.freeze({ format: String(raw.format || AUDIO_FORMAT), rate: whole(raw, "rate", AUDIO_RATE),
  channels: whole(raw, "channels", AUDIO_CHANNELS), frameMs: whole(raw, "frame_ms", AUDIO_FRAME_MS) }) : null);
const trackToWire = (track) => (track ? { format: track.format, rate: track.rate, channels: track.channels, frame_ms: track.frameMs } : null);
const NOTHING_SENT = Object.freeze({ audio: null, video: null });

/**
 * What the first message of a stream says, the only one that is text: `{ version, audio, video, send }`, with
 * `audio: { format: "s16le", rate: 16000, channels: 1, frameMs: 20 }` or null, `video: { format: "jpeg", fps }`
 * or null, and `send: { audio, video }`, what your server may send: `audio` like the one above or null,
 * `video: { format: "jpeg", maxFps: 15 }` or null (both null when the message says nothing of it). `resume`, what lets
 * the same reader come back after a cut (`stream.resumeToken`), is a secret: it is there to read, and never listed nor
 * printed; null when the message has none. Throws a `StreamError` (`invalid_frame`) when the text is not the format.
 */
export function parseFormat(text) {
  let raw;
  try { raw = JSON.parse(typeof text === "string" ? text : Buffer.from(text).toString("utf8")); } catch { raw = null; }
  if (!isObject(raw) || !Number.isInteger(raw.v)) {
    throw new StreamError("invalid_frame", "A stream opens with one text message, its format: {\"v\": 1, \"audio\": {…}, \"video\": {…} or null}. This one is something else.");
  }
  const send = isObject(raw.send) ? raw.send : {};                 // absent, or null: nothing may be sent
  const format = {
    version: raw.v,
    audio: trackOf(raw.audio),
    video: isObject(raw.video) ? Object.freeze({ format: String(raw.video.format || "jpeg"), fps: whole(raw.video, "fps", DEFAULT_FPS) }) : null,
    send: Object.freeze({
      audio: trackOf(send.audio),
      video: isObject(send.video) ? Object.freeze({ format: String(send.video.format || "jpeg"), maxFps: whole(send.video, "max_fps", SEND_MAX_FPS) }) : null,
    }),
  };
  Object.defineProperty(format, "resume", { value: typeof raw.resume === "string" && raw.resume ? raw.resume : null, enumerable: false });
  return Object.freeze(format);
}

/** A format as Technas sends it: the text `parseFormat` reads. `send` is there only when your server may send something. */
export function formatToWire(format) {
  const send = format.send ?? NOTHING_SENT;
  return { v: format.version,
    audio: trackToWire(format.audio),
    video: format.video ? { format: format.video.format, fps: format.video.fps } : null,
    ...(send.audio || send.video ? { send: { audio: trackToWire(send.audio),
      video: send.video ? { format: send.video.format, max_fps: send.video.maxFps } : null } } : {}) };
}

// ── A WebSocket, the little a stream needs (RFC 6455), over a socket already upgraded ───────────────────────────────

const acceptOf = (key) => createHash("sha1").update(key + GUID).digest("base64");

function wsFrame(opcode, payload, masked) {
  const length = payload.length;
  const head = length < 126 ? Buffer.from([0x80 | opcode, length])
    : length < 65536 ? Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff])
      : (() => { const wide = Buffer.alloc(10); wide[0] = 0x80 | opcode; wide[1] = 127; wide.writeBigUInt64BE(BigInt(length), 2); return wide; })();
  if (!masked) return Buffer.concat([head, payload]);
  head[1] |= 0x80;
  const mask = randomBytes(4);
  const hidden = Buffer.from(payload);
  for (let i = 0; i < hidden.length; i += 1) hidden[i] ^= mask[i % 4];
  return Buffer.concat([head, mask, hidden]);
}

const closePayload = (code, reason = "") => {
  const head = Buffer.alloc(2);
  head.writeUInt16BE(code, 0);
  return Buffer.concat([head, Buffer.from(reason, "utf8")]);
};

// One end of a WebSocket. `client`: this end masks what it sends. `limit`: bytes of one message, at most.
class Peer {
  #socket;
  #client;
  #limit;
  #textLimit;
  #pending = Buffer.alloc(0);
  #parts = [];
  #partsOpcode = 0;
  #partsBytes = 0;
  #queue = [];
  #waiters = [];
  #sentClose = false;
  /** The close code once the connection is over: 1006 when it broke without one. */
  closeCode = null;

  constructor(socket, { client, limit, textLimit = limit, head = null }) {
    this.#socket = socket;
    this.#client = client;
    this.#limit = limit;
    this.#textLimit = textLimit;
    socket.setNoDelay?.(true);
    socket.on("data", (chunk) => this.#read(chunk));
    socket.on("close", () => this.#over(1006));
    socket.on("error", () => this.#over(1006));
    if (head?.length) this.#read(head);
  }

  get open() {
    return this.closeCode === null;
  }

  #over(code) {
    if (this.closeCode !== null) return;
    this.closeCode = code;
    for (const waiter of this.#waiters.splice(0)) waiter(null);
  }

  #push(message) {
    const waiter = this.#waiters.shift();
    if (waiter) waiter(message);
    else this.#queue.push(message);
  }

  #read(chunk) {
    this.#pending = this.#pending.length ? Buffer.concat([this.#pending, chunk]) : chunk;
    for (;;) {
      const data = this.#pending;
      if (data.length < 2) return;
      const fin = (data[0] & 0x80) !== 0;
      const opcode = data[0] & 0x0f;
      const masked = (data[1] & 0x80) !== 0;
      let length = data[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (data.length < 4) return;
        length = data.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (data.length < 10) return;
        const wide = data.readBigUInt64BE(2);
        if (wide > BigInt(this.#limit)) return this.close(1009, "too big");
        length = Number(wide);
        offset = 10;
      }
      if (length + this.#partsBytes > this.#limit) return this.close(1009, "too big");
      const start = offset + (masked ? 4 : 0);
      if (data.length < start + length) return;
      let payload = data.subarray(start, start + length);
      if (masked) {
        const mask = data.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      }
      this.#pending = data.subarray(start + length);
      if (opcode === 0x8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        if (!this.#sentClose) this.#send(0x8, payload.length >= 2 ? payload.subarray(0, 2) : Buffer.alloc(0));
        this.#sentClose = true;
        this.#over(code);
        this.#socket.end();
        return;
      }
      if (opcode === 0x9) this.#send(0xa, payload);
      else if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        if (opcode !== 0x0) this.#partsOpcode = opcode;
        // A text stays bounded to its own limit, whatever a binary message may weigh.
        if (this.#partsOpcode === 0x1 && payload.length + this.#partsBytes > this.#textLimit) return this.close(1009, "too big");
        this.#parts.push(payload);
        this.#partsBytes += payload.length;
        if (fin) {
          const whole = this.#parts.length === 1 ? this.#parts[0] : Buffer.concat(this.#parts);
          const text = this.#partsOpcode === 0x1;
          this.#parts = [];
          this.#partsBytes = 0;
          this.#push({ text, data: text ? whole.toString("utf8") : whole });
        }
      }
    }
  }

  #send(opcode, payload) {
    if (this.#socket.destroyed || !this.#socket.writable) return false;
    return this.#socket.write(wsFrame(opcode, payload, this.#client));
  }

  /** Sends one message; resolves once the socket took it (a slow reader holds the sender back). */
  send(data) {
    if (!this.open || this.#sentClose) return Promise.resolve(false);
    const flushed = this.#send(typeof data === "string" ? 0x1 : 0x2, typeof data === "string" ? Buffer.from(data, "utf8") : data);
    if (flushed !== false || this.#socket.destroyed) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = () => { this.#socket.off("drain", done); this.#socket.off("close", done); resolve(this.open); };
      this.#socket.once("drain", done);
      this.#socket.once("close", done);
    });
  }

  /** The next message `{ text, data }`, or null once the connection is over (see `closeCode`). */
  next() {
    if (this.#queue.length) return Promise.resolve(this.#queue.shift());
    if (!this.open) return Promise.resolve(null);
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  /** Closes: sends the close frame once, then ends the socket. */
  close(code = 1000, reason = "") {
    if (!this.#sentClose && this.open) {
      this.#sentClose = true;
      this.#send(0x8, closePayload(code, reason));
      // The other end answers and the socket ends; when it does not, this end stops waiting.
      const timer = setTimeout(() => this.#socket.destroy(), 1000);
      timer.unref?.();
      this.#socket.once("close", () => clearTimeout(timer));
      if (!this.#client) this.#over(code);
      this.#socket.end();
    }
  }

  /** Drops the connection with no close frame. */
  destroy() {
    this.#socket.destroy();
    this.#over(1006);
  }
}

// ── The reader ───────────────────────────────────────────────────────────────────────────────────────────────────

function checked(url, secret) {
  if (typeof secret !== "string" || !secret || /\s/.test(secret)) {
    throw new StreamError("invalid_request", "connect(url, secret): secret is the secret of call.stream, as bot.onCallStart received it (stream.secret).");
  }
  if (typeof url !== "string" || !url) {
    throw new StreamError("invalid_request", "connect(url, secret): url is the address of call.stream, as bot.onCallStart received it (stream.url).");
  }
  if (url.includes(secret) || (() => { try { return decodeURIComponent(url).includes(secret); } catch { return false; } })()) {
    throw new StreamError("invalid_request", "The secret is in the address: it goes in the Authorization header only, which connect(url, secret) sends for you. Give stream.url as it is.");
  }
  let parts = null;
  try { parts = new URL(url); } catch { /* said below */ }
  if (parts === null || !["wss:", "ws:"].includes(parts.protocol) || !parts.hostname || parts.username || parts.password || parts.search || parts.hash || url.includes("?") || url.includes("#")) {
    throw new StreamError("invalid_request", "connect(url, secret): url is a wss:// address with nothing after its path, e.g. wss://bot.technas.fr/fonctions/flux/…, as call.stream gives it (stream.url).");
  }
  if (parts.protocol === "ws:" && !LOCAL_HOSTS.has(parts.hostname)) {
    throw new StreamError("invalid_request", "A stream is read over wss:// (the secret would travel in clear over ws://). ws:// is for this machine only: the stream of technas run . --call-stream, or of replay(...).");
  }
  return parts;
}

/**
 * A stream being read: what `connect(url, secret)` gives. `for await (const frame of stream)` opens it, yields its
 * frames and closes it when the call ends. `stream.format` (after `await stream.open()`, or inside the loop) says
 * what the frames carry; `stream.ended` is true once the call ended; `stream.closeCode` is the close code.
 */
export class Stream {
  #url;
  #parts;
  #secret;
  #resume = null;
  #openTimeout;
  #peer = null;
  #format = null;
  #opening = null;
  #done = false;
  // When the stream opened, and until when the sound already sent lasts (milliseconds of the clock of the process).
  #openedAt = 0;
  #audioUntil = 0;
  // How many times flush() was called: a sendAudio in progress stops when it changes.
  #flushes = 0;
  /** True once the end frame came: the call is over. False when the reader left, or was cut or stopped, before. */
  ended = false;
  /**
   * True once the stream was stopped, by a person of the call or by your bot: the loop ends, the call goes on without
   * your server, and connecting again throws `StreamStopped`.
   */
  stopped = false;
  /** Who stopped it: `"person"`, `"bot"`, or null. */
  stoppedBy = null;
  /** The close code of the WebSocket once it is over (1000: a clean end; 1006: it broke), else null. */
  closeCode = null;

  constructor(url, secret, { openTimeout = 10000, resume = null } = {}) {
    this.#parts = checked(url, secret);
    if (resume !== null && resume !== undefined) {
      if (typeof resume !== "string" || !resume || /\s/.test(resume)) {
        throw new StreamError("invalid_request", "connect(url, secret, { resume }): resume is the resume token of the stream that was cut, as stream.resumeToken gave it.");
      }
      checked(url, resume);
      this.#resume = resume;
    }
    if (typeof openTimeout !== "number" || !(openTimeout > 0)) {
      throw new StreamError("invalid_request", `connect(url, secret, { openTimeout }): milliseconds to wait for the stream to open, more than 0, received ${String(openTimeout)}.`);
    }
    this.#url = url;
    this.#secret = secret;
    this.#openTimeout = openTimeout;
  }

  /** The address being read. Never the secret. */
  get url() {
    return this.#url;
  }

  /** What the frames carry: the first message of the stream. Known once the stream is open. */
  get format() {
    if (this.#format === null) {
      throw new StreamError("invalid_request", "stream.format is known once the stream is open: `await stream.open()` first, or read it inside the loop.");
    }
    return this.#format;
  }

  /**
   * What opens this stream again after a cut, for a reader in ANOTHER process: `connect(url, secret, { resume: token })`.
   * In the same process there is nothing to do. A secret, for the time of the call: never log it. Null before the
   * stream is open, and with an older Technas.
   */
  get resumeToken() {
    return this.#format === null ? this.#resume : this.#format.resume;
  }

  toJSON() {
    return { url: this.#url, secret: "***", state: this.ended ? "ended" : this.#done ? "closed" : this.#peer ? "open" : "not open" };
  }

  toString() {
    return `Stream ${JSON.stringify(this.toJSON())}`;
  }

  [inspect]() {
    return this.toString();
  }

  /** Opens the connection and reads the format. The loop does it for you. */
  open() {
    this.#opening ??= this.#open();
    return this.#opening;
  }

  async #open() {
    let peer;
    try {
      peer = await this.#upgrade();
    } catch (error) {
      this.#done = true;
      throw error;
    }
    this.#peer = peer;
    let timer;
    const first = await Promise.race([peer.next(), new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), this.#openTimeout); })]);
    clearTimeout(timer);
    const fail = (error) => {
      this.#done = true;
      peer.close(1000);
      this.closeCode = peer.closeCode;
      return error;
    };
    if (first === undefined) throw fail(new StreamError("unavailable", "The stream opened and said nothing: its format never came."));
    if (first === null) {
      this.#done = true;
      this.closeCode = peer.closeCode;
      if (this.#stoppedWith(peer.closeCode)) throw new StreamStopped(peer.closeCode);
      if (peer.closeCode === 1008) throw new StreamRefused(1008);
      throw new StreamError("closed", `The stream closed before it said its format (code ${peer.closeCode}).`, peer.closeCode);
    }
    if (!first.text) throw fail(new StreamError("invalid_frame", "A stream opens with one text message, its format; this one opened with bytes."));
    try {
      this.#format = parseFormat(first.data);
    } catch (error) {
      throw fail(error);
    }
    if (this.#format.resume !== null) {
      const key = _resumeKey(this.#url, this.#secret);
      _RESUME.delete(key);
      while (_RESUME.size >= _RESUME_MAX) _RESUME.delete(_RESUME.keys().next().value);      // the oldest goes: its call is over
      _RESUME.set(key, this.#format.resume);
    }
    this.#openedAt = performance.now();
    return this;
  }

  // True when this close code says the stream was stopped: noted.
  #stoppedWith(code) {
    if (code !== STOPPED_CLOSE && code !== CLOSED_BY_BOT_CLOSE) return false;
    this.stopped = true;
    this.stoppedBy = code === STOPPED_CLOSE ? "person" : "bot";
    return true;
  }

  // The open connection, when this stream takes `what` ("audio", "video") from your server; else a StreamError.
  #granted(what, call) {
    if (this.#peer === null || this.#format === null || this.#done) {
      if (this.#done) throw new StreamError("closed", `stream.${call}: the stream is closed, nothing can be sent any more.`, this.closeCode);
      throw new StreamError("invalid_request", `stream.${call}: the stream is not open yet. \`await stream.open()\` first, or send inside the loop.`);
    }
    if (this.#format.send[what] === null) {
      throw new StreamError("not_granted", `stream.${call}: this stream does not take ${what === "audio" ? "sound" : "images"} from your server `
        + `(stream.format.send.${what} is null). The bot declares it with bot.callStream({ ${what === "audio" ? "sendAudio" : "sendVideo"}: true }), and `
        + `call.stream.send.${what} says, for each call, whether Technas grants it. ${what === "video" ? "Technas takes the images only in a video call on Technas Chat. " : ""}`
        + "Nothing was sent.");
    }
    return this.#peer;
  }

  async #send(kind, payload) {
    const peer = this.#peer;
    const head = Buffer.alloc(HEADER_BYTES);
    head[0] = kind;
    head.writeUInt32BE(Math.min(MAX_AT_MS, Math.max(0, Math.floor(performance.now() - this.#openedAt))), 1);
    if (peer === null || !peer.open || !await peer.send(Buffer.concat([head, payload]))) {
      const code = peer?.closeCode ?? this.closeCode ?? 1006;
      throw new StreamError("closed", `The stream closed: nothing can be sent any more (code ${code}).`, code);
    }
  }

  /**
   * Sends sound into the call: it is played as the voice of the assistant, in the order sent.
   *
   *   await stream.sendAudio(pcm);        // 16-bit signed PCM, little-endian, mono, 16,000 Hz
   *
   * `pcm`: 20 ms at least (640 bytes), whole samples (an even number of bytes), as long as you like. A buffer longer
   * than 20 ms is cut for you in frames of 20 ms (the last one carries what is left, less than 40 ms) and sent at the
   * pace of a call: the promise resolves once the last frame left, about one second (`SEND_AUDIO_AHEAD`) before the
   * sound ends in the call. Sent faster, Technas would drop the excess without a word. One `sendAudio` at a time.
   *
   * `stream.flush()` stops it: what was not sent yet is not sent.
   *
   * What you cannot count on: the very first frames can be lost (nothing is kept before the voice of the call is
   * there, nor while this reader comes back after a cut); what is sent while the assistant says something else
   * waits for the end of its sentence, 3 seconds at most; the sound stops when the caller cuts in.
   *
   * Throws a `StreamError`: `not_granted` (this stream takes no sound from you), `invalid_frame` (half a sample, or
   * less than 20 ms), `closed`. Nothing is sent when it throws `not_granted` or `invalid_frame`.
   */
  async sendAudio(pcm) {
    this.#granted("audio", "sendAudio(pcm)");
    if (!isBytes(pcm)) {
      throw new StreamError("invalid_frame", `stream.sendAudio(pcm): pcm is bytes (a Buffer or a Uint8Array), 16-bit signed PCM, little-endian, mono, 16,000 Hz, received ${named(pcm)}.`);
    }
    const data = bufferOf(pcm);
    if (data.length % 2) {
      throw new StreamError("invalid_frame", `stream.sendAudio(pcm): ${data.length.toLocaleString("en-US")} bytes is half a sample. The sound is 16-bit PCM, 2 bytes a sample: `
        + "send an even number of bytes. Nothing was sent.");
    }
    if (data.length < SEND_AUDIO_MIN_BYTES) {
      throw new StreamError("invalid_frame", `stream.sendAudio(pcm): ${data.length.toLocaleString("en-US")} bytes is less than ${AUDIO_FRAME_MS} ms of sound `
        + `(${SEND_AUDIO_MIN_BYTES} bytes at 16,000 Hz), the least Technas takes. Gather ${AUDIO_FRAME_MS} ms or more, then send. Nothing was sent.`);
    }
    const flushes = this.#flushes;
    for (const chunk of _cut(data)) {
      const now = performance.now();
      this.#audioUntil = Math.max(this.#audioUntil, now);
      const ahead = this.#audioUntil - now;
      if (ahead > SEND_AUDIO_AHEAD * 1000) await sleep(ahead - SEND_AUDIO_AHEAD * 1000);
      if (this.#flushes !== flushes) return;          // flush() was called meanwhile: the rest is not sent
      await this.#send(FrameType.AUDIO, chunk);
      this.#audioUntil += chunk.length / (AUDIO_RATE * 2) * 1000;
    }
  }

  /**
   * Sends one image into the call: it is shown as the video of the assistant.
   *
   *   await stream.sendVideo(jpeg);       // one whole JPEG, 300,000 bytes at most
   *
   * Technas takes 15 images a second at most and drops the excess, the oldest first; it brings the image down to 640
   * pixels. Two seconds without an image, and the face of the assistant comes back. Granted only in a video call
   * on Technas Chat (`call.stream.send.video`).
   *
   * Throws a `StreamError`: `not_granted`, `invalid_frame` (not a JPEG, or more than 300,000 bytes), `closed`.
   * Nothing is sent when it throws `not_granted` or `invalid_frame`.
   */
  async sendVideo(jpeg) {
    this.#granted("video", "sendVideo(jpeg)");
    if (!isBytes(jpeg)) throw new StreamError("invalid_frame", `stream.sendVideo(jpeg): jpeg is the bytes of one whole JPEG (a Buffer or a Uint8Array), received ${named(jpeg)}.`);
    const data = bufferOf(jpeg);
    if (data.length < SENT_JPEG_START.length || !data.subarray(0, SENT_JPEG_START.length).equals(SENT_JPEG_START)) {
      throw new StreamError("invalid_frame", `stream.sendVideo(jpeg): these ${data.length.toLocaleString("en-US")} bytes are not a JPEG (a JPEG starts with FF D8). `
        + "Encode the image as JPEG, then send. Nothing was sent.");
    }
    if (data.length > SEND_IMAGE_MAX_BYTES) {
      throw new StreamError("invalid_frame", `stream.sendVideo(jpeg): this image has ${data.length.toLocaleString("en-US")} bytes, Technas takes `
        + `${SEND_IMAGE_MAX_BYTES.toLocaleString("en-US")} at most. Make it smaller (640 pixels wide is all the call shows) or lower its quality. Nothing was sent.`);
    }
    await this.#send(FrameType.VIDEO, data);
  }

  /**
   * Drops the sound sent and not played yet: the assistant stops talking. When the caller cuts in, Technas does it
   * itself and says so with an `Interrupted` frame; call it for a stream declared with `interruptible: false`, or
   * to stop for a reason of your own.
   *
   * It also stops a `sendAudio` in progress, and drops the sound that waits at Technas: sound sent right before a
   * flush may never be played. Never count on "what came before a flush was heard".
   *
   * Throws a `StreamError` (`not_granted`) on a stream that takes no sound from you.
   */
  async flush() {
    this.#granted("audio", "flush()");
    this.#flushes += 1;
    this.#audioUntil = 0;
    await this.#send(FrameType.FLUSH, Buffer.alloc(0));
  }

  #upgrade() {
    const parts = this.#parts;
    const key = randomBytes(16).toString("base64");
    // The secret opens the stream once: this reader coming back shows what the stream gave it the first time.
    const shown = this.#resume ?? _RESUME.get(_resumeKey(this.#url, this.#secret)) ?? this.#secret;
    return new Promise((resolve, reject) => {
      let settled = false;
      const settle = (act, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        act(value);
      };
      // The secret goes to this address and nowhere else: a redirection is an answer like another, never followed.
      const request = (parts.protocol === "wss:" ? https : http).request({
        hostname: parts.hostname.replace(/^\[|\]$/g, ""), port: parts.port || (parts.protocol === "wss:" ? 443 : 80), path: parts.pathname, method: "GET",
        headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": key,
          Authorization: `Bearer ${shown}`, "User-Agent": `technas-node/${VERSION}` },
      });
      const timer = setTimeout(() => {
        request.destroy();
        settle(reject, new StreamError("unavailable", "The stream could not be reached (it did not answer in time)."));
      }, this.#openTimeout);
      request.on("upgrade", (response, socket, head) => {
        if (String(response.headers.upgrade ?? "").toLowerCase() !== "websocket" || response.headers["sec-websocket-accept"] !== acceptOf(key)) {
          socket.destroy();
          return settle(reject, new StreamError("unavailable", "The stream could not be opened (the answer is not a WebSocket)."));
        }
        return settle(resolve, new Peer(socket, { client: true, limit: MAX_MESSAGE_BYTES, head }));
      });
      request.on("response", (response) => {
        response.resume();
        request.destroy();
        const status = response.statusCode ?? 0;
        if (status === 409) return settle(reject, new StreamTaken());
        if (status === 410) {
          this.stopped = true;                        // by whom is not said here
          return settle(reject, new StreamStopped());
        }
        return settle(reject, [401, 403, 404].includes(status) ? new StreamRefused() : new StreamError("unavailable", `Technas did not open the stream (HTTP ${status}).`));
      });
      request.on("error", (error) => settle(reject, new StreamError("unavailable", `The stream could not be reached (${error.code || error.name}).`)));
      request.end();
    });
  }

  /** Leaves the stream. The call goes on. The loop does it for you when it ends or breaks. */
  async close() {
    this.#done = true;
    const peer = this.#peer;
    if (!peer) return;
    peer.close(1000);
    this.closeCode = peer.closeCode ?? this.closeCode;
  }

  async #next() {
    if (this.#done) return { done: true, value: undefined };
    await this.open();
    const peer = this.#peer;
    for (;;) {
      const message = await peer.next();
      if (this.#done) return { done: true, value: undefined };
      if (message === null) {
        this.#done = true;
        this.closeCode = peer.closeCode;
        if (peer.closeCode === 1000) {
          this.ended = true;                          // a close 1000 with no end frame is the end of the call too
          return { done: true, value: undefined };
        }
        if (this.#stoppedWith(peer.closeCode)) return { done: true, value: undefined };       // not an error: a person, or the bot, chose it
        throw new StreamError("closed", `The stream closed before the end of the call (code ${peer.closeCode}). `
          + (peer.closeCode === REPLACED_CLOSE ? "This reader connected again, and its new connection goes on."
            : "Connect again from this process to go on: connect(url, secret)."), peer.closeCode);
      }
      if (message.text) continue;                     // a newer Technas may say more: not for this version
      let frame;
      try {
        frame = decode(message.data);
      } catch (error) {
        await this.close();
        throw error;
      }
      if (frame instanceof End) {
        this.ended = true;
        this.#done = true;
        // Technas closes right after the end frame: this end waits for it a moment, then closes.
        const closed = await Promise.race([peer.next(), new Promise((resolve) => { const t = setTimeout(() => resolve(undefined), 1000); t.unref?.(); })]);
        if (closed !== null) peer.close(1000);
        this.closeCode = peer.closeCode ?? 1000;
        return { done: true, value: undefined };
      }
      if (frame instanceof Unknown) continue;
      return { done: false, value: frame };
    }
  }

  [Symbol.asyncIterator]() {
    return {
      next: () => this.#next(),
      return: async () => {
        await this.close();
        return { done: true, value: undefined };
      },
      [Symbol.asyncIterator]() { return this; },
    };
  }
}

// A buffer of sound (640 bytes or more, whole samples) in frames of 20 ms; the last one carries what is left, so that
// none is shorter than 20 ms nor longer than 100 ms.
/** @internal */
export function _cut(pcm) {
  const count = Math.floor(pcm.length / AUDIO_FRAME_BYTES);
  return Array.from({ length: count }, (_, index) => pcm.subarray(index * AUDIO_FRAME_BYTES, index < count - 1 ? (index + 1) * AUDIO_FRAME_BYTES : pcm.length));
}

/**
 * Reads the stream of a call: `url` and `secret` are those of `call.stream` (`bot.onCallStart`).
 *
 *   for await (const frame of connect(url, secret)) { ... }       // Audio, Video, Camera, Microphone and Interrupted, until the call ends
 *
 * Nothing is opened before the loop (or `await stream.open()`). The secret goes in the header
 * `Authorization: Bearer`; an address that holds it is refused, as is one that is not `wss://` (`ws://` on this
 * machine only). Throws a `StreamError` (`invalid_request`) at once for a wrong address or secret; the loop throws
 * `StreamRefused` (unknown or finished stream, wrong secret) or a `StreamError` (`unavailable`, `closed`,
 * `invalid_frame`).
 *
 * One client per call. When it connects, Technas tells the caller that the call is sent out (a short sound, then a
 * sentence), and the first frame leaves after that sentence. The FIRST client keeps the place: another one that shows
 * the secret is refused (`StreamTaken`), even after the first left. After a cut, call `connect(url, secret)` again from
 * the same process: this module shows the resume token it received, and the caller is not told twice. From another
 * process, give `{ resume: stream.resumeToken }`.
 *
 * A person of the call can stop the stream: the loop ends, `stream.stopped` is true (`stream.stoppedBy` says
 * `"person"` or `"bot"`), and connecting again throws `StreamStopped`.
 */
export function connect(url, secret, options = {}) {
  return new Stream(url, secret, isObject(options) ? options : {});
}

// ── A stream replayed on this machine ────────────────────────────────────────────────────────────────────────────

/** A small grey JPEG (64 × 48): what `replay({ video: true })` sends when no image is given. */
export const TEST_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9"
  + "lnN+gXz/wAALCAAwAEABAREA/8QAGQABAQEBAQEAAAAAAAAAAAAAAAUCBAEG/8QAKBAAAwABAgMHBQAAAAAAAAAAAAECAwQRBSExEhMzQXFysUJR"
  + "YYHR/9oACAEBAAA/AOIAAAAHqTppJNt8kl5lfS8KxzCrUJ1b+lPkjefhWG4fcp47XTm2n6kbJFY7cXLml1TMgA6uGpPXYk0n1fP0Z9ACJxhJauWk"
  + "lvCb/PNnAAD2KcXNS9ql7plzS8Rw5oXeVOPIuqb2X6ZvPr8GGG1c3XlMvff+ELNlrPlrJe3ar7GAAWgASM3jZPc/kwAWgASM3jZPc/kwf//Z", "base64");

const invalid = (message) => new StreamError("invalid_request", message);

function fileOf(source, what) {
  if (isBytes(source)) return [bufferOf(source), "these bytes"];
  try {
    return [readFileSync(String(source)), String(source)];
  } catch {
    throw invalid(`${String(source)} is not a file of this machine: give the path of a ${what}.`);
  }
}

// The samples of a WAV file (16-bit PCM, mono, 16,000 Hz), or a StreamError that says what to convert.
function wavPcm(source) {
  const [data, name] = fileOf(source, "WAV file");
  const not = () => invalid(`${name} is not a WAV file. The sound of a stream is 16-bit PCM, mono, 16,000 Hz: ffmpeg -i in.mp3 -ac 1 -ar 16000 -sample_fmt s16 out.wav`);
  if (data.length < 12 || data.toString("latin1", 0, 4) !== "RIFF" || data.toString("latin1", 8, 12) !== "WAVE") throw not();
  let shape = null;
  let pcm = null;
  for (let at = 12; at + 8 <= data.length;) {
    const id = data.toString("latin1", at, at + 4);
    const size = data.readUInt32LE(at + 4);
    const body = data.subarray(at + 8, Math.min(at + 8 + size, data.length));
    if (id === "fmt " && body.length >= 16) shape = { coding: body.readUInt16LE(0), channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    else if (id === "data") pcm = body;
    at += 8 + size + (size % 2);
  }
  if (shape === null || pcm === null) throw not();
  if (shape.coding !== 1 || shape.channels !== AUDIO_CHANNELS || shape.bits !== 16 || shape.rate !== AUDIO_RATE) {
    throw invalid(`${name} has ${shape.channels} channel${shape.channels === 1 ? "" : "s"}, ${shape.bits} bits and ${shape.rate.toLocaleString("en-US")} Hz. `
      + "The sound of a stream is 16-bit PCM, mono, 16,000 Hz: ffmpeg -i in.wav -ac 1 -ar 16000 -sample_fmt s16 out.wav");
  }
  return pcm.length % 2 ? pcm.subarray(0, pcm.length - 1) : pcm;
}

function jpegOf(source) {
  const [data, name] = fileOf(source, "JPEG");
  if (data.length < JPEG_START.length || !data.subarray(0, JPEG_START.length).equals(JPEG_START)) {
    throw invalid(`${name} is not a JPEG: an image of a stream is one whole JPEG.`);
  }
  return data;
}

// [instant in ms, frame] of a whole replay, in the order they are sent.
function framesOf(pcm, jpeg, fps, seconds, cameraOff, microphoneOff = null, interruptedAt = null) {
  const planned = [];
  const totalMs = Math.floor(seconds * 1000);
  for (const second of interruptedAt ?? []) {
    const cut = Math.floor(second * 1000);
    planned.push([cut, 4, encode(new Interrupted(cut))]);                           // after the sound of that instant
  }
  if (pcm !== null) {
    const silence = Buffer.alloc(AUDIO_FRAME_BYTES);
    const muted = microphoneOff ? [Math.floor(microphoneOff[0] * 1000), Math.floor(microphoneOff[1] * 1000)] : null;
    if (muted) {
      planned.push([muted[0], 3, encode(new Microphone(false, muted[0]))]);          // after the sound of that instant
      if (muted[1] < totalMs) planned.push([muted[1], 0, encode(new Microphone(true, muted[1]))]);
    }
    for (let index = 0; index < Math.floor(totalMs / AUDIO_FRAME_MS); index += 1) {
      let chunk = silence;
      if (pcm.length) {
        const start = (index * AUDIO_FRAME_BYTES) % pcm.length;                       // a short file starts again
        chunk = Buffer.concat([pcm.subarray(start, start + AUDIO_FRAME_BYTES), silence]).subarray(0, AUDIO_FRAME_BYTES);
      }
      const at = (index + 1) * AUDIO_FRAME_MS;
      if (muted !== null && at > muted[0] && at <= muted[1]) continue;                // muted: no sound is sent, as at Technas
      planned.push([at, 1, encode(new Audio(chunk, at))]);
    }
  }
  if (jpeg !== null) {
    const off = cameraOff ? [Math.floor(cameraOff[0] * 1000), Math.floor(cameraOff[1] * 1000)] : null;
    if (off) {
      planned.push([off[0], 0, encode(new Camera(false, off[0]))]);
      if (off[1] < totalMs) planned.push([off[1], 0, encode(new Camera(true, off[1]))]);
    }
    for (let index = 0; index < Math.floor(seconds * fps); index += 1) {
      const at = Math.floor((index * 1000) / fps);
      if (off === null || at < off[0] || at >= off[1]) planned.push([at, 2, encode(new Video(jpeg, at))]);
    }
  }
  planned.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return planned.map(([at, , frame]) => [at, frame]);
}

const token = () => randomBytes(32).toString("base64url");
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * A stream served on this machine by `replay(...)`: what a call would offer, and what was sent so far.
 * `url` and `secret`: give them to your reader, as your bot would. console.log never shows the secret.
 */
export class Replay {
  #secret;
  #server;
  #done;
  /** True once `stop()` was called: nobody reads this stream any more. */
  stopped = false;
  /** @internal The connection of the reader, when it is there. */
  _current = null;
  /** Readers accepted so far, and refused (wrong address or secret, place taken, stream stopped). */
  connections = 0;
  refused = 0;
  /** Readers connected now: 0 or 1. */
  reading = 0;
  /** Frames of sound and images sent so far, to every reader. */
  audioFrames = 0;
  images = 0;
  /**
   * What readers SENT and Technas would take (`replay({ sendAudio: true, sendVideo: true })`): frames of sound, their
   * length in seconds, images, and flushes.
   */
  receivedAudioFrames = 0;
  receivedAudioSeconds = 0;
  receivedImages = 0;
  receivedFlushes = 0;
  /**
   * Messages Technas would ignore: a sound or an image this stream does not take, a sound outside 20 to 100 ms or
   * with half a sample, an image that is not a JPEG, a text, a type it does not know.
   */
  receivedIgnored = 0;
  /**
   * Sound and images sent too fast, that Technas would drop: sound past 1.5 times the pace of a call with 3 seconds
   * ahead, images past 15 a second.
   */
  receivedDropped = 0;

  constructor(server, url, secret, format, seconds) {
    this.#server = server;
    this.#secret = secret;
    /** Where the reader opens its WebSocket: `ws://127.0.0.1:<port>/fonctions/flux/<id>`. */
    this.url = url;
    /** The first message every reader receives. */
    this.format = format;
    /** How long the stream plays once a reader is there. */
    this.seconds = seconds;
    /** Resolves once a reader received the whole stream, to its end. */
    this.finished = new Promise((resolve) => { this.#done = resolve; });
  }

  /** What the reader sends as `Authorization: Bearer`. */
  get secret() {
    return this.#secret;
  }

  /** The public name of the stream: the end of `url`. */
  get id() {
    return this.url.slice(this.url.lastIndexOf("/") + 1);
  }

  get audio() {
    return this.format.audio !== null;
  }

  get video() {
    return this.format.video !== null;
  }

  get fps() {
    return this.format.video ? this.format.video.fps : DEFAULT_FPS;
  }

  /** True when this replay takes the sound a reader sends. */
  get sendAudio() {
    return this.format.send.audio !== null;
  }

  /** True when this replay takes the images a reader sends. */
  get sendVideo() {
    return this.format.send.video !== null;
  }

  /**
   * The `stream` of a `call.start` event that offers this replay, as Technas writes it. It holds the secret: for an
   * event you play (`callStartEvent({ stream: played.toEvent() })`), never for a journal.
   */
  toEvent() {
    return { id: this.id, url: this.url, secret: this.#secret, audio: this.audio, video: this.video, images_par_s: this.fps,
      ...(this.sendAudio || this.sendVideo ? { send: { audio: this.sendAudio, video: this.sendVideo } } : {}) };
  }

  toJSON() {
    return { url: this.url, secret: "***", seconds: this.seconds, connections: this.connections, audioFrames: this.audioFrames, images: this.images,
      ...(this.sendAudio || this.sendVideo ? { receivedAudioFrames: this.receivedAudioFrames, receivedImages: this.receivedImages, receivedFlushes: this.receivedFlushes } : {}) };
  }

  toString() {
    return `Replay ${JSON.stringify(this.toJSON())}`;
  }

  [inspect]() {
    return this.toString();
  }

  /** A person of the call stops the stream (`{ byBot: true }`: your bot does): the reader leaves, nobody returns. */
  async stop({ byBot = false } = {}) {
    this.stopped = true;
    this._current?.close(byBot ? CLOSED_BY_BOT_CLOSE : STOPPED_CLOSE, "stopped");
  }

  /** @internal */
  _finish() {
    this.#done();
  }

  /** Stops serving: readers still there are dropped. */
  close() {
    return new Promise((resolve) => {
      this.#server.close(() => resolve());
      this.#server.closeAllConnections?.();
      for (const socket of this.#server.streamSockets ?? []) socket.destroy();
    });
  }
}

/**
 * Serves a stream on this machine, in the very format of Technas: write and test a reader without a real call.
 *
 *   const played = await replay({ audio: "hello.wav", video: "face.jpg", seconds: 5 });
 *   for await (const frame of connect(played.url, played.secret)) { ... }
 *   await played.close();
 *
 * `audio`: true for silence (the default), the path (or the bytes) of a WAV file (16-bit PCM, mono, 16,000 Hz; a
 * short file starts again), false for no sound. `video`: true for a small grey image, the path (or the bytes) of a
 * JPEG, repeated `fps` times a second; false (the default) for no image. `seconds`: how long the stream plays for
 * each reader (the length of the WAV file when one is given, else 10). `cameraOff: [2, 3]`: the caller turns the
 * camera off at 2 s and back on at 3 s. `microphoneOff: [2, 3]`: the caller mutes the microphone at 2 s and opens it
 * again at 3 s, and no sound is sent in between, as at Technas. `interruptedAt: 2`: the caller cuts the assistant off
 * at 2 s (an `Interrupted` frame), with or without sound; `interruptedAt: [1, 2.5]` for several moments. `speed: 0` sends everything at once (a test).
 * `port`: 0 picks a free one.
 *
 * `sendAudio: true`, `sendVideo: true`: the replay takes what the reader SENDS (`stream.sendAudio`,
 * `stream.sendVideo`, `stream.flush`), with the bounds of Technas, and counts it: `played.receivedAudioFrames`,
 * `played.receivedAudioSeconds`, `played.receivedImages`, `played.receivedFlushes`, `played.receivedIgnored` (what
 * Technas would ignore) and `played.receivedDropped` (sent too fast). It plays none of it. `audio: false` with
 * `sendAudio: true` is a stream your server only talks on: it stays open for `seconds`.
 *
 * As at Technas: the address is `…/fonctions/flux/<id>`, the secret goes in `Authorization: Bearer`, a wrong one is
 * answered 404; the first reader keeps the place, another that shows the secret is answered 409, and the same one comes
 * back with its resume token; after `played.stop()` (a person stops it) the reader is closed with 4003 and the address
 * answers 410. One text message then frames, the end frame then a close 1000; a message too big closes the connection (1009): more than 1 KB for a reader that may send nothing
 * and for any text, 5 + 3,200 bytes when only the sound is taken, 5 + 300,000 with the images. It listens on this
 * machine only.
 */
export async function replay(options = {}) {
  if (!isObject(options)) throw invalid("replay({ audio, video, fps, seconds }): the options are an object.");
  const { audio = true, video = false, fps = DEFAULT_FPS, cameraOff = null, microphoneOff = null, interruptedAt = null, host = "127.0.0.1", port = 0, speed = 1, sendAudio = false, sendVideo = false } = options;
  let { seconds = null } = options;
  const none = (source) => source === false || source === null || source === undefined;
  for (const [name, value] of [["sendAudio", sendAudio], ["sendVideo", sendVideo]]) {
    if (typeof value !== "boolean") throw invalid(`replay({ ${name} }): true or false, received ${named(value) === "string" ? JSON.stringify(value) : String(value)}.`);
  }
  if (none(audio) && none(video) && !sendAudio && !sendVideo) {
    throw invalid("replay(...): a stream carries the sound, the images, or both: { audio: true }, or { video: true } (or { sendAudio: true } for a stream your server only talks on).");
  }
  if (!Number.isInteger(fps) || fps < MIN_FPS || fps > MAX_FPS) throw invalid(`replay({ fps }): images a second, a whole number from ${MIN_FPS} to ${MAX_FPS}, received ${String(fps)}.`);
  const pcm = none(audio) ? null : audio === true ? Buffer.alloc(0) : wavPcm(audio);
  const jpeg = none(video) ? null : video === true ? TEST_JPEG : jpegOf(video);
  if (seconds === null || seconds === undefined) seconds = pcm?.length ? pcm.length / (AUDIO_RATE * 2) : REPLAY_SECONDS;
  if (typeof seconds !== "number" || !(seconds > 0) || seconds > 3600) {
    throw invalid(`replay({ seconds }): how long the stream plays, more than 0 and an hour at most, received ${JSON.stringify(seconds) ?? String(seconds)}.`);
  }
  if (cameraOff !== null && (jpeg === null || !Array.isArray(cameraOff) || cameraOff.length !== 2 || !(cameraOff[0] >= 0) || !(cameraOff[0] < cameraOff[1]))) {
    throw invalid("replay({ cameraOff: [2, 3] }): the seconds the camera goes off and back on, with video.");
  }
  if (microphoneOff !== null && (pcm === null || !Array.isArray(microphoneOff) || microphoneOff.length !== 2 || !(microphoneOff[0] >= 0) || !(microphoneOff[0] < microphoneOff[1]))) {
    throw invalid("replay({ microphoneOff: [2, 3] }): the seconds the microphone is muted and opened again, with audio.");
  }
  // One moment, or several: each a number of seconds within the stream. One frame for each, put in order with the rest.
  let cuts = null;
  if (interruptedAt !== null && interruptedAt !== undefined) {
    cuts = Array.isArray(interruptedAt) ? interruptedAt : [interruptedAt];
    if (!cuts.length || cuts.some((second) => typeof second !== "number" || !(second >= 0) || !(second <= seconds))) {
      throw invalid("replay({ interruptedAt: 2 }) or replay({ interruptedAt: [1, 2.5] }): the second, or the seconds, the caller cuts the assistant off, "
        + "each from 0 to the length of the stream (seconds).");
    }
  }
  if (typeof speed !== "number" || !(speed >= 0)) throw invalid(`replay({ speed }): 1 plays at the pace of a call, 0 sends everything at once, received ${String(speed)}.`);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw invalid(`replay({ port }): a port of this machine, 0 to 65535 (0 picks a free one), received ${String(port)}.`);
  const [id, secret, resume] = [token(), token(), token()];
  const path = STREAM_PATH + id;
  const format = Object.freeze({ version: 1,
    audio: pcm === null ? null : Object.freeze({ format: AUDIO_FORMAT, rate: AUDIO_RATE, channels: AUDIO_CHANNELS, frameMs: AUDIO_FRAME_MS }),
    video: jpeg === null ? null : Object.freeze({ format: "jpeg", fps }),
    send: Object.freeze({
      audio: sendAudio ? Object.freeze({ format: AUDIO_FORMAT, rate: AUDIO_RATE, channels: AUDIO_CHANNELS, frameMs: AUDIO_FRAME_MS }) : null,
      video: sendVideo ? Object.freeze({ format: "jpeg", maxFps: SEND_MAX_FPS }) : null }) });
  // One message, at most, as at Technas: 1 KB for a reader that sends nothing, else a frame of what is taken.
  const limit = sendVideo ? HEADER_BYTES + SEND_IMAGE_MAX_BYTES : sendAudio ? HEADER_BYTES + SEND_AUDIO_MAX_BYTES : MAX_READER_BYTES;
  const frames = framesOf(pcm, jpeg, fps, seconds, cameraOff, microphoneOff, cuts);
  const shows = (given, credential) => {
    const expected = Buffer.from(`Bearer ${credential}`);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  let taken = false;
  let played;
  const answer = (status, reason) => `HTTP/1.1 ${status} ${reason}\r\nContent-Type: text/plain\r\nContent-Length: ${reason.length + 1}\r\nConnection: close\r\n\r\n${reason}\n`;
  const server = http.createServer((request, response) => {
    response.writeHead(404, { "Content-Type": "text/plain", Connection: "close" });
    response.end("Not Found\n");
  });
  server.streamSockets = new Set();

  // What the reader sends: counted as Technas would take it, never played. A message too big closes it, in the peer.
  async function listen(peer) {
    let seen = performance.now();
    let sound = TAKEN_AUDIO_AHEAD;                                      // seconds that may still be taken right now
    let pictures = TAKEN_IMAGES_BURST;
    for (;;) {
      const message = await peer.next();
      if (message === null) return;
      const now = performance.now();
      sound = Math.min(TAKEN_AUDIO_AHEAD, sound + ((now - seen) / 1000) * TAKEN_AUDIO_PACE);
      pictures = Math.min(TAKEN_IMAGES_BURST, pictures + ((now - seen) / 1000) * SEND_MAX_FPS);
      seen = now;
      if (message.text || message.data.length < HEADER_BYTES) {
        played.receivedIgnored += 1;
        continue;
      }
      const kind = message.data[0];
      const payload = message.data.subarray(HEADER_BYTES);
      if (kind === FrameType.AUDIO && sendAudio && payload.length % 2 === 0 && payload.length >= SEND_AUDIO_MIN_BYTES && payload.length <= SEND_AUDIO_MAX_BYTES) {
        const lasts = payload.length / (AUDIO_RATE * 2);
        if (lasts > sound + 1e-9) {
          played.receivedDropped += 1;
          continue;
        }
        sound -= lasts;
        played.receivedAudioFrames += 1;
        played.receivedAudioSeconds += lasts;
      } else if (kind === FrameType.VIDEO && sendVideo && payload.length >= 2 && payload.subarray(0, 2).equals(SENT_JPEG_START) && payload.length <= SEND_IMAGE_MAX_BYTES) {
        if (pictures < 1) {
          played.receivedDropped += 1;
          continue;
        }
        pictures -= 1;
        played.receivedImages += 1;
      } else if (kind === FrameType.FLUSH && sendAudio && !payload.length) played.receivedFlushes += 1;
      else played.receivedIgnored += 1;
    }
  }

  async function play(peer) {
    played._current?.close(REPLACED_CLOSE, "replaced");                // the same reader came back: its old connection ends
    played._current = peer;
    played.connections += 1;
    played.reading += 1;
    listen(peer).catch(() => {});
    const started = Date.now();
    try {
      if (!await peer.send(JSON.stringify({ ...formatToWire(format), resume }))) return;
      for (const [atMs, frame] of frames) {
        if (speed > 0) {
          const wait = started + atMs / speed - Date.now();
          if (wait > 0) await sleep(wait);
        }
        if (!peer.open || !await peer.send(frame)) return;    // the reader left, or was replaced
        if (frame[0] === FrameType.AUDIO) played.audioFrames += 1;
        else if (frame[0] === FrameType.VIDEO) played.images += 1;
      }
      if (speed > 0) {                                                  // a stream that carries nothing lasts as long
        const wait = started + (seconds * 1000) / speed - Date.now();
        if (wait > 0) await sleep(wait);
        if (!peer.open) return;
      }
      if (!await peer.send(encode(new End(Math.floor(seconds * 1000))))) return;
      played._finish();
      peer.close(1000);
    } finally {
      played.reading -= 1;
      if (played._current === peer) played._current = null;
    }
  }

  server.on("upgrade", (request, socket) => {
    const given = Buffer.from(String(request.headers.authorization ?? ""));
    const right = shows(given, secret);
    const back = shows(given, resume);
    const key = request.headers["sec-websocket-key"];
    if (request.url !== path || !(right || back) || typeof key !== "string" || String(request.headers.upgrade ?? "").toLowerCase() !== "websocket") {
      played.refused += 1;
      socket.end(answer(404, "Not Found"));                   // the same for a wrong address and a wrong secret
      return;
    }
    if (played.stopped || (right && taken)) {
      played.refused += 1;
      socket.end(played.stopped ? answer(410, "Gone") : answer(409, "Conflict"));         // the first reader keeps the place
      return;
    }
    taken = true;
    server.streamSockets.add(socket);
    socket.once("close", () => server.streamSockets.delete(socket));
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(key)}\r\n\r\n`);
    play(new Peer(socket, { client: false, limit, textLimit: MAX_READER_BYTES })).catch(() => {});
  });
  await new Promise((resolve, reject) => {
    server.once("error", (error) => reject(error.code === "EADDRINUSE" || error.code === "EACCES"
      ? invalid(`replay({ port: ${port} }): this port cannot be used on this machine (${error.code}). Leave it out for a free one.`) : error));
    server.listen(port, host, resolve);
  });
  const where = host.includes(":") ? `[${host}]` : host;
  played = new Replay(server, `ws://${where}:${server.address().port}${path}`, secret, format, seconds);
  return played;
}
