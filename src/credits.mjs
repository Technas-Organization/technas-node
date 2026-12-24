// `technas/credits`: credits your bot sells and spends, in a few lines.
//
//   import { Bot, Reply } from "technas/bot";
//   import { Credits, Free, Pack } from "technas/credits";
//
//   const bot = new Bot("tutor");
//   bot.credits(new Credits({
//     prices: { lesson: 5, exam: 60 },                       // credits per activity
//     packs: [new Pack(50, { cfa: 250 }), new Pack(100, { cfa: 500, eur: 0.99 }), new Pack(1000, { cfa: 3500, eur: 6.99 })],
//     free: [Free.daily("lesson"), Free.once("exam")],       // the first lesson of each day, the first exam ever
//     messages: { lesson: 15, exam: 84 },                    // WhatsApp bubbles each activity sends: never at a loss
//     names: { lesson: "A lesson", exam: "A mock exam" },
//   }));
//
//   bot.onMessage(async (message, ctx) => {
//     const charge = ctx.credits.charge("exam");             // BEFORE the activity: checks AND takes the price
//     if (!charge.ok) return charge.reply;                   // price, balance, "Buy credits" button, written for you
//     ...                                                    // the activity, never cut afterwards
//     if (itFailed) charge.refund();                         // given back once; a free use becomes free again
//   });
//
// What it does for you:
//
// - a balance per person, a short ledger, a validity (365 days after the last purchase by default, then the balance is
//   gone), and never the same purchase or gift credited twice;
// - prices per activity, changed without deploying by one setting (`credits_prix`: "lesson=5 exam=60");
// - a floor per country: with `messages`, the price of an activity is raised in the person's country so that it always
//   covers the WhatsApp messages it sends (Meta has charged every service message since 1 October 2026, beyond 1,000 a
//   month and per number). The rate card is Technas's (Meta's rate × 2, `MESSAGE_PRICES`); "pays=non" in the setting
//   turns the floor off. A price set to 0 stays free;
// - free uses: `Free.once` (ever, optionally per key: `Free.once("test", { per: "language" })`), `Free.first`,
//   `Free.daily`, `Free.monthly`;
// - packs sold through Technas Pay: CFA francs by mobile money in the CFA zone, euros by card elsewhere
//   (`await ctx.credits.checkout(pack, …)`, then `ctx.credits.settle(…)` when Technas Pay says it is paid);
// - ready sentences in French, English, Spanish and German (`new Credits({ language })` or `charge(…, { language })`).
//
// Where the balance lives: in the person's profile (`ctx.profile`, key "_cr", a few hundred bytes), the one place the
// module writes, in the shape technas-python writes: a bot rewritten from one language to the other keeps its balances.
// Nothing here waits, except `checkout` (a call to Technas Pay): each other method reads and writes the profile of the
// turn in one go, so two of them never mix, even under `Promise.all`.
//
// THIS FILE TRAVELS WITH YOUR CODE, next to bot.mjs, when the bot imports it. It imports bot.mjs and nothing else.

import { BotError, Choice, Reply, Setting } from "./bot.mjs";
import { Product } from "./sales.mjs";

const SALES_MARK = Symbol.for("technas.sales");

/** Where the balance lives in `ctx.profile`. */
export const PROFILE_KEY = "_cr";
/** The setting that changes prices without deploying: "lesson=5 exam=60" ("pays=non": no country floor). */
export const PRICE_SETTING = "credits_prix";
/** The ids of the buttons this module offers (`message.choice`). */
export const BUY_CHOICE = "credits_buy";
export const BALANCE_CHOICE = "credits_balance";
export const MENU_CHOICE = "credits_menu";
const PACK_PREFIX = "credits_pack_";

const LEDGER_MAX = 15;            // movements kept in the profile
const DONE_MAX = 10;              // references already credited, kept so that a repeated notice credits nothing
const PENDING_MAX = 3;            // payment links open at once (the oldest goes)
const FREE_USES_MAX = 10_000;
const CREDITS_MAX = 1_000_000;
const DAY_S = 86_400;
const EUROS_PER_CFA = 1 / 655.957;
const XAF_ZONE = new Set(["CM", "CF", "CG", "GA", "GQ", "TD"]);
const CFA_ZONE = new Set(["BJ", "BF", "CI", "GW", "ML", "NE", "SN", "TG", ...XAF_ZONE]);
const NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

