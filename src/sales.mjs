// `technas/sales`: take a payment in a bot, the same way on every channel.
//
//   import { Bot, Channel, Reply } from "technas/bot";
//   import { Kind, Product } from "technas/sales";
//
//   const bot = new Bot("tutor", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
//   bot.sell([
//     new Product("exam", "Mock exam", { description: "A full exam, corrected.", stars: 77 }),      // digital: Telegram Stars
//     new Product("book", "Workbook", { description: "Printed, sent home.", kind: Kind.OBJECT }),    // an object: Technas Pay
//   ], { support: "help@example.com", terms: "https://example.com/terms" });
//
//   bot.onMessage((message, ctx) =>
//     ctx.sales.request("exam", { data: { level: "B1" } }).reply);    // the invoice, or a sentence that says no
//
//   bot.onPaid((sale, ctx) =>                                         // once per payment: deliver here
//     Reply.text(`Paid. Here is your ${sale.title}.`));
//
// You say what the product is; the SDK and Technas choose the means, or refuse with a reason (`RefusalReason`):
//
//   kind                        Telegram        WhatsApp        Instagram, Messenger
//   Kind.DIGITAL                Telegram Stars  refused         refused
//   Kind.OBJECT, APPOINTMENT    Technas Pay     Technas Pay     Technas Pay
//
// - Telegram Stars (currency "XTR") stay on the balance of YOUR Telegram bot, then leave through Fragment. They are not
//   euros received: Technas Pay lists them apart and never adds them to your balance.
// - Technas Pay needs the page your code created: request("book", { payment: await pay.payments.create({ … }) }). Its
//   result reaches you as any Technas Pay payment (webhook, or getByReference), not bot.onPaid.
// - Selling in Stars is off until you turn it on for the bot: t.functions.sales.open("tutor").
// - Try it without money: bot.testMessage("buy", { channel: Channel.TELEGRAM }), then bot.testPaid("exam").
//
// This file travels with your code (next to `technas/bot`), which it imports; nothing else.

import { BotError, Reply, channelOfPerson } from "./bot.mjs";

/** The currency of Telegram Stars. */
export const STARS = "XTR";
const LIMITS = Object.freeze({ products: 50, name: 32, description: 255, stars: 100_000, cfa: 1_000_000, eur: 9_999.99, data: 1024, text: 1000, button: 20 });
const ID_RE = /^[a-z][a-z0-9_]{0,39}$/;
const CONTACT_RE = /^(?:[^@\s]+@[^@\s]+\.[^@\s]+|https:\/\/\S+)$/;
const PAGE_RE = /^https:\/\/pay-api\.technas\.fr\/checkout\/\S+$/;
const MARK = Symbol.for("technas.sales");

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const long = (text) => [...text].length;
const words = (value, most) => typeof value === "string" && value.trim() !== "" && long(value.trim()) <= most;

/** A sale declared or asked the wrong way: a mistake in the code. A refused payment is never an exception. `code`: "invalid_sale". */
export class SalesError extends BotError {
  /** @param {string} message */
  constructor(message) {
    super("invalid_sale", message);
    this.name = "SalesError";
  }
}

function optionsOf(options, known, where) {
  if (options === undefined || options === null) return {};
  if (!isObject(options)) throw new SalesError(`${where} takes its options in an object: { ${known.join(", ")} }.`);
  const unknown = Object.keys(options).find((key) => !known.includes(key));
  if (unknown) throw new SalesError(`${where} takes { ${known.join(", ")} }: \`${unknown}\` is not one of them.`);
  return options;
}

/** What is sold. It decides how a person may pay: say it truthfully, the channels close bots that do not. */
export const Kind = Object.freeze({
  /** Used on a screen: credits, a lesson, a file, access to a feature. */
  DIGITAL: "digital",
  /** A thing that is delivered. */
  OBJECT: "object",
  /** A service given in person, at a time and a place. */
  APPOINTMENT: "appointment",
});
const WIRE_KINDS = { digital: "numerique", object: "objet", appointment: "rendez_vous" };

/** How the person pays. */
export const Method = Object.freeze({ TELEGRAM_STARS: "telegram_stars", TECHNAS_PAY: "technas_pay" });

