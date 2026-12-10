import type { TechnasError } from "@technas/accounts";
import type { createBeautyGo } from "@beautygo/site";
import type { createBeautyGoServer } from "@beautygo/site/server";

export { TechnasError };

/**
 * A refused BeautyGo call throws a `TechnasError` with a stable `code`. Some refusals also say why, as keywords:
 * `reason` (the first) and `reasons` (all of them), e.g. `slot_unavailable` with reason `"pause"`.
 */
export interface BeautyGoRefusal { code: string; message: string; status: number; reason?: string; reasons?: string[] }

export declare const DEFAULT_BASE_URL: string;
export declare const SIGNATURE_HEADER: "x-technas-beautygo-signature";

export type Journey =
  | "site" | "siteServer" | "categories" | "providers" | "me" | "bookings"
  | "reviews" | "conversations" | "notifications" | "link" | "api" | "provider" | "webhooks";
/** "live": served in production. "preview": specified, not open yet (the call answers `not_found`). */
export declare const STATUS: Readonly<Record<Journey, "live" | "preview">>;

export type BeautygoEventType =
  | "booking.created" | "booking.confirmed" | "booking.rescheduled" | "booking.cancelled" | "booking.completed"
  | "payment.succeeded" | "message.received" | "review.published";
export declare const EVENTS: readonly BeautygoEventType[];

export type SitePart = "services" | "portfolio" | "reviews" | "products" | "offers";
export type Venue = "home" | "salon" | "provider_home";
export type Rail = "card" | "mobile_money";

export interface Page { limit?: number; cursor?: string }

export interface ProviderSummary {
  id: string; type: "pro" | "salon"; name: string | null; username: string | null; photoUrl: string | null;
  city: string | null; rating: number | null; reviewCount: number; categories: string[];
  priceFrom: number | null; currency: string | null; distanceKm: number | null; nextSlotAt: string | null;
}

export interface Booking {
  id: string; status: string; providerId: string; serviceId: string | null; serviceName: string | null;
  /** The instant WITH its offset, written at the venue's local time: "2027-01-12T10:00:00+01:00". */
  startAt: string;
  /** A new time asked on a confirmed booking, waiting for the other side's answer (same format). */
  proposedStartAt: string | null;
  /** The venue's IANA time zone ("Europe/Paris"): show "10:00, Paris time" with it. */
  timezone: string | null;
  durationMinutes: number | null; venue: Venue | null; price: number | null;
  currency: string | null; notes: string | null; createdAt: string | null; cancellable: boolean; reviewable: boolean;
  deposit: { required: boolean; paid: boolean; amount: number | null; dueAt: string | null; checkoutUrl: string | null };
}

export interface Review {
  id: string; bookingId: string | null; rating: number; comment: string | null; author: string | null;
  createdAt: string | null; response: string | null;
}

