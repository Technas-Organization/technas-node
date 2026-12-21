// The listing of a hosted bot: what a store shows of it. No dependency.
//
//   import { Bot, Country } from "technas/bot";
//   import { Category, Listing, Price, PriceUnit, Publisher, Texts } from "technas/listing";
//
//   const bot = new Bot("anglais");
//   bot.listing(new Listing({
//     slug: "dodokpo",                                    // its public name: bots.technas.fr/dodokpo
//     name: "Dodokpo",
//     icon: "https://media.example.com/dodokpo/icon.png",
//     screenshots: ["https://media.example.com/dodokpo/1.png"],
//     tagline: new Texts({ fr: "Ton niveau en langues, en quelques minutes", en: "Your language level in a few minutes", pt: "…", es: "…", de: "…", it: "…" }),
//     description: new Texts({ fr: "…", en: "…", pt: "…", es: "…", de: "…", it: "…" }),
//     category: Category.EDUCATION,
//     prices: [new Price(500, "XOF", { per: PriceUnit.MONTH, countries: [Country.TG] })],   // none: the bot is free
//     countries: [Country.TG, Country.BJ],                                                 // left out: every country
//     publisher: new Publisher("Technas OÜ", { website: "https://technas.fr", email: "hello@technas.fr" }),
//   }));
//
// `technas deploy` sends it with the bot. `t.functions.listing.put("anglais", listing)` writes it without deploying;
// the Console edits it too. A deploy replaces the listing kept by Technas only when the one of the code changed since
// the deploy before: an edit made in the Console stays until the code says something else.
//
// A listing is born a DRAFT and nothing here publishes it: the status is never declared. Technas decides when a
// listing is shown.
//
// The rules are the ones Technas applies (the same cases run on the server, here and in the Python SDK:
// `test/listing_cases.json`). A mistake throws `ListingError` when the object is built; `error.field` names the key of
// `technas.json` at fault (`identifiant`, `editeur.nom`...).
//
// `Fiche`, `Textes`, `Prix`, `Unite`, `Categorie` and `Editeur` are the same classes, in French.

/** The six languages of a listing. Every text is written in each of them. */
export const LANGUAGES = Object.freeze(["fr", "en", "pt", "es", "de", "it"]);

/** Where the store files the bot. A closed list. */
export const Category = Object.freeze({
  EDUCATION: "education", SHOPPING: "commerce", BEAUTY: "beaute", REAL_ESTATE: "immobilier", HEALTH: "sante", FINANCE: "finance",
  PUBLIC_SERVICES: "services_publics", TRANSPORT: "transport", FOOD: "restauration", ENTERTAINMENT: "divertissement",
  PRODUCTIVITY: "productivite", JOBS: "emploi", OTHER: "autre",
});

/** What a price pays for: once, or per message, minute, session, day, week, month or year. */
export const PriceUnit = Object.freeze({
  ONCE: "unique", MESSAGE: "message", MINUTE: "minute", SESSION: "seance", DAY: "jour", WEEK: "semaine", MONTH: "mois", YEAR: "an",
});

export const CATEGORIES = Object.freeze(Object.values(Category));
export const UNITS = Object.freeze(Object.values(PriceUnit));
/** Addresses of the site and bots of Technas: no listing takes them. */
export const RESERVED = Object.freeze(["technas", "admin", "api", "www", "bot", "bots", "magasin", "store", "catalogue", "categories",
  "editeur", "editeurs", "signaler", "aide", "legal", "static", "assets", "sena", "alma", "mofiala", "afa", "atelier"]);
export const LIMITS = Object.freeze({
  name: [2, 30], tagline: [10, 80], description: [40, 1500], label: [1, 60], screenshots: 8, prices: 12, countries: 250,
  url: 300, amount: 1_000_000_000, publisherName: [2, 60],
});

const SLUG = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const IMAGE = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(\/[A-Za-z0-9._~%+-]+)+\.(png|jpg|jpeg|webp)$/;
const SITE = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(\/[A-Za-z0-9._~%+/-]*)?$/;
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
const CURRENCY = /^[A-Z]{3}$/;
const COUNTRY = /^[A-Z]{2}$/;
const KEYS = ["identifiant", "nom", "icone", "captures", "accroche", "description", "categorie", "prix", "pays", "editeur"];
const REQUIRED = ["identifiant", "nom", "icone", "accroche", "description", "categorie", "editeur"];
const SIX = LANGUAGES.join(", ");