// One WhatsApp service message, in euros, as Technas charges the account (Meta's rate × 2), by country, read on
// 20/12/2026: the table of technas-python. A country absent from it pays the dearest: never at a loss.
const RATES = "AE:0.025502,AF:0.018802,AL:0.065202,AM:0.065202,AO:0.016802,AR:0.050802,AT:0.087202,AU:0.032402,AZ:0.065202,BA:0.065202,BD:0.018802,BE:0.087202,"
  + "BF:0.006602,BG:0.065202,BH:0.025502,BI:0.006602,BJ:0.006602,BO:0.050802,BR:0.050802,BW:0.006602,BY:0.065202,CA:0.005602,CD:0.006602,CF:0.006602,"
  + "CG:0.006602,CH:0.087202,CI:0.006602,CL:0.050802,CM:0.006602,CN:0.018802,CO:0.006402,CR:0.050802,CZ:0.065202,DE:0.091202,DK:0.087202,DO:0.050802,"
  + "DZ:0.016802,EC:0.050802,EE:0.065202,EG:0.030602,ES:0.040002,ET:0.006602,FI:0.087202,FR:0.049602,GA:0.006602,GB:0.036402,GE:0.065202,GH:0.006602,"
  + "GM:0.006602,GN:0.006602,GQ:0.006602,GR:0.065202,GT:0.050802,GW:0.006602,HK:0.018802,HN:0.050802,HR:0.065202,HT:0.050802,HU:0.065202,ID:0.020002,"
  + "IE:0.087202,IL:0.019002,IN:0.002802,IQ:0.025502,IT:0.040202,JM:0.050802,JO:0.025502,JP:0.018802,KE:0.006602,KH:0.018802,KR:0.018802,KW:0.025502,"
  + "KZ:0.065202,LA:0.018802,LB:0.025502,LK:0.018802,LR:0.006602,LS:0.006602,LT:0.065202,LV:0.065202,LY:0.016802,MA:0.016802,MD:0.065202,MG:0.006602,"
  + "MK:0.065202,ML:0.006602,MN:0.018802,MR:0.006602,MW:0.006602,MX:0.017002,MY:0.026802,MZ:0.006602,NA:0.006602,NE:0.006602,NG:0.011202,NI:0.050802,"
  + "NL:0.087202,NO:0.087202,NP:0.018802,NZ:0.018802,OM:0.025502,PA:0.050802,PE:0.050802,PH:0.018802,PK:0.009802,PL:0.065202,PR:0.050802,PT:0.087202,"
  + "PY:0.050802,QA:0.025502,RO:0.065202,RS:0.065202,RU:0.065202,RW:0.006602,SA:0.009102,SD:0.016802,SE:0.087202,SG:0.018802,SK:0.065202,SL:0.006602,"
  + "SN:0.006602,SO:0.006602,SS:0.006602,SV:0.050802,SZ:0.006602,TD:0.006602,TG:0.006602,TH:0.018802,TJ:0.065202,TM:0.065202,TN:0.016802,TR:0.010802,"
  + "TW:0.018802,TZ:0.006602,UA:0.065202,UG:0.006602,US:0.005602,UY:0.050802,UZ:0.065202,VE:0.050802,VN:0.018802,YE:0.025502,ZA:0.009802,ZM:0.006602,"
  + "ZW:0.006602";
/** What one WhatsApp service message costs, in euros, by country (`MESSAGE_PRICES.TG`). */
export const MESSAGE_PRICES = Object.freeze(Object.fromEntries(RATES.split(",").map((pair) => [pair.slice(0, 2), Number(pair.slice(3))])));
const DEAREST_MESSAGE = Math.max(...Object.values(MESSAGE_PRICES));

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isWhole = (value, least, most = Number.MAX_SAFE_INTEGER) => Number.isInteger(value) && value >= least && value <= most;
const show = (value) => (typeof value === "string" ? JSON.stringify(value) : String(value));
const thousands = (n) => n.toLocaleString("en-US");
// Cut by characters, as python does: never in the middle of an emoji.
const cut = (text, most) => [...text].slice(0, most).join("");
// A copy whose keys are all its own, whatever their name (the references are texts of your code).
const copyOf = (value) => Object.assign(Object.create(null), isObject(value) ? value : {});
const listOf = (value) => (Array.isArray(value) ? [...value] : []);

/** A declaration that cannot work, or a wrong call, said with what to write instead. `code`: "invalid_credits". */
export class CreditsError extends BotError {
  /** @param {string} message */
  constructor(message) {
    super("invalid_credits", message);
  }
}

function optionsOf(options, known, where) {
  if (options === undefined || options === null) return {};
  if (!isObject(options)) throw new CreditsError(`${where} takes its options in an object: { ${known.join(", ")} }, received ${show(options)}.`);
  const unknown = Object.keys(options).find((key) => !known.includes(key));
  if (unknown) throw new CreditsError(`${where} takes { ${known.join(", ")} }: \`${unknown}\` is not one of them.`);
  return options;
}


// ── What you declare ─────────────────────────────────────────────────────────

/** How often a free use comes back: never (`EVER`), each day or each month (UTC). */
export const Period = Object.freeze({ EVER: "ever", DAY: "day", MONTH: "month" });

/**
 * Free uses of an activity: `Free.once("exam")`, `Free.once("test", { per: "language" })` (once per value of
 * `charge(…, { key })`), `Free.daily("lesson")`, `Free.monthly("review")`, and the free trial
 * `Free.first("message", 20)`: the first 20 uses are free for each person, then the price applies.
 * `uses`: how many free uses per period (`Free.daily("lesson", { uses: 3 })`).
 */
export class Free {
  /** @param {string} activity @param {{ period?: string, per?: string | null, uses?: number }} [options] */
  constructor(activity, options) {
    const { period = Period.EVER, per = null, uses = 1 } = optionsOf(options, ["period", "per", "uses"], "new Free(activity, options)");
    if (!isWhole(uses, 1, FREE_USES_MAX)) {
      throw new CreditsError(`new Free(…, { uses }): a whole number of free uses from 1 to ${thousands(FREE_USES_MAX)}, e.g. Free.first("message", 20).`);
    }
    if (!Object.values(Period).includes(period)) throw new CreditsError("new Free(…, { period }): Period.EVER, Period.DAY or Period.MONTH.");
    this.activity = activity;
    this.period = period;
    this.per = per;
    this.uses = uses;
    Object.freeze(this);
  }

  /** Once for each person, for good. `per`: once per value of `charge(…, { key })`. */
  static once(activity, options) {
    const { per = null } = optionsOf(options, ["per"], "Free.once(activity, options)");
    return new Free(activity, { per });
  }

  /** The free trial: the first `uses` uses of `activity` are free for each person, for good. */
  static first(activity, uses, options) {
    const { per = null } = optionsOf(options, ["per"], "Free.first(activity, uses, options)");
    return new Free(activity, { per, uses: uses === undefined ? null : uses });
  }

