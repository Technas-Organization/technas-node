// `technas/sales`: take a payment in a bot, the same way on every channel. See sales.mjs.
//
//   import { Kind, Product } from "technas/sales";
//   bot.sell([new Product("exam", "Mock exam", { stars: 77 })], { support: "help@example.com", terms: "https://example.com/terms" });
//   return ctx.sales.request("exam").reply;          // in a handler

import type { BotError, Reply } from "./bot.mjs";

/** The currency of Telegram Stars. */
export declare const STARS: "XTR";
/** A sale declared or asked the wrong way. A refused payment is never an exception. `code`: "invalid_sale". */
export declare class SalesError extends BotError {
  constructor(message: string);
}

/** What is sold. It decides how a person may pay: say it truthfully. */
export declare const Kind: { readonly DIGITAL: "digital"; readonly OBJECT: "object"; readonly APPOINTMENT: "appointment" };
export type Kind = (typeof Kind)[keyof typeof Kind];
/** How the person pays. */
export declare const Method: { readonly TELEGRAM_STARS: "telegram_stars"; readonly TECHNAS_PAY: "technas_pay" };
export type Method = (typeof Method)[keyof typeof Method];
/** Why nothing can be paid here. */
export declare const RefusalReason: {
  readonly DIGITAL_NOT_ALLOWED: "digital_not_allowed";
  readonly STARS_OFF: "stars_off";
  readonly SHARED_BOT: "shared_bot";
  readonly NO_STAR_PRICE: "no_star_price";
  readonly NO_PAYMENT_PAGE: "no_payment_page";
  readonly UNKNOWN_PRODUCT: "unknown_product";
};
export type RefusalReason = (typeof RefusalReason)[keyof typeof RefusalReason];

/** One thing the bot sells. `kind`: Kind.DIGITAL by default. `stars`: its price in Telegram Stars, for a digital product only. */
export declare class Product {
  constructor(id: string, name: string, options?: { description?: string; kind?: Kind; stars?: number | null; photo?: string | null; cfa?: number | null; eur?: number | null });
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly kind: Kind;
  readonly stars: number | null;
  readonly photo: string | null;
  /** Its price in Technas Chat: mobile money (`cfa`), card (`eur`). The packs of `bot.credits` fill them by themselves. */
  readonly cfa: number | null;
  readonly eur: number | null;
  readonly inMoney: boolean;
}

export interface RequestOptions {
  /** For an object or an appointment: what `pay.payments.create({ … })` returned, or its `checkoutUrl`. */
  payment?: { checkoutUrl?: string | null } | string | null;
  /** What `sale.data` gives back once paid: JSON, 1,024 bytes at most. */
  data?: Record<string, unknown> | null;
  /** A sentence above, 1,000 characters at most. */
  text?: string | null;
  /** The button of Technas Pay, 20 characters at most. */
  button?: string | null;
  language?: string | null;
}

/** What `ctx.sales.request` answers. `reply` holds the payment, or a short sentence without any price. */
export type Request =
  | { readonly ok: true; readonly method: Method; readonly reason: null; readonly reply: Reply }
  | { readonly ok: false; readonly method: null; readonly reason: RefusalReason; readonly reply: Reply };

/** `ctx.sales`: what the person of this turn may buy, here. */
export declare class SalesView {
  private constructor();
  get channel(): "whatsapp" | "instagram" | "messenger" | "telegram" | "technas_chat";
  /** `true`: what this person buys in Technas Chat is a test, no money moves. Only your testers see it. */
  readonly test: boolean;
  /** How `product` is paid on this channel, or null: do not show its price here. */
  method(product: string | Product): Method | null;
  /** The products this person can pay for on this channel. */
  get products(): Product[];
  /** Ask the person to pay. Return `.reply`. */
  request(product: string | Product, options?: RequestOptions): Request;
}

/** A payment received (`bot.onPaid`) or given back (`bot.onRefunded`): in Telegram Stars, or in money in Technas Chat. `id` names it for ever. */
export declare class Sale {
  private constructor();
  readonly id: string;
  readonly product: string;
  readonly title: string;
  /** The price paid, in Stars. Never euros: 0 for a payment in money. */
  readonly stars: number;
  /** The price paid, as written, in `currency` ("XTR", "XOF", "XAF", "EUR"): "77", "500", "0.99". */
  readonly amount: string;
  readonly currency: string;
  readonly data: Record<string, unknown>;
  readonly paidAt: Date | null;
  readonly refundedAt: Date | null;
  readonly chargeId: string;
  /** True on the test servers of Telegram: these Stars cost nothing. */
  readonly test: boolean;
  readonly sender: string;
}

/** The table of the means: `{ method }` or `{ reason }`. */
export declare function choose(product: Product | null, channel: string, stars: string, page?: string | null, technasChat?: string): { method: Method | null; reason: RefusalReason | null };
