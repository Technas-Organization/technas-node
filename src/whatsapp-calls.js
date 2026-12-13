// `whatsapp.calls` : la voix qui décroche les appels WhatsApp d'un numéro, et son pavé numérique.
//
//   import { createTechnas, Key, Voice } from "technas";
//   import { Keypad } from "technas/whatsapp";
//   await t.whatsapp.calls.put(phoneNumberId, {
//     instructions: "You answer for Salon Awa. Key 1: opening hours.",
//     greeting: "Salon Awa, bonjour !",
//     voice: Voice.NINA,
//     keypad: Keypad.toVoice({ accept: [Key.ONE, Key.TWO] }),
//   });
//
// Pendant l'appel, l'appelant peut ouvrir le pavé de son téléphone. Trois choix, pas un de plus :
//   Keypad.toVoice()            la voix apprend chaque touche et y répond ;
//   Keypad.toVoiceAndApp(url)   votre serveur les reçoit aussi, et sa réponse est donnée à la voix ;
//   Keypad.toApp(url)           votre serveur seul : la voix ne les voit jamais (un code).
// Des touches peuvent être un secret : rien ici ne les journalise, et l'événement les cache à console.log.
import { Key } from "./names.js";

/** The twelve keys, in the order of a keypad. */
export const ALL_KEYS = Object.freeze(Object.values(Key));
/** The header that signs what Technas sends to `deliverTo`. */
export const SIGNATURE_HEADER = "X-Technas-Signature";
const KEYS = new Set(ALL_KEYS);
const TOLERANCE_S = 300;
const INSTRUCTIONS_MAX = 8000;
const GREETING_MAX = 300;
const NOTE_MAX = 2000;
const KEYS_EVENT = "whatsapp.call.keys_pressed";
const SIGNATURE_RE = /^t=(\d+),s=([0-9a-fA-F]+)$/;

const pad = (tellVoice, deliverTo, options) =>
  Object.freeze({ tellVoice, deliverTo, accept: Object.freeze([...(options?.accept ?? ALL_KEYS)]) });

/** What happens to the keys a caller presses: one of three choices. */
export const Keypad = Object.freeze({
  /** Say the keys to the voice. */
  toVoice: (options) => pad(true, null, options),
  /** Hand the keys to your server, and say them to the voice with what your server answered. */
  toVoiceAndApp: (deliverTo, options) => pad(true, deliverTo, options),
  /** Hand the keys to your server and hide them from the voice (a code, a PIN). */
  toApp: (deliverTo, options) => pad(false, deliverTo, options),
});

/** The JSON body your route answers with (status 200). `note`: what the voice should know about these keys. */
export function keysReply(note) {
  return note ? { note: String(note).slice(0, NOTE_MAX) } : {};
}

function timingSafeEqualHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, bytes) {
  // WebCrypto : présent sous Node 18.17+, Deno, Bun et les runtimes « edge ».
  const subtle = (globalThis.crypto ?? (await import("node:crypto")).webcrypto).subtle;
  const key = await subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const out = new Uint8Array(await subtle.sign("HMAC", key, bytes));
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The value of `X-Technas-Signature` for this body (for your tests). */
export async function signKeys(body, webhookSecret, timestamp = Math.floor(Date.now() / 1000)) {
  const raw = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);
  const head = new TextEncoder().encode(`${timestamp}.`);
  const signed = new Uint8Array(head.length + raw.length);
  signed.set(head);
  signed.set(raw, head.length);
  return `t=${timestamp},s=${await hmacHex(webhookSecret, signed)}`;
}

/**
 * @param {{ call: Function, lineId: (id: unknown) => string, webhookSecret: () => string, TechnasError: any }} deps
 */
