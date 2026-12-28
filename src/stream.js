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
//   }                                                             // the loop ends when the call ends
//
// A bot asks for the stream with `bot.callStream({ audio: true, video: true, fps: 5 })`; its `bot.onCallStart` then
// receives `call.stream` (`url`, `secret`) and gives them to your server. The secret goes in the header
// `Authorization: Bearer`, never in the address.
//
// The format. The first message is one text, the format (`stream.format`). Then only binary frames: byte 0 the type
// (1 sound, 2 image, 3 camera, 0 end), bytes 1 to 4 the milliseconds since the call started (unsigned, big-endian),
// then the payload. `decode(bytes)` reads one frame with no network; `encode(frame)` writes one.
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

export const VERSION = "0.68.0";

/** The type of a frame: its first byte. */
export const FrameType = Object.freeze({ END: 0, AUDIO: 1, VIDEO: 2, CAMERA: 3 });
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
/** The close code a reader receives when another connection to the same stream takes its place. */
export const REPLACED_CLOSE = 4000;
/** How long `replay` plays when nothing says it, in seconds. */
export const REPLAY_SECONDS = 10;

const MAX_AT_MS = 0xffffffff;
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
// A message of the stream is small (20 ms of sound, one image of 640 px): anything above this is not a stream.
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
// What a reader may send, at most: it has nothing to say.
const MAX_READER_BYTES = 1024;
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const inspect = Symbol.for("nodejs.util.inspect.custom");

