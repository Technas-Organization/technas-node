// Le module whatsapp : chaque méthode, son verbe, son chemin, son corps, et ses erreurs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTechnas } from "../src/index.js";
import { TechnasError, createTechnasWhatsApp } from "../src/whatsapp.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const BASE = "https://pay-api.technas.fr";
const LINE = "109876543210123";

const FLOW = {
  depart: "accueil",
  mots: { menu: "accueil" },
  etapes: {
    accueil: {
      actions: [{ type: "choix", texte: "Bonjour {prenom} ! Que voulez-vous ?",
        choix: [{ id: "horaires", titre: "Nos horaires" }, { id: "question", titre: "Une autre question" }] }],
      suite: { horaires: "horaires", question: "poser", "*": "reponse_ia" },
    },
    horaires: { actions: [{ type: "texte", texte: "Lun-sam, 8 h - 19 h." }], puis: "accueil" },
    poser: { actions: [{ type: "texte", texte: "Posez votre question." }], suite: { "*": "reponse_ia" } },
    reponse_ia: { actions: [{ type: "ia", consigne: "Réponds en deux phrases." }], suite: { "*": "reponse_ia" } },
  },
};

// Un faux serveur qui note chaque requête et rend la réponse prévue.
function server(reply = () => ({ status: 200, body: {} })) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { url: u.href, origin: u.origin, path: u.pathname, method: init.method, headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body } = reply(req);
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, fetch };
}

const whatsapp = (fetch) => createTechnasWhatsApp({ secret: SECRET, fetch });

test("lines.list: GET /v1/whatsapp/lines, the key as Bearer, answers in camelCase", async () => {
  const s = server(() => ({ status: 200, body: { lines: [
    { phone_number_id: LINE, display_number: "+228 90 00 00 01", pilot: false },
    { phone_number_id: "1122334455", display_number: "+33 7 00 00 00 00", pilot: true },
  ], pilot_join_code: "AB12CD" } }));
  const out = await whatsapp(s.fetch).lines.list();
  assert.equal(s.seen.length, 1);
  assert.equal(s.seen[0].method, "GET");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/lines`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].body, undefined);
  assert.deepEqual(out, {
    lines: [
      { phoneNumberId: LINE, displayNumber: "+228 90 00 00 01", pilot: false },
      { phoneNumberId: "1122334455", displayNumber: "+33 7 00 00 00 00", pilot: true },
    ],
    pilotJoinCode: "AB12CD",
  });
});

test("lines.list: no pilot join code in live mode", async () => {
  const s = server(() => ({ status: 200, body: { lines: [], pilot_join_code: null } }));
  assert.deepEqual(await whatsapp(s.fetch).lines.list(), { lines: [], pilotJoinCode: null });
});

test("flows.validate: POST /v1/whatsapp/flows/validate with { flow }", async () => {
  const s = server(() => ({ status: 200, body: { valid: true, defects: [] } }));
  const out = await whatsapp(s.fetch).flows.validate(FLOW);
  assert.equal(s.seen[0].method, "POST");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/flows/validate`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].headers["Content-Type"], "application/json");
  assert.deepEqual(s.seen[0].body, { flow: FLOW });
  assert.deepEqual(out, { valid: true, defects: [] });
});

test("flows.validate: a wrong flow is an answer, not an error", async () => {
  const defects = ["étape 'accueil' : le choix 'question' n'a pas de suite"];
  const s = server(() => ({ status: 200, body: { valid: false, defects } }));
  assert.deepEqual(await whatsapp(s.fetch).flows.validate(FLOW), { valid: false, defects });
});

test("flows.get: GET /v1/whatsapp/lines/{id}/flow, nothing stored", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: false } }));
  const out = await whatsapp(s.fetch).flows.get(LINE);
  assert.equal(s.seen[0].method, "GET");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/lines/${LINE}/flow`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.deepEqual(out, { phoneNumberId: LINE, configured: false });
});

test("flows.get: the stored flow and its not_understood", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: true, flow: FLOW,
    not_understood: "Écrivez menu pour revenir." } }));
  assert.deepEqual(await whatsapp(s.fetch).flows.get(LINE),
    { phoneNumberId: LINE, configured: true, flow: FLOW, notUnderstood: "Écrivez menu pour revenir." });
});

test("flows.put: PUT /v1/whatsapp/lines/{id}/flow with { flow, not_understood }", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: true } }));
  const out = await whatsapp(s.fetch).flows.put(LINE, FLOW, { notUnderstood: "Écrivez menu pour revenir." });
  assert.equal(s.seen[0].method, "PUT");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/lines/${LINE}/flow`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].headers["Content-Type"], "application/json");
  assert.deepEqual(s.seen[0].body, { flow: FLOW, not_understood: "Écrivez menu pour revenir." });
  assert.deepEqual(out, { phoneNumberId: LINE, configured: true });
});

