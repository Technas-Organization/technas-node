// Le module identity : chaque méthode, son verbe, son chemin, son corps vérifié avant l'appel, et la réponse lue.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTechnas } from "../src/index.js";
import { IdentityState, TechnasError, createTechnasIdentity } from "../src/identity.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const BASE = "https://pay-api.technas.fr";

function server(reply) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    seen.push({ url: u, method: init.method, headers: init.headers, body: init.body });
    return reply(seen.at(-1));
  };
  return { seen, fetch };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const refused = async (run, code, status = 0) => {
  await assert.rejects(run, (e) => e instanceof TechnasError && e.code === code && e.status === status);
};

test("start: POST /v1/identity/verifications, the key as Bearer, the body in snake_case, the link read", async () => {
  const s = server(() => json({ verified: false, state: "ouverte", verification_id: "v1",
    url: `${BASE}/identity/v/abc`, expires_at: "2026-12-18T10:00:00Z" }, 201));
  const v = await createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).start({
    person: "wa:22890000000", declaredName: "  Kossi Agbeko ", returnUrl: "https://wa.me/228", country: "tg" });
  assert.equal(v.verified, false);
  assert.equal(v.state, IdentityState.OPEN);
  assert.equal(v.url, `${BASE}/identity/v/abc`);
  assert.equal(v.expiresAt.toISOString(), "2026-12-18T10:00:00.000Z");
  const [req] = s.seen;
  assert.equal(req.method, "POST");
  assert.equal(req.url.href, `${BASE}/v1/identity/verifications`);
  assert.equal(req.headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(req.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(req.body), { person: "wa:22890000000", declared_name: "Kossi Agbeko",
    return_url: "https://wa.me/228", country: "TG" });
});

test("start when already verified: no link, the name as on the document", async () => {
  const s = server(() => json({ verified: true, state: "verifiee", name: "AGBEKO KOSSI", since: "2026-12-18T10:02:00Z",
    document: { type: "passport", country: "TG" }, url: null }, 201));
  const v = await createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).start({ person: "p1", declaredName: "Kossi Agbeko" });
  assert.equal(v.url, null);
  assert.equal(v.name, "AGBEKO KOSSI");
  assert.deepEqual(v.document, { type: "passport", country: "TG" });
});

test("status: GET /v1/identity/status?person=…, everything read", async () => {
  const s = server(() => json({ verified: true, state: "verifiee", verification_id: "v1", name: "AGBEKO KOSSI MAWULI",
    since: "2026-12-18T10:02:00Z", document: { type: "id_card", country: "TG" }, assurance: "substantial" }));
  const out = await createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).status({ person: "wa:22890000000" });
  assert.deepEqual(out, { verified: true, state: "verifiee", verificationId: "v1", name: "AGBEKO KOSSI MAWULI",
    since: new Date("2026-12-18T10:02:00Z"), document: { type: "id_card", country: "TG" }, assurance: "substantial" });
  const [req] = s.seen;
  assert.equal(req.method, "GET");
  assert.equal(req.url.pathname, "/v1/identity/status");
  assert.equal(req.url.searchParams.get("person"), "wa:22890000000");
  assert.equal(req.body, undefined);
});

test("status never started, and a state this package does not know: null, no crash", async () => {
  const id = (body) => createTechnasIdentity({ secret: SECRET, fetch: server(() => json(body)).fetch });
  assert.deepEqual(await id({ verified: false, state: null }).status({ person: "p1" }), {
    verified: false, state: null, verificationId: null, name: null, since: null, document: null, assurance: null });
  assert.equal((await id({ verified: false, state: "nouvel_etat" }).status({ person: "p1" })).state, null);
  // `verified` n'est vrai que s'il vaut exactement true.
  assert.equal((await id({ verified: "true", state: "verifiee" }).status({ person: "p1" })).verified, false);
});

for (const [request, field] of [
  [{ person: "", declaredName: "Kossi Agbeko" }, "person"],
  [{ person: "a b", declaredName: "Kossi Agbeko" }, "person"],
  [{ person: "x".repeat(129), declaredName: "Kossi Agbeko" }, "person"],
  [{ person: "p", declaredName: "K" }, "declaredName"],
  [{ person: "p", declaredName: "K".repeat(201) }, "declaredName"],
  [{ person: "p", declaredName: "Kossi Agbeko", returnUrl: "http://x" }, "returnUrl"],
  [{ person: "p", declaredName: "Kossi Agbeko", country: "TGO" }, "country"],
  [{ person: "p", declaredName: "Kossi Agbeko", holder: "t-autre" }, "holder"],
  [null, "request"],
]) {
  test(`start refuses ${field} before any call: ${JSON.stringify(request)?.slice(0, 60)}`, async () => {
    const s = server(() => json({}, 500));
    await assert.rejects(createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).start(request),
      (e) => e instanceof TechnasError && e.code === "invalid_request" && e.errors[0].field === field);
    assert.equal(s.seen.length, 0);
  });
}

test("status refuses a bad person before any call", async () => {
  const s = server(() => json({}));
  await refused(createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).status({ person: "a/b" }), "invalid_request");
  await refused(createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).status(), "invalid_request");
  assert.equal(s.seen.length, 0);
});

for (const [status, code] of [[503, "identity_disabled"], [403, "live_not_open"], [404, "identity_not_available"], [401, "invalid_api_key"]]) {
  test(`a refusal of the server keeps its code: ${code}`, async () => {
    const s = server(() => json({ code, message: "x" }, status));
    await refused(createTechnasIdentity({ secret: SECRET, fetch: s.fetch }).status({ person: "p1" }), code, status);
  });
}

test("no network: unavailable; a malformed secret is refused without being quoted", async () => {
  await refused(createTechnasIdentity({ secret: SECRET, fetch: async () => { throw new Error("down"); } }).status({ person: "p" }), "unavailable");
  await assert.rejects(createTechnasIdentity({ secret: "pas-un-secret", fetch: async () => json({}) }).status({ person: "p" }),
    (e) => e.code === "invalid_secret" && !String(e.message).includes("pas-un-secret"));
});

test("t.identity is the same module, made on first touch, with the shared secret", async () => {
  const s = server(() => json({ verified: false, state: null }));
  const t = createTechnas({ secret: SECRET, fetch: s.fetch });
  assert.equal(t.identity, t.identity);
  assert.equal(t.identity.testMode, true);
  await t.identity.status({ person: "p1" });
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
});
