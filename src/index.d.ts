import type { TechnasAccounts } from "@technas/accounts";
import type { Pay } from "./pay.js";
import type { TechnasLlm } from "./llm.js";
import type { TechnasSpeech } from "./speech.js";
import type { TechnasImages } from "./images.js";
import type { TechnasIdentity } from "./identity.js";
import type { TechnasSocial } from "./social.js";
import type { TechnasFunctions } from "./functions.js";
import type { TechnasWhatsApp } from "./whatsapp.js";
import type { TechnasPhone } from "./phone.js";

export declare const VERSION: string;
export { AudioFormat, ErrorCode, FinishReason, ImageProvider, Model, ResponseFormat, Role, Voice } from "./names.js";
export { Limit, LimitReached, Period } from "./limits.js";
export type { LimitCode, PeriodCode } from "./limits.js";
export type { ModelName, VoiceName } from "./names.js";

export interface TechnasOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** The `Model` of every `t.llm.chat` and `t.llm.stream` that names none. Left out: `Model.FAST`. */
  model?: import("./names.js").ModelName;
  /** For `speech.realtime()` before Node 22: the WebSocket class of the `ws` package. */
  WebSocket?: unknown;
}

export interface Technas {
  /** Payments: mobile money and card. Created the first time you touch it. */
  readonly pay: Pay;
  /** Your app's users. Created the first time you touch it. */
  readonly accounts: TechnasAccounts;
  /** The conversation flows played on your WhatsApp numbers. Created the first time you touch it. */
  readonly whatsapp: TechnasWhatsApp;
  /** The code of your WhatsApp bot, hosted by Technas (pilot). Server side only. Created the first time you touch it. */
  readonly functions: TechnasFunctions;
  /** The Technas AI, paid with prepaid AI credits. Server side only. Created the first time you touch it. */
  readonly llm: TechnasLlm;
  /** Speech-to-text, text-to-speech and voice-to-voice, paid with the same AI credits. Server side only. */
  readonly speech: TechnasSpeech;
  /** Images (FLUX on Technas' own graphics card), paid with the same AI credits. Server side only. */
  readonly images: TechnasImages;
  /** Technas Identity: is this name the one on the person's ID document? Paid in Technas credits. Server side only. */
  readonly identity: TechnasIdentity;
  /** A person's own Instagram account, read with their agreement. Server side only. */
  readonly social: TechnasSocial;
  /** The real phone numbers your bot answers calls on: `numbers.list()`. Server side only. */
  readonly phone: TechnasPhone;
}

export declare function createTechnas(options?: TechnasOptions): Technas;
