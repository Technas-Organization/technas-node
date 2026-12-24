import type { AskForPaymentInput, createTechnasPay } from "@technas/pay";

export * from "@technas/pay";
import { TechnasPayError } from "@technas/pay";

/** A limit reached on a payment call (see `technas/limits`). Also a `TechnasPayError`; `instanceof LimitReached` is true. */
export declare class PayLimitReached extends TechnasPayError {
  readonly limit: import("./limits.js").LimitCode | (string & {}) | null;
  readonly value: number | null;
  readonly period: import("./limits.js").PeriodCode | (string & {}) | null;
  readonly retryAfter: number | null;
}

type Client = ReturnType<typeof createTechnasPay>;

/** Where a payment stands (`payment.status`). */
export declare const PaymentStatus: {
  readonly CREATING: "creating";
  /** The person has not paid yet. */
  readonly PENDING: "pending";
  /** Paid: deliver. */
  readonly COMPLETED: "completed";
  readonly FAILED: "failed";
  /** Another amount was received: do not deliver. */
  readonly AMOUNT_MISMATCH: "amount_mismatch";
  readonly EXPIRED: "expired";
};
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

/**
 * How the customer pays: `PaymentMethod.MOBILE_MONEY` (the default) or `PaymentMethod.CARD`.
 * Each constant is the value of the `method` option of `payments.create`.
 */
export declare const PaymentMethod: {
  /** Mobile money: the default. The amount is a whole number. */
  readonly MOBILE_MONEY: "mobile_money";
  /** A bank card: the currency is always written. */
  readonly CARD: "card";
  /** The same as `MOBILE_MONEY`, the name of before 0.59.0. */
  readonly MobileMoney: "mobile_money";
  /** The same as `CARD`, the name of before 0.59.0. */
  readonly Card: "card";
};
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/**
 * A currency the payment service knows: `Currency.XOF`, `Currency.XAF`, `Currency.EUR`…
 * The list is closed: a currency is one of these constants, never a string you build.
 */
export declare class Currency<Code extends string = string, Decimals extends 0 | 2 | 3 = 0 | 2 | 3> {
  private constructor();
  /** The ISO 4217 code, as the payment service reads it. */
  readonly code: Code;
  /** How many decimals an amount may have in this currency: 0 (a whole number), 2 or 3. By mobile money an amount is always a whole number. */
  readonly decimals: Decimals;
  /** What a person reads after an amount: "FCFA" for the two CFA francs, the code for every other currency. */
  readonly label: Code extends "XOF" | "XAF" ? "FCFA" : Code;
  /** The code. */
  toString(): Code;
  toJSON(): Code;

  /** The CFA franc of West Africa (BJ, BF, CI, GW, ML, NE, SN, TG). A whole number. */
  static readonly XOF: Currency<"XOF", 0>;
  /** The CFA franc of Central Africa (CM, CF, CG, GA, GQ, TD). A whole number, the same amount as in XOF. */
  static readonly XAF: Currency<"XAF", 0>;
  static readonly GHS: Currency<"GHS", 2>;
  static readonly NGN: Currency<"NGN", 2>;
  static readonly KES: Currency<"KES", 2>;
  static readonly GNF: Currency<"GNF", 0>;
  static readonly CDF: Currency<"CDF", 2>;
  static readonly RWF: Currency<"RWF", 0>;
  static readonly UGX: Currency<"UGX", 0>;
  static readonly TZS: Currency<"TZS", 2>;
  static readonly ZMW: Currency<"ZMW", 2>;
  static readonly MWK: Currency<"MWK", 2>;
  static readonly MZN: Currency<"MZN", 2>;
  static readonly SLE: Currency<"SLE", 2>;
  static readonly BIF: Currency<"BIF", 0>;
  static readonly CLP: Currency<"CLP", 0>;
  static readonly DJF: Currency<"DJF", 0>;
  static readonly JPY: Currency<"JPY", 0>;
  static readonly KMF: Currency<"KMF", 0>;
  static readonly KRW: Currency<"KRW", 0>;
  static readonly MGA: Currency<"MGA", 0>;
  static readonly PYG: Currency<"PYG", 0>;
  static readonly VND: Currency<"VND", 0>;
  static readonly VUV: Currency<"VUV", 0>;
  static readonly XPF: Currency<"XPF", 0>;
  static readonly BHD: Currency<"BHD", 3>;
  static readonly JOD: Currency<"JOD", 3>;
  static readonly KWD: Currency<"KWD", 3>;
  static readonly OMR: Currency<"OMR", 3>;
  static readonly TND: Currency<"TND", 3>;
  static readonly EUR: Currency<"EUR", 2>;
  static readonly USD: Currency<"USD", 2>;
}

/**
 * A country the payment service knows: `Country.TG`, `Country.CM`, `Country.GH`…
 * `.currency` is the CFA franc of a country of the CFA franc zone, and `null` for any other country:
 * there, the currency of a payment is always written.
 */
export declare class Country<Code extends string = string, Of extends Currency | null = Currency | null> {
  private constructor();
  /** The two-letter ISO code, as the payment service reads it. */
  readonly code: Code;
  /** The CFA franc of this country, or null outside the CFA franc zone. */
  readonly currency: Of;
  /** The code. */
  toString(): Code;
  toJSON(): Code;

