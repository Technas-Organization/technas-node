// `technas menus record`: the menus of `bot.menu(...)` said once by a voice, checked, and kept as files.
//
// Each recording is listened to again (transcribed) and compared with the words: the same digits in the same order, the
// same end, nearly the same letters. An unfaithful one is made again, three times at most, then everything stops: a
// caller must never hear a wrong key. What is done is kept, so the command can be run again.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { TechnasError } from "./whatsapp.js";
import { Recordings } from "./menus.mjs";

const MANNER = "A calm and warm voice, never in a hurry, breathing between the sentences.";
const TRIES = 3;
const STAR = { fr: "étoile", en: "star", de: "Sterntaste", es: "asterisco" };
const DIGITS = new Map(["zero cero null", "un une one ein eine eins uno una", "deux two zwei dos", "trois three drei tres",
  "quatre four vier cuatro", "cinq five funf cinco", "six sechs seis", "sept seven sieben siete", "huit eight acht ocho",
  "neuf nine neun nueve"].flatMap((words, n) => words.split(" ").map((word) => [word, String(n)])));

function flat(text, language) {
  const plain = text.replaceAll("*", ` ${STAR[language] ?? "star"} `).toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  return (plain.match(/\d+|\p{L}+/gu) ?? []).map((word) => DIGITS.get(word) ?? word).join("");
}

// How close two texts are, 0 to 1: twice the longest common subsequence over the two lengths.
function likeness(a, b) {
  if (!a.length && !b.length) return 1;
  let before = new Array(b.length + 1).fill(0);
  for (const letter of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j++) row[j] = letter === b[j - 1] ? before[j - 1] + 1 : Math.max(before[j], row[j - 1]);
    before = row;
  }
  return (2 * before[b.length]) / (a.length + b.length);
}

/** Whether `heard` says `words`: close enough, the same digits in order, and the same end. */
export function faithful(words, heard, language) {
  const [one, other] = [flat(words, language), flat(heard, language)];
  return likeness(one, other) >= 0.93 && one.replace(/\D/g, "") === other.replace(/\D/g, "") && likeness(one.slice(-20), other.slice(-20)) >= 0.8;
}

const invalid = (message) => new TechnasError("invalid_request", message, 0);

function write(file, data) {
  writeFileSync(`${file}.part`, data);
  renameSync(`${file}.part`, file);
}

function kept(registry, out, voice, sentences) {
  let known = {};
  if (existsSync(registry)) {
    try { known = JSON.parse(readFileSync(registry, "utf8")); } catch { throw invalid(`${registry} is not valid JSON: remove it to record again`); }
  }
  const files = known.voice === voice ? known.files ?? {} : {};
  const wanted = new Map(sentences.map(([language, words]) => [Recordings.nameOf(words), [language, words]]));
  return { wanted, files: Object.fromEntries(Object.entries(files).filter(([name, file]) => wanted.has(name) && existsSync(path.join(out, file)))) };
}

/** What `record` would record: [language, words]. */
export function missing(sentences, { registry, out, voice }) {
  const { wanted, files } = kept(registry, out, voice, sentences);
  return [...wanted].filter(([name]) => !(name in files)).map(([, one]) => one);
}

/** Records what is missing, and writes `registry` after each file. */
export async function record(sentences, speech, { registry, out, baseUrl, voice, maxCredits, tell }) {
  const { wanted, files } = kept(registry, out, voice, sentences);
  const made = [];
  let spent = 0;
  mkdirSync(out, { recursive: true });
  const save = () => write(registry, `${JSON.stringify({ base_url: baseUrl, voice, files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 1)}\n`);
  save();
  for (const [name, [language, words]] of wanted) {
    if (name in files) continue;
    let audio = null;
    for (let attempt = 1; attempt <= TRIES && !audio; attempt++) {
      if (spent >= maxCredits) {
        throw invalid(`${spent} AI credits spent, --max-credits ${maxCredits}: ${made.length} menu(s) recorded and kept. Run it again to go on`);
      }
      const said = await speech.synthesize({ text: words, voice, format: "mp3", language, instructions: MANNER });
      const heard = await speech.transcribe({ audio: said.audio, filename: "menu.mp3", contentType: "audio/mpeg", language });
      spent += (said.creditsCharged || 0) + (heard.creditsCharged || 0);
      if (faithful(words, heard.text, language)) audio = said.audio;
      else tell(`not faithful, try ${attempt} of ${TRIES}\n  wanted: ${words}\n  heard:  ${heard.text}`);
    }
    if (!audio) throw invalid(`the voice does not say this menu faithfully after ${TRIES} tries: « ${words.slice(0, 80)} ». Change a word, or the voice (--voice)`);
    const file = `menu-${language}-${name}-${voice.toLowerCase().replace(/[^a-z0-9]+/g, "")}.mp3`;
    write(path.join(out, file), audio);
    files[name] = file;
    made.push(file);
    save();
    tell(`recorded ${file}`);
  }
  return { recorded: made, already: wanted.size - made.length, credits: spent, files: Object.keys(files).length };
}