  static daily(activity, options) {
    const { uses = 1 } = optionsOf(options, ["uses"], "Free.daily(activity, options)");
    return new Free(activity, { period: Period.DAY, uses });
  }

  static monthly(activity, options) {
    const { uses = 1 } = optionsOf(options, ["uses"], "Free.monthly(activity, options)");
    return new Free(activity, { period: Period.MONTH, uses });
  }
}

/**
 * A pack of credits and its prices: `cfa` in the CFA franc zone (XOF or XAF, same amount, mobile money), `eur`
 * elsewhere (card). A pack without `eur` is sold in the CFA zone only.
 */
export class Pack {
  /** @param {number} credits @param {{ cfa?: number | null, eur?: number | null, stars?: number | null }} prices */
  constructor(credits, prices) {
    const { cfa = null, eur = null, stars = null } = optionsOf(prices, ["cfa", "eur", "stars"], "new Pack(credits, prices)");
    if (!isWhole(credits, 1, CREDITS_MAX)) {
      throw new CreditsError("new Pack(credits, …): a whole number of credits from 1 to 1,000,000, e.g. new Pack(100, { cfa: 500 }).");
    }
    if (cfa === null && eur === null && stars === null) throw new CreditsError("new Pack(…) needs a price: new Pack(100, { cfa: 500, eur: 0.99, stars: 77 }).");
    if (stars !== null && !isWhole(stars, 1, 100_000)) throw new CreditsError("new Pack(…, { stars }) is a whole number of Telegram Stars, e.g. stars: 77.");
    if (cfa !== null && !isWhole(cfa, 1)) throw new CreditsError("new Pack(…, { cfa }) is a whole number of CFA francs, e.g. cfa: 500.");
    if (eur !== null && !(typeof eur === "number" && Number.isFinite(eur) && eur > 0)) {
      throw new CreditsError("new Pack(…, { eur }) is a price in euros above 0, e.g. eur: 0.99.");
    }
    this.credits = credits;
    this.cfa = cfa;
    this.eur = eur;
    this.stars = stars;
    Object.freeze(this);
  }

  /** The id of its button (`message.choice`): "credits_pack_100". */
  get id() {
    return `${PACK_PREFIX}${this.credits}`;
  }

  /** `{ amount, currency }` for a buyer in `country` (two letters), or null: not sold there. */
  priceIn(country) {
    const code = codeOf(country) ?? "";
    if (CFA_ZONE.has(code) && this.cfa !== null) return { amount: this.cfa, currency: XAF_ZONE.has(code) ? "XAF" : "XOF" };
    return this.eur !== null ? { amount: this.eur, currency: "EUR" } : null;
  }

  /** The same price in euros, or null. */
  eurosIn(country) {
    const price = this.priceIn(country);
    if (price === null) return null;
    return price.currency === "EUR" ? price.amount : price.amount * EUROS_PER_CFA;
  }
}

/**
 * The credits of a bot: `bot.credits(new Credits({ … }))`.
 *
 * `prices`: credits per activity (a lower-case name), the floor of the price. `packs`: what is sold. `free`: the free
 * uses. `validityDays`: the balance ends that many days after the last purchase (0: never). `messages`: the WhatsApp
 * bubbles an activity sends (measure them with `result.bubblesSent`): the price is then raised in the person's country
 * to cover them. `names`: how an activity is said to the person. `language`: "fr", "en", "es" or "de". `roundTo`: a
 * raised price is rounded up to it. `priceSetting`: the name of the setting that changes the prices.
 */
export class Credits {
  constructor(options) {
    const known = ["prices", "packs", "free", "validityDays", "messages", "names", "language", "roundTo", "priceSetting"];
    const { prices, packs = [], free = [], validityDays = 365, messages = {}, names = {}, language = "fr", roundTo = 5,
      priceSetting = PRICE_SETTING } = optionsOf(options, known, "new Credits(options)");
    if (!isObject(prices) || !Object.keys(prices).length) {
      throw new CreditsError("new Credits({ prices: { lesson: 5 } }): at least one activity and its price in credits.");
    }
    for (const [name, price] of Object.entries(prices)) {
      if (!NAME_RE.test(name)) throw new CreditsError(`Activity ${show(name)}: a lower-case name, letters, digits and _, e.g. "exam".`);
      if (!isWhole(price, 0, CREDITS_MAX)) throw new CreditsError(`The price of ${show(name)} is a whole number of credits from 0 to 1,000,000.`);
    }
    if (!Array.isArray(free) || free.some((one) => !(one instanceof Free) || !Object.hasOwn(prices, one.activity))) {
      throw new CreditsError("free: [Free.daily(\"lesson\")]: each Free names an activity of prices.");
    }
    if (!isObject(messages) || !isObject(names)) throw new CreditsError("messages and names are objects: messages: { exam: 84 }, names: { exam: \"A mock exam\" }.");
    for (const [name, n] of Object.entries(messages)) {
      if (!Object.hasOwn(prices, name) || !isWhole(n, 0)) {
        throw new CreditsError(`messages: { ${name}: 15 }: an activity of prices and a whole number of bubbles.`);
      }
    }
    if (!Array.isArray(packs) || packs.some((pack) => !(pack instanceof Pack))) {
      throw new CreditsError("packs: [new Pack(100, { cfa: 500, eur: 0.99 })]: Pack objects.");
    }
    if (new Set(packs.map((pack) => pack.credits)).size !== packs.length) {
      throw new CreditsError("Two packs with the same number of credits: one pack per size.");
    }
    if (!isWhole(validityDays, 0)) throw new CreditsError("validityDays: a whole number of days, 0 for a balance that never ends.");
    if (typeof language !== "string" || !Object.hasOwn(TEXTS, language)) throw new CreditsError(`language: one of ${Object.keys(TEXTS).sort().join(", ")}.`);
    if (!isWhole(roundTo, 1)) throw new CreditsError("roundTo: a whole number of credits, 1 or more.");
    this.prices = Object.freeze({ ...prices });
    this.packs = Object.freeze([...packs]);
    this.free = Object.freeze([...free]);
    this.validityDays = validityDays;
    this.messages = Object.freeze({ ...messages });
    this.names = Object.freeze({ ...names });
    this.language = language;
    this.roundTo = roundTo;
    this.priceSetting = priceSetting;
    Object.freeze(this);
  }

