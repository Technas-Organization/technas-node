// `technas/credits`: credits your bot sells and spends. See credits.mjs.
//
//   import { Credits, Free, Pack } from "technas/credits";
//   bot.credits(new Credits({ prices: { lesson: 5 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })], free: [Free.daily("lesson")] }));
//   const charge = ctx.credits.charge("lesson");      // in a handler, BEFORE the activity
//   if (!charge.ok) return charge.reply;

import type { AccountChange, AccountLink, BotError, Reply, Setting } from "./bot.mjs";
import type { Database } from "./db.mjs";

/** Where the balance lives in `ctx.profile`: "_cr". */
export declare const PROFILE_KEY: "_cr";
/** The setting that changes prices without deploying: "lesson=5 exam=60" ("pays=non": no country floor). */
export declare const PRICE_SETTING: "credits_prix";
/** The ids of the buttons this module offers (`message.choice`). */
export declare const BUY_CHOICE: "credits_buy";
export declare const BALANCE_CHOICE: "credits_balance";
export declare const MENU_CHOICE: "credits_menu";
/** Where the balance of a linked account lives in `ctx.db`: one document per account, `{ account, s, x }`. */
export declare const ACCOUNT_COLLECTION: "credits_accounts";
/** A channel that joins an account keeps its own balance that long (24 hours), in seconds. */
export declare const SHARE_AFTER_SECONDS: 86400;
/** Pouring the balance of a channel into its account is locked that long (`ctx.db.cache`), in seconds. */
export declare const POUR_LOCK_SECONDS: 60;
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
  /** Its prices in Technas Chat. */
  get money(): { cfa?: number; eur?: number };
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
  /**
   * One balance on every channel the person linked (`bot.linkAccounts()`), 24 hours after the link: true by default.
   * false: one balance per channel, as before 0.74.0.
   */
  shared?: boolean;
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
  readonly shared: boolean;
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

/**
 * A balance `AccountBalance` shares: `s` the credits, `x` the time of the last purchase (seconds), `k` the mark of the
 * channel (`[account, since]`). The keys `_r`, `_p` and `_h` live in memory only: `AccountBalance.stored(c)` removes them.
 */
export interface SharedBalance {
  s?: number;
  x?: number | null;
  k?: [account: string, since: number];
  [key: string]: unknown;
}

/** What `AccountBalance` reads of a turn: its database, its account, its person and its journal. A `Context` is one. */
export interface AccountBalanceContext {
  readonly db: Database;
  readonly account?: Pick<AccountLink, "available" | "id"> | null;
  readonly user?: { readonly phone?: string | null } | null;
  log?(...values: unknown[]): void;
}

/**
 * ONE balance for the channels a person linked (`bot.linkAccounts()`, `ctx.account`). `bot.credits` uses it by itself;
 * a bot that keeps its own balance uses it the same way (see credits.mjs). The shape is the one technas (Python) writes.
 */
export declare class AccountBalance {
  /** The key of the mark in a balance: "k". */
  static readonly MARK: "k";
  /** In memory only: what was read of the account, what is owed to it, what the channel still holds. */
  static readonly READ: "_r";
  static readonly OWED: "_p";
  static readonly HELD: "_h";
  /** `collection`: a collection of `ctx.db`, one document per account ("credits_accounts"). `after`: seconds a channel keeps its own balance (86400). */
  constructor(collection?: string, options?: { after?: number });
  readonly collection: string;
  readonly after: number;
  /** `c` without what lives in memory only: what to keep. */
  static stored<T extends SharedBalance>(c: T): Omit<T, "_r" | "_p" | "_h">;
  /** This channel joined `account` at `now` (seconds). True when the mark changed. */
  static mark(c: SharedBalance, account: string, now: number): boolean;
  /** This channel left `account` (or any account). True when a mark went. */
  static unmark(c: SharedBalance, account?: string | null): boolean;
  /** Bring the mark in line with `ctx.account` when it can be read. True when it changed (to keep). */
  static follow(ctx: Pick<AccountBalanceContext, "account">, c: SharedBalance, now: number): boolean;
  /** The account whose balance this channel shares, or null (not linked, or still in its first hours). */
  accountOf(c: SharedBalance, now: number): string | null;
  /** When the balance of this channel joins the account's (seconds), or null: not linked, or done. */
  sharedFrom(c: SharedBalance, now: number): number | null;
  /** The balance and the last purchase of the account, or null: the database does not answer. */
  read(ctx: AccountBalanceContext, account: string): Promise<{ balance: number; bought: number | null } | null>;
  /** Add `delta` credits (negative: a spend) to the account. False: nothing was written, keep it and try again. */
  add(ctx: AccountBalanceContext, account: string, delta: number, bought?: number | null): Promise<boolean>;
  /** Put the balance of the account in `c.s` when this channel shares it, pouring first what it holds. True when `c` is to be kept. */
  gather(ctx: AccountBalanceContext, c: SharedBalance, now: number): Promise<boolean>;
  /** Write to the account what changed since `gather`. Gives what the CHANNEL must keep as its balance. */
  settle(ctx: AccountBalanceContext, c: SharedBalance): Promise<number>;
}

/** `ctx.credits`: the credits of the person of this turn. Only `checkout` is awaited (and `sync` / `flush`, which the bot awaits for you). */
export declare class CreditsView {
  private constructor();
  /** The credits this person has now. */
  get balance(): number;
  /** True when this balance is the one of the person's linked account: the same on every linked channel. */
  get shared(): boolean;
  /** When the balance of this channel joins the account's (24 hours after the link), or null: not linked, or already shared. */
  get sharedFrom(): Date | null;
  /** In `bot.onAccountChange`: the 24 hours start when the channel joined, not at its next message. Optional, harmless twice. */
  accountChanged(change: Pick<AccountChange, "accountId" | "kind">): void;
  /**
   * Read the balance of the linked account, and pour into it what this channel holds. The bot awaits it before each
   * handler: call it only for a view built outside a bot. No database call while nothing is shared; never throws.
   * True when the balance of this turn is the account's.
   */
  sync(): Promise<boolean>;
  /**
   * Write to the linked account what this turn spent or earned. The bot awaits it after each handler. Never throws:
   * what could not be written waits in the profile. True when nothing is left waiting.
   */
  flush(): Promise<boolean>;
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
