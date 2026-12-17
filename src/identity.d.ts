import { TechnasError } from "./whatsapp.js";

/**
 * The same class as the other modules. Codes of this module: `invalid_secret` (0), `invalid_request`
 * (0 before any call, or 422), `identity_not_available` (404: not open for this key),
 * `identity_disabled` (503: not switched on yet), `live_not_open` (403 or 503: test keys only for now),
 * `identity_unavailable` or `unavailable` (503 or 0).
 */
export { TechnasError };

export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

/** Where a verification stands. */
export declare const IdentityState: {
  /** The link is sent, not opened yet. */
  readonly OPEN: "ouverte";
  readonly IN_PROGRESS: "en_cours";
  readonly VERIFIED: "verifiee";
  /** The name is almost the one on the document: a person of your team decides in the console. */
  readonly TO_REVIEW: "a_revoir";
  /** Another name: call `start` again with the right one. */
  readonly REJECTED: "refusee";
  readonly EXPIRED: "expiree";
  readonly CANCELED: "annulee";
  /** Erased on request: remove what carries the name. */
  readonly WITHDRAWN: "retiree";
};
export type IdentityStateName = (typeof IdentityState)[keyof typeof IdentityState];

export interface IdentityDocument {
  /** `passport`, `id_card` or `driving_license`. */
  type: string | null;
  /** The issuing country, two letters (`TG`). */
  country: string | null;
}

export interface IdentityStatus {
  verified: boolean;
  /** `null` when never started, or for a state this package does not know yet. */
  state: IdentityStateName | null;
  verificationId: string | null;
  /** The name AS WRITTEN ON THE DOCUMENT, e.g. `"AGBEKO KOSSI"`. Never an image, a number or a birth date. */
  name: string | null;
  since: Date | null;
  document: IdentityDocument | null;
  assurance: string | null;
}

export interface IdentityVerification extends IdentityStatus {
  /** The Technas link to send to the person; `null` when already verified or being reviewed. */
  url: string | null;
  expiresAt: Date | null;
}

export interface StartIdentityRequest {
  /** Your own identifier for the person: letters, digits and `. : @ + - _`, 128 at most. */
  person: string;
  /** The full name the person says is on the document. The name kept is the one READ on it. */
  declaredName: string;
  /** Where to send the person afterwards: `https://` only, e.g. `https://wa.me/<your number>`. */
  returnUrl?: string;
  /** The expected issuing country, two letters, when you know it. */
  country?: string;
}

export interface TechnasIdentity {
  /** True with a tps_test_ secret. */
  readonly testMode: boolean;
  /** Opens the verification of `person`, once per person and per app (or returns the one that exists). */
  start(request: StartIdentityRequest): Promise<IdentityVerification>;
  /** Is the name of `person` verified, and since when. */
  status(request: { person: string }): Promise<IdentityStatus>;
}

export declare function createTechnasIdentity(options?: { secret?: string; baseUrl?: string; fetch?: typeof fetch }): TechnasIdentity;
