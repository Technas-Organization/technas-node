// Bubbles (0.29.0, PER_TEXT en 0.68.0) : les textes d'une réponse en une bulle, dans la bulle des boutons qui suit, ou une bulle par texte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, Bubbles, BotError, MAX_JOINED_BODY, Reply, ReplyError, bubblesSent } from "../src/bot.mjs";

const question = () => Reply.text("Bravo, c'était juste.").choices("Question 2 : Which word fits?", { a: "A", b: "B" });

function bot(options = {}) {
  const b = new Bot("essai_bulles", { fallback: "Désolé.", ...options });
  b.onMessage((message, ctx) => {
    if (message.text === "run") ctx.bubbles = Bubbles.SEPARATE;
    if (message.text === "reply") return question().withBubbles(Bubbles.JOINED);
    if (message.text === "jointes" || message.text === "separees") ctx.bubbles = message.text;
    return question();
  });
  return b;
}

test("sans réglage, rien ne change", async () => {
  const turn = await bot().testMessage("x");
  assert.equal("bulles" in turn.wire, false);
  assert.equal(turn.bubblesSent, 2);
});

test("le bot choisit pour toutes ses réponses", async () => {
  const turn = await bot({ bubbles: Bubbles.JOINED }).testMessage("x");
  assert.equal(turn.wire.bulles, "jointes");
  assert.equal(bubblesSent(turn.wire), 1);
});

test("le tour l'emporte sur le bot, la réponse sur le tour", async () => {
  assert.equal((await bot({ bubbles: Bubbles.JOINED }).testMessage("run")).wire.bulles, "separees");
  assert.equal((await bot({ bubbles: Bubbles.SEPARATE }).testMessage("reply")).wire.bulles, "jointes");
  assert.equal(bubblesSent((await bot().testMessage("jointes")).wire), 1);
});

test("withBubbles suit la chaîne", () => {
  const r = Reply.text("a").withBubbles(Bubbles.JOINED).text("b").choices("q ?", { a: "A" });
  assert.equal(r.bubbles, Bubbles.JOINED);
  assert.equal(r.toWire().bulles, "jointes");
});

test("une valeur inconnue est refusée avec quoi écrire", () => {
  assert.throws(() => Reply.text("a").withBubbles("une"), (e) => e instanceof ReplyError && /Bubbles\.JOINED/.test(e.message));
  assert.throws(() => new Bot("essai_bulles", { bubbles: "une" }), (e) => e instanceof BotError && /Bubbles\.JOINED/.test(e.message));
});

test("le compte imite l'envoi", () => {
  const joint = { bulles: "jointes" };
  const t = (texte) => ({ type: "texte", texte });
  const choix = { type: "choix", texte: "q", options: [{ id: "a", titre: "A" }] };
  assert.equal(bubblesSent({ actions: [t("a"), t("b")] }), 1);
  assert.equal(bubblesSent({ actions: [t("a"), { type: "lien", texte: "P", bouton: "P", url: "https://x" }], ...joint }), 1);
  assert.equal(bubblesSent({ actions: [t("a"), { type: "media", genre: "image", url: "https://x" }, choix], ...joint }), 2);
  assert.equal(bubblesSent({ actions: [t("a"), { type: "media", genre: "audio", url: "https://x" }, choix], ...joint }), 3);
  assert.equal(bubblesSent({ actions: [t("a"), { type: "media", genre: "image", url: "https://x", legende: "IA" }, choix], ...joint }), 3);
  assert.equal(bubblesSent({ actions: [t("x".repeat(MAX_JOINED_BODY)), choix], ...joint }), 2);
  assert.equal(bubblesSent({ actions: [t("a"), { type: "humain", texte: "b" }] }), 1);
  assert.equal(bubblesSent({ actions: [] }), 0);
});

// ---- Bubbles.PER_TEXT (0.68.0) : une bulle par texte, demandée explicitement ----

const twoTexts = () => Reply.text("Bravo, c'était juste.").text("Question 2 : Which word fits?");

test("PER_TEXT : la constante et sa valeur de fil exacte", () => {
  assert.equal(Bubbles.PER_TEXT, "par_texte");
  assert.equal(Bubbles.PerText, Bubbles.PER_TEXT);
  assert.deepEqual(Object.values(Bubbles), ["separees", "jointes", "par_texte"]);
});

test("PER_TEXT est accepté pour le bot, pour un tour et pour une réponse, et part tel quel sur le fil", async () => {
  const b = new Bot("essai_bulles", { fallback: "Désolé.", bubbles: Bubbles.PER_TEXT });
  assert.equal(b.bubbles, Bubbles.PER_TEXT);
  b.onMessage(() => twoTexts());
  const forBot = await b.testMessage("x");
  assert.equal(forBot.wire.bulles, "par_texte");
  assert.equal(forBot.bubblesSent, 2);

  const run = new Bot("essai_bulles", { fallback: "Désolé." });
  run.onMessage((message, ctx) => {
    if (message.text === "tour") ctx.bubbles = Bubbles.PER_TEXT;
    return twoTexts();
  });
  const forRun = await run.testMessage("tour");
  assert.equal(forRun.wire.bulles, "par_texte");
  assert.equal(forRun.bubblesSent, 2);
  const untouched = await run.testMessage("x");
  assert.equal("bulles" in untouched.wire, false, "sans demande, rien sur le fil");
  assert.equal(untouched.bubblesSent, 1, "sans demande, tous les textes en une bulle");

  const reply = twoTexts().withBubbles(Bubbles.PER_TEXT);
  assert.equal(reply.bubbles, Bubbles.PER_TEXT);
  assert.equal(reply.toWire().bulles, "par_texte");
  assert.deepEqual(reply.toWire().actions.map((a) => a.texte), ["Bravo, c'était juste.", "Question 2 : Which word fits?"], "dans l'ordre écrit");
});

