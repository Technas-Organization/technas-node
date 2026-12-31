export declare const Limit: {
  readonly MESSAGES_PER_PERSON_DAY: "messages_per_person_day";
  readonly TEAM_MESSAGES_PER_PERSON_DAY: "team_messages_per_person_day";
  readonly BURST_PER_PERSON: "burst_per_person";
  readonly MESSAGE_SIZE: "message_size";
  readonly HANDOFF_NOTICES_PER_HOUR: "handoff_notices_per_hour";
  readonly AI_TOKENS_PER_DAY: "ai_tokens_per_day";
  readonly AI_CREDITS: "ai_credits";
  readonly IMAGES_PER_DAY: "images_per_day";
  readonly IMAGES_CONCURRENT: "images_concurrent";
  readonly FUNCTION_CALLS_PER_DAY: "function_calls_per_day";
  readonly FUNCTION_CALLS_PER_MINUTE: "function_calls_per_minute";
  readonly FUNCTION_CONCURRENT_CALLS: "function_concurrent_calls";
  readonly PENDING_REMINDERS: "pending_reminders";
  readonly SCHEDULED_SENDS_PER_RUN: "scheduled_sends_per_run";
  readonly WEB_REQUESTS_PER_DAY: "web_requests_per_day";
  readonly WEB_REQUESTS_PER_MINUTE: "web_requests_per_minute";
  readonly WEB_REQUESTS_PER_VISITOR_MINUTE: "web_requests_per_visitor_minute";
  readonly API_REQUESTS_PER_MINUTE: "api_requests_per_minute";
  readonly SANDBOX_REQUESTS_PER_MINUTE: "sandbox_requests_per_minute";
  readonly SANDBOX_REQUESTS_PER_DAY: "sandbox_requests_per_day";
  readonly COLLECT_CAP_INDIVIDUAL: "collect_cap_individual";
  readonly ACCOUNT_MESSAGES_PER_DAY: "account_messages_per_day";
  readonly ACCOUNT_MESSAGES_PER_MONTH: "account_messages_per_month";
  readonly BOT_MESSAGES_PER_USER_DAY: "bot_messages_per_user_day";
  readonly BOT_MESSAGES_PER_USER_MONTH: "bot_messages_per_user_month";
  /** The turns a bot answers in ONE group of Technas Chat, whoever writes: 30 an hour. */
  readonly GROUP_TURNS_PER_HOUR: "group_turns_per_hour";
  /** The silent buttons ONE person taps in a group of Technas Chat: 60 an hour. */
  readonly GROUP_TAPS_PER_PERSON_HOUR: "group_taps_per_person_hour";
  /** All the silent buttons tapped in the groups of your account: 20,000 a day, fewer if the code of your bot is slow. */
  readonly GROUP_TAPS_PER_DAY: "group_taps_per_day";
};
export type LimitCode = (typeof Limit)[keyof typeof Limit];
export { LIMIT_CAPS, LIMIT_MESSAGE_LANGUAGES, LimitHit, LimitMessage, LimitNear, LimitScope, Limits, MAX_CALL_ALERTS, MAX_CALL_DURATION_MIN, MaxCallDuration, MessageDeLimite, PerBot, PerUser, Period, Periode, Portee, Usage } from "./bot.mjs";
export type { LimitScopeCode, PeriodCode } from "./bot.mjs";
import type { LimitMessage } from "./bot.mjs";
export { LimitReached } from "./whatsapp.js";

export declare class Threshold {
  readonly kind: "percent" | "messages";
  readonly value: number;
  static percent(n: number): Threshold;
  static pourcentage(n: number): Threshold;
  static messages(n: number): Threshold;
  toWire(): { pourcentage: number } | { messages: number };
  toApi(): { percent: number } | { messages: number };
  equals(other: unknown): boolean;
}
export declare const Seuil: typeof Threshold;
export declare const TopUpMethod: Readonly<{ CARD: "card"; MOBILE_MONEY: "mobile_money" }>;
export declare class AutoTopUp {
  constructor(o: { threshold: Threshold; amountEur: number; monthlyCapEur: number; method?: "card" | "mobile_money" });
  readonly threshold: Threshold; readonly amountEur: number; readonly monthlyCapEur: number; readonly method: "card" | "mobile_money";
  toApi(): object;
}
export declare class RechargeAuto extends AutoTopUp {
  constructor(o: { seuil: Threshold; montant: number; plafondParMois: number; moyen?: "card" | "mobile_money" });
}
export { Country, CountryCode, CountryMessage, MessageDePays, Pays, User } from "./bot.mjs";
import type { CountryCode, CountryMessage } from "./bot.mjs";
export declare class Allowed { constructor(...countries: CountryCode[]); readonly countries: string[]; }
export declare class Blocked { constructor(...countries: CountryCode[]); readonly countries: string[]; }
export declare class MaxPricePerMessage { constructor(options: { eur: number }); readonly eur: number; }
/** Refuses a CALL from every country whose minute costs more: `bot.countries(..., new MaxPricePerMinute({ eur: 0.08 }))`. */
export declare class MaxPricePerMinute { constructor(options: { eur: number }); readonly eur: number; }
export declare class Autorises extends Allowed {}
export declare class Interdits extends Blocked {}
export declare class PrixMaxParMessage extends MaxPricePerMessage { constructor(options: { euros: number }); }
export declare class PrixMaxParMinute extends MaxPricePerMinute { constructor(options: { euros: number }); }
export declare function countriesToWire(rules: Array<Allowed | Blocked | MaxPricePerMessage>, message?: LimitMessage | CountryMessage | null): Record<string, unknown>;
export declare const MAX_BURST_WAIT_S: number;
export declare class BurstGrouping { constructor(options?: { waitS?: number }); readonly waitS: number; toWire(): { attente_s: number }; }
export declare class Regroupement extends BurstGrouping { constructor(options?: { attenteS?: number }); }
