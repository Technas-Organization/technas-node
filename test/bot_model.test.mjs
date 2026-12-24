// 0.58.0: the AI model of a whole bot, `new Bot(name, { model })`, or of one call. No test reaches a real network.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Bot, BotError, Model, Setting, SettingError } from "../src/bot.mjs";
import { createTechnas, Model as SdkModel } from "../src/index.js";

const EVENT = { type: "whatsapp.message", from: "22890000000", text: "Bonjour", id: "wamid.1" };
const RAW = { secrets: { TECHNAS_SECRET: "tps_test_pk_x.whsec_y" }, function: "conseil" };
const CHOICE = new Setting("modele", { default: Model.FAST, choices: [Model.FAST, Model.CLAUDE_SONNET_4_6] });

// The model of each request that leaves, with the real SDK in front of a fake network.
async function sentBy(play, status = 200, body = { id: "c", choices: [{ message: { content: "Oui" } }], credits_charged: 1 }) {
  const seen = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    seen.push(JSON.parse(init.body).model);
    return new Response(JSON.stringify(body), { status });
  };
  try { await play(); } finally { globalThis.fetch = real; }
  return seen;
}

function botWith(options = {}) {
  const bot = new Bot("conseil", { sdk: true, ...options });
  bot.onMessage(async (message, ctx) => {
    const messages = [{ role: "user", content: message.text }];
    await ctx.technas.llm.chat({ messages });
    await ctx.technas.llm.chat({ messages, model: Model.EXPERT });
    return String(ctx.model);
  });
  return bot;
}

test("the two modules name the same models", () => assert.deepEqual({ ...Model }, { ...SdkModel }));

test("the model of the bot is the one of its calls, and a call wins", async () => {
  const seen = await sentBy(() => botWith({ model: Model.CLAUDE_SONNET_4_6 }).handle(EVENT, RAW));
  assert.deepEqual(seen, ["technas/claude-sonnet-4-6", "technas-expert"]);
});

test("without a model nothing changes", async () => {
  const bot = botWith();
  assert.deepEqual(await sentBy(() => bot.handle(EVENT, RAW)), [undefined, "technas-expert"]);
  assert.equal(bot.model, null);
  assert.ok(!("reglages" in bot.manifest()));
});

test("the owner changes the model without deploying", async () => {
  const bot = botWith({ model: CHOICE });
  assert.deepEqual(bot.manifest().reglages, [CHOICE.toWire()]);
  assert.deepEqual(bot.settings, [CHOICE]);
  const seen = await sentBy(async () => {
    await bot.handle(EVENT, RAW);
    await bot.handle({ ...EVENT, settings: { modele: Model.CLAUDE_SONNET_4_6 } }, RAW);
    await bot.handle({ ...EVENT, settings: { modele: "gone" } }, RAW);        // a value the bot no longer allows: the default
  });
  assert.deepEqual(seen.filter((_, i) => i % 2 === 0), ["technas-fast", "technas/claude-sonnet-4-6", "technas-fast"]);
});

test("the same setting may also be declared, and a trial reads it", async () => {
  const bot = botWith({ model: CHOICE, settings: [CHOICE] });
  assert.equal(bot.settings.length, 1);
  const technas = { llm: { chat: async () => null } };
  const turn = await bot.testMessage("Bonjour", { technas, settings: { modele: Model.CLAUDE_SONNET_4_6 } });
  assert.deepEqual([...turn.reply.texts], ["technas/claude-sonnet-4-6"]);
});

test("a wrong model is refused when the bot is built", () => {
  assert.throws(() => new Bot("conseil", { model: Model.FAST }), (e) => e instanceof BotError && /sdk: true/.test(e.message));
  for (const model of ["", 4]) assert.throws(() => new Bot("conseil", { sdk: true, model }), /Model.CLAUDE_SONNET_4_6/);
  assert.throws(() => new Bot("conseil", { sdk: true, model: new Setting("modele", { default: 3 }) }), SettingError);
  assert.throws(() => new Bot("conseil", { sdk: true, model: CHOICE, settings: [new Setting("modele", { default: "x" })] }), /named/);
});

test("a client has a default model; an exact model that does not answer is said, never replaced", async () => {
  const messages = [{ role: "user", content: "Bonjour" }];
  const t = createTechnas({ secret: RAW.secrets.TECHNAS_SECRET, model: Model.CLAUDE_SONNET_4_6 });
  assert.deepEqual(await sentBy(async () => {
    await t.llm.chat({ messages });
    await t.llm.chat({ messages, model: Model.FAST });
  }), ["technas/claude-sonnet-4-6", "technas-fast"]);
  await sentBy(() => assert.rejects(t.llm.chat({ messages }), (e) => e.code === "model_unavailable" && e.status === 503), 503,
    { code: "model_unavailable", message: "technas/claude-sonnet-4-6 is not answering right now" });
  assert.throws(() => createTechnas({ secret: RAW.secrets.TECHNAS_SECRET, model: "" }).llm, /model/);
});
