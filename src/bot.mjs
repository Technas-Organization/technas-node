// `technas/bot`: write the code of your WhatsApp bot with objects. No JSON, no magic string.
//
//   import { Bot, Language, Reply, Timezone, t } from "technas/bot";
//
//   const bot = new Bot("suivi_commande", {
//     fallback: "Un conseiller vous répond dans un instant.",
//     timezone: Timezone.AfricaLome,          // a constant, never a string: the editor completes it
//     language: Language.Fr,
//   });
//
//   bot.onMessage((message, ctx) =>
//     /^\d+$/.test(message.text)
//       ? Reply.text(`Commande ${message.text} : en préparation.`)
//       : Reply.text("Bonjour ! Écrivez votre numéro de commande."));
//
//   bot.tool("etat_commande", {
//     description: "L'état d'une commande, par son numéro.",
//     params: { numero: t.string("Le numéro de la commande") },
//   }, ({ numero }) => ({ numero, etat: "en préparation" }));
//
//   export const handle = bot.handle;      // the one line Technas looks for
//
// Try it without a network or a key: `await bot.testMessage("42")`, `await bot.testTool("etat_commande", { numero: "42" })`.
//
// THIS FILE TRAVELS WITH YOUR CODE: `technas deploy` copies it into the archive, because the hosted
// function has no SDK installed. It is one file and imports nothing, not even from Node. Keep it so.
// The one exception is asked for: `new Bot(name, { sdk: true })` loads the whole SDK, which then
// travels too, and `ctx.technas` is its client (payments, AI, WhatsApp…), already connected.

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CHOICE_RE = /^[a-z0-9_]{1,40}$/;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const LANGUAGE_RE = /^[a-z]{2}(-[A-Z]{2})?$/;
const SDK_SECRET = "TECHNAS_SECRET";
const MESSAGE = "whatsapp.message";
const TOOL = "connector.tool";

/** What Technas accepts. Checked when you build the object, so a mistake never leaves your machine. */
export const LIMITS = Object.freeze({
  /** Actions in one reply. */
  actions: 5,
  /** Characters of one text, of the text of a link, or of a handoff. */
  textLength: 3500,
  /** Links in one reply, or in one tool result. */
  links: 2,
  /** Characters of the button of a link, or of the title of a choice. */
  buttonLength: 20,
  /** Choices under one question. */
  choices: 3,
  /** Characters of the question above the choices. */
  choicesTextLength: 1000,
  /** Tools on one bot. */
  tools: 8,
  /** Characters of a tool description: least and most. */
  descriptionMin: 10,
  descriptionMax: 600,
  /** Characters of the JSON Schema of one tool's parameters. */
  schemaLength: 4000,
  /** Seconds one run may take: least and most. */
  timeoutMin: 1,
  timeoutMax: 30,
  toolsTimeoutMax: 6,
  /** Characters of the fallback sentence. */
  fallbackLength: 300,
  /** Hosts declared in `network`. */
  hosts: 20,
  /** Bytes of the conversation state, as JSON. Kept one day. */
  stateBytes: 4096,
  /** Bytes of one answer, as JSON. */
  responseBytes: 64 * 1024,
});

// ---- Errors: what is wrong, then what to do ------------------------------------------------------

