// 0.17.0: `Say.play(url)` plays a recording AS IT IS in a call, without the voice model. `Say.play(url)` alone is a
// turn without any AI; `new Say("Question 3.").play(url)` says the sentence, then plays the file. Same contract as
// technas-python 0.17.0. No network.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Bot, LIMITS, Say } from "../src/bot.mjs";
import { responseDefects } from "../src/functions.js";

const URL = "https://minio.example/technas-bot-prive/anglais/audio/q3.mp3?X-Amz-Signature=abc";

test("only a file is a turn without a sentence", () => {
  const say = Say.play(URL);
  assert.equal(say.sentence, "");
  assert.deepEqual(say.toWire(), { dire: "", jouer: [{ url: URL }] });
  assert.deepEqual(responseDefects("call.keys", say.toWire()), []);
  assert.deepEqual(responseDefects("call.start", say.toWire()), []);
});

test("the sentence, then the file, then the after sentence; files survive hangup", () => {
  const say = new Say("Question 3.").play(URL, "Tapez 1, 2, 3 ou 4.").text("La question 3.");
  assert.deepEqual(say.toWire(), { dire: "Question 3.", actions: [{ type: "texte", texte: "La question 3." }],
    jouer: [{ url: URL, apres: "Tapez 1, 2, 3 ou 4." }] });
  const wire = Say.play(URL).play(URL).hangup().toWire();
  assert.equal(wire.fin, "raccrocher");
  assert.equal(wire.jouer.length, 2);
  assert.deepEqual(responseDefects("call.speech", wire), []);
});

test("https only, three files at most, nothing after hangup, and a clear error", () => {
  for (const url of ["http://example.com/a.mp3", "q3.mp3", "https://x/a b.mp3", `https://x/${"a".repeat(LIMITS.playUrlLength)}`, 3]) {
    assert.throws(() => Say.play(url), /Say\.play/);
  }
  let say = Say.play(URL);
  for (let i = 1; i < LIMITS.plays; i += 1) say = say.play(URL);
  assert.throws(() => say.play(URL), /3 files at most/);
  assert.throws(() => new Say("Au revoir.").hangup().play(URL), /Nothing comes after/);
  assert.throws(() => Say.play(URL, "  "), /after/);
  assert.throws(() => new Say(""), /never silent/);
  assert.notDeepEqual(responseDefects("call.keys", { dire: "", jouer: [{ url: "http://x/a.mp3" }] }), []);
  assert.notDeepEqual(responseDefects("call.keys", { dire: "" }), []);
});

test("a greeting and keys may be only files", async () => {
  const bot = new Bot("ecoute");
  bot.onCallStart(() => Say.play(URL));
  bot.onCallSpeech(() => new Say("Tapez 1, 2, 3 ou 4."));
  bot.onCallKeys((entry) => (entry.keys === "*" ? Say.play(URL) : new Say("Bonne réponse.").play(URL)));
  assert.deepEqual((await bot.testCallStart()).say.toWire(), { dire: "", jouer: [{ url: URL }] });
  assert.deepEqual((await bot.testCallKeys("*")).say.toWire(), { dire: "", jouer: [{ url: URL }] });
  assert.equal((await bot.testCallKeys("1")).say.sentence, "Bonne réponse.");
});