/** Why nothing can be paid here (`request.reason`). The same codes as Technas and technas-python. */
export const RefusalReason = Object.freeze({
  /** This channel forbids selling a digital product. Only Telegram allows it, in Stars. */
  DIGITAL_NOT_ALLOWED: "digital_not_allowed",
  /** Selling in Stars is off for this bot: `t.functions.sales.open(name)`. */
  STARS_OFF: "stars_off",
  /** The person writes to the shared Telegram bot of Technas: connect your own Telegram bot to sell in Stars. */
  SHARED_BOT: "shared_bot",
  /** The product has no price in Stars: `new Product(…, { stars: 77 })`. */
  NO_STAR_PRICE: "no_star_price",
  /** An object or an appointment needs its Technas Pay page: `request(…, { payment })`. */
  NO_PAYMENT_PAGE: "no_payment_page",
  /** `bot.sell` declares no product with this id. */
  UNKNOWN_PRODUCT: "unknown_product",
});

/** One thing the bot sells. `id`: lower-case letters, digits and _. `name`: 32 characters at most, what the invoice shows. */
export class Product {
  /** @param {string} id @param {string} name @param {{ description?: string, kind?: string, stars?: number | null, photo?: string | null, cfa?: number | null, eur?: number | null }} [options] */
  constructor(id, name, options) {
    const { description = null, kind = Kind.DIGITAL, stars = null, photo = null, cfa = null, eur = null } = optionsOf(options, ["description", "kind", "stars", "photo", "cfa", "eur"], "new Product(id, name, options)");
    if (typeof id !== "string" || !ID_RE.test(id)) throw new SalesError(`new Product(${JSON.stringify(id)}, …): an id in lower-case letters, digits and _, e.g. "exam".`);
    if (!words(name, LIMITS.name)) throw new SalesError(`The name of the product "${id}" has 1 to ${LIMITS.name} characters.`);
    const said = description || name;
    if (!words(said, LIMITS.description)) throw new SalesError(`The description of the product "${id}" has 1 to ${LIMITS.description} characters.`);
    if (!Object.values(Kind).includes(kind)) throw new SalesError(`The kind of the product "${id}" is Kind.DIGITAL, Kind.OBJECT or Kind.APPOINTMENT.`);
    if (stars !== null) {
      if (kind !== Kind.DIGITAL) {
        throw new SalesError(`The product "${id}" is not digital: Telegram Stars only pay for digital products. Remove \`stars\`, it is paid with Technas Pay.`);
      }
      if (!Number.isInteger(stars) || stars < 1 || stars > LIMITS.stars) throw new SalesError(`new Product("${id}", …, { stars }): a whole number of Stars from 1 to 100,000.`);
    }
    if ((cfa !== null || eur !== null) && kind !== Kind.DIGITAL) throw new SalesError(`The product "${id}" is not digital: remove \`cfa\` and \`eur\`, its Technas Pay page has its price.`);
    if (cfa !== null && (!Number.isInteger(cfa) || cfa < 1 || cfa > LIMITS.cfa)) throw new SalesError(`new Product("${id}", …, { cfa }): a whole number of CFA francs from 1 to 1,000,000.`);
    if (eur !== null && !(typeof eur === "number" && eur >= 0.01 && eur <= LIMITS.eur && Number(eur.toFixed(2)) === eur)) throw new SalesError(`new Product("${id}", …, { eur }): a price in euros with 2 decimals at most, e.g. eur: 0.99.`);
    if (photo !== null && (typeof photo !== "string" || !photo.startsWith("https://"))) throw new SalesError(`The photo of the product "${id}" is an https:// address.`);
    this.id = id;
    this.name = name.trim();
    this.description = said.trim();
    this.kind = kind;
    this.stars = stars;
    this.photo = photo;
    this.cfa = cfa;
    this.eur = eur;
    Object.freeze(this);
  }

  /** Has it a price in Technas Chat (`cfa`, `eur`)? */
  get inMoney() { return this.cfa !== null || this.eur !== null; }

  /** As Technas receives it. You never need to call it. */
  toWire() {
    return { id: this.id, titre: this.name, description: this.description, nature: WIRE_KINDS[this.kind],
      ...(this.stars === null ? {} : { etoiles: this.stars }),
      ...(this.inMoney ? { prix: { ...(this.cfa === null ? {} : { cfa: this.cfa }), ...(this.eur === null ? {} : { eur: this.eur.toFixed(2) }) } } : {}),
      ...(this.photo ? { photo: this.photo } : {}) };
  }
}

