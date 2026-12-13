// Les README suivent le code : un module ajouté au paquet et oublié dans un README (anglais, français),
// dans AGENTS.md ou dans llms.txt échoue ici. Jonas, 13/12/2026 : le README d'un SDK présentait encore
// les paiements et les comptes seuls, deux versions après WhatsApp, l'IA et la voix.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as entry from "../src/index.js";
import { createTechnas } from "../src/index.js";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const pkg = JSON.parse(read("package.json"));
// Les modules viennent du paquet lui-même : ses entrées (`technas/pay`…) et les produits du client.
const ENTRIES = Object.keys(pkg.exports).filter((k) => k !== ".").map((k) => k.slice(2)).sort();
const PRODUCTS = Object.keys(Object.getOwnPropertyDescriptors(createTechnas({ secret: "tps_test_pk_x.whsec_y" }))).sort();
const CONSTANTS = Object.keys(entry).filter((k) => /^[A-Z][a-z]/.test(k)).sort();

test("the guard sees the five modules and the constants", () => {
  assert.deepEqual(ENTRIES, ["accounts", "llm", "pay", "speech", "whatsapp"]);
  assert.deepEqual(PRODUCTS, ENTRIES);
  assert.deepEqual(CONSTANTS, ["Key", "Model", "Voice"]);
});

for (const name of ["README.md", "README.fr.md"]) {
  test(`${name}: every module is in the opening, the first example and the table of packages`, () => {
    const text = read(name);
    const start = text.indexOf("```js");
    const intro = text.slice(0, start);
    const example = text.slice(start, text.indexOf("```", start + 3));
    const words = name === "README.md" ? ["Payments", "accounts", "WhatsApp", "AI", "voice"]
      : ["paiements", "comptes", "WhatsApp", "IA", "voix"];
    assert.deepEqual(words.filter((w) => !intro.includes(w)), [], "the opening names every family");
    assert.ok(intro.includes("https://technas.fr/sdk"));
    assert.deepEqual(PRODUCTS.filter((p) => !example.includes(`t.${p}.`)), [], "the first example uses every product");
    const rows = text.split("\n").filter((line) => line.startsWith("| "));
    assert.deepEqual(ENTRIES.filter((e) => !rows.some((r) => r.includes(`"technas/${e}"`))), [], "a row per entry point");
    assert.deepEqual(CONSTANTS.filter((c) => !text.includes(`${c}.`)), [], "the constants are shown");
    assert.ok(text.includes(`technas-node#v${pkg.version}`), "the install line is this version");
  });
}

for (const name of ["AGENTS.md", "llms.txt"]) {
  test(`${name}: every module and every constant is named`, () => {
    const text = read(name);
    assert.deepEqual(ENTRIES.filter((e) => !text.includes(`technas/${e}`) && !text.includes(`.${e}.`)), []);
    assert.deepEqual(CONSTANTS.filter((c) => !text.includes(`${c}.`)), []);
  });
}

// Les agents de code des clients lisent AGENTS.md : il part du besoin, et dit ce qui n'existe pas.
test("AGENTS.md: seven recipes by need, each saying what works in test and what needs Technas", () => {
  const text = read("AGENTS.md");
  const start = text.indexOf("## Recettes : partir du besoin");
  assert.ok(start > 0);
  const recipes = text.slice(start, text.indexOf("\n## ", start + 1));
  const rows = recipes.split("\n").filter((line) => /^\| [1-7] \|/.test(line));
  assert.equal(rows.length, 7);
  for (const row of rows) assert.equal(row.split("|").filter((c) => c.trim()).length, 5, row);
  assert.ok(rows[6].includes("pas dans le SDK"));
  assert.ok(recipes.includes("Automatiser un process d'entreprise"));
  assert.deepEqual(PRODUCTS.filter((p) => !recipes.includes(`technas.${p}.`) && p !== "whatsapp"), []);
  assert.ok(recipes.includes("technas.whatsapp.flows.validate"));
  assert.ok(read("llms.txt").includes("Recettes") && read("llms.txt").includes("cinq produits"));
  assert.ok(!text.includes("quatre produits"));
});

