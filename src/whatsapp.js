// `technas/whatsapp` : les parcours de conversation que votre app fait jouer sur ses numéros WhatsApp.
// Même secret que les paiements et les comptes. Aucune dépendance : le fetch de la plateforme.
//
//   import { createTechnasWhatsApp } from "technas/whatsapp";
//   const whatsapp = createTechnasWhatsApp();              // reads TECHNAS_SECRET
//   const { lines } = await whatsapp.lines.list();
//   const check = await whatsapp.flows.validate(flow);
//   if (check.valid) await whatsapp.flows.put(lines[0].phoneNumberId, flow);
//   const salon = await whatsapp.salonBot(lines[0].phoneNumberId, process.env.BEAUTYGO_KEY);   // bot de salon tout prêt
//
// Un secret tps_test_ voit les numéros de test (plus le numéro pilote partagé de Technas), un
// secret tps_live_ ceux de production. Le parcours est du JSON à clés françaises : il part tel quel.
import { fill, isLimit } from "./limits.js";
import { resolveSecret } from "./secret.js";

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.5.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
// Un identifiant de numéro WhatsApp : des chiffres seulement. Le reste n'atteint jamais Technas.
const PHONE_NUMBER_ID_RE = /^[0-9]{5,30}$/;
// Le numéro d'une personne, international, avec ou sans son + : 5 à 30 chiffres. Il voyage dans le corps, jamais dans l'adresse.
const WA_NUMBER_RE = /^\+?[0-9]{5,30}$/;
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

/**
 * A limit reached (see `technas/limits`): `limit` (a `Limit` code, or null when the server named none), `value`,
 * `period` (a `Period`), `retryAfter` (seconds, or null). Also a `TechnasError`.
 */
export class LimitReached extends TechnasError {
  constructor(code, message, status = 429, data = null, retryAfter = null) {
    super(code, message, status, data?.errors ?? []);
    this.name = "LimitReached";
    fill(this, data, retryAfter);
  }

  static [Symbol.hasInstance](error) {
    return error != null && error.isLimitReached === true;
  }
}

/** @internal The error of a refused HTTP call: `LimitReached` for a limit, `TechnasError` otherwise. */
export function errorOf(response, data) {
  if (isLimit(response.status, data)) {
    return new LimitReached(data?.code ?? "rate_limited", data?.message ?? `HTTP ${response.status}`, response.status, data,
      response.headers?.get?.("retry-after") ?? null);
  }
  return new TechnasError(data?.code ?? (response.status >= 500 ? "unavailable" : "request_refused"),
    data?.message ?? `HTTP ${response.status}`, response.status, data?.errors ?? [], stringList(data?.defects));
}

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Ne jamais citer la valeur reçue : elle finirait dans les journaux.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2] };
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

const CONNECTOR_RE = /^[a-z][a-z0-9_]{1,39}$/;

function connectorNameOf(name) {
  if (typeof name !== "string" || !CONNECTOR_RE.test(name)) {
    throw new TechnasError("not_found", "a connector name is lowercase letters, digits and underscores");
  }
  return name;
}

function lineConnector(d) {
  return { name: String(d.name), title: d.title ?? null, config: d.config ?? {}, secretFields: stringList(d.secret_fields),
    preview: d.preview ?? {}, connectedAt: d.connected_at ?? null, connected: d.connected !== false };
}

/**
 * A complete flow for a beauty salon whose number has the `beautygo` connector linked: welcome
 * menu, services and prices, free slots, the booking link (it opens the booking in BeautyGo), and a
 * hand-off to a person. A plain object: change the texts, add steps, then `flows.put` it. No call.
 * On the shared pilot number `menu` belongs to Technas, hence `debut` by default.
 *
 * @param {{ salonName?: string, welcome?: string, instruction?: string, handoff?: string, homeWord?: string }} [options]
 */