test("PER_TEXT : la réponse l'emporte sur le tour, le tour sur le bot", async () => {
  const b = new Bot("essai_bulles", { fallback: "Désolé.", bubbles: Bubbles.JOINED });
  b.onMessage((message, ctx) => {
    if (message.text === "tour") ctx.bubbles = Bubbles.PER_TEXT;
    if (message.text === "reponse") { ctx.bubbles = Bubbles.SEPARATE; return twoTexts().withBubbles(Bubbles.PER_TEXT); }
    return twoTexts();
  });
  assert.equal((await b.testMessage("x")).wire.bulles, "jointes");
  assert.equal((await b.testMessage("tour")).wire.bulles, "par_texte");
  assert.equal((await b.testMessage("reponse")).wire.bulles, "par_texte");
});

test("le compte des bulles avec par_texte : une par texte, plus une par autre action ; un passage à l'équipe reste une bulle", () => {
  const perText = { bulles: "par_texte" };
  const t = (texte) => ({ type: "texte", texte });
  const choix = { type: "choix", texte: "Q ?", choix: [{ id: "a", titre: "A" }] };
  const lien = { type: "lien", texte: "P", bouton: "P", url: "https://x" };
  const image = { type: "media", genre: "image", url: "https://x" };
  assert.equal(bubblesSent({ actions: [t("a"), t("b")], ...perText }), 2);
  assert.equal(bubblesSent({ actions: [t("a"), t("b"), t("c")], ...perText }), 3);
  assert.equal(bubblesSent({ actions: [t("a"), t("b"), lien, choix], ...perText }), 4);
  assert.equal(bubblesSent({ actions: [t("a"), image, choix], ...perText }), 3, "rien n'est joint à la bulle suivante");
  assert.equal(bubblesSent({ actions: [t("a")], ...perText }), 1);
  assert.equal(bubblesSent({ actions: [choix], ...perText }), 1);
  assert.equal(bubblesSent({ actions: [], ...perText }), 0);
  assert.equal(bubblesSent({ actions: [t("a"), t("b"), { type: "humain", texte: "c" }], ...perText }), 1);
  // Les autres valeurs ne bougent pas.
  assert.equal(bubblesSent({ actions: [t("a"), t("b")] }), 1);
  assert.equal(bubblesSent({ actions: [t("a"), t("b")], bulles: "separees" }), 1);
  assert.equal(bubblesSent({ actions: [t("a"), t("b"), choix], bulles: "jointes" }), 1);
  assert.equal(bubblesSent({ actions: [t("a"), t("b"), choix], bulles: "separees" }), 2);
});

test("une valeur inconnue est refusée aux trois niveaux, avec la phrase qui nomme les trois constantes", async () => {
  const said = (where) => `${where}: Bubbles.SEPARATE (the texts together in one bubble), Bubbles.JOINED (the texts inside the next bubble) `
    + 'or Bubbles.PER_TEXT (one bubble per text, each one billed), received "par_text".';
  assert.throws(() => Reply.text("a").withBubbles("par_text"), (e) => e instanceof ReplyError && e.message === said("reply.withBubbles(...)"));
  assert.throws(() => new Bot("essai_bulles", { bubbles: "par_text" }),
    (e) => e instanceof BotError && e.code === "invalid_bot" && e.message === said("new Bot(name, { bubbles })"));
  const seen = [];
  const b = new Bot("essai_bulles", { fallback: "Désolé." });
  b.onMessage((message, ctx) => {
    try { ctx.bubbles = "par_text"; } catch (e) { seen.push(e); }
    return Reply.text("a");
  });
  await b.testMessage("x");
  assert.ok(seen.length === 1 && seen[0] instanceof ReplyError && seen[0].message === said("ctx.bubbles"), seen[0]?.message);
});

test("la documentation ne dit plus que chaque texte est un message à part", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const guide = JSON.stringify((await import("../src/guide.js")).GUIDE);
  for (const [name, text] of [["README.md", read("README.md")], ["README.fr.md", read("README.fr.md")], ["AGENTS.md", read("AGENTS.md")], ["llms.txt", read("llms.txt")],
    ["src/bot.d.mts", read("src/bot.d.mts")], ["src/templates/node-more/bot.mjs", read("src/templates/node-more/bot.mjs")], ["guide", guide]]) {
    assert.ok(!/SEPARATE (WhatsApp )?message|message WhatsApp (SÉPARÉ|séparé)|SECOND WhatsApp message|is another message|each in its own bubble \(`Separate`/.test(text), `${name} still says one message per text`);
    assert.ok(text.includes("Bubbles.PER_TEXT"), `${name} tells Bubbles.PER_TEXT`);
  }
  assert.ok(read("src/templates/node-more/bot.mjs").includes(".withBubbles(Bubbles.PER_TEXT)"), "the model asks for its two messages");
});
