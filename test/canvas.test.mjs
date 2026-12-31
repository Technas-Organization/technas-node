// 0.75.0: the canvas of a video call (`technas/canvas`). The bot describes the screen in typed objects, Technas draws it.
// What each object writes on the wire is fixed by canvas_cases.json, the same file in technas-python: the two SDKs
// cannot drift apart. No test here places a call, draws an image or reaches a network.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import { Bot, Channel, LIMITS, ReplyError, Say, Show } from "../src/bot.mjs";
import * as module from "../src/canvas.mjs";
import { Align, Bar, Box, Canvas, Circle, Clock, ClockFormat, ExamLabels, ExamPanel, ExamQuestion, ExamStyle, Fit, Image, Shown, Text, Weight } from "../src/canvas.mjs";
import { VERSION, pack, responseDefects } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { answered } from "../src/tui.js";
import { technas } from "./helpers.mjs";

const RAW = readFileSync(new URL("./canvas_cases.json", import.meta.url));
const TABLE = JSON.parse(RAW);
// The same value is written in technas-python (tests/test_canvas.py): change the file there too, then both values.
const CONTRACT_SHA256 = "80bd7fcf12583005f70326ed92ec97f1b3cb98fde9e07c02dd1071e4648b4e66";
const URL_OF_IMAGE = "https://example.com/quiz/question-3.png";
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

// What Python takes by name and Node takes first, before its options.
const FIRST = { Text: ["text"], Image: ["url"], "Clock.remaining": ["seconds"], "Bar.remaining": ["seconds"], "Bar.elapsed": ["seconds"], ExamPanel: ["title", "lines"] };
const camel = (name) => name.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());

/** What a case describes in neutral words, built with this SDK. */
function build(node) {
  if (Array.isArray(node)) return node.flatMap((one) => (one !== null && typeof one === "object" && "repeat" in one ? build(one) : [build(one)]));
  if (node === null || typeof node !== "object") return node;
  if ("constant" in node) {
    const [kind, name] = node.constant.split(".");
    return module[kind][name];
  }
  if ("raw" in node) return node.raw;
  if ("repeat" in node) return Array.from({ length: node.repeat }, () => build(node.of));
  if ("times" in node) return node.text.repeat(node.times);
  const first = FIRST[node.object] ?? [];
  const args = Object.fromEntries(Object.entries(node.args).map(([name, value]) => [name, build(value)]));
  const leading = first.map((name) => args[name]);
  while (leading.length && leading.at(-1) === undefined) leading.pop();
  const options = Object.fromEntries(Object.entries(args).filter(([name]) => !first.includes(name)).map(([name, value]) => [camel(name), value]));
  const given = Object.keys(options).length ? [...first.map((name) => args[name]), options] : leading;
  const [kind, method] = node.object.split(".");
  return method ? module[kind][method](...given) : new module[kind](...given);
}

const wireOf = (made) => (typeof made.canvas === "function" ? made.canvas().toWire() : made.toWire());
const bytes = (text) => Buffer.byteLength(text, "utf8");
const question = (more = {}) => new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?", choices: ["Lomé", "Accra", "Cotonou"], ...more });
const textsOf = (canvas) => canvas.items.filter((item) => item instanceof Text).map((item) => item.text);

function refused(make, ...words) {
  let error = null;
  try {
    make();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof ReplyError, `expected a ReplyError, got ${error}`);
  assert.equal(error.code, "invalid_reply");
  for (const one of words) assert.ok(error.message.includes(one), `${JSON.stringify(one)} is not in: ${error.message}`);
  assert.ok(!error.message.includes("—"));
  return error;
}

function showBot() {
  const bot = new Bot("examen", { channels: [Channel.TECHNAS_CHAT] });
  bot.callShow();
  return bot;
}

// ---- The shared cases: the same wire as technas-python ----

test("the cases are those of technas-python", () => {
  assert.equal(createHash("sha256").update(RAW).digest("hex"), CONTRACT_SHA256, "canvas_cases.json changed: copy it to technas-python/tests and write the new hash in both tests.");
});

test("the bounds are those of the cases, and all of them", () => {
  assert.deepEqual(Object.fromEntries(Object.keys(TABLE.limits).map((name) => [name, module[name]])), TABLE.limits);
  assert.deepEqual(Object.keys(module).filter((name) => /^[A-Z][A-Z0-9_]*$/.test(name)).sort(), Object.keys(TABLE.limits).sort());
});

