// The tests of the bot, on this machine: no network, no key, nothing sent.   node --test
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { Pick, Secret, Step, Tool, bot } from "./bot.mjs";
import { deliveryFees, isOpen } from "./boutique/livraison.mjs";

// The value a test gives to the secret of the bot: never a real one.
const SECRETS = { [Secret.OrdersApiKey]: "test" };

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
  assert.deepEqual(turn.state, { step: Step.WaitingNumber });

  turn = await bot.testMessage("42", { state: turn.state });            // the memory of the first turn
  assert.deepEqual(turn.reply.options.map((choice) => choice.id), [Pick.Yes, Pick.No]);
  assert.deepEqual(turn.state, { step: Step.WaitingConfirmation, order: "42" });

  turn = await bot.testMessage("Oui, livrez-moi", { choice: Pick.Yes, state: turn.state });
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
  const { reply } = await bot.testMessage("42", { secrets: SECRETS });
  assert.equal(reply.texts[0], "Commande 42 : expédiée.");
  assert.equal(reply.links[0].url, "https://example.com/c/42");
});

test("when the API fails, or the secret is missing, the person is handed to the team", async () => {
  api(500, {});
  assert.ok((await bot.testMessage("42", { secrets: SECRETS })).reply.handsOff);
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
  const state = await bot.testTool(Tool.OrderState, { numero: "42" }, { secrets: SECRETS });
  assert.deepEqual(state.content, { numero: "42", etat: "expédiée" });
  assert.equal(state.links.length, 1);

  const fees = await bot.testTool(Tool.DeliveryFees, { ville: "Lomé", express: true, colis: 2 });
  assert.deepEqual(fees.content, { ville: "Lomé", frais: 4000, devise: "XOF" });
  await assert.rejects(bot.testTool(Tool.DeliveryFees, {}), /`ville` is required/);
});

test("the second file of the bot is plain code, tested alone", () => {
  assert.equal(deliveryFees("Kpalimé").frais, 1000);
  assert.ok(isOpen({ weekday: 1, hour: 9 }) && !isOpen({ weekday: 7, hour: 9 }));
});
