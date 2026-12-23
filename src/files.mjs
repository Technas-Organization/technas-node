// `technas/files`: the files a hosted bot makes. `ctx.media.put(...)` keeps one for a few days and gives its https link.
//
//   import { FileType } from "technas/files";
//
//   const { audio } = await ctx.technas.speech.synthesize({ text: "Écoute bien : le passé composé." });   // bytes
//   const link = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 });
//   return Reply.audio(link);                                                          // link is the https address
//
// A bot can only SEND a file by an https address. When the bot makes the file itself (a synthesized audio, a drawn
// image), Technas keeps it and gives that address. The link works without a key and dies with the file.
//
// What Technas enforces, whatever the code does:
//
// - bounded: 5 MB a file at most; a closed list of types (`FileType`: MP3, OGG, PNG, JPEG), checked on the content
//   itself; a lifetime of 1 to 7 days (3 by default); a quota of files per bot and per day;
// - charged in the AI credits of the account, as `llm` and the voice: `link.creditsCharged` says how many. An account
//   without credits gets `NoCreditsForFile` and nothing is kept;
// - another bot cannot write in the place of this one; removing the bot removes its files.
//
// `put` is one call to Technas: `await` it. `ctx.media` exists during a turn of a hosted bot. In your tests,
// `bot.testFiles` (a `MemoryFiles`) stands in: read what a turn kept with `bot.testFiles.stored`.
//
// This file travels with your code (next to the bot module, which imports it): it imports nothing.

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TTL_DAYS = 7;
export const DEFAULT_TTL_DAYS = 3;
const TIMEOUT_MS = 30_000;
// Sent with every call: the edge of Technas refuses a call without one.
const USER_AGENT = "technas-node";

/** What a bot may keep: `ctx.media.put(bytes, { contentType: FileType.MP3 })`. */
export const FileType = Object.freeze({ MP3: "audio/mpeg", OGG: "audio/ogg", PNG: "image/png", JPEG: "image/jpeg" });

