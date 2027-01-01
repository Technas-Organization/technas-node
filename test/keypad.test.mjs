// bot.keypad and the sounds of a call: one key is the whole answer of a menu or a quiz (`clavier` in the manifest), the
// sound of a key, and a call without jingle nor waiting music (`sans_sons`).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Bot, BotError, Clavier, Keypad, KeySound, ReplyError, Say } from "../src/bot.mjs";
import { check, readManifest, responseDefects } from "../src/functions.js";

const AUDIO = "https://example.com/a.mp3";

function sample(greeting = new Say("Bonjour, c'est Dodokpo."), turn = new Say("Oui.")) {
  const bot = new Bot("quiz_bot");
  bot.onCallStart(() => greeting);
  bot.onCallSpeech(() => turn);
  bot.onCallKeys(() => turn);
  return bot;
}

test("one key is the whole entry, in the manifest", () => {
  const bot = sample();
  assert.equal(bot.keypad(new Keypad({ maxKeys: 1 })), bot);
  assert.deepEqual(bot.manifest().clavier, { saisie_max: 1 });
  assert.ok(!("clavier" in sample().manifest()));
});

test("in French", () => {
  assert.deepEqual(sample().clavier(new Clavier({ touchesMax: 4 })).manifest().clavier, { saisie_max: 4 });
  assert.deepEqual(new Clavier({ touchesMax: 1, son: KeySound.RISING }).toWire(), { saisie_max: 1, son: "touche_montante" });
  assert.deepEqual(new Clavier().toWire(), { saisie_max: 32 });
});

test("1 to 32 keys", () => {
  for (const maxKeys of [0, 33, true, 1.5, "1", null]) assert.throws(() => new Keypad({ maxKeys }), BotError, String(maxKeys));
  assert.equal(new Keypad({ maxKeys: 32 }).maxKeys, 32);
});

test("an object, never a bare number, and once", () => {
  const bot = sample();
  assert.throws(() => bot.keypad(1), /never a bare number/);
  assert.throws(() => bot.keypad({ maxKeys: 1 }), BotError);
  bot.keypad(new Keypad({ maxKeys: 1 }));
  assert.throws(() => bot.keypad(new Keypad({ maxKeys: 2 })), /once/);
});

test("the sound of a key", () => {
  for (const [sound, son] of [[KeySound.CLICK, "touche"], [KeySound.SOFT, "touche_douce"], [KeySound.RISING, "touche_montante"], [KeySound.NONE, ""]]) {
    assert.deepEqual(new Keypad({ sound }).toWire(), { saisie_max: 32, son });
  }
  assert.deepEqual(new Keypad({ maxKeys: 1 }).toWire(), { saisie_max: 1 });
  for (const sound of ["bip", true, 1]) assert.throws(() => new Keypad({ sound }), /KeySound/, String(sound));
  assert.deepEqual(sample().keypad(new Keypad({ maxKeys: 1, sound: KeySound.SOFT })).manifest().clavier, { saisie_max: 1, son: "touche_douce" });
});

test("check accepts the keypad of a folder", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "technas-keypad-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), `import { Bot, Keypad, Say } from "technas/bot";
const bot = new Bot("quiz_bot");
bot.keypad(new Keypad({ maxKeys: 1 }));
bot.onCallSpeech(() => new Say("A, B, C ou D ?"));
bot.onCallKeys((entry) => new Say(\`Réponse \${entry.keys}.\`));
export const handle = bot.handle;
`);
  assert.deepEqual((await check(root)).manifest.clavier, { saisie_max: 1 });
  assert.deepEqual((await readManifest(root)).clavier, { saisie_max: 1 });
});

test("withoutSounds goes on the wire at the start of the call, and nothing without it", async () => {
  const wire = { dire: "Bonjour, c'est Dodokpo.", sans_sons: true };
  assert.deepEqual(await sample(new Say("Bonjour, c'est Dodokpo.").withoutSounds()).handle({ type: "call.start", call: "c1", from: "22890000000" }, {}), wire);
  assert.deepEqual(responseDefects("call.start", wire), []);
  assert.equal(responseDefects("call.keys", wire).length, 1);
  assert.deepEqual((await sample().testCallStart()).say.toWire(), { dire: "Bonjour, c'est Dodokpo." });
});

test("during the call it is refused", async () => {
  const bot = sample(undefined, new Say("Oui.").withoutSounds());
  await assert.rejects(() => bot.testCallSpeech("allô"), (error) => error instanceof ReplyError && /onCallStart/.test(error.message));
  await assert.rejects(() => bot.testCallKeys("1"), /onCallStart/);
});

test("every copy of a Say keeps every choice", () => {
  const start = new Say("Bonjour.").withoutSounds();
  const copies = { text: start.text("Un mot."), link: start.link("Suivre", { button: "Ouvrir", url: "https://example.com" }), image: start.image("https://example.com/a.jpg"),
    play: start.play(AUDIO), voice: start.withoutVoiceLine(), live: start.live("You chat in English."), endLive: start.endLive(), hangup: start.hangup(), handoff: start.handoff() };
  for (const [name, copy] of Object.entries(copies)) assert.equal(copy.noSounds, true, name);
  const both = start.withoutVoiceLine().play(AUDIO).toWire();
  assert.deepEqual(both, { dire: "Bonjour.", sans_ligne: true, sans_sons: true, jouer: [{ url: AUDIO }] });
  assert.deepEqual(new Say("Bonjour.").withoutVoiceLine().withoutSounds().play(AUDIO).toWire(), both);
  const said = new Say("Au revoir.").text("Merci.");
  assert.deepEqual(said.hangup().toWire(), { dire: "Au revoir.", fin: "raccrocher", actions: [{ type: "texte", texte: "Merci." }] });
  assert.ok(said.handoff().handsOff);
});
