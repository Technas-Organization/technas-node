export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

/** An error returned by Technas, or caught before any call (`status` is then 0). Test `code`. */
export declare class TechnasError extends Error {
  readonly code: "invalid_secret" | "invalid_api_key" | "missing_api_key" | "not_found" | "line_taken" | "too_large"
    | "invalid_flow" | "invalid_request" | "rate_limited" | "unavailable" | "request_refused"
    | "insufficient_credits" | "ai_not_available" | "unknown_model" | (string & {});
  readonly status: number;
  /** The refused fields, on `invalid_request`. */
  readonly errors: Array<{ field: string; message: string }>;
  /** What is wrong with the flow, on `invalid_flow` (422). Empty otherwise. */
  readonly defects: string[];
  /** Does sending THE SAME call again make sense? */
  readonly retryable: boolean;
  constructor(code: string, message: string, status?: number, errors?: Array<{ field: string; message: string }>, defects?: string[]);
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
  genre: "image" | "document" | "video" | "audio";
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
}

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

export type StoredFlow =
  | { phoneNumberId: string; configured: false }
  | { phoneNumberId: string; configured: true; flow: Flow; notUnderstood: string | null };

// ---- Calls --------------------------------------------------------------------------------------

import type { KeyName, VoiceName } from "./names.js";
export { Key } from "./names.js";
export type { KeyName } from "./names.js";

/** The twelve keys, in the order of a keypad. */
export declare const ALL_KEYS: readonly KeyName[];
/** `X-Technas-Signature`: the header that signs what Technas sends to `deliverTo`. */
export declare const SIGNATURE_HEADER: string;

/** What happens to the keys a caller presses during a call. Build it with `Keypad`. */
export interface KeypadSetting {
  /** The voice learns the keys and answers them. */
  readonly tellVoice: boolean;
  /** Your HTTPS address that receives the keys, or null. */
  readonly deliverTo: string | null;
  /** The keys you keep. The others are ignored. */
  readonly accept: readonly KeyName[];
}

/** The three choices. `accept` keeps some keys only (the twelve by default). */
export declare const Keypad: {
  /** Say the keys to the voice: it answers them, following `instructions`. */
  toVoice(options?: { accept?: readonly KeyName[] }): KeypadSetting;
  /** Hand the keys to your server, and say them to the voice with what your server answered. */
  toVoiceAndApp(deliverTo: string, options?: { accept?: readonly KeyName[] }): KeypadSetting;
  /** Hand the keys to your server and hide them from the voice: the choice for a code. */
  toApp(deliverTo: string, options?: { accept?: readonly KeyName[] }): KeypadSetting;
};

export type CallAnswering =
  | { phoneNumberId: string; configured: false }
  | { phoneNumberId: string; configured: true; instructions: string | null; greeting: string | null;
      voice: string | null; keypad: KeypadSetting | null };

/** The keys a caller pressed in one go. `keys` and `digits` are hidden from `console.log` and `JSON.stringify`. */
export interface KeysPressed {
  readonly callId: string;
  readonly phoneNumberId: string;
  /** Your own reference for this call, when you gave one. */
  readonly reference: string | null;
  readonly keyCount: number;
  /** In the order pressed. Do not log them: they can be a code. */
  readonly keys: readonly KeyName[];
  /** The keys as one string: `"42#"`. */
  readonly digits: string;
}

/** The JSON body your route answers with (status 200). `note` (2,000 characters at most) is ignored with `Keypad.toApp`. */
export declare function keysReply(note?: string | null): { note?: string };
/** The value of `X-Technas-Signature` for this body (for your tests). */
export declare function signKeys(body: string | Uint8Array, webhookSecret: string, timestamp?: number): Promise<string>;

export interface TechnasWhatsAppOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export interface TechnasWhatsApp {
  readonly testMode: boolean;
  lines: {
    list(): Promise<WhatsAppLines>;
  };
  calls: {
    get(phoneNumberId: string): Promise<CallAnswering>;
    /** Throws TechnasError `invalid_request` before any call, `calls_not_available` (404) while calls are not open on the number. */
    put(phoneNumberId: string, answering: { instructions: string; greeting?: string; voice?: VoiceName; keypad?: KeypadSetting }): Promise<CallAnswering>;
    /** Throws TechnasError `not_found` if nothing was set. */
    remove(phoneNumberId: string): Promise<{ phoneNumberId: string; configured: false }>;
    /** Checks `X-Technas-Signature` on the RAW body. Throws TechnasError `invalid_signature`. */
    keysPressed(rawBody: string | Uint8Array, signature: string | null | undefined,
      options?: { toleranceSeconds?: number; now?: number }): Promise<KeysPressed>;
  };
  flows: {
    /** Never throws for a wrong flow: read `defects`. */
    validate(flow: Flow): Promise<FlowCheck>;
    get(phoneNumberId: string): Promise<StoredFlow>;
    /** Throws TechnasError `invalid_flow` (with `defects`), `line_taken`, `too_large`, `not_found`. */
    put(phoneNumberId: string, flow: Flow, options?: { notUnderstood?: string }): Promise<{ phoneNumberId: string; configured: true }>;
    /** Throws TechnasError `not_found` if no flow was stored. */
    remove(phoneNumberId: string): Promise<{ phoneNumberId: string; configured: false }>;
  };
}

export declare function createTechnasWhatsApp(options?: TechnasWhatsAppOptions): TechnasWhatsApp;
