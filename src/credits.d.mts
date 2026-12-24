// `technas/credits`: credits your bot sells and spends. See credits.mjs.
//
//   import { Credits, Free, Pack } from "technas/credits";
//   bot.credits(new Credits({ prices: { lesson: 5 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })], free: [Free.daily("lesson")] }));
//   const charge = ctx.credits.charge("lesson");      // in a handler, BEFORE the activity
//   if (!charge.ok) return charge.reply;

import type { BotError, Reply, Setting } from "./bot.mjs";

/** Where the balance lives in `ctx.profile`: "_cr". */
export declare const PROFILE_KEY: "_cr";
/** The setting that changes prices without deploying: "lesson=5 exam=60" ("pays=non": no country floor). */
export declare const PRICE_SETTING: "credits_prix";
/** The ids of the buttons this module offers (`message.choice`). */
export declare const BUY_CHOICE: "credits_buy";
export declare const BALANCE_CHOICE: "credits_balance";
export declare const MENU_CHOICE: "credits_menu";
/** What one WhatsApp service message costs, in euros, by country. */
export declare const MESSAGE_PRICES: Readonly<Record<string, number>>;

/** A declaration that cannot work, or a wrong call. `code`: "invalid_credits". */
export declare class CreditsError extends BotError {
  constructor(message: string);
}

export type CreditsLanguage = "fr" | "en" | "es" | "de";
/** The currencies of a pack. */
export type PackCurrency = "XOF" | "XAF" | "EUR" | "XTR";

/** How often a free use comes back (UTC). */
export declare const Period: { readonly EVER: "ever"; readonly DAY: "day"; readonly MONTH: "month" };
export type Period = (typeof Period)[keyof typeof Period];

/** Free uses of an activity. */
export declare class Free {
  constructor(activity: string, options?: { period?: Period; per?: string | null; uses?: number });
  readonly activity: string;
  readonly period: Period;
  readonly per: string | null;
  readonly uses: number;
  /** Once for each person, for good. `per`: once per value of `charge(…, { key })`. */
  static once(activity: string, options?: { per?: string | null }): Free;
  /** The free trial: the first `uses` uses are free for each person, for good. */
  static first(activity: string, uses: number, options?: { per?: string | null }): Free;
  static daily(activity: string, options?: { uses?: number }): Free;
  static monthly(activity: string, options?: { uses?: number }): Free;
}

/** A pack of credits: `cfa` in the CFA franc zone (mobile money), `eur` elsewhere (card), `stars` on Telegram (Telegram Stars). One at least. */
export declare class Pack {
  constructor(credits: number, prices: { cfa?: number | null; eur?: number | null; stars?: number | null });
  readonly credits: number;
  readonly cfa: number | null;
  readonly eur: number | null;
  readonly stars: number | null;
  /** The id of its button: "credits_pack_100". */
  get id(): string;
  /** The price for a buyer in this country (two letters), or null: not sold there. */
  priceIn(country: string | String | null | undefined): { amount: number; currency: PackCurrency } | null;
  eurosIn(country: string | String | null | undefined): number | null;
}

export interface CreditsOptions {
  /** Credits per activity (a lower-case name): the floor of the price. */
  prices: Record<string, number>;
  packs?: readonly Pack[];
  free?: readonly Free[];
  /** The balance ends that many days after the last purchase: 365, 0 for never. */
  validityDays?: number;
  /** The WhatsApp bubbles an activity sends: its price is then raised in the person's country to cover them. */
  messages?: Record<string, number>;
  /** How an activity is said to the person. */
  names?: Record<string, string>;
  /** "fr" by default. */
  language?: CreditsLanguage;
  /** A raised price is rounded up to it: 5. */
  roundTo?: number;
  /** The name of the setting that changes the prices: "credits_prix". */
  priceSetting?: string;
}