test("flows.put: without notUnderstood, the body carries the flow only", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: true } }));
  await whatsapp(s.fetch).flows.put(LINE, FLOW);
  assert.deepEqual(s.seen[0].body, { flow: FLOW });
});

test("flows.remove: DELETE /v1/whatsapp/lines/{id}/flow", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: false } }));
  const out = await whatsapp(s.fetch).flows.remove(LINE);
  assert.equal(s.seen[0].method, "DELETE");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/lines/${LINE}/flow`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].body, undefined);
  assert.deepEqual(out, { phoneNumberId: LINE, configured: false });
});

test("422 invalid_flow: a TechnasError that carries the defects", async () => {
  const defects = ["étape 'reponse_ia', action 2 : une seule `ia` par étape", "`depart` ne désigne aucune étape : 'x'"];
  const s = server(() => ({ status: 422, body: { code: "invalid_flow", message: "The flow cannot be played", defects } }));
  await assert.rejects(whatsapp(s.fetch).flows.put(LINE, FLOW), (e) => {
    assert.ok(e instanceof TechnasError);
    assert.equal(e.code, "invalid_flow");
    assert.equal(e.status, 422);
    assert.deepEqual(e.defects, defects);
    assert.equal(e.retryable, false);
    return true;
  });
});

test("422 invalid_request: the refused fields in errors, no defects", async () => {
  const errors = [{ field: "not_understood", message: "too long" }];
  const s = server(() => ({ status: 422, body: { code: "invalid_request", message: "Invalid request", errors } }));
  await assert.rejects(whatsapp(s.fetch).flows.put(LINE, FLOW, { notUnderstood: "x".repeat(5000) }), (e) => {
    assert.equal(e.code, "invalid_request");
    assert.deepEqual(e.errors, errors);
    assert.deepEqual(e.defects, []);
    return true;
  });
});

test("404 not_found and 409 line_taken: typed errors with their status", async () => {
  const s404 = server(() => ({ status: 404, body: { code: "not_found", message: "No flow on this number" } }));
  await assert.rejects(whatsapp(s404.fetch).flows.remove(LINE), (e) => e instanceof TechnasError && e.code === "not_found" && e.status === 404);
  await assert.rejects(whatsapp(s404.fetch).flows.get(LINE), (e) => e.code === "not_found" && e.status === 404);
  const s409 = server(() => ({ status: 409, body: { code: "line_taken", message: "Another app uses this number" } }));
  await assert.rejects(whatsapp(s409.fetch).flows.put(LINE, FLOW), (e) => e.code === "line_taken" && e.status === 409 && e.retryable === false);
});

test("429 and 503 are retryable; an unreachable server is unavailable", async () => {
  const s429 = server(() => ({ status: 429, body: { code: "rate_limited", message: "Slow down" } }));
  await assert.rejects(whatsapp(s429.fetch).lines.list(), (e) => e.code === "rate_limited" && e.retryable === true);
  const down = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(whatsapp(down).lines.list(), (e) => e.code === "unavailable" && e.status === 0 && e.retryable);
});

test("an invalid phone number id is refused before any network call", async () => {
  const s = server();
  const w = whatsapp(s.fetch);
  for (const bad of ["1234", "1".repeat(31), "12345a", "+22890000001", "../../accounts", "", 1234567890, null, undefined]) {
    for (const call of [() => w.flows.get(bad), () => w.flows.put(bad, FLOW), () => w.flows.remove(bad)]) {
      await assert.rejects(call(), (e) => e instanceof TechnasError && e.code === "not_found" && e.status === 0, `refused: ${String(bad)}`);
    }
  }
  assert.equal(s.seen.length, 0, "nothing left the server");
  // Les bornes passent : 5 et 30 chiffres.
  const ok = server(() => ({ status: 200, body: { configured: false } }));
  await whatsapp(ok.fetch).flows.get("12345");
  await whatsapp(ok.fetch).flows.get("1".repeat(30));
  assert.deepEqual(ok.seen.map((r) => r.path), ["/v1/whatsapp/lines/12345/flow", `/v1/whatsapp/lines/${"1".repeat(30)}/flow`]);
});

test("a flow that is not an object is refused before any network call", async () => {
  const s = server();
  const w = whatsapp(s.fetch);
  for (const bad of [null, "{}", [], 3]) {
    await assert.rejects(w.flows.validate(bad), (e) => e.code === "invalid_request" && e.status === 0);
    await assert.rejects(w.flows.put(LINE, bad), (e) => e.code === "invalid_request" && e.status === 0);
  }
  assert.equal(s.seen.length, 0);
});

test("a missing secret fails at the first call, never at import", async () => {
  const before = [process.env.TECHNAS_SECRET, process.env.TECHNAS_PAY_SECRET];
  delete process.env.TECHNAS_SECRET;
  delete process.env.TECHNAS_PAY_SECRET;
  try {
    const s = server();
    const w = createTechnasWhatsApp({ fetch: s.fetch });
    await assert.rejects(w.lines.list(), (e) => e.code === "invalid_secret" && !e.message.includes("tps_"));
    assert.equal(s.seen.length, 0);
  } finally {
    if (before[0] !== undefined) process.env.TECHNAS_SECRET = before[0];
    if (before[1] !== undefined) process.env.TECHNAS_PAY_SECRET = before[1];
  }
});

test("technas.whatsapp shares the secret and the base URL of the full client", async () => {
  const s = server(() => ({ status: 200, body: { lines: [], pilot_join_code: "AB12CD" } }));
  const t = createTechnas({ secret: SECRET, baseUrl: "https://example.test/", fetch: s.fetch });
  assert.equal(t.whatsapp, t.whatsapp, "created once");
  assert.equal(t.whatsapp.testMode, true);
  assert.equal((await t.whatsapp.lines.list()).pilotJoinCode, "AB12CD");
  assert.equal(s.seen[0].url, "https://example.test/v1/whatsapp/lines");
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
});

// ---- Connecteurs et bot de salon ----------------------------------------------------------------

import { salonFlow } from "../src/whatsapp.js";

const LINKED = { name: "beautygo", title: "BeautyGo", config: {}, secret_fields: ["cle"],
  preview: { nom: "Studio Azur", type: "salon", prestations: 5, reservation_ouverte: true }, connected_at: 1797199416 };

test("connectors.catalog and list: their paths, camelCase, and no secret comes back", async () => {
  const s = server((req) => req.path.endsWith("/v1/whatsapp/connectors")
    ? { status: 200, body: { connectors: [{ name: "beautygo", title: "BeautyGo", summary: "Lit les prestations.",
      fields: { cle: "La clé publique" }, secret_fields: ["cle"] }] } }
    : { status: 200, body: { phone_number_id: LINE, connectors: [LINKED] } });
  const w = whatsapp(s.fetch);
  assert.deepEqual(await w.connectors.catalog(), [{ name: "beautygo", title: "BeautyGo", summary: "Lit les prestations.",
    fields: { cle: "La clé publique" }, secretFields: ["cle"] }]);
  const out = await w.connectors.list(LINE);
  assert.deepEqual(s.seen.map((r) => `${r.method} ${r.path}`),
    ["GET /v1/whatsapp/connectors", `GET /v1/whatsapp/lines/${LINE}/connectors`]);
  assert.equal(out.phoneNumberId, LINE);
  assert.deepEqual(out.connectors[0], { name: "beautygo", title: "BeautyGo", config: {}, secretFields: ["cle"],
    preview: LINKED.preview, connectedAt: 1797199416, connected: true });
  assert.ok(!JSON.stringify(out).includes("bgo_pk_"));
});

test("connectors.put and remove: the configuration in the body, never in the URL", async () => {
  const s = server((req) => ({ status: 200, body: req.method === "DELETE" ? { ...LINKED, connected: false } : LINKED }));
  const w = whatsapp(s.fetch);
  const linked = await w.connectors.put(LINE, "beautygo", { cle: "bgo_pk_test_abc" });
  const removed = await w.connectors.remove(LINE, "beautygo");
  assert.equal(s.seen[0].method, "PUT");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/lines/${LINE}/connectors/beautygo`);
  assert.deepEqual(s.seen[0].body, { config: { cle: "bgo_pk_test_abc" } });
  assert.ok(!s.seen[0].url.includes("bgo_pk_"));
  assert.equal(linked.preview.nom, "Studio Azur");
  assert.equal(s.seen[1].method, "DELETE");
  assert.equal(removed.connected, false);
});

