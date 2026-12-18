// A choice typed instead of tapped (« changer langue » for « Changer de langue »): the rule of the Technas hub,
// played the same way here. The table of cases is a copy of the hub's, kept as it is: same rule, same answers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { match, normalize, ratio } from "../src/typed_choice.js";

const TABLE = JSON.parse(readFileSync(new URL("./typed_choice_cases.json", import.meta.url), "utf8"));
const LISTS = Object.fromEntries(Object.entries(TABLE.listes).map(([name, options]) => [name, options.map(([id, title]) => ({ id, title }))]));
// The hub names its steps in French; the same steps here.
const HOW = { egal: "equal", repere: "mark", contenu: "inside", debut: "start", proche: "close" };

for (const c of TABLE.cas) {
  test(`table: ${c.liste}: ${c.texte}${c.cite ? " (quoted)" : ""}`, () => {
    const found = match(c.texte, LISTS[c.liste], { quoted: Boolean(c.cite) });
    assert.equal(found ? found.option.id : null, c.attendu);
    if (found && HOW[c.comment]) assert.equal(found.how, HOW[c.comment]);
  });
}

test("ratio is Python's difflib ratio", () => {
  // Measured with Python 3: SequenceMatcher(None, a, b).ratio()
  const measured = [["conversion", "conversation", 0.909], ["changer de lampe", "changer de langue", 0.848],
    ["chnger d lng", "changer de langue", 0.828], ["abcd", "bcda", 0.75], ["", "", 1], ["aaab", "abaa", 0.5]];
  for (const [a, b, expected] of measured) assert.equal(Math.round(ratio(a, b) * 1000) / 1000, expected, `${a} / ${b}`);
});

test("normalize", () => {
  assert.equal(normalize("  🌍 Changer   de LANGUE !! "), "changer de langue");
  assert.equal(normalize("Œuvre, déjà-vu… Straße"), "oeuvre deja vu strasse");
});

import { Bot, Choice, Reply } from "../src/bot.mjs";
import { messageEvent } from "../src/functions.js";

const langues = () => {
  const bot = new Bot("langues");
  bot.onMessage(() => Reply.choices("Ton choix ?", new Choice("revision", "Révision du jour"), new Choice("langue", "🌍 Changer de langue")));
  bot.onChoice("langue", (message) => Reply.text(`choice=${message.choice} text=${message.text} typed=${message.choiceTyped}`));
  return bot;
};

test("testMessage after a result reads the typed title as the tap", async () => {
  const bot = langues();
  const menu = await bot.testMessage("menu");
  const next = await bot.testMessage("changer langue", { state: menu.state, after: menu });
  assert.deepEqual(next.reply.texts, ["choice=langue text=🌍 Changer de langue typed=changer langue"]);
  const plain = await bot.testMessage("changer langue", { state: menu.state });
  assert.equal(plain.reply.options.length, 2);           // without `after`: a text, the menu again
});

test("freeText: what is typed always arrives as it is", async () => {
  const bot = new Bot("dictee");
  bot.onMessage((message) => (message.choice === "terminer" ? Reply.text("fini")
    : Reply.text(`reçu : ${message.text}`).choices("Écris la phrase, ou :", { terminer: "Terminer" }, { freeText: true })));
  const first = await bot.testMessage("go");
  assert.equal(first.reply.freeText, true);
  assert.equal(first.reply.toWire().actions.at(-1).libre, true);
  const next = await bot.testMessage("terminer", { after: first });
  assert.equal(next.reply.texts[0], "reçu : terminer");
  assert.throws(() => Reply.choices("x", { a: "A" }, { freeText: "yes" }));
  assert.equal(Reply.choices("x", { a: "A" }).freeText, false);
});

test("the event says what was typed, only with a choice", () => {
  assert.equal(messageEvent("🌍 Changer de langue", { choice: "langue", choiceTyped: "changer langue" }).choice_typed, "changer langue");
  assert.equal("choice_typed" in messageEvent("x", { choiceTyped: "ignored" }), false);
});

test("the docs and the types say it: choiceTyped, freeText, after", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "src/bot.d.mts", "src/guide.js"]) {
    for (const said of ["choiceTyped", "freeText", "after"]) assert.ok(read(name).includes(said), `${name}: ${said}`);
  }
  assert.ok(read("src/functions.d.ts").includes("choiceTyped"));
});
