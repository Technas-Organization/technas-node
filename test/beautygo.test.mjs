// technas/beautygo: every journey speaks to its own route, with the right identity, and refuses
// a malformed call before anything leaves.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { createBeautygo, EVENTS, SIGNATURE_HEADER, STATUS, TechnasError } from "../src/beautygo.js";
import { createTechnas } from "../src/index.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const USER = "aaa.bbb.ccc";
const BOOKING = { id: "bk_1", status: "pending", provider_id: "pro_1", service_id: "svc_1", start_at: "2027-01-12T09:00:00Z",
  deposit: { required: true, paid: false, amount: 10, due_at: "2027-01-10T09:00:00Z" } };

/** A fake Technas: records each call and answers from `routes` ("METHOD /path" → body, or [status, body]). */
function server(routes = {}) {
  const seen = [];
  const doFetch = async (url, init = {}) => {
    const u = new URL(url);
    const call = { method: init.method ?? "GET", host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams),
      headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined };
    seen.push(call);
    const answer = routes[`${call.method} ${call.path}`] ?? [404, { code: "not_found", message: "Not found" }];
    const [status, body] = Array.isArray(answer) ? answer : [200, answer];
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, doFetch };
}

function client(routes, extra = {}) {
  const s = server(routes);
  return { ...s, beautygo: createBeautygo({ secret: SECRET, fetch: s.doFetch, ...extra }) };
}

async function refused(run, code = "invalid_request") {
  await assert.rejects(run, (error) => error instanceof TechnasError && error.code === code);
}

test("the module hangs on the one client and shares its secret", async () => {
  const s = server({ "GET /v1/beautygo/categories": { categories: [{ id: "hair" }] } });
  const t = createTechnas({ secret: SECRET, fetch: s.doFetch });
  assert.deepEqual(await t.beautygo.categories.list({ locale: "fr" }), [{ id: "hair" }]);
  assert.equal(t.beautygo, t.beautygo);
  assert.equal(t.beautygo.testMode, true);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].host, "pay-api.technas.fr");
  assert.deepEqual(s.seen[0].query, { locale: "fr" });
});

test("a missing or malformed secret stops before any call, and is never quoted", async () => {
  const s = server();
  const beautygo = createBeautygo({ secret: "tps_live_broken", fetch: s.doFetch });
  await assert.rejects(() => beautygo.categories.list(), (error) => error.code === "invalid_secret" && !error.message.includes("broken"));
  assert.equal(s.seen.length, 0);
});

test("STATUS says what is served today: the linked site only", () => {
  const live = Object.entries(STATUS).filter(([, v]) => v === "live").map(([k]) => k);
  assert.deepEqual(live, ["site", "siteServer"]);
  assert.ok(EVENTS.includes("booking.created") && EVENTS.includes("payment.succeeded"));
});

test("site() is the @beautygo/site client: her public key, BeautyGo's own API, never the Technas secret", async () => {
  const { beautygo, seen } = client({ "GET /v1/site": { provider: { name: "Studio Azur" }, services: [] } });
  const site = await beautygo.site({ key: "bgo_pk_test_abcdefghijklmnop" }).site();
  assert.equal(site.provider.name, "Studio Azur");
  assert.equal(seen[0].host, "api-beautygo.technas.fr");
  assert.equal(seen[0].headers["X-BeautyGo-Key"], "bgo_pk_test_abcdefghijklmnop");
  assert.equal(seen[0].headers.Authorization, undefined);
  assert.throws(() => beautygo.site({ key: "tps_test_x.y" }), TypeError);
});

test("siteServer() wants her bgs_ key", () => {
  const { beautygo } = client();
  assert.throws(() => beautygo.siteServer({ secretKey: "bgo_pk_nope" }), TypeError);
  assert.equal(typeof beautygo.siteServer({ secretKey: "bgs_abcdefghijklmnop" }).portfolio.list, "function");
});

