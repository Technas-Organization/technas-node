import type { TechnasAccounts } from "@technas/accounts";
import type { Pay } from "./pay.js";
import type { TechnasLlm } from "./llm.js";
import type { TechnasWhatsApp } from "./whatsapp.js";

export declare const VERSION: string;

export interface TechnasOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export interface Technas {
  /** Payments: mobile money and card. Created the first time you touch it. */
  readonly pay: Pay;
  /** Your app's users. Created the first time you touch it. */
  readonly accounts: TechnasAccounts;
  /** The conversation flows played on your WhatsApp numbers. Created the first time you touch it. */
  readonly whatsapp: TechnasWhatsApp;
  /** The Technas AI, paid with prepaid AI credits. Server side only. Created the first time you touch it. */
  readonly llm: TechnasLlm;
}

export declare function createTechnas(options?: TechnasOptions): Technas;