  /** @internal How the bot module, which does not import this file, knows a Credits. */
  get [Symbol.for("technas.credits")]() {
    return true;
  }

  /** The setting `bot.credits` declares: the prices, changed without deploying. @returns {Setting[]} */
  settings() {
    const fallback = Object.entries(this.prices).map(([name, price]) => `${name}=${price}`).join(" ");
    return [new Setting(this.priceSetting, { default: fallback.slice(0, 200),
      description: "Prix en crédits, « activité=prix » (pays=non : pas de plancher par pays)" })];
  }

  /** @internal The packs with a price in Stars, as products of `technas/sales` (the bot adds them by itself). */
  starProducts(language) {
    const word = WORDS[String(language ?? this.language).slice(0, 2)] ?? WORDS.en;
    return this.packs.filter((pack) => pack.stars !== null).map((pack) => new Product(pack.id, `${pack.credits} ${word}`, { stars: pack.stars }));
  }

  /** @internal `ctx.credits`. */
  view(ctx) {
    return new CreditsView(ctx, this);
  }
}


// ── The sentences ────────────────────────────────────────────────────────────

const TEXTS = Object.freeze({
  fr: {
    short: "{what} coûte *{price} crédits*, et ton solde est de *{balance} crédit{s}*.",
    buy: "Acheter des crédits",
    menu: "Menu",
    next: "Que veux-tu faire maintenant ?",
    balance: "💳 Ton solde : *{balance} crédit{s}*.",
    until: " Valable jusqu'au {date}.",
    packs: "💳 *Acheter des crédits*\n\n{balance}\n\nLes paquets :\n{lines}",
    pack: "• *{credits} crédits* : {price}",
    pick: "Quel paquet veux-tu ?",
    none: "Aucun paquet n'est proposé dans ton pays pour le moment.",
    link: "Voici ton lien de paiement pour *{credits} crédits* ({price}) :\n{url}",
    paid: "✅ Paiement reçu : *+{credits} crédits*. Ton solde : *{balance} crédits*.",
  },
  en: {
    short: "{what} costs *{price} credits*, and your balance is *{balance} credit{s}*.",
    buy: "Buy credits",
    menu: "Menu",
    next: "What would you like to do now?",
    balance: "💳 Your balance: *{balance} credit{s}*.",
    until: " Valid until {date}.",
    packs: "💳 *Buy credits*\n\n{balance}\n\nThe packs:\n{lines}",
    pack: "• *{credits} credits*: {price}",
    pick: "Which pack would you like?",
    none: "No pack is offered in your country for now.",
    link: "Here is your payment link for *{credits} credits* ({price}):\n{url}",
    paid: "✅ Payment received: *+{credits} credits*. Your balance: *{balance} credits*.",
  },
  es: {
    short: "{what} cuesta *{price} créditos* y tu saldo es de *{balance} crédito{s}*.",
    buy: "Comprar créditos",
    menu: "Menú",
    next: "¿Qué quieres hacer ahora?",
    balance: "💳 Tu saldo: *{balance} crédito{s}*.",
    until: " Válido hasta el {date}.",
    packs: "💳 *Comprar créditos*\n\n{balance}\n\nLos paquetes:\n{lines}",
    pack: "• *{credits} créditos*: {price}",
    pick: "¿Qué paquete quieres?",
    none: "Por ahora no hay ningún paquete en tu país.",
    link: "Aquí tienes tu enlace de pago para *{credits} créditos* ({price}):\n{url}",
    paid: "✅ Pago recibido: *+{credits} créditos*. Tu saldo: *{balance} créditos*.",
  },
  de: {
    short: "{what} kostet *{price} Credits*, dein Guthaben beträgt *{balance} Credit{s}*.",
    buy: "Credits kaufen",
    menu: "Menü",
    next: "Was möchtest du jetzt tun?",
    balance: "💳 Dein Guthaben: *{balance} Credit{s}*.",
    until: " Gültig bis {date}.",
    packs: "💳 *Credits kaufen*\n\n{balance}\n\nDie Pakete:\n{lines}",
    pack: "• *{credits} Credits*: {price}",
    pick: "Welches Paket möchtest du?",
    none: "In deinem Land wird gerade kein Paket angeboten.",
    link: "Hier ist dein Zahlungslink für *{credits} Credits* ({price}):\n{url}",
    paid: "✅ Zahlung erhalten: *+{credits} Credits*. Dein Guthaben: *{balance} Credits*.",
  },
});

const fill = (text, values) => text.replace(/\{([a-z]+)\}/g, (_, name) => String(values[name]));

// Two decimals, rounded as python rounds them: the nearest, and to the even one on an exact tie (0.125 → 0.12).
function twoDecimals(value) {
  const tie = Number.isInteger(value * 8) && (value * 8) % 2 !== 0;
  if (!tie) return value.toFixed(2);
  const below = Math.floor(value * 100);
  return ((below % 2 === 0 ? below : below + 1) / 100).toFixed(2);
}