/** The credits of a bot: `bot.credits(new Credits({ … }))`. */
export declare class Credits {
  constructor(options: CreditsOptions);
  readonly prices: Readonly<Record<string, number>>;
  readonly packs: readonly Pack[];
  readonly free: readonly Free[];
  readonly validityDays: number;
  readonly messages: Readonly<Record<string, number>>;
  readonly names: Readonly<Record<string, string>>;
  readonly language: CreditsLanguage;
  readonly roundTo: number;
  readonly priceSetting: string;
  /** The setting `bot.credits` declares. */
  settings(): Setting[];
}

/** Why a charge was accepted or not. */
export declare const Reason: {
  readonly PAID: "paid";
  readonly FREE: "free";
  readonly ZERO: "zero";
  readonly OFFERED: "offered";
  readonly INSUFFICIENT: "insufficient";
};
export type Reason = (typeof Reason)[keyof typeof Reason];

interface ChargeFields {
  readonly activity: string;
  /** What was taken (0 for a free use), or what the activity costs when `ok` is false. */
  readonly price: number;
  readonly reason: Reason;
  readonly balance: number;
  readonly reference: string;
  /** Give back what this charge took (once): the credits, or the free use. True if something came back. */
  refund(): boolean;
}

/** What `ctx.credits.charge` says. `ok`: the activity may start. Else `reply` is the answer to send. */
export type Charge = ChargeFields & ({ readonly ok: true; readonly reply: null } | { readonly ok: false; readonly reply: Reply });
export declare const Charge: { new (...given: never[]): Charge; readonly prototype: Charge };

export interface CheckoutOptions {
  /** `ctx.technas.pay`. */
  pay: { payments: { create(input: any): Promise<{ checkoutUrl?: string | null }> } };
  /** A `Customer` of `technas/pay`. */
  customer: object;
  /** Left out: "cr-<seconds>-<credits>-<8 random characters>", unique to this purchase. */
  reference?: string;
  language?: string;
  /** The other options go to `pay.payments.create` (`returnUrl`, `description`…). */
  [option: string]: unknown;
}

/** `ctx.credits`: the credits of the person of this turn. Only `checkout` is awaited. */
export declare class CreditsView {
  private constructor();
  /** The credits this person has now. */
  get balance(): number;
  /** When the balance ends, or null. */
  get expiresAt(): Date | null;
  /** The last movements, oldest first. */
  ledger(): Array<{ when: Date; credits: number; what: string; reference: string }>;
  /** The price of an activity for this person: the setting, raised in their country to cover its messages. */
  price(activity: string): number;
  /** BEFORE an activity: a free use if one is left, else the price taken now. */
  charge(activity: string, options?: { key?: unknown; offered?: boolean; language?: string }): Charge;
  /** How many free uses this person still has now. */
  freeLeft(activity: string, options?: { key?: unknown }): number;
  /** Credits your code offers, once per `reference`. True if added. */
  grant(credits: number, reason: string, reference: string): boolean;
  /** The packs sold to this person: on Telegram, those with a price in Stars (currency "XTR"), once the Stars of the bot are open. */
  packs(): Array<{ pack: Pack; amount: number; currency: PackCurrency }>;
  balanceText(options?: { language?: string }): string;
  /** The packs of this country, one button each (`message.choice` = `pack.id`). */
  packsReply(options?: { language?: string }): Reply;
  /** The pack a button named, if it is sold in this country. */
  packOf(choice: string | null | undefined): Pack | null;
  /** Ask Technas Pay for a payment link, and give the answer with it. Credited only by `settle`. On Telegram: the invoice in Stars, credited by itself; no options needed. */
  checkout(pack: Pack, options?: CheckoutOptions): Promise<Reply>;
  /** Payment links not paid yet, by reference. */
  pending(): Record<string, { credits: number; when: Date; amount: number; currency: PackCurrency }>;
  /** Credits the pack ONCE when the payment is completed, at the amount asked. The credits added, or null. */
  settle(reference: string, status: string, amount: number | string, currency?: string | { code: string } | null): number | null;
  paidText(credits: number, options?: { language?: string }): string;
}
