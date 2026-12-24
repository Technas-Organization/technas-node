// Technas Identity (`t.identity`, `ctx.identity`) and the level report (`Reply.report`): the same objects and the
// same wire as the Python package.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { createTechnas } from "../src/index.js";
import {
  Bot, CARD_UI_LANGUAGES, IdentityError, IdentityNotAvailable, IdentityState, IdentityStatus, IdentityUnavailable, IdentityVerification,
  MemoryIdentity, NoCreditsForIdentity, Reply, ReplyError, Report, ReportQuestion, SkillScore, TestMode, TestRun,
} from "../src/bot.mjs";
import * as identityEntry from "../src/identity.js";

const SECRET = "tps_test_cle.secret";
const VERIFIED = { verified: true, state: "verifiee", verification_id: "v-1", name: "KPODAR Akossiwa Mawuénam",
  since: "2026-12-20T10:00:00+00:00", document: { type: "id_card", country: "TG" }, assurance: "substantial" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// ── The objects ──────────────────────────────────────────────────────────────

test("a verified status reads as objects", () => {
  const s = IdentityStatus.parse(VERIFIED);
  assert.ok(s.verified && s.state === IdentityState.VERIFIED && s.name === "KPODAR Akossiwa Mawuénam");
  assert.equal(s.since.getUTCFullYear(), 2026);
  assert.equal(s.document.country, "TG");
  assert.equal(s.pending, false);
});

test("nobody yet is not verified and has no name", () => {
  const s = IdentityStatus.parse({ verified: false, state: null });
  assert.equal(s.verified, false);
  assert.equal(s.state, null);
  assert.equal(s.name, null);
});

test("a name is never read when the state is not verified", () => {
  const s = IdentityStatus.parse({ ...VERIFIED, state: "a_revoir" });
  assert.equal(s.verified, false);
  assert.equal(s.name, null);
  assert.equal(s.document, null);
  assert.equal(s.pending, true);
  assert.equal(IdentityStatus.parse({ verified: false, state: "inconnu" }).state, null);
});

test("a started verification carries its link, kept out of JSON", () => {
  const v = IdentityVerification.parse({ verified: false, state: "ouverte", url: "https://x/v/abc", expires_at: "2026-12-22T10:00:00+00:00" });
  assert.equal(v.url, "https://x/v/abc");
  assert.equal(v.state, IdentityState.OPEN);
  assert.ok(v.pending);
  assert.ok(v.expiresAt instanceof Date);
  assert.ok(!JSON.stringify(v).includes("https://x/v/abc"));
  assert.equal(IdentityVerification.parse({ url: "http://x/v/abc" }).url, null);
});

// ── t.identity, on a server ──────────────────────────────────────────────────

function client(answer, seen = []) {
  return createTechnas({ secret: SECRET, baseUrl: "https://api.example.com",
    fetch: async (url, init = {}) => { seen.push({ url: String(url), init }); return answer(String(url), init); } });
}

test("t.identity starts and reads with the secret in a header", async () => {
  const seen = [];
  const t = client((url, init) => (init.method === "POST" ? json({ verified: false, state: "ouverte", url: "https://x/v/1" }, 201) : json(VERIFIED)), seen);
  const v = await t.identity.start({ person: "user-42", declaredName: "  Awa   Mensah ", country: "tg" });
  assert.equal(v.url, "https://x/v/1");
  assert.ok(v instanceof IdentityVerification);
  assert.equal(seen[0].url, "https://api.example.com/v1/identity/verifications");
  assert.deepEqual(JSON.parse(seen[0].init.body), { person: "user-42", declared_name: "Awa Mensah", country: "TG" });
  assert.ok((await t.identity.status({ person: "user-42" })).verified);
  assert.equal(new URL(seen[1].url).searchParams.get("person"), "user-42");
  assert.ok(seen.every((r) => !r.url.includes("tps_test_")));
  assert.ok(seen.every((r) => r.init.headers.Authorization.startsWith("Bearer ")));
});

test("a wrong person is refused before the network", async () => {
  const seen = [];
  const t = client(() => assert.fail("no request"), seen);
  for (const person of ["", "a b", "x".repeat(129), "awa/1", undefined]) {
    await assert.rejects(t.identity.status({ person }), (e) => e instanceof IdentityError && e.code === "invalid_request");
  }
  for (const bad of [{ person: "p", declaredName: "A" }, { person: "p", declaredName: "Awa", returnUrl: "http://x" },
    { person: "p", declaredName: "Awa", country: "TGO" }, { person: "p", declaredName: "Awa", nope: 1 }]) {
    await assert.rejects(t.identity.start(bad), (e) => e instanceof IdentityError && e.code === "invalid_request");
  }
  assert.equal(seen.length, 0);
});

test("an answer of Technas is a TechnasError, as for every product", async () => {
  const t = client(() => json({ code: "service_disabled", message: "off" }, 403));
  await assert.rejects(t.identity.status({ person: "p" }), (e) => e.name === "TechnasError" && e.code === "service_disabled" && e.status === 403);
});

test("the product is on the client and has its own entry", () => {
  assert.ok("identity" in Object.getOwnPropertyDescriptors(createTechnas({ secret: SECRET })));
  assert.equal(typeof identityEntry.createTechnasIdentity, "function");
  assert.equal(identityEntry.IdentityState, IdentityState);
});

// ── ctx.identity, in a hosted bot ────────────────────────────────────────────

async function withHub(answers, play) {
  const seen = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      seen.push({ path: request.url, authorization: request.headers.authorization, body: JSON.parse(body || "{}") });
      const [status, said] = answers[request.url.split("/").pop()];
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(said));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await play(`http://127.0.0.1:${server.address().port}/fonctions/identite`, seen);
  } finally {
    server.close();
  }
}