/**
 * What went wrong with a stream. `code`: `invalid_request` (a wrong address, secret or option, before any network),
 * `refused` (see `StreamRefused`), `unavailable` (the stream could not be reached or opened), `closed` (the
 * connection ended before the end of the call; `closeCode` says how), `invalid_frame` (bytes that are not a frame).
 * The message never holds the secret.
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
  constructor(closeCode = null) {
    super("refused", "Technas refused this stream: it is unknown or already over, or the secret is not the one of call.stream. "
      + "A stream lives as long as its call; give your server the url and the secret that bot.onCallStart received for THIS call.", closeCode);
    this.name = "StreamRefused";
  }
}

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
 * One binary message of the stream, as an object: `Audio`, `Video`, `Camera` or `End` (`Unknown` for a type of a
 * newer Technas). No network. Throws a `StreamError` (`invalid_frame`) for bytes that are not a frame.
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
  if (kind === FrameType.END) return new End(atMs);
  return new Unknown(kind, payload, atMs);
}

/** A frame as the bytes Technas sends: what `decode` reads. For a test, or a server that replays a stream. */
export function encode(frame) {
  let kind;
  let payload;
  if (frame instanceof Audio) [kind, payload] = [FrameType.AUDIO, bufferOf(frame.pcm)];
  else if (frame instanceof Video) [kind, payload] = [FrameType.VIDEO, bufferOf(frame.jpeg)];
  else if (frame instanceof Camera) [kind, payload] = [FrameType.CAMERA, Buffer.from([frame.on ? 1 : 0])];
  else if (frame instanceof End) [kind, payload] = [FrameType.END, Buffer.alloc(0)];
  else if (frame instanceof Unknown) [kind, payload] = [frame.code, bufferOf(frame.data)];
  else throw new StreamError("invalid_frame", `encode takes an Audio, a Video, a Camera or an End, received ${named(frame)}.`);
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

/**
 * What the first message of a stream says, the only one that is text: `{ version, audio, video }`, with
 * `audio: { format: "s16le", rate: 16000, channels: 1, frameMs: 20 }` or null, and `video: { format: "jpeg", fps }`
 * or null. Throws a `StreamError` (`invalid_frame`) when the text is not the format.
 */
export function parseFormat(text) {
  let raw;
  try { raw = JSON.parse(typeof text === "string" ? text : Buffer.from(text).toString("utf8")); } catch { raw = null; }
  if (!isObject(raw) || !Number.isInteger(raw.v)) {
    throw new StreamError("invalid_frame", "A stream opens with one text message, its format: {\"v\": 1, \"audio\": {…}, \"video\": {…} or null}. This one is something else.");
  }
  return Object.freeze({
    version: raw.v,
    audio: isObject(raw.audio) ? Object.freeze({ format: String(raw.audio.format || AUDIO_FORMAT), rate: whole(raw.audio, "rate", AUDIO_RATE),
      channels: whole(raw.audio, "channels", AUDIO_CHANNELS), frameMs: whole(raw.audio, "frame_ms", AUDIO_FRAME_MS) }) : null,
    video: isObject(raw.video) ? Object.freeze({ format: String(raw.video.format || "jpeg"), fps: whole(raw.video, "fps", DEFAULT_FPS) }) : null,
  });
}

/** A format as Technas sends it: the text `parseFormat` reads. */
export function formatToWire(format) {
  return { v: format.version,
    audio: format.audio ? { format: format.audio.format, rate: format.audio.rate, channels: format.audio.channels, frame_ms: format.audio.frameMs } : null,
    video: format.video ? { format: format.video.format, fps: format.video.fps } : null };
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
  #pending = Buffer.alloc(0);
  #parts = [];
  #partsOpcode = 0;
  #partsBytes = 0;
  #queue = [];
  #waiters = [];
  #sentClose = false;
  /** The close code once the connection is over: 1006 when it broke without one. */
  closeCode = null;

  constructor(socket, { client, limit, head = null }) {
    this.#socket = socket;
    this.#client = client;
    this.#limit = limit;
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
  #openTimeout;
  #peer = null;
  #format = null;
  #opening = null;
  #done = false;
  /** True once the end frame came: the call is over. False when the reader left, or was replaced, before. */
  ended = false;
  /** The close code of the WebSocket once it is over (1000: a clean end; 1006: it broke), else null. */
  closeCode = null;

  constructor(url, secret, { openTimeout = 10000 } = {}) {
    this.#parts = checked(url, secret);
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
      if (peer.closeCode === 1008) throw new StreamRefused(1008);
      throw new StreamError("closed", `The stream closed before it said its format (code ${peer.closeCode}).`, peer.closeCode);
    }
    if (!first.text) throw fail(new StreamError("invalid_frame", "A stream opens with one text message, its format; this one opened with bytes."));
    try {
      this.#format = parseFormat(first.data);
    } catch (error) {
      throw fail(error);
    }
    return this;
  }

  #upgrade() {
    const parts = this.#parts;
    const key = randomBytes(16).toString("base64");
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
          Authorization: `Bearer ${this.#secret}`, "User-Agent": `technas-node/${VERSION}` },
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
        settle(reject, [401, 403, 404].includes(status) ? new StreamRefused() : new StreamError("unavailable", `Technas did not open the stream (HTTP ${status}).`));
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
        throw new StreamError("closed", `The stream closed before the end of the call (code ${peer.closeCode}). One reader at a time: `
          + "a second connection to the same stream replaces the first.", peer.closeCode);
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

/**
 * Reads the stream of a call: `url` and `secret` are those of `call.stream` (`bot.onCallStart`).
 *
 *   for await (const frame of connect(url, secret)) { ... }       // Audio, Video and Camera, until the call ends
 *
 * Nothing is opened before the loop (or `await stream.open()`). The secret goes in the header
 * `Authorization: Bearer`; an address that holds it is refused, as is one that is not `wss://` (`ws://` on this
 * machine only). Throws a `StreamError` (`invalid_request`) at once for a wrong address or secret; the loop throws
 * `StreamRefused` (unknown or finished stream, wrong secret) or a `StreamError` (`unavailable`, `closed`,
 * `invalid_frame`). One reader at a time: a new connection replaces the old one.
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
function framesOf(pcm, jpeg, fps, seconds, cameraOff) {
  const planned = [];
  const totalMs = Math.floor(seconds * 1000);
  if (pcm !== null) {
    const silence = Buffer.alloc(AUDIO_FRAME_BYTES);
    for (let index = 0; index < Math.floor(totalMs / AUDIO_FRAME_MS); index += 1) {
      let chunk = silence;
      if (pcm.length) {
        const start = (index * AUDIO_FRAME_BYTES) % pcm.length;                       // a short file starts again
        chunk = Buffer.concat([pcm.subarray(start, start + AUDIO_FRAME_BYTES), silence]).subarray(0, AUDIO_FRAME_BYTES);
      }
      const at = (index + 1) * AUDIO_FRAME_MS;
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
  /** Readers accepted so far, and refused (wrong address or secret). */
  connections = 0;
  refused = 0;
  /** Readers connected now: 0 or 1. */
  reading = 0;
  /** Frames of sound and images sent so far, to every reader. */
  audioFrames = 0;
  images = 0;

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

  /**
   * The `stream` of a `call.start` event that offers this replay, as Technas writes it. It holds the secret: for an
   * event you play (`callStartEvent({ stream: played.toEvent() })`), never for a journal.
   */
  toEvent() {
    return { id: this.id, url: this.url, secret: this.#secret, audio: this.audio, video: this.video, images_par_s: this.fps };
  }

  toJSON() {
    return { url: this.url, secret: "***", seconds: this.seconds, connections: this.connections, audioFrames: this.audioFrames, images: this.images };
  }

  toString() {
    return `Replay ${JSON.stringify(this.toJSON())}`;
  }

  [inspect]() {
    return this.toString();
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
 * camera off at 2 s and back on at 3 s. `speed: 0` sends everything at once (a test). `port`: 0 picks a free one.
 *
 * As at Technas: the address is `…/fonctions/flux/<id>`, the secret goes in `Authorization: Bearer`, a wrong one is
 * answered 404, one reader at a time (a new one replaces the old), one text message then frames, the end frame then
 * a close 1000, and a reader that sends more than 1 KB is closed. It listens on this machine only.
 */
export async function replay(options = {}) {
  if (!isObject(options)) throw invalid("replay({ audio, video, fps, seconds }): the options are an object.");
  const { audio = true, video = false, fps = DEFAULT_FPS, cameraOff = null, host = "127.0.0.1", port = 0, speed = 1 } = options;
  let { seconds = null } = options;
  const none = (source) => source === false || source === null || source === undefined;
  if (none(audio) && none(video)) throw invalid("replay(...): a stream carries the sound, the images, or both: { audio: true }, or { video: true }.");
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
  if (typeof speed !== "number" || !(speed >= 0)) throw invalid(`replay({ speed }): 1 plays at the pace of a call, 0 sends everything at once, received ${String(speed)}.`);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw invalid(`replay({ port }): a port of this machine, 0 to 65535 (0 picks a free one), received ${String(port)}.`);
  const [id, secret] = [token(), token()];
  const path = STREAM_PATH + id;
  const format = Object.freeze({ version: 1,
    audio: pcm === null ? null : Object.freeze({ format: AUDIO_FORMAT, rate: AUDIO_RATE, channels: AUDIO_CHANNELS, frameMs: AUDIO_FRAME_MS }),
    video: jpeg === null ? null : Object.freeze({ format: "jpeg", fps }) });
  const frames = framesOf(pcm, jpeg, fps, seconds, cameraOff);
  const expected = Buffer.from(`Bearer ${secret}`);
  let current = null;
  let played;
  const notFound = "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: 10\r\nConnection: close\r\n\r\nNot Found\n";
  const server = http.createServer((request, response) => {
    response.writeHead(404, { "Content-Type": "text/plain", Connection: "close" });
    response.end("Not Found\n");
  });
  server.streamSockets = new Set();

  async function play(peer) {
    if (current) current.close(REPLACED_CLOSE, "replaced");            // one reader at a time: the new one replaces the old
    current = peer;
    played.connections += 1;
    played.reading += 1;
    // A reader has nothing to say: what it sends is read and dropped (more than 1 KB closes it, in the peer).
    (async () => { while (await peer.next() !== null); })();
    const started = Date.now();
    try {
      if (!await peer.send(JSON.stringify(formatToWire(format)))) return;
      for (const [atMs, frame] of frames) {
        if (speed > 0) {
          const wait = started + atMs / speed - Date.now();
          if (wait > 0) await sleep(wait);
        }
        if (!peer.open || !await peer.send(frame)) return;    // the reader left, or was replaced
        if (frame[0] === FrameType.AUDIO) played.audioFrames += 1;
        else if (frame[0] === FrameType.VIDEO) played.images += 1;
      }
      if (!await peer.send(encode(new End(Math.floor(seconds * 1000))))) return;
      played._finish();
      peer.close(1000);
    } finally {
      played.reading -= 1;
      if (current === peer) current = null;
    }
  }

  server.on("upgrade", (request, socket) => {
    const given = Buffer.from(String(request.headers.authorization ?? ""));
    const right = given.length === expected.length && timingSafeEqual(given, expected);
    const key = request.headers["sec-websocket-key"];
    if (request.url !== path || !right || typeof key !== "string" || String(request.headers.upgrade ?? "").toLowerCase() !== "websocket") {
      played.refused += 1;
      socket.end(notFound);                                   // the same for a wrong address and a wrong secret
      return;
    }
    server.streamSockets.add(socket);
    socket.once("close", () => server.streamSockets.delete(socket));
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(key)}\r\n\r\n`);
    play(new Peer(socket, { client: false, limit: MAX_READER_BYTES })).catch(() => {});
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
