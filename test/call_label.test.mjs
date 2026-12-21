// What a paid call was for: `label` on llm.chat/stream, and a bot run that labels the calls of ctx.technas with the
// bot, the person and the message. Read by the Console instead of "AI by the API" (21/12/2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTechnasLlm } from "../src/llm.js";
import { Bot } from "../src/bot.mjs";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const ANSWER = { choices: [{ message: { content: "ok" } }], credits_charged: 1 };
const said = (headers) => Object.fromEntries(Object.entries(headers ?? {})
  .filter(([k]) => k.toLowerCase().startsWith("x-technas-")).map(([k, v]) => [k.slice(10).toLowerCase(), decodeURIComponent(v)]));

function server() {
  const seen = [];
  const fetch = async (_url, init) => {
    seen.push(init);
    return new Response(JSON.stringify(ANSWER), { status: 200 });
  };
  return { seen, fetch };
}

test("llm.chat: a label goes in a header, never in the body; one line of 80 characters at most", async () => {
  const s = server();
  const llm = createTechnasLlm({ secret: SECRET, fetch: s.fetch });
  await llm.chat({ messages: [{ role: "user", content: "x" }] });
  await llm.chat({ messages: [{ role: "user", content: "x" }], label: "correction d'une réponse" });
  await llm.chat({ messages: [{ role: "user", content: "x" }], label: "a\nb " + "x".repeat(200) });
  assert.deepEqual(said(s.seen[0].headers), {});
  assert.deepEqual(said(s.seen[1].headers), { label: "correction d'une réponse" });
  assert.ok(!("label" in JSON.parse(s.seen[1].body)));
  assert.equal(said(s.seen[2].headers).label.length, 80);
  assert.ok(said(s.seen[2].headers).label.startsWith("a b x"));
});

test("a bot run labels the calls of ctx.technas with the bot, the person and the message", async () => {
  const seen = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    seen.push(init);
    return new Response(JSON.stringify(ANSWER), { status: 200 });
  };
  try {
    const bot = new Bot("anglais_niveau", { sdk: true }).onMessage(async (message, ctx) => {
      await ctx.technas.llm.chat({ messages: [{ role: "user", content: message.text }], label: "bilan vocal" });
      return "ok";
    });
    const raw = { secrets: { TECHNAS_SECRET: SECRET }, log() {} };
    await bot.handle({ type: "whatsapp.message", from: "22890123456", name: "Kodjo", id: "wamid.42", text: "hi" }, raw);
    await bot.handle({ type: "whatsapp.message", from: "22890123456", id: "wamid.43", text: "hi" }, raw);
  } finally {
    globalThis.fetch = before;
  }
  assert.deepEqual(said(seen[0].headers), { label: "bilan vocal", source: "anglais_niveau", person: "Kodjo", exchange: "wamid.42" });
  // No name: the number goes, and Technas masks it before writing it down.
  assert.deepEqual(said(seen[1].headers), { label: "bilan vocal", source: "anglais_niveau", person: "22890123456", exchange: "wamid.43" });
});