/** A listing Technas would refuse. `field`: the key of `technas.json` at fault (`nom`, `editeur.site`...). */
export class ListingError extends Error {
  constructor(field, message) {
    super(message);
    this.name = "ListingError";
    this.field = field;
  }
}

// ── The rules, on the format of technas.json (the same on the server and in the Python SDK) ──────

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const count = (text) => [...text].length;          // signs, as the server counts them, not UTF-16 units
const show = (value) => JSON.stringify(value) ?? String(value);

function text(value, low, high) {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  const size = count(clean);
  if (size < low || size > high) return null;
  for (const sign of clean) if (sign.codePointAt(0) < 32 && sign !== "\n") return null;
  return clean;
}

function texts(value, low, high, lines = false) {
  if (!isObject(value)) return null;
  const given = Object.keys(value);
  if (given.length !== LANGUAGES.length || !LANGUAGES.every((language) => given.includes(language))) return null;
  const clean = {};
  for (const language of LANGUAGES) {
    const one = text(value[language], low, high);
    if (one === null || (!lines && one.includes("\n"))) return null;
    clean[language] = one;
  }
  return clean;
}

function codes(value, most) {
  if (!Array.isArray(value) || value.length < 1 || value.length > most
    || value.some((code) => typeof code !== "string" || !COUNTRY.test(code)) || new Set(value).size !== value.length) return null;
  return [...value];
}

function amountHolds(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || !(value > 0 && value <= LIMITS.amount)) return false;
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

function price(raw) {
  if (!isObject(raw) || Object.keys(raw).some((key) => !["montant", "devise", "unite", "pays", "libelle"].includes(key))
    || !amountHolds(raw.montant) || typeof raw.devise !== "string" || !CURRENCY.test(raw.devise) || !UNITS.includes(raw.unite)) return null;
  const clean = { montant: Number.isInteger(raw.montant) ? raw.montant : Math.round(raw.montant * 100) / 100, devise: raw.devise, unite: raw.unite };
  if ("pays" in raw) {
    const where = codes(raw.pays, LIMITS.countries);
    if (where === null) return null;
    clean.pays = where;
  }
  if ("libelle" in raw) {
    const label = texts(raw.libelle, ...LIMITS.label);
    if (label === null) return null;
    clean.libelle = label;
  }
  return clean;
}

/**
 * The listing as Technas keeps it (texts trimmed, amounts tidied), from the `fiche` of `technas.json`.
 * Throws `ListingError` on the first mistake.
 */
