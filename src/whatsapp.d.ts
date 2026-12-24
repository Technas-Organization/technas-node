export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

/** An error returned by Technas, or caught before any call (`status` is then 0). Test `code`. */
export declare class TechnasError extends Error {
  readonly code: "invalid_secret" | "invalid_api_key" | "missing_api_key" | "not_found" | "line_taken" | "too_large"
    | "invalid_flow" | "invalid_connector" | "invalid_request" | "rate_limited" | "unavailable" | "request_refused"
    | "insufficient_credits" | "ai_not_available" | "unknown_model" | (string & {});
  readonly status: number;
  /** The refused fields, on `invalid_request`. */
  readonly errors: Array<{ field: string; message: string }>;
  /** What is wrong with the flow (`invalid_flow`) or the connector configuration (`invalid_connector`). Empty otherwise. */
  readonly defects: string[];
  /** Does sending THE SAME call again make sense? */
  readonly retryable: boolean;
  constructor(code: string, message: string, status?: number, errors?: Array<{ field: string; message: string }>, defects?: string[]);
}

/**
 * A limit reached (see `technas/limits` and Console › Developers › Limits). Also a `TechnasError`.
 * `err instanceof LimitReached` is true for a `PayLimitReached` too.
 */
export declare class LimitReached extends TechnasError {
  /** A `Limit` code; a code this version does not know yet stays readable; null when the server named none. */
  readonly limit: import("./limits.js").LimitCode | (string & {}) | null;
  /** The limit itself (a number of requests, tokens, messages…), when known. */
  readonly value: number | null;
  readonly period: import("./limits.js").PeriodCode | (string & {}) | null;
  /** Seconds to wait before calling again, when Technas says it. */
  readonly retryAfter: number | null;
}

// ---- The flow: JSON with French keys, sent as written -------------------------------------------

/** Plain text. `{name}` inserts a value kept by `retenir` (and `{prenom}`, the person's first name). */
export interface TextAction {
  type: "texte";
  /** 4,096 characters at most. */
  texte: string;
}

export interface Choice {
  /** Letters, digits, `_ . -`, 64 at most. The key of the step's `suite`. */
  id: string;
  titre: string;
  /** With a description (or more than 3 choices), the choices show as a list instead of buttons. */
  description?: string;
}

/** A question with buttons (3 at most) or a list. */
export interface ChoiceAction {
  type: "choix";
  texte: string;
  choix: Choice[];
  /** The label of the button that opens the list. */
  bouton?: string;
}

export interface MediaAction {
  type: "media";
  genre: "image" | "document" | "video" | "audio" | "sticker";
  /** https:// only. */
  url: string;
  /** Not for an audio. 1,024 characters at most. */
  legende?: string;
}

/** A message with a button that opens a web page. */
export interface LinkAction {
  type: "lien";
  texte: string;
  bouton: string;
  /** https:// only. */
  url: string;
}

/** A message with a payment button. Technas creates the payment link itself: never put a `url` here. */
export interface PaymentAction {
  type: "paiement";
  texte: string;
  bouton: string;
  /** A positive integer, in the smallest unit of the currency. */
  montant: number;
  /** Three capital letters: XOF, EUR. */
  devise: string;
}

/** Hands the conversation to a person of your team. */
export interface HumanAction {
  type: "humain";
  texte?: string;
}

/**
 * The AI answers the person's LAST text message, from the information set for your app (console,
 * WhatsApp › AI). When it does not know, it hands over to a person. One per step. Reached by a button
 * (no typed question), it invites the person to ask. Without AI enabled or without credits, the
 * handoff message is sent: never silence.
 */
export interface AiAction {
  type: "ia";
  /** An extra instruction for this step, e.g. "Réponds en deux phrases." 500 characters at most. */
  consigne?: string;
  /**
   * The connectors this step may use, e.g. `["beautygo"]`: the AI then reads live data (services, prices,
   * free slots) and can send a booking link. Each must be linked to the number (`connectors.put`). 4 at most.
   */
  connecteurs?: string[];
  /** The question answered when the person arrives by a button, with nothing typed. 300 characters at most. */
  question?: string;
  /**
   * YOUR code answers instead of the AI: the name of a hosted function (`technas/functions`) that receives
   * the message and returns the actions to send. No model, no AI credit. See `replyWithFunction`.
   */
  fonction?: string;
  /** Hosted functions whose tools the AI may call here (seen by the model as `fn__<tool>`). See `aiWithFunctions`. */
  fonctions?: string[];
}

/** `{ type: "ia", fonction: name }` (a name, or the Bot object of `technas/bot`): your hosted code answers the person's message. No model, no AI credit. */
export declare function replyWithFunction(name: string | { readonly name: string }): AiAction;
/** `{ type: "ia", fonctions: [names] }`: the AI answers and may call the tools of these hosted functions. */
export declare function aiWithFunctions(...names: Array<string | { readonly name: string } | Array<string | { readonly name: string }>>): AiAction;

/** What a step of a WhatsApp flow does (`type`). */
export declare const ActionType: {
  readonly TEXT: "texte";
  /** Buttons or a list. */
  readonly CHOICE: "choix";
  readonly MEDIA: "media";
  readonly LINK: "lien";
  readonly PAYMENT: "paiement";
  /** A person of your team takes over. */
  readonly HUMAN: "humain";
  /** The Technas AI answers. */
  readonly AI: "ia";
};
export type ActionType = (typeof ActionType)[keyof typeof ActionType];

export type FlowAction = TextAction | ChoiceAction | MediaAction | LinkAction | PaymentAction | HumanAction | AiAction;

