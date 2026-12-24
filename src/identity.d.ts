import { LimitReached, TechnasError } from "./whatsapp.js";
import type { CountryCode } from "./limits.js";
import {
  IdentityDocument, IdentityError, IdentityNotAvailable, IdentityState, IdentityStatus, IdentityUnavailable, IdentityVerification,
  MAX_DECLARED_NAME, MemoryIdentity, NoCreditsForIdentity, PersonIdentity,
} from "./bot.mjs";

export {
  IdentityDocument, IdentityError, IdentityNotAvailable, IdentityState, IdentityStatus, IdentityUnavailable, IdentityVerification,
  LimitReached, MAX_DECLARED_NAME, MemoryIdentity, NoCreditsForIdentity, PersonIdentity, TechnasError,
};
export type { IdentityStateValue } from "./bot.mjs";
export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

export interface IdentityStartRequest {
  /** YOUR identifier for the person: letters, digits and . : @ + - _, 1 to 128 characters. */
  person: string;
  /** The full name the person says is on the document, 2 to 200 characters. The name kept is the one READ on it. */
  declaredName: string;
  /** Where to send the person afterwards, https:// only. */
  returnUrl?: string;
  /** The issuing country, two letters, when you know it (it chooses the provider). */
  country?: string | CountryCode;
}

export interface TechnasIdentity {
  /** Opens the verification of `person` (or gives the one that exists). Send `url` to the person. */
  start(request: IdentityStartRequest): Promise<IdentityVerification>;
  /** Is the name of `person` verified, and since when. */
  status(request: { person: string }): Promise<IdentityStatus>;
}

export declare function createTechnasIdentity(options?: { secret?: string; baseUrl?: string; fetch?: typeof fetch }): TechnasIdentity;