// What the launcher hands to `handle`: `identite` is not enumerable (left out of logs and of `...ctx`).
function launched(url, jeton) {
  const ctx = { version: 3, secrets: {} };
  Object.defineProperty(ctx, "identite", { value: url === null ? null : { url, jeton }, enumerable: false });
  return ctx;
}

function identityBot() {
  const bot = new Bot("identite_essai");
  bot.onMessage(async (message, ctx) => {
    const s = await ctx.identity.status();
    if (s.verified) return Reply.text(`Vérifiée : ${s.name}`);
    return Reply.text((await ctx.identity.start("Awa Mensah")).url ?? "en cours");
  });
  return bot;
}

test("ctx.identity goes to Technas with the token of the turn", async () => {
  await withHub({ start: [201, { verified: false, state: "ouverte", url: "https://x/v/2" }], status: [200, { verified: false, state: null }] }, async (url, seen) => {
    const wire = await identityBot().handle({ type: "whatsapp.message", text: "salut", from: "22890000000" }, launched(url, "jeton-du-tour"));
    assert.deepEqual(wire.actions, [{ type: "texte", texte: "https://x/v/2" }]);
    assert.deepEqual(seen.map((r) => r.path), ["/fonctions/identite/status", "/fonctions/identite/start"]);
    assert.ok(seen.every((r) => r.authorization === "Bearer jeton-du-tour"));
    assert.deepEqual(seen[1].body, { declared_name: "Awa Mensah" });
  });
  await withHub({ status: [200, VERIFIED] }, async (url) => {
    const wire = await identityBot().handle({ type: "whatsapp.message", text: "salut", from: "22890000000" }, launched(url, "j"));
    assert.deepEqual(wire.actions, [{ type: "texte", texte: "Vérifiée : KPODAR Akossiwa Mawuénam" }]);
  });
});

for (const [status, code, Kind] of [[403, "not_available", IdentityNotAvailable], [402, "insufficient_credits", NoCreditsForIdentity],
  [503, "identity_unavailable", IdentityUnavailable], [422, "invalid_request", IdentityError], [500, "", IdentityUnavailable]]) {
  test(`ctx.identity errors are typed: ${status} ${code || "(no code)"} gives ${Kind.name}`, async () => {
    await withHub({ status: [status, code ? { code, message: "non" } : {}] }, async (url) => {
      const bot = new Bot("identite_erreur");
      let caught = null;
      bot.onMessage(async (message, ctx) => {
        try { await ctx.identity.status(); } catch (error) { caught = error; }
        return Reply.text("ok");
      });
      await bot.handle({ type: "whatsapp.message", text: "salut", from: "22890000000" }, launched(url, "j"));
      assert.ok(caught instanceof Kind, String(caught));
      if (code) assert.equal(caught.code, code);
    });
  });
}

test("without the envelope ctx.identity says why", async () => {
  const bot = new Bot("identite_absente");
  let caught = null;
  bot.onMessage(async (message, ctx) => {
    await ctx.identity.start("Awa Mensah").catch((error) => { caught = error; });
    return Reply.text("ok");
  });
  await bot.handle({ type: "whatsapp.message", text: "salut", from: "22890000000" }, launched(null));
  assert.ok(caught instanceof IdentityNotAvailable);
  assert.equal(caught.code, "not_available");
});

