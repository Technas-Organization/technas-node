// Bubbles (0.29.0) : les textes d'une réponse dans leur propre bulle, ou dans la bulle des boutons qui suit.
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