export function salonFlow({ salonName, welcome, instruction, handoff, homeWord = "debut" } = {}) {
  const name = (salonName ?? "").trim();
  const chez = name ? ` chez ${name}` : "";
  const consigne = instruction || "Tu accueilles les clientes d'un salon de beauté. Présente les soins et leurs prix, "
    + "propose des créneaux libres, puis envoie le lien de réservation. Ne dis jamais qu'un rendez-vous est pris : il "
    + "l'est une fois confirmé dans BeautyGo. Reste chaleureuse et brève.";
  const assistant = { type: "ia", connecteurs: ["beautygo"], consigne };
  return {
    depart: "assistant",
    mots: { [homeWord]: "accueil", bonjour: "accueil", bonsoir: "accueil", salut: "accueil", hello: "accueil",
      conseiller: "humain" },
    etapes: {
      accueil: {
        actions: [{ type: "choix",
          texte: welcome || `Bonjour {prenom} 👋 Bienvenue${chez}. Je vous présente nos soins et leurs prix, je vous `
            + "propose un créneau et je vous envoie le lien pour réserver. Écrivez votre question, ou choisissez :",
          choix: [{ id: "soins", titre: "Soins et prix" }, { id: "rdv", titre: "Prendre rendez-vous" },
            { id: "humain", titre: "Parler à quelqu'un" }] }],
        suite: { soins: "soins", rdv: "rdv", humain: "humain", "*": "assistant" },
      },
      soins: { actions: [{ ...assistant, question: "Quels sont vos soins et vos prix ?" }], suite: { "*": "assistant" } },
      rdv: { actions: [{ type: "texte", texte: "Avec plaisir. Pour quel soin, et quel jour vous arrangerait ? "
        + "Je regarde les créneaux libres." }], suite: { "*": "assistant" } },
      assistant: { actions: [{ ...assistant }], suite: { "*": "assistant" } },
      humain: { actions: [{ type: "humain",
        texte: handoff || "Je préviens l'équipe : quelqu'un vous répond ici dès que possible." }] },
    },
  };
}

/**
 * The action to put in a step so that YOUR hosted code answers the person's message:
 * `{ type: "ia", fonction: name }`. The function (see `technas/functions`) receives a `whatsapp.message`
 * event and returns the actions to send. No model is called, no AI credit is spent.
 */
export function replyWithFunction(name) {
  return { type: "ia", fonction: functionName(name) };
}

// A name, or a Bot object of `technas/bot` (anything with a `name`).
function functionName(value) {
  return value !== null && typeof value === "object" && typeof value.name === "string" ? value.name : value;
}

/**
 * The action to put in a step so that the AI answers and may call the tools of your hosted functions:
 * `{ type: "ia", fonctions: [names] }`. Each tool reaches your code as a `connector.tool` event.
 */
export function aiWithFunctions(...names) {
  return { type: "ia", fonctions: names.flat().map(functionName) };
}

// Une date de la réponse en Date : des secondes depuis 1970, ou "2026-12-16T10:00:00Z" comme l'écrit le serveur. null sinon.
function momentOf(value) {
  const epoch = typeof value === "number" ? value
    : typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) ? Date.parse(value) / 1000 : NaN;
  return Number.isFinite(epoch) && epoch > 0 ? new Date(epoch * 1000) : null;
}

