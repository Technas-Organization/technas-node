// The tests of the bot, on this machine: no network, no key, nothing sent.   node --test
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { bot } from "./bot.mjs";

// The bot calls an API: the tests answer in its place.
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const api = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };

test("a greeting is answered with one text", async () => {
  const { reply } = await bot.testMessage("Bonjour", { name: "Awa" });
  assert.equal(reply.texts.length, 1);
  assert.ok(reply.texts[0].startsWith("Bonjour Awa"));
});

test("a conversation in two turns, then a button", async () => {
  let turn = await bot.testMessage("livraison");
  assert.deepEqual(turn.state, { step: "waiting_number" });

  turn = await bot.testMessage("42", { state: turn.state });            // the memory of the first turn
  assert.deepEqual(turn.reply.options.map((choice) => choice.id), ["oui", "non"]);
  assert.deepEqual(turn.state, { step: "waiting_confirmation", order: "42" });

  turn = await bot.testMessage("Oui, livrez-moi", { choice: "oui", state: turn.state });
  assert.equal(turn.reply.texts[0], "C'est noté : la commande 42 part en livraison.");
  assert.deepEqual(turn.state, {});                                     // forgotten
});

test("the opening hours follow the local time", async () => {
  const noon = await bot.testMessage("horaires", { now: new Date("2026-12-14T12:00:00Z") });   // a Monday, noon in Lomé
  assert.ok(noon.reply.texts[0].endsWith("La boutique est ouverte."));
  const night = await bot.testMessage("horaires", { now: new Date("2026-12-14T23:00:00Z") });
  assert.ok(night.reply.texts[0].endsWith("La boutique est fermée."));
  assert.equal(night.reply.texts.length, 2);
});

test("an order number is read at the API, and a link follows", async () => {
  api(200, { etat: "expédiée" });
  const { reply } = await bot.testMessage("42", { secrets: { CLE_API: "test" } });
  assert.equal(reply.texts[0], "Commande 42 : expédiée.");
  assert.equal(reply.links[0].url, "https://example.com/c/42");
});

test("when the API fails, or the secret is missing, the person is handed to the team", async () => {
  api(500, {});
  assert.ok((await bot.testMessage("42", { secrets: { CLE_API: "test" } })).reply.handsOff);
  assert.ok((await bot.testMessage("42")).reply.handsOff);              // no secret: MissingSecret, caught by the bot
});

test("the Technas SDK inside the bot: a payment link, and an answer of the AI", async () => {
  // A fake client stands for ctx.technas: nothing is called, nothing is charged.
  const asked = [];
  const technas = {
    pay: { payments: { create: async (input) => { asked.push(input); return { checkoutUrl: "https://pay.example.com/p/1" }; } } },
    llm: { chat: async ({ messages }) => ({ content: `Réponse à : ${messages.at(-1).content}` }) },
  };
  const paid = await bot.testMessage("payer", { technas, name: "Awa" });
  assert.equal(paid.reply.links[0].url, "https://pay.example.com/p/1");
  assert.deepEqual([asked[0].amount, asked[0].customer.name, asked[0].customer.phone], [5000, "Awa", "+22890000000"]);

  const answered = await bot.testMessage("question Livrez-vous à Kpalimé ?", { technas });
  assert.deepEqual(answered.reply.texts, ["Réponse à : Livrez-vous à Kpalimé ?"]);
});

test("« conseiller » hands over", async () => {
  assert.ok((await bot.testMessage("conseiller")).reply.handsOff);
});

test("the tools", async () => {
  api(200, { etat: "expédiée" });
  const state = await bot.testTool("etat_commande", { numero: "42" }, { secrets: { CLE_API: "test" } });
  assert.deepEqual(state.content, { numero: "42", etat: "expédiée" });
  assert.equal(state.links.length, 1);

  const fees = await bot.testTool("frais_livraison", { ville: "Lomé", express: true, colis: 2 });
  assert.deepEqual(fees.content, { ville: "Lomé", frais: 4000, devise: "XOF" });
  await assert.rejects(bot.testTool("frais_livraison", {}), /`ville` is required/);
});

test("a voice call: the greeting, a turn with a link sent on WhatsApp, a handoff, a hangup", async () => {
  const start = await bot.testCallStart();
  assert.ok(start.say.sentence.startsWith("Bonjour"));

  const turn = await bot.testCallSpeech("Où est la commande 42 ?", { state: start.state });
  assert.ok(turn.say.sentence.includes("La commande 42"));
  assert.equal(turn.say.ending, null);                                  // the call goes on
  assert.equal(turn.say.links[0].url, "https://example.com/c/42");      // sent on WhatsApp during the call
  assert.deepEqual(turn.state, { order: "42" });                        // the same memory as written messages

  assert.ok((await bot.testCallSpeech("Je veux un conseiller")).say.handsOff);
  assert.ok((await bot.testCallSpeech("Merci, au revoir")).say.hangsUp);
  assert.equal((await bot.testCallSpeech("euh")).say.actions.length, 0);    // never silent: a sentence all the same
});

test("after the call: a message, a word about the silence, or nothing", async () => {
  const ended = await bot.testCallEnd({ reason: "hangup", duration: 95, turns: 6, state: { order: "42" } });
  assert.deepEqual(ended.reply.texts, ["Merci pour votre appel (95 s). Votre commande 42 est suivie ici."]);
  const silent = await bot.testCallEnd({ reason: "silence", duration: 30 });
  assert.ok(silent.reply.texts[0].startsWith("Nous ne vous avons pas entendu"));
  assert.equal((await bot.testCallEnd({ reason: "handoff", turns: 2 })).reply, null);
});

test("around the Technas AI: answer before it, guard a tool, sign its answer, take over", async () => {
  const before = await bot.testBeforeReply("Horaires");
  assert.deepEqual(before.reply.texts, ["Nous ouvrons du lundi au samedi, de 8 h à 18 h."]);
  assert.ok((await bot.testBeforeReply("Où est ma commande ?")).passed);        // the AI answers

  const denied = await bot.testToolCall("frais_livraison", { ville: "Lomé", colis: 12 });
  assert.deepEqual([denied.decision, denied.reason], ["deny", "Au-delà de 10 colis, un conseiller établit le devis."]);
  const replaced = await bot.testToolCall("etat_commande", { numero: "42", detail: "complet" });
  assert.deepEqual([replaced.decision, replaced.arguments], ["replace", { numero: "42", detail: "court" }]);
  assert.ok((await bot.testToolCall("frais_livraison", { ville: "Lomé" })).passed);

  const signed = await bot.testAfterReply("Elle part demain.", { question: "Où est ma commande ?", tools: ["etat_commande"] });
  assert.ok(signed.reply.texts[0].startsWith("Elle part demain.") && signed.reply.texts[0].includes("conseiller"));
  assert.ok((await bot.testAfterReply("Bonjour !")).passed);                    // unchanged

  assert.ok((await bot.testUnknown("Vous livrez sur Mars ?")).reply.handsOff);
  assert.ok((await bot.testUnknown("Bonjour", { reason: "no_credits" })).passed);   // the handoff of Technas is sent
});

test("what Technas receives: the events of the handlers, and the instructions", () => {
  const manifest = bot.manifest();
  for (const event of ["call.start", "call.speech", "call.end", "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown"]) {
    assert.ok(manifest.evenements.includes(event), event);
  }
  assert.ok(bot.hasInstructions);
});
