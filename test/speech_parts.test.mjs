// One audio made of pieces in several languages (`SpokenPart`), with fixed recordings between them (`RecordedPart`).
// The cases are the ones of technas-python (tests/test_speech.py). A fake fetch, no network.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Voice, createTechnas } from "../src/index.js";
import { MAX_PARTS, RecordedPart, SpokenPart, TechnasError } from "../src/speech.js";
import { SECRET } from "./helpers.mjs";

function client(headers = {}) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ method: init.method, path: new URL(url).pathname, body: JSON.parse(init.body) });
    return new Response("ID3-une-note", { status: 200, headers });
  };
  return { t: createTechnas({ secret: SECRET, fetch }), seen };
}
const refused = (field) => (error) => error instanceof TechnasError && error.code === "invalid_request" && error.status === 0 && error.errors[0].field === field;

// A WAV file of silence, as a recorder writes it; `before` is a chunk some of them put before the sound.
function wav({ seconds = 0.5, rate = 24000, channels = 1, bits = 16, coding = 1, before = Buffer.alloc(0) } = {}) {
  const sound = Buffer.alloc(Math.floor(rate * seconds) * channels * (bits / 8), 0x10);
  const head = Buffer.alloc(36);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + before.length + sound.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(coding, 20);
  head.writeUInt16LE(channels, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * channels * (bits / 8), 28);
  head.writeUInt16LE(channels * (bits / 8), 32);
  head.writeUInt16LE(bits, 34);
  const data = Buffer.alloc(8);
  data.write("data", 0);
  data.writeUInt32LE(sound.length, 4);
  return Buffer.concat([head, before, data, sound]);
}

test("a text in several languages is sent as parts and comes back as one audio", async () => {
  const { t, seen } = client({ "x-credits-charged": "3" });
  const said = await t.speech.synthesize({ text: [new SpokenPart("Tu as dit :", "fr"), new SpokenPart("I go to the market yesterday.", "en")],
    voice: Voice.ALBA, instructions: "Calm." });
  assert.equal(new TextDecoder().decode(said.audio), "ID3-une-note");
  assert.equal(said.creditsCharged, 3);
  assert.deepEqual(seen[0], { method: "POST", path: "/v1/speech/synthesis", body: {
    parts: [{ text: "Tu as dit :", language: "fr" }, { text: "I go to the market yesterday.", language: "en" }],
    format: "mp3", voice: "alba", instructions: "Calm." } });
  await t.speech.synthesize({ text: "Niveau estimé : B1.", language: "fr" });
  assert.deepEqual(seen[1].body, { text: "Niveau estimé : B1.", format: "mp3", language: "fr" });
});

test("wrong parts are refused before any call", async () => {
  for (const [text, language, field] of [["", "fr", "text"], ["  ", "fr", "text"], ["a".repeat(4001), "fr", "text"], [3, "fr", "text"],
    ["a", "French", "language"], ["a", "FR", "language"], ["a", undefined, "language"]]) {
    assert.throws(() => new SpokenPart(text, language), refused(field));
  }
  const { t, seen } = client();
  const ok = new SpokenPart("a", "fr");
  for (const [request, field] of [[{ text: [] }, "text"], [{ text: Array(MAX_PARTS + 1).fill(ok) }, "text"], [{ text: ["a"] }, "text"],
    [{ text: [{ text: "a", language: "fr" }] }, "text"], [{ text: [new SpokenPart("a".repeat(4000), "fr"), ok] }, "text"],
    [{ text: [ok], language: "fr" }, "language"], [{ text: [ok], format: "opus" }, "format"], [{ text: "a", language: "fra-x" }, "language"]]) {
    await assert.rejects(t.speech.synthesize(request), refused(field), JSON.stringify(request).slice(0, 80));
  }
  assert.deepEqual(seen, []);
  await t.speech.synthesize({ text: Array(MAX_PARTS).fill(ok), format: "wav" });
  assert.equal(seen[0].body.parts.length, MAX_PARTS);
});

test("a recorded name is sent as an audio part between the texts", async () => {
  const { t, seen } = client();
  const folder = mkdtempSync(join(tmpdir(), "technas-part-"));
  try {
    const bytes = wav();
    writeFileSync(join(folder, "nom.wav"), bytes);
    const name = await RecordedPart.fromFile(join(folder, "nom.wav"));
    await t.speech.synthesize({ text: [new SpokenPart("Voici ton bilan, préparé par", "fr"), name, new SpokenPart(".", "fr")], voice: Voice.ALBA });
    const { parts } = seen[0].body;
    assert.deepEqual([parts[0], parts[2]], [{ text: "Voici ton bilan, préparé par", language: "fr" }, { text: ".", language: "fr" }]);
    assert.deepEqual(Object.keys(parts[1]), ["audio"]);
    assert.ok(Buffer.from(parts[1].audio, "base64").equals(bytes));
    // Its own copy, and logging it does not print the sound.
    const mine = new RecordedPart(bytes);
    bytes.fill(0);
    assert.equal(mine.wav[0], "R".charCodeAt(0));
    assert.ok(Object.isFrozen(mine) && !inspect(mine).includes("wav"));
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("a wrong recording is refused before any call", async () => {
  const wrong = [wav({ rate: 16000 }), wav({ channels: 2 }), wav({ bits: 8 }), wav({ seconds: 7 }), wav({ seconds: 0 }), wav({ coding: 3 }),
    Buffer.from("pas un wav"), Buffer.from("RIFF0000WAVE"), wav().subarray(0, 30), "nom.wav", null];
  for (const [i, bytes] of wrong.entries()) assert.throws(() => new RecordedPart(bytes), refused("wav"), `recording ${i}`);
  // Six seconds exactly, and a chunk of notes before the sound (an odd length is padded).
  assert.ok(new RecordedPart(wav({ seconds: 6 })));
  assert.ok(new RecordedPart(wav({ before: Buffer.from("LIST\x03\0\0\0abc\0", "latin1") })));
  const { t, seen } = client();
  await assert.rejects(t.speech.synthesize({ text: [new RecordedPart(wav())] }), refused("text"));       // at least one text
  assert.deepEqual(seen, []);
});