const isObject = (value) => typeof value === "object" && value !== null;
const startsWith = (bytes, ...expected) => expected.every((byte, i) => bytes[i] === byte);
const LOOKS_LIKE = Object.freeze({
  "audio/mpeg": (b) => startsWith(b, 0x49, 0x44, 0x33) || (b.length > 1 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  "audio/ogg": (b) => startsWith(b, 0x4f, 0x67, 0x67, 0x53),
  "image/png": (b) => startsWith(b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  "image/jpeg": (b) => startsWith(b, 0xff, 0xd8, 0xff),
});


// ── Errors ───────────────────────────────────────────────────────────────────

/** Something Technas refused or could not do with a file. `code` is stable, the message says why. */
export class FileError extends Error {
  static code = "file_error";

  /** @param {string} message @param {string | null} [code] */
  constructor(message, code = null) {
    super(message);
    this.name = new.target.name;
    this.code = code || new.target.code;
  }
}

/** The file is heavier than `MAX_FILE_BYTES` (5 MB). */
export class FileTooLarge extends FileError {
  static code = "file_too_large";
}

/** The type is not a `FileType`, or the content is not a file of that type. */
export class UnsupportedFileType extends FileError {
  static code = "unsupported_type";
}

/** The bot kept all the files of its day. Tomorrow it can again. */
export class FileQuotaExceeded extends FileError {
  static code = "quota_exceeded";
}

/** The account has not enough AI credits to keep this file. Nothing was kept. */
export class NoCreditsForFile extends FileError {
  static code = "no_credits";
}

/** Technas could not keep the file for now: try again. */
export class FilesUnavailable extends FileError {
  static code = "unavailable";
}

/** `ctx.media` is not offered here: outside a turn of a hosted bot, or where Technas has not opened it. */
export class FilesNotAvailable extends FileError {
  static code = "not_available";
}

const ERRORS = Object.freeze({
  file_too_large: FileTooLarge, unsupported_type: UnsupportedFileType, quota_exceeded: FileQuotaExceeded,
  no_credits: NoCreditsForFile, unavailable: FilesUnavailable, timeout: FilesUnavailable,
  unauthorized: FilesNotAvailable, not_found: FilesNotAvailable,
});


// ── What put() gives ─────────────────────────────────────────────────────────

/**
 * The https link of a kept file. It IS the address (`String(link)`, `link.url`, `JSON.stringify`): give it to
 * `Reply.audio(link)`. It also says `expiresAt` (a Date, or null), `size` (bytes), `contentType` and `creditsCharged`
 * (the AI credits this file cost). Compare it with `link.url === "…"`: two objects are never `===`.
 */
export class StoredFile extends String {
  /** @param {string} url @param {{ expiresAt?: Date | null, size?: number, contentType?: string, creditsCharged?: number }} [more] */
  constructor(url, { expiresAt = null, size = 0, contentType = "", creditsCharged = 0 } = {}) {
    super(url);
    this.expiresAt = expiresAt;
    this.size = size;
    this.contentType = contentType;
    this.creditsCharged = creditsCharged;
    Object.freeze(this);
  }

  /** The address, a plain string. */
  get url() {
    return this.valueOf();
  }

  // Never the link itself in a log: it opens the file without a key.
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return `StoredFile(${this.contentType}, ${this.size} bytes, creditsCharged=${this.creditsCharged})`;
  }
}

function bytesOf(data) {
  // A copy: what the code does with its buffer afterwards changes nothing to what leaves.
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  if (data instanceof ArrayBuffer) return new Uint8Array(data).slice();
  return null;
}

// The same refusals as Technas, before the network: a mistake is told here, at once.
function checked(data, options) {
  if (!isObject(options)) throw new UnsupportedFileType("ctx.media.put(bytes, { contentType: FileType.MP3, ttlDays: 3 }): say what the file is.");
  const unknown = Object.keys(options).find((key) => !["contentType", "ttlDays"].includes(key));
  if (unknown) throw new FileError(`ctx.media.put takes { contentType, ttlDays }: \`${unknown}\` is not one of them.`, "invalid_request");
  const { contentType, ttlDays = DEFAULT_TTL_DAYS } = options;
  const kind = typeof contentType === "string" ? contentType.split(";")[0].trim().toLowerCase() : "";
  if (!Object.hasOwn(LOOKS_LIKE, kind)) {
    throw new UnsupportedFileType("contentType is a FileType: FileType.MP3, FileType.OGG, FileType.PNG or FileType.JPEG");
  }
  const size = ArrayBuffer.isView(data) || data instanceof ArrayBuffer ? data.byteLength : 0;
  if (!size) {
    throw new FileError("data is the bytes of the file (a Uint8Array, not empty): for a synthesized audio, give its .audio", "invalid_request");
  }
  if (size > MAX_FILE_BYTES) throw new FileTooLarge(`a file is ${MAX_FILE_BYTES / (1024 * 1024)} MB at most; this one is ${size} bytes`);
  const bytes = bytesOf(data);
  if (!LOOKS_LIKE[kind](bytes)) {
    throw new UnsupportedFileType(`these bytes are not a ${kind} file: give the contentType of what the file really is`);
  }
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > MAX_TTL_DAYS) {
    throw new FileError(`ttlDays is a whole number of days, 1 to ${MAX_TTL_DAYS}`, "invalid_request");
  }
  return [bytes, kind, ttlDays];
}

const whole = (value) => {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) ? number : 0;
};

/** `ctx.media`: keeps the files the bot makes. One method: `put`. */
export class Files {
  #send;

  /** @internal Given by the context: read `ctx.media`. */
  constructor(send) {
    if (typeof send !== "function") throw new FileError("ctx.media is given by the context: read ctx.media, or use bot.testFiles in a test.");
    this.#send = send;
  }