export function createCalls({ call, lineId, webhookSecret, TechnasError }) {
  const refuse = (message) => new TechnasError("invalid_request", message);
  const path = (phoneNumberId) => `/v1/whatsapp/lines/${lineId(phoneNumberId)}/calls`;

  function keypadOf(keypad) {
    if (keypad === null || typeof keypad !== "object" || typeof keypad.tellVoice !== "boolean" || !Array.isArray(keypad.accept)) {
      throw refuse("keypad comes from Keypad.toVoice(), Keypad.toVoiceAndApp(url) or Keypad.toApp(url)");
    }
    const accept = [];
    for (const key of keypad.accept) {
      // La valeur refusée n'est jamais citée : rien de ce qui se compose sur un pavé ne finit dans un message.
      if (!KEYS.has(key)) throw refuse("keypad.accept holds keys only: Key.ZERO to Key.NINE, Key.STAR, Key.HASH");
      if (!accept.includes(key)) accept.push(key);
    }
    if (accept.length === 0) throw refuse("keypad.accept is empty: leave it out to keep the twelve keys");
    const url = keypad.deliverTo ?? null;
    if (url !== null && !(typeof url === "string" && url.startsWith("https://") && url.length <= 500 && !/[?#\s]/.test(url))) {
      throw refuse("keypad.deliverTo is an https:// address, without query string");
    }
    if (!keypad.tellVoice && url === null) {
      throw refuse("a keypad hidden from the voice and handed to nobody does nothing: give deliverTo");
    }
    return { tell_voice: keypad.tellVoice, accept, ...(url === null ? {} : { deliver_to: url }) };
  }

  function answering(d, phoneNumberId) {
    const id = String(d?.phone_number_id ?? phoneNumberId);
    if (!d?.configured) return { phoneNumberId: id, configured: false };
    const p = d.keypad;
    return {
      phoneNumberId: id,
      configured: true,
      instructions: d.instructions ?? null,
      greeting: d.greeting ?? null,
      voice: d.voice ?? null,
      // Une touche qu'une version plus récente du serveur ajouterait est laissée de côté, jamais une erreur.
      keypad: p && typeof p === "object"
        ? pad(p.tell_voice !== false, p.deliver_to ?? null, { accept: (p.accept ?? ALL_KEYS).filter((k) => KEYS.has(k)) })
        : null,
    };
  }

  return {
    /** What this number does with its calls. `configured: false`: nobody answers. */
    async get(phoneNumberId) {
      return answering(await call("GET", path(phoneNumberId)), phoneNumberId);
    },
    /** Makes a voice answer the calls of this number. Without `keypad`, keys are ignored. */
    async put(phoneNumberId, { instructions, greeting, voice, keypad } = {}) {
      const to = path(phoneNumberId);
      if (typeof instructions !== "string" || !instructions.trim() || instructions.length > INSTRUCTIONS_MAX) {
        throw refuse(`instructions is a text of 1 to ${INSTRUCTIONS_MAX} characters`);
      }
      const body = { instructions };
      if (greeting != null) {
        if (typeof greeting !== "string" || !greeting.trim() || greeting.length > GREETING_MAX) {
          throw refuse(`greeting is a text of 1 to ${GREETING_MAX} characters`);
        }
        body.greeting = greeting;
      }
      if (voice != null) body.voice = String(voice);
      if (keypad != null) body.keypad = keypadOf(keypad);
      return answering(await call("PUT", to, { body }), phoneNumberId);
    },
    /** Stops answering the calls of this number. TechnasError `not_found` if nothing was set. */
    async remove(phoneNumberId) {
      const d = await call("DELETE", path(phoneNumberId));
      return { phoneNumberId: String(d?.phone_number_id ?? phoneNumberId), configured: false };
    },
    /**
     * Reads what Technas sent to `deliverTo`: checks the signature on the RAW body, then returns the keys.
     * A wrong, missing or old signature throws TechnasError `invalid_signature`: answer 400 and do nothing.
     */
    async keysPressed(rawBody, signature, { toleranceSeconds = TOLERANCE_S, now } = {}) {
      const raw = typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
      const match = SIGNATURE_RE.exec(String(signature ?? "").trim());
      if (!match) throw new TechnasError("invalid_signature", "Signature missing or malformed");
      const current = now ?? Math.floor(Date.now() / 1000);
      if (Math.abs(current - Number(match[1])) > toleranceSeconds) throw new TechnasError("invalid_signature", "Signature too old");
      const expected = (await signKeys(rawBody, webhookSecret(), Number(match[1]))).split(",s=")[1];
      if (!timingSafeEqualHex(expected, match[2].toLowerCase())) throw new TechnasError("invalid_signature", "Signature does not match");
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
      if (data === null || typeof data !== "object" || data.type !== KEYS_EVENT || !Array.isArray(data.keys)) {
        throw refuse("this body is not a whatsapp.call.keys_pressed event");
      }
      const keys = Object.freeze(data.keys.filter((k) => KEYS.has(k)));
      const event = { callId: String(data.call_id ?? ""), phoneNumberId: String(data.phone_number_id ?? ""),
        reference: data.reference == null ? null : String(data.reference), keyCount: keys.length };
      // Non énumérables : ni console.log ni JSON.stringify ne montrent les touches (ce peut être un code).
      Object.defineProperty(event, "keys", { value: keys, enumerable: false });
      Object.defineProperty(event, "digits", { value: keys.join(""), enumerable: false });
      return Object.freeze(event);
    },
  };
}
