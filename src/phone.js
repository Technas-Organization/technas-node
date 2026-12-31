// `technas/phone` : the real phone numbers your bot answers, with your Technas secret.
//
//   import { createTechnas } from "technas";
//   const t = createTechnas();                              // reads TECHNAS_SECRET
//   const { numbers } = await t.phone.numbers.list();
//   for (const one of numbers) console.log(one.number, one.mode);     // +33189310788 shared
//
// A person dials the number, the bot picks up: the call reaches the same `bot.onCallStart`, `bot.onCallSpeech`,
// `bot.onCallKeys` and `bot.onCallEnd` as a WhatsApp call, and `call.channel === Channel.PHONE` says where it came
// from. Nothing is declared in the bot.
//
// Technas gives a number to an account for now: there is no call here to ask for one. An account without a number
// reads an empty list. Server side only. No dependency: the platform's fetch.
import { isLimit } from "./limits.js";
import { resolveSecret } from "./secret.js";
import { LimitReached, TechnasError } from "./whatsapp.js";

export { LimitReached, TechnasError };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.81.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;

/** Whose number it is: `number.mode === NumberMode.SHARED`. */
export const NumberMode = Object.freeze({
  /** A number Technas lends to your account: it stays with Technas. */
  SHARED: "shared",
  /** Your own number, brought to Technas. */
  OWN: "own",
});

/**
 * An error of `t.phone`, returned by Technas or caught before any call (`status` is then 0). Also a `TechnasError`:
 * test `code`, not the message (`not_found`, `invalid_secret`, `unavailable`…). `not_found` (404): phone numbers are
 * not open on this Technas yet. A limit reached is a `LimitReached`, as for every product.
 */
export class PhoneError extends TechnasError {
  constructor(code, message, status = 0, errors = []) {
    super(code, message, status, errors);
    this.name = "PhoneError";
  }
}

function errorOf(response, data) {
  if (isLimit(response.status, data)) {
    return new LimitReached(data?.code ?? "rate_limited", data?.message ?? `HTTP ${response.status}`, response.status, data,
      response.headers?.get?.("retry-after") ?? null);
  }
  if (typeof data?.code === "string") return new PhoneError(data.code, data.message ?? `HTTP ${response.status}`, response.status, data.errors ?? []);
  // A Technas that does not serve phone numbers yet answers a bare 404.
  if (response.status === 404) return new PhoneError("not_found", "phone numbers are not open on this Technas yet", 404);
  return new PhoneError(response.status >= 500 ? "unavailable" : "request_refused", `HTTP ${response.status}`, response.status);
}

/**
 * `t.phone`: `numbers.list()`. Created by `createTechnas().phone`, or on its own with the same options.
 *
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasPhone(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // The secret is read at the first call: importing without the environment variable breaks nothing.
  const secret = () => {
    if (parsed) return parsed;
    const match = SECRET_RE.exec(resolveSecret(options.secret) ?? "");
    // Never quote the value received: it would end up in logs.
    if (!match) throw new PhoneError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
    return (parsed = { mode: match[1], apiKey: match[2] });
  };
  const doFetch = (...args) => (options.fetch ?? fetch)(...args);

  async function call(method, path) {
    const { apiKey } = secret();
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method, headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}` },
      });
    } catch {
      throw new PhoneError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw errorOf(response, data);
    return data !== null && typeof data === "object" && !Array.isArray(data) ? data : {};
  }

  return {
    numbers: {
      /**
       * The phone numbers your bot answers: `{ numbers: [{ number: "+33189310788", mode: NumberMode.SHARED }] }`.
       * Empty when Technas has given none to this account. A mode this version does not know yet stays its text.
       */
      async list() {
        const d = await call("GET", "/v1/phone/numbers");
        return { numbers: (Array.isArray(d.numbers) ? d.numbers : []).filter((n) => n !== null && typeof n === "object")
          .map((n) => ({ number: String(n.number), mode: typeof n.mode === "string" && n.mode ? n.mode : NumberMode.SHARED })) };
      },
    },
  };
}
