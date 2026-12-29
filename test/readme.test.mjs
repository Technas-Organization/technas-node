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

test("the guard sees the six modules, the bot entry and the constants", () => {
  assert.deepEqual(ENTRIES, ["accounts", "bot", "canvas", "channels", "credits", "db", "files", "functions", "identity", "images", "linking", "listing", "llm", "login", "menus", "pay", "phone", "sales", "social", "speech", "stream", "web", "whatsapp"]);
  // `technas/bot` et `technas/web` sont des entrées du paquet, pas des produits du client : c'est ce avec quoi on écrit le code hébergé.
  // `technas/stream` non plus : le lecteur du flux d'un appel tourne sur le serveur du client, sans le secret Technas.
  assert.deepEqual(PRODUCTS, ENTRIES.filter((e) => e !== "bot" && e !== "canvas" && e !== "channels" && e !== "credits" && e !== "db" && e !== "files" && e !== "web" && e !== "listing" && e !== "linking" && e !== "menus" && e !== "sales" && e !== "stream" && e !== "login"));
  assert.deepEqual(CONSTANTS, ["AudioFormat", "ErrorCode", "FinishReason", "ImageProvider", "Limit", "LimitReached", "Model", "Period", "ResponseFormat", "Role", "Voice"]);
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
  assert.ok(read("llms.txt").includes("Recettes") && read("llms.txt").includes("dix produits"));
  assert.ok(text.includes("dix produits"));
  assert.ok(["quatre", "cinq", "six", "sept", "huit", "neuf"].every((n) => !text.includes(`${n} produits`)));
});


// Les fonctions hébergées : du dossier vide au retour en arrière, dans chaque fichier que lit un développeur ou son agent.
const COMMANDS = ["technas guide", "technas run", "technas check", "technas upgrade", "TECHNAS_NO_UPDATE_CHECK", "technas init", "technas deploy", "technas list", "technas versions", "technas tracks", "technas promote", "technas rollback", "technas secrets set",
  "technas secrets unset", "technas secrets list", "technas settings set", "technas settings unset", "technas settings list", "technas profile get", "technas profile delete", "technas profile export", "technas profile erase", "technas logs", "technas invoke", "technas remove", "technas handoffs", "technas handback", "technas mcp"];
const METHODS = Object.keys(createTechnas({ secret: "tps_test_pk_x.whsec_y" }).functions).filter((k) => k !== "testMode" && k !== "secrets" && k !== "settings" && k !== "profiles" && k !== "listing" && k !== "channels" && k !== "sales");

for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
  test(`${name}: hosted functions, every command and every method, open to every account, and nothing about what runs behind`, () => {
    const text = read(name);
    assert.deepEqual(METHODS.sort(), ["addTesters", "buyPack", "countries", "deploy", "envelope", "get", "handBack", "handBackAll", "handoffs", "invoke", "list", "logs", "messagePrice", "messagePrices", "promote", "remove", "rollback", "setAlerts", "setAutoTopUp", "setCountries", "setDailyCap", "tracks"]);
    assert.deepEqual(COMMANDS.filter((c) => !text.includes(c)), []);
    assert.deepEqual([...METHODS, "secrets.put", "settings.set", "channels.link", "channels.list", "profiles.get", "profiles.export", "listing.get", "listing.put", "listing.remove", "sales.get", "sales.open", "sales.close", "sales.history", "sales.receipt", "sales.refund"].filter((m) => !text.includes(`functions.${m}(`) && !text.includes(`\`${m}\``)), []);
    for (const word of ["technas.json", "handle(event, ctx)", "whatsapp.message", "connector.tool", "fonction", "fonctions", "fn__",
      "repli", "reseau", "node_modules", "unavailable", "invalid_function", "--json", "replyWithFunction", "aiWithFunctions"]) {
      assert.ok(text.includes(word), `${word} is missing`);
    }
    assert.ok(text.toLowerCase().includes("outbound network is open, declare your hosts in `reseau`"));
    assert.ok(!text.includes("not in the pilot") && !text.includes("pas encore dans le pilote"), "hosted bots are open to every account");
    // Dépôt public : pas de tiret cadratin, et ce qui tourne derrière ne regarde personne.
    assert.ok(!text.includes("\u2014"));
    assert.deepEqual(["AWS", "Lambda", "Amazon"].filter((w) => text.includes(w)), []);
  });
}

// 0.7.0 : les appels vocaux et les points de reprise sur notre IA, avec des objets, et ce qui n'existe pas encore dit franchement.
for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
  test(`${name}: voice calls and the steps around the AI, with objects, their fallbacks, and what does not exist yet`, () => {
    const text = read(name);
    for (const word of ["bot.onCallStart(", "bot.onCallSpeech(", "bot.onCallEnd(", "new Say(", ".hangup()", ".handoff()", "bot.instructions(", "bot.beforeReply(", "bot.onToolCall(",
      "call.allow()", "call.deny(", "call.replace(", "bot.afterReply(", "bot.onUnknown(", "message.reason", "testCallSpeech(", "testToolCall(", "--call-start", "--call-speech",
      "--call-end", "--before-reply", "--tool-call", "--after-reply", "--unknown", "silence", "no_credits", "consignes"]) {
      assert.ok(text.includes(word), `${word} is missing`);
    }
    assert.ok(!text.includes("technas-node#v") || text.includes(`technas-node#v${pkg.version}`), "the install line names this version");
    const english = name === "README.md";
    for (const [en, fr] of [["opened account by account by Technas", "ouverts compte par compte par Technas"], ["The voice is a model", "a voix est un modèle"],
      ["not transferred to a phone", "pas transféré vers un téléphone"], ["never in their place", "jamais à leur place"],
      ["are not shown and cannot be changed", /ne sont (pas|ni) montrées/], ["The tool is **not** called", /l'outil n'est \*{0,2}(pas|PAS)\*{0,2} appelé/i]]) {
      const wanted = english ? en : fr;
      assert.ok(wanted instanceof RegExp ? wanted.test(text) : text.includes(wanted), `${wanted} is missing`);
    }
    // Le format du fil ne se montre que dans sa sous-section : avant elle, que des objets.
    const title = english ? "### The wire format" : name === "llms.txt" ? "Format du fil" : "### Le format du fil";
    const before = text.slice(0, text.indexOf(title));
    assert.ok(before.length > 1000 && before.length < text.length, "the wire format has its own section");
    for (const word of ['"dire"', "{ dire", '"passer"', "passer: true", '"decision"', "raccrocher", "permettre"]) assert.ok(!before.includes(word), `${word} before the wire format`);
    assert.ok(!text.includes("\u2014"));
  });
}
