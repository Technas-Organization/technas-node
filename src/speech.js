// `technas/speech` : la voix de Technas (entendre, dire, voix à voix), payée en crédits IA prépayés.
// Même secret que les paiements, les comptes, WhatsApp et `llm`. Aucune dépendance.
//
//   import { createTechnasSpeech } from "technas/speech";
//   const speech = createTechnasSpeech();                  // reads TECHNAS_SECRET
//   const heard = await speech.transcribe({ audio: bytes, filename: "note.ogg", language: "fr" });
//   const said = await speech.synthesize({ text: "Bonjour et bienvenue." });   // said.audio : Uint8Array
//   const session = await speech.realtime();               // voix à voix : événements OpenAI Realtime
//   session.send({ type: "response.create" });
//   for await (const event of session) { /* … */ }
//
// Côté serveur seulement : le secret ne va jamais dans un navigateur ni dans une app mobile.
// Le voix à voix ouvre un WebSocket avec un en-tête : Node 22 l'a d'origine ; avant, passez
// `{ WebSocket }` du paquet `ws`. Un outil qui parle déjà OpenAI Realtime (LiveKit, Pipecat…) se
// branche avec `speech.realtimeEndpoint()` : `baseUrl` et `apiKey`.
import { resolveSecret } from "./secret.js";
import { LimitReached, TechnasError, errorOf } from "./whatsapp.js";
import { AudioFormat, Voice } from "./names.js";

export { AudioFormat, LimitReached, TechnasError, Voice };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.5.0";
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const MAX_TEXT = 4000;
/** The most pieces one audio is made of. */
export const MAX_PARTS = 40;
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const FORMATS = new Set(["mp3", "wav", "opus", "pcm"]);
const TRANSCRIBE_KEYS = new Set(["audio", "filename", "contentType", "language", "prompt"]);
const SYNTHESIZE_KEYS = new Set(["text", "voice", "format", "instructions", "language"]);
const LANGUAGE_RE = /^[a-z]{2,3}$/;
const RECORDING = { channels: 1, bits: 16, rate: 24000, seconds: 6 };

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Ne jamais citer la valeur reçue : elle finirait dans les journaux.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2] };
}

function refuse(field, message) {
  return new TechnasError("invalid_request", `${field}: ${message}`, 0, [{ field, message }]);
}

function onlyKeys(request, keys, shape) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) throw refuse("request", `is an object: ${shape}`);
  for (const key of Object.keys(request)) if (!keys.has(key)) throw refuse(key, "unknown field");
}

// A length in characters, as Technas counts them (an emoji is one).
const lengthOf = (text) => [...text].length;

/**
 * A piece of text and the language it is said in ("fr", "en"…). Give `speech.synthesize` a list of them: the same voice
 * says each piece with the accent of its language, and the pieces come back as ONE audio.
 *
 *   text: [new SpokenPart("Tu as dit :", "fr"), new SpokenPart("I go to the market yesterday.", "en")]
 */
export class SpokenPart {
  /** @param {string} text @param {string} language two or three lowercase letters */
  constructor(text, language) {
    if (typeof text !== "string" || !text.trim() || lengthOf(text) > MAX_TEXT) throw refuse("text", `of a SpokenPart is a string of 1 to ${MAX_TEXT} characters`);
    if (typeof language !== "string" || !LANGUAGE_RE.test(language)) throw refuse("language", "of a SpokenPart is a two- or three-letter lowercase code, e.g. fr");
    this.text = text;
    this.language = language;
    Object.freeze(this);
  }
}

// What the header of a WAV file says: channels, bits, rate, and how many frames follow. Null when it is not a PCM WAV.
function wavHeader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let format = null;
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const [name, size, start] = [tag(at), view.getUint32(at + 4, true), at + 8];
    if (name === "fmt ") {
      if (size < 16 || start + size > bytes.byteLength) return null;
      const coding = view.getUint16(start, true);
      // 1: PCM; 0xFFFE: the long form, whose sub-format says PCM.
      if (coding !== 1 && !(coding === 0xFFFE && size >= 26 && view.getUint16(start + 24, true) === 1)) return null;
      format = { channels: view.getUint16(start + 2, true), rate: view.getUint32(start + 4, true), bits: view.getUint16(start + 14, true) };
    } else if (name === "data") {
      return format && { ...format, frames: Math.floor(size / Math.max(1, format.channels * Math.ceil(format.bits / 8))) };
    }
    at = start + size + (size % 2);
  }
  return null;
}

