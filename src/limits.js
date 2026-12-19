// A limit reached is a typed error, never raw JSON (18/12/2026). Every limit that can stop a bot or a call is
// shown in the Console (Developers › Limits); a call that hits one throws `LimitReached`, whatever the product,
// with the limit as a constant. `LimitReached` is also a `TechnasError` (and `PayLimitReached` a `TechnasPayError`):
// code that already catches those keeps working. `err instanceof LimitReached` is true for both.

/** The limits, with the codes the Console shows. */
export const Limit = Object.freeze({
  // WhatsApp messages (per person: the bot stops answering that person until midnight UTC)
  MESSAGES_PER_PERSON_DAY: "messages_per_person_day",
  TEAM_MESSAGES_PER_PERSON_DAY: "team_messages_per_person_day",
  BURST_PER_PERSON: "burst_per_person",
  MESSAGE_SIZE: "message_size",
  HANDOFF_NOTICES_PER_HOUR: "handoff_notices_per_hour",
  // AI
  AI_TOKENS_PER_DAY: "ai_tokens_per_day",
  AI_CREDITS: "ai_credits",
  // Hosted bots and functions
  FUNCTION_CALLS_PER_DAY: "function_calls_per_day",
  FUNCTION_CALLS_PER_MINUTE: "function_calls_per_minute",
  FUNCTION_CONCURRENT_CALLS: "function_concurrent_calls",
  PENDING_REMINDERS: "pending_reminders",
  // Web addresses of hosted bots
  WEB_REQUESTS_PER_DAY: "web_requests_per_day",
  WEB_REQUESTS_PER_MINUTE: "web_requests_per_minute",
  WEB_REQUESTS_PER_VISITOR_MINUTE: "web_requests_per_visitor_minute",
  // API
  API_REQUESTS_PER_MINUTE: "api_requests_per_minute",
  SANDBOX_REQUESTS_PER_MINUTE: "sandbox_requests_per_minute",
  SANDBOX_REQUESTS_PER_DAY: "sandbox_requests_per_day",
  // Technas Pay
  COLLECT_CAP_INDIVIDUAL: "collect_cap_individual",
});

export const Period = Object.freeze({ MINUTE: "minute", HOUR: "hour", DAY: "day", MONTH: "month" });

// The error codes that mean "a limit was reached" when the server names no limit.
const CODES = new Set(["rate_limited", "sandbox_rate_limited", "too_many_requests", "limit_reached"]);

/** @internal Whether a refusal is a limit reached: a 429, or a body that names a limit. */
export function isLimit(status, data) {
  if (status === 429) return true;
  return data !== null && typeof data === "object" && (Boolean(data.limit_code) || CODES.has(data.code));
}

function whole(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.trunc(raw);
  if (typeof raw === "string" && /^\s*\d+\s*$/.test(raw)) return Number(raw.trim());
  return null;
}

/** @internal Sets `limit`, `value`, `period`, `retryAfter` from the body of the refusal and the Retry-After header. */
export function fill(error, data, retryAfter) {
  const body = data !== null && typeof data === "object" ? data : {};
  error.isLimitReached = true;
  error.limit = typeof body.limit_code === "string" && body.limit_code ? body.limit_code : null;
  error.value = whole(body.limit);
  error.period = typeof body.period === "string" && body.period ? body.period : null;
  error.retryAfter = whole(retryAfter) ?? whole(body.retry_after);
  return error;
}

export { LimitReached } from "./whatsapp.js";

// ── The envelope of the account: thresholds, automatic top-up, the text at a limit (0.23.0) ──────────────────────

const wholeIn = (n, low, high) => typeof n === "number" && Number.isInteger(n) && n >= low && n <= high;

/**
 * A point where the envelope of the account tells you: `Threshold.percent(20)` (20 % of the envelope left) or
 * `Threshold.messages(100)` (100 messages left). Never a plain object, never a bare number. `Seuil.pourcentage(20)`
 * is the same object in French. Each threshold fires once a month, and again after a top-up.
 */
export class Threshold {
  constructor(kind, value) {
    if (kind === "percent" ? !wholeIn(value, 1, 99) : kind === "messages" ? !wholeIn(value, 1, 1_000_000) : true) {
      throw new RangeError(kind === "messages" ? `Threshold.messages(n) takes a whole number from 1 to 1,000,000 (got ${value}).`
        : `Threshold.percent(n) takes a whole number from 1 to 99 (got ${value}).`);
    }
    this.kind = kind;
    this.value = value;
    Object.freeze(this);
  }
  static percent(n) { return new Threshold("percent", n); }
  static pourcentage(n) { return new Threshold("percent", n); }
  static messages(n) { return new Threshold("messages", n); }
  /** As the hub reads it, in the manifest of a bot. */
  toWire() { return this.kind === "percent" ? { pourcentage: this.value } : { messages: this.value }; }
  toApi() { return { [this.kind]: this.value }; }
  equals(other) { return other instanceof Threshold && other.kind === this.kind && other.value === this.value; }
  toString() { return `Threshold.${this.kind}(${this.value})`; }
  static parse(raw) {
    if (raw === null || typeof raw !== "object") return null;
    for (const kind of ["percent", "messages"]) {
      if (Number.isInteger(raw[kind])) { try { return new Threshold(kind, raw[kind]); } catch { return null; } }
    }
    return null;
  }
}