/** @internal What a bot sells: `bot.sell` builds it. */
export class Sales {
  constructor(products, support = null, terms = null) {
    if (!Array.isArray(products) || products.some((one) => !(one instanceof Product))) throw new SalesError("bot.sell([new Product(…), …], { support, terms }): a list of Product.");
    if (products.length > LIMITS.products) throw new SalesError(`A bot sells ${LIMITS.products} products at most.`);
    if (new Set(products.map((one) => one.id)).size !== products.length) throw new SalesError("Two products with the same id.");
    if (support !== null && (typeof support !== "string" || !CONTACT_RE.test(support))) throw new SalesError("support: an e-mail address, or an https:// page, where a buyer writes to you.");
    if (terms !== null && (typeof terms !== "string" || !terms.startsWith("https://"))) throw new SalesError("terms: the https:// page of your terms of sale.");
    this.products = Object.freeze([...products]);
    this.support = support;
    this.terms = terms;
    if (this.inStars && !(support && terms)) {
      throw new SalesError("Selling in Telegram Stars needs support and terms: Telegram requires a contact for payments and terms of sale. "
        + 'bot.sell([…], { support: "help@example.com", terms: "https://example.com/terms" }).');
    }
    Object.freeze(this);
  }

  get inStars() { return this.products.some((one) => one.stars !== null); }

  get inMoney() { return this.products.some((one) => one.inMoney); }

  find(product) {
    const id = product instanceof Product ? product.id : product;
    return this.products.find((one) => one.id === id) ?? null;
  }

  toWire() {
    return { produits: this.products.map((one) => one.toWire()), ...(this.support ? { aide: this.support } : {}), ...(this.terms ? { conditions: this.terms } : {}) };
  }
}

/**
 * `{ method }` or `{ reason }`. `stars`: "open", or the reason Technas gives. The same table as Technas, which decides
 * again when the reply leaves. `technasChat`: "open" when Technas Chat sells for this bot.
 */
export function choose(product, channel, stars, page = null, technasChat = "") {
  const no = (reason) => ({ method: null, reason });
  if (!product) return no(RefusalReason.UNKNOWN_PRODUCT);
  if (product.kind !== Kind.DIGITAL) {
    return typeof page === "string" && PAGE_RE.test(page) ? { method: Method.TECHNAS_PAY, reason: null } : no(RefusalReason.NO_PAYMENT_PAGE);
  }
  if (channel === "technas_chat" && technasChat === "open" && product.inMoney) return { method: Method.TECHNAS_PAY, reason: null };
  if (channel !== "telegram") return no(RefusalReason.DIGITAL_NOT_ALLOWED);
  if (product.stars === null) return no(RefusalReason.NO_STAR_PRICE);
  if (stars === "open") return { method: Method.TELEGRAM_STARS, reason: null };
  return no(stars === RefusalReason.SHARED_BOT ? RefusalReason.SHARED_BOT : RefusalReason.STARS_OFF);
}

const CHANNEL_NAMES = Object.freeze({ whatsapp: "WhatsApp", instagram: "Instagram", messenger: "Messenger", telegram: "Telegram", technas_chat: "Technas Chat" });
const NO = Object.freeze({
  fr: "On ne peut pas payer ici, sur {channel}.", en: "You can't pay here, on {channel}.", es: "No se puede pagar aquí, en {channel}.",
  pt: "Não é possível pagar aqui, no {channel}.", de: "Hier auf {channel} kannst du nicht bezahlen.", it: "Qui, su {channel}, non si può pagare.",
});

/** `ctx.sales`: what the person of this turn may buy, here. */
export class SalesView {
  #ctx;
  #declared;
  #stars;
  #chat;

  /** @internal Given by the context: read `ctx.sales`. */
  constructor(ctx, declared, stars, technasChat = "", test = false) {
    this.#chat = technasChat;
    /** `true`: what this person buys in Technas Chat is a test, no money moves. Only your testers see it. */
    this.test = test;
    this.#ctx = ctx;
    this.#declared = declared;
    this.#stars = stars;
  }