/**
 * A fixed recording put in the audio as it is, between `SpokenPart` pieces: a proper name the voice cannot say.
 * `wav`: the bytes of a WAV file, mono, 16-bit, 24 kHz, 6 seconds at most. Technas brings it to the loudness of the
 * voice around it, with a short pause on each side, and does not charge for it. `await RecordedPart.fromFile(path)`.
 */
export class RecordedPart {
  /** @param {Uint8Array | ArrayBuffer} wav */
  constructor(wav) {
    const bytes = wav instanceof Uint8Array ? wav : wav instanceof ArrayBuffer ? new Uint8Array(wav) : null;
    const header = bytes && wavHeader(bytes);
    if (!header) throw refuse("wav", "of a RecordedPart is the bytes of a WAV file");
    if (header.channels !== RECORDING.channels || header.bits !== RECORDING.bits || header.rate !== RECORDING.rate) throw refuse("wav", "of a RecordedPart is mono, 16-bit, 24 kHz");
    if (header.frames < 1 || header.frames > RECORDING.rate * RECORDING.seconds) throw refuse("wav", `of a RecordedPart lasts ${RECORDING.seconds} seconds at most`);
    // Out of the enumeration: logging the object does not print the sound.
    Object.defineProperty(this, "wav", { value: new Uint8Array(bytes), enumerable: false });
    Object.freeze(this);
  }

  /** The recording of a file of this machine. @param {string} path @returns {Promise<RecordedPart>} */
  static async fromFile(path) {
    const { readFile } = await import("node:fs/promises");
    return new this(new Uint8Array(await readFile(path)));
  }
}

function base64(bytes) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

const optionalText = (value, field, max) => {
  if (value !== undefined && (typeof value !== "string" || value.length > max)) throw refuse(field, `is a string of at most ${max} characters`);
};

// Tout est vérifié ici, avant l'appel : une demande fausse ne coûte ni réseau ni crédits.
function checkedAudio(request, maxBytes) {
  onlyKeys(request, TRANSCRIBE_KEYS, "{ audio, filename?, contentType?, language?, prompt? }");
  const { audio, filename, contentType, language, prompt } = request;
  let bytes;
  if (audio instanceof Uint8Array) bytes = audio;
  else if (audio instanceof ArrayBuffer) bytes = new Uint8Array(audio);
  else if (typeof Blob !== "undefined" && audio instanceof Blob) bytes = audio;
  else throw refuse("audio", "is a Uint8Array (or Buffer), an ArrayBuffer or a Blob");
  const size = bytes instanceof Uint8Array ? bytes.byteLength : bytes.size;
  if (size === 0) throw refuse("audio", "is empty");
  if (size > maxBytes) throw new TechnasError("audio_too_large", "The audio file is larger than 25 MB", 0);
  if (language !== undefined && !(typeof language === "string" && /^[a-z]{2}$/.test(language))) {
    throw refuse("language", "is a two-letter code, e.g. fr");
  }
  optionalText(prompt, "prompt", 500);
  optionalText(filename, "filename", 200);
  optionalText(contentType, "contentType", 100);
  return { audio: bytes, filename: filename || audio.name || "audio", contentType: contentType || audio.type || "application/octet-stream",
    language, prompt };
}

