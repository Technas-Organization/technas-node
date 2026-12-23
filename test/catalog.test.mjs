// The catalog of models with their prices (`t.llm.catalog()`), and the packs of messages, which are gone
// (`t.functions.buyPack`). The cases are the ones of technas-python (tests/test_llm.py, tests/test_user_limits.py).
// Then the hand-written types: what the client and the bot offer is declared. A fake fetch, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { TechnasError } from "../src/functions.js";
import { LimitReached, Model, createTechnas } from "../src/index.js";
import { SECRET } from "./helpers.mjs";

function client(status, body) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ method: init.method, path: new URL(url).pathname, body: init.body });
    return new Response(JSON.stringify(body), { status });
  };
  return { t: createTechnas({ secret: SECRET, fetch }), seen };
}
const read = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

test("the catalog gives the price of each name in credits, and says the default", async () => {
  const { t, seen } = client(200, { default: "technas-fast", models: [
    { id: "technas-fast", credits_per_1k_input: 2, credits_per_1k_output: 10 },
    { id: "technas-expert", credits_per_1k_input: 10, credits_per_1k_output: 50 }, { id: "old" }, null, { name: "without id" }] });
  const catalog = await t.llm.catalog();
  assert.deepEqual(catalog, [
    { id: Model.FAST, creditsPer1kInput: 2, creditsPer1kOutput: 10, default: true },
    { id: Model.EXPERT, creditsPer1kInput: 10, creditsPer1kOutput: 50, default: false },
    { id: "old", creditsPer1kInput: 0, creditsPer1kOutput: 0, default: false }]);
  assert.ok(catalog.every(Object.isFrozen));
  assert.deepEqual(seen, [{ method: "GET", path: "/v1/llm/models", body: undefined }]);
  assert.deepEqual(await client(200, {}).t.llm.catalog(), []);
  await assert.rejects(client(429, { code: "rate_limited" }).t.llm.catalog(), LimitReached);
});

test("packs are gone: buyPack says what to read instead, calls nothing and pays nothing", async () => {
  const { t, seen } = client(200, {});
  await assert.rejects(t.functions.buyPack("africa", "order-1"),
    (error) => error instanceof TechnasError && error.code === "gone" && error.retryable === false && error.message.includes("messagePrice"));
  await assert.rejects(t.functions.buyPack(), (error) => error.code === "gone");
  assert.deepEqual(seen, []);
});

test("each method of t.functions and t.llm is declared in its types", () => {
  const { t } = client(200, {});
  const body = (source, name) => source.slice(source.indexOf(`export interface ${name} {`)).split("\n}")[0];
  const undeclared = (api, types) => Object.entries(Object.getOwnPropertyDescriptors(api)).filter(([name, { value, get }]) => (get
    ? !new RegExp(`^  readonly ${name}:`, "m").test(types)
    : typeof value === "function" ? !new RegExp(`^  ${name}\\(`, "m").test(types)
      : !new RegExp(`^  ${name}: \\{`, "m").test(types) || Object.keys(value).some((method) => !new RegExp(`^    ${method}\\(`, "m").test(types)))).map(([name]) => name);
  assert.deepEqual(undeclared(t.functions, body(read("functions.d.ts"), "TechnasFunctions")), []);
  assert.deepEqual(undeclared(t.llm, body(read("llm.d.ts"), "TechnasLlm")), []);
  assert.deepEqual(undeclared({ nothing() {} }, body(read("llm.d.ts"), "TechnasLlm")), ["nothing"]);
});

test("each code a BotError carries in technas/bot is in BotErrorCode", () => {
  const codes = new Set([...read("bot.mjs").matchAll(/(?:new BotError|super)\("([a-z_]+)"/g)].map((found) => found[1]));
  assert.ok(codes.size >= 14 && codes.has("invalid_profile") && codes.has("invalid_setting"));
  const declared = read("bot.d.mts").split("export type BotErrorCode =")[1].split(";")[0];
  assert.deepEqual([...codes].filter((code) => !declared.includes(`"${code}"`)), []);
});