test("discovery: search, page, hours, slots, reviews", async () => {
  const { beautygo, seen } = client({
    "GET /v1/beautygo/providers": { providers: [{ id: "pro_1", name: "Awa", review_count: 12, distance_km: 1.4 }], next_cursor: "c2" },
    "GET /v1/beautygo/providers/pro_1": { provider: { id: "pro_1" }, services: [] },
    "GET /v1/beautygo/providers/pro_1/hours": { days: [] },
    "GET /v1/beautygo/providers/pro_1/slots": { slots: [] },
    "GET /v1/beautygo/providers/pro_1/reviews": { reviews: [{ id: "r1", rating: 5, booking_id: "bk_9" }] },
  });
  const found = await beautygo.providers.search({ q: "tresses", near: { lat: 48.85, lng: 2.35, radiusKm: 10 }, limit: 20 });
  assert.deepEqual(found.providers[0], { id: "pro_1", type: "pro", name: "Awa", username: null, photoUrl: null, city: null,
    rating: null, reviewCount: 12, categories: [], priceFrom: null, currency: null, distanceKm: 1.4, nextSlotAt: null });
  assert.equal(found.nextCursor, "c2");
  assert.deepEqual(seen[0].query, { q: "tresses", lat: "48.85", lng: "2.35", radius_km: "10", limit: "20" });
  assert.equal(seen[0].headers["X-Technas-User-Token"], undefined, "discovery carries no user");

  await beautygo.providers.get("pro_1", { only: ["services", "reviews"] });
  assert.deepEqual(seen[1].query, { only: "services,reviews" });
  await beautygo.providers.hours("pro_1");
  await beautygo.providers.slots("pro_1", { date: "2027-01-12", days: 14, serviceId: "svc_1" });
  assert.deepEqual(seen[3].query, { date: "2027-01-12", days: "14", service_id: "svc_1" });
  const reviews = await beautygo.providers.reviews("pro_1");
  assert.equal(reviews.reviews[0].bookingId, "bk_9");
  assert.equal(reviews.nextCursor, null);
});

test("discovery refuses a malformed call before it leaves", async () => {
  const { beautygo, seen } = client();
  await refused(() => beautygo.providers.get("../admin"));
  await refused(() => beautygo.providers.get("pro_1", { only: ["clients"] }));
  await refused(() => beautygo.providers.slots("pro_1", { date: "12/01/2027" }));
  await refused(() => beautygo.providers.slots("pro_1", { date: "2027-01-12", days: 32 }));
  await refused(() => beautygo.providers.search({ near: { lat: 120, lng: 2 } }));
  await refused(() => beautygo.providers.search({ limit: 51 }));
  assert.equal(seen.length, 0);
});

test("as() wants a real token, and every call of the session carries it", async () => {
  const { beautygo, seen } = client({ "GET /v1/beautygo/me": { id: "u1", email: "awa@example.com", created: true } });
  assert.throws(() => beautygo.as(""), TechnasError);
  assert.throws(() => beautygo.as("not a token"), TechnasError);
  assert.throws(() => beautygo.as(undefined), TechnasError);
  const me = await beautygo.as(USER).me.get();
  assert.deepEqual(me, { id: "u1", name: null, email: "awa@example.com", phone: null, locale: null, created: true });
  assert.equal(seen[0].headers["X-Technas-User-Token"], USER);
  assert.equal(seen[0].headers.Authorization, "Bearer pk_demo12345678");
});

test("account: update and delete", async () => {
  const { beautygo, seen } = client({ "PATCH /v1/beautygo/me": { id: "u1", name: "Awa" }, "DELETE /v1/beautygo/me": {} });
  const session = beautygo.as(USER);
  await refused(() => session.me.update({}));
  assert.equal((await session.me.update({ name: "Awa" })).name, "Awa");
  assert.deepEqual(seen[0].body, { name: "Awa" });
  assert.equal(await session.me.delete({ reason: "plus besoin" }), true);
  assert.deepEqual(seen[1].body, { reason: "plus besoin" });
});

test("booking: create sends the body the contract names, with one idempotency key per attempt", async () => {
  const { beautygo, seen } = client({ "POST /v1/beautygo/bookings": BOOKING });
  const session = beautygo.as(USER);
  const made = await session.bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: new Date("2027-01-12T09:00:00Z"),
    venue: "home", addressId: "adr_1", notes: "Sonnez deux fois", promoCode: "BIENVENUE" });
  assert.deepEqual(seen[0].body, { provider_id: "pro_1", service_id: "svc_1", start_at: "2027-01-12T09:00:00.000Z",
    venue: "home", address_id: "adr_1", notes: "Sonnez deux fois", promo_code: "BIENVENUE" });
  assert.equal(made.deposit.required, true);
  assert.equal(made.deposit.paid, false);
  assert.equal(made.cancellable, true);
  await session.bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00+01:00" });
  const keys = seen.map((c) => c.headers["Idempotency-Key"]);
  assert.match(keys[0], /^[0-9a-f-]{36}$/);
  assert.notEqual(keys[0], keys[1]);
  await session.bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00+01:00", idempotencyKey: "retry-42" });
  assert.equal(seen[2].headers["Idempotency-Key"], "retry-42");
});

