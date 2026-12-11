// technas/beautygo: every journey speaks to its own route, with the right identity, and refuses
// a malformed call before anything leaves.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { BEAUTYGO_ROUTES, createBeautygo, EVENTS, routeFor, SIGNATURE_HEADER, STATUS, TechnasError } from "../src/beautygo.js";
import { createTechnas } from "../src/index.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const USER = "aaa.bbb.ccc";
const BOOKING = { id: "bk_1", status: "pending", provider_id: "pro_1", service_id: "svc_1", start_at: "2027-01-12T10:00:00+01:00",
  proposed_start_at: null, timezone: "Europe/Paris",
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
  assert.deepEqual(me, { id: "u1", name: null, email: "awa@example.com", phone: null, locale: null, created: true,
    role: "client", scope: "app" });
  assert.equal(seen[0].headers["X-Technas-User-Token"], USER);
  assert.equal(seen[0].headers.Authorization, "Bearer pk_demo12345678");
});

test("account: update, and unlink removes the link only", async () => {
  const { beautygo, seen } = client({ "PATCH /v1/beautygo/me": { id: "u1", name: "Awa" }, "DELETE /v1/beautygo/me": {} });
  const session = beautygo.as(USER);
  await refused(() => session.me.update({}));
  assert.equal((await session.me.update({ name: "Awa" })).name, "Awa");
  assert.deepEqual(seen[0].body, { name: "Awa" });
  assert.equal(await session.me.unlink(), true);
  assert.equal(seen[1].method, "DELETE");
  assert.equal(seen[1].body, undefined);
  assert.equal(session.me.delete, undefined);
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

// ── The whole account: link by code, the generic door, the professional's side ───────────────

test("link: the code is asked, then confirmed, and the profile says the scope and the role", async () => {
  const { beautygo, seen } = client({
    "POST /v1/beautygo/link": [202, { sent: true, channel: "email" }],
    "POST /v1/beautygo/link/confirm": { id: "u9", role: "provider", scope: "account" },
  });
  const session = beautygo.as(USER);
  assert.deepEqual(await session.link.request(), { sent: true, channel: "email" });
  for (const bad of [undefined, "", "12345", "1234567", "12a456", 123456]) await refused(() => session.link.confirm(bad));
  assert.equal(seen.length, 1);
  const me = await session.link.confirm("123456");
  assert.equal(me.role, "provider");
  assert.equal(me.scope, "account");
  assert.deepEqual(seen[1].body, { code: "123456" });
  assert.equal(seen[1].headers["X-Technas-User-Token"], USER);
});

test("a profile never claims more than the server said", async () => {
  const { beautygo } = client({ "GET /v1/beautygo/me": { id: "u1", role: "admin", scope: "everything" } });
  const me = await beautygo.as(USER).me.get();
  assert.equal(me.role, "client");
  assert.equal(me.scope, "app");
});

test("api: a catalogue route goes out under /api, with the token, the query and the body as given", async () => {
  const { beautygo, seen } = client({
    "GET /v1/beautygo/api/bookings/stylist/me": { bookings: [{ id: "b1" }] },
    "PUT /v1/beautygo/api/users/profile": { ok: true },
  });
  const { api } = beautygo.as(USER);
  assert.deepEqual(await api.get("/bookings/stylist/me", { status: "confirmed" }), { bookings: [{ id: "b1" }] });
  assert.deepEqual(seen[0].query, { status: "confirmed" });
  assert.equal(seen[0].headers["X-Technas-User-Token"], USER);
  assert.equal(seen[0].body, undefined);
  await api.request("put", "/users/profile/", { body: { bio: "Bonjour" } });
  assert.equal(seen[1].path, "/v1/beautygo/api/users/profile");
  assert.deepEqual(seen[1].body, { bio: "Bonjour" });
});

test("api: nothing leaves for a route outside the catalogue, a twisted path or a wrong body", async () => {
  const { beautygo, seen } = client({});
  const { api } = beautygo.as(USER);
  for (const [method, path] of [
    ["GET", "/admin/users"], ["POST", "/users/fcm-token"], ["POST", "/payments/checkout-boost"],
    ["POST", "/subscriptions/checkout-stripe"], ["GET", "/internal/users/u1/authz"], ["POST", "/ai-chat"],
    ["GET", "/bookings/../admin/users"], ["GET", "/bookings//stylist/me"], ["GET", "/bookings/%2e%2e/admin"],
    ["GET", "/users/a%2Fb/addresses"], ["GET", "bookings"], ["GET", "/bookings?x=1"], ["GET", "/bookings#x"],
    ["TRACE", "/bookings"], ["GET", undefined],
  ]) {
    await refused(() => api.request(method, path));
  }
  await refused(() => api.request("GET", "/bookings", { body: { a: 1 } }));
  await refused(() => api.request("POST", "/bookings", { body: "text" }));
  await refused(() => api.request("POST", "/bookings", { body: null }));
  assert.equal(seen.length, 0);
});

test("routeFor: literal first, one segment per parameter, several for {x+}", () => {
  assert.equal(routeFor("GET", "/bookings/stylist/me"), "/bookings/stylist/me");
  assert.equal(routeFor("get", "/bookings/stylist/me/"), "/bookings/stylist/me");
  assert.equal(routeFor("POST", "/users/u1/block"), "/users/{user_id}/block");
  assert.equal(routeFor("POST", "/users/u1/u2/block"), null);
  assert.equal(routeFor("GET", "/media/public-url/a/b/c.jpg"), "/media/public-url/{object_key+}");
  assert.equal(routeFor("DELETE", "/bookings/stylist/me"), null);
  // A literal route is named as itself, even when a route with parameters has its shape.
  assert.equal(routeFor("GET", "/bookings/search"), "/bookings/search");
  assert.equal(routeFor("GET", "bookings"), null);
});

test("the catalogue holds no closed family, and money stays read-only", () => {
  const closed = /(^|\/)(admin|internal)(\/|$)|webhook|callback|fcm-token|^\/auth(\/|$)|connexion-web|verify-apple|verify-google|linked-accounts|entitlements|^\/ai(\/|$)|ecran/;
  assert.deepEqual(BEAUTYGO_ROUTES.filter(([path]) => closed.test(path)), []);
  const money = /^\/(payments|subscriptions|stripe-connect|wallet|gifts|gift-cards|gift-pots|shop|streak|boosts|referrals|campaigns|delegations|config)(\/|$)/;
  assert.deepEqual(BEAUTYGO_ROUTES.filter(([path, methods]) => money.test(path) && methods !== "GET"), []);
  assert.equal(BEAUTYGO_ROUTES.length, 618);
  assert.equal(BEAUTYGO_ROUTES.reduce((n, [, methods]) => n + methods.split(" ").length, 0), 711);
});

test("provider: every alias is one catalogue route, with the identifier in its place", async () => {
  const s = server({});
  const answering = async (url, init) => { await s.doFetch(url, init); return new Response("{}", { status: 200 }); };
  const { provider } = createBeautygo({ secret: SECRET, fetch: answering }).as(USER);
  const expected = [
    [() => provider.profile.update({ bio: "x" }), "PUT /users/profile"],
    [() => provider.services.list({ active: "true" }), "GET /services"],
    [() => provider.services.create({ name: "Tresses" }), "POST /services"],
    [() => provider.services.get("s1"), "GET /services/s1"],
    [() => provider.services.update("s1", { price: 30 }), "PUT /services/s1"],
    [() => provider.services.remove("s1"), "DELETE /services/s1"],
    [() => provider.services.toggleActive("s1"), "PATCH /services/s1/toggle-active"],
    [() => provider.hours.get("p1"), "GET /bookings/availability/p1"],
    [() => provider.hours.set({ monday: [] }), "PUT /bookings/availability"],
    [() => provider.hours.setDateOverrides({ overrides: [] }), "PUT /bookings/availability/date-overrides"],
    [() => provider.hours.removeDateOverride("2027-01-02"), "DELETE /bookings/availability/date-overrides/2027-01-02"],
    [() => provider.timeBlocks.list(), "GET /bookings/time-blocks"],
    [() => provider.timeBlocks.create({ start: "x" }), "POST /bookings/time-blocks"],
    [() => provider.timeBlocks.remove("t1"), "DELETE /bookings/time-blocks/t1"],
    [() => provider.vacations.list(), "GET /bookings/vacations"],
    [() => provider.vacations.create({ start: "x" }), "POST /bookings/vacations"],
    [() => provider.vacations.remove("v1"), "DELETE /bookings/vacations/v1"],
    [() => provider.agenda.list({ from: "2027-01-01" }), "GET /bookings/stylist/me"],
    [() => provider.agenda.search({ q: "awa" }), "GET /bookings/search"],
    [() => provider.agenda.get("b1"), "GET /bookings/b1"],
    [() => provider.agenda.update("b1", { status: "confirmed" }), "PATCH /bookings/b1"],
    [() => provider.agenda.counterPropose("b1", { datetime: "x" }), "POST /bookings/b1/counter-propose"],
    [() => provider.agenda.acceptProposal("b1", {}), "POST /bookings/b1/accept-proposal"],
    [() => provider.agenda.noShow("b1", {}), "PATCH /bookings/b1/no-show"],
    [() => provider.agenda.addGuestBooking({ name: "Awa" }), "POST /bookings/stylist/guest"],
    [() => provider.clients.list(), "GET /bookings/stylist/me/clients"],
    [() => provider.clients.get("c1"), "GET /bookings/stylist/me/clients/c1"],
    [() => provider.clients.bookings("c1"), "GET /bookings/stylist/me/clients/c1/bookings"],
    [() => provider.clients.notes("c1"), "GET /stylists/me/client-notes/c1"],
    [() => provider.clients.addNote("c1", { text: "x" }), "POST /stylists/me/client-notes/c1/entrees"],
    [() => provider.stats.get(), "GET /bookings/stylist/me/stats"],
    [() => provider.stats.performance(), "GET /bookings/stylist/me/performance"],
    [() => provider.products.list(), "GET /products"],
    [() => provider.products.create({ name: "x" }), "POST /products"],
    [() => provider.products.update("p1", { price: 5 }), "PATCH /products/p1"],
    [() => provider.products.remove("p1"), "DELETE /products/p1"],
    [() => provider.offers.mine(), "GET /offers/mine"],
    [() => provider.offers.create({ title: "x" }), "POST /offers"],
    [() => provider.offers.update("o1", { title: "y" }), "PATCH /offers/o1"],
    [() => provider.portfolio.uploadUrl({ content_type: "image/jpeg" }), "POST /media/portfolio/upload-url"],
    [() => provider.portfolio.confirm({ key: "k" }), "POST /media/portfolio/confirm"],
    [() => provider.portfolio.update("i1", { caption: "x" }), "PATCH /media/portfolio/i1"],
    [() => provider.portfolio.remove("i1"), "DELETE /media/portfolio/i1"],
    [() => provider.site.get(), "GET /users/me/site"],
    [() => provider.site.linked.get(), "GET /users/me/site-relie"],
    [() => provider.site.linked.set({ url: "https://exemple.fr" }), "PUT /users/me/site-relie"],
    [() => provider.site.linked.remove(), "DELETE /users/me/site-relie"],
    [() => provider.subscription.get(), "GET /subscriptions/me"],
  ];
  for (const [run] of expected) await run();
  assert.deepEqual(s.seen.map((c) => `${c.method} ${c.path.replace("/v1/beautygo/api", "")}`), expected.map(([, route]) => route));
  // Every function of the tree is in the list above: an alias added without its line fails here.
  const count = (node) => Object.values(node).reduce((n, v) => n + (typeof v === "function" ? 1 : count(v)), 0);
  assert.equal(count(provider), expected.length);
  await refused(() => provider.services.get("a/b"));
  await refused(() => provider.services.get("a b"));
  await refused(() => provider.clients.get(""));
  await refused(() => provider.hours.removeDateOverride("demain"));
  await refused(() => provider.agenda.get("../admin"));
});

test("booking: a time without an offset never leaves", async () => {
  const { beautygo, seen } = client({ "POST /v1/beautygo/bookings": BOOKING, "POST /v1/beautygo/bookings/bk_1/reschedule": BOOKING });
  const b = beautygo.as(USER).bookings;
  for (const startAt of ["2027-01-12T10:00", "2027-01-12T10:00:00", "2027-01-12T10:00:00.000", "2027-01-12T10:00+0100",
                         "2027-01-12 10:00:00+01:00", "2027-01-12T10:00:00+01"]) {
    await refused(() => b.create({ providerId: "pro_1", serviceId: "svc_1", startAt }));
    await refused(() => b.reschedule("bk_1", { startAt }));
  }
  assert.equal(seen.length, 0);
  for (const startAt of ["2027-01-12T10:00+01:00", "2027-01-12T09:00:00Z", "2027-01-12T09:00:00.000Z", "2027-01-12T04:00:00-05:00"]) {
    await b.create({ providerId: "pro_1", serviceId: "svc_1", startAt });
    assert.equal(seen.at(-1).body.start_at, startAt);
  }
});

test("booking: the answer carries the offset, the venue's time zone and the proposed time", async () => {
  const { beautygo } = client({ "GET /v1/beautygo/bookings/bk_1": { ...BOOKING, proposed_start_at: "2027-01-13T11:00:00+01:00" } });
  const got = await beautygo.as(USER).bookings.get("bk_1");
  assert.equal(got.startAt, "2027-01-12T10:00:00+01:00");
  assert.equal(got.proposedStartAt, "2027-01-13T11:00:00+01:00");
  assert.equal(got.timezone, "Europe/Paris");
  assert.equal(new Date(got.startAt).toISOString(), "2027-01-12T09:00:00.000Z");
});

test("booking: a refusal says why, as a keyword", async () => {
  const { beautygo } = client({ "POST /v1/beautygo/bookings": [409, {
    code: "slot_unavailable", message: "C'est la pause de ta prestataire beauté.", reason: "break", reasons: ["break", "outside_hours"] }] });
  await assert.rejects(() => beautygo.as(USER).bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T13:00:00+01:00" }),
    (error) => error.code === "slot_unavailable" && error.reason === "break" && error.reasons.join() === "break,outside_hours");
  const autre = client({ "POST /v1/beautygo/bookings": [429, { code: "too_many_open_bookings", message: "…" }] }).beautygo;
  await assert.rejects(() => autre.as(USER).bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00Z" }),
    (error) => error.code === "too_many_open_bookings" && error.reason === undefined);
});

test("usage: this month's counters of the secret's own project", async () => {
  const seen = [];
  const answer = { month: "2026-12", timezone: "Europe/Paris", plan: "standard", blocking: false,
    metrics: { api_calls: { used: 17000, limit: 20000, percent: 85, warning: true, exceeded: false },
               bookings_created: { used: 3, limit: 200, percent: 1, warning: false, exceeded: false } },
    api_calls_by_family: { beautygo: 12000, payments: 5000 } };
  const t = createTechnas({ secret: SECRET, baseUrl: "https://api.test", fetch: async (url, init) => {
    seen.push({ url: new URL(url), init });
    return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
  } });
  const u = await t.usage.get();
  assert.equal(seen[0].url.pathname, "/v1/usage");
  assert.equal(seen[0].url.search, "");
  assert.deepEqual(u.apiCalls, { used: 17000, limit: 20000, percent: 85, warning: true, exceeded: false });
  assert.equal(u.bookingsCreated.used, 3);
  assert.deepEqual(u.apiCallsByFamily, { beautygo: 12000, payments: 5000 });
  assert.equal(u.blocking, false);
  await t.usage.get({ month: "2026-11" });
  assert.equal(seen[1].url.searchParams.get("month"), "2026-11");
  for (const month of ["2026-13", "2026-1", "nov", 202611]) {
    await assert.rejects(() => t.usage.get({ month }), (e) => e.code === "invalid_request");
  }
  assert.equal(seen.length, 2);
});

test("usage: a plan's limit reached says which metric, how much and which month", async () => {
  const { beautygo } = client({ "POST /v1/beautygo/bookings": [429, { code: "usage_limit_reached", message: "…",
    metric: "bookings_created", used: 200, limit: 200, month: "2026-12" }] });
  await assert.rejects(() => beautygo.as(USER).bookings.create({ providerId: "pro_1", serviceId: "svc_1", startAt: "2027-01-12T10:00:00Z" }),
    (e) => e.code === "usage_limit_reached" && e.metric === "bookings_created" && e.used === 200 && e.limit === 200 && e.month === "2026-12");
});