export function check(raw) {
  if (!isObject(raw)) {
    throw new ListingError("fiche", "A listing is an object: build it with new Listing({ slug, name, icon, tagline, description, category, publisher }).");
  }
  for (const key of Object.keys(raw).filter((k) => !KEYS.includes(k)).sort()) {
    throw new ListingError(key, `A listing has no ${show(key)}: its keys are ${KEYS.join(", ")}. The status of a listing is never declared: Technas decides when it is shown.`);
  }
  for (const key of REQUIRED) if (!(key in raw)) throw new ListingError(key, `A listing needs ${show(key)}.`);
  const slug = raw.identifiant;
  if (typeof slug !== "string" || !SLUG.test(slug) || slug.includes("--")) {
    throw new ListingError("identifiant", `slug: ${show(slug)}: the public name of the bot in its address, 3 to 32 characters: a lowercase letter, then lowercase letters, digits or single hyphens, e.g. slug: "my-bot".`);
  }
  if (RESERVED.includes(slug)) throw new ListingError("identifiant", `slug: ${show(slug)} is reserved: choose another one.`);
  const name = text(raw.nom, ...LIMITS.name);
  if (name === null || name.includes("\n")) {
    throw new ListingError("nom", `name is the name people see, ${LIMITS.name[0]} to ${LIMITS.name[1]} characters on one line (got ${show(raw.nom)}).`);
  }
  const image = (value) => typeof value === "string" && count(value) <= LIMITS.url && IMAGE.test(value);
  if (!image(raw.icone)) {
    throw new ListingError("icone", `icon is the https address of a square image (png, jpg or webp), without ? or #, ${LIMITS.url} characters at most (got ${show(raw.icone)}).`);
  }
  const screenshots = "captures" in raw ? raw.captures : [];
  if (!Array.isArray(screenshots) || screenshots.length > LIMITS.screenshots || new Set(screenshots.map(String)).size !== screenshots.length
    || !screenshots.every(image)) {
    throw new ListingError("captures", `screenshots is a list of ${LIMITS.screenshots} https addresses of images at most (png, jpg or webp), all different.`);
  }
  const tagline = texts(raw.accroche, ...LIMITS.tagline);
  if (tagline === null) {
    throw new ListingError("accroche", `tagline is one sentence per language (${SIX}), ${LIMITS.tagline[0]} to ${LIMITS.tagline[1]} characters each, on one line: tagline: new Texts({ fr, en, pt, es, de, it }).`);
  }
  const description = texts(raw.description, ...LIMITS.description, true);
  if (description === null) {
    throw new ListingError("description", `description is one text per language (${SIX}), ${LIMITS.description[0]} to ${LIMITS.description[1]} characters each: description: new Texts({ fr, en, pt, es, de, it }).`);
  }
  if (!CATEGORIES.includes(raw.categorie)) {
    throw new ListingError("categorie", `category is a constant of Category, e.g. category: Category.EDUCATION (one of ${Object.keys(Category).join(", ")}).`);
  }
  const prices = "prix" in raw ? raw.prix : [];
  const cleanPrices = Array.isArray(prices) && prices.length <= LIMITS.prices ? prices.map(price) : null;
  if (cleanPrices === null || cleanPrices.includes(null)) {
    throw new ListingError("prix", `prices is a list of ${LIMITS.prices} Price at most (none: the bot is free), each new Price(amount, currency, { per: PriceUnit.MONTH }): an amount above 0 with two decimals at most, a currency of three capital letters ("XOF", "EUR"), a PriceUnit, and if you like countries: [Country.TG] and label: new Texts(...) of ${LIMITS.label[1]} characters at most.`);
  }
  let countries = null;
  if ("pays" in raw) {
    countries = codes(raw.pays, LIMITS.countries);
    if (countries === null) {
      throw new ListingError("pays", "countries is the list of the countries where the bot is offered, each once: countries: [Country.TG, Country.FR]. Left out: every country.");
    }
  }
  const publisher = raw.editeur;
  if (!isObject(publisher) || Object.keys(publisher).some((key) => !["nom", "site", "email"].includes(key))) {
    throw new ListingError("editeur", 'publisher is a Publisher: publisher: new Publisher("My company", { website: "https://example.com", email: "hello@example.com" }).');
  }
  const cleanPublisher = {};
  const publisherName = text(publisher.nom, ...LIMITS.publisherName);
  if (publisherName === null || publisherName.includes("\n")) {
    throw new ListingError("editeur.nom", `The name of a publisher is who publishes the bot, ${LIMITS.publisherName[0]} to ${LIMITS.publisherName[1]} characters: new Publisher("My company").`);
  }
  cleanPublisher.nom = publisherName;
  if ("site" in publisher) {
    if (typeof publisher.site !== "string" || count(publisher.site) > LIMITS.url || !SITE.test(publisher.site)) {
      throw new ListingError("editeur.site", `The website of a publisher is an https address, e.g. website: "https://example.com" (got ${show(publisher.site)}).`);
    }
    cleanPublisher.site = publisher.site;
  }
  if ("email" in publisher) {
    if (typeof publisher.email !== "string" || count(publisher.email) > 120 || !EMAIL.test(publisher.email)) {
      throw new ListingError("editeur.email", `The email of a publisher is one contact address, e.g. email: "hello@example.com" (got ${show(publisher.email)}).`);
    }
    cleanPublisher.email = publisher.email;
  }
  return { identifiant: slug, nom: name, icone: raw.icone, captures: [...screenshots], accroche: tagline, description, categorie: raw.categorie,
    prix: cleanPrices, ...(countries !== null ? { pays: countries } : {}), editeur: cleanPublisher };
}

// ── The objects ──────────────────────────────────────────────────────────────────────────────

function list(value, what, field) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ListingError(field, `${what} is a list.`);
  // A constant (`Country.TG`) as its code; anything else as it is.
  return value.map((one) => (one !== null && typeof one === "object" && typeof one.toJSON === "function" ? one.toJSON() : one));
}

