// `technas/beautygo`: BeautyGo behind your own screens (white label), from your server.
//
//   import { createBeautygo } from "technas/beautygo";
//   const beautygo = createBeautygo();                       // reads TECHNAS_SECRET
//
//   // Served today: one professional's page, with the key SHE gave you (bgo_pk_…).
//   const site = await beautygo.site({ key: process.env.BEAUTYGO_KEY }).site();
//
//   // PREVIEW (see STATUS): discovery, account, booking, deposit, reviews, messages, notifications.
//   const { providers } = await beautygo.providers.search({ q: "braids", near: { lat: 48.85, lng: 2.35 } });
//   const client = beautygo.as(userAccessToken);             // a Technas Accounts token of YOUR app
//   const booking = await client.bookings.create({ providerId, serviceId, startAt: "2027-01-12T10:00:00+01:00" });
//
// Nothing here holds business rules: prices, quotas, pauses and deposits are decided by BeautyGo's
// servers. This file only sends the call and gives the answer back.
import { TechnasError } from "@technas/accounts";
import { createBeautyGo } from "@beautygo/site";
import { createBeautyGoServer } from "@beautygo/site/server";

import { resolveSecret } from "./secret.js";

import { BEAUTYGO_ROUTES } from "./beautygo-routes.js";

export { TechnasError, BEAUTYGO_ROUTES };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const SIGNATURE_HEADER = "x-technas-beautygo-signature";
const VERSION = "0.3.0";
const USER_TOKEN_HEADER = "X-Technas-User-Token";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// A user token is a JWT: three base64url parts. Checked before any call so that a typo never leaves.
const TOKEN_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const TOLERANCE_S = 300;

/**
 * What BeautyGo serves to a partner TODAY, journey by journey. "live": call it in production.
 * "preview": the route is specified but not open yet: the call answers `not_found`.
 */
export const STATUS = Object.freeze({
  site: "live",
  siteServer: "live",
  categories: "preview",
  providers: "preview",
  me: "preview",
  bookings: "preview",
  reviews: "preview",
  conversations: "preview",
  notifications: "preview",
  link: "preview",
  api: "preview",
  provider: "preview",
  webhooks: "preview",
});

/** The events BeautyGo will send to your server. */
export const EVENTS = Object.freeze([
  "booking.created", "booking.confirmed", "booking.rescheduled", "booking.cancelled", "booking.completed",
  "payment.succeeded", "message.received", "review.published",
]);

const PARTS = ["services", "portfolio", "reviews", "products", "offers"];
const VENUES = ["home", "salon", "provider_home"];
const RAILS = ["card", "mobile_money"];

function invalid(message) {
  return new TechnasError("invalid_request", message);
}

export function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Never quote the value received: it would end up in logs.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2], webhookSecret: match[3] };
}

function id(value, name = "id") {
  if (typeof value !== "string" || !ID_RE.test(value)) throw invalid(`${name}: invalid identifier`);
  return value;
}

/** A date, a time AND an offset: "10:00" alone does not say which instant (10:00 in Paris or in Lomé). */
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

function instant(value, name) {
  const text = value instanceof Date ? value.toISOString() : value;
  if (typeof text !== "string" || !INSTANT_RE.test(text) || Number.isNaN(Date.parse(text))) {
    throw invalid(`${name}: a date, a time and an offset, ISO 8601 ("2027-01-12T10:00:00+01:00", "2027-01-12T09:00:00Z") or a Date`);
  }
  return text;
}

function httpsUrl(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw invalid(`${name}: an absolute URL`);
  }
  if (url.protocol !== "https:") throw invalid(`${name}: an https URL`);
  return url.toString();
}

function limitOf(value, max = 50) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 1 || value > max) throw invalid(`limit: between 1 and ${max}`);
  return String(value);
}