test("connectors: a wrong name or configuration never reaches Technas; a refused key carries its defects", async () => {
  const s = server(() => ({ status: 422, body: { code: "invalid_connector", message: "refused",
    defects: ["`cle` : clé refusée par BeautyGo"] } }));
  const w = whatsapp(s.fetch);
  await assert.rejects(w.connectors.put(LINE, "Beauty Go", { cle: "x" }), (e) => e.code === "not_found" && e.status === 0);
  await assert.rejects(w.connectors.put(LINE, "beautygo", "bgo_pk_x"), (e) => e.code === "invalid_request");
  await assert.rejects(w.connectors.remove("abc", "beautygo"), (e) => e.code === "not_found");
  assert.equal(s.seen.length, 0);
  await assert.rejects(w.connectors.put(LINE, "beautygo", { cle: "bgo_pk_faux" }),
    (e) => e instanceof TechnasError && e.code === "invalid_connector" && e.defects.length === 1);
});

test("flows.validate: with a number, the flow is checked against the connectors linked to it", async () => {
  const s = server(() => ({ status: 200, body: { valid: false, defects: ["connecteur non relié : beautygo"] } }));
  const w = whatsapp(s.fetch);
  const out = await w.flows.validate(salonFlow(), LINE);
  assert.deepEqual(s.seen[0].body.phone_number_id, LINE);
  assert.deepEqual(out, { valid: false, defects: ["connecteur non relié : beautygo"] });
  await w.flows.validate(FLOW);
  assert.ok(!("phone_number_id" in s.seen[1].body));
  await assert.rejects(w.flows.validate(FLOW, "abc"), (e) => e.code === "not_found");
});