  static readonly BJ: Country<"BJ", Currency<"XOF", 0>>;
  static readonly BF: Country<"BF", Currency<"XOF", 0>>;
  static readonly CI: Country<"CI", Currency<"XOF", 0>>;
  static readonly GW: Country<"GW", Currency<"XOF", 0>>;
  static readonly ML: Country<"ML", Currency<"XOF", 0>>;
  static readonly NE: Country<"NE", Currency<"XOF", 0>>;
  static readonly SN: Country<"SN", Currency<"XOF", 0>>;
  static readonly TG: Country<"TG", Currency<"XOF", 0>>;
  static readonly CM: Country<"CM", Currency<"XAF", 0>>;
  static readonly CF: Country<"CF", Currency<"XAF", 0>>;
  static readonly CG: Country<"CG", Currency<"XAF", 0>>;
  static readonly GA: Country<"GA", Currency<"XAF", 0>>;
  static readonly GQ: Country<"GQ", Currency<"XAF", 0>>;
  static readonly TD: Country<"TD", Currency<"XAF", 0>>;
  static readonly GH: Country<"GH", null>;
  static readonly NG: Country<"NG", null>;
  static readonly KE: Country<"KE", null>;
  static readonly GN: Country<"GN", null>;
  static readonly CD: Country<"CD", null>;
  static readonly RW: Country<"RW", null>;
  static readonly UG: Country<"UG", null>;
  static readonly TZ: Country<"TZ", null>;
  static readonly ZM: Country<"ZM", null>;
  static readonly MW: Country<"MW", null>;
  static readonly MZ: Country<"MZ", null>;
  static readonly SL: Country<"SL", null>;
}

/**
 * An amount and its currency, written together: `new Money(5000, Currency.XOF)` is 5 000 CFA francs,
 * `new Money(12.5, Currency.EUR)` is 12.50 euros. The amount is in the main unit of the currency and is
 * NEVER multiplied by 100. It is a number or a decimal string ("12.50") and must fall exactly on the
 * decimals of the currency: `12.5` in euros is accepted, `12.505` is refused, and so is `5000.5` in CFA
 * francs, where an amount is a whole number. Nothing is rounded for you. A refusal is a `TechnasPayError`
 * "invalid_amount", raised when the object is built.
 *
 * `String(money)` gives a text a person can read: "5 000 FCFA", "12.50 EUR".
 */
export declare class Money {
  /**
   * @param amount in the main unit, never multiplied by 100: a number, or a decimal string such as "12.50"
   * @param currency a `Currency` constant
   */
  constructor(amount: number | string, currency: Currency);
  /**
   * CFA francs whose currency follows the country of the customer (XOF or XAF: the same amount), or is
   * chosen by the payer on the payment page when the customer has no country. A whole number.
   */
  static cfa(amount: number | string): Money;
  /** The amount, in the main unit of the currency. */
  readonly amount: number;
  /** The currency, or null for `Money.cfa(…)`. */
  readonly currency: Currency | null;
  /** "5 000 FCFA" in XOF, in XAF and for `Money.cfa(5000)`; "12.50 EUR". The ISO code stays in `.currency.code`. */
  toString(): string;
}

/**
 * The person who pays. `email` and `name` are required and are the real ones of the person; `phone` and
 * `country` may be left out. Checked when the object is built (`TechnasPayError` "invalid_request").
 */
export declare class Customer {
  /**
   * @param fields email: an e-mail address; name: 1 to 120 characters; phone: "+" then 7 to 15 digits;
   * country: a `Country` constant, or the two letters of a country that has no constant here ("FR")
   */
  constructor(fields: { email: string; name: string; phone?: string | null; country?: Country | string | null });
  readonly email: string;
  readonly name: string;
  readonly phone: string | null;
  /** A `Country` constant, the two letters of a country that has no constant here, or null. */
  readonly country: Country | string | null;
  /** The customer as the payment service reads it. */
  toJSON(): { email: string; name: string; phone?: string; country?: string };
}

/** What `payments.create` takes: the objects of this module, or the bare values of the thin client. */
export interface CreatePaymentInput extends Omit<AskForPaymentInput, "amount" | "currency" | "customer" | "method"> {
  /**
   * `new Money(5000, Currency.XOF)`: the currency is written. `Money.cfa(5000)`, or a bare number: CFA francs
   * whose currency follows the country of the customer. Always in the main unit, never multiplied by 100.
   */
  amount: Money | number;
  /** Leave it out with a Money that has a currency. Given twice with two values, the call is refused before it is sent. */
  currency?: Currency | string;
  customer: Customer | { email: string; name: string; phone?: string; country?: Country | string };
  /** `PaymentMethod.MOBILE_MONEY` (the default) or `PaymentMethod.CARD`. */
  method?: PaymentMethod;
}

/** What `balance.topUp` takes. The currency is always written: in the Money, or in `currency`. */
export interface TopUpInput {
  amount: Money | number;
  currency?: Currency | string;
  returnUrl?: string;
}

export interface Pay {
  /** The whole thin @technas/pay client, for everything not grouped here. */
  client: Client;
  payments: {
    create: (input: CreatePaymentInput) => ReturnType<Client["askForPayment"]>;
    get: Client["getPayment"];
    getByReference: Client["getPaymentByReference"];
    cancel: Client["cancelPayment"];
    refund: Client["refund"];
    list: Client["listTransactions"];
  };
  refunds: { get: Client["getRefund"] };
  balance: { get: Client["getBalance"]; topUp: (input: TopUpInput) => ReturnType<Client["topUpBalance"]> };
  webhooks: { verify: Client["verifyWebhook"]; handle: Client["handleWebhook"] };
}

export declare function createPay(options?: { secret?: string; baseUrl?: string; fetch?: typeof fetch }): Pay;
