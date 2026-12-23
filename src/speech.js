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
import { Voice } from "./names.js";

export { LimitReached, TechnasError, Voice };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.5.0";
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const MAX_TEXT = 4000;
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const FORMATS = new Set(["mp3", "wav", "opus", "pcm"]);
const TRANSCRIBE_KEYS = new Set(["audio", "filename", "contentType", "language", "prompt"]);
const SYNTHESIZE_KEYS = new Set(["text", "voice", "format", "language", "instructions"]);

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Ne jamais citer la valeur reçue : elle finirait dans les journaux.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2] };
}

function refuse(field, message) {
  return new TechnasError("invalid_request", `${field}: ${message}`, 0, [{ field, message }]);
}

function onlyKeys(request, keys, shape) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) throw refuse("request", `is an object: ${shape}`);
  for (const key of Object.keys(request)) if (!keys.has(key)) throw refuse(key, "unknown field");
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
  onlyKeys(request, SYNTHESIZE_KEYS, "{ text, voice?, format?, language?, instructions? }");
  const { text, voice, format = "mp3", language, instructions } = request;
  if (typeof text !== "string" || text.length < 1 || text.length > MAX_TEXT) throw refuse("text", `is a string of 1 to ${MAX_TEXT} characters`);
  if (!FORMATS.has(format)) throw refuse("format", "is mp3, wav, opus or pcm");
  if (voice !== undefined && (typeof voice !== "string" || voice === "")) throw refuse("voice", "is a Voice (Voice.ALBA, Voice.NINA, …) or an id from speech.voices()");
  if (language !== undefined && !(typeof language === "string" && /^[a-z]{2}$/.test(language))) throw refuse("language", "is a two-letter code, e.g. fr");
  optionalText(instructions, "instructions", 500);
  return { text, voice, format, language, instructions };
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
    async synthesize({ text, voice, format, language, instructions }) {
      const response = await call("POST", "/v1/speech/synthesis", {
        body: JSON.stringify({ text, format, ...(voice === undefined ? {} : { voice }), ...(language === undefined ? {} : { language }), ...(instructions === undefined ? {} : { instructions }) }),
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

    /** The audio of a text (4,000 characters at most). Charged per 1,000 characters. */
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