/** The answer of `replyWindow`: `{ open, until, lines }`. */
function replyWindowOf(d) {
  const until = momentOf(d?.until_ts);
  const lines = (Array.isArray(d?.lines) ? d.lines : []).flatMap((line) => {
    const when = line !== null && typeof line === "object" ? momentOf(line.until) : null;
    return when ? [{ phoneNumberId: String(line.phone_number_id ?? ""), until: when }] : [];
  });
  return { open: Boolean(d?.open) && until !== null, until, lines };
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
      throw errorOf(response, data);
    }
    return data;
  }

  const flowPath = (phoneNumberId) => `/v1/whatsapp/lines/${phoneNumberIdOf(phoneNumberId)}/flow`;
  const connectorsPath = (phoneNumberId, name) => `/v1/whatsapp/lines/${phoneNumberIdOf(phoneNumberId)}/connectors`
    + (name === undefined ? "" : `/${connectorNameOf(name)}`);

  const connectors = {
    /** The connectors you can link, and the configuration each one expects. */
    async catalog() {
      const d = await call("GET", "/v1/whatsapp/connectors");
      return (d.connectors ?? []).map((c) => ({ name: String(c.name), title: c.title ?? null,
        summary: c.summary ?? null, fields: c.fields ?? {}, secretFields: stringList(c.secret_fields) }));
    },
    /** The connectors linked to this number. Secret fields never come back: `secretFields` names those set. */
    async list(phoneNumberId) {
      const d = await call("GET", connectorsPath(phoneNumberId));
      return { phoneNumberId: String(d.phone_number_id ?? phoneNumberId), connectors: (d.connectors ?? []).map(lineConnector) };
    },
    /**
     * Links a connector to this number, replacing its previous configuration. The configuration is
     * checked at once: a wrong one throws TechnasError `invalid_connector` with `defects`.
     */
    async put(phoneNumberId, name, config) {
      const path = connectorsPath(phoneNumberId, name);
      if (config === null || typeof config !== "object" || Array.isArray(config)) {
        throw new TechnasError("invalid_request", "config is an object, e.g. { cle: \"bgo_pk_…\" }");
      }
      return lineConnector(await call("PUT", path, { body: { config } }));
    },
    /** Unlinks a connector from this number. TechnasError `not_found` if it was not linked. */
    async remove(phoneNumberId, name) {
      return lineConnector(await call("DELETE", connectorsPath(phoneNumberId, name)));
    },
  };

  return {
    connectors,

    /**
     * A ready-made salon bot from a BeautyGo public key (`bgo_pk_…`): links the `beautygo` connector to
     * the number (a wrong key throws `invalid_connector`), then returns `salonFlow` with the salon's
     * name as BeautyGo gives it. Nothing is stored on the number yet: edit the flow, then `flows.put`.
     */
    async salonBot(phoneNumberId, beautygoKey, options = {}) {
      const linked = await connectors.put(phoneNumberId, "beautygo", { cle: beautygoKey });
      const name = options.salonName ?? linked.preview?.nom;
      return salonFlow({ ...options, salonName: typeof name === "string" ? name : undefined });
    },

    /**
     * Until when a free message may still go to `number` ("+22890123456" or "22890123456"): WhatsApp lets one go for
     * 24 hours after the person's last message, and Technas keeps 15 minutes of margin. Past it, only an approved
     * template goes. Gives `{ open, until, lines }`: `until` a Date (null when closed), `lines` the numbers of your app
     * this person wrote to, each `{ phoneNumberId, until }`. Only a person who wrote to a number of THIS app has a window:
     * any other number reads as closed, the same answer. The number travels in the body, never in the address; a wrong
     * one throws TechnasError `invalid_request` before any call.
     */
    async replyWindow(number) {
      const to = typeof number === "string" ? number.replace(/ /g, "") : "";
      // Ne jamais citer le numéro reçu : il finirait dans les journaux.
      if (!WA_NUMBER_RE.test(to)) {
        throw new TechnasError("invalid_request", "number is an international number of 5 to 30 digits, with or without its +, e.g. \"+22890123456\"");
      }
      return replyWindowOf(await call("POST", "/v1/whatsapp/reply-window", { body: { to } }));
    },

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

    flows: {
      /** Checks a flow without storing anything. Never throws for a wrong flow: read `defects`. */
      async validate(flow, phoneNumberId) {
        const body = { flow: flowOf(flow) };
        // Avec le numéro, le parcours est aussi vérifié contre les connecteurs reliés à CE numéro.
        if (phoneNumberId !== undefined) body.phone_number_id = phoneNumberIdOf(phoneNumberId);
        const d = await call("POST", "/v1/whatsapp/flows/validate", { body });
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

/** What a step of a WhatsApp flow does (`type`). */
export const ActionType = Object.freeze({
  TEXT: "texte",
  /** Buttons or a list. */
  CHOICE: "choix",
  MEDIA: "media",
  LINK: "lien",
  PAYMENT: "paiement",
  /** A person of your team takes over. */
  HUMAN: "humain",
  /** The Technas AI answers. */
  AI: "ia",
});
