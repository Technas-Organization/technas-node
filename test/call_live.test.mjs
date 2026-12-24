// say.live(...) and say.endLive() (0.28.0): the voice leads a part of a call on its own, in real time.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Bot, LIMITS, ReplyError, Say, t } from "../src/bot.mjs";

const INSTRUCTIONS = "You chat in English with a B1 learner about travel. Short sentences.";

const liveBot = (keys) => {
  const bot = new Bot("direct", { timeout: 5 });
  bot.tool("topics", { description: "The topics of conversation for a level.", params: { level: t.string("The level") } },
    () => ({ topics: ["travel"] }));
  bot.onCallStart(() => new Say("Bonjour, tape 3 pour discuter."));
  bot.onCallSpeech(() => new Say("Je t'écoute."));
  if (keys) bot.onCallKeys(keys);
  return bot;
};

test("live puts direct on the wire, with the instructions and the chosen tools", () => {
  const say = new Say("C'est parti.").live(INSTRUCTIONS, { tools: ["topics"] });
  assert.deepEqual(say.toWire(), { dire: "C'est parti.", direct: { consignes: INSTRUCTIONS, outils: ["topics"] } });
  assert.deepEqual(new Say("Go.").live(INSTRUCTIONS).toWire().direct, { consignes: INSTRUCTIONS });
  assert.equal(new Say("Bonjour.").toWire().direct, undefined);
  assert.equal(new Say("Bonjour.").direct, null);
});

test("endLive puts direct: false on the wire, and both survive the chain", () => {
  assert.deepEqual(new Say("Merci.").endLive().toWire(), { dire: "Merci.", direct: false });
  const wire = new Say("Go.").live(INSTRUCTIONS).text("Le thème : voyage.").play("https://x.example/a.mp3").toWire();
  assert.ok(wire.direct.consignes && wire.actions.length === 1 && wire.jouer.length === 1);
});

test("a live of the wrong shape is refused", () => {
  for (const make of [
    () => new Say("Go.").live(""),
    () => new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 14 }),
    () => new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 3601 }),
    () => new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 60.5 }),
    () => new Say("Go.").live(INSTRUCTIONS, { goodbye: "Au revoir." }),
    () => new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 60, goodbye: " " }),
    () => new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 60, goodbye: "x".repeat(601) }),
    () => new Say("Go.").live("x".repeat(LIMITS.liveInstructions + 1)),
    () => new Say("Go.").live(INSTRUCTIONS, { tools: "topics" }),
    () => new Say("Go.").live(INSTRUCTIONS, { tools: [3] }),
    () => new Say("Go.").live(INSTRUCTIONS, { tools: Array.from({ length: LIMITS.tools + 1 }, (u, i) => `t${i}`) }),
    () => new Say("Au revoir.").hangup().live(INSTRUCTIONS),
    () => new Say("Au revoir.").live(INSTRUCTIONS).hangup(),
    () => new Say("Au revoir.").endLive().handoff(),
  ]) assert.throws(make, ReplyError);
});

test("the keypad opens and closes the live part", async () => {
  const bot = liveBot((entry) => (entry.keys === "3"
    ? new Say("C'est parti.").live(INSTRUCTIONS, { tools: ["topics"] }) : new Say("Merci.").endLive()));
  const opened = await bot.testCallKeys("3");
  assert.equal(opened.say.direct.instructions, INSTRUCTIONS);
  const wire = await bot.handle({ type: "call.keys", keys: "3", end: "max", call: "c1", from: "1" }, {});
  assert.deepEqual(wire.direct, { consignes: INSTRUCTIONS, outils: ["topics"] });
  assert.equal((await bot.testCallKeys("*")).say.direct, false);
});

test("a tool the bot does not have is refused with its name", async () => {
  const bot = liveBot(() => new Say("Go.").live(INSTRUCTIONS, { tools: ["weakPoints"] }));
  await assert.rejects(bot.testCallKeys("3"), /weakPoints.*bot\.tool/);
});

test("live in the greeting is refused", async () => {
  const bot = new Bot("direct_debut", { timeout: 5 });
  bot.onCallStart(() => new Say("Bonjour.").live(INSTRUCTIONS));
  bot.onCallSpeech(() => new Say("Oui."));
  await assert.rejects(bot.testCallStart(), /onCallKeys/);
});

test("maxSeconds and goodbye travel with the live part, and nothing without them", () => {
  assert.deepEqual(new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 120, goodbye: "Ton temps est fini." }).toWire().direct,
    { consignes: INSTRUCTIONS, max_s: 120, fin_dite: "Ton temps est fini." });
  assert.deepEqual(new Say("Go.").live(INSTRUCTIONS, { maxSeconds: 15 }).toWire().direct, { consignes: INSTRUCTIONS, max_s: 15 });
});
