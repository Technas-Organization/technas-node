// Constants before strings, the same in technas-node and technas-python.
//
// test/constants.json is the file tests/constants.json of technas-python, byte for byte. Three guards:
//   1. the constants of this SDK, and their types, are exactly those of the file;
//   2. the names of before 0.59.0 (`Channel.WhatsApp`) and the strings still work;
//   3. no example (README, AGENTS.md, llms.txt, the guide, the models of `technas init`) writes a string where a constant exists.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";

const url = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(url(path), "utf8");
const CONTRACT = JSON.parse(read("test/constants.json"));
/** The same in tests/test_constants_contract.py of technas-python: changing the file means changing both repositories. */
const CONTRACT_SHA256 = "e5e8a7b381aba685d6f0d2e41d93449bf6507054cd908cf1f76db62a8b3ecb02";
/** The module of the Python SDK, then the file of this one. */
const FILES = { bot: "bot.mjs", canvas: "canvas.mjs", credits: "credits.mjs", db: "db.mjs", files: "files.mjs", functions: "functions.js", identity: "identity.js", limits: "limits.js", linking: "linking.mjs", login: "login.js",
  listing: "listing.mjs", names: "names.js", pay: "pay.js", phone: "phone.js", referral: "bot.mjs", sales: "sales.mjs", social: "social.js", web: "web.mjs", whatsapp: "whatsapp.js" };
/** What travels alone with a hosted bot carries its own copy of the names of the AI. */
const COPIES = ["ErrorCode", "FinishReason", "Model", "ResponseFormat", "Role", "Voice"];
const DOCS = ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"];
const CAPITALS = /^[A-Z][A-Z0-9_]*$/;
const textOf = (value) => (value !== null && typeof value === "object" ? String(value.code) : value);

const camel = (name) => name.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** text -> the constant to write. */
const textsOf = (named) => Object.fromEntries([named].flat().flatMap((one) => Object.entries(CONTRACT.constants[one]).reverse()
  .map(([key, value]) => [String(value), `${one.split(".")[1]}.${key}`])));

/** Each string of an example that has a constant. A key between quotes is JSON, which has no constant. */
function stringsIn(text) {
  const found = [];
  const look = (pattern, texts) => {
    for (const one of text.matchAll(pattern)) if (Object.hasOwn(texts, one[2])) found.push({ at: one.index, written: one[0], constant: texts[one[2]] });
  };
  for (const [parameter, named] of Object.entries(CONTRACT.parameters)) {
    const names = [...new Set([parameter, camel(parameter)])].map(escaped).join("|");
    look(new RegExp(`(?<![\\w"'-])(?:${names})\\s*(?:===?|!==?|=|:)\\s*(["'])([^"'\\\\\\n]*)\\1`, "g"), textsOf(named));
  }
  for (const [call, named] of Object.entries(CONTRACT.first_arguments)) look(new RegExp(`\\.${call}\\(\\s*(["'])([^"'\\\\\\n]*)\\1`, "g"), textsOf(named));
  return found.sort((a, b) => a.at - b.at);
}

function filesOf(directory) {
  return readdirSync(url(directory)).sort().flatMap((name) => (statSync(url(`${directory}/${name}`)).isDirectory() ? filesOf(`${directory}/${name}`) : [`${directory}/${name}`]));
}
/** [where, text]: the words and the code of each document, the models of `technas init`, then each text of the guide. */
async function examples() {
  const all = DOCS.map((name) => [name, read(name).replace(/^(\s*)```json\n[\s\S]*?^\s*```$/gm, (block) => block.replace(/[^\n]/g, ""))]);
  all.push(...filesOf("src/templates").filter((name) => /\.m?js$/.test(name)).map((name) => [name, read(name)]));
  const walk = (value, where) => {
    if (typeof value === "string") all.push([where, value]);
    else if (value !== null && typeof value === "object") for (const [key, inside] of Object.entries(value)) walk(inside, `${where}.${key}`);
  };
  walk((await import("../src/guide.js")).GUIDE, "guide");
  return all;
}

test("the contract is the one of technas-python", () => {
  assert.equal(createHash("sha256").update(readFileSync(url("test/constants.json"))).digest("hex"), CONTRACT_SHA256,
    "constants.json changed: copy it to technas-python/tests and write the new hash in both tests.");
});

test("each constant of the contract is here, with the same name and the same value, and none more", async () => {
  for (const [name, members] of Object.entries(CONTRACT.constants)) {
    const [module, kind] = name.split(".");
    const { [kind]: found } = await import(`../src/${FILES[module]}`);
    assert.ok(found, `${name} is missing`);
    assert.deepEqual(Object.fromEntries(Object.keys(members).map((key) => [key, textOf(found[key])])), members, name);
    assert.deepEqual(Object.getOwnPropertyNames(found).filter((key) => CAPITALS.test(key) && !Object.hasOwn(members, key)), [], `${name}: only in Node`);
    assert.ok(Object.isFrozen(found) || typeof found === "function", `${name} is frozen`);
  }
  const bot = await import("../src/bot.mjs");
  const names = await import("../src/names.js");
  for (const kind of COPIES) assert.deepEqual({ ...bot[kind] }, { ...names[kind] }, kind);
});

test("no new list of constants without its place in the contract", async () => {
  const known = new Set(Object.keys(CONTRACT.constants).map((name) => name.split(".")[1]));
  const french = new Set(["Langue", "Periode", "Portee", "Pays", "Categorie", "Unite"]);
  const unknown = [];
  for (const file of new Set(Object.values(FILES))) {
    for (const [name, value] of Object.entries(await import(`../src/${file}`))) {
      if (!/^[A-Z][a-z]/.test(name) || value === null || typeof value !== "object" || known.has(name) || french.has(name)) continue;
      const own = Object.entries(value);
      if (own.length && own.every(([key, one]) => CAPITALS.test(key) && ["string", "number"].includes(typeof one))) unknown.push(`${file}: ${name}`);
    }
  }
  assert.deepEqual(unknown, []);
});