/** `Threshold` in French: `Seuil.pourcentage(20)`, `Seuil.messages(100)`. */
export const Seuil = Threshold;

/** How the automatic top-up pays: CARD (the card kept by Stripe, a receipt each time) or MOBILE_MONEY (a request to confirm, never by itself). */
export const TopUpMethod = Object.freeze({ CARD: "card", MOBILE_MONEY: "mobile_money" });

function euros(name, v, low, high) {
  if (typeof v !== "number" || !Number.isFinite(v) || v < low || v > high) {
    throw new RangeError(`${name} is an amount in euros from ${low} to ${high} (got ${v}).`);
  }
  return Math.round(v * 100) / 100;
}

/**
 * The automatic top-up of the credits: at `threshold`, `amountEur` more, never past `monthlyCapEur` in a month
 * (required: there is no default amount). `new RechargeAuto({ seuil, montant, plafondParMois })` in French.
 */
export class AutoTopUp {
  constructor({ threshold, amountEur, monthlyCapEur, method = TopUpMethod.CARD } = {}) {
    if (!(threshold instanceof Threshold)) throw new TypeError("AutoTopUp({ threshold }) is a Threshold, e.g. Threshold.percent(30).");
    if (monthlyCapEur === undefined) throw new TypeError("AutoTopUp({ monthlyCapEur }) is required: the most it may top up in a month.");
    this.threshold = threshold;
    this.amountEur = euros("AutoTopUp({ amountEur })", amountEur, 1, 1000);
    this.monthlyCapEur = euros("AutoTopUp({ monthlyCapEur })", monthlyCapEur, 1, 10000);
    if (this.monthlyCapEur < this.amountEur) throw new RangeError("AutoTopUp({ monthlyCapEur }) is at least amountEur.");
    if (!Object.values(TopUpMethod).includes(method)) throw new RangeError("AutoTopUp({ method }) is TopUpMethod.CARD or TopUpMethod.MOBILE_MONEY.");
    this.method = method;
    Object.freeze(this);
  }
  toApi() {
    return { threshold: this.threshold.toApi(), amount_eur: this.amountEur, monthly_cap_eur: this.monthlyCapEur, method: this.method };
  }
  static parse(raw) {
    const threshold = Threshold.parse(raw?.threshold);
    if (!threshold) return null;
    try {
      return new AutoTopUp({ threshold, amountEur: raw.amount_eur, monthlyCapEur: raw.monthly_cap_eur, method: raw.method ?? TopUpMethod.CARD });
    } catch { return null; }
  }
}

/** `AutoTopUp` in French: `new RechargeAuto({ seuil: Seuil.pourcentage(30), montant: 20, plafondParMois: 60 })`. */
export class RechargeAuto extends AutoTopUp {
  constructor({ seuil, montant, plafondParMois, moyen = TopUpMethod.CARD } = {}) {
    super({ threshold: seuil, amountEur: montant, monthlyCapEur: plafondParMois, method: moyen });
  }
}

/**
 * What a person gets past a limit, without writing a function: `new LimitMessage("See you tomorrow!", { times: 1 })`.
 * `times` (1 to 5): how many times one person gets it in a period; then silence. A `bot.onLimit` comes first. This
 * refusal does not count in the limit of the person. `new MessageDeLimite("À demain !", { fois: 1 })` in French.
 */
export class LimitMessage {
  constructor(text, { times = 1 } = {}) {
    if (typeof text !== "string" || !text.trim() || text.trim().length > 1000) throw new RangeError("LimitMessage(text) is a text of 1 to 1000 characters.");
    if (!wholeIn(times, 1, 5)) throw new RangeError(`LimitMessage(text, { times }) is a whole number from 1 to 5 (got ${times}).`);
    this.text = text.trim();
    this.times = times;
    Object.freeze(this);
  }
  toWire() { return { texte: this.text, fois: this.times }; }
}

/** `LimitMessage` in French. */
export class MessageDeLimite extends LimitMessage {
  constructor(texte, { fois = 1 } = {}) { super(texte, { times: fois }); }
}

// ── The countries a bot serves (19/12/2026) ─────────────────────────────────

