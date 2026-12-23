import { LimitReached, TechnasError } from "./whatsapp.js";

export { LimitReached, TechnasError };
export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;
export declare const MAX_POSTS: 50;

export declare const SocialProvider: {
  /** A professional account (business or creator). */
  readonly INSTAGRAM: "instagram";
  /** Any account. Covers and captions, never the video file. */
  readonly TIKTOK: "tiktok";
};
export type SocialProviderValue = "instagram" | "tiktok";
export declare const MediaType: { readonly IMAGE: "image"; readonly VIDEO: "video"; readonly ALBUM: "album" };
export type MediaTypeValue = "image" | "video" | "album";
export type SocialOutcomeValue = "linked" | "refused" | "missing_permission" | "error";
export declare const SocialOutcome: {
  readonly LINKED: "linked";
  /** The person said no. */
  readonly REFUSED: "refused";
  /** The person agreed, but unticked what is needed to read the profile. */
  readonly MISSING_PERMISSION: "missing_permission";
  readonly ERROR: "error";
  /** Read from the query of your return page; `null` when the person did not come from a connection. */
  of(query: URLSearchParams | { social?: unknown } | null | undefined): SocialOutcomeValue | null;
};

/** No usable access under this name: `connect` (again). */
export declare class NotLinked extends TechnasError {
  /** There was an access, removed on the network or out of date. */
  readonly expired: boolean;
}

export interface SocialLink {
  /** Send the person here. It works once: never store it, never log it (not enumerable). */
  readonly url: string;
  /** Seconds before it stops working. */
  readonly expiresIn: number | null;
}
export interface SocialStatus {
  /** An access that works now: `profile()` can be read. */
  readonly linked: boolean;
  /** The provider can be connected at all. */
  readonly available: boolean;
  readonly username: string | null;
  readonly since: Date | null;
  /** There was an access, and the person must agree again. */
  readonly needsRelink: boolean;
}
export interface SocialMedia {
  readonly type: MediaTypeValue;
  readonly url: string;
  readonly thumbnailUrl: string | null;
  /** An image in every case: the picture itself, or the thumbnail of a video. */
  readonly stillUrl: string | null;
}
export interface SocialPost {
  readonly id: string;
  readonly type: MediaTypeValue;
  readonly caption: string;
  readonly url: string;
  readonly publishedAt: Date | null;
  readonly media: readonly SocialMedia[];
  /** The first image of the post. It expires (hours on TikTok, days on Instagram): copy it, do not store the address. */
  readonly coverUrl: string | null;
}
export interface SocialProfile {
  readonly provider: SocialProviderValue;
  readonly username: string;
  readonly name: string;
  readonly bio: string;
  readonly website: string | null;
  readonly pictureUrl: string | null;
  readonly url: string;
  readonly postsCount: number;
  readonly posts: readonly SocialPost[];
}
export declare class SocialAccount {
  private constructor();
  readonly name: string;
  readonly provider: SocialProviderValue;
  /** The address where the person agrees. `expiresIn`: seconds, 300 to 172800 (two days). */
  connect(request: { returnUrl: string; expiresIn?: number }): Promise<SocialLink>;
  status(): Promise<SocialStatus>;
  /** The profile and the latest posts (`limit`: 1 to 50, 25 by default). Throws `NotLinked` without a usable access. */
  profile(request?: { limit?: number }): Promise<SocialProfile>;
  /** Technas forgets the access. `false` when nothing was linked. */
  disconnect(): Promise<boolean>;
}
export interface TechnasSocial {
  /** `name`: YOUR stable identifier for the person (never a phone number or an e-mail). */
  account(name: string, provider?: SocialProviderValue): SocialAccount;
}
export declare function createTechnasSocial(options?: { secret?: string; baseUrl?: string; fetch?: typeof fetch }): TechnasSocial;