test("the test double moves like the provider", async () => {
  const bot = identityBot();
  assert.deepEqual((await bot.testMessage("salut")).reply.texts, [MemoryIdentity.LINK]);
  assert.deepEqual(bot.testIdentity.started, ["Awa Mensah"]);
  bot.testIdentity.verify("MENSAH Awa");
  assert.deepEqual((await bot.testMessage("salut")).reply.texts, ["Vérifiée : MENSAH Awa"]);
  bot.testIdentity.closed = true;
  await assert.rejects(bot.testMessage("salut"), IdentityNotAvailable);
  bot.testIdentity.clear();
  bot.testIdentity.review();
  assert.deepEqual((await bot.testMessage("salut")).reply.texts, ["en cours"]);
});

// ── The level report ─────────────────────────────────────────────────────────

test("a report goes out as Technas reads it", () => {
  const reply = Reply.report("kente", { name: "Akossiwa KPODAR", big: "B1", language: "Anglais",
    questions: [new ReportQuestion(1, "Écoute", true, 41.6), new ReportQuestion(2, "Grammaire", false)],
    totalSeconds: 120, on: "2026-12-21", uiLanguage: "fr", fileName: "niveau.pdf" });
  const [wire] = reply.toWire().actions;
  assert.equal(wire.type, "rapport");
  assert.equal(wire.style, "kente");
  assert.equal(wire.estime, true);
  assert.deepEqual(wire.questions, [[1, "Écoute", true, 42], [2, "Grammaire", false, null]]);
  assert.equal(wire.temps_total_s, 120);
  assert.equal(wire.verifiable, true);
  assert.equal(wire.fichier, "niveau.pdf");
  assert.equal(wire.langue_interface, "fr");
  assert.equal(wire.date, "2026-12-21");
  assert.ok(reply.reports[0] instanceof Report);
  assert.deepEqual(reply.texts, []);
});

test("a report keeps only what is given, and sums the measured times", () => {
  const report = new Report("noir", { name: "Awa", big: "A2", language: "Anglais", figures: [["Score", "14/20"]], on: new Date(2026, 11, 21),
    questions: [new ReportQuestion(1, "Écoute", true, 10.5), new ReportQuestion(2, "Lecture", true, 2)], estimate: false, verifiable: false });
  assert.deepEqual(report.toWire(), { type: "rapport", style: "noir", nom: "Awa", grand: "A2", langue: "Anglais",
    questions: [[1, "Écoute", true, 10], [2, "Lecture", true, 2]], temps_total_s: 12, estime: false, verifiable: false,
    chiffres: [["Score", "14/20"]], date: "2026-12-21" });
});

test("a report is a file: three at most in a reply", () => {
  const report = new Report("kente", { name: "Awa", big: "B1", language: "Anglais", questions: [new ReportQuestion(1, "Écoute", true)] });
  const three = Reply.image("https://exemple.com/a.png").document("https://exemple.com/b.pdf").report(report);
  assert.throws(() => three.image("https://exemple.com/c.png"), ReplyError);
  assert.equal(three.attachments.length, 2);
  assert.equal(three.reports.length, 1);
});

for (const [number, skill, correct, seconds] of [[0, "Écoute", true], [1, "", true], [1, "x".repeat(41), true], [1, "Écoute", "oui"],
  [1, "Écoute", true, -1], [1, "TOEIC", true], [1.5, "Écoute", true], [true, "Écoute", true]]) {
  test(`a wrong report line raises: ${JSON.stringify([number, skill.slice(0, 8), correct, seconds])}`, () => {
    assert.throws(() => new ReportQuestion(number, skill, correct, seconds), ReplyError);
  });
}

test("a report never says certified, and refuses what Technas would refuse", () => {
  const questions = [new ReportQuestion(1, "Écoute", true)];
  const base = { name: "Awa", big: "B1", language: "Anglais", questions };
  assert.throws(() => Reply.report("kente", { ...base, big: "B1 certifié" }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, detail: "Niveau DIPLÔMÉ" }), ReplyError);
  assert.throws(() => Reply.report("inconnu", base), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, questions: [] }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, uiLanguage: "ee" }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, fileName: "niveau.docx" }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, figures: [["a", "b"], ["c", "d"], ["e", "f"], ["g", "h"]] }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, totalSeconds: -1 }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, on: "2026-13-01" }), ReplyError);
  assert.throws(() => Reply.report("kente", { ...base, nope: 1 }), ReplyError);
  assert.deepEqual([...CARD_UI_LANGUAGES], ["fr", "en", "es", "de", "pt", "it"]);
});

