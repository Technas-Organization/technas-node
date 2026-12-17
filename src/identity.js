// `technas/identity` : le nom écrit sur la pièce d'identité d'une personne, vérifié une seule fois.
// Même secret que les autres produits. Aucune dépendance.
//
//   import { createTechnasIdentity } from "technas/identity";
//   const identity = createTechnasIdentity();               // reads TECHNAS_SECRET
//   const v = await identity.start({ person: "wa:22890000000", declaredName: "Kossi Agbeko" });
//   sendToThePerson(v.url);                                 // un lien Technas : photo de la pièce, selfie en direct
//   const s = await identity.status({ person: "wa:22890000000" });
//   if (s.verified) console.log(s.name, s.since);           // le nom TEL QU'ÉCRIT SUR LA PIÈCE, et depuis quand
//
// Une vérification par personne et par app : une fois vérifiée, `start` la rend sans nouveau lien.
// La réponse ne porte jamais d'image, de numéro de pièce ni de date de naissance : Technas ne les garde pas.
// Côté serveur seulement. Clés de test seulement pour l'instant : une clé live reçoit `live_not_open`.
import { resolveSecret } from "./secret.js";
import { TechnasError } from "./whatsapp.js";

export { TechnasError };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.1.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const PERSON_RE = /^[\p{L}\p{N}_.:@+-]{1,128}$/u;
const START_KEYS = new Set(["person", "declaredName", "returnUrl", "country"]);

/** Where a verification stands. The values are the texts the server sends. */
export const IdentityState = Object.freeze({
  OPEN: "ouverte",
  IN_PROGRESS: "en_cours",
  VERIFIED: "verifiee",
  TO_REVIEW: "a_revoir",
  REJECTED: "refusee",
  EXPIRED: "expiree",
  CANCELED: "annulee",
  WITHDRAWN: "retiree",
});
const STATES = new Set(Object.values(IdentityState));

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Ne jamais citer la valeur reçue : elle finirait dans les journaux.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2] };
}

function refuse(field, message) {
  return new TechnasError("invalid_request", `${field}: ${message}`, 0, [{ field, message }]);
}

function checkedPerson(person) {
  if (typeof person !== "string" || !PERSON_RE.test(person)) throw refuse("person", "letters, digits and . : @ + - _ only, 1 to 128 characters");
  return person;
}

// Tout est vérifié ici, avant l'appel : une demande fausse ne coûte pas de réseau.
function checkedStart(request) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) {
    throw refuse("request", "is an object: { person, declaredName, returnUrl?, country? }");
  }
  for (const key of Object.keys(request)) if (!START_KEYS.has(key)) throw refuse(key, "unknown field");
  const { person, declaredName, returnUrl, country } = request;
  const body = { person: checkedPerson(person) };
  const name = typeof declaredName === "string" ? declaredName.trim() : "";
  if (name.length < 2 || name.length > 200) throw refuse("declaredName", "2 to 200 characters");
  body.declared_name = name;
  if (returnUrl !== undefined) {
    if (typeof returnUrl !== "string" || !returnUrl.startsWith("https://") || returnUrl.length > 500) {
      throw refuse("returnUrl", "an https:// address, 500 characters at most");
    }
    body.return_url = returnUrl;
  }
  if (country !== undefined) {
    if (typeof country !== "string" || !/^[A-Za-z]{2}$/.test(country)) throw refuse("country", "two letters, e.g. TG");
    body.country = country.toUpperCase();
  }
  return body;
}

const text = (v) => (typeof v === "string" && v ? v : null);
const date = (v) => {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

function readStatus(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  const doc = d.document && typeof d.document === "object" ? d.document : null;
  return {
    verified: d.verified === true,
    // Un état que ce paquet ne connaît pas encore se lit `null`, sans casser.
    state: STATES.has(d.state) ? d.state : null,
    verificationId: text(d.verification_id),
    name: text(d.name),
    since: date(d.since),
    document: doc ? { type: text(doc.type), country: text(doc.country) } : null,
    assurance: text(d.assurance),
  };
}

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasIdentity(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // Le secret est lu au premier appel : importer sans variable d'environnement ne casse rien.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, body) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new TechnasError(data?.code ?? (response.status >= 500 ? "unavailable" : "request_refused"),
        data?.message ?? `HTTP ${response.status}`, response.status, data?.errors ?? []);
    }
    return data;
  }

  return {
    /** True with a tps_test_ secret. */
    get testMode() {
      return secret().mode === "test";
    },

    /** Opens the verification of `person` (or returns the one that exists). Send `url` to the person. */
    async start(request) {
      const body = checkedStart(request);
      const d = await call("POST", "/v1/identity/verifications", body);
      return { ...readStatus(d), url: text(d?.url), expiresAt: date(d?.expires_at) };
    },

    /** Is the name of `person` verified, and since when. `verified` is false until then. */
    async status({ person } = {}) {
      const p = checkedPerson(person);
      return readStatus(await call("GET", `/v1/identity/status?person=${encodeURIComponent(p)}`));
    },
  };
}