function coordinates(near) {
  if (near === undefined) return {};
  const { lat, lng, radiusKm } = near ?? {};
  if (typeof lat !== "number" || typeof lng !== "number" || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw invalid("near: { lat, lng } in degrees");
  }
  if (radiusKm !== undefined && !(typeof radiusKm === "number" && radiusKm > 0 && radiusKm <= 200)) {
    throw invalid("near.radiusKm: between 0 and 200");
  }
  return { lat: String(lat), lng: String(lng), radius_km: radiusKm === undefined ? undefined : String(radiusKm) };
}

function page(raw, key, map) {
  return { [key]: (raw?.[key] ?? []).map(map), nextCursor: raw?.next_cursor ?? null };
}

function provider(raw) {
  return {
    id: raw.id, type: raw.type ?? "pro", name: raw.name ?? null, username: raw.username ?? null,
    photoUrl: raw.photo_url ?? null, city: raw.city ?? null, rating: raw.rating ?? null,
    reviewCount: raw.review_count ?? 0, categories: raw.categories ?? [], priceFrom: raw.price_from ?? null,
    currency: raw.currency ?? null, distanceKm: raw.distance_km ?? null, nextSlotAt: raw.next_slot_at ?? null,
  };
}

function booking(raw) {
  const d = raw.deposit ?? {};
  return {
    id: raw.id, status: raw.status, providerId: raw.provider_id, serviceId: raw.service_id ?? null,
    serviceName: raw.service_name ?? null, startAt: raw.start_at, proposedStartAt: raw.proposed_start_at ?? null,
    timezone: raw.timezone ?? null, durationMinutes: raw.duration_minutes ?? null,
    venue: raw.venue ?? null, price: raw.price ?? null, currency: raw.currency ?? null, notes: raw.notes ?? null,
    createdAt: raw.created_at ?? null, cancellable: raw.cancellable !== false, reviewable: Boolean(raw.reviewable),
    deposit: { required: Boolean(d.required), paid: Boolean(d.paid), amount: d.amount ?? null,
      dueAt: d.due_at ?? null, checkoutUrl: d.checkout_url ?? null },
  };
}

function review(raw) {
  return { id: raw.id, bookingId: raw.booking_id ?? null, rating: raw.rating, comment: raw.comment ?? null,
    author: raw.author ?? null, createdAt: raw.created_at ?? null, response: raw.response ?? null };
}

function message(raw) {
  return { id: raw.id, conversationId: raw.conversation_id, from: raw.from, text: raw.text ?? null,
    media: raw.media ?? [], sentAt: raw.sent_at };
}

function conversation(raw) {
  return { id: raw.id, providerId: raw.provider_id, providerName: raw.provider_name ?? null,
    unread: raw.unread ?? 0, lastMessage: raw.last_message ? message(raw.last_message) : null };
}

function notification(raw) {
  return { id: raw.id, type: raw.type, title: raw.title ?? null, body: raw.body ?? null, read: Boolean(raw.read),
    bookingId: raw.booking_id ?? null, conversationId: raw.conversation_id ?? null, createdAt: raw.created_at ?? null };
}

function profile(raw) {
  return { id: raw.id, name: raw.name ?? null, email: raw.email ?? null, phone: raw.phone ?? null,
    locale: raw.locale ?? null, created: Boolean(raw.created),
    role: raw.role === "provider" ? "provider" : "client", scope: raw.scope === "account" ? "account" : "app" };
}

/** Web Crypto: global from Node 19, Bun, Deno and edge runtimes; from `node:crypto` on Node 18. */
async function webCrypto() {
  return globalThis.crypto?.subtle ? globalThis.crypto : (await import("node:crypto")).webcrypto;
}