// ── The test run joined to a report (the same wire as Python) ────────────────

const RUN = () => new TestRun({ mode: TestMode.WRITTEN, questions: 20, totalSeconds: 540.5,
  skills: [new SkillScore("Écoute", 7, 10), new SkillScore("Grammaire", 10, 10)], readReceipts: true });
const RUN_WIRE = { mode: "ecrit", questions: 20, temps_total_s: 540,
  competences: [["Écoute", 7, 10], ["Grammaire", 10, 10]], lecture: true };
const runReport = (extra = {}) => Reply.report("kente", { name: "Awa", big: "B1", language: "Anglais",
  questions: [new ReportQuestion(1, "Écoute", true, 12)], ...extra }).toWire().actions[0];

test("a report carries its test run, and says nothing of it without one", () => {
  assert.deepEqual(runReport({ run: RUN() }).deroule, RUN_WIRE);
  assert.equal("deroule" in runReport(), false);
  assert.equal("deroule" in runReport({ run: null }), false);
  assert.deepEqual(runReport({ run: new TestRun({ mode: "appel", questions: 1 }) }).deroule,
    { mode: "appel", questions: 1, temps_total_s: null, competences: [], lecture: null });
  assert.equal(runReport({ run: new TestRun({ mode: TestMode.LISTENING, questions: 3, totalSeconds: 41.5, readReceipts: false }) }).deroule.temps_total_s, 42);
  assert.equal(runReport({ run: new TestRun({ mode: TestMode.LISTENING, questions: 3, totalSeconds: 42.5 }) }).deroule.temps_total_s, 42);
  assert.deepEqual(Object.values(TestMode), ["ecrit", "appel", "oreille"]);
});

for (const [name, correct, asked] of [["", 1, 1], ["x".repeat(41), 1, 1], ["Écoute", -1, 1], ["Écoute", 3, 2], ["Écoute", 0, 0],
  ["Écoute", true, 1], ["Écoute", 1.5, 2], ["Niveau TOEIC", 1, 1], ["Diplôme", 1, 1]]) {
  test(`a wrong skill score raises: ${JSON.stringify([name.slice(0, 12), correct, asked])}`, () => {
    assert.throws(() => new SkillScore(name, correct, asked), ReplyError);
  });
}

for (const fields of [{ mode: "oral", questions: 1 }, { mode: TestMode.CALL, questions: 0 }, { mode: TestMode.CALL, questions: 201 },
  { mode: TestMode.CALL, questions: true }, { mode: TestMode.CALL, questions: 2.5 }, { mode: TestMode.CALL, questions: 1, totalSeconds: -1 },
  { mode: TestMode.CALL, questions: 1, totalSeconds: "9" }, { mode: TestMode.CALL, questions: 1, skills: [["Écoute", 1, 1]] },
  { mode: TestMode.CALL, questions: 1, skills: Array.from({ length: 9 }, (_, i) => new SkillScore(`S${i}`, 1, 1)) },
  { mode: TestMode.CALL, questions: 1, readReceipts: "oui" }, { mode: TestMode.CALL, questions: 1, total_seconds: 9 }]) {
  test(`a wrong test run raises: ${JSON.stringify(fields).slice(0, 80)}`, () => {
    assert.throws(() => new TestRun(fields), ReplyError);
  });
}

test("a run is a TestRun object", () => {
  assert.throws(() => runReport({ run: RUN_WIRE }), ReplyError);
  assert.throws(() => new TestRun("ecrit"), ReplyError);
});

test("a report line carries its topic only when given", () => {
  assert.deepEqual(new ReportQuestion(3, "Lecture", true, 12, { topic: "Logement" }).toWire(), [3, "Lecture", true, 12, "Logement"]);
  assert.deepEqual(new ReportQuestion(3, "Lecture", true).toWire(), [3, "Lecture", true, null]);
  for (const topic of ["", "x".repeat(41), "certifié"]) {
    assert.throws(() => new ReportQuestion(1, "Lecture", true, null, { topic }), ReplyError);
  }
});
