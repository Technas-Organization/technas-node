import test from "node:test";
import assert from "node:assert/strict";
import { Bot, Message } from "../src/bot.mjs";
import { BurstGrouping, Regroupement } from "../src/functions.js";

const bot = () => new Bot("shop").onMessage(() => null);

test("the wait goes in the manifest as a typed object", () => {
  assert.deepEqual(bot().groupBursts(new BurstGrouping({ waitS: 3 })).manifest().regroupement, { attente_s: 3 });
  assert.deepEqual(bot().regrouper(new Regroupement({ attenteS: 0 })).manifest().regroupement, { attente_s: 0 });
  assert.equal(bot().manifest().regroupement, undefined);
});

test("a bare number, out of range or twice is refused", () => {
  assert.throws(() => bot().groupBursts(3));
  assert.throws(() => new BurstGrouping({ waitS: 6 }));
  assert.throws(() => new BurstGrouping({ waitS: -1 }));
  assert.throws(() => bot().groupBursts(new BurstGrouping()).groupBursts(new BurstGrouping()));
});

test("a burst gives every text and every file", () => {
  const photo = { kind: "image", mime: "image/png", size: 10, url: "https://media.technas.fr/a" };
  const m = new Message({ text: "Hello\nthe price?", texts: ["Hello", "the price?"], media: photo,
    medias: [photo, { ...photo, url: "https://media.technas.fr/b" }] });
  assert.deepEqual([...m.texts], ["Hello", "the price?"]);
  assert.deepEqual(m.medias.map((x) => x.url), ["https://media.technas.fr/a", "https://media.technas.fr/b"]);
  const alone = new Message({ text: "Hello" });
  assert.deepEqual([...alone.texts], ["Hello"]);
  assert.equal(alone.medias.length, 0);
});

test("an event with a burst reaches onMessage once with every text", async () => {
  let seen = null;
  const b = new Bot("shop").onMessage((message) => { seen = message; return "ok"; });
  await b.handle({ type: "whatsapp.message", text: "a\nb", texts: ["a", "b"], from: "22890000000" });
  assert.deepEqual([...seen.texts], ["a", "b"]);
});