test("salonFlow: a full flow on the beautygo connector, that the developer can change", () => {
  const flow = salonFlow({ salonName: "Studio Azur" });
  assert.equal(flow.depart, "assistant");
  assert.deepEqual(Object.keys(flow.etapes), ["accueil", "soins", "rdv", "assistant", "humain"]);
  assert.equal(flow.mots.debut, "accueil");
  assert.ok(!("menu" in flow.mots), "menu belongs to Technas on the pilot number");
  assert.ok(flow.etapes.accueil.actions[0].texte.includes("chez Studio Azur"));
  for (const step of ["soins", "assistant"]) {
    assert.deepEqual(flow.etapes[step].actions[0].connecteurs, ["beautygo"]);
    assert.ok(flow.etapes[step].actions[0].consigne.length <= 500);
  }
  assert.equal(flow.etapes.soins.actions[0].question, "Quels sont vos soins et vos prix ?");
  assert.ok(!("question" in flow.etapes.assistant.actions[0]));
  assert.equal(flow.etapes.humain.actions[0].type, "humain");
  // Chaque étape nommée par une suite ou un mot existe.
  const cibles = [...Object.values(flow.mots), ...Object.values(flow.etapes).flatMap((e) => Object.values(e.suite ?? {}))];
  assert.deepEqual(cibles.filter((c) => !(c in flow.etapes)), []);
  const mine = salonFlow({ welcome: "Bienvenue !", instruction: "Sois brève.", handoff: "On vous rappelle.", homeWord: "accueil" });
  assert.equal(mine.etapes.accueil.actions[0].texte, "Bienvenue !");
  assert.equal(mine.etapes.assistant.actions[0].consigne, "Sois brève.");
  assert.equal(mine.etapes.humain.actions[0].texte, "On vous rappelle.");
  assert.equal(mine.mots.accueil, "accueil");
});

test("salonBot: links the key, names the salon as BeautyGo does, and stores no flow", async () => {
  const s = server(() => ({ status: 200, body: LINKED }));
  const flow = await whatsapp(s.fetch).salonBot(LINE, "bgo_pk_test_abc");
  assert.equal(s.seen.length, 1);
  assert.equal(`${s.seen[0].method} ${s.seen[0].path}`, `PUT /v1/whatsapp/lines/${LINE}/connectors/beautygo`);
  assert.deepEqual(s.seen[0].body, { config: { cle: "bgo_pk_test_abc" } });
  assert.ok(flow.etapes.accueil.actions[0].texte.includes("chez Studio Azur"));
  assert.ok(!JSON.stringify(flow).includes("bgo_pk_"), "the key never goes into the flow");
});
