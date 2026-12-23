// ctx.preuves: a public page for a share card. Technas prepares two tokens in the event (`proofs.offers`) with the pages of
// this person (`proofs.mine`); the answer claims them (`preuves`) or takes pages down (`preuves_retirees`). No network.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Bot, Card, Context, LOCAL_PROOF_URL, ProofError, Proofs, Reply } from "../src/bot.mjs";

const CARD = new Card("wax-carre", { family: "niveau", name: "Akossiwa Mawuénam KPODAR", big: "B2", language: "Anglais", caption: "Ton niveau estimé" });
const RESULT = new Card("blanc-vertical", { family: "resultat", name: "Awa", big: "8/10", language: "Anglais", footer: "" });
const [A, B, MINE, THEIRS] = ["A", "B", "M", "T"].map((letter) => letter.repeat(22));
const PAGES = "https://bot.technas.fr/r/";
const OFFERED = { offers: [{ token: A, url: PAGES + A }, { token: B, url: PAGES + B }], mine: [MINE] };
const EVENT = { type: "whatsapp.message", text: "oui", from: "22890000001", id: "wamid.1", state: {}, proofs: OFFERED };

function sample() {
  const bot = new Bot("anglais");
  bot.onMessage((message, ctx) => {
    if (!ctx.preuves) return Reply.text("pas de page");
    if (message.text === "retire") return Reply.text(`${ctx.preuves.retirer(MINE)} ${ctx.preuves.retirer(THEIRS)}`);
    return Reply.text(ctx.preuves.publier(CARD, { consentement: true }));
  });
  return bot;
}

test("publish gives back the offered address at once, and the answer claims it", async () => {
  const wire = await sample().handle(EVENT, {});
  assert.equal(wire.actions[0].texte, PAGES + A);
  // The first name only, no caption.
  assert.deepEqual(wire.preuves, [{ jeton: A, consentement: true,
    carte: { type: "carte", modele: "wax-carre", famille: "niveau", nom: "Akossiwa", grand: "B2", langue: "Anglais" } }]);
  assert.ok(!("preuves_retirees" in wire));
});

test("null where Technas does not offer it", async () => {
  const { proofs, ...event } = EVENT;
  const wire = await sample().handle(event, {});
  assert.equal(wire.actions[0].texte, "pas de page");
  assert.ok(!("preuves" in wire));
  assert.equal(new Context().preuves, null);
  assert.ok(new Context({}, { proofs: OFFERED }).preuves instanceof Proofs);
  assert.deepEqual((await sample().testMessage("oui")).reply.texts, ["pas de page"]);
});

test("the consent is exactly true, or nothing is published", () => {
  const preuves = new Proofs(OFFERED);
  for (const consentement of [null, undefined, false, "true", 1, "oui", [true]]) {
    assert.throws(() => preuves.publier(CARD, { consentement }), (error) => error instanceof ProofError && error.code === "invalid_proof" && /consentement: true/.test(error.message));
  }
  assert.throws(() => preuves.publier(CARD), ProofError);
  assert.throws(() => preuves.publier(CARD, true), ProofError);
  assert.deepEqual(preuves.toWire(), {});
  assert.deepEqual(preuves.mine, [MINE]);
});

test("level and result cards only, two per answer", () => {
  const preuves = new Proofs(OFFERED);
  const yes = { consentement: true };
  assert.throws(() => preuves.publier(new Card("wax-carre", { family: "serie", name: "Awa", big: "30", language: "Anglais" }), yes), /niveau or resultat/);
  assert.throws(() => preuves.publier({ type: "carte" }, yes), /new Card/);
  assert.deepEqual([preuves.publier(CARD, yes), preuves.publier(RESULT, yes)], [PAGES + A, PAGES + B]);
  assert.throws(() => preuves.publier(CARD, yes), /2 pages/);
  assert.equal(preuves.toWire().preuves[1].carte.mention, "");
});

test("withdraw: true for their page, false for someone else's or an unknown one", async () => {
  const wire = await sample().handle({ ...EVENT, text: "retire" }, {});
  assert.equal(wire.actions[0].texte, "true false");
  assert.deepEqual(wire.preuves_retirees, [MINE]);
  assert.ok(!("preuves" in wire));
  const preuves = new Proofs(OFFERED);
  assert.equal(preuves.retirer(PAGES + MINE + "/"), true);     // the whole address works
  assert.equal(preuves.retirer(MINE), true);                   // already asked: still true, once
  assert.deepEqual(preuves.toWire(), { preuves_retirees: [MINE] });
  assert.deepEqual([preuves.retirer("pas un jeton"), preuves.retirer(null)], [false, false]);
});

test("what this answer published and withdrew never goes out", () => {
  const preuves = new Proofs(OFFERED);
  assert.equal(preuves.retirer(preuves.publier(CARD, { consentement: true })), true);
  assert.deepEqual(preuves.toWire(), {});
  assert.deepEqual(preuves.mine, [MINE]);
});

test("a local test offers pages and reads the claim", async () => {
  const turn = await sample().testMessage("oui", { proofs: true });
  assert.ok(turn.reply.texts[0].startsWith(LOCAL_PROOF_URL));
  assert.match(turn.wire.preuves[0].jeton, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(turn.wire.preuves[0].carte.nom, "Akossiwa");
  const withdrawn = await sample().testMessage("retire", { proofs: [MINE] });
  assert.deepEqual(withdrawn.reply.texts, ["true false"]);
  assert.deepEqual(withdrawn.wire.preuves_retirees, [MINE]);
  await assert.rejects(() => sample().testMessage("oui", { proofs: "oui" }), /proofs/);
});
