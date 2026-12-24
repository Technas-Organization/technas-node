// `technas/pay`: the payment client of @technas/pay, grouped by resource.
// Nothing is reimplemented: `payments.create` IS `askForPayment`, and the whole thin client stays
// reachable as `.client`. What this file adds is the objects a payment is written with: `Money`,
// `Currency`, `Customer`, `Country` and `PaymentMethod`. They are turned into the plain values the
// thin client takes; a bare number and a plain object pass through untouched.
import { TechnasPayError, createTechnasPay } from "@technas/pay";

import { constants } from "./bot.mjs";
import { fill, isLimit } from "./limits.js";
import { resolveSecret } from "./secret.js";

export * from "@technas/pay";

// Only this file builds a Currency or a Country: the lists below are the ones the payment service knows.
const BUILT_HERE = Symbol("technas.pay");
const NO_CURRENCY = Symbol("technas.pay.cfa");

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function show(value) {
  if (typeof value === "string") return JSON.stringify(value.length > 60 ? `${value.slice(0, 60)}…` : value);
  if (typeof value === "number" || typeof value === "symbol" || typeof value === "function") return String(value);
  if (typeof value === "bigint") return `${value}n`;
  if (value instanceof Currency || value instanceof Country) return `"${value.code}"`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Where a payment stands (`payment.status`). */
export const PaymentStatus = Object.freeze({
  CREATING: "creating",
  /** The person has not paid yet. */
  PENDING: "pending",
  /** Paid: deliver. */
  COMPLETED: "completed",
  FAILED: "failed",
  /** Another amount was received: do not deliver. */
  AMOUNT_MISMATCH: "amount_mismatch",
  EXPIRED: "expired",
});

/**
 * How the customer pays: `PaymentMethod.MOBILE_MONEY` (the default) or `PaymentMethod.CARD`.
 * Each constant is the value of the `method` option of `payments.create`.
 */
export const PaymentMethod = constants({ MobileMoney: "mobile_money", Card: "card" });

/**
 * A currency the payment service knows: `Currency.XOF`, `Currency.XAF`, `Currency.EUR`…
 * `.code` is its ISO 4217 code, `.decimals` how many decimals an amount may have in it (0, 2 or 3),
 * `.label` what a person reads after an amount ("FCFA" for XOF and XAF, the code otherwise).
 * The list is closed: a currency is one of these constants, never a string you build.
 */
export class Currency {
  constructor(code, decimals, key) {
    if (key !== BUILT_HERE) {
      throw new TechnasPayError("invalid_request", "A currency is one of the Currency constants, e.g. Currency.XOF: it is not built with new.", 0);
    }
    /** The ISO 4217 code, as the payment service reads it. */
    this.code = code;
    /** How many decimals an amount may have in this currency. */
    this.decimals = decimals;
    /** What a person reads after an amount: "FCFA" for the two CFA francs, the code for every other currency. */
    this.label = code === "XOF" || code === "XAF" ? "FCFA" : code;
    Object.freeze(this);
  }

  toString() {
    return this.code;
  }

  toJSON() {
    return this.code;
  }
}

// Where each line comes from in the payment service:
// - the two CFA francs: the table of the CFA franc zone (no decimals, one for one with each other);
// - the currencies of mobile money outside that zone;
// - the currencies of card payments: the ones without decimals, the ones with three, and the euro and
//   the dollar, which the service names for the ordinary case of two.
// The decimals are the ones the service allows by card (none, three, or two for every other currency):
// by mobile money an amount is a whole number anyway.
const CURRENCIES = {
  XOF: 0, XAF: 0,
  GHS: 2, NGN: 2, KES: 2, GNF: 0, CDF: 2, RWF: 0, UGX: 0, TZS: 2, ZMW: 2, MWK: 2, MZN: 2, SLE: 2,
  BIF: 0, CLP: 0, DJF: 0, JPY: 0, KMF: 0, KRW: 0, MGA: 0, PYG: 0, VND: 0, VUV: 0, XPF: 0,
  BHD: 3, JOD: 3, KWD: 3, OMR: 3, TND: 3,
  EUR: 2, USD: 2,
};
for (const [code, decimals] of Object.entries(CURRENCIES)) Currency[code] = new Currency(code, decimals, BUILT_HERE);
Object.freeze(Currency);

/**
 * A country the payment service knows: `Country.TG`, `Country.CM`, `Country.GH`…
 * `.code` is its two-letter ISO code. `.currency` is the CFA franc of a country of the CFA franc zone
 * (`Country.TG.currency === Currency.XOF`, `Country.CM.currency === Currency.XAF`) and `null` for any
 * other country: there, the currency of a payment is always written.
 */
export class Country {
  constructor(code, currency, key) {
    if (key !== BUILT_HERE) {
      throw new TechnasPayError("invalid_request", "A country is one of the Country constants, e.g. Country.TG: it is not built with new.", 0);
    }
    /** The two-letter ISO code, as the payment service reads it. */
    this.code = code;
    /** The CFA franc of this country, or null outside the CFA franc zone. */
    this.currency = currency;
    Object.freeze(this);
  }

  toString() {
    return this.code;
  }

  toJSON() {
    return this.code;
  }
}

// The CFA franc zone (the country gives the currency), then the countries of mobile money outside it.
const COUNTRIES = {
  BJ: "XOF", BF: "XOF", CI: "XOF", GW: "XOF", ML: "XOF", NE: "XOF", SN: "XOF", TG: "XOF",
  CM: "XAF", CF: "XAF", CG: "XAF", GA: "XAF", GQ: "XAF", TD: "XAF",
  GH: null, NG: null, KE: null, GN: null, CD: null, RW: null, UG: null, TZ: null, ZM: null, MW: null, MZ: null, SL: null,
};
for (const [code, currency] of Object.entries(COUNTRIES)) Country[code] = new Country(code, currency ? Currency[currency] : null, BUILT_HERE);
Object.freeze(Country);

const AMOUNT_RE = /^-?\d+(\.\d+)?$/;

// The amount as a number, checked against the decimals of the currency. Nothing is rounded: an amount
// that does not fall exactly on the decimals is refused.
function amountOf(amount, decimals, code, example) {
  const isText = typeof amount === "string";
  if (!(isText ? AMOUNT_RE.test(amount) : typeof amount === "number" && Number.isFinite(amount))) {
    throw new TechnasPayError("invalid_amount", `The amount is a number or a decimal string, e.g. ${example}, received ${show(amount)}.`, 0);
  }
  const value = Number(amount);
  if (!(value > 0)) throw new TechnasPayError("invalid_amount", `The amount is greater than zero, e.g. ${example}, received ${show(amount)}.`, 0);
  // A string is read digit by digit; a number is exact when writing it with the decimals of the currency gives it back.
  const exact = isText ? (amount.split(".")[1] ?? "").replace(/0+$/, "").length <= decimals : Number(value.toFixed(decimals)) === value;
  if (!exact) {
    throw new TechnasPayError("invalid_amount", decimals === 0
      ? `An amount in ${code} is a whole number, received ${show(amount)}. Amounts are in the main unit, never multiplied by 100: 5000 is 5 000 ${code}.`
      : `An amount in ${code} has ${decimals} decimals at most, received ${show(amount)}. Round it yourself, or give it as a string, e.g. "12.50".`, 0);
  }
  return value;
}

/**
 * An amount and its currency, written together: `new Money(5000, Currency.XOF)` is 5 000 CFA francs,
 * `new Money(12.5, Currency.EUR)` is 12.50 euros. The amount is in the main unit of the currency and is
 * NEVER multiplied by 100. It is a number or a decimal string ("12.50"), and it must fall exactly on the
 * decimals of the currency: `12.5` in euros is accepted, `12.505` is refused, and so is `5000.5` in CFA
 * francs, where an amount is a whole number. Nothing is rounded for you.
 *
 * `Money.cfa(5000)` is 5 000 CFA francs whose currency (XOF or XAF, the same amount) follows the country
 * of the customer, or is chosen by the payer on the payment page when no country is given.
 *
 * A Money cannot change once built. `String(money)` gives a text a person can read: "5 000 FCFA", "12.50 EUR".
 */
export class Money {
  /**
   * @param {number | string} amount in the main unit, never multiplied by 100
   * @param {Currency} currency a Currency constant
   */
  constructor(amount, currency) {
    if (currency !== NO_CURRENCY && !(currency instanceof Currency)) {
      throw new TechnasPayError("invalid_amount", `The currency of a Money is a Currency constant, e.g. new Money(5000, Currency.XOF), received ${show(currency)}. `
        + "For CFA francs whose currency follows the country of the customer: Money.cfa(5000).", 0);
    }
    const cfa = currency === NO_CURRENCY;
    /** The amount, in the main unit of the currency. */
    this.amount = cfa ? amountOf(amount, 0, "CFA francs", "Money.cfa(5000)")
      : amountOf(amount, currency.decimals, currency.code, currency.decimals ? `new Money("12.50", Currency.${currency.code})` : `new Money(5000, Currency.${currency.code})`);
    /** The currency, or null for `Money.cfa(…)`: XOF or XAF, by the country of the customer. */
    this.currency = cfa ? null : currency;
    Object.freeze(this);
  }

  /**
   * CFA francs whose currency follows the country of the customer (XOF or XAF: the same amount), or is
   * chosen by the payer on the payment page when the customer has no country. A whole number.
   * @param {number | string} amount
   */
  static cfa(amount) {
    return new Money(amount, NO_CURRENCY);
  }

  /** "5 000 FCFA" in XOF, in XAF and for `Money.cfa(5000)`; "12.50 EUR". The ISO code stays in `.currency.code`. */
  toString() {
    const [whole, cents] = this.amount.toFixed(this.currency?.decimals ?? 0).split(".");
    return `${whole.replace(/\B(?=(\d{3})+$)/g, " ")}${cents ? `.${cents}` : ""} ${this.currency?.label ?? "FCFA"}`;
  }
}

const CUSTOMER_FIELDS = ["email", "name", "phone", "country"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+[1-9][0-9]{6,14}$/;
const COUNTRY_RE = /^[A-Za-z]{2}$/;
const NAME_LENGTH = 120;

/**
 * The person who pays: `new Customer({ email, name, phone, country })`. `email` and `name` are required and
 * are the real ones of the person (they are printed on the receipt); `phone` ("+" then 7 to 15 digits) and
 * `country` may be left out. `country` is a `Country` constant; for a country that has no constant here, its
 * two letters are accepted ("FR"). Checked here, as the payment service checks them, and frozen once built.
 */
export class Customer {
  /** @param {{ email: string, name: string, phone?: string | null, country?: Country | string | null }} fields */
  constructor(fields) {
    const example = 'new Customer({ email: "awa@example.com", name: "Awa" })';
    if (!isObject(fields)) throw new TechnasPayError("invalid_request", `A customer is built with an object: ${example}, received ${show(fields)}.`, 0);
    const unknown = Object.keys(fields).find((key) => !CUSTOMER_FIELDS.includes(key));
    if (unknown) throw new TechnasPayError("invalid_request", `Unknown field \`${unknown}\`: a customer takes email, name, phone and country, e.g. ${example}.`, 0);
    const { email, name, phone = null, country = null } = fields;
    if (typeof email !== "string" || !EMAIL_RE.test(email.trim())) {
      throw new TechnasPayError("invalid_request", `\`email\` is the e-mail address of the customer, e.g. "awa@example.com", received ${show(email)}.`, 0);
    }
    if (typeof name !== "string" || !name.trim() || name.trim().length > NAME_LENGTH) {
      throw new TechnasPayError("invalid_request", `\`name\` is the name of the customer, 1 to ${NAME_LENGTH} characters, received ${show(name)}.`, 0);
    }
    if (phone !== null && (typeof phone !== "string" || !PHONE_RE.test(phone.trim()))) {
      throw new TechnasPayError("invalid_request", `\`phone\` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received ${show(phone)}.`, 0);
    }
    if (country !== null && !(country instanceof Country) && !(typeof country === "string" && COUNTRY_RE.test(country.trim()))) {
      throw new TechnasPayError("invalid_request", "`country` is a Country constant, e.g. Country.TG, or the two letters of a country that has no constant here, "
        + `received ${show(country)}.`, 0);
    }
    const code = typeof country === "string" ? country.trim().toUpperCase() : null;
    this.email = email.trim();
    this.name = name.trim();
    /** The number in international form, or null. */
    this.phone = phone === null ? null : phone.trim();
    /** A Country constant, the two letters of a country that has no constant here, or null. */
    this.country = code === null ? country : Country[code] instanceof Country ? Country[code] : code;
    Object.freeze(this);
  }

  /** The customer as the payment service reads it: `{ email, name, phone?, country? }`. */
  toJSON() {
    return { email: this.email, name: this.name, ...(this.phone ? { phone: this.phone } : {}), ...(this.country ? { country: String(this.country) } : {}) };
  }
}

const codeOf = (currency) => (currency instanceof Currency ? currency.code : currency);

// A Money gives the amount and, when it has one, the currency. A currency written twice must be the same.
// `whole`: by mobile money an amount is a whole number, whatever its currency.
function moneyFields(input, method, whole) {
  const { amount, currency } = input;
  const out = {};
  if (currency instanceof Currency) out.currency = currency.code;
  if (!(amount instanceof Money)) return out;
  if (whole && !Number.isInteger(amount.amount)) {
    throw new TechnasPayError("invalid_amount", `${method}: by mobile money an amount is a whole number, received ${amount}. `
      + "Decimals are for a card payment: method: PaymentMethod.CARD.", 0);
  }
  out.amount = amount.amount;
  if (!amount.currency) return out;
  const written = currency === undefined || currency === null ? "" : String(codeOf(currency)).trim().toUpperCase();
  if (written && written !== amount.currency.code) {
    throw new TechnasPayError("invalid_request", `${method}: the amount is in ${amount.currency.code} and \`currency\` says ${written}. `
      + "Write the currency once, in the Money, and leave `currency` out.", 0);
  }
  out.currency = amount.currency.code;
  return out;
}

// What `payments.create` receives, as the thin client takes it. Without any object of this file, the
// input is passed on as it came: the request is the one of a bare number and a plain object.
function paymentInput(input) {
  if (!isObject(input)) return input;
  const out = moneyFields(input, "payments.create", (input.method ?? PaymentMethod.MOBILE_MONEY) !== PaymentMethod.CARD);
  const { customer } = input;
  if (customer instanceof Customer) out.customer = customer.toJSON();
  else if (isObject(customer) && customer.country instanceof Country) out.customer = { ...customer, country: customer.country.code };
  return Object.keys(out).length ? { ...input, ...out } : input;
}

function topUpInput(input) {
  if (!isObject(input)) return input;
  const out = moneyFields(input, "balance.topUp", true);
  if (input.amount instanceof Money && !out.currency && !input.currency) {
    throw new TechnasPayError("invalid_request", "balance.topUp: a top-up names its currency, e.g. new Money(5000, Currency.XOF). "
      + "Money.cfa(…) has none: it follows the country of a customer, and a top-up has no customer.", 0);
  }
  return Object.keys(out).length ? { ...input, ...out } : input;
}

/**
 * A limit reached on a payment call (see `technas/limits`): `limit`, `value`, `period`, `retryAfter`. Also a
 * `TechnasPayError`, so code that catches it keeps working; `err instanceof LimitReached` is true too.
 */
export class PayLimitReached extends TechnasPayError {
  constructor(error) {
    super(error.code, error.message, error.status, error.errors, error.details);
    this.name = "PayLimitReached";
    const d = error.details ?? {};
    fill(this, { limit_code: d.limitCode ?? d.limit_code, limit: d.limit, period: d.period, retry_after: d.retryAfter ?? d.retry_after });
  }
}

// The thin client's 429 becomes `PayLimitReached`; the other errors pass unchanged.
const limited = (call) => async (...args) => {
  try {
    return await call(...args);
  } catch (error) {
    if (error instanceof TechnasPayError && !error.isLimitReached && isLimit(error.status, { code: error.code })) {
      throw new PayLimitReached(error);
    }
    throw error;
  }
};

/** @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options] */
export function createPay(options = {}) {
  const client = createTechnasPay({ ...options, secret: resolveSecret(options.secret) ?? "" });
  return {
    client,
    payments: {
      create: limited(async (input) => client.askForPayment(paymentInput(input))),
      get: limited((id) => client.getPayment(id)),
      getByReference: limited((reference) => client.getPaymentByReference(reference)),
      cancel: limited((id) => client.cancelPayment(id)),
      refund: limited((id, input) => client.refund(id, input)),
      list: limited((input) => client.listTransactions(input)),
    },
    refunds: { get: limited((id) => client.getRefund(id)) },
    balance: { get: limited(() => client.getBalance()), topUp: limited(async (input) => client.topUpBalance(topUpInput(input))) },
    webhooks: {
      verify: (rawBody, signatureHeader) => client.verifyWebhook(rawBody, signatureHeader),
      handle: (rawBody, signatureHeader, handlers) => client.handleWebhook(rawBody, signatureHeader, handlers),
    },
  };
}
