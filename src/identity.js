// `technas/identity` : Technas Identity, is this name the one on the person's identity document? Asked once per person.
//
//   import { createTechnas } from "technas";
//   const t = createTechnas();                              // reads TECHNAS_SECRET
//   const v = await t.identity.start({ person: "wa:22890000000", declaredName: "Kossi Agbeko" });
//   sendToThePerson(v.url);                                 // a Technas link: document photo and live selfie, in the browser
//   const s = await t.identity.status({ person: "wa:22890000000" });
//   if (s.verified) console.log(s.name, s.since);           // the name AS WRITTEN ON THE DOCUMENT, and since when
//
// One verification per person and per app: once verified, `start` gives it again without a new link. The answer
// never carries an image, a document number or a birth date: Technas does not keep them. Paid in Technas credits, at
// the verdict the provider charges (an abandoned session costs nothing). The `identity` service is OFF by default:
// the Technas Console opens it per environment. Server side only.
//
// In a hosted bot, the same objects come from `ctx.identity` (technas/bot), for the person who wrote.
import { resolveSecret } from "./secret.js";
import { LimitReached, TechnasError, errorOf } from "./whatsapp.js";
import {
  IdentityDocument, IdentityError, IdentityNotAvailable, IdentityState, IdentityStatus, IdentityUnavailable, IdentityVerification,
  MAX_DECLARED_NAME, MemoryIdentity, NoCreditsForIdentity, PersonIdentity, identityPerson, identityStartBody,
} from "./bot.mjs";

export {
  IdentityDocument, IdentityError, IdentityNotAvailable, IdentityState, IdentityStatus, IdentityUnavailable, IdentityVerification,
  LimitReached, MAX_DECLARED_NAME, MemoryIdentity, NoCreditsForIdentity, PersonIdentity, TechnasError,
};

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.77.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const START_KEYS = new Set(["person", "declaredName", "returnUrl", "country"]);

function checkedStart(request) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) {
    throw new IdentityError("t.identity.start takes { person, declaredName, returnUrl?, country? }", "invalid_request");
  }
  const unknown = Object.keys(request).find((key) => !START_KEYS.has(key));
  if (unknown) throw new IdentityError(`${unknown}: unknown field (person, declaredName, returnUrl, country)`, "invalid_request");
  const { person, declaredName, returnUrl, country } = request;
  return { person: identityPerson(person), ...identityStartBody(declaredName, returnUrl, country) };
}

/**
 * `t.identity`: `start()` and `status()`, one verified name per person. Errors from Technas are `TechnasError`
 * (`identity_not_available`, `service_disabled`, `insufficient_credits`…), like every product; a request refused
 * before the network is an `IdentityError` (`invalid_request`).
 *
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasIdentity(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // The secret is read at the first call: importing without the environment variable breaks nothing.
  const secret = () => {
    if (parsed) return parsed;
    const match = SECRET_RE.exec(resolveSecret(options.secret) ?? "");
    if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
    return (parsed = { mode: match[1], apiKey: match[2] });
  };
  const doFetch = (...args) => (options.fetch ?? fetch)(...args);

  async function call(method, path, body) {
    const { apiKey } = secret();
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`,
                   ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw errorOf(response, data);
    return data ?? {};
  }

  return {
    /**
     * Opens the verification of `person` (or gives the one that exists). Send `url` to the person.
     * `person`: YOUR identifier for the person (letters, digits and . : @ + - _, 128 at most). `declaredName`: the full
     * name the person says is on the document; the name kept is the one READ on the document. `returnUrl`: where to
     * send the person afterwards (https:// only). `country`: the issuing country, two letters, when you know it.
     */
    async start(request) {
      return IdentityVerification.parse(await call("POST", "/v1/identity/verifications", checkedStart(request)));
    },
    /** Is the name of `person` verified, and since when. `verified` is false until then. */
    async status({ person } = {}) {
      return IdentityStatus.parse(await call("GET", `/v1/identity/status?person=${encodeURIComponent(identityPerson(person))}`));
    },
  };
}
