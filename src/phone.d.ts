import { LimitReached, TechnasError } from "./whatsapp.js";

export { LimitReached, TechnasError };

export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

/** Whose number it is: `number.mode === NumberMode.SHARED`. */
export declare const NumberMode: {
  /** A number Technas lends: other accounts may be answered on it too. */
  readonly SHARED: "shared";
  /** Your own number, brought to Technas. */
  readonly OWN: "own";
};
export type NumberModeName = (typeof NumberMode)[keyof typeof NumberMode] | (string & {});

/**
 * An error of `t.phone`, returned by Technas or caught before any call (`status` is then 0). Also a `TechnasError`:
 * test `code` (`not_found`, `invalid_secret`, `unavailable`…). `not_found` (404): phone numbers are not open on this
 * Technas yet. A limit reached is a `LimitReached`, as for every product.
 */
export declare class PhoneError extends TechnasError {
  constructor(code: string, message: string, status?: number, errors?: Array<{ field: string; message: string }>);
}

/** A real phone number the bot of the account answers calls on. */
export interface PhoneNumber {
  /** The number people dial, international, with its +: "+33189310788". */
  number: string;
  /** `NumberMode.SHARED` (lent by Technas) or `NumberMode.OWN` (yours). */
  mode: NumberModeName;
}

export interface PhoneNumbers {
  /** Empty when Technas has given no number to this account. */
  numbers: PhoneNumber[];
}

export interface TechnasPhoneOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export interface TechnasPhone {
  numbers: {
    /**
     * The phone numbers your bot answers. A call there reaches `bot.onCallStart`, `bot.onCallSpeech`, `bot.onCallKeys`
     * and `bot.onCallEnd`, with `call.channel === Channel.PHONE`. Technas gives a number to an account for now.
     * Throws `PhoneError` (`not_found`) on a Technas that does not serve phone numbers yet.
     */
    list(): Promise<PhoneNumbers>;
  };
}

/** `t.phone` on its own, with the same options as `createTechnas`. Server side only. */
export declare function createTechnasPhone(options?: TechnasPhoneOptions): TechnasPhone;
