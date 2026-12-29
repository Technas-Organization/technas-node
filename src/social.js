// `technas/social` : read a person's own Instagram or TikTok profile and posts, once they agreed. Read only.
//
//   import { createTechnas } from "technas";
//   import { SocialOutcome } from "technas/social";
//   const awa = createTechnas().social.account("user-42");             // reads TECHNAS_SECRET; Instagram is the default
//   const link = await awa.connect({ returnUrl: "https://example.com/profile" });
//   redirectTo(link.url);                                               // the person agrees on Instagram, then comes back
//   // back on your page: ?social=linked&provider=instagram&link=user-42
//   if (SocialOutcome.of(url.searchParams) === SocialOutcome.LINKED) {
//     const profile = await awa.profile({ limit: 12 });
//     for (const post of profile.posts) console.log(post.caption, post.coverUrl);   // copy the image: its address expires
//   }
//   await awa.disconnect();                                             // forget the access
//   const awaTikTok = createTechnas().social.account("user-42", SocialProvider.TIKTOK);   // the same four gestures
//
// On TikTok, a post is a video and `post.coverUrl` its cover: TikTok never gives the video file.
//
// The access token never leaves Technas. `returnUrl` is declared first in the Technas Console (app, API access, return
// URLs), and the `social` service is switched on there. Server side only.
import { resolveSecret } from "./secret.js";
import { LimitReached, TechnasError, errorOf } from "./whatsapp.js";

export { LimitReached, TechnasError };
export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.70.2";
export const MAX_POSTS = 50;
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const SocialProvider = Object.freeze({ INSTAGRAM: "instagram", TIKTOK: "tiktok" });
export const MediaType = Object.freeze({ IMAGE: "image", VIDEO: "video", ALBUM: "album" });
const OUTCOMES = { LINKED: "linked", REFUSED: "refused", MISSING_PERMISSION: "missing_permission", ERROR: "error" };
/** How the person came back. It says what to SHOW: what is linked is read with `status()`, never trusted from the address. */
export const SocialOutcome = Object.freeze({
  ...OUTCOMES,
  /** From a `URLSearchParams` or a plain query object; `null` when the person did not come from a connection. */
  of(query) {
    const said = typeof query?.get === "function" ? query.get("social") : query?.social;
    return Object.values(OUTCOMES).find((outcome) => outcome === said) ?? null;
  },
});

/** No usable access under this name: `connect` (again). `expired`: there was one, removed on the network or out of date. */
export class NotLinked extends TechnasError {
  get expired() {
    return this.code === "relink_required";
  }
}

const text = (value) => (typeof value === "string" ? value : "");
const https = (value) => (typeof value === "string" && value.startsWith("https://") ? value : null);
const objects = (value) => (Array.isArray(value) ? value.filter((x) => x !== null && typeof x === "object") : []);
const mediaType = (value) => Object.values(MediaType).find((type) => type === value) ?? MediaType.IMAGE;
const invalid = (message) => new TechnasError("invalid_request", message);

function published(value) {
  const date = new Date(text(value).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));   // Instagram writes +0000
  return Number.isNaN(date.getTime()) ? null : date;
}

export class SocialLink {
  constructor(url, expiresIn) {
    // It works once: not enumerable, so that it does not end up in a log.
    Object.defineProperty(this, "url", { value: url, enumerable: false });
    this.expiresIn = expiresIn;
    Object.freeze(this);
  }
}

export class SocialStatus {
  constructor(raw) {
    this.needsRelink = raw.needs_relink === true;
    this.linked = raw.linked === true && !this.needsRelink;
    this.available = raw.available === true;
    this.username = text(raw.username) || null;
    this.since = Number.isInteger(raw.since) && raw.since > 0 ? new Date(raw.since * 1000) : null;
    Object.freeze(this);
  }
}

export class SocialMedia {
  constructor(raw) {
    this.type = mediaType(raw.type);
    this.url = raw.url;
    this.thumbnailUrl = https(raw.thumbnail_url);
    Object.freeze(this);
  }

  /** An image in every case: the picture itself, or the thumbnail of a video. */
  get stillUrl() {
    return this.type === MediaType.VIDEO ? this.thumbnailUrl : this.url;
  }
}