for (const { name, build: node, wire } of TABLE.cases) {
  test(`on the wire: ${name}`, () => {
    const made = build(node);
    const written = JSON.stringify(wireOf(made));
    assert.equal(written, JSON.stringify(wire));
    if (typeof made.canvas === "function") assert.ok(bytes(written) <= module.MAX_CANVAS_BYTES);
  });
}

for (const { name, show, seconds, wire } of TABLE.shows) {
  test(`say.show: ${name}`, () => {
    const options = seconds === undefined ? undefined : { seconds };
    assert.equal(JSON.stringify(new Say("Regardez.").show(build(show), options).toWire().montrer), JSON.stringify(wire));
    const alone = Say.show(build(show), options);
    assert.ok(alone.silent);
    assert.equal(JSON.stringify(alone.toWire().montrer), JSON.stringify(wire));
  });
}

for (const { name, build: node, says } of TABLE.refused) {
  test(`refused: ${name}`, () => {
    refused(() => build(node), ...says);
  });
}

for (const { name, show, seconds, says } of TABLE.shows_refused) {
  test(`say.show refuses: ${name}`, () => {
    refused(() => new Say("Regardez.").show(build(show), seconds === undefined ? undefined : { seconds }), ...says);
  });
}

test("the wire holds only the fields of the contract", () => {
  const always = { texte: ["type", "texte", "x", "y", "taille", "couleur", "poids", "ancre", "lignes"],
    boite: ["type", "x", "y", "largeur", "hauteur", "couleur", "rayon"],
    cercle: ["type", "x", "y", "rayon", "couleur"],
    image: ["type", "url", "x", "y", "largeur", "hauteur", "ajustement", "rayon"],
    horloge: ["type", "sens", "secondes", "x", "y", "taille", "couleur", "poids", "ancre", "forme"],
    barre: ["type", "sens", "secondes", "ecoule", "x", "y", "largeur", "hauteur", "couleur", "fond", "rayon"] };
  const sometimes = { texte: ["largeur", "taille_min"], horloge: ["alerte"], barre: ["alerte"] };
  const seen = new Set();
  for (const { build: node } of TABLE.cases) {
    const wire = wireOf(build(node));
    if ("elements" in wire) assert.deepEqual(Object.keys(wire), ["largeur", "hauteur", "fond", "elements"]);
    for (const item of wire.elements ?? [wire]) {
      seen.add(item.type);
      assert.deepEqual(Object.keys(item).filter((key) => !(sometimes[item.type] ?? []).includes(key)), always[item.type]);
      if (item.alerte) assert.deepEqual(Object.keys(item.alerte), ["sous", "couleur"]);
      for (const key of ["couleur", "fond"]) if (key in item) assert.match(item[key], /^#[0-9A-F]{6}$/);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(always).sort());
});

// ---- The objects ----

test("the defaults are those of the contract", () => {
  const text = new Text("Lomé", { x: 1, y: 2 });
  assert.deepEqual([text.size, text.color, text.weight, text.align, text.width, text.maxLines, text.minSize], [32, "#FFFFFF", Weight.SEMIBOLD, Align.LEFT, null, 1, null]);
  const one = new Text("a", { x: 1, y: 1 });
  const canvas = new Canvas({ items: [one] });
  assert.deepEqual([canvas.width, canvas.height, canvas.background, canvas.items], [720, 720, "#000000", [one]]);
  for (const empty of [() => new Canvas(), () => new Canvas({ width: 720, height: 720 }), () => new Canvas({ items: [] })]) refused(empty, "at least one object", "Box");
  assert.deepEqual([new Circle({ x: 1, y: 1, radius: module.MIN_CIRCLE_RADIUS, color: "#000000" }).radius, module.MIN_CANVAS_ITEMS], [1, 1]);
  refused(() => new Circle({ x: 1, y: 1, radius: 0, color: "#000000" }), "from 1 to 360");
  const clock = Clock.remaining(20, { x: 1, y: 2 });
  assert.deepEqual([clock.size, clock.color, clock.weight, clock.align, clock.format, clock.rising], [32, "#FFFFFF", Weight.SEMIBOLD, Align.LEFT, ClockFormat.MINUTES, false]);
  assert.deepEqual([Clock.elapsed({ x: 1, y: 2 }).seconds, Clock.elapsed({ x: 1, y: 2 }).rising], [0, true]);
  const image = new Image(URL_OF_IMAGE, { x: 0, y: 0, width: 10, height: 10 });
  assert.deepEqual([image.fit, image.radius], [Fit.CONTAIN, 0]);
  assert.equal(new Box({ x: 0, y: 0, width: 1, height: 1, color: "#000000" }).radius, 0);
  const bar = Bar.remaining(20, { x: 0, y: 0, width: 10, height: 10, color: "#000000", track: "#ffffff" });
  assert.deepEqual([bar.radius, bar.spent, bar.filling, bar.track], [0, 0, false, "#FFFFFF"]);
  assert.equal(Bar.elapsed(20, { x: 0, y: 0, width: 10, height: 10, color: "#000000", track: "#ffffff", elapsed: 7 }).spent, 7);
});

test("the objects cannot be changed, and a color is kept in capitals", () => {
  const text = new Text("Lomé", { x: 1, y: 2, color: "#f2b441" });
  assert.equal(text.color, "#F2B441");
  assert.throws(() => { "use strict"; text.x = 3; }, TypeError);
  const items = [text];
  const canvas = new Canvas({ items });
  items.push(text);
  assert.equal(canvas.items.length, 1);
  assert.ok(Object.isFrozen(canvas) && Object.isFrozen(canvas.items) && canvas.canvas() === canvas);
  for (const made of [question(), new ExamPanel("Fin"), new ExamStyle(), ExamLabels.FRENCH, Clock.elapsed({ x: 1, y: 1 })]) assert.ok(Object.isFrozen(made));
});

test("a constant is one of its list, never a free string; an unknown option is refused", () => {
  for (const weight of ["bold", "BOLD", 2, null, {}]) refused(() => new Text("Lomé", { x: 1, y: 2, weight }), "Weight.REGULAR, Weight.SEMIBOLD or Weight.BOLD");
  refused(() => new Text("Lomé", { x: 1, y: 2, colour: "#FFFFFF" }), "`colour` is not one of them");
  refused(() => new Box({ x: 1, y: 2, width: 3, height: 4, color: "#FFFFFF", round: 3 }), "`round` is not one of them");
  refused(() => new Canvas({ elements: [] }), "`elements` is not one of them");
  refused(() => new ExamQuestion({ number: 1, total: 1, text: "a", choices: ["a", "b"], write_choices: true }), "`write_choices` is not one of them");
  refused(() => new Text("Lomé", ["x", 1]), "plain object");
  refused(() => new Box(), "needs where it is");
  refused(() => Clock.remaining(20), "needs where it is");
  refused(() => new Clock(Symbol("mine"), false, 20, { x: 1, y: 1 }), "Clock.remaining(20, { x: 36, y: 610 })");
  refused(() => new Bar(Symbol("mine"), false, 20, {}), "Bar.remaining(20, {");
});

test("a position is checked by the canvas that holds the object", () => {
  const far = new Text("Lomé", { x: 700, y: 700 });                    // an object does not know its canvas
  assert.equal(new Canvas({ items: [far] }).items[0], far);
  refused(() => new Canvas({ width: 240, height: 240, items: [far] }), "outside the canvas");
});

test("the weight of the description is counted in bytes of compact JSON", () => {
  const long = new Text("é".repeat(300), { x: 1, y: 1 });
  const one = bytes(JSON.stringify(long.toWire())) + 1;               // and its comma
  const fits = Math.floor((module.MAX_CANVAS_BYTES - bytes('{"largeur":720,"hauteur":720,"fond":"#000000","elements":[]}')) / one);
  assert.equal(new Canvas({ items: Array(fits).fill(long) }).items.length, fits);
  refused(() => new Canvas({ items: Array(fits + 1).fill(long) }), "16000 at most");
});

// ---- The templates ----

for (const choices of [["Kpalimé", "Sokodé"], ["Kpalimé", "Sokodé", "Aného"], ["Kpalimé", "Sokodé", "Aného", "Dapaong"]]) {
  for (const [language, labels] of [["French", ExamLabels.FRENCH], ["English", ExamLabels.ENGLISH]]) {
    test(`a question to listen to writes nothing of what is said: ${choices.length} keys, ${language}`, () => {
      const asked = new ExamQuestion({ number: 3, total: 10, text: "Quelle ville togolaise produit surtout du café ?", choices, shown: Shown.LISTEN, seconds: 20, elapsed: 34, labels });
      const written = JSON.stringify(new Say("Question 3.").show(asked).toWire().montrer);
      for (const said of ["Quelle", "ville", "togolaise", "produit", "surtout", "café", ...choices]) assert.ok(!written.includes(said), said);
      const canvas = asked.canvas();
      assert.deepEqual(textsOf(canvas), [labels.numbered(3, 10), labels.since, labels.listen, labels.once, ...choices.map((_, index) => String(index + 1)), labels.answer, labels.remaining]);
      assert.equal(canvas.items.filter((item) => item instanceof Circle).length, choices.length);
      assert.ok(!canvas.items.some((item) => item instanceof Box || item instanceof Image));
      refused(() => new ExamQuestion({ number: 3, total: 10, text: "Quelle ville ?", choices, shown: Shown.LISTEN, writeChoices: true }), "nothing of what is said");
    });
  }
}

test("a question shown as text writes the question and each answer with its key", () => {
  const canvas = question({ seconds: 20, elapsed: 34 }).canvas();
  assert.deepEqual(textsOf(canvas), ["Question 3 sur 10", "Depuis le début", "Quelle est la capitale du Togo ?", "1", "Lomé", "2", "Accra", "3", "Cotonou", "Réponds par une touche", "Il reste"]);
  const asked = canvas.items.find((item) => item instanceof Text && item.text.startsWith("Quelle"));
  assert.deepEqual([asked.width, asked.maxLines, asked.minSize !== null], [648, 3, true]);
  assert.deepEqual([canvas.width, canvas.height], [720, 720]);
});

test("the times of a question are clocks and a bar that Technas moves", () => {
  const moving = (made) => made.canvas().items.filter((item) => item instanceof Clock || item instanceof Bar);
  const [since, left, bar] = moving(question({ seconds: 20, elapsed: 34 }));
  assert.deepEqual([since instanceof Clock, since.rising, since.seconds, since.format, since.alertBelow], [true, true, 34, ClockFormat.MINUTES, null]);
  assert.deepEqual([left instanceof Clock, left.rising, left.seconds, left.format], [true, false, 20, ClockFormat.SECONDS]);
  assert.deepEqual([bar instanceof Bar, bar.filling, bar.seconds, bar.spent], [true, false, 20, 0]);
  for (const one of [left, bar]) assert.deepEqual([one.alertBelow, one.alertColor], [7, new ExamStyle().alert]);
  assert.equal(module.EXAM_ALERT_BELOW, 7);
  // No seconds: neither the clock of the time left nor the bar; no elapsed: no clock since the start.
  assert.deepEqual(moving(question({ elapsed: 34 })).map((item) => item.rising), [true]);
  assert.deepEqual(moving(question()), []);
  const texts = textsOf(question().canvas());
  assert.ok(!texts.includes("Il reste") && !texts.includes("Depuis le début") && texts.includes("Réponds par une touche"));
  assert.deepEqual(moving(question({ seconds: 20 })).map((item) => item.constructor), [Clock, Bar]);
  assert.deepEqual(moving(question({ seconds: null, elapsed: null })), []);
});

test("a picture is needed where a picture is shown, and its answers are written on demand", () => {
  const picture = new Image("https://example.com/horloge.png", { x: 110, y: 100, width: 500, height: 340 });
  const alone = question({ shown: Shown.PICTURE, picture });
  assert.ok(alone.picture === picture && alone.canvas().items.includes(picture));
  let texts = textsOf(alone.canvas());
  assert.ok(!texts.includes("Lomé") && !texts.includes("Quelle est la capitale du Togo ?"));
  assert.deepEqual(texts.slice(1, 4), ["1", "2", "3"]);
  const written = question({ shown: Shown.PICTURE, picture: "https://example.com/horloge.png", writeChoices: true });
  assert.ok(written.picture instanceof Image && written.picture.url === "https://example.com/horloge.png");
  texts = textsOf(written.canvas());
  assert.deepEqual(texts.slice(1, 7), ["1", "Lomé", "2", "Accra", "3", "Cotonou"]);
  assert.ok(!texts.includes("Quelle est la capitale du Togo ?"));
  // Placed for the bot, the picture ends above the first answer.
  const first = written.canvas().items.find((item) => item instanceof Box);
  assert.ok(written.picture.y + written.picture.height <= first.y);
  for (const wrong of [null, undefined, 12, { url: "https://example.com/a.png" }, new Text("a", { x: 1, y: 1 })]) {
    refused(() => question({ shown: Shown.PICTURE, picture: wrong }), "needs its picture");
  }
});

test("a question has two to four answers", () => {
  for (const count of [0, 1, 5, 9]) refused(() => question({ choices: Array.from({ length: count }, (_, place) => `Réponse ${place}`) }), "2 to 4 answers");
});

test("the labels: French, English, or one's own", () => {
  assert.deepEqual({ ...new ExamLabels() }, { ...ExamLabels.FRENCH });
  assert.equal(ExamLabels.FRENCH.numbered(3, 10), "Question 3 sur 10");
  assert.equal(ExamLabels.ENGLISH.numbered(3, 10), "Question 3 of 10");
  const mine = new ExamLabels({ number: "{number} / {total}", answer: "Tape ta réponse" });
  assert.deepEqual([mine.numbered(3, 10), mine.since], ["3 / 10", "Depuis le début"]);
  for (const labels of [ExamLabels.FRENCH, ExamLabels.ENGLISH]) for (const phrase of Object.values(labels)) assert.ok(!phrase.includes("—"));
  assert.deepEqual([Object.keys(ExamLabels.FRENCH).length, Object.keys(new ExamStyle()).length], [6, 6]);
});

test("no two texts of a template share a line by a guessed width", () => {
  // A text that may be long has a width; two texts on one line start from opposite edges and cannot meet.
  const built = TABLE.cases.filter((one) => (one.build.object ?? "").startsWith("Exam")).map((one) => build(one.build));
  assert.ok(built.length >= 12);
  const digit = (item) => item instanceof Text && /^\d+$/.test(item.text);
  for (const made of built) {
    const texts = made.canvas().items.filter((item) => item instanceof Text || item instanceof Clock);
    for (const item of texts) if (item instanceof Text && !digit(item)) assert.ok(item.width !== null, item.text);
    for (const one of texts) {
      for (const other of texts) {
        if (one === other || one.y >= other.y + other.size || other.y >= one.y + one.size) continue;
        const [left, right] = [one, other].sort((a, b) => a.x - b.x);
        if (digit(left) || digit(right)) continue;                    // a key in its disc, next to its answer
        assert.deepEqual([left.align, right.align], [Align.LEFT, Align.RIGHT]);
        assert.ok(left.x + (left.width ?? 200) <= right.x - (right.width ?? 200));
      }
    }
  }
});

test("a template is written with the canvas and can be copied", () => {
  const drawn = question({ seconds: 20 }).canvas();
  const mine = new Canvas({ width: drawn.width, height: drawn.height, background: "#101010",
    items: [...drawn.items, new Image("https://example.com/logo.png", { x: 600, y: 80, width: 84, height: 84 })] });
  assert.deepEqual([mine.items.length, mine.background], [drawn.items.length + 1, "#101010"]);
  assert.equal(new Say("Question 3.").show(mine).shown.canvas, mine);
  const panel = new ExamPanel("Examen fini", ["8 sur 10", "Durée 03:12"]);
  assert.deepEqual(textsOf(panel.canvas()), ["Examen fini", "8 sur 10", "Durée 03:12"]);
  assert.ok(panel.canvas().items.every((item) => item.align === Align.CENTER && item.width));
  assert.equal(new ExamPanel("Fin", [], { style: new ExamStyle({ background: "#101010" }) }).canvas().background, "#101010");
});

// ---- say.show ----

test("show keeps the canvas of what it received", () => {
  const canvas = new Canvas({ items: [new Text("Bonjour", { x: 36, y: 30 })] });
  const shown = new Say("Regardez.").show(canvas, { seconds: 20 }).shown;
  assert.ok(shown instanceof Show && shown.canvas === canvas);
  assert.deepEqual([shown.url, shown.seconds], [null, 20]);
  assert.deepEqual(new Say("Question 3.").show(question({ seconds: 20 })).shown.canvas.toWire(), question({ seconds: 20 }).canvas().toWire());
  assert.deepEqual(new Say("Fini.").show(new ExamPanel("Examen fini")).shown.canvas.toWire(), new ExamPanel("Examen fini").canvas().toWire());
  const image = new Say("Regardez.").show(URL_OF_IMAGE).shown;
  assert.deepEqual([image.url, image.canvas, image.seconds], [URL_OF_IMAGE, null, null]);
  assert.equal(new Show(canvas).canvas, canvas);
});

test("an image and a canvas never travel together", () => {
  const canvas = new Canvas({ items: [new Text("Bonjour", { x: 36, y: 30 })] });
  const drawn = new Say("Regardez.").show(canvas, { seconds: LIMITS.showSecondsMax }).toWire().montrer;
  assert.deepEqual(Object.keys(drawn), ["canevas", "secondes"]);
  const image = new Say("Regardez.").show(URL_OF_IMAGE, { seconds: 20 }).toWire().montrer;
  assert.deepEqual(image, { url: URL_OF_IMAGE, secondes: 20 });
  for (const one of TABLE.shows) if (one.wire !== false) assert.notEqual("url" in one.wire, "canevas" in one.wire, one.name);
  // What Technas would refuse is told on this machine: both keys, or a canvas that is not one.
  const event = "call.speech";
  const both = { dire: "Regardez.", montrer: { url: URL_OF_IMAGE, canevas: canvas.toWire() } };
  assert.match(responseDefects(event, both).join(" "), /never url and canevas together/);
  assert.deepEqual(responseDefects(event, { dire: "Regardez.", montrer: drawn }), []);
  assert.deepEqual(responseDefects(event, { dire: "Regardez.", montrer: { canevas: question({ seconds: 20 }).canvas().toWire() } }), []);
  assert.deepEqual(responseDefects(event, { dire: "Regardez.", montrer: image }), []);
  for (const wrong of [{ canevas: {} }, { canevas: "720" }, { canevas: { ...canvas.toWire(), elements: [{ type: "video" }] } }, { canevas: { ...canvas.toWire(), titre: "a" } },
    { canevas: canvas.toWire(), secondes: 0 }, { canevas: canvas.toWire(), duree: 3 }]) {
    assert.match(responseDefects(event, { dire: "Regardez.", montrer: wrong }).join(" "), /`montrer` is/, JSON.stringify(wrong).slice(0, 60));
  }
});

test("the wire of an address did not change by one byte", () => {
  assert.equal(JSON.stringify(new Say("Regardez.").show(URL_OF_IMAGE).toWire()), `{"dire":"Regardez.","montrer":{"url":"${URL_OF_IMAGE}"}}`);
  assert.equal(JSON.stringify(Say.show(URL_OF_IMAGE, { seconds: 20 }).toWire()), `{"dire":"","silence":true,"montrer":{"url":"${URL_OF_IMAGE}","secondes":20}}`);
  assert.equal(JSON.stringify(new Say("Merci.").show(null).toWire()), '{"dire":"Merci.","montrer":false}');
  assert.deepEqual(new Show(URL_OF_IMAGE).toWire(), { url: URL_OF_IMAGE });
});

test("the tries return the canvas that was shown", async () => {
  const bot = showBot();
  bot.onCallSpeech((turn) => (turn.canShow ? new Say("Question 3.").show(question({ seconds: 20 })) : "Question 3."));
  bot.onCallKeys(() => Say.show(new ExamPanel("Examen fini", ["8 sur 10"]), { seconds: 30 }));
  const spoken = await bot.testCallSpeech("la suite", { canShow: true });
  assert.deepEqual(spoken.say.shown.canvas.toWire(), question({ seconds: 20 }).canvas().toWire());
  assert.deepEqual(spoken.say.toWire().montrer, { canevas: question({ seconds: 20 }).canvas().toWire() });
  assert.equal((await bot.testCallSpeech("la suite")).say.shown, null);
  const keyed = await bot.testCallKeys("1", { canShow: true });
  assert.deepEqual(keyed.say.toWire(), { dire: "", silence: true, montrer: { canevas: new ExamPanel("Examen fini", ["8 sur 10"]).canvas().toWire(), secondes: 30 } });
});

test("a canvas without callShow is refused, and says what to write", async () => {
  const bot = new Bot("examen", { channels: [Channel.TECHNAS_CHAT] });
  bot.onCallSpeech(() => new Say("Question 3.").show(question()));
  await assert.rejects(() => bot.testCallSpeech("la suite"), (error) => error instanceof ReplyError && /bot\.callShow\(\)/.test(error.message));
});

// ---- Around the module ----

test("the terminal says the size of a canvas, and never what it writes", () => {
  const PLAIN = new Proxy({}, { get: () => (text) => text });
  const plain = (lines) => lines.map((line) => line.trim());
  const wire = new Say("Question 3.").show(question({ shown: Shown.PICTURE, picture: "https://example.com/secret.png?X-Amz-Signature=0123abcd", seconds: 20 }), { seconds: 30 }).toWire();
  const lines = plain(answered(wire, PLAIN, { type: "call.speech" }));
  assert.equal(lines.at(-1), "shows a canvas 720 × 720, 12 objects, 2 moving for 30 s");
  assert.ok(!/X-Amz|secret|capitale/.test(lines.join("")));
  const one = plain(answered({ montrer: { canevas: new Canvas({ items: [new Text("a", { x: 1, y: 1 })] }).toWire() } }, PLAIN, { type: "task.due" }));
  assert.equal(one.at(-1), "shows a canvas 720 × 720, 1 object");
});

test("the archive carries the module only when the bot imports it", async () => {
  const root = mkdtempSync(join(tmpdir(), "technas-canvas-"));
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
    const names = async () => Buffer.from(await pack(root)).toString("latin1");
    writeFileSync(join(root, "bot.mjs"), 'import { Bot } from "technas/bot";\nconst bot = new Bot("examen");\nbot.onMessage(() => "x");\nexport const handle = bot.handle;\n');
    assert.ok(!(await names()).includes("technas/canvas.mjs"));
    writeFileSync(join(root, "bot.mjs"), 'import { Bot } from "technas/bot";\nimport { ExamQuestion } from "technas/canvas";\nconst bot = new Bot("examen");\nbot.onMessage(() => "x");\nexport const handle = bot.handle;\n');
    const packed = await names();
    assert.ok(packed.includes("node_modules/technas/canvas.mjs"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the module reads the bot module and the files module only, and the bot module never reads it", () => {
  const source = read("src/canvas.mjs");
  assert.deepEqual([...source.matchAll(/^import .* from "(.*)";$/gm)].map((one) => one[1]), ["./bot.mjs", "./files.mjs"]);
  assert.ok(!source.includes("—"));
  assert.ok(![...read("src/bot.mjs").matchAll(/^import .* from "(.*)";$/gm)].some((one) => one[1].includes("canvas")));
  assert.ok(!/await import\("\.\/canvas\.mjs"\)/.test(read("src/bot.mjs")));
});

test("the names of the module, its types and its place in the package", () => {
  for (const name of ["Canvas", "Text", "Box", "Circle", "Image", "Clock", "Bar", "Align", "Weight", "Fit", "ClockFormat", "Shown", "ExamQuestion", "ExamPanel", "ExamStyle", "ExamLabels",
    "MAX_CANVAS_SIDE", "ReplyError"]) assert.ok(name in module, name);
  assert.equal(module.ReplyError, ReplyError);
  assert.deepEqual([ClockFormat.MINUTES, ClockFormat.SECONDS, ClockFormat.NUMBER], ["mm:ss", "s", "n"]);
  assert.deepEqual([Align.LEFT, Align.CENTER, Align.RIGHT, Weight.REGULAR, Weight.SEMIBOLD, Weight.BOLD, Fit.CONTAIN, Fit.COVER], ["gauche", "centre", "droite", "normal", "demi", "gras", "contenir", "couvrir"]);
  const types = read("src/canvas.d.mts");
  for (const name of Object.keys(module)) assert.match(types, new RegExp(`export declare (?:const|class) ${name}\\b|export \\{ ${name} \\}`), name);
  for (const [name, value] of Object.entries(TABLE.limits)) assert.ok(types.includes(`export declare const ${name}: ${value};`), name);
  for (const said of ["static remaining(seconds: number, options: ClockOptions): Clock", "static elapsed(options: ClockOptions & { start?: number }): Clock",
    "static remaining(seconds: number, options: BarOptions): Bar", "canvas(): Canvas", "static readonly FRENCH: ExamLabels", "taille_min?: number", "alerte?: AlertWire"]) {
    assert.ok(types.includes(said), said);
  }
  const bot = read("src/bot.d.mts");
  for (const said of ["show(url: string | StoredFile | Show | Canvas | ExamQuestion | ExamPanel | null", "readonly canvas: Canvas | null", "{ canevas: CanvasWire; secondes?: number }"]) {
    assert.ok(bot.includes(said), said);
  }
  const pkg = JSON.parse(read("package.json"));
  assert.deepEqual(pkg.exports["./canvas"], { types: "./src/canvas.d.mts", default: "./src/canvas.mjs" });
  assert.deepEqual([pkg.version, VERSION], ["0.81.0", "0.81.0"]);
});

// ---- The guide and the documents ----

test("the guide tells how to draw the screen: the rules, the objects, the wire", () => {
  const canvas = GUIDE.calls.canvas;
  const said = canvas.rules.join(" ");
  for (const words of ["ClockFormat.MINUTES writes 00:05", "ClockFormat.SECONDS writes 5 s", "ClockFormat.NUMBER writes 5 alone", "« Il reste »", "Shown.LISTEN writes NOTHING",
    "a free string is refused", "never with url", "80 objects at most, 4 images, 6 clocks and bars", "16000 bytes", "ExamLabels.ENGLISH", "writeChoices: true", "alertBelow: 7"]) {
    assert.ok(said.includes(words), words);
  }
  assert.deepEqual(canvas.classes.map((one) => one.name), ["Canvas", "Text", "Box", "Circle", "Image", "Clock", "Bar", "Align", "Weight", "Fit", "ClockFormat", "Shown",
    "ExamQuestion", "ExamPanel", "ExamStyle", "ExamLabels"]);
  assert.equal(canvas.classes.find((one) => one.name === "ClockFormat").constructor, "ClockFormat.MINUTES, ClockFormat.SECONDS, ClockFormat.NUMBER");
  const speech = GUIDE.wire.events.find((one) => one.event.type === "call.speech");
  assert.ok(speech.rules.includes("never url and canevas together"));
  const text = guideText();
  for (const words of ["The canvas: the screen of a call, drawn from your code", "Clock.remaining(seconds", "new ExamQuestion({ number: 3, total: 10", "The objects of technas/canvas:"]) {
    assert.ok(text.includes(words), words);
  }
  for (const part of [said, canvas.example, canvas.own, canvas.summary, JSON.stringify(canvas.classes)]) assert.ok(!part.includes("—"));
});

test("the examples of the guide run: the exam draws where it can and says it all elsewhere", async () => {
  const root = mkdtempSync(join(tmpdir(), "technas-canvas-guide-"));
  try {
    writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
    writeFileSync(join(root, "bot.mjs"), GUIDE.calls.canvas.example);
    let r = await technas(["run", root, "--call-speech", "la suite", "--can-show", "--json"]);
    assert.deepEqual(JSON.parse(r.out).response, { dire: "Question 3.", montrer: { canevas: new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?",
      choices: ["Lomé", "Accra", "Cotonou"], seconds: 20, elapsed: 95 }).canvas().toWire() } });
    r = await technas(["run", root, "--call-speech", "c'est fini", "--can-show", "--json"]);
    assert.deepEqual(JSON.parse(r.out).response.montrer, { canevas: new ExamPanel("Examen fini", ["8 bonnes réponses sur 10"]).canvas().toWire() });
    r = await technas(["run", root, "--call-speech", "la suite", "--json"]);
    assert.deepEqual(JSON.parse(r.out).response, { dire: "Question 3 : quelle est la capitale du Togo ? 1, Lomé. 2, Accra. 3, Cotonou." });
    r = await technas(["run", root, "--call-speech", "la suite", "--can-show"]);
    assert.ok(r.out.includes("shows a canvas 720 × 720, 20 objects, 3 moving") && !r.out.includes("capitale"), r.out);
    const here = (name) => JSON.stringify(pathToFileURL(new URL(`../src/${name}`, import.meta.url).pathname).href);
    writeFileSync(join(root, "own.mjs"), GUIDE.calls.canvas.own.replace('"technas/bot"', here("bot.mjs")).replace('"technas/canvas"', here("canvas.mjs")));
    const { answer } = await import(pathToFileURL(join(root, "own.mjs")).href);
    const wire = answer.toWire().montrer;
    assert.deepEqual([wire.secondes, wire.canevas.elements.length, wire.canevas.elements[3].forme], [90, 6, "mm:ss"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

for (const name of ["README.md", "README.fr.md"]) {
  test(`${name} shows the examples of the guide, typed`, () => {
    const text = read(name);
    const blocks = [...text.matchAll(/^( *)```js\n([\s\S]*?)^ *```/gm)].map(([, indent, block]) => block.split("\n").map((line) => line.slice(indent.length)).join("\n"));
    assert.ok(blocks.includes(GUIDE.calls.canvas.example) && blocks.includes(GUIDE.calls.canvas.own));
    for (const said of ["(0.75.0)", "from \"technas/canvas\"", "ExamQuestion", "ExamPanel", "Shown.LISTEN", "Shown.PICTURE", "writeChoices: true", "ExamLabels.FRENCH", "ExamLabels.ENGLISH",
      "ClockFormat.MINUTES", "ClockFormat.SECONDS", "ClockFormat.NUMBER", "`5 s`", "« Il reste »", "Clock.remaining(seconds, { … })", "Bar.remaining(seconds, { … })", "say.shown.canvas",
      "ReplyError"]) assert.ok(text.includes(said), said);
  });
}

for (const name of ["AGENTS.md", "llms.txt", "CHANGELOG.md"]) {
  test(`${name} says the canvas with objects and constants`, () => {
    const text = read(name);
    for (const said of ["0.75.0", "technas/canvas", "new ExamQuestion({ number", "new ExamPanel(", "Shown.LISTEN", "ClockFormat.MINUTES", "ClockFormat.SECONDS", "ClockFormat.NUMBER", "`5 s`",
      "Clock.remaining(", "Bar.remaining(", "say.shown.canvas", "ExamLabels.FRENCH"]) assert.ok(text.includes(said), said);
    const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.75.0\n"));
    assert.ok(top.startsWith("0.75.0\n") && !top.includes("—") && top.includes("technas-python 0.93.0"));
  });
}