const COUNTRY_CODES = ("AE AF AL AM AO AR AT AU AZ BD BE BF BG BH BI BJ BO BR BW BY CA CG CH CI CL CM CN CO CR CZ DE DK DO DZ EC EG ER ES "
  + "ET FI FR GA GB GE GH GM GR GT GW HK HN HR HT HU ID IE IL IN IQ IT JM JO JP KE KH KW KZ LA LB LK LR LS LT LV LY MA "
  + "MD MG MK ML MN MR MW MX MY MZ NA NE NG NI NL NO NP NZ OM PA PE PG PH PK PL PR PT PY QA RO RS RU RW SA SD SE SG SI "
  + "SK SL SN SO SS SV SZ TD TG TH TJ TM TN TR TW TZ UA UG US UY UZ VE VN YE ZA ZM ZW").split(" ");

/** A country, by its ISO code: `Country.TG`. The same table as the prices; `Pays` in French. */
export const Country = Object.freeze(Object.fromEntries(COUNTRY_CODES.map((c) => [c, c])));
export const Pays = Country;

function codes(given, what) {
  if (!given.length) throw new Error(`${what}(Country.TG, ...): at least one country.`);
  for (const c of given) {
    if (typeof c !== "string" || !Object.prototype.hasOwnProperty.call(Country, c)) {
      throw new Error(`${what} takes Country.XX (got ${JSON.stringify(c)}).`);
    }
  }
  return [...new Set(given)].sort();
}

/** Only these countries reach the bot: `bot.countries(new Allowed(Country.TG, Country.BJ))`. */
export class Allowed { constructor(...countries) { this.countries = codes(countries, "Allowed"); Object.freeze(this); } }
/** Every country but these: `bot.countries(new Blocked(Country.FR))`. */
export class Blocked { constructor(...countries) { this.countries = codes(countries, "Blocked"); Object.freeze(this); } }
/** Refuses every country whose message costs more: `new MaxPricePerMessage({ eur: 0.01 })`. */
export class MaxPricePerMessage {
  constructor({ eur } = {}) {
    if (typeof eur !== "number" || !(eur > 0 && eur <= 1)) throw new Error("MaxPricePerMessage({ eur }) is a price in euros, above 0 and at most 1.");
    this.eur = eur;
    Object.freeze(this);
  }
}
export class Autorises extends Allowed {}
export class Interdits extends Blocked {}
export class PrixMaxParMessage extends MaxPricePerMessage { constructor({ euros } = {}) { super({ eur: euros }); } }

/** The `pays` field of the manifest. */
export function countriesToWire(rules, message) {
  const wire = {};
  for (const rule of rules) {
    if (rule instanceof Allowed || rule instanceof Blocked) {
      if (wire.autorises || wire.interdits) throw new Error("One Allowed(...) OR one Blocked(...), not both and not twice.");
      wire[rule instanceof Allowed ? "autorises" : "interdits"] = [...rule.countries];
    } else if (rule instanceof MaxPricePerMessage) {
      if (wire.prix_max_ueur) throw new Error("One MaxPricePerMessage at most.");
      wire.prix_max_ueur = Math.round(rule.eur * 1_000_000);
    } else {
      throw new Error("countries take Allowed, Blocked or MaxPricePerMessage objects.");
    }
  }
  if (!Object.keys(wire).length) throw new Error("countries(new Allowed(Country.TG)): at least one rule.");
  if (message !== undefined && message !== null) {
    if (!(message instanceof LimitMessage)) throw new Error("message: new LimitMessage(\"...\", { times: 1 }), never a bare text.");
    wire.mot = message.toWire();
  }
  return wire;
}

/** The longest wait for a burst, in seconds. */
export const MAX_BURST_WAIT_S = 5;

/**
 * How long Technas waits for the person to stop typing before the bot gets their messages:
 * `bot.groupBursts(new BurstGrouping({ waitS: 3 }))`. Three bubbles in a row, or five photos forwarded at once, reach
 * onMessage ONCE: `message.texts` (every text, in order; `message.text` joins them), `message.medias` (every file;
 * `message.media` is the first). `waitS`: 0 (each message at once, as before) to 5 seconds; without the call, 2.5.
 * A tap, a shared place, « stop » or a payment word never waits. `new Regroupement({ attenteS: 3 })` in French.
 */
export class BurstGrouping {
  constructor({ waitS = 2.5 } = {}) {
    if (typeof waitS !== "number" || !(waitS >= 0 && waitS <= MAX_BURST_WAIT_S)) {
      throw new Error(`BurstGrouping({ waitS }) is a number of seconds from 0 to ${MAX_BURST_WAIT_S} (got ${JSON.stringify(waitS)}).`);
    }
    this.waitS = waitS;
    Object.freeze(this);
  }
  toWire() { return { attente_s: this.waitS }; }
}
export class Regroupement extends BurstGrouping { constructor({ attenteS = 2.5 } = {}) { super({ waitS: attenteS }); } }
