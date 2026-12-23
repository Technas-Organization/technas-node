// Reply.card: a share card Technas draws from the words of the bot (the action `carte`).

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  Bot, Card, CARD_FAMILIES, CARD_PREMIUM_STYLES, cardModels, LIMITS, Reply, ReplyError, Say, SkillScore, TestMode, TestRun, bubblesSent,
} from "../src/bot.mjs";
import { responseDefects } from "../src/functions.js";
import { answered } from "../src/tui.js";

const FIELDS = { family: "niveau", name: "Akossiwa Mawuénam KPODAR", big: "B2", language: "Anglais" };
const RESULT = { family: "resultat", name: "Akossiwa KPODAR", big: "5/6", language: "Anglais", detail: "Quiz de grammaire du jour" };
const only = (reply) => reply.toWire().actions[0];

test("a card leaves as Technas reads it", () => {
  const reply = Reply.text("Bravo !").card("kente-vertical", { ...FIELDS, detail: "Intermédiaire avancé",
    figures: [["Écoute", "78 %"], ["Lecture", "71 %"]], on: "2026-12-17", caption: "Ton niveau estimé" });
  assert.deepEqual(reply.toWire(), { actions: [
    { type: "texte", texte: "Bravo !" },
    { type: "carte", modele: "kente-vertical", famille: "niveau", nom: "Akossiwa Mawuénam KPODAR", grand: "B2", langue: "Anglais",
      detail: "Intermédiaire avancé", chiffres: [["Écoute", "78 %"], ["Lecture", "71 %"]], date: "2026-12-17", legende: "Ton niveau estimé" }] });
  assert.deepEqual(reply.texts, ["Bravo !"]);
  assert.equal(reply.cards[0].big, "B2");
  assert.deepEqual([reply.attachments, reply.reports], [[], []]);
  assert.equal(only(Reply.card("wax-carre", { ...FIELDS, on: new Date(2026, 11, 7) })).date, "2026-12-07");
});

test("a card alone is a reply, given by its fields or as a Card", () => {
  const wire = { actions: [{ type: "carte", modele: "wax-carre", famille: "niveau", nom: FIELDS.name, grand: "B2", langue: "Anglais" }] };
  assert.deepEqual(Reply.card("wax-carre", FIELDS).toWire(), wire);
  assert.deepEqual(Reply.card(new Card("wax-carre", FIELDS)).toWire(), wire);
  assert.ok(Object.isFrozen(new Card("wax-carre", FIELDS)));
});

test("a verifiable card carries its language and the test run", () => {
  const run = new TestRun({ mode: TestMode.Written, questions: 20, totalSeconds: 540, skills: [new SkillScore("Écoute", 7, 10)], readReceipts: true });
  const wire = only(Reply.card("nuit-carre", { ...FIELDS, verifiable: true, uiLanguage: "en", run }));
  assert.equal(wire.verifiable, true);
  assert.equal(wire.langue_interface, "en");
  assert.deepEqual(wire.deroule, run.toWire());
  const bare = only(Reply.card("nuit-carre", FIELDS));
  assert.ok(!("verifiable" in bare) && !("langue_interface" in bare) && !("deroule" in bare));
});

test("the models: 26 styles in two formats", () => {
  assert.equal(cardModels().length, 52);
  for (const model of ["bleu-nuit-carre", "blanc-vertical", "kente-royal-carre", "or-vertical"]) assert.ok(cardModels().includes(model), model);
  assert.deepEqual([...CARD_PREMIUM_STYLES], ["or", "argent", "holo", "neon", "medaille", "trophee", "kente-royal", "aurore"]);
});

for (const change of [{ model: "kente" }, { model: "kente-paysage" }, { model: "tissu-vertical" }, { model: "kente-vertical-premium" }, { family: "diplome" },
  { name: "" }, { name: "x".repeat(121) }, { big: "" }, { big: "x".repeat(25) }, { language: "" }, { detail: "x".repeat(61) },
  { figures: Array(4).fill(["a", "1"]) }, { figures: [["a"]] }, { figures: [["", "1"]] }, { figures: [["a", "x".repeat(13)]] },
  { on: "17/12/2026" }, { on: "2026-02-31" }, { caption: "" }, { verifiable: "oui" }, { uiLanguage: "it-IT" }, { run: {} }, { titre: "B2" }]) {
  test(`a wrong card throws where it is written: ${JSON.stringify(change).slice(0, 50)}`, () => {
    const { model, ...fields } = { model: "kente-carre", ...FIELDS, ...change };
    assert.throws(() => Reply.card(model, fields), ReplyError);
  });
}

