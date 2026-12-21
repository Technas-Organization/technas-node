// The listing of a hosted bot: what a store shows of it. See listing.mjs.

export declare const LANGUAGES: readonly ["fr", "en", "pt", "es", "de", "it"];
export type Language = (typeof LANGUAGES)[number];

export declare const Category: {
  readonly EDUCATION: "education"; readonly SHOPPING: "commerce"; readonly BEAUTY: "beaute"; readonly REAL_ESTATE: "immobilier";
  readonly HEALTH: "sante"; readonly FINANCE: "finance"; readonly PUBLIC_SERVICES: "services_publics"; readonly TRANSPORT: "transport";
  readonly FOOD: "restauration"; readonly ENTERTAINMENT: "divertissement"; readonly PRODUCTIVITY: "productivite"; readonly JOBS: "emploi";
  readonly OTHER: "autre";
};
export type Category = (typeof Category)[keyof typeof Category];

export declare const PriceUnit: {
  readonly ONCE: "unique"; readonly MESSAGE: "message"; readonly MINUTE: "minute"; readonly SESSION: "seance"; readonly DAY: "jour";
  readonly WEEK: "semaine"; readonly MONTH: "mois"; readonly YEAR: "an";
};
export type PriceUnit = (typeof PriceUnit)[keyof typeof PriceUnit];

export declare const CATEGORIES: readonly Category[];
export declare const UNITS: readonly PriceUnit[];
export declare const RESERVED: readonly string[];
export declare const LIMITS: {
  readonly name: readonly [number, number]; readonly tagline: readonly [number, number]; readonly description: readonly [number, number];
  readonly label: readonly [number, number]; readonly screenshots: number; readonly prices: number; readonly countries: number;
  readonly url: number; readonly amount: number; readonly publisherName: readonly [number, number];
};

/** A listing Technas would refuse. `field`: the key of `technas.json` at fault (`nom`, `editeur.site`...). */
export declare class ListingError extends Error {
  field: string;
  constructor(field: string, message: string);
}

/** One text per language, the six of them. `Texts.same("Pack")` writes the same text in every language. */
export declare class Texts {
  readonly fr: string; readonly en: string; readonly pt: string; readonly es: string; readonly de: string; readonly it: string;
  constructor(given: Record<Language, string>);
  static same(text: string): Texts;
  static fromWire(raw: Record<Language, string>): Texts;
  toWire(): Record<Language, string>;
}

/** One price of the bot: `new Price(500, "XOF", { per: PriceUnit.MONTH })`. */
export declare class Price {
  readonly amount: number;
  readonly currency: string;
  readonly per: PriceUnit;
  readonly countries: readonly string[] | null;
  readonly label: Texts | null;
  constructor(amount: number, currency: string, options?: { per?: PriceUnit; countries?: readonly string[]; label?: Texts });
  toWire(): Record<string, unknown>;
}

/** Who publishes the bot. Whether a publisher is VERIFIED is decided by Technas, never declared here. */
export declare class Publisher {
  readonly name: string;
  readonly website: string | null;
  readonly email: string | null;
  constructor(name: string, options?: { website?: string; email?: string });
  toWire(): Record<string, unknown>;
}

export interface ListingOptions {
  /** The public name of the bot in its address: 3 to 32, a lowercase letter, then lowercase letters, digits or single hyphens. Unique at Technas. */
  slug: string;
  /** 2 to 30 characters. */
  name: string;
  /** The https address of a square image (png, jpg, webp). */
  icon: string;
  /** 10 to 80 characters in each of the six languages, on one line. */
  tagline: Texts;
  /** 40 to 1500 characters in each of the six languages. */
  description: Texts;
  category: Category;
  publisher: Publisher;
  /** 8 https images at most. */
  screenshots?: readonly string[];
  /** 12 at most; none: the bot is free. */
  prices?: readonly Price[];
  /** Where the bot is offered (`[Country.TG]`); left out: every country. */
  countries?: readonly string[];
}

/** What a store shows of the bot. Checked when built (`ListingError`). Born a draft: nothing here publishes it. */
export declare class Listing {
  readonly slug: string;
  readonly name: string;
  readonly icon: string;
  readonly screenshots: readonly string[];
  readonly tagline: Texts;
  readonly description: Texts;
  readonly category: Category;
  readonly prices: readonly Price[];
  readonly countries: readonly string[] | null;
  readonly publisher: Publisher;
  /** True when the listing has no price. */
  readonly free: boolean;
  constructor(options: ListingOptions);
  static fromWire(raw: unknown): Listing;
  toWire(): Record<string, unknown>;
}

/** The listing as Technas keeps it, from the `fiche` of `technas.json`. Throws `ListingError` on the first mistake. */
export declare function check(raw: unknown): Record<string, unknown>;
export declare function isListing(value: unknown): value is Listing;

export { Listing as Fiche, Texts as Textes, Price as Prix, PriceUnit as Unite, Category as Categorie, Publisher as Editeur };