const WORDS = Object.freeze({ fr: "crédits", en: "credits", es: "créditos", pt: "créditos", de: "Credits", it: "crediti" });

function moneyText(amount, currency) {
  if (currency === "XTR") return `${amount} Stars`;
  if (currency === "EUR") return `${twoDecimals(amount).replace(".", ",")} €`;
  return `${String(Math.trunc(amount)).replace(/\B(?=(\d{3})+$)/g, " ")} FCFA`;
}

// An amount as python writes it in the profile: "500" in CFA francs, "0.99" and "6.0" in euros.
const amountText = (amount, currency) => (currency === "EUR" && Number.isInteger(amount) ? `${amount}.0` : String(amount));


// ── What a turn sees ─────────────────────────────────────────────────────────

/** Why a charge was accepted or not. */
export const Reason = Object.freeze({
  /** The price was taken. */
  PAID: "paid",
  /** A free use (`Free.once`, `first`, `daily`, `monthly`). */
  FREE: "free",
  /** The price is 0. */
  ZERO: "zero",
  /** `charge(…, { offered: true })`: your code offers it. */
  OFFERED: "offered",
  /** Not enough credits: nothing was taken. */
  INSUFFICIENT: "insufficient",
});

/**
 * What `ctx.credits.charge` says. `ok`: the activity may start (the price is already taken). `reply`: when `ok` is
 * false, the answer to send (price, balance, buttons).
 */
export class Charge {
  #refund;

  /** @internal Given by `ctx.credits.charge`. */
  constructor({ ok, activity, price, reason, balance, reply = null, reference = "" }, refund = null) {
    this.ok = ok;
    this.activity = activity;
    /** What was taken (0 for a free use), or what is missing when `ok` is false. */
    this.price = price;
    this.reason = reason;
    this.balance = balance;
    this.reply = reply;
    this.reference = reference;
    this.#refund = refund;
    Object.freeze(this);
  }

  /** Give back what this charge took (once): the credits, or the free use. True if something came back. */
  refund() {
    return this.#refund ? this.#refund(this) : false;
  }
}

const nowOf = (ctx) => Math.floor(ctx.now().date.getTime() / 1000);
const dateOf = (seconds) => new Date(seconds * 1000);

function codeOf(country) {
  if (country === null || country === undefined) return null;
  return String(country.code ?? country).toUpperCase();
}

// A number the profile holds. One that cannot be read stops the turn: writing 0 over it would erase what was paid.
function wholeOf(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return 0;
  const number = typeof value === "number" || (typeof value === "string" && /^\s*[+-]?\d+\s*$/.test(value)) ? Number(value) : NaN;
  if (!Number.isFinite(number)) throw new CreditsError(`The balance kept in the profile ("${PROFILE_KEY}") cannot be read: ${show(value)}.`);
  return Math.trunc(number);
}

// The free uses already taken in the period `stamp`. Stored as the stamp alone for one use, then "<stamp>#<n>".
function freeUsed(value, stamp) {
  if (typeof value !== "string") return 0;
  const [seen, ...rest] = value.split("#");
  if (seen !== stamp) return 0;
  const n = rest.join("#");
  return /^\d+$/.test(n) && Number(n) > 0 ? Number(n) : 1;
}

const freeMark = (stamp, used) => (used <= 1 ? stamp : `${stamp}#${used}`);

/** Is this person on Telegram? Their id says so (`telegram-…`), on every event. */
const onTelegram = (ctx) => String(ctx.user?.phone ?? "").startsWith("telegram-");

/** `ctx.credits`: the credits of the person of this turn. */
export class CreditsView {
  #ctx;
  #declared;

  /** @internal Given by the context: read `ctx.credits`. */
  constructor(ctx, declared) {
    this.#ctx = ctx;
    this.#declared = declared;
  }

  // ── the store (the profile): the shape technas-python reads and writes ──
  // s: the balance; j: the ledger [when, credits, what, reference]; d: the references already credited; a: the payment
  // links not paid yet, reference → [credits, when, amount, currency]; f: the free uses taken; x: the last purchase;
  // m: the counters of the month, added up by Technas for the Console. Technas reads this shape too, to add up two turns of
  // the same person played at the same time: a key, a code (purchase, expired, refund) or a move never changes on one side only.
  #read() {
    const c = copyOf(this.#ctx.profile.get(PROFILE_KEY));
    c.s = wholeOf(c.s);
    for (const key of ["j", "d"]) c[key] = listOf(c[key]);
    for (const key of ["a", "f", "m"]) c[key] = copyOf(c[key]);
    const days = this.#declared.validityDays;
    if (days && c.s > 0 && typeof c.x === "number" && nowOf(this.#ctx) - Math.trunc(c.x) > days * DAY_S) {
      this.#move(c, -c.s, "expired", "");
      c.s = 0;
      this.#write(c);
    }
    return c;
  }

  #write(c) {
    c.j = c.j.slice(-LEDGER_MAX);
    c.d = c.d.slice(-DONE_MAX);
    const kept = {};
    for (const [key, value] of Object.entries(c)) {
      if (value === null || value === undefined || (typeof value === "object" && !Object.keys(value).length)) continue;
      kept[key] = isObject(value) ? { ...value } : value;
    }
    this.#ctx.profile[PROFILE_KEY] = kept;
  }

