import type { TechnasAccounts } from "@technas/accounts";
import type { Beautygo } from "./beautygo.js";
import type { Pay } from "./pay.js";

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
  /** BeautyGo behind your own screens. Created the first time you touch it. */
  readonly beautygo: Beautygo;
}

export declare function createTechnas(options?: TechnasOptions): Technas;