  /** Where the person writes: their id says so ("telegram-…", "tc-…" on Technas Chat), on every event. */
  get channel() {
    return channelOfPerson(String(this.#ctx.user?.phone ?? ""));
  }

  /**
   * How `product` is paid on this channel, or null: do not show its price here. For an object or an appointment it is
   * `Method.TECHNAS_PAY` before you create the page.
   */
  method(product) {
    const found = this.#declared.find(product);
    if (found && found.kind !== Kind.DIGITAL) return Method.TECHNAS_PAY;
    return choose(found, this.channel, this.#stars, null, this.#chat).method;
  }

  /** The products this person can pay for on this channel. */
  get products() {
    return this.#declared.products.filter((one) => this.method(one) !== null);
  }

  /**
   * Ask the person to pay for `product` (its id, or the `Product`). Return `.reply`.
   *
   *   const asked = ctx.sales.request("exam", { data: { level: "B1" } });
   *   if (!asked.ok) ctx.log(asked.reason);          // RefusalReason.DIGITAL_NOT_ALLOWED on WhatsApp
   *   return asked.reply;
   *
   * `data`: what `sale.data` gives back once paid (JSON, 1,024 bytes at most). `text`: a sentence above. `payment`: for
   * an object or an appointment, what `ctx.technas.pay.payments.create({ … })` returned (or its `checkoutUrl`);
   * `button`: its button, 20 characters at most. When `ok` is false, `reply` is a short sentence without any price.
   */
  request(product, options) {
    const { payment = null, data = null, text = null, button = null, language = null } = optionsOf(options, ["payment", "data", "text", "button", "language"], "ctx.sales.request(product, options)");
    const page = typeof payment === "string" ? payment : payment?.checkoutUrl ?? null;
    const found = this.#declared.find(product);
    const { method, reason } = choose(found, this.channel, this.#stars, page, this.#chat);
    if (method === null) {
      const spoken = String(language ?? this.#ctx.language ?? "fr").slice(0, 2);
      return Object.freeze({ ok: false, method: null, reason, reply: Reply.text((NO[spoken] ?? NO.fr).replace("{channel}", CHANNEL_NAMES[this.channel])) });
    }
    if (data !== null) {
      let written;
      try {
        written = isObject(data) ? JSON.stringify(data) : undefined;
      } catch { written = undefined; }
      if (written === undefined) throw new SalesError("data is a plain JSON object: texts, numbers, lists and objects.");
      if (new TextEncoder().encode(written).length > LIMITS.data) throw new SalesError("data has 1,024 bytes at most: keep an id, and the rest in ctx.db.");
    }
    for (const [what, value, most] of [["text", text, LIMITS.text], ["button", button, LIMITS.button]]) {
      if (value !== null && !words(value, most)) throw new SalesError(`${what} has 1 to ${most} characters.`);
    }
    return Object.freeze({ ok: true, method, reason: null,
      reply: Reply.payment({ product: found.id, data: data === null ? null : JSON.parse(JSON.stringify(data)), text, button, url: found.kind === Kind.DIGITAL ? null : page }) });
  }
}

const when = (value) => (typeof value === "number" && value > 0 ? new Date(value * 1000) : null);

/**
 * A payment received (`bot.onPaid`) or given back (`bot.onRefunded`): in Telegram Stars, or in money in Technas Chat.
 *
 * `id` names this payment for ever: Technas calls `bot.onPaid` once, and again only if your code failed. Keep `id` with
 * what you deliver, and the same payment never delivers twice.
 */
export class Sale {
  /** @internal */
  constructor(event) {
    const p = isObject(event?.payment) ? event.payment : {};
    this.id = String(p.id ?? "");
    this.product = String(p.product ?? "");
    this.title = String(p.title ?? "");
    /** "XTR" (Stars), or in Technas Chat "XOF", "XAF" or "EUR". */
    this.currency = String(p.currency ?? STARS);
    /** The price paid, in Stars. Never euros: 0 for a payment in money. */
    this.stars = this.currency === STARS ? Number(p.amount) || 0 : 0;
    /** The price paid, as written, in `currency`: "77", "500", "0.99". */
    this.amount = String(p.amount ?? "");
    /** What `ctx.sales.request(…, { data })` gave. */
    this.data = isObject(p.data) ? { ...p.data } : {};
    this.paidAt = when(p.paid_at);
    this.refundedAt = when(p.refunded_at);
    /** The payment of Telegram, the one a buyer may quote to you. */
    this.chargeId = String(p.charge_id ?? "");
    /** True on the test servers of Telegram: these Stars cost nothing. */
    this.test = p.test === true;
    /** The person: "telegram-…", as `message.sender`. */
    this.sender = String(event?.from ?? "");
    Object.freeze(this);
  }
}

// How bot.sell reaches these classes: `technas/bot` never imports this file, which travels only when a bot uses it.
const kit = Object.freeze({ Product, Sales, SalesView, Sale, SalesError });
Object.defineProperty(Product.prototype, MARK, { value: kit });
/** @internal Used by `technas/credits`. */
export const salesKit = kit;