  #move(c, delta, code, reference) {
    const now = nowOf(this.#ctx);
    c.j.push([now, delta, code, cut(reference, 40)]);
    // The ledger keeps only the last moves: the month is counted apart (bought, used per activity, offered, expired).
    const month = dateOf(now).toISOString().slice(0, 7);
    const m = c.m.k === month ? c.m : { k: month };
    if (code === "purchase" || code === "returned") m.a = wholeOf(m.a) + delta;
    else if (code === "expired") m.e = wholeOf(m.e) - delta;
    else if (code !== "refund" && delta >= 0) m.o = wholeOf(m.o) + delta;
    else {                                                   // used (negative) or refunded (positive), per activity
      const per = copyOf(m.u);
      const activity = cut(code !== "refund" ? code : reference.includes("-") ? reference.slice(0, reference.lastIndexOf("-")) : "refund", 24);
      per[activity] = wholeOf(per[activity]) - delta;
      m.u = Object.fromEntries(Object.entries(per).filter(([, n]) => n));
    }
    c.m = m;
  }

  // ── reading ──
  /** The credits this person has now. */
  get balance() {
    return this.#read().s;
  }

  /** When the balance ends (`validityDays` after the last purchase), a Date, or null. */
  get expiresAt() {
    const { x } = this.#read();
    const days = this.#declared.validityDays;
    return days && typeof x === "number" ? dateOf(Math.trunc(x) + days * DAY_S) : null;
  }

  /** The last movements, oldest first: `{ when, credits, what, reference }`. */
  ledger() {
    return this.#read().j.map(([when, credits, what, reference]) => ({ when: dateOf(when), credits, what, reference }));
  }

  #known(activity) {
    if (typeof activity !== "string" || !Object.hasOwn(this.#declared.prices, activity)) {
      throw new CreditsError(`${show(activity)} is not an activity of new Credits({ prices }): ${Object.keys(this.#declared.prices).join(", ")}.`);
    }
  }

