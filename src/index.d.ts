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
  /** This month's usage of your project against your plan. The secret decides the project. */
  readonly usage: Usage;
}

export declare function createTechnas(options?: TechnasOptions): Technas;

export interface UsageMetric { used: number; limit: number | null; percent: number | null; warning: boolean; exceeded: boolean }
export interface UsageReport {
  /** "2026-12": a calendar month in Europe/Paris. */
  month: string; timezone: string; plan: string | null;
  /** When false (the default), limits are only counted: nothing is refused. */
  blocking: boolean;
  apiCalls: UsageMetric; bookingsCreated: UsageMetric; apiCallsByFamily: Record<string, number>;
}
export interface Usage { get(input?: { month?: string }): Promise<UsageReport> }