function checkedText(request) {
  onlyKeys(request, SYNTHESIZE_KEYS, "{ text, voice?, format?, instructions?, language? }");
  const { text, voice, format = "mp3", instructions, language } = request;
  if (Array.isArray(text)) {
    if (text.length < 1 || text.length > MAX_PARTS || !text.every((part) => part instanceof SpokenPart || part instanceof RecordedPart)) {
      throw refuse("text", `is a string, or a list of 1 to ${MAX_PARTS} SpokenPart or RecordedPart`);
    }
    const spoken = text.filter((part) => part instanceof SpokenPart);
    if (!spoken.length) throw refuse("text", "holds at least one SpokenPart");
    if (spoken.reduce((sum, part) => sum + lengthOf(part.text), 0) > MAX_TEXT) throw refuse("text", `holds ${MAX_TEXT} characters at most, all parts together`);
    if (language !== undefined) throw refuse("language", "goes in each SpokenPart when the text is a list of parts");
    if (format === "opus") throw refuse("format", "is mp3, wav or pcm for a list of parts");
  } else if (typeof text !== "string" || text.length < 1 || lengthOf(text) > MAX_TEXT) {
    throw refuse("text", `is a string of 1 to ${MAX_TEXT} characters`);
  }
  if (language !== undefined && (typeof language !== "string" || !LANGUAGE_RE.test(language))) throw refuse("language", "is a two- or three-letter lowercase code, e.g. fr");
  if (!FORMATS.has(format)) throw refuse("format", "is mp3, wav, opus or pcm");
  if (voice !== undefined && (typeof voice !== "string" || voice === "")) throw refuse("voice", "is a Voice (Voice.ALBA, Voice.NINA, …) or an id from speech.voices()");
  optionalText(instructions, "instructions", 500);
  return { text, voice, format, instructions, language };
}

const count = (n) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

// Une session de voix à voix : `send(event)`, `for await (const event of session)`, `close()`.
function realtimeSession(socket) {
  const events = [];
  const waiting = [];
  let over = false;
  let failure = null;
  const settle = () => {
    while (waiting.length && (events.length || over)) {
      const { resolve, reject } = waiting.shift();
      if (events.length) resolve({ value: events.shift(), done: false });
      else if (failure) { reject(failure); failure = null; } else resolve({ value: undefined, done: true });
    }
  };
  socket.addEventListener("message", (message) => {
    if (over) return;          // après un refus ou une fermeture, plus rien n'est rendu
    let event;
    try { event = JSON.parse(typeof message.data === "string" ? message.data : String(message.data)); } catch { return; }
    if (event?.type === "error" && event.error?.type === "technas_error") {
      // Un refus de Technas (crédits, limites, panne) : la session est finie, l'erreur est levée.
      failure = new TechnasError(event.error.code ?? "unavailable", event.error.message ?? "",
        event.error.code === "insufficient_credits" ? 402 : 0);
      over = true;
    } else events.push(event);
    settle();
  });
  const end = () => { over = true; settle(); };
  socket.addEventListener("close", end);
  socket.addEventListener("error", end);
  return {
    send(event) {
      if (event === null || typeof event !== "object" || typeof event.type !== "string") {
        throw refuse("event", 'is an object with a "type", e.g. { type: "response.create" }');
      }
      socket.send(JSON.stringify(event));
    },
    close() {
      over = true;
      try { socket.close(); } catch { /* déjà fermée */ }
      settle();
    },
    [Symbol.asyncIterator]() {
      return {
        next: () => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); settle(); }),
        return: async () => { this.close(); return { value: undefined, done: true }; },
      };
    },
  };
}

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch, WebSocket?: any, maxAudioBytes?: number }} [options]
 */