  /**
   * Keep a file the bot made and get its https link (a `StoredFile`, which is the address itself).
   *
   *   const link = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 });
   *
   * `data`: the bytes, 5 MB at most. `contentType`: a `FileType`. `ttlDays`: 1 to 7, 3 when left out; after that the
   * file and its link are gone. Charged in AI credits (`link.creditsCharged`).
   *
   * @param {Uint8Array | ArrayBuffer | ArrayBufferView} data
   * @param {{ contentType: string, ttlDays?: number }} options
   * @returns {Promise<StoredFile>}
   */
  async put(data, options) {
    const [bytes, kind, days] = checked(data, options);
    const answered = await this.#send(bytes, kind, days);
    const said = isObject(answered) ? answered : {};
    if (typeof said.url !== "string" || !said.url.startsWith("https://")) {
      throw new FilesUnavailable("Technas did not give a link for this file: try again.");
    }
    const when = typeof said.expires === "string" ? new Date(said.expires) : null;
    return new StoredFile(said.url, { expiresAt: when && !Number.isNaN(when.getTime()) ? when : null, size: whole(said.bytes) || bytes.length,
      contentType: String(said.content_type || kind), creditsCharged: whole(said.credits_charged) });
  }
}

// Each file goes to Technas, the token in a header (never in the address).
function overHttp(url, token) {
  return async (bytes, kind, days) => {
    let response;
    let text;
    try {
      response = await fetch(url, {
        method: "POST", body: bytes, signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": kind, "X-Ttl-Days": String(days), Accept: "application/json", "User-Agent": USER_AGENT },
      });
      text = await response.text();
    } catch (error) {
      throw new FilesUnavailable(`Technas could not be reached (${error?.name ?? "Error"}): try again.`);
    }
    let said = null;
    try {
      said = JSON.parse(text || "{}");
    } catch {
      if (response.ok) throw new FilesUnavailable("Technas could not be reached (SyntaxError): try again.");
    }
    if (response.ok) return said;
    if (!isObject(said)) said = {};
    const code = String(said.error || "");
    const Kind = Object.hasOwn(ERRORS, code) ? ERRORS[code] : response.status >= 500 ? FilesUnavailable : FileError;
    throw new Kind(String(said.message || `Technas answered ${response.status}`), code || null);
  };
}

async function notAvailable() {
  throw new FilesNotAvailable("ctx.media is not offered here: it exists during a turn of a hosted bot, where Technas has opened it. "
    + "In a test on your machine, use bot.testFiles.");
}

/** @internal The files of a run, from what the launcher put on the context (`ctx.fichiers`: an address and a token for THIS turn). */
export function filesFromContext(access) {
  if (isObject(access) && typeof access.url === "string" && typeof access.jeton === "string") return new Files(overHttp(access.url, access.jeton));
  return new Files(notAvailable);
}

/**
 * The same `ctx.media`, in memory, for your tests: same refusals, no network, no credits.
 *
 * `stored`: what the turns kept, in order (each a `StoredFile`; `dataOf(link)` gives its bytes). `creditsPerMb`: what a
 * file costs here (2 a started MB, as on Technas today). `now`: seconds since 1970, to move the clock; null follows the
 * real time.
 */
export class MemoryFiles extends Files {
  #data = new Map();

  /** @param {{ creditsPerMb?: number, now?: number | null }} [options] */
  constructor({ creditsPerMb = 2, now = null } = {}) {
    super(async (bytes, kind, days) => this.#keep(bytes, kind, days));
    /** @type {StoredFile[]} */
    this.stored = [];
    this.creditsPerMb = creditsPerMb;
    this.now = now;
  }

  #keep(bytes, kind, days) {
    const moment = this.now === null ? Date.now() : this.now * 1000;
    const url = `https://files.example.com/${this.#data.size + 1}`;
    this.#data.set(url, bytes);
    return { url, expires: new Date(moment + days * 86_400_000).toISOString(), bytes: bytes.length, content_type: kind,
      credits_charged: Math.max(1, Math.ceil(bytes.length / (1024 * 1024)) * this.creditsPerMb) };
  }

  async put(data, options) {
    const kept = await super.put(data, options);
    this.stored.push(kept);
    return kept;
  }

  /** The bytes kept under this link. @param {StoredFile | string} link @returns {Uint8Array} */
  dataOf(link) {
    const found = this.#data.get(String(link));
    if (!found) throw new FileError("dataOf(link): no file is kept under this link. bot.testFiles.stored lists them.", "not_found");
    return found;
  }

  /** Forget every file. */
  clear() {
    this.stored.length = 0;
    this.#data.clear();
  }
}