test("a card without its fields, or with raw JSON, says what to write", () => {
  assert.throws(() => Reply.card("kente-carre"), /Reply\.card\("kente-vertical", \{ family/);
  assert.throws(() => Reply.card({ type: "carte" }), /Unknown card model/);
});

test("cards count as files", () => {
  const reply = Reply.card("kente-carre", FIELDS).card("wax-carre", FIELDS).image("https://exemple.com/a.jpg");
  assert.equal(reply.cards.length, 2);
  assert.equal(LIMITS.attachments, 3);
  assert.throws(() => reply.card("or-carre", FIELDS), /cards/);
  assert.equal(bubblesSent(reply.toWire()), 3);
});

test("no card in a Say, nor after a call", async () => {
  assert.equal(typeof new Say("Bonjour").card, "undefined");
  const bot = new Bot("cartes_appel");
  bot.onCallSpeech(() => "Oui.");
  bot.onCallEnd(() => Reply.text("Merci").card("kente-carre", FIELDS));
  await assert.rejects(() => bot.testCallEnd({ reason: "hangup" }), /no card/);
});

test("a bot returns a card", async () => {
  const bot = new Bot("cartes_essai");
  bot.onMessage(() => Reply.text("Voici ta carte.").card("kente-royal-vertical", FIELDS));
  const turn = await bot.testMessage("carte");
  assert.equal(turn.reply.cards[0].model, "kente-royal-vertical");
  assert.equal(turn.wire.actions[1].type, "carte");
});

test("a local run accepts a card and draws what it will say", () => {
  const response = Reply.card("kente-vertical", { ...FIELDS, caption: "Ton niveau" }).toWire();
  assert.deepEqual(responseDefects("whatsapp.message", response), []);
  assert.deepEqual(responseDefects("whatsapp.message", { actions: [{ type: "carte" }] }).length, 1);
  assert.equal(responseDefects("whatsapp.message", { actions: Array(4).fill(response.actions[0]) }).length, 1);
  assert.deepEqual(responseDefects("call.end", response).length, 1);
  const lines = answered(response, undefined, { type: "whatsapp.message" }).join("\n");
  assert.match(lines, /Ton niveau/);
  assert.match(lines, /card kente-vertical · niveau · B2 · Akossiwa Mawuénam KPODAR/);
});

test("a result card has its own title, foot and line", () => {
  assert.ok(CARD_FAMILIES.includes("resultat"));
  const wire = only(Reply.card("blanc-carre", { ...RESULT, overline: "SÉANCE DU JOUR", footer: "résultat d'entraînement", note: "Questions de niveau A2 à B1" }));
  assert.deepEqual([wire.famille, wire.surtitre, wire.mention, wire.note], ["resultat", "SÉANCE DU JOUR", "résultat d'entraînement", "Questions de niveau A2 à B1"]);
});

test("the foot: left out, empty, or a text", () => {
  const bare = only(Reply.card("blanc-carre", RESULT));
  for (const key of ["surtitre", "mention", "note"]) assert.ok(!(key in bare), key);
  assert.equal(only(Reply.card("blanc-carre", { ...RESULT, footer: "" })).mention, "");
  assert.equal(Reply.card("blanc-carre", { ...RESULT, footer: "x".repeat(40) }).cards[0].footer, "x".repeat(40));
});

test("a wrong result field throws", () => {
  for (const change of [{ overline: "" }, { overline: "x".repeat(31) }, { overline: 3 }, { footer: "x".repeat(41) }, { footer: 0 },
    { note: "" }, { note: "x".repeat(61) }, { note: ["a"] }]) {
    assert.throws(() => Reply.card("blanc-carre", { ...RESULT, ...change }), ReplyError, JSON.stringify(change));
  }
});

test("overline, footer and note go with a result only: a level card never loses « niveau estimé »", () => {
  for (const family of CARD_FAMILIES.filter((one) => one !== "resultat")) {
    for (const change of [{ overline: "MON QUIZ" }, { footer: "" }, { footer: "quiz" }, { note: "En 4 min" }]) {
      assert.throws(() => Reply.card("kente-vertical", { ...FIELDS, family, ...change }), /resultat/, `${family} ${JSON.stringify(change)}`);
    }
  }
});

test("a forbidden word throws in every text of a card", () => {
  for (const field of ["name", "big", "language", "detail", "caption", "overline", "footer", "note", "figures"]) {
    for (const word of ["Certifié", "CERTIFICAT", "diplôme", "DIPLOMÉ", "toeic", "Score TOEIC"]) {
      const fields = { ...RESULT, [field]: field === "figures" ? [[word, "1"]] : word };
      assert.throws(() => Reply.card("blanc-vertical", fields), /TOEIC/, `${field}: ${word}`);
    }
  }
  assert.equal(Reply.card("blanc-vertical", { ...RESULT, note: "Questions de niveau A2 à B1" }).cards.length, 1);
});