  /**
   * The price of `activity` for this person: the setting (or `prices`), raised in their country to cover the messages
   * it sends. 0 stays 0.
   */
  price(activity) {
    this.#known(activity);
    const { prices, messages, packs, priceSetting, roundTo } = this.#declared;
    const text = this.#ctx.settings.get(priceSetting);
    const base = readPrices(text, prices).get(activity) ?? prices[activity];
    if (base === 0 || !floorOn(text) || !messages[activity]) return base;
    const country = codeOf(this.#ctx.user?.country);
    // The euros one credit brings, at the cheapest pack of the country.
    const values = packs.map((pack) => (pack.eurosIn(country) ?? 0) / pack.credits).filter((value) => value > 0);
    if (!values.length) return base;
    const cost = messages[activity] * (country !== null && Object.hasOwn(MESSAGE_PRICES, country) ? MESSAGE_PRICES[country] : DEAREST_MESSAGE);
    return Math.max(base, roundTo * Math.ceil(cost / Math.min(...values) / roundTo));
  }

  // ── spending ──
  /**
   * BEFORE an activity: a free use if one is left, else the price taken now (the activity is never cut for want of
   * credits later). Not enough credits: `ok` is false, nothing is taken, `reply` is ready. Nothing to await.
   *
   * @param {string} activity
   * @param {{ key?: unknown, offered?: boolean, language?: string }} [options] key: for `Free.once(…, { per })`, the
   *   value it is counted for (a language, a level…); offered: your code offers this one
   * @returns {Charge}
   */
  charge(activity, options) {
    const { key = null, offered = false, language = null } = optionsOf(options, ["key", "offered", "language"], "ctx.credits.charge(activity, options)");
    const price = this.price(activity);
    const c = this.#read();
    const now = nowOf(this.#ctx);
    const accepted = (taken, reason, slot = null) => new Charge(
      { ok: true, activity, price: taken, reason, balance: c.s, reference: `${activity}-${now}` }, (charge) => this.#refund(charge, slot));
    if (offered) return accepted(0, Reason.OFFERED);
    for (const free of this.#declared.free) {
      if (free.activity !== activity) continue;
      const { stamp, slot } = freeSlot(free, key, now);
      const used = freeUsed(c.f[slot], stamp);
      if (used < free.uses) {
        c.f[slot] = freeMark(stamp, used + 1);
        this.#write(c);
        return accepted(0, Reason.FREE, slot);
      }
    }
    if (price === 0) return accepted(0, Reason.ZERO);
    if (c.s < price) {
      return new Charge({ ok: false, activity, price, reason: Reason.INSUFFICIENT, balance: c.s, reply: this.#shortReply(activity, price, c.s, language) });
    }
    c.s -= price;
    this.#move(c, -price, activity, `${activity}-${now}`);
    this.#write(c);
    return accepted(price, Reason.PAID);
  }

  /**
   * How many free uses of `activity` this person still has now (all the `Free` of the activity added up): what a bot
   * says before the trial ends (« il te reste 3 messages offerts »).
   *
   * @param {string} activity @param {{ key?: unknown }} [options]
   */
  freeLeft(activity, options) {
    const { key = null } = optionsOf(options, ["key"], "ctx.credits.freeLeft(activity, options)");
    this.#known(activity);
    const c = this.#read();
    const now = nowOf(this.#ctx);
    return this.#declared.free.filter((free) => free.activity === activity).reduce((left, free) => {
      const { stamp, slot } = freeSlot(free, key, now);
      return left + Math.max(0, free.uses - freeUsed(c.f[slot], stamp));
    }, 0);
  }

  #refund(charge, slot) {
    const c = this.#read();
    const reference = cut(charge.reference, 40);
    if (c.j.some((move) => move[2] === "refund" && move[3] === reference)) return false;
    if (charge.price > 0) c.s += charge.price;
    else if (slot !== null && slot in c.f) {
      const stamp = String(c.f[slot]).split("#")[0];
      const left = freeUsed(c.f[slot], stamp) - 1;
      if (left > 0) c.f[slot] = freeMark(stamp, left);
      else delete c.f[slot];
    } else return false;
    this.#move(c, charge.price, "refund", charge.reference);
    this.#write(c);
    return true;
  }

  /**
   * Credits your code offers (a trial, a referral, a gesture), once per `reference`. True if added.
   *
   *   ctx.credits.grant(30, "welcome", "welcome-1");
   */
  grant(credits, reason, reference) {
    if (!isWhole(credits, 1)) throw new CreditsError("grant(credits, …): a whole number of credits, 1 or more.");
    if (typeof reference !== "string" || !reference) {
      throw new CreditsError("grant(credits, reason, reference): the reference is a text that names this gift, so it is never given twice.");
    }
    const c = this.#read();
    if (c.d.includes(reference)) return false;
    c.d.push(reference);
    c.s += credits;
    this.#move(c, credits, cut(String(reason ?? ""), 16) || "grant", reference);
    this.#write(c);
    return true;
  }

  // ── buying ──
  /**
   * The packs sold in this person's country: `{ pack, amount, currency }`. None on Telegram, which only allows its own
   * Stars for digital goods: a bot that sells there another way gets closed.
   */
  packs() {
    if (onTelegram(this.#ctx)) {
      return this.#ctx[SALES_MARK] ? this.#declared.packs.filter((pack) => pack.stars !== null).map((pack) => ({ pack, amount: pack.stars, currency: "XTR" })) : [];
    }
    const country = this.#ctx.user?.country;
    return this.#declared.packs.flatMap((pack) => {
      const price = pack.priceIn(country);
      return price ? [{ pack, ...price }] : [];
    });
  }

  /** The balance in a sentence, with the day it ends. */
  balanceText(options) {
    const { language = null } = optionsOf(options, ["language"], "ctx.credits.balanceText(options)");
    const t = this.#texts(language);
    const { s } = this.#read();
    const end = this.expiresAt;
    const until = end && s > 0 ? fill(t.until, { date: end.toISOString().slice(0, 10).split("-").reverse().join("/") }) : "";
    return fill(t.balance, { balance: s, s: s > 1 ? "s" : "" }) + until;
  }

  /** The answer that lists the packs of this country, one button each (`message.choice` = `pack.id`). */
  packsReply(options) {
    const { language = null } = optionsOf(options, ["language"], "ctx.credits.packsReply(options)");
    const t = this.#texts(language);
    const sold = this.packs();
    if (!sold.length) return Reply.text(t.none);
    const lines = sold.map(({ pack, amount, currency }) => fill(t.pack, { credits: pack.credits, price: moneyText(amount, currency) })).join("\n");
    return Reply.text(fill(t.packs, { balance: this.balanceText({ language }), lines }))
      .choices(t.pick, ...sold.map(({ pack }) => new Choice(pack.id, String(pack.credits))));
  }

  /** The pack a button named (`message.choice`), if it is sold in this country, or null. */
  packOf(choice) {
    return this.packs().find(({ pack }) => pack.id === choice)?.pack ?? null;
  }

  /**
   * Ask Technas Pay for a payment link for `pack`, note it as pending, and give the answer with the link. Credited only
   * by `settle`. Mobile money in the CFA zone, card elsewhere. The one method to await: return only once it is done.
   *
   *   return await ctx.credits.checkout(pack, { pay: ctx.technas.pay, customer: new Customer({ email, name }) });
   *
   * @param {Pack} pack
   * @param {{ pay: object, customer: object, reference?: string, language?: string }} options the other options go to
   *   `pay.payments.create` (`returnUrl`, `description`…)
   * @returns {Promise<Reply>}
   */
  async checkout(pack, options) {
    if (!(pack instanceof Pack)) throw new CreditsError("ctx.credits.checkout(pack, …): a Pack, e.g. ctx.credits.packOf(message.choice).");
    // On Telegram: the invoice in Stars of the pack, credited by itself once paid. `pay` and `customer` are not needed.
    if (onTelegram(this.#ctx) && this.packs().some((one) => one.pack.id === pack.id)) return this.#ctx.sales.request(pack.id).reply;
    if (onTelegram(this.#ctx)) {
      throw new CreditsError("Nothing can be sold on Telegram: it only allows its own Stars for digital goods, and closes a bot that "
        + "takes another payment. ctx.credits.packs() is empty there: show no pack, no price and no payment link when "
        + "message.channel is Channel.TELEGRAM. To sell there: new Pack(…, { stars: 77 }), then open the Stars of the bot.");
    }
    if (!isObject(options) || typeof options.pay?.payments?.create !== "function" || !options.customer) {
      throw new CreditsError("ctx.credits.checkout(pack, { pay: ctx.technas.pay, customer: new Customer({ email, name }) }): `pay` and `customer` are required.");
    }
    const { pay, customer, reference: given = null, language = null, ...more } = options;
    const price = pack.priceIn(this.#ctx.user?.country);
    if (price === null) throw new CreditsError(`The pack of ${pack.credits} credits is not sold in this country.`);
    const { amount, currency } = price;
    if (currency === "EUR" && Number(amount.toFixed(2)) !== amount) {
      throw new CreditsError(`The pack of ${pack.credits} credits costs ${amount} EUR: a price in euros has 2 decimals at most.`);
    }
    // Technas Pay gives the SAME payment for the same reference: two people who buy in the same second need two references.
    const reference = given || `cr-${nowOf(this.#ctx)}-${pack.credits}-${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
    const payment = await pay.payments.create({ ...more, amount, currency, reference, customer, method: currency === "EUR" ? "card" : "mobile_money" });
    // Read AFTER the call: what the turn wrote in the profile meanwhile is kept.
    const c = this.#read();
    c.a[reference] = [pack.credits, nowOf(this.#ctx), amountText(amount, currency), currency];
    while (Object.keys(c.a).length > PENDING_MAX) {
      delete c.a[Object.keys(c.a).reduce((oldest, one) => (c.a[one][1] < c.a[oldest][1] ? one : oldest))];
    }
    this.#write(c);
    return Reply.text(fill(this.#texts(language).link, { credits: pack.credits, price: moneyText(amount, currency), url: payment?.checkoutUrl || payment?.url || "" }));
  }

  /** Payment links not paid yet: reference → `{ credits, when, amount, currency }`. */
  pending() {
    return Object.fromEntries(Object.entries(this.#read().a).map(([reference, [credits, when, amount, currency]]) =>
      [reference, { credits, when: dateOf(when), amount: Number(amount), currency }]));
  }

  /**
   * What Technas Pay says of `reference` (a webhook, or `await pay.payments.getByReference(reference)`): credits the
   * pack ONCE when `status` is "completed" and the amount and currency are those asked. Gives the credits added, or
   * null (not paid, unknown, already credited, or a different amount).
   *
   *   const paid = await ctx.technas.pay.payments.getByReference(reference);
   *   const added = ctx.credits.settle(reference, paid.status, paid.amount, paid.currency);
   *
   * @returns {number | null}
   */
  settle(reference, status, amount, currency) {
    const c = this.#read();
    if (status !== "completed" || c.d.includes(reference) || !(reference in c.a)) return null;
    const [credits, , asked, askedCurrency] = c.a[reference];
    const paid = numberOf(amount);
    const paidIn = currency?.code ?? currency;
    if (paid === null || paid !== numberOf(asked) || (askedCurrency && paidIn && paidIn !== askedCurrency)) return null;
    delete c.a[reference];
    c.d.push(reference);
    c.s += wholeOf(credits);
    c.x = nowOf(this.#ctx);                                  // the validity starts again from this purchase
    this.#move(c, wholeOf(credits), "purchase", reference);
    this.#write(c);
    return wholeOf(credits);
  }

  /** @internal A pack paid in Stars, or given back: moves the balance once. Its sentence, or null: not a pack. */
  [SALES_MARK](sale, paid) {
    const pack = this.#declared.packs.find((one) => one.stars !== null && one.id === sale.product);
    if (!pack) return null;
    const c = this.#read();
    const reference = paid ? sale.id : `r-${sale.id}`;
    if (!c.d.includes(reference)) {
      const moved = paid ? pack.credits : -Math.min(pack.credits, c.s);      // never below zero
      c.d.push(reference);
      c.s += moved;
      if (paid) c.x = nowOf(this.#ctx);
      if (moved) this.#move(c, moved, paid ? "purchase" : "returned", reference);
      this.#write(c);
    }
    return Reply.text(paid ? this.paidText(pack.credits) : this.balanceText());
  }

  /** « Payment received », with the new balance. */
  paidText(credits, options) {
    const { language = null } = optionsOf(options, ["language"], "ctx.credits.paidText(credits, options)");
    return fill(this.#texts(language).paid, { credits, balance: this.balance });
  }

  // ── sentences ──
  #texts(language) {
    const asked = String(language || this.#declared.language).slice(0, 2);
    return Object.hasOwn(TEXTS, asked) ? TEXTS[asked] : TEXTS[this.#declared.language];
  }

  #shortReply(activity, price, balance, language) {
    const t = this.#texts(language);
    const what = Object.hasOwn(this.#declared.names, activity) ? this.#declared.names[activity] : activity;
    return Reply.text(fill(t.short, { what, price, balance, s: balance > 1 ? "s" : "" }))
      .choices(t.next, ...(this.packs().length ? [new Choice(BUY_CHOICE, t.buy)] : []), new Choice(MENU_CHOICE, t.menu));
  }
}

// The period a free use is counted in, and where it is kept: "lesson:day", "test:ever:en".
function freeSlot(free, key, now) {
  const day = dateOf(now).toISOString().slice(0, 10);
  const stamp = free.period === Period.EVER ? "1" : free.period === Period.DAY ? day : day.slice(0, 7);
  return { stamp, slot: `${free.activity}:${free.period}${free.per && key !== null ? `:${cut(String(key), 24)}` : ""}` };
}

// An amount to compare, to the cent; null when it is not a number (never 0 for a missing one).
function numberOf(value) {
  if (typeof value === "string" && !/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(value)) return null;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(value);
  return Number.isFinite(number) ? twoDecimals(number) : null;
}

// "lesson=5 exam=60" → lesson: 5, exam: 60. An unknown name or a bad number is IGNORED (that activity keeps its
// declared price: never 0 by mistake).
function readPrices(text, known) {
  const read = new Map();
  if (typeof text !== "string") return read;
  for (const piece of text.trim().toLowerCase().split(/[\s,;]+/)) {
    const at = piece.indexOf("=");
    const [name, value] = [piece.slice(0, at), piece.slice(at + 1)];
    if (at > 0 && Object.hasOwn(known, name) && /^\d{1,7}$/.test(value) && Number(value) <= CREDITS_MAX) read.set(name, Number(value));
  }
  return read;
}

const floorOn = (text) => !(typeof text === "string" && /(?:^|[\s,;])pays=non(?:$|[\s,;])/.test(text.trim().toLowerCase()));
