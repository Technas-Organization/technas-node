// `technas/whatsapp` : les parcours de conversation que votre app fait jouer sur ses numéros WhatsApp.
// Même secret que les paiements et les comptes. Aucune dépendance : le fetch de la plateforme.
//
//   import { createTechnasWhatsApp } from "technas/whatsapp";
//   const whatsapp = createTechnasWhatsApp();              // reads TECHNAS_SECRET
//   const { lines } = await whatsapp.lines.list();
//   const check = await whatsapp.flows.validate(flow);
//   if (check.valid) await whatsapp.flows.put(lines[0].phoneNumberId, flow);
//
// Un secret tps_test_ voit les numéros de test (plus le numéro pilote partagé de Technas), un
// secret tps_live_ ceux de production. Le parcours est du JSON à clés françaises : il part tel quel.
import { resolveSecret } from "./secret.js";
import { createCalls } from "./whatsapp-calls.js";

export { Key } from "./names.js";
export { ALL_KEYS, Keypad, SIGNATURE_HEADER, keysReply, signKeys } from "./whatsapp-calls.js";

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.3.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
// Un identifiant de numéro WhatsApp : des chiffres seulement. Le reste n'atteint jamais Technas.
const PHONE_NUMBER_ID_RE = /^[0-9]{5,30}$/;
const RETRYABLE = new Set(["rate_limited", "unavailable"]);

/**
 * An error returned by Technas, or caught before any call (`status` is then 0). Test `code`, not the message.
 * `defects` lists what is wrong with a flow (code `invalid_flow`); `errors` the refused fields (`invalid_request`).
 */
export class TechnasError extends Error {
  constructor(code, message, status = 0, errors = [], defects = []) {
    super(message);
    this.name = "TechnasError";
    this.code = code;
    this.status = status;
    this.errors = errors;
    this.defects = defects;
  }

  /** Does sending THE SAME call again make sense? */
  get retryable() {
    return RETRYABLE.has(this.code) || this.status >= 500;
  }
}

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Ne jamais citer la valeur reçue : elle finirait dans les journaux.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2], webhookSecret: match[3] };
}

function phoneNumberIdOf(id) {
  if (typeof id !== "string" || !PHONE_NUMBER_ID_RE.test(id)) {
    throw new TechnasError("not_found", "phoneNumberId is the WhatsApp phone number id: 5 to 30 digits, as a string");
  }
  return id;
}

function flowOf(flow) {
  if (flow === null || typeof flow !== "object" || Array.isArray(flow)) {
    throw new TechnasError("invalid_request", "flow is an object: { depart, mots?, etapes }");
  }
  return flow;
}

function stringList(value) {
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasWhatsApp(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // Le secret est lu au premier appel : importer sans variable d'environnement ne casse rien.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, { body } = {}) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new TechnasError(data?.code ?? (response.status >= 500 ? "unavailable" : "request_refused"),
        data?.message ?? `HTTP ${response.status}`, response.status, data?.errors ?? [], stringList(data?.defects));
    }
    return data;
  }

  const flowPath = (phoneNumberId) => `/v1/whatsapp/lines/${phoneNumberIdOf(phoneNumberId)}/flow`;

  return {
    /** True with a tps_test_ secret: test numbers, plus the shared Technas pilot number. */
    get testMode() {
      return secret().mode === "test";
    },

    lines: {
      /** Your app's WhatsApp numbers for this mode. In test, the pilot number comes with `pilotJoinCode`. */
      async list() {
        const d = await call("GET", "/v1/whatsapp/lines");
        return {
          lines: (d.lines ?? []).map((l) => ({ phoneNumberId: String(l.phone_number_id),
            displayNumber: l.display_number ?? null, pilot: Boolean(l.pilot) })),
          pilotJoinCode: d.pilot_join_code ?? null,
        };
      },
    },

    /** The voice that answers the WhatsApp calls of a number, and its keypad. */
    calls: createCalls({ call, lineId: phoneNumberIdOf, webhookSecret: () => secret().webhookSecret, TechnasError }),

    flows: {
      /** Checks a flow without storing anything. Never throws for a wrong flow: read `defects`. */
      async validate(flow) {
        const d = await call("POST", "/v1/whatsapp/flows/validate", { body: { flow: flowOf(flow) } });
        return { valid: Boolean(d.valid), defects: stringList(d.defects) };
      },
      /** The flow stored on this number, if any. */
      async get(phoneNumberId) {
        const d = await call("GET", flowPath(phoneNumberId));
        if (!d.configured) return { phoneNumberId: String(d.phone_number_id ?? phoneNumberId), configured: false };
        return { phoneNumberId: String(d.phone_number_id ?? phoneNumberId), configured: true,
          flow: d.flow, notUnderstood: d.not_understood ?? null };
      },
      /**
       * Stores this flow on the number, replacing the previous one. A wrong flow is refused whole:
       * TechnasError `invalid_flow` with `defects`. `notUnderstood`: the reply to a message the flow did not expect.
       */
      async put(phoneNumberId, flow, { notUnderstood } = {}) {
        const path = flowPath(phoneNumberId);
        const body = { flow: flowOf(flow) };
        if (notUnderstood != null) body.not_understood = notUnderstood;
        const d = await call("PUT", path, { body });
        return { phoneNumberId: String(d.phone_number_id ?? phoneNumberId), configured: true };
      },
      /** Removes the flow from the number. TechnasError `not_found` if none was stored. */
      async remove(phoneNumberId) {
        const d = await call("DELETE", flowPath(phoneNumberId));
        return { phoneNumberId: String(d.phone_number_id ?? phoneNumberId), configured: false };
      },
    },
  };
}
