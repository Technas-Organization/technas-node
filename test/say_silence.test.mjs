// Say.silence() and say.withoutVoiceLine(): a test on the keypad and aloud, without the voice model. And `usage`: what the
// voice of a call has used so far, in each event of the call.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Bot, CallUsage, ReplyError, Say } from "../src/bot.mjs";
import { responseDefects } from "../src/functions.js";
import { answered } from "../src/tui.js";

const AUDIO = "https://example.com/a.mp3";

function sample() {
  const bot = new Bot("essai_silence", { fallback: "Désolé." });
  bot.onCallStart(() => new Say("Bonjour, examen blanc.").withoutVoiceLine());
  bot.onCallSpeech((turn) => (turn.text === "ligne" ? new Say("Non.").withoutVoiceLine() : Say.silence()));
  bot.onCallKeys(() => Say.silence());
  return bot;
}

test("a silence says nothing, and may send written messages", () => {
  const silence = Say.silence();
  assert.ok(silence.silent && silence.sentence === "" && silence.wait === null);
  assert.deepEqual(silence.toWire(), { dire: "", silence: true });
  assert.deepEqual(Say.silence().text("Noté.").toWire(), { dire: "", silence: true, actions: [{ type: "texte", texte: "Noté." }] });
  assert.ok(!("silence" in new Say("Oui.").toWire()));
});

test("a silence carries no file, no ending and no live part", () => {
  for (const make of [() => Say.silence().play(AUDIO), () => Say.silence().hangup(), () => Say.silence().handoff(), () => Say.silence().live("You chat."),
    () => Say.silence().endLive(), () => new Say("Oui.").withoutVoiceLine().live("You chat."), () => new Say("Oui.").live("You chat.").withoutVoiceLine(),
    () => new Say(""), () => Say.silence(600), () => Say.silence({ attente: 600 })]) {
    assert.throws(make, ReplyError, String(make));
  }
});

test("wait: 1 to 900 whole seconds, kept with a message", () => {
  const silence = Say.silence({ wait: 600 }).text("Écris ta réponse ici.");
  assert.equal(silence.wait, 600);
  assert.deepEqual(silence.toWire(), { dire: "", silence: true, attente_s: 600, actions: [{ type: "texte", texte: "Écris ta réponse ici." }] });
  assert.equal(Say.silence({ wait: 600 }).withoutVoiceLine().wait, null);
  assert.equal(Say.silence({ wait: 900 }).wait, 900);
  for (const wait of [0, 901, true, 12.5, "600"]) assert.throws(() => Say.silence({ wait }), /1 to 900/, String(wait));
});

test("withoutVoiceLine stays along the chain", () => {
  const say = new Say("Bonjour, examen blanc.").withoutVoiceLine();
  assert.ok(say.noVoiceLine);
  assert.deepEqual(say.toWire(), { dire: "Bonjour, examen blanc.", sans_ligne: true });
  assert.equal(Say.play(AUDIO).withoutVoiceLine().toWire().sans_ligne, true);
  assert.equal(say.play(AUDIO).toWire().sans_ligne, true);
  assert.ok(!("sans_ligne" in new Say("Bonjour.").toWire()));
});

test("a call without the voice line, then silent turns", async () => {
  const bot = sample();
  assert.ok((await bot.testCallStart()).say.noVoiceLine);
  assert.ok((await bot.testCallSpeech("I think that")).say.silent);
  assert.ok((await bot.testCallKeys("5")).say.silent);
  assert.deepEqual(await bot.handle({ type: "call.speech", call: "c1", from: "22890000000", text: "I think" }, {}), { dire: "", silence: true });
});

test("withoutVoiceLine during the call, and a silence as a greeting, are refused", async () => {
  await assert.rejects(() => sample().testCallSpeech("ligne"), /onCallStart/);
  const bot = new Bot("essai_silence2");
  bot.onCallStart(() => Say.silence());
  bot.onCallSpeech(() => "Oui.");
  await assert.rejects(() => bot.testCallStart(), /greeting/);
});

test("a local run accepts these answers, and refuses what Technas refuses", () => {
  for (const [type, say] of [["call.start", new Say("Bonjour.").withoutVoiceLine()], ["call.speech", Say.silence()], ["call.keys", Say.silence({ wait: 600 }).text("Écris.")]]) {
    assert.deepEqual(responseDefects(type, say.toWire()), [], type);
  }
  for (const [type, wire] of [["call.start", { dire: "", silence: true }], ["call.speech", { dire: "" }], ["call.speech", { dire: "Oui.", silence: true }],
    ["call.speech", { dire: "", silence: true, fin: "raccrocher" }], ["call.speech", { dire: "Oui.", attente_s: 600 }], ["call.speech", { dire: "", silence: true, attente_s: 901 }],
    ["call.speech", { dire: "Oui.", sans_ligne: true }], ["call.start", { dire: "Bonjour.", sans_ligne: "oui" }]]) {
    assert.equal(responseDefects(type, wire).length, 1, JSON.stringify(wire));
  }
  assert.deepEqual(answered(Say.silence().toWire(), undefined, { type: "call.speech" }), []);
  assert.match(answered(Say.play(AUDIO, "Tapez 1.").toWire(), undefined, { type: "call.speech" }).join("\n"), /plays https:\/\/example\.com\/a\.mp3\n.*Tapez 1\./);
});

test("each event of a call says what the voice has used so far", async () => {
  const seen = [];
  const bot = new Bot("conso");
  bot.onCallSpeech((turn) => { seen.push(turn.usage); return "Oui."; });
  bot.onCallKeys((turn) => { seen.push(turn.usage); return "Oui."; });
  bot.onCallEnd((call) => { seen.push(call.usage); });
  const play = (usage) => Promise.all(["call.speech", "call.keys", "call.end"].map((type) => bot.handle({ type, call: "c1", from: "22890000000", text: "hi", keys: "3", end: "max", usage }, {})));
  await play({ jetons: { audio_out: 1500, text_in: 40, bad: -1, flag: true, half: 1.5 }, modele: "m" });
  await play({ tokens: { audio_out: 1500, text_in: 40 }, model: "m" });
  assert.equal(seen.length, 6);
  for (const usage of seen) {
    assert.ok(usage instanceof CallUsage);
    assert.deepEqual([{ ...usage.tokens }, usage.model, usage.total], [{ audio_out: 1500, text_in: 40 }, "m", 1540]);
  }
  for (const nothing of [null, undefined, {}, { jetons: {} }, { jetons: "x" }, "x"]) {
    seen.length = 0;
    await play(nothing);
    assert.deepEqual(seen, [null, null, null], JSON.stringify(nothing));
  }
});