test("the events checked by the code are the constants", async () => {
  const { EVENTS, EventType, GROUPS_EVENT, GROUP_CALLS_EVENT, LIMIT_EVENTS, SALE_EVENTS, SHOW_EVENT, STREAM_EVENT, WEB_EVENT } = await import("../src/functions.js");
  const listed = new Set([...EVENTS, ...LIMIT_EVENTS, ...SALE_EVENTS, WEB_EVENT, STREAM_EVENT, SHOW_EVENT, GROUPS_EVENT, GROUP_CALLS_EVENT]);
  assert.deepEqual([...listed].sort(), Object.values(EventType).sort());
});

test("the types say each constant with its value", () => {
  const types = readdirSync(url("src")).filter((name) => /\.d\.m?ts$/.test(name)).map((name) => read(`src/${name}`)).join("\n");
  for (const [name, members] of Object.entries(CONTRACT.constants)) {
    const kind = name.split(".")[1];
    if (["Country", "Currency"].includes(kind)) continue;                     // classes, checked by their own tests
    const blocks = [...types.matchAll(new RegExp(`export declare const ${kind}: (?:Readonly<)?\\{([\\s\\S]*?)\\}>?;`, "g"))].map((one) => one[1]);
    const missing = (block) => Object.entries(members).filter(([key, value]) => !new RegExp(`\\b${key}: ${escaped(JSON.stringify(value))}(?![\\w"])`).test(block)).map(([key]) => key);
    assert.ok(blocks.length, `${kind} has no type`);
    const best = blocks.map(missing).sort((a, b) => a.length - b.length)[0];
    assert.deepEqual(best, [], `${kind}: not in the types`);
  }
});

test("the names of before 0.59.0 and the strings still work", async () => {
  const { Bot, Channel, Country, KeysEnd, Language, MediaKind, Reply, Timezone, Weekday } = await import("../src/bot.mjs");
  const { Method, Status } = await import("../src/web.mjs");
  const { HandoffBy } = await import("../src/functions.js");
  const { PaymentMethod } = await import("../src/pay.js");
  const { LinkAnswer } = await import("../src/linking.mjs");
  assert.deepEqual([Channel.WhatsApp, KeysEnd.Terminator, Language.FrFR, MediaKind.Image, Timezone.AfricaLome, Weekday.Monday, Method.Get, Status.NotFound, HandoffBy.Failure, PaymentMethod.MobileMoney, LinkAnswer.CodeSent],
    [Channel.WHATSAPP, KeysEnd.TERMINATOR, Language.FR_FR, MediaKind.IMAGE, Timezone.AFRICA_LOME, Weekday.MONDAY, Method.GET, Status.NOT_FOUND, HandoffBy.FAILURE, PaymentMethod.MOBILE_MONEY, LinkAnswer.CODE_SENT]);
  assert.deepEqual(Object.keys(Channel), ["WhatsApp", "Instagram", "Messenger", "Telegram", "TechnasChat", "Phone", "Call"], "each constant is still listed once");
  assert.equal(Timezone.UTC_PLUS_1, Timezone.offset(1));
  for (const options of [{ language: "fr", timezone: "Africa/Lome" }, { language: Language.Fr, timezone: Timezone.AfricaLome }, { language: Language.FR, timezone: Timezone.AFRICA_LOME }]) {
    const bot = new Bot("essai", options);
    bot.onMessage((message) => Reply.text(`${message.country === "TG"} ${message.language}`));
    for (const country of ["TG", Country.TG]) assert.match(JSON.stringify((await bot.testMessage("a", { country })).wire), /true fr/);
  }
});

test("a country is a constant or two letters, everywhere", async () => {
  const { createTechnas } = await import("../src/index.js");
  const countries = [(await import("../src/bot.mjs")).Country.TG, (await import("../src/pay.js")).Country.TG, "TG"];
  const seen = [];
  const t = createTechnas({ secret: "tps_test_a.b", fetch: async (address, init) => { seen.push(`${address} ${init.body ?? ""}`); return new Response("{}", { status: 200 }); } });
  for (const country of countries) {
    await t.functions.messagePrice({ country });
    await t.identity.start({ person: "u", declaredName: "Awa Mensah", country });
  }
  assert.equal(seen.filter((one) => /country=TG|"country":"TG"/.test(one)).length, 6);
});

test("no example writes a string that has a constant", async () => {
  const wrong = (await examples()).flatMap(([where, text]) => stringsIn(text).map(({ at, written, constant }) => `${where}:${text.slice(0, at).split("\n").length}: ${written} -> ${constant}`));
  assert.deepEqual(wrong, [], "write the constant in the examples");
});

test("the guard of the examples sees a wrong one", async () => {
  const constants = (text) => stringsIn(text).map((one) => one.constant);
  assert.deepEqual(constants('await t.llm.chat({ messages: [{ role: "user", content }], responseFormat: "json_object" })'), ["Role.USER", "ResponseFormat.JSON"]);
  assert.deepEqual(constants('if (error.code === "insufficient_credits") return;'), ["ErrorCode.INSUFFICIENT_CREDITS"]);
  assert.deepEqual(constants('Reply.card("kente-vertical", { family: "niveau" })'), ["CardModel.KENTE_VERTICAL", "CardFamily.LEVEL"]);
  // JSON, a free text and a constant are left alone.
  assert.deepEqual(constants('{"role": "user"} language: "Anglais", responseFormat: ResponseFormat.JSON'), []);
  assert.ok((await examples()).length > 100);
});