/**
 * One text per language, the six of them: `new Texts({ fr: "…", en: "…", pt: "…", es: "…", de: "…", it: "…" })`.
 * `Texts.same("Pack")` writes the same text in every language (a brand name, a number).
 */
export class Texts {
  constructor(given) {
    const keys = isObject(given) ? Object.keys(given) : [];
    const missing = LANGUAGES.filter((language) => !keys.includes(language));
    const extra = keys.filter((language) => !LANGUAGES.includes(language));
    if (!isObject(given) || missing.length || extra.length) {
      throw new TypeError(`new Texts({ ${SIX} }): one text per language, the six of them`
        + `${missing.length ? ` (missing: ${missing.join(", ")})` : ""}${extra.length ? ` (unknown: ${extra.join(", ")})` : ""}.`);
    }
    for (const language of LANGUAGES) this[language] = given[language];
    Object.freeze(this);
  }

  static same(text) {
    return new Texts(Object.fromEntries(LANGUAGES.map((language) => [language, text])));
  }

  static fromWire(raw) {
    return new Texts(Object.fromEntries(LANGUAGES.map((language) => [language, raw[language]])));
  }

  toWire() {
    return Object.fromEntries(LANGUAGES.map((language) => [language, this[language]]));
  }
}

const wireTexts = (value) => (value instanceof Texts ? value.toWire() : value);

/**
 * One price of the bot: `new Price(500, "XOF", { per: PriceUnit.MONTH })`.
 *
 * `amount`: above 0, two decimals at most. `currency`: three capital letters (`"XOF"`, `"EUR"`). `per`: a `PriceUnit`
 * (`ONCE` by default). `countries`: where this price applies (`[Country.TG]`); left out: wherever the bot is offered.
 * `label`: a `Texts` of 60 characters at most (« Pack of 100 credits »).
 */
export class Price {
  constructor(amount, currency, { per = PriceUnit.ONCE, countries, label } = {}) {
    const wire = { montant: amount, devise: currency, unite: per };
    if (countries !== undefined && countries !== null) wire.pays = list(countries, "countries of a price", "prix");
    if (label !== undefined && label !== null) wire.libelle = wireTexts(label);
    const clean = price(wire);
    if (clean === null) {
      throw new ListingError("prix", `new Price(${show(amount)}, ${show(currency)}, ...): an amount above 0 with two decimals at most, a currency of three capital letters ("XOF", "EUR"), per: a PriceUnit, and if you like countries: [Country.TG] (each once) and label: new Texts(...) of ${LIMITS.label[1]} characters at most in each language.`);
    }
    this.amount = clean.montant;
    this.currency = clean.devise;
    this.per = clean.unite;
    this.countries = "pays" in clean ? Object.freeze([...clean.pays]) : null;
    this.label = "libelle" in clean ? Texts.fromWire(clean.libelle) : null;
    Object.freeze(this);
  }

  toWire() {
    return { montant: this.amount, devise: this.currency, unite: this.per,
      ...(this.countries !== null ? { pays: [...this.countries] } : {}), ...(this.label !== null ? { libelle: this.label.toWire() } : {}) };
  }
}

/**
 * Who publishes the bot: `new Publisher("My company", { website: "https://example.com", email: "hello@example.com" })`.
 * Shown on the listing. Whether a publisher is VERIFIED is decided by Technas, never declared here.
 */
export class Publisher {
  constructor(name, { website, email } = {}) {
    this.name = name;
    this.website = website ?? null;
    this.email = email ?? null;
    Object.freeze(this);
  }

  toWire() {
    return { nom: this.name, ...(this.website !== null ? { site: this.website } : {}), ...(this.email !== null ? { email: this.email } : {}) };
  }
}

const OPTIONS = ["slug", "name", "icon", "screenshots", "tagline", "description", "category", "prices", "countries", "publisher"];

/**
 * What a store shows of the bot. See the top of this file for an example; every option is checked when it is built.
 *
 * `slug`: the public name of the bot in its address (3 to 32: a lowercase letter, then lowercase letters, digits or
 * single hyphens), unique among all the bots of Technas: the first to take it keeps it. `name`: 2 to 30 characters.
 * `icon`: the https address of a square image (png, jpg, webp). `tagline` (10 to 80 characters, one line) and
 * `description` (40 to 1500) are `Texts`: the six languages. `category`: a `Category`. `publisher`: a `Publisher`.
 * `screenshots`: 8 https images at most. `prices`: 12 `Price` at most; none: the bot is free. `countries`: where the
 * bot is offered; left out: every country.
 */