export interface FlowStep {
  /** What the bot sends, 5 at most. */
  actions: FlowAction[];
  /** Where to go after the answer: a choice `id`, or `"*"` for any typed text. */
  suite?: Record<string, string>;
  /** Goes on to this step right away, without waiting for an answer. Not with `suite`. */
  puis?: string;
  /** Keeps the answer under this name; `{name}` brings it back in later texts. Needs `suite`. */
  retenir?: string;
}

export interface Flow {
  /** The first step. */
  depart: string;
  /** A word that brings back to a step from anywhere, e.g. `{ menu: "accueil" }`. */
  mots?: Record<string, string>;
  /** 200 steps at most. A step with neither `suite` nor `puis` ends the conversation. */
  etapes: Record<string, FlowStep>;
}

// ---- Responses ----------------------------------------------------------------------------------

export interface WhatsAppLine {
  phoneNumberId: string;
  displayNumber: string | null;
  /** The shared Technas pilot number (test mode only): each app stores its own flow there. */
  pilot: boolean;
}

export interface WhatsAppLines {
  lines: WhatsAppLine[];
  /** In test mode: a tester sends `test <pilotJoinCode>` to the pilot number to reach YOUR flow (24 h). */
  pilotJoinCode: string | null;
}

export interface FlowCheck {
  valid: boolean;
  defects: string[];
}

/** A connector you can link to a number: what it does and the configuration it expects. */
export interface Connector {
  name: string;
  title: string | null;
  summary: string | null;
  /** `{ key: what it is }`: the configuration to pass to `connectors.put`. */
  fields: Record<string, string>;
  /** The configuration keys that are never read back. */
  secretFields: string[];
}

/** A connector linked to one number. Its secrets are never returned: `secretFields` names those set. */
export interface LineConnector {
  name: string;
  title: string | null;
  config: Record<string, unknown>;
  secretFields: string[];
  /** What the connector found when it was linked (BeautyGo: `nom`, `type`, `prestations`, `reservation_ouverte`). */
  preview: Record<string, unknown>;
  connectedAt: number | null;
  /** False only on the answer of `connectors.remove`. */
  connected: boolean;
}

export interface SalonFlowOptions {
  salonName?: string;
  /** The welcome text. */
  welcome?: string;
  /** The tone of the AI, 500 characters at most. */
  instruction?: string;
  /** The text sent when handing over to the team. */
  handoff?: string;
  /** The word that brings back to the welcome menu. `debut` by default (`menu` belongs to Technas on the pilot number). */
  homeWord?: string;
}

/** The ready-made salon flow, with no call. The number must have the `beautygo` connector linked. */
export declare function salonFlow(options?: SalonFlowOptions): Flow;

export type StoredFlow =
  | { phoneNumberId: string; configured: false }
  | { phoneNumberId: string; configured: true; flow: Flow; notUnderstood: string | null };

export interface TechnasWhatsAppOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

/** One of your numbers this person wrote to, and until when it may still write freely. */
export interface LineWindow {
  phoneNumberId: string;
  until: Date;
}

/**
 * Until when a free message may still go to a person (WhatsApp: 24 hours after their last message, less 15 minutes
 * Technas keeps). Outside it, only an approved template goes. Only a person who wrote to a number of THIS app has a
 * window: any other number reads as closed, the same answer.
 */
export interface ReplyWindow {
  open: boolean;
  /** When the window closes, null when it is closed. The latest of `lines`. */
  until: Date | null;
  /** Each of your numbers this person wrote to in the last 24 hours, the latest first. */
  lines: LineWindow[];
}

export interface TechnasWhatsApp {
  readonly testMode: boolean;
  /**
   * Until when a free message may still go to `number` ("+22890123456" or "22890123456"). The number travels in the
   * body, never in the address; a wrong one throws TechnasError `invalid_request` before any call.
   */
  replyWindow(number: string): Promise<ReplyWindow>;
  lines: {
    list(): Promise<WhatsAppLines>;
  };
  flows: {
    /** Never throws for a wrong flow: read `defects`. */
    validate(flow: Flow, phoneNumberId?: string): Promise<FlowCheck>;
    get(phoneNumberId: string): Promise<StoredFlow>;
    /** Throws TechnasError `invalid_flow` (with `defects`), `line_taken`, `too_large`, `not_found`. */
    put(phoneNumberId: string, flow: Flow, options?: { notUnderstood?: string }): Promise<{ phoneNumberId: string; configured: true }>;
    /** Throws TechnasError `not_found` if no flow was stored. */
    remove(phoneNumberId: string): Promise<{ phoneNumberId: string; configured: false }>;
  };
  connectors: {
    catalog(): Promise<Connector[]>;
    list(phoneNumberId: string): Promise<{ phoneNumberId: string; connectors: LineConnector[] }>;
    /** Throws TechnasError `invalid_connector` (with `defects`) for an unknown connector or a refused configuration. */
    put(phoneNumberId: string, name: string, config: Record<string, unknown>): Promise<LineConnector>;
    /** Throws TechnasError `not_found` if it was not linked. */
    remove(phoneNumberId: string, name: string): Promise<LineConnector>;
  };
  /** Links the `beautygo` connector with this public key (`bgo_pk_…`) and returns the salon flow. Stores no flow. */
  salonBot(phoneNumberId: string, beautygoKey: string, options?: SalonFlowOptions): Promise<Flow>;
}

export declare function createTechnasWhatsApp(options?: TechnasWhatsAppOptions): TechnasWhatsApp;