export class SocialPost {
  constructor(raw) {
    this.id = text(raw.id);
    this.type = mediaType(raw.type);
    this.caption = text(raw.caption);
    this.url = text(raw.url);
    this.publishedAt = published(raw.published_at);
    this.media = Object.freeze(objects(raw.media).filter((m) => https(m.url)).map((m) => new SocialMedia(m)));
    Object.freeze(this);
  }

  /** The first image of the post. It expires (hours on TikTok, days on Instagram): copy it, do not store the address. */
  get coverUrl() {
    return this.media.map((m) => m.stillUrl).find(Boolean) ?? null;
  }
}

export class SocialProfile {
  constructor(provider, raw) {
    this.provider = provider;
    this.username = text(raw.username);
    this.name = text(raw.name);
    this.bio = text(raw.bio);
    this.website = text(raw.website) || null;
    this.pictureUrl = https(raw.picture_url);
    this.url = text(raw.url);
    this.postsCount = Number.isInteger(raw.posts_count) ? raw.posts_count : 0;
    this.posts = Object.freeze(objects(raw.posts).map((post) => new SocialPost(post)));
    Object.freeze(this);
  }
}

/** One person's account on one network: `connect`, `status`, `profile`, `disconnect`. */
export class SocialAccount {
  #call;
  #path;

  constructor(call, name, provider) {
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      throw invalid("account(name): your identifier for the person, lowercase letters, digits, - and _, 64 at most");
    }
    if (!Object.values(SocialProvider).includes(provider)) throw invalid("account(name, provider): a SocialProvider");
    this.name = name;
    this.provider = provider;
    this.#call = call;
    this.#path = `/v1/social/links/${provider}/${name}`;
  }

  /** The address where the person agrees. `expiresIn`: seconds, 300 to 172800 (two days). */
  async connect({ returnUrl, expiresIn } = {}) {
    if (!https(returnUrl)) throw invalid("returnUrl: an https:// address declared in the Technas Console");
    const raw = await this.#call("POST", "/v1/social/links", {
      provider: this.provider, name: this.name, return_url: returnUrl,
      ...(expiresIn === undefined ? {} : { expires_in: expiresIn }),
    });
    if (!https(raw.url)) throw new TechnasError("unavailable", "Technas returned no connection link: try again");
    return new SocialLink(raw.url, Number.isInteger(raw.expires_in) ? raw.expires_in : null);
  }

  async status() {
    return new SocialStatus(await this.#call("GET", this.#path));
  }

  /** The profile and the latest posts (`limit`: 1 to 50). Throws `NotLinked` when there is no usable access. */
  async profile({ limit = 25 } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_POSTS) throw invalid(`limit: a whole number from 1 to ${MAX_POSTS}`);
    return new SocialProfile(this.provider, await this.#call("GET", `${this.#path}/profile?limit=${limit}`));
  }

  /** Technas forgets the access. `false` when nothing was linked. */
  async disconnect() {
    try {
      await this.#call("DELETE", this.#path);
      return true;
    } catch (error) {
      if (error instanceof NotLinked) return false;
      throw error;
    }
  }
}

/**
 * `t.social`: `account(name)` is one person's account, under your own identifier.
 *
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasSocial(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let apiKey;
  // The secret is read at the first call: importing without the environment variable breaks nothing.
  const key = () => {
    if (apiKey) return apiKey;
    const match = SECRET_RE.exec(resolveSecret(options.secret) ?? "");
    if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
    return (apiKey = match[2]);
  };

  async function call(method, path, body) {
    const headers = { Authorization: `Bearer ${key()}`, "User-Agent": `technas-node/${VERSION}`,
                      ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
    let response;
    try {
      response = await (options.fetch ?? fetch)(new URL(baseUrl + path), {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (response.ok) return data ?? {};
    const error = errorOf(response, data);
    if (error.code === "not_linked" || error.code === "relink_required") throw new NotLinked(error.code, error.message, error.status);
    throw error;
  }

  return {
    /** `name`: YOUR stable identifier for the person (never a phone number or an e-mail). */
    account(name, provider = SocialProvider.INSTAGRAM) {
      return new SocialAccount(call, name, provider);
    },
  };
}