export class Listing {
  #wire;

  constructor(options) {
    if (!isObject(options)) throw new ListingError("fiche", "new Listing({ slug, name, icon, tagline, description, category, publisher }): an object of options.");
    for (const key of Object.keys(options)) {
      if (!OPTIONS.includes(key)) {
        throw new ListingError(key, `new Listing({...}) has no ${show(key)}: its options are ${OPTIONS.join(", ")}. The status of a listing is never declared: Technas decides when it is shown.`);
      }
    }
    const { slug, name, icon, screenshots, tagline, description, category, prices, countries, publisher } = options;
    if (!(tagline instanceof Texts)) throw new ListingError("accroche", "tagline is a Texts: tagline: new Texts({ fr, en, pt, es, de, it }).");
    if (!(description instanceof Texts)) throw new ListingError("description", "description is a Texts: description: new Texts({ fr, en, pt, es, de, it }).");
    if (!(publisher instanceof Publisher)) throw new ListingError("editeur", 'publisher is a Publisher: publisher: new Publisher("My company").');
    const givenPrices = list(prices, "prices", "prix");
    if (givenPrices.some((one) => !(one instanceof Price))) {
      throw new ListingError("prix", 'prices holds new Price(...): prices: [new Price(500, "XOF", { per: PriceUnit.MONTH })].');
    }
    const wire = { identifiant: slug, nom: name, icone: icon, captures: list(screenshots, "screenshots", "captures"), accroche: tagline.toWire(),
      description: description.toWire(), categorie: category, prix: givenPrices.map((one) => one.toWire()), editeur: publisher.toWire() };
    if (countries !== undefined && countries !== null) wire.pays = list(countries, "countries", "pays");
    this.#fill(check(wire));
  }

  #fill(clean) {
    this.#wire = clean;
    this.slug = clean.identifiant;
    this.name = clean.nom;
    this.icon = clean.icone;
    this.screenshots = Object.freeze([...clean.captures]);
    this.tagline = Texts.fromWire(clean.accroche);
    this.description = Texts.fromWire(clean.description);
    this.category = clean.categorie;
    this.prices = Object.freeze(clean.prix.map((one) => new Price(one.montant, one.devise, { per: one.unite, countries: one.pays,
      label: "libelle" in one ? Texts.fromWire(one.libelle) : undefined })));
    this.countries = "pays" in clean ? Object.freeze([...clean.pays]) : null;
    this.publisher = new Publisher(clean.editeur.nom, { website: clean.editeur.site, email: clean.editeur.email });
    Object.freeze(this);
  }

  /** True when the listing has no price. */
  get free() {
    return this.prices.length === 0;
  }

  /** The listing of a `technas.json` (its `fiche`), or the one Technas gives back. Checked the same way. */
  static fromWire(raw) {
    const clean = check(raw);
    return new Listing({
      slug: clean.identifiant, name: clean.nom, icon: clean.icone, screenshots: clean.captures, tagline: Texts.fromWire(clean.accroche),
      description: Texts.fromWire(clean.description), category: clean.categorie,
      prices: clean.prix.map((one) => new Price(one.montant, one.devise, { per: one.unite, countries: one.pays,
        label: "libelle" in one ? Texts.fromWire(one.libelle) : undefined })),
      ...("pays" in clean ? { countries: clean.pays } : {}),
      publisher: new Publisher(clean.editeur.nom, { website: clean.editeur.site, email: clean.editeur.email }),
    });
  }

  /** What `technas deploy` writes under `fiche` in the manifest. */
  toWire() {
    return JSON.parse(JSON.stringify(this.#wire));
  }
}

/** Seen by `bot.listing(...)`, which lives in another file of the archive: a listing built by THIS module. */
export const isListing = (value) => value instanceof Listing;
Object.defineProperty(Listing.prototype, Symbol.for("technas.listing"), { value: true });

// The same classes, in French.
export { Listing as Fiche, Texts as Textes, Price as Prix, PriceUnit as Unite, Category as Categorie, Publisher as Editeur };