test("booking: a malformed request never leaves", async () => {
  const { beautygo, seen } = client();
  const b = beautygo.as(USER).bookings;
  await refused(() => b.create({ serviceId: "svc_1", startAt: "2027-01-12T10:00:00Z" }));
  await refused(() => b.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12" }));
  await refused(() => b.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "demain" }));
  await refused(() => b.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00Z", venue: "beach" }));
  await refused(() => b.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00Z", notes: "x".repeat(1001) }));
  await refused(() => b.list({ status: "all" }));
  await refused(() => b.get("bk/1"));
  assert.equal(seen.length, 0);
});

test("booking: the server's refusal comes back with its code", async () => {
  const { beautygo } = client({ "POST /v1/beautygo/bookings": [409, { code: "slot_taken", message: "Ce créneau vient d'être pris" }] });
  await assert.rejects(() => beautygo.as(USER).bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00Z" }),
    (error) => error.code === "slot_taken" && error.status === 409 && error.retryable === false);
});

test("booking: list, get, cancel, reschedule", async () => {
  const { beautygo, seen } = client({
    "GET /v1/beautygo/bookings": { bookings: [BOOKING], next_cursor: null },
    "GET /v1/beautygo/bookings/bk_1": BOOKING,
    "POST /v1/beautygo/bookings/bk_1/cancel": { ...BOOKING, status: "cancelled", cancellable: false },
    "POST /v1/beautygo/bookings/bk_1/reschedule": { ...BOOKING, start_at: "2027-01-13T09:00:00Z" },
  });
  const b = beautygo.as(USER).bookings;
  assert.equal((await b.list({ status: "upcoming", limit: 10 })).bookings[0].id, "bk_1");
  assert.deepEqual(seen[0].query, { status: "upcoming", limit: "10" });
  assert.equal((await b.get("bk_1")).providerId, "pro_1");
  const cancelled = await b.cancel("bk_1", { reason: "empêchement" });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.cancellable, false);
  assert.deepEqual(seen[2].body, { reason: "empêchement" });
  assert.equal((await b.reschedule("bk_1", { startAt: "2027-01-13T09:00:00Z" })).startAt, "2027-01-13T09:00:00Z");
  assert.deepEqual(seen[3].body, { start_at: "2027-01-13T09:00:00Z" });
  await refused(() => b.reschedule("bk_1", {}));
});

test("deposit: the return address is the partner's, https only", async () => {
  const { beautygo, seen } = client({ "POST /v1/beautygo/bookings/bk_1/deposit": { checkout_url: "https://pay.example/c/1", amount: 10, currency: "EUR" } });
  const b = beautygo.as(USER).bookings;
  await refused(() => b.payDeposit("bk_1", {}));
  await refused(() => b.payDeposit("bk_1", { returnUrl: "http://salon.example/merci" }));
  await refused(() => b.payDeposit("bk_1", { returnUrl: "https://salon.example/merci", cancelUrl: "javascript:alert(1)" }));
  await refused(() => b.payDeposit("bk_1", { returnUrl: "https://salon.example/merci", rail: "crypto" }));
  assert.equal(seen.length, 0);
  const pay = await b.payDeposit("bk_1", { returnUrl: "https://salon.example/merci", cancelUrl: "https://salon.example/panier", rail: "mobile_money" });
  assert.deepEqual(pay, { checkoutUrl: "https://pay.example/c/1", amount: 10, currency: "EUR", dueAt: null });
  assert.deepEqual(seen[0].body, { return_url: "https://salon.example/merci", cancel_url: "https://salon.example/panier", rail: "mobile_money" });
});

test("review: a rating from 1 to 5, one route per booking", async () => {
  const { beautygo, seen } = client({ "POST /v1/beautygo/bookings/bk_1/review": { id: "r1", booking_id: "bk_1", rating: 5, comment: "Parfait" } });
  const b = beautygo.as(USER).bookings;
  for (const rating of [0, 6, 4.5, "5", undefined]) await refused(() => b.review("bk_1", { rating }));
  await refused(() => b.review("bk_1", { rating: 5, comment: "x".repeat(2001) }));
  assert.equal(seen.length, 0);
  assert.equal((await b.review("bk_1", { rating: 5, comment: "Parfait" })).bookingId, "bk_1");
  assert.deepEqual(seen[0].body, { rating: 5, comment: "Parfait" });
});