export function createTechnasSpeech(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // Le secret est lu au premier appel : importer sans variable d'environnement ne casse rien.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, { body, headers = {} } = {}) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method, body,
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`, ...headers },
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw errorOf(response, data);
    }
    return response;
  }

  function realtimeEndpoint() {
    const { apiKey } = secret();
    const base = `${baseUrl.replace(/^http/, "ws")}/v1/speech`;
    const endpoint = { url: `${base}/realtime`, baseUrl: base };
    // Hors de l'énumération : un `console.log(endpoint)` ne montre pas la clé.
    Object.defineProperty(endpoint, "apiKey", { value: apiKey, enumerable: false });
    Object.defineProperty(endpoint, "headers", { value: { Authorization: `Bearer ${apiKey}` }, enumerable: false });
    return endpoint;
  }

  const technas = {
    async transcribe({ audio, filename, contentType, language, prompt }) {
      const form = new FormData();
      form.append("file", audio instanceof Blob ? audio : new Blob([audio], { type: contentType }), filename);
      if (language !== undefined) form.append("language", language);
      if (prompt !== undefined) form.append("prompt", prompt);
      const d = await (await call("POST", "/v1/speech/transcriptions", { body: form })).json().catch(() => null);
      return { text: typeof d?.text === "string" ? d.text : "", language: typeof d?.language === "string" ? d.language : null,
        durationSeconds: count(d?.duration_seconds), creditsCharged: count(d?.credits_charged) };
    },
    async synthesize({ text, voice, format, instructions, language }) {
      const said = Array.isArray(text)
        ? { parts: text.map((part) => (part instanceof RecordedPart ? { audio: base64(part.wav) } : { text: part.text, language: part.language })) }
        : { text };
      const response = await call("POST", "/v1/speech/synthesis", {
        body: JSON.stringify({ ...said, format, ...(language === undefined ? {} : { language }), ...(voice === undefined ? {} : { voice }), ...(instructions === undefined ? {} : { instructions }) }),
        headers: { "Content-Type": "application/json" },
      });
      const charged = Number(response.headers.get("x-credits-charged"));
      return { audio: new Uint8Array(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "audio/mpeg",
        creditsCharged: count(charged), requestId: response.headers.get("x-request-id") };
    },
    realtime() {
      const Socket = options.WebSocket ?? globalThis.WebSocket;
      if (typeof Socket !== "function") {
        throw new TechnasError("realtime_not_available", "No WebSocket here: use Node 22+, or pass { WebSocket } from the ws package");
      }
      const where = realtimeEndpoint();
      return new Promise((resolve, reject) => {
        let socket;
        try { socket = new Socket(where.url, { headers: where.headers }); } catch {
          reject(new TechnasError("unavailable", "Technas could not be reached"));
          return;
        }
        // La session écoute dès maintenant : un refus envoyé à l'ouverture n'est pas perdu.
        const session = realtimeSession(socket);
        socket.addEventListener("open", () => resolve(session));
        socket.addEventListener("error", () => reject(new TechnasError("unavailable", "Technas could not be reached")));
      });
    },
  };

  return {
    /** True with a tps_test_ secret: the test-mode AI credits are used. */
    get testMode() {
      return secret().mode === "test";
    },

    /** The voice names your key may use. They are the values of `Voice`: prefer the constants. */
    async voices() {
      const d = await (await call("GET", "/v1/speech/voices")).json().catch(() => null);
      return { voices: (d?.voices ?? []).map((v) => ({ id: String(v.id) })), default: typeof d?.default === "string" ? d.default : null };
    },

    /** The text of an audio file (25 MB and 10 minutes at most). Charged per minute of audio. */
    async transcribe(request) {
      return technas.transcribe(checkedAudio(request, options.maxAudioBytes ?? MAX_AUDIO_BYTES));
    },

    /**
     * The audio of a text (4,000 characters at most). Charged per 1,000 characters. `language` ("fr", "en"…): the text is
     * said with the accent of that language, and a CEFR level such as « B1 » is read as a letter and a number.
     *
     * A text that mixes languages is a list of `SpokenPart`: the same voice says each piece in its own language, and the
     * pieces come back as one audio (mp3, wav or pcm; 40 pieces at most, 4,000 characters in all), charged once. A
     * `RecordedPart` among them is a fixed recording put in as it is, not charged.
     */
    async synthesize(request) {
      return technas.synthesize(checkedText(request));
    },

    /** Opens a voice-to-voice session (OpenAI Realtime events, unchanged). Charged at each turn. */
    async realtime() {
      return technas.realtime();
    },

    /** The Technas address for a tool that already speaks OpenAI Realtime. `apiKey` is a secret. */
    realtimeEndpoint,
  };
}