/** The parent of every error of this module. `code` is stable: test it, not the message. */
export class BotError extends Error {
  constructor(code, message) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** A reply Technas would refuse: too long, too many actions, a link that is not https… */
export class ReplyError extends BotError {
  constructor(message) {
    super("invalid_reply", message);
  }
}

/** A tool declared wrong, called with wrong arguments, or returning something that cannot be sent. */
export class ToolError extends BotError {
  constructor(message) {
    super("invalid_tool", message);
  }
}

/** The conversation state cannot be kept: not plain data, or more than 4,096 bytes. */
export class StateError extends BotError {
  constructor(message) {
    super("invalid_state", message);
  }
}

/** `ctx.secret(name)` found nothing. `secret` is the name asked, `command` what to run to set it. */
export class MissingSecret extends BotError {
  constructor(secret, botName) {
    const command = `technas secrets set ${botName} ${secret}`;
    super("missing_secret", `The secret ${secret} is not set on ${botName}. Set it with \`${command}\` `
      + `(the value is read on standard input, never typed as an argument). For a local run: \`technas run --secret ${secret}=...\`.`
      + (secret === SDK_SECRET ? " It is the key ctx.technas connects with: `technas deploy` stores it by itself for a bot built with "
        + "{ sdk: true } (unless --no-key), and `technas run` reads it from the TECHNAS_SECRET variable of this machine." : ""));
    this.secret = secret;
    this.command = command;
  }
}

// ---- Small checks shared by the classes below ----------------------------------------------------

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isPlain = (value) => isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const show = (value) => {
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "a function";
  if (value instanceof Promise) return "a Promise (did you forget `await`?)";
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text.length > 60 ? `${text.slice(0, 57)}...` : text;
  } catch {
    return Object.prototype.toString.call(value);
  }
};
const bytes = (text) => {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

function textOf(Failure, what, value, most) {
  if (typeof value !== "string") throw new Failure(`${what} is a string, received ${show(value)}.`);
  if (!value.trim()) throw new Failure(`${what} is empty: write what the person will read.`);
  if (value.length > most) {
    throw new Failure(`${what} has ${value.length} characters, ${most} at most: shorten it, or split it in two messages.`);
  }
  return value;
}

function httpsOf(Failure, value) {
  let url = null;
  try {
    url = typeof value === "string" && !/\s/.test(value) ? new URL(value) : null;
  } catch { /* not a URL: said below */ }
  if (!url || url.protocol !== "https:" || !value.startsWith("https://")) {
    throw new Failure(`The url of a link starts with https://, received ${show(value)}.`);
  }
  return value;
}

// ---- Constants instead of strings: time zones, languages, AI models -------------------------------

// The IANA time zones, written here once (this file travels alone: nothing is read when it runs).
// Generated from the list of the IANA database, one name per city, by continent.
const ZONES = {
  Africa: "Abidjan Accra Addis_Ababa Algiers Asmara Bamako Bangui Banjul Bissau Blantyre Brazzaville Bujumbura Cairo Casablanca "
    + "Ceuta Conakry Dakar Dar_es_Salaam Djibouti Douala El_Aaiun Freetown Gaborone Harare Johannesburg Juba Kampala Khartoum "
    + "Kigali Kinshasa Lagos Libreville Lome Luanda Lubumbashi Lusaka Malabo Maputo Maseru Mbabane Mogadishu Monrovia Nairobi "
    + "Ndjamena Niamey Nouakchott Ouagadougou Porto-Novo Sao_Tome Tripoli Tunis Windhoek",
  America: "Adak Anchorage Anguilla Antigua Araguaina Argentina/Buenos_Aires Argentina/Catamarca Argentina/Cordoba Argentina/Jujuy "
    + "Argentina/La_Rioja Argentina/Mendoza Argentina/Rio_Gallegos Argentina/Salta Argentina/San_Juan Argentina/San_Luis "
    + "Argentina/Tucuman Argentina/Ushuaia Aruba Asuncion Atikokan Bahia Bahia_Banderas Barbados Belem Belize Blanc-Sablon "
    + "Boa_Vista Bogota Boise Cambridge_Bay Campo_Grande Cancun Caracas Cayenne Cayman Chicago Chihuahua Ciudad_Juarez "
    + "Costa_Rica Creston Cuiaba Curacao Danmarkshavn Dawson Dawson_Creek Denver Detroit Dominica Edmonton Eirunepe "
    + "El_Salvador Fort_Nelson Fortaleza Glace_Bay Goose_Bay Grand_Turk Grenada Guadeloupe Guatemala Guayaquil Guyana Halifax "
    + "Havana Hermosillo Indiana/Indianapolis Indiana/Knox Indiana/Marengo Indiana/Petersburg Indiana/Tell_City Indiana/Vevay "
    + "Indiana/Vincennes Indiana/Winamac Inuvik Iqaluit Jamaica Juneau Kentucky/Louisville Kentucky/Monticello Kralendijk "
    + "La_Paz Lima Los_Angeles Lower_Princes Maceio Managua Manaus Marigot Martinique Matamoros Mazatlan Menominee Merida "
    + "Metlakatla Mexico_City Miquelon Moncton Monterrey Montevideo Montserrat Nassau New_York Nome Noronha "
    + "North_Dakota/Beulah North_Dakota/Center North_Dakota/New_Salem Nuuk Ojinaga Panama Paramaribo Phoenix Port-au-Prince "
    + "Port_of_Spain Porto_Velho Puerto_Rico Punta_Arenas Rankin_Inlet Recife Regina Resolute Rio_Branco Santarem Santiago "
    + "Santo_Domingo Sao_Paulo Scoresbysund Sitka St_Barthelemy St_Johns St_Kitts St_Lucia St_Thomas St_Vincent Swift_Current "
    + "Tegucigalpa Thule Tijuana Toronto Tortola Vancouver Whitehorse Winnipeg Yakutat",
  Antarctica: "Casey Davis DumontDUrville Macquarie Mawson McMurdo Palmer Rothera Syowa Troll Vostok",
  Arctic: "Longyearbyen",
  Asia: "Aden Almaty Amman Anadyr Aqtau Aqtobe Ashgabat Atyrau Baghdad Bahrain Baku Bangkok Barnaul Beirut Bishkek Brunei Chita "
    + "Colombo Damascus Dhaka Dili Dubai Dushanbe Famagusta Gaza Hebron Ho_Chi_Minh Hong_Kong Hovd Irkutsk Jakarta Jayapura "
    + "Jerusalem Kabul Kamchatka Karachi Kathmandu Khandyga Kolkata Krasnoyarsk Kuala_Lumpur Kuching Kuwait Macau Magadan "
    + "Makassar Manila Muscat Nicosia Novokuznetsk Novosibirsk Omsk Oral Phnom_Penh Pontianak Pyongyang Qatar Qostanay "
    + "Qyzylorda Riyadh Sakhalin Samarkand Seoul Shanghai Singapore Srednekolymsk Taipei Tashkent Tbilisi Tehran Thimphu "
    + "Tokyo Tomsk Ulaanbaatar Urumqi Ust-Nera Vientiane Vladivostok Yakutsk Yangon Yekaterinburg Yerevan",
  Atlantic: "Azores Bermuda Canary Cape_Verde Faroe Madeira Reykjavik South_Georgia St_Helena Stanley",
  Australia: "Adelaide Brisbane Broken_Hill Darwin Eucla Hobart Lindeman Lord_Howe Melbourne Perth Sydney",
  Europe: "Amsterdam Andorra Astrakhan Athens Belgrade Berlin Bratislava Brussels Bucharest Budapest Busingen Chisinau Copenhagen "
    + "Dublin Gibraltar Guernsey Helsinki Isle_of_Man Istanbul Jersey Kaliningrad Kirov Kyiv Lisbon Ljubljana London "
    + "Luxembourg Madrid Malta Mariehamn Minsk Monaco Moscow Oslo Paris Podgorica Prague Riga Rome Samara San_Marino Sarajevo "
    + "Saratov Simferopol Skopje Sofia Stockholm Tallinn Tirane Ulyanovsk Vaduz Vatican Vienna Vilnius Volgograd Warsaw "
    + "Zagreb Zurich",
  Indian: "Antananarivo Chagos Christmas Cocos Comoro Kerguelen Mahe Maldives Mauritius Mayotte Reunion",
  Pacific: "Apia Auckland Bougainville Chatham Chuuk Easter Efate Fakaofo Fiji Funafuti Galapagos Gambier Guadalcanal Guam "
    + "Honolulu Kanton Kiritimati Kosrae Kwajalein Majuro Marquesas Midway Nauru Niue Norfolk Noumea Pago_Pago Palau Pitcairn "
    + "Pohnpei Port_Moresby Rarotonga Saipan Tahiti Tarawa Tongatapu Wake Wallis",
};

const constantOf = (name) => name.split(/[/_-]/).map((part) => part[0].toUpperCase() + part.slice(1)).join("");

function fixedOffset(hours) {
  if (!Number.isInteger(hours) || hours < -12 || hours > 14) {
    throw new BotError("invalid_bot", `Timezone.offset takes whole hours from -12 to 14: Timezone.offset(1) is one hour ahead of universal time, received ${show(hours)}. `
      + "For a half hour or daylight saving time, name the city instead, e.g. Timezone.AsiaKolkata.");
  }
  // The norm writes the sign backwards: "Etc/GMT-1" is one hour AHEAD of universal time. Hidden here.
  return hours === 0 ? "UTC" : `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`;
}

/**
 * The time zones a bot may read its clock in: `Timezone.AfricaLome`, `Timezone.EuropeParis`, `Timezone.UTC`.
 * Each constant is the IANA name of the zone. Prefer a city: it follows daylight saving time.
 * `Timezone.offset(1)` is a fixed offset, one hour ahead of universal time all year: it does not.
 */
export const Timezone = (() => {
  const zones = {};
  for (const [area, cities] of Object.entries(ZONES)) {
    for (const city of cities.split(" ")) zones[constantOf(`${area}/${city}`)] = `${area}/${city}`;
  }
  zones.UTC = "UTC";
  // Not listed with the zones: `Object.values(Timezone)` gives the names only.
  Object.defineProperty(zones, "offset", { value: fixedOffset });
  return Object.freeze(zones);
})();

/**
 * The languages a bot may speak: `Language.Fr`, `Language.En`, `Language.FrFR`… Each constant is the code
 * of the language (two letters), with the country when dates and numbers differ ("fr-FR").
 */
export const Language = Object.freeze({
  Fr: "fr", En: "en", Pt: "pt", Es: "es", Ar: "ar", De: "de", It: "it", Nl: "nl", Tr: "tr", Ru: "ru", Zh: "zh", Hi: "hi", Ja: "ja", Ko: "ko",
  Id: "id", Vi: "vi", Pl: "pl", Uk: "uk", Ro: "ro", El: "el", He: "he", Fa: "fa", Ur: "ur", Bn: "bn", Th: "th", Ms: "ms",
  // Languages of Africa.
  Ee: "ee", Yo: "yo", Ha: "ha", Ig: "ig", Sw: "sw", Wo: "wo", Bm: "bm", Ff: "ff", Ln: "ln", Am: "am", So: "so", Rw: "rw", Mg: "mg", Zu: "zu",
  Xh: "xh", Af: "af", Tw: "tw", Kg: "kg", Sn: "sn",
  // With the country: how dates and numbers are written there.
  FrFR: "fr-FR", FrTG: "fr-TG", FrBJ: "fr-BJ", FrCI: "fr-CI", FrSN: "fr-SN", FrBF: "fr-BF", FrML: "fr-ML", FrNE: "fr-NE", FrCM: "fr-CM",
  FrGA: "fr-GA", FrCD: "fr-CD", FrMA: "fr-MA", FrBE: "fr-BE", FrCH: "fr-CH", FrCA: "fr-CA",
  EnUS: "en-US", EnGB: "en-GB", EnNG: "en-NG", EnGH: "en-GH", EnKE: "en-KE", EnZA: "en-ZA",
  PtPT: "pt-PT", PtBR: "pt-BR", EsES: "es-ES", EsMX: "es-MX", ArMA: "ar-MA", ArEG: "ar-EG", DeDE: "de-DE", ItIT: "it-IT",
});

/**
 * The AI models of Technas, for `ctx.technas.llm.chat({ model: Model.FAST, … })` in a bot built with
 * `{ sdk: true }`. The same names as `Model` of the `technas` package.
 */
export const Model = Object.freeze({
  /** Short answers, classification, extraction: the quickest and the cheapest. The default. */
  FAST: "technas-fast",
  /** Writing, summaries, conversations that need judgement. */
  BALANCED: "technas-balanced",
  /** Hard reasoning and long, careful work. The most credits. */
  EXPERT: "technas-expert",
});

// Every name of the list, and the same in lowercase: a name that differs only by its capitals is refused.
const ZONE_NAMES = new Set(Object.values(Timezone));
const ZONE_TWINS = new Set(Object.values(Timezone).map((name) => name.toLowerCase()));

// How far two words are from each other: the letters to add, remove or change.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const bare = (text) => String(text).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");

// The constant the developer most likely meant, as "Timezone.AfricaLome", or null when nothing is close.
function closest(constants, family, value, alias = () => []) {
  if (typeof value !== "string" || !bare(value)) return null;
  const wanted = bare(value);
  let best = null;
  for (const [key, name] of Object.entries(constants)) {
    for (const candidate of [bare(name), ...alias(name, key).map(bare)]) {
      const far = distance(wanted, candidate);
      if (!best || far < best.far) best = { key, far };
    }
  }
  return best && best.far <= Math.max(1, Math.floor(wanted.length / 3)) ? `${family}.${best.key}` : null;
}

function timezoneOf(value) {
  try {
    if (typeof value !== "string" || !value.includes("/") && value !== "UTC") throw new RangeError();
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    // "africa/lome" is read here, not everywhere: the exact name only.
    if (!ZONE_NAMES.has(value) && ZONE_TWINS.has(value.toLowerCase())) throw new RangeError();
    return value;
  } catch {
    // "Lome" is close to "Africa/Lome": the city alone counts.
    const meant = closest(Timezone, "Timezone", value, (name) => [name.slice(name.lastIndexOf("/") + 1)]);
    throw new BotError("invalid_bot", `\`timezone\` is a Timezone constant, e.g. Timezone.AfricaLome (the IANA time zone "Africa/Lome") or Timezone.offset(1), `
      + `received ${show(value)}.${meant ? ` Did you mean ${meant}? Write timezone: ${meant}.` : " Write timezone: Timezone.AfricaLome, or the city nearest to your customers."}`);
  }
}

// What a developer may write instead of the code of a language: its name, in English or in French.
const LANGUAGE_NAMES = { Fr: ["french", "francais"], En: ["english", "anglais"], Pt: ["portuguese", "portugais"], Es: ["spanish", "espagnol"],
  Ar: ["arabic", "arabe"], De: ["german", "allemand"], It: ["italian", "italien"], Ee: ["ewe"], Yo: ["yoruba"], Ha: ["hausa"], Sw: ["swahili"], Wo: ["wolof"] };

function languageOf(value) {
  if (typeof value === "string" && LANGUAGE_RE.test(value)) return value;
  const meant = closest(Language, "Language", value, (name, key) => LANGUAGE_NAMES[key] ?? []);
  throw new BotError("invalid_bot", `\`language\` is a Language constant, e.g. Language.Fr (two letters, "fr"), Language.En or Language.FrFR ("fr-FR"), `
    + `received ${show(value)}.${meant ? ` Did you mean ${meant}? Write language: ${meant}.` : " Write language: Language.Fr."}`);
}

// ---- What your code receives ---------------------------------------------------------------------

/** What a person wrote to the bot. Read only. */
export class Message {
  /**
   * @param {{ text?: string, sender?: string, name?: string, id?: string | null, choice?: string | null,
   *   country?: string | null, language?: string | null }} [fields]
   */
  constructor({ text = "", sender = "", name = "", id = null, choice = null, country = null, language = null } = {}) {
    /** The id WhatsApp gave to this message, or null. */
    this.id = id ?? null;
    /** What the person wrote. With a choice: the title of the button. */
    this.text = String(text ?? "");
    /** The id of the choice the person picked (see `Reply.choices`), or null. */
    this.choice = choice ?? null;
    /** The person's number, digits only: "22890000000". */
    this.sender = String(sender ?? "");
    /** The person's first name on WhatsApp, or "". */
    this.name = String(name ?? "");
    /** The country of the number, two letters ("TG"), or null when unknown. */
    this.country = country ?? null;
    /** The language of the bot ("fr", "fr-FR"), or null. */
    this.language = language ?? null;
    Object.freeze(this);
  }
}

/** A moment, read in a time zone. `ctx.now()` gives one. */
export class LocalTime {
  #parts;

  /**
   * @param {Date} date
   * @param {string} timezone IANA, e.g. "Africa/Lome"
   * @param {string} [language]
   */
  constructor(date, timezone, language = "fr") {
    /** The instant itself. Its own getters read universal time: prefer the fields below. */
    this.date = date;
    /** The IANA time zone the fields below are read in. */
    this.timezone = timezone;
    /** The language `format` writes in. */
    this.language = language;
    Object.freeze(this);
  }

  #read() {
    if (!this.#parts) {
      const found = {};
      const formatter = new Intl.DateTimeFormat("en-US", { timeZone: this.timezone, hourCycle: "h23", weekday: "short",
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      for (const { type, value } of formatter.formatToParts(this.date)) found[type] = value;
      this.#parts = found;
    }
    return this.#parts;
  }

  /** 0 to 23, in the time zone. */
  get hour() {
    return Number(this.#read().hour);
  }

  /** 0 to 59, in the time zone. */
  get minute() {
    return Number(this.#read().minute);
  }

  /** 1 (Monday) to 7 (Sunday), in the time zone. */
  get weekday() {
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(this.#read().weekday) + 1;
  }

  /** The day in the time zone: "2026-12-14". */
  get isoDate() {
    const p = this.#read();
    return `${p.year}-${p.month}-${p.day}`;
  }

  /**
   * The moment as text, in the time zone and the language of the bot.
   * `format()` gives the date and the time; pass the options of Intl.DateTimeFormat for another shape.
   *
   * @param {Intl.DateTimeFormatOptions} [options]
   */
  format(options = { dateStyle: "long", timeStyle: "short" }) {
    return new Intl.DateTimeFormat(this.language, { ...options, timeZone: this.timezone }).format(this.date);
  }

  toString() {
    return this.format();
  }
}

/** The second argument of your handlers: secrets, log, time, and the memory of the conversation. */
export class Context {
  #secrets;
  #log;
  #now;
  #state;
  #client;
  #connect;

  /**
   * Built by the bot for each event. You never build one: `bot.testMessage` and `bot.testTool` do.
   *
   * @param {{ function?: string, version?: number, secrets?: Record<string, string>, deadline?: number, log?: Function }} [raw]
   * @param {{ timezone?: string, language?: string, now?: number, state?: Record<string, unknown>, technas?: object, connect?: Function }} [more]
   */
  constructor(raw = {}, { timezone = "UTC", language = "fr", now, state = {}, technas = null, connect = null } = {}) {
    /** The name of the bot. */
    this.function = String(raw.function ?? "");
    /** The version in service (0 in a local run). */
    this.version = raw.version ?? 0;
    /** When the run must be over: milliseconds since 1970, like Date.now(). See `remaining()`. */
    this.deadline = typeof raw.deadline === "number" ? raw.deadline : Date.now() + 3000;
    /** The time zone of the conversation (IANA). */
    this.timezone = timezone;
    /** The language of the bot. */
    this.language = language;
    this.#secrets = Object.freeze({ ...(isObject(raw.secrets) ? raw.secrets : {}) });
    this.#log = typeof raw.log === "function" ? raw.log : (...values) => console.log(...values);
    this.#now = typeof now === "number" ? now * 1000 : null;
    this.#state = state;
    this.#client = technas;
    this.#connect = connect;
  }

  /**
   * The Technas SDK, already connected: `ctx.technas.pay.payments.create(...)`, `ctx.technas.llm.chat(...)`,
   * `ctx.technas.whatsapp…`, the same client as `createTechnas()` on your machine. Needs a bot built with
   * `{ sdk: true }`. It connects with the secret TECHNAS_SECRET of the bot, which `technas deploy` stores;
   * without it, throws MissingSecret. Its calls stop when the run does (`remaining()`), and count as
   * calls of your account: same quotas, same credits.
   */
  get technas() {
    if (this.#client) return this.#client;
    if (!this.#connect) {
      throw new BotError("sdk_off", `ctx.technas needs the SDK next to the code: build the bot with new Bot("${this.function || "name"}", { sdk: true }).`);
    }
    const left = () => AbortSignal.timeout(Math.max(1, Math.floor(this.remaining() * 1000)));
    this.#client = this.#connect({
      secret: this.secret(SDK_SECRET),
      // Never longer than the run itself: past the deadline the person has received the fallback.
      fetch: (url, init = {}) => fetch(url, { ...init, signal: init.signal && typeof AbortSignal.any === "function" ? AbortSignal.any([init.signal, left()]) : left() }),
    });
    return this.#client;
  }

  /**
   * The memory of this conversation: a plain object you read and change. What it holds when your
   * handler returns is kept for the next message of the same person (one day, 4,096 bytes of JSON).
   * `ctx.state.step = "waiting_number"` is enough. Forget everything: `ctx.clearState()`.
   */
  get state() {
    return this.#state;
  }

  set state(value) {
    if (!isPlain(value)) throw new StateError(`ctx.state is a plain object, e.g. { step: "waiting_number" }, received ${show(value)}.`);
    this.#state = value;
  }

  /** Forgets the memory of this conversation. */
  clearState() {
    this.#state = {};
  }

  /** The names and values `technas secrets set` stored. Read only. Prefer `secret(name)`. */
  get secrets() {
    return this.#secrets;
  }

  /**
   * The value of a secret. Throws MissingSecret, which names the command to run, when it is not set.
   *
   * @param {string} name e.g. "CLE_API"
   * @returns {string}
   */
  secret(name) {
    const value = this.#secrets[name];
    if (typeof value !== "string" || !value) throw new MissingSecret(String(name), this.function || "<bot>");
    return value;
  }

  /** Writes a line in the journal of the run: `technas logs` shows it. Never log a secret. */
  log(...values) {
    this.#log(...values);
  }

  /** Seconds left before the run is cut. Give a little less to your own network calls. */
  remaining() {
    return Math.max(0, (this.deadline - Date.now()) / 1000);
  }

  /** The current moment in the time zone of the conversation: `ctx.now().hour`, `ctx.now().format()`. */
  now() {
    return new LocalTime(new Date(this.#now ?? Date.now()), this.timezone, this.language);
  }
}

// ---- What your code returns ----------------------------------------------------------------------

/** A link sent as a button: the text above it, the button (20 characters at most), an https address. */
export class Link {
  /**
   * @param {string} text
   * @param {{ button: string, url: string }} options
   */
  constructor(text, options) {
    Link.check(ReplyError, text, options);
    this.text = text;
    this.button = options.button;
    this.url = options.url;
    Object.freeze(this);
  }

  /** @internal */
  static check(Failure, text, options) {
    if (!isObject(options)) {
      throw new Failure(`A link takes its text, then { button, url }, e.g. .link("Suivre ma commande", { button: "Ouvrir", url: "https://..." }).`);
    }
    textOf(Failure, "The text of a link", text, LIMITS.textLength);
    textOf(Failure, "The button of a link", options.button, LIMITS.buttonLength);
    httpsOf(Failure, options.url);
  }

  /** The link as Technas receives it. */
  toWire() {
    return { texte: this.text, bouton: this.button, url: this.url };
  }
}

/** One button under a question: its id (what your code receives) and its title (what the person reads). */
export class Choice {
  /**
   * @param {string} id lowercase letters, digits or underscores, 40 at most
   * @param {string} title 20 characters at most
   */
  constructor(id, title) {
    if (typeof id !== "string" || !CHOICE_RE.test(id)) {
      throw new ReplyError(`The id of a choice is 1 to 40 lowercase letters, digits or underscores, e.g. "oui", received ${show(id)}.`);
    }
    textOf(ReplyError, `The title of the choice "${id}"`, title, LIMITS.buttonLength);
    this.id = id;
    this.title = title;
    Object.freeze(this);
  }

  /** The choice as Technas receives it. */
  toWire() {
    return { id: this.id, titre: this.title };
  }
}

const BUILD = Symbol("build");

/**
 * What the bot answers: 1 to 5 actions. Start with `Reply.text(...)`, `Reply.handoff(...)` or
 * `Reply.choices(...)`, then chain. Each call returns a NEW reply and checks the limits at once.
 */
export class Reply {
  #actions;

  /** @internal Use Reply.text(...), Reply.handoff(...) or Reply.choices(...). */
  constructor(token, actions) {
    if (token !== BUILD) throw new ReplyError("A reply starts with Reply.text(\"...\"), Reply.handoff(\"...\") or Reply.choices(\"...\", { ... }).");
    this.#actions = Object.freeze(actions);
    Object.freeze(this);
  }

  /** One message. @param {string} text 3,500 characters at most */
  static text(text) {
    return new Reply(BUILD, []).text(text);
  }

  /** Hands the conversation to a person of your team, with this sentence. Ends the reply. */
  static handoff(text) {
    return new Reply(BUILD, []).handoff(text);
  }

  /** A question and 1 to 3 buttons. Ends the reply. See the instance method. */
  static choices(text, ...choices) {
    return new Reply(BUILD, []).choices(text, ...choices);
  }

  /** A text and a link. See the instance method. */
  static link(text, options) {
    return new Reply(BUILD, []).link(text, options);
  }

  /**
   * What a handler may return, as a Reply: a Reply, or a string (the same as `Reply.text(string)`).
   *
   * @param {unknown} value
   * @param {string} [where] named in the error
   */
  static from(value, where = "The handler") {
    if (value instanceof Reply) return value;
    if (typeof value === "string") return Reply.text(value);
    throw new ReplyError(`${where} returned ${show(value)}: return a Reply (Reply.text("...")) or a string.`);
  }

  #add(action) {
    const last = this.#actions[this.#actions.length - 1];
    if (last?.kind === "handoff" || last?.kind === "choices") {
      throw new ReplyError(`Nothing comes after ${last.kind === "handoff" ? "a handoff" : "choices"}: it ends the reply. Put the other messages before it.`);
    }
    if (this.#actions.length >= LIMITS.actions) {
      throw new ReplyError(`A reply has ${LIMITS.actions} actions at most: join two texts in one message.`);
    }
    return new Reply(BUILD, [...this.#actions, Object.freeze(action)]);
  }

  /** Adds a message. @param {string} text 3,500 characters at most */
  text(text) {
    return this.#add({ kind: "text", text: textOf(ReplyError, "The text of a reply", text, LIMITS.textLength) });
  }

  /**
   * Adds a link, sent as a button. 2 links at most per reply.
   *
   * @param {string} text what the person reads above the button
   * @param {{ button: string, url: string }} options the button (20 characters at most) and an https address
   */
  link(text, options) {
    const link = text instanceof Link ? text : new Link(text, options);
    if (this.links.length >= LIMITS.links) throw new ReplyError(`A reply has ${LIMITS.links} links at most: put the other address in a text.`);
    return this.#add({ kind: "link", text: link.text, button: link.button, url: link.url });
  }

  /** Hands the conversation to a person of your team, with this sentence. Ends the reply. */
  handoff(text) {
    return this.#add({ kind: "handoff", text: textOf(ReplyError, "The text of a handoff", text, LIMITS.textLength) });
  }

  /**
   * Asks a question with 1 to 3 buttons. Ends the reply. The person's pick reaches `bot.onChoice(id, …)`,
   * or `message.choice` in `onMessage`.
   *
   *   .choices("On vous livre ?", { oui: "Oui", non: "Non" })
   *   .choices("On vous livre ?", new Choice("oui", "Oui"), new Choice("non", "Non"))
   *
   * @param {string} text the question, 1,000 characters at most
   * @param {...(Choice | Record<string, string>)} choices
   */
  choices(text, ...choices) {
    textOf(ReplyError, "The question above the choices", text, LIMITS.choicesTextLength);
    const list = choices.flatMap((choice) => {
      if (choice instanceof Choice) return [choice];
      if (isPlain(choice)) return Object.entries(choice).map(([id, title]) => new Choice(id, title));
      throw new ReplyError(`Choices are { id: "Title" } or new Choice(id, title), received ${show(choice)}.`);
    });
    if (list.length < 1 || list.length > LIMITS.choices) {
      throw new ReplyError(`A question has 1 to ${LIMITS.choices} choices, received ${list.length}: WhatsApp shows no more buttons. Ask in two steps.`);
    }
    const twice = list.find((choice, i) => list.findIndex((other) => other.id === choice.id) !== i);
    if (twice) throw new ReplyError(`Two choices have the id "${twice.id}": each id is unique.`);
    return this.#add({ kind: "choices", text, choices: Object.freeze(list) });
  }

  /** The actions, in order. Each has a `kind`: "text", "link", "handoff" or "choices". */
  get actions() {
    return this.#actions;
  }

  /** The texts the person reads, in order (messages, link texts, the handoff sentence, the question). */
  get texts() {
    return this.#actions.map((action) => action.text);
  }

  /** The links of the reply. */
  get links() {
    return this.#actions.filter((action) => action.kind === "link").map(({ text, button, url }) => new Link(text, { button, url }));
  }

  /** The choices offered, or an empty list. */
  get options() {
    return this.#actions.find((action) => action.kind === "choices")?.choices ?? [];
  }

  /** True when the reply hands the conversation to a person. */
  get handsOff() {
    return this.#actions.some((action) => action.kind === "handoff");
  }

  /** The reply as Technas receives it: `{ actions: [...] }`. You never need to call it. */
  toWire() {
    if (!this.#actions.some((action) => action.kind !== "link")) {
      throw new ReplyError("A reply needs at least one text, handoff or question: a link alone tells the person nothing. Add .text(\"...\").");
    }
    return { actions: this.#actions.map((action) => {
      if (action.kind === "text") return { type: "texte", texte: action.text };
      if (action.kind === "link") return { type: "lien", texte: action.text, bouton: action.button, url: action.url };
      if (action.kind === "handoff") return { type: "humain", texte: action.text };
      return { type: "choix", texte: action.text, options: action.choices.map((choice) => choice.toWire()) };
    }) };
  }
}

/**
 * What a tool gives back to the AI when it needs more than plain data: the content the AI reads, and
 * up to 2 links sent to the person as buttons. Returning a string, an object or a list is enough otherwise.
 */
export class ToolResult {
  /**
   * @param {string | object | unknown[]} content what the AI reads
   * @param {{ links?: Link[] }} [options]
   */
  constructor(content, { links = [] } = {}) {
    if (typeof content !== "string" && (content === null || typeof content !== "object")) {
      throw new ToolError(`The content of a tool result is a text, an object or a list, received ${show(content)}.`);
    }
    if (!Array.isArray(links) || links.some((link) => !(link instanceof Link))) {
      throw new ToolError("The links of a tool result are Link objects: new Link(\"Suivre\", { button: \"Ouvrir\", url: \"https://...\" }), or .link(...).");
    }
    if (links.length > LIMITS.links) throw new ToolError(`A tool result has ${LIMITS.links} links at most.`);
    this.content = content;
    this.links = Object.freeze([...links]);
    Object.freeze(this);
  }

  /** Adds a link sent to the person as a button. Returns a NEW result. */
  link(text, options) {
    return new ToolResult(this.content, { links: [...this.links, text instanceof Link ? text : new Link(text, options)] });
  }

  /**
   * What a tool handler may return, as a ToolResult.
   *
   * @param {unknown} value
   * @param {string} [tool] named in the error
   */
  static from(value, tool = "The tool") {
    if (value instanceof ToolResult) return value;
    if (typeof value === "number" || typeof value === "boolean") return new ToolResult(String(value));
    if (value === undefined || value === null || typeof value === "function" || value instanceof Promise) {
      throw new ToolError(`${tool} returned ${show(value)}: return a text, an object, a list or a ToolResult. The AI reads it to answer.`);
    }
    return new ToolResult(value);
  }

  /** The result as Technas receives it: `{ contenu, liens? }`. */
  toWire() {
    return { contenu: this.content, ...(this.links.length ? { liens: this.links.map((link) => link.toWire()) } : {}) };
  }
}

// ---- Tool parameters: t.string(), t.integer()… ---------------------------------------------------

const KINDS = {
  string: { accepts: (v) => typeof v === "string", read: (v) => (typeof v === "number" || typeof v === "boolean" ? String(v) : v) },
  number: { accepts: (v) => typeof v === "number" && Number.isFinite(v), read: (v) => (typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : v) },
  integer: { accepts: (v) => Number.isInteger(v), read: (v) => (typeof v === "string" && /^\s*-?\d+\s*$/.test(v) ? Number(v) : v) },
  boolean: { accepts: (v) => typeof v === "boolean", read: (v) => (v === "true" ? true : v === "false" ? false : v) },
};

/** One parameter of a tool. Build it with `t.string(...)`, `t.integer(...)`…, never with `new`. */
export class Param {
  #kind;
  #description;
  #values;
  #required;
  #default;

  /** @internal */
  constructor(token, kind, description, values, required = true, fallback = undefined) {
    if (token !== BUILD) throw new ToolError("A parameter is built with t.string(), t.number(), t.integer(), t.boolean() or t.enum([...]).");
    if (description !== undefined && typeof description !== "string") {
      throw new ToolError(`The description of a parameter is a string, e.g. t.${kind}("Le numéro de la commande"), received ${show(description)}.`);
    }
    this.#kind = kind;
    this.#description = description;
    this.#values = values;
    this.#required = required;
    this.#default = fallback;
    Object.freeze(this);
  }

  /** The AI may leave this parameter out: your handler then receives `undefined`. */
  optional() {
    return new Param(BUILD, this.#kind, this.#description, this.#values, false, this.#default);
  }

  /** The AI may leave this parameter out: your handler then receives this value. */
  default(value) {
    if (!this.#fits(value)) throw new ToolError(`The default ${show(value)} is not ${this.#expected()}.`);
    return new Param(BUILD, this.#kind, this.#description, this.#values, false, value);
  }

  /** False after `.optional()` or `.default(...)`. */
  get required() {
    return this.#required;
  }

  /** What the AI reads to fill the parameter. */
  get description() {
    return this.#description;
  }

  #fits(value) {
    return KINDS[this.#kind].accepts(value) && (!this.#values || this.#values.includes(value));
  }

  #expected() {
    return this.#values ? `one of ${this.#values.map((v) => JSON.stringify(v)).join(", ")}` : `${/^i/.test(this.#kind) ? "an" : "a"} ${this.#kind}`;
  }

  /**
   * The value your handler receives for what the AI sent. A number sent as "3" is read as 3.
   * Throws ToolError when it is missing or of the wrong type.
   *
   * @internal
   */
  read(name, value) {
    if (value === undefined || value === null) {
      if (this.#required) throw new ToolError(`\`${name}\` is required (${this.#expected()}).`);
      return this.#default;
    }
    const read = KINDS[this.#kind].read(value);
    if (!this.#fits(read)) throw new ToolError(`\`${name}\` is ${this.#expected()}, received ${show(value)}.`);
    return read;
  }

  /** The parameter as JSON Schema. */
  toSchema() {
    return {
      type: this.#kind,
      ...(this.#description ? { description: this.#description } : {}),
      ...(this.#values ? { enum: [...this.#values] } : {}),
      ...(this.#default !== undefined ? { default: this.#default } : {}),
    };
  }
}

/**
 * The parameters of a tool, typed: `{ numero: t.string("Le numéro"), detail: t.enum(["court", "complet"]).optional() }`.
 * The description is what the AI reads to fill the parameter.
 */
export const t = Object.freeze({
  /** A text. */
  string: (description) => new Param(BUILD, "string", description),
  /** A number, whole or not. */
  number: (description) => new Param(BUILD, "number", description),
  /** A whole number. */
  integer: (description) => new Param(BUILD, "integer", description),
  /** true or false. */
  boolean: (description) => new Param(BUILD, "boolean", description),
  /** One text among these. */
  enum: (values, description) => {
    if (!Array.isArray(values) || !values.length || values.some((v) => typeof v !== "string" || !v) || new Set(values).size !== values.length) {
      throw new ToolError(`t.enum takes a list of different texts, e.g. t.enum(["court", "complet"], "Le niveau de détail"), received ${show(values)}.`);
    }
    return new Param(BUILD, "string", description, Object.freeze([...values]));
  },
});

// ---- The bot -------------------------------------------------------------------------------------

/** What `bot.testMessage` gives back: the reply, and the memory of the conversation after it. */
export class MessageResult {
  /**
   * @param {Reply} reply
   * @param {Record<string, unknown>} state
   */
  constructor(reply, state) {
    /** What the bot answered. */
    this.reply = reply;
    /** The memory after the handler: give it to the next `testMessage` to play the next turn. */
    this.state = state;
    Object.freeze(this);
  }
}

let createTechnas = null;

// The whole SDK, loaded once, only for a bot built with { sdk: true }: it sits next to this file.
async function sdk(botName) {
  if (!createTechnas) {
    try {
      ({ createTechnas } = await import("./index.js"));
    } catch (error) {
      throw new BotError("sdk_missing", `The bot ${botName} is built with { sdk: true } but the Technas SDK is not next to its code `
        + `(${error?.message ?? error}). Put it in service with \`technas deploy\`, which packs the SDK with the bot.`);
    }
  }
  return createTechnas;
}

function stateOf(state) {
  if (!isPlain(state)) throw new StateError(`ctx.state is a plain object, e.g. { step: "waiting_number" }, received ${show(state)}.`);
  let text;
  try {
    text = JSON.stringify(state);
  } catch {
    throw new StateError("ctx.state holds something that is not plain data (a loop between objects?): keep texts, numbers, booleans, lists and objects.");
  }
  const size = bytes(text);
  if (size > LIMITS.stateBytes) {
    throw new StateError(`ctx.state weighs ${size} bytes as JSON, ${LIMITS.stateBytes} at most: keep ids and steps, not whole documents.`);
  }
  return JSON.parse(text);
}

/**
 * The code of a WhatsApp bot hosted by Technas. Declare what it does with `onMessage`, `onChoice`
 * and `tool`, then end the file with `export const handle = bot.handle;`.
 */
export class Bot {
  #onMessage = null;
  #onChoice = new Map();
  #tools = new Map();

  /**
   * @param {string} name the identifier of the bot on your account: a lowercase letter, then 1 to 31 lowercase letters,
   *   digits or underscores. It is the name of `technas deploy/invoke/logs/remove <name>` and the one a flow names;
   *   the people who write never see it. Changing it then deploying creates ANOTHER bot: the old one stays in
   *   service, with its secrets and its memory.
   * @param {{ fallback?: string, timeout?: number, timezone?: string, language?: string, network?: string[], sdk?: boolean }} [options]
   *   timeout: how long one answer may take, in seconds: you choose, from 1 to 30 (6 at most for a bot with a tool);
   *   timezone: a `Timezone` constant; language: a `Language` constant
   */
  constructor(name, options = {}) {
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      throw new BotError("invalid_bot", `The name of a bot is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores, e.g. "suivi_commande", received ${show(name)}.`);
    }
    if (!isObject(options)) throw new BotError("invalid_bot", `The options of a bot are an object, e.g. new Bot("${name}", { fallback: "...", timeout: 3 }).`);
    const known = ["fallback", "timeout", "timezone", "language", "network", "sdk"];
    const unknown = Object.keys(options).find((key) => !known.includes(key));
    if (unknown) throw new BotError("invalid_bot", `Unknown option \`${unknown}\`: a bot takes ${known.join(", ")}.`);
    const { fallback, timeout = 3, timezone = Timezone.AfricaLome, language = Language.Fr, network = [], sdk: withSdk = false } = options;
    if (typeof withSdk !== "boolean") throw new BotError("invalid_bot", `\`sdk\` is true or false, received ${show(withSdk)}.`);
    if (fallback !== undefined) {
      try {
        textOf(ReplyError, "The fallback", fallback, LIMITS.fallbackLength);
      } catch (error) {
        throw new BotError("invalid_bot", error.message);
      }
    }
    if (typeof timeout !== "number" || !(timeout >= LIMITS.timeoutMin && timeout <= LIMITS.timeoutMax)) {
      throw new BotError("invalid_bot", `\`timeout\` is how long one answer may take, in seconds: you choose, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax}, received ${show(timeout)}. `
        + `Write timeout: ${typeof timeout === "number" && timeout > LIMITS.timeoutMax ? LIMITS.timeoutMax : typeof timeout === "number" && timeout < LIMITS.timeoutMin ? LIMITS.timeoutMin : 3}.`);
    }
    timezoneOf(timezone);
    languageOf(language);
    if (!Array.isArray(network) || network.length > LIMITS.hosts || network.some((host) => typeof host !== "string" || !HOST_RE.test(host))) {
      throw new BotError("invalid_bot", `\`network\` is the list of the hosts your code calls, ${LIMITS.hosts} at most, names only: ["api.example.com"], not "https://api.example.com/v1".`);
    }
    /** The name of the bot: what `technas deploy` puts in service, and what a flow names. */
    this.name = name;
    /** What the person receives when the code crashes or is too slow. Undefined: the sentence of Technas. */
    this.fallback = fallback;
    /** Seconds one run may take. */
    this.timeout = timeout;
    /** The time zone `ctx.now()` reads in. */
    this.timezone = timezone;
    /** The language of the bot. */
    this.language = language;
    /** The hosts the code calls. */
    this.network = Object.freeze([...network]);
    /** True when the whole SDK travels with the code and `ctx.technas` is there. */
    this.sdk = withSdk;
    /**
     * The function Technas calls for each event. Already bound: export it as is.
     *
     *   export const handle = bot.handle;
     *
     * @type {(event: object, ctx?: object) => Promise<object>}
     */
    this.handle = (event, ctx) => this.#handle(event, ctx);
    Object.defineProperty(this.handle, "bot", { value: this });
    Object.freeze(this);
  }

  /**
   * What the bot does when a person writes. One handler per bot. Return a Reply, or a string.
   *
   * @param {(message: Message, ctx: Context) => Reply | string | Promise<Reply | string>} handler
   */
  onMessage(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onMessage takes a function (message, ctx) => Reply, received ${show(handler)}.`);
    if (this.#onMessage) throw new BotError("invalid_bot", "bot.onMessage is already set: a bot has one message handler. Route inside it, or use bot.onChoice.");
    this.#onMessage = handler;
    return this;
  }

  /**
   * What the bot does when the person picks this choice (see `Reply.choices`). A choice without a
   * handler reaches `onMessage`, with `message.choice` set.
   *
   * @param {string} id the id given to Reply.choices
   * @param {(message: Message, ctx: Context) => Reply | string | Promise<Reply | string>} handler
   */
  onChoice(id, handler) {
    if (typeof id !== "string" || !CHOICE_RE.test(id)) {
      throw new BotError("invalid_bot", `bot.onChoice takes the id of a choice (1 to 40 lowercase letters, digits or underscores), received ${show(id)}.`);
    }
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onChoice("${id}", handler) takes a function (message, ctx) => Reply.`);
    if (this.#onChoice.has(id)) throw new BotError("invalid_bot", `bot.onChoice("${id}") is already set.`);
    this.#onChoice.set(id, handler);
    return this;
  }

  /**
   * A tool the AI of a flow may call. The handler receives the arguments, checked and typed, then ctx.
   * It returns a text, an object, a list, or a ToolResult.
   *
   * @param {string} name a lowercase letter, then 1 to 31 lowercase letters, digits or underscores
   * @param {{ description: string, params?: Record<string, Param> }} definition
   * @param {(args: Record<string, any>, ctx: Context) => unknown} handler
   */
  tool(name, definition, handler) {
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      throw new ToolError(`The name of a tool is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores, e.g. "etat_commande", received ${show(name)}.`);
    }
    if (this.#tools.has(name)) throw new ToolError(`The tool ${name} is declared twice: each tool has its own name.`);
    if (this.timeout > LIMITS.toolsTimeoutMax) {
      throw new ToolError(`A bot with tools has ${LIMITS.toolsTimeoutMax} seconds at most, for the whole bot, messages included `
        + `(the AI is waiting for the tool during a live conversation), and this one has a timeout of ${this.timeout}: `
        + `build it with { timeout: ${LIMITS.toolsTimeoutMax} } or less, or put the tool ${name} in a second bot.`);
    }
    if (this.#tools.size >= LIMITS.tools) throw new ToolError(`A bot has ${LIMITS.tools} tools at most: ${name} is one too many. Join two tools, or make a second bot.`);
    if (!isObject(definition) || typeof handler !== "function") {
      throw new ToolError(`bot.tool("${name}", { description, params }, handler): a definition, then the function that answers.`);
    }
    const unknown = Object.keys(definition).find((key) => key !== "description" && key !== "params");
    if (unknown) throw new ToolError(`Unknown key \`${unknown}\` in the definition of ${name}: it takes description and params.`);
    const { description, params = {} } = definition;
    const length = typeof description === "string" ? description.trim().length : -1;
    if (length < LIMITS.descriptionMin || length > LIMITS.descriptionMax) {
      throw new ToolError(`The description of ${name} has ${LIMITS.descriptionMin} to ${LIMITS.descriptionMax} characters`
        + `${length >= 0 ? ` (it has ${length})` : ""}: the AI reads it to know when to call the tool.`);
    }
    if (!isPlain(params)) throw new ToolError(`The params of ${name} are an object, e.g. { numero: t.string("Le numéro de la commande") }.`);
    for (const [key, param] of Object.entries(params)) {
      if (!PARAM_RE.test(key)) throw new ToolError(`\`${key}\` is not a parameter name for ${name}: letters, digits and underscores, not starting with a digit.`);
      if (!(param instanceof Param)) {
        throw new ToolError(`The parameter \`${key}\` of ${name} is built with t.string(), t.number(), t.integer(), t.boolean() or t.enum([...]), received ${show(param)}.`);
      }
    }
    const required = Object.keys(params).filter((key) => params[key].required);
    const schema = { type: "object", properties: Object.fromEntries(Object.entries(params).map(([key, param]) => [key, param.toSchema()])),
      ...(required.length ? { required } : {}) };
    const size = JSON.stringify(schema).length;
    if (size > LIMITS.schemaLength) {
      throw new ToolError(`The parameters of ${name} weigh ${size} characters as JSON Schema, ${LIMITS.schemaLength} at most: shorten the descriptions.`);
    }
    this.#tools.set(name, { description: description.trim(), params: { ...params }, schema, handler });
    return this;
  }

  /** The names of the tools declared, in order. */
  get tools() {
    return [...this.#tools.keys()];
  }

  /**
   * What `technas deploy` sends with the code: name, events, tools and their parameters, timeout,
   * time zone, language, hosts, fallback. Built from this object: you write none of it by hand.
   */
  manifest() {
    const hears = this.#onMessage !== null || this.#onChoice.size > 0;
    if (!hears && !this.#tools.size) {
      throw new BotError("invalid_bot", `The bot ${this.name} does nothing yet: add bot.onMessage((message, ctx) => Reply.text("...")) or bot.tool(...).`);
    }
    return {
      nom: this.name,
      evenements: [...(hears ? [MESSAGE] : []), ...(this.#tools.size ? [TOOL] : [])],
      outils: [...this.#tools].map(([nom, tool]) => ({ nom, description: tool.description, parametres: tool.schema })),
      delai_s: this.timeout,
      fuseau: this.timezone,
      langue: this.language,
      reseau: [...this.network],
      ...(this.fallback === undefined ? {} : { repli: this.fallback }),
    };
  }

  // What gives ctx.technas: the client of a test, or the SDK itself for a bot built with { sdk: true }.
  async #sdk(raw) {
    if (raw?.technas) return { technas: raw.technas };
    return this.sdk ? { connect: await sdk(this.name) } : {};
  }

  async #answerMessage(event, raw) {
    const message = new Message({ text: event.text, sender: event.from, name: event.name, id: event.id, choice: event.choice,
      country: event.country, language: event.language ?? this.language });
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log },
      { timezone: event.timezone ?? this.timezone, language: message.language, now: event.now,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, ...(await this.#sdk(raw)) });
    const handler = (message.choice !== null && this.#onChoice.get(message.choice)) || this.#onMessage;
    if (!handler) {
      throw new BotError("no_handler", message.choice !== null
        ? `The bot ${this.name} has no handler for the choice "${message.choice}": add bot.onChoice("${message.choice}", ...) or bot.onMessage(...).`
        : `The bot ${this.name} has no message handler: add bot.onMessage((message, ctx) => Reply.text("...")).`);
    }
    const where = handler === this.#onMessage ? "The onMessage handler" : `The onChoice("${message.choice}") handler`;
    const reply = Reply.from(await handler(message, ctx), where);
    return { reply, wire: reply.toWire(), state: stateOf(ctx.state) };
  }

  async #answerTool(event, raw, strict) {
    const name = event.outil;
    const tool = this.#tools.get(name);
    if (!tool) {
      throw new ToolError(`The bot ${this.name} has no tool ${show(name)}. Its tools: ${this.tools.join(", ") || "none"}. Declare it with bot.tool(...).`);
    }
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log },
      { timezone: this.timezone, language: this.language, ...(await this.#sdk(raw)) });
    const given = isObject(event.arguments) ? event.arguments : {};
    const args = {};
    const wrong = [];
    for (const [key, param] of Object.entries(tool.params)) {
      try {
        args[key] = param.read(key, given[key]);
      } catch (error) {
        wrong.push(error.message);
      }
    }
    if (wrong.length) {
      const message = `Wrong arguments for ${name}: ${wrong.join(" ")}`;
      if (strict) throw new ToolError(message);
      // The AI reads this and calls again with the right arguments: better than the fallback.
      ctx.log(message);
      return new ToolResult(message);
    }
    return ToolResult.from(await tool.handler(args, ctx), `The tool ${name}`);
  }

  async #handle(event, raw) {
    if (!isObject(event)) throw new BotError("invalid_event", `handle(event, ctx) takes an event object, received ${show(event)}.`);
    if (event.type === MESSAGE) {
      const { wire, state } = await this.#answerMessage(event, raw);
      // The memory: an object replaces it, null erases it, and nothing is said when it was empty and still is.
      if (Object.keys(state).length) return { ...wire, etat: state };
      return isPlain(event.state) && Object.keys(event.state).length ? { ...wire, etat: null } : wire;
    }
    if (event.type === TOOL) return (await this.#answerTool(event, raw, false)).toWire();
    throw new BotError("invalid_event", `Unknown event type ${show(event.type)}: a bot receives "${MESSAGE}" and "${TOOL}".`);
  }

  /**
   * Plays a message on this machine, as WhatsApp would: no network, no key, nothing sent.
   * Gives the reply and the memory after it; pass that memory back as `state` to play the next turn.
   * `technas`: what `ctx.technas` is during the test, e.g. a fake client, so that nothing is called.
   *
   * @param {string} text what the person writes
   * @param {{ state?: Record<string, unknown>, choice?: string, sender?: string, name?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<MessageResult>}
   */
  async testMessage(text = "", options = {}) {
    const { state = {}, choice = null, sender = "22890000000", name = "Test", country = null, secrets = {}, now, log = () => {}, technas } = options;
    if (!isPlain(state)) throw new StateError(`testMessage: \`state\` is a plain object, received ${show(state)}.`);
    const event = { type: MESSAGE, id: null, text, choice, from: sender, name, country, language: this.language, timezone: this.timezone,
      now: Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000), state };
    const answer = await this.#answerMessage(event, { version: 0, secrets, log, technas, deadline: Date.now() + this.timeout * 1000 });
    return new MessageResult(answer.reply, answer.state);
  }

  /**
   * Calls a tool on this machine, as the AI would: no network, no key. Wrong arguments throw ToolError.
   *
   * @param {string} name
   * @param {Record<string, unknown>} [args]
   * @param {{ secrets?: Record<string, string>, sender?: string, log?: Function, technas?: object }} [options]
   * @returns {Promise<ToolResult>}
   */
  async testTool(name, args = {}, { secrets = {}, sender = "22890000000", log = () => {}, technas } = {}) {
    return this.#answerTool({ type: TOOL, outil: name, arguments: args, from: sender },
      { version: 0, secrets, log, technas, deadline: Date.now() + this.timeout * 1000 }, true);
  }
}