test("conversations: open, read, write", async () => {
  const message = { id: "m1", conversation_id: "cv_1", from: "client", text: "Bonjour", sent_at: "2027-01-10T08:00:00Z" };
  const { beautygo, seen } = client({
    "GET /v1/beautygo/conversations": { conversations: [{ id: "cv_1", provider_id: "pro_1", unread: 2, last_message: message }] },
    "POST /v1/beautygo/conversations": { id: "cv_1", provider_id: "pro_1" },
    "GET /v1/beautygo/conversations/cv_1/messages": { messages: [message], next_cursor: "m0" },
    "POST /v1/beautygo/conversations/cv_1/messages": message,
  });
  const c = beautygo.as(USER).conversations;
  const list = await c.list();
  assert.equal(list.conversations[0].unread, 2);
  assert.equal(list.conversations[0].lastMessage.text, "Bonjour");
  assert.equal((await c.open("pro_1")).lastMessage, null);
  assert.deepEqual(seen[1].body, { provider_id: "pro_1" });
  assert.equal((await c.messages("cv_1", { limit: 100 })).nextCursor, "m0");
  await refused(() => c.messages("cv_1", { limit: 101 }));
  await refused(() => c.send("cv_1", { text: "   " }));
  await refused(() => c.send("cv_1", { text: "x".repeat(4001) }));
  assert.equal((await c.send("cv_1", { text: "Bonjour" })).sentAt, "2027-01-10T08:00:00Z");
  assert.ok(seen.every((call) => call.headers["X-Technas-User-Token"] === USER));
});

test("notifications: list, read one, read all", async () => {
  const { beautygo, seen } = client({
    "GET /v1/beautygo/notifications": { notifications: [{ id: "n1", type: "booking.confirmed", booking_id: "bk_1" }], unread: 1 },
    "POST /v1/beautygo/notifications/n1/read": {},
    "POST /v1/beautygo/notifications/read-all": {},
  });
  const n = beautygo.as(USER).notifications;
  const list = await n.list({ unreadOnly: true });
  assert.equal(list.unread, 1);
  assert.equal(list.notifications[0].read, false);
  assert.deepEqual(seen[0].query, { unread_only: "true" });
  assert.equal(await n.markRead("n1"), true);
  assert.equal(await n.markAllRead(), true);
  assert.deepEqual(seen.map((c) => c.path).slice(1), ["/v1/beautygo/notifications/n1/read", "/v1/beautygo/notifications/read-all"]);
});

test("a route that is not open yet answers not_found; an outage is retryable", async () => {
  const { beautygo } = client();
  await refused(() => beautygo.providers.search(), "not_found");
  const down = createBeautygo({ secret: SECRET, fetch: async () => { throw new Error("offline"); } });
  await assert.rejects(() => down.providers.search(), (error) => error.code === "unavailable" && error.retryable);
  const broken = createBeautygo({ secret: SECRET, fetch: async () => new Response("<html>", { status: 502 }) });
  await assert.rejects(() => broken.providers.search(), (error) => error.code === "unavailable" && error.status === 502);
});

test("webhooks: only a body signed with the secret's last part, recently, is an event", async () => {
  const now = 1_800_000_000_000;
  const { beautygo } = client({}, { now: () => now });
  const body = JSON.stringify({ id: "evt_1", type: "booking.created", created_at: "2027-01-10T08:00:00Z", data: { booking_id: "bk_1" } });
  const sign = (secret, t, text = body) => `t=${t},s=${createHmac("sha256", secret).update(`${t}.${text}`).digest("hex")}`;
  const t = Math.floor(now / 1000);

  assert.equal(SIGNATURE_HEADER, "x-technas-beautygo-signature");
  assert.deepEqual(await beautygo.webhooks.verify(body, sign("whsec_demo", t)),
    { id: "evt_1", type: "booking.created", createdAt: "2027-01-10T08:00:00Z", data: { booking_id: "bk_1" } });
  assert.equal((await beautygo.webhooks.verify(body, sign("whsec_demo", t).toUpperCase().replace("T=", "t=").replace(",S=", ",s="))).id, "evt_1");

  const bad = (run) => refused(run, "invalid_signature");
  await bad(() => beautygo.webhooks.verify(body, sign("another_secret", t)));
  await bad(() => beautygo.webhooks.verify(body.replace("bk_1", "bk_2"), sign("whsec_demo", t)));
  await bad(() => beautygo.webhooks.verify(body, sign("whsec_demo", t - 301)));
  await bad(() => beautygo.webhooks.verify(body, sign("whsec_demo", t + 301)));
  await bad(() => beautygo.webhooks.verify(body, null));
  await bad(() => beautygo.webhooks.verify(body, "s=abc"));
  await bad(() => beautygo.webhooks.verify(JSON.parse(body), sign("whsec_demo", t)));
  await bad(() => beautygo.webhooks.verify("not json", sign("whsec_demo", t, "not json")));
});