export interface Message { id: string; conversationId: string; from: "client" | "provider"; text: string | null; media: unknown[]; sentAt: string }
export interface Conversation { id: string; providerId: string; providerName: string | null; unread: number; lastMessage: Message | null }
export interface Notification {
  id: string; type: string; title: string | null; body: string | null; read: boolean;
  bookingId: string | null; conversationId: string | null; createdAt: string | null;
}
export interface ClientProfile {
  id: string; name: string | null; email: string | null; phone: string | null; locale: string | null; created: boolean;
  /** "provider": a professional's or a salon's account. */
  role: "client" | "provider";
  /** "app": only what your app created. "account": the whole account (created by your app, or consented by code). */
  scope: "app" | "account";
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
/** Every route a linked account may call: `[path, "GET POST …"]`. `{x}`: one segment, `{x+}`: several. */
export declare const BEAUTYGO_ROUTES: readonly (readonly [string, string])[];
/** The catalogue route a call would use, or `null`. */
export declare function routeFor(method: string, path: string): string | null;

type Json = Record<string, unknown> | unknown[];
type Query = Record<string, string | undefined>;

/** The account's own BeautyGo API: the routes the BeautyGo apps call, bodies and answers as they are. */
export interface BeautygoApi {
  request<T = unknown>(method: HttpMethod, path: string, input?: { query?: Query; body?: Json }): Promise<T>;
  get<T = unknown>(path: string, query?: Query): Promise<T>;
  post<T = unknown>(path: string, body?: Json, query?: Query): Promise<T>;
  put<T = unknown>(path: string, body?: Json, query?: Query): Promise<T>;
  patch<T = unknown>(path: string, body?: Json, query?: Query): Promise<T>;
  delete<T = unknown>(path: string, query?: Query): Promise<T>;
}

/** Running a professional's or a salon's account. Each call is one catalogue route. */
export interface BeautygoProvider {
  profile: { update(input: Json): Promise<unknown> };
  services: {
    list(query?: Query): Promise<unknown>; create(input: Json): Promise<unknown>; get(serviceId: string): Promise<unknown>;
    update(serviceId: string, input: Json): Promise<unknown>; remove(serviceId: string): Promise<unknown>;
    toggleActive(serviceId: string): Promise<unknown>;
  };
  hours: {
    get(providerId: string): Promise<unknown>; set(input: Json): Promise<unknown>;
    setDateOverrides(input: Json): Promise<unknown>; removeDateOverride(date: string): Promise<unknown>;
  };
  timeBlocks: { list(query?: Query): Promise<unknown>; create(input: Json): Promise<unknown>; remove(blockId: string): Promise<unknown> };
  vacations: { list(query?: Query): Promise<unknown>; create(input: Json): Promise<unknown>; remove(vacationId: string): Promise<unknown> };
  agenda: {
    list(query?: Query): Promise<unknown>; search(query?: Query): Promise<unknown>; get(bookingId: string): Promise<unknown>;
    update(bookingId: string, input: Json): Promise<unknown>; counterPropose(bookingId: string, input: Json): Promise<unknown>;
    acceptProposal(bookingId: string, input?: Json): Promise<unknown>; noShow(bookingId: string, input?: Json): Promise<unknown>;
    addGuestBooking(input: Json): Promise<unknown>;
  };
  clients: {
    list(query?: Query): Promise<unknown>; get(clientId: string): Promise<unknown>;
    bookings(clientId: string, query?: Query): Promise<unknown>; notes(clientId: string): Promise<unknown>;
    addNote(clientId: string, input: Json): Promise<unknown>;
  };
  stats: { get(query?: Query): Promise<unknown>; performance(query?: Query): Promise<unknown> };
  products: {
    list(query?: Query): Promise<unknown>; create(input: Json): Promise<unknown>;
    update(productId: string, input: Json): Promise<unknown>; remove(productId: string): Promise<unknown>;
  };
  offers: { mine(query?: Query): Promise<unknown>; create(input: Json): Promise<unknown>; update(offerId: string, input: Json): Promise<unknown> };
  portfolio: {
    uploadUrl(input: Json): Promise<unknown>; confirm(input: Json): Promise<unknown>;
    update(imageId: string, input: Json): Promise<unknown>; remove(imageId: string): Promise<unknown>;
  };
  site: {
    get(): Promise<unknown>;
    linked: { get(): Promise<unknown>; set(input: Json): Promise<unknown>; remove(): Promise<unknown> };
  };
  /** Read only: changing the plan is not open to partners yet. */
  subscription: { get(): Promise<unknown> };
}
export interface BeautygoEvent { id: string; type: BeautygoEventType; createdAt: string | null; data: Record<string, unknown> }

/** Everything one signed-in person does: a client, a professional or a salon. */
export interface BeautygoClientSession {
  /** The whole account. Needs `scope: "account"`; a test secret reads only. */
  api: BeautygoApi;
  /** Consent by a one-time code e-mailed by BeautyGo, for an account that existed before your app. */
  link: {
    request(): Promise<{ sent: boolean; channel: string }>;
    confirm(code: string): Promise<ClientProfile>;
  };
  provider: BeautygoProvider;
  me: {
    get(): Promise<ClientProfile>;
    update(input: { name?: string; locale?: string }): Promise<ClientProfile>;
    /** Removes the link between your app and the account. The account itself stays. */
    unlink(): Promise<true>;
  };
  bookings: {
    create(input: {
      /** A date, a time and an offset ("2027-01-12T10:00:00+01:00", "…Z"), or a Date. Without an offset: refused. */
      providerId: string; serviceId: string; startAt: string | Date; venue?: Venue; addressId?: string;
      notes?: string; promoCode?: string; idempotencyKey?: string;
    }): Promise<Booking>;
    list(input?: Page & { status?: "upcoming" | "past" | "cancelled" }): Promise<{ bookings: Booking[]; nextCursor: string | null }>;
    get(bookingId: string): Promise<Booking>;
    cancel(bookingId: string, input?: { reason?: string }): Promise<Booking>;
    reschedule(bookingId: string, input: { startAt: string | Date }): Promise<Booking>;
    payDeposit(bookingId: string, input: { returnUrl: string; cancelUrl?: string; rail?: Rail }): Promise<{
      checkoutUrl: string; amount: number | null; currency: string | null; dueAt: string | null;
    }>;
    review(bookingId: string, input: { rating: 1 | 2 | 3 | 4 | 5; comment?: string }): Promise<Review>;
  };
  conversations: {
    list(input?: Page): Promise<{ conversations: Conversation[]; nextCursor: string | null }>;
    open(providerId: string): Promise<Conversation>;
    messages(conversationId: string, input?: Page): Promise<{ messages: Message[]; nextCursor: string | null }>;
    send(conversationId: string, input: { text: string }): Promise<Message>;
  };
  notifications: {
    list(input?: Page & { unreadOnly?: boolean }): Promise<{ notifications: Notification[]; nextCursor: string | null; unread: number }>;
    markRead(notificationId: string): Promise<true>;
    markAllRead(): Promise<true>;
  };
}

export interface Beautygo {
  /** True with a tps_test_ secret. */
  readonly testMode: boolean;
  /** LIVE. One professional's page, with her public key (`bgo_pk_…`): the `@beautygo/site` client. */
  site: typeof createBeautyGo;
  /** LIVE. Her portfolio and profile data, with her secret key (`bgs_…`). Server only. */
  siteServer: typeof createBeautyGoServer;
  categories: { list(input?: { locale?: string }): Promise<unknown[]> };
  providers: {
    search(input?: Page & { q?: string; category?: string; near?: { lat: number; lng: number; radiusKm?: number }; locale?: string }):
      Promise<{ providers: ProviderSummary[]; nextCursor: string | null }>;
    get(providerId: string, input?: { only?: SitePart[]; locale?: string }): Promise<Record<string, unknown>>;
    hours(providerId: string): Promise<Record<string, unknown>>;
    slots(providerId: string, input: { date: string; days?: number; serviceId?: string }): Promise<Record<string, unknown>>;
    reviews(providerId: string, input?: Page): Promise<{ reviews: Review[]; nextCursor: string | null }>;
  };
  /** `userToken`: the client's Technas Accounts access token for YOUR app. */
  as(userToken: string): BeautygoClientSession;
  webhooks: { verify(rawBody: string, signatureHeader: string | null | undefined): Promise<BeautygoEvent> };
}

export declare function createBeautygo(options?: {
  secret?: string; baseUrl?: string; fetch?: typeof fetch; now?: () => number;
}): Beautygo;
