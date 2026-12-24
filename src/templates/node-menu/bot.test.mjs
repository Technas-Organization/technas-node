// The tests of the menu, on this machine: no network, no key, nothing sent.   node --test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { handle } from "./bot.mjs";

const { bot } = handle;
beforeEach(() => bot.testDb.clear());

/** The person writes « bonjour », then picks these buttons one after the other. */
async function choose(...titles) {
  let turn = await bot.testMessage("bonjour");
  for (const title of titles) turn = await bot.testMessage(title, { state: turn.state, after: turn });
  return turn.reply.texts.join("\n");
}

test("any message opens the menu", async () => {
  const text = await choose();
  assert.ok(text.includes("Bienvenue") && text.includes("Que souhaitez-vous ?"), text);
});

test("a choice gives its answer", async () => {
  assert.ok((await choose("Nos horaires")).includes("8 h"));
});

test("a choice opens another menu", async () => {
  assert.equal(await choose("Nos livraisons", "Hors de la ville"), "La livraison hors de la ville coûte 12 €.");
});

test("the number to call back is kept", async () => {
  await choose("Être rappelé");
  assert.equal(await bot.testDb.collection("rappels").count(), 1);
});