async function hmacHex(secret, text) {
  const encoder = new TextEncoder();
  const { subtle } = await webCrypto();
  const key = await subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await subtle.sign("HMAC", key, encoder.encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares every character, whatever the first difference. */
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Every function of the tree answers with a promise: a malformed call rejects, it never throws in passing. */
function promised(tree) {
  return Object.fromEntries(Object.entries(tree).map(([key, value]) =>
    [key, typeof value === "function" ? async (...args) => value(...args) : promised(value)]));
}

const UNSAFE_PATH_RE = /\.\.|\/\/|%2[fe]|%5c|\\|[\u0000-\u001f\u007f]|[?#]/i;

function routePattern(template) {
  const parts = template.split("/").slice(1).map((segment) => {
    if (/^\{[^{}]+\+\}$/.test(segment)) return ".+";
    return segment.split(/\{[^{}]+\}/).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+");
  });
  return new RegExp(`^/${parts.join("/")}$`);
}

let compiledRoutes;
function routes() {
  compiledRoutes ??= BEAUTYGO_ROUTES.map(([template, methods]) => ({
    template, methods: methods.split(" "), literal: !template.includes("{"), pattern: routePattern(template),
  }));
  return compiledRoutes;
}

/**
 * The catalogue route a call would use, or `null`: `routeFor("GET", "/bookings/stylist/me")`.
 * A literal route wins over a route with parameters. The server holds the same closed list.
 */
/** `usage_limit_reached`: which monthly metric, how much used, the plan's limit, which month (Europe/Paris). */
export function usageDetails(error, data) {
  if (data?.code !== "usage_limit_reached") return;
  if (typeof data.metric === "string") error.metric = data.metric;
  if (Number.isInteger(data.used)) error.used = data.used;
  if (Number.isInteger(data.limit)) error.limit = data.limit;
  if (typeof data.month === "string") error.month = data.month;
}

export function routeFor(method, path) {
  const verb = String(method ?? "").toUpperCase();
  if (typeof path !== "string" || UNSAFE_PATH_RE.test(path)) return null;
  const clean = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  const all = routes().filter((r) => r.methods.includes(verb));
  const found = all.find((r) => r.literal && r.template === clean) ?? all.find((r) => !r.literal && r.pattern.test(clean));
  return found ? found.template : null;
}

/** @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch, now?: () => number }} [options] */
export function createBeautygo(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // The secret is read at the first call: importing without environment variables breaks nothing.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, { body, query, userToken, idempotencyKey } = {}) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    const url = new URL(`${baseUrl}/v1/beautygo${path}`);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    const headers = { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION} beautygo` };
    if (userToken) headers[USER_TOKEN_HEADER] = userToken;
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await doFetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new TechnasError(data?.code ?? (response.status >= 500 ? "unavailable" : "request_refused"),
        data?.message ?? `HTTP ${response.status}`, response.status, data?.errors ?? []);
      // Why, as a keyword, when BeautyGo says it ("pause", "closed_day"…): show your own sentence for it.
      if (typeof data?.reason === "string") error.reason = data.reason;
      if (Array.isArray(data?.reasons)) error.reasons = data.reasons;
      usageDetails(error, data);
      throw error;
    }
    return data;
  }

  /** Everything one signed-in client does. `userToken`: her Technas Accounts access token for YOUR app. */
  function as(userToken) {
    if (typeof userToken !== "string" || !TOKEN_RE.test(userToken)) {
      throw invalid("as(userToken): the access token your app received from Technas Accounts");
    }
    const mine = (method, path, extra = {}) => call(method, path, { ...extra, userToken });

    /** One call on the linked account's own BeautyGo API: the route the BeautyGo apps use, body and answer as they are. */
    async function request(method, path, { query, body } = {}) {
      const verb = String(method ?? "").toUpperCase();
      if (routeFor(verb, path) === null) {
        throw invalid(`${verb} ${path}: not in the BeautyGo route catalogue (see BEAUTYGO_ROUTES)`);
      }
      if (body !== undefined && (verb === "GET" || body === null || typeof body !== "object")) {
        throw invalid("body: a JSON object or array, never with GET");
      }
      const clean = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
      return mine(verb, `/api${clean}`, { query, body });
    }
    const api = {
      request,
      get: (path, query) => request("GET", path, { query }),
      post: (path, body, query) => request("POST", path, { body: body ?? {}, query }),
      put: (path, body, query) => request("PUT", path, { body: body ?? {}, query }),
      patch: (path, body, query) => request("PATCH", path, { body: body ?? {}, query }),
      delete: (path, query) => request("DELETE", path, { query }),
    };
    const seg = (value, name) => encodeURIComponent(id(value, name));

    return {
      /**
       * The whole account, by the routes the BeautyGo apps call. Needs `scope: "account"` (see `link`).
       * A test secret reads only.
       */
      api,

      /**
       * Consent to manage an account that existed before your app: BeautyGo e-mails a one-time code
       * to the account's verified address; the person types it in YOUR interface.
       */
      link: {
        async request() {
          const raw = await mine("POST", "/link", { body: {} });
          return { sent: Boolean(raw?.sent), channel: raw?.channel ?? "email" };
        },
        async confirm(code) {
          if (typeof code !== "string" || !/^\d{6}$/.test(code)) throw invalid("code: the 6 digits received by e-mail");
          return profile(await mine("POST", "/link/confirm", { body: { code } }));
        },
      },

      /**
       * Running a professional's or a salon's account. Bodies and answers are BeautyGo's own
       * (the same the BeautyGo professional app sends and reads); every call is one catalogue route.
       */
      provider: promised({
        profile: {
          update: (input) => api.put("/users/profile", input),
        },
        services: {
          list: (query) => api.get("/services", query),
          create: (input) => api.post("/services", input),
          get: (serviceId) => api.get(`/services/${seg(serviceId, "serviceId")}`),
          update: (serviceId, input) => api.put(`/services/${seg(serviceId, "serviceId")}`, input),
          remove: (serviceId) => api.delete(`/services/${seg(serviceId, "serviceId")}`),
          toggleActive: (serviceId) => api.patch(`/services/${seg(serviceId, "serviceId")}/toggle-active`),
        },
        hours: {
          get: (providerId) => api.get(`/bookings/availability/${seg(providerId, "providerId")}`),
          set: (input) => api.put("/bookings/availability", input),
          setDateOverrides: (input) => api.put("/bookings/availability/date-overrides", input),
          removeDateOverride(date) {
            if (typeof date !== "string" || !DAY_RE.test(date)) throw invalid("date: YYYY-MM-DD");
            return api.delete(`/bookings/availability/date-overrides/${date}`);
          },
        },
        timeBlocks: {
          list: (query) => api.get("/bookings/time-blocks", query),
          create: (input) => api.post("/bookings/time-blocks", input),
          remove: (blockId) => api.delete(`/bookings/time-blocks/${seg(blockId, "blockId")}`),
        },
        vacations: {
          list: (query) => api.get("/bookings/vacations", query),
          create: (input) => api.post("/bookings/vacations", input),
          remove: (vacationId) => api.delete(`/bookings/vacations/${seg(vacationId, "vacationId")}`),
        },
        agenda: {
          list: (query) => api.get("/bookings/stylist/me", query),
          search: (query) => api.get("/bookings/search", query),
          get: (bookingId) => api.get(`/bookings/${seg(bookingId, "bookingId")}`),
          update: (bookingId, input) => api.patch(`/bookings/${seg(bookingId, "bookingId")}`, input),
          counterPropose: (bookingId, input) => api.post(`/bookings/${seg(bookingId, "bookingId")}/counter-propose`, input),
          acceptProposal: (bookingId, input) => api.post(`/bookings/${seg(bookingId, "bookingId")}/accept-proposal`, input),
          noShow: (bookingId, input) => api.patch(`/bookings/${seg(bookingId, "bookingId")}/no-show`, input),
          addGuestBooking: (input) => api.post("/bookings/stylist/guest", input),
        },
        clients: {
          list: (query) => api.get("/bookings/stylist/me/clients", query),
          get: (clientId) => api.get(`/bookings/stylist/me/clients/${seg(clientId, "clientId")}`),
          bookings: (clientId, query) => api.get(`/bookings/stylist/me/clients/${seg(clientId, "clientId")}/bookings`, query),
          notes: (clientId) => api.get(`/stylists/me/client-notes/${seg(clientId, "clientId")}`),
          addNote: (clientId, input) => api.post(`/stylists/me/client-notes/${seg(clientId, "clientId")}/entrees`, input),
        },
        stats: {
          get: (query) => api.get("/bookings/stylist/me/stats", query),
          performance: (query) => api.get("/bookings/stylist/me/performance", query),
        },
        products: {
          list: (query) => api.get("/products", query),
          create: (input) => api.post("/products", input),
          update: (productId, input) => api.patch(`/products/${seg(productId, "productId")}`, input),
          remove: (productId) => api.delete(`/products/${seg(productId, "productId")}`),
        },
        offers: {
          mine: (query) => api.get("/offers/mine", query),
          create: (input) => api.post("/offers", input),
          update: (offerId, input) => api.patch(`/offers/${seg(offerId, "offerId")}`, input),
        },
        portfolio: {
          uploadUrl: (input) => api.post("/media/portfolio/upload-url", input),
          confirm: (input) => api.post("/media/portfolio/confirm", input),
          update: (imageId, input) => api.patch(`/media/portfolio/${seg(imageId, "imageId")}`, input),
          remove: (imageId) => api.delete(`/media/portfolio/${seg(imageId, "imageId")}`),
        },
        site: {
          get: () => api.get("/users/me/site"),
          linked: {
            get: () => api.get("/users/me/site-relie"),
            set: (input) => api.put("/users/me/site-relie", input),
            remove: () => api.delete("/users/me/site-relie"),
          },
        },
        subscription: {
          /** Read only: changing the plan is not open to partners yet. */
          get: () => api.get("/subscriptions/me"),
        },
      }),

      me: {
        /** Her BeautyGo client account: found, or created from her VERIFIED e-mail or phone. */
        async get() {
          return profile(await mine("GET", "/me"));
        },
        async update({ name, locale } = {}) {
          const body = {};
          if (name !== undefined) body.name = String(name);
          if (locale !== undefined) body.locale = String(locale);
          if (Object.keys(body).length === 0) throw invalid("update: give name or locale");
          return profile(await mine("PATCH", "/me", { body }));
        },
        /** Removes the link between your app and this BeautyGo account. The account itself stays. */
        async unlink() {
          await mine("DELETE", "/me");
          return true;
        },
      },

      bookings: {
        /**
         * Books `serviceId` with `providerId` at `startAt`. The server decides everything: a paused
         * professional, a full month, a taken slot come back as a `TechnasError` with a stable `code`.
         * When `booking.deposit.required`, send her to `payDeposit`.
         */
        async create({ providerId, serviceId, startAt, venue, addressId, notes, promoCode, idempotencyKey } = {}) {
          if (venue !== undefined && !VENUES.includes(venue)) throw invalid(`venue: one of ${VENUES.join(", ")}`);
          if (notes !== undefined && String(notes).length > 1000) throw invalid("notes: 1000 characters at most");
          const body = { provider_id: id(providerId, "providerId"), service_id: id(serviceId, "serviceId"), start_at: instant(startAt, "startAt") };
          if (venue !== undefined) body.venue = venue;
          if (addressId !== undefined) body.address_id = id(addressId, "addressId");
          if (notes !== undefined) body.notes = String(notes);
          if (promoCode !== undefined) body.promo_code = String(promoCode);
          // One key per attempt: sending the same call again never books twice.
          const key = idempotencyKey === undefined ? (await webCrypto()).randomUUID() : id(idempotencyKey, "idempotencyKey");
          return booking(await mine("POST", "/bookings", { body, idempotencyKey: key }));
        },
        async list({ status, limit, cursor } = {}) {
          if (status !== undefined && !["upcoming", "past", "cancelled"].includes(status)) throw invalid("status: upcoming, past or cancelled");
          return page(await mine("GET", "/bookings", { query: { status, limit: limitOf(limit), cursor } }), "bookings", booking);
        },
        async get(bookingId) {
          return booking(await mine("GET", `/bookings/${id(bookingId, "bookingId")}`));
        },
        async cancel(bookingId, { reason } = {}) {
          return booking(await mine("POST", `/bookings/${id(bookingId, "bookingId")}/cancel`, { body: reason ? { reason: String(reason) } : {} }));
        },
        async reschedule(bookingId, { startAt } = {}) {
          return booking(await mine("POST", `/bookings/${id(bookingId, "bookingId")}/reschedule`, { body: { start_at: instant(startAt, "startAt") } }));
        },
        /**
         * The page where she pays the deposit (card or mobile money), then comes back to YOUR site.
         * The deposit is paid once BeautyGo says so (`payment.succeeded`, or `get`): never on the return alone.
         */
        async payDeposit(bookingId, { returnUrl, cancelUrl, rail } = {}) {
          if (rail !== undefined && !RAILS.includes(rail)) throw invalid(`rail: one of ${RAILS.join(", ")}`);
          const body = { return_url: httpsUrl(returnUrl, "returnUrl") };
          if (cancelUrl !== undefined) body.cancel_url = httpsUrl(cancelUrl, "cancelUrl");
          if (rail !== undefined) body.rail = rail;
          const d = await mine("POST", `/bookings/${id(bookingId, "bookingId")}/deposit`, { body });
          return { checkoutUrl: d.checkout_url, amount: d.amount ?? null, currency: d.currency ?? null, dueAt: d.due_at ?? null };
        },
        /** Her review, once the appointment is completed. One review per booking. */
        async review(bookingId, { rating, comment } = {}) {
          if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw invalid("rating: an integer from 1 to 5");
          if (comment !== undefined && String(comment).length > 2000) throw invalid("comment: 2000 characters at most");
          const body = { rating };
          if (comment !== undefined) body.comment = String(comment);
          return review(await mine("POST", `/bookings/${id(bookingId, "bookingId")}/review`, { body }));
        },
      },

      conversations: {
        async list({ limit, cursor } = {}) {
          return page(await mine("GET", "/conversations", { query: { limit: limitOf(limit), cursor } }), "conversations", conversation);
        },
        /** Her conversation with this professional: found, or opened. */
        async open(providerId) {
          return conversation(await mine("POST", "/conversations", { body: { provider_id: id(providerId, "providerId") } }));
        },
        async messages(conversationId, { limit, cursor } = {}) {
          return page(await mine("GET", `/conversations/${id(conversationId, "conversationId")}/messages`,
            { query: { limit: limitOf(limit, 100), cursor } }), "messages", message);
        },
        async send(conversationId, { text } = {}) {
          if (typeof text !== "string" || text.trim() === "" || text.length > 4000) throw invalid("text: 1 to 4000 characters");
          return message(await mine("POST", `/conversations/${id(conversationId, "conversationId")}/messages`, { body: { text } }));
        },
      },

      notifications: {
        async list({ unreadOnly, limit, cursor } = {}) {
          const raw = await mine("GET", "/notifications", { query: { unread_only: unreadOnly ? "true" : undefined, limit: limitOf(limit), cursor } });
          return { ...page(raw, "notifications", notification), unread: raw?.unread ?? 0 };
        },
        async markRead(notificationId) {
          await mine("POST", `/notifications/${id(notificationId, "notificationId")}/read`);
          return true;
        },
        async markAllRead() {
          await mine("POST", "/notifications/read-all");
          return true;
        },
      },
    };
  }

  return {
    /** True with a tps_test_ secret: demonstration professionals only, nothing real is booked. */
    get testMode() {
      return secret().mode === "test";
    },

    /** LIVE. One professional's (or salon's) page, with the public key she gave you (`bgo_pk_…`). The whole `@beautygo/site` client. */
    site: (siteOptions) => createBeautyGo({ fetch: options.fetch, ...siteOptions }),
    /** LIVE. Her portfolio and profile data, with her secret key (`bgs_…`). Server only. */
    siteServer: (serverOptions) => createBeautyGoServer({ fetch: options.fetch, ...serverOptions }),

    categories: {
      async list({ locale } = {}) {
        return (await call("GET", "/categories", { query: { locale } }))?.categories ?? [];
      },
    },

    providers: {
      /** Professionals and salons your app may show. `near` sorts by distance. */
      async search({ q, category, near, limit, cursor, locale } = {}) {
        if (q !== undefined && (typeof q !== "string" || q.length > 120)) throw invalid("q: 120 characters at most");
        return page(await call("GET", "/providers", { query: { q, category, ...coordinates(near), limit: limitOf(limit), cursor, locale } }), "providers", provider);
      },
      /** One page, in the shape `@beautygo/site` gives: `{ provider, services, portfolio, reviews, products, offers, booking }`. */
      async get(providerId, { only, locale } = {}) {
        if (only !== undefined && !(Array.isArray(only) && only.every((p) => PARTS.includes(p)))) throw invalid(`only: among ${PARTS.join(", ")}`);
        return call("GET", `/providers/${id(providerId, "providerId")}`, { query: { only: only?.join(","), locale } });
      },
      async hours(providerId) {
        return call("GET", `/providers/${id(providerId, "providerId")}/hours`);
      },
      /** Free slots from `date` (the venue's day, `YYYY-MM-DD`) over `days` days (1 to 31). A salon needs `serviceId`. */
      async slots(providerId, { date, days, serviceId } = {}) {
        if (typeof date !== "string" || !DAY_RE.test(date)) throw invalid("date: YYYY-MM-DD");
        if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 31)) throw invalid("days: between 1 and 31");
        return call("GET", `/providers/${id(providerId, "providerId")}/slots`,
          { query: { date, days: days === undefined ? undefined : String(days), service_id: serviceId === undefined ? undefined : id(serviceId, "serviceId") } });
      },
      async reviews(providerId, { limit, cursor } = {}) {
        return page(await call("GET", `/providers/${id(providerId, "providerId")}/reviews`, { query: { limit: limitOf(limit), cursor } }), "reviews", review);
      },
    },

    as,

    webhooks: {
      /**
       * Checks the signature on the RAW body and gives the event back: `{ id, type, createdAt, data }`.
       * Throws `TechnasError` (`invalid_signature`) otherwise. Never trust a body you did not verify.
       */
      async verify(rawBody, signatureHeader) {
        const refused = (message) => new TechnasError("invalid_signature", message);
        if (typeof rawBody !== "string") throw refused("Pass the raw body, as text: a parsed body cannot be verified");
        const match = /^t=(\d+),s=([0-9a-f]+)$/i.exec(signatureHeader ?? "");
        if (!match) throw refused("Signature missing or malformed");
        const now = (options.now ?? Date.now)() / 1000;
        if (Math.abs(now - Number(match[1])) > TOLERANCE_S) throw refused("Signature too old");
        const expected = await hmacHex(secret().webhookSecret, `${match[1]}.${rawBody}`);
        if (!sameText(expected, match[2].toLowerCase())) throw refused("Signature does not match");
        let event;
        try {
          event = JSON.parse(rawBody);
        } catch {
          throw refused("Body is not JSON");
        }
        return { id: event.id, type: event.type, createdAt: event.created_at ?? null, data: event.data ?? {} };
      },
    },
  };
}
