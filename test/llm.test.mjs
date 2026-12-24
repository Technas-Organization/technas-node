// Le module llm : chaque méthode, son verbe, son chemin, son corps, et ses erreurs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTechnas } from "../src/index.js";
import { Model, TechnasError, createTechnasLlm } from "../src/llm.js";
import { Model as SameModel, Voice } from "../src/index.js";
import { TechnasError as WhatsAppError } from "../src/whatsapp.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const BASE = "https://pay-api.technas.fr";
const MODEL = "claude-haiku-4-5";
const MESSAGES = [
  { role: "system", content: "Tu résumes en une phrase." },
  { role: "user", content: "Le salon ouvre du lundi au samedi, de 8 h à 19 h, et ferme le dimanche." },
];
const COMPLETION = {
  id: "chatcmpl-42", model: MODEL,
  choices: [{ index: 0, message: { role: "assistant", content: "Ouvert du lundi au samedi, 8 h - 19 h." }, finish_reason: "stop" }],
  usage: { prompt_tokens: 31, completion_tokens: 12, total_tokens: 43 },
  credits_charged: 6,
};

// Un faux serveur qui note chaque requête et rend la réponse prévue.
function server(reply = () => ({ status: 200, body: {} })) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { url: u.href, origin: u.origin, path: u.pathname, method: init.method, headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body } = reply(req);
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, fetch };
}

const llm = (fetch) => createTechnasLlm({ secret: SECRET, fetch });

test("models: GET /v1/llm/models, the key as Bearer", async () => {
  const s = server(() => ({ status: 200, body: { models: [{ id: MODEL }] } }));
  const out = await llm(s.fetch).models();
  assert.equal(s.seen.length, 1);
  assert.equal(s.seen[0].method, "GET");
  assert.equal(s.seen[0].url, `${BASE}/v1/llm/models`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].body, undefined);
  assert.deepEqual(out, { models: [{ id: MODEL, creditsPer1kInput: 0, creditsPer1kOutput: 0 }], default: null });
});

test("balance: GET /v1/llm/balance, a negative balance stays negative", async () => {
  const s = server(() => ({ status: 200, body: { balance: -4.5, unit: "ai_tokens" } }));
  const out = await llm(s.fetch).balance();
  assert.equal(s.seen[0].method, "GET");
  assert.equal(s.seen[0].url, `${BASE}/v1/llm/balance`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.deepEqual(out, { balance: -4.5, unit: "ai_tokens" });
});

test("chat: POST /v1/llm/chat/completions with the body in snake_case", async () => {
  const s = server(() => ({ status: 200, body: COMPLETION }));
  const out = await llm(s.fetch).chat({ model: MODEL, messages: MESSAGES, maxTokens: 200, temperature: 0.2,
    responseFormat: "json_object" });
  assert.equal(s.seen.length, 1);
  assert.equal(s.seen[0].method, "POST");
  assert.equal(s.seen[0].url, `${BASE}/v1/llm/chat/completions`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(s.seen[0].headers["Content-Type"], "application/json");
  assert.deepEqual(s.seen[0].body, { model: MODEL, messages: MESSAGES, max_tokens: 200, temperature: 0.2,
    response_format: { type: "json_object" } });
  assert.deepEqual(out, {
    id: "chatcmpl-42", model: MODEL, content: "Ouvert du lundi au samedi, 8 h - 19 h.", finishReason: "stop",
    usage: { promptTokens: 31, completionTokens: 12, totalTokens: 43 }, creditsCharged: 6, raw: COMPLETION,
  });
});

test("chat: without options, the body carries model and messages only", async () => {
  const s = server(() => ({ status: 200, body: COMPLETION }));
  await llm(s.fetch).chat({ model: MODEL, messages: [{ role: "user", content: "Bonjour" }] });
  assert.deepEqual(s.seen[0].body, { model: MODEL, messages: [{ role: "user", content: "Bonjour" }] });
  // `{ type }` vaut la chaîne ; les bornes passent.
  await llm(s.fetch).chat({ model: MODEL, messages: MESSAGES, maxTokens: 1, temperature: 0, responseFormat: { type: "text" } });
  await llm(s.fetch).chat({ model: MODEL, messages: Array(100).fill(MESSAGES[1]), maxTokens: 4096, temperature: 2 });
  assert.deepEqual(s.seen[1].body.response_format, { type: "text" });
  assert.equal(s.seen[1].body.max_tokens, 1);
  assert.equal(s.seen[1].body.temperature, 0);
  assert.equal(s.seen[2].body.max_tokens, 4096);
  assert.equal(s.seen[2].body.messages.length, 100);
});

test("402 insufficient_credits: a TechnasError, status 402, never retryable", async () => {
  const s = server(() => ({ status: 402, body: { code: "insufficient_credits", message: "Not enough AI credits" } }));
  await assert.rejects(llm(s.fetch).chat({ model: MODEL, messages: MESSAGES }), (e) => {
    assert.ok(e instanceof TechnasError);
    assert.equal(e.code, "insufficient_credits");
    assert.equal(e.status, 402);
    assert.equal(e.retryable, false);
    return true;
  });
  // Sans corps lisible, le statut 402 reste.
  const bare = async () => new Response("", { status: 402 });
  await assert.rejects(llm(bare).chat({ model: MODEL, messages: MESSAGES }), (e) => e.status === 402 && e.retryable === false);
});

test("422 invalid_request and unknown_model: the refused fields in errors", async () => {
  const errors = [{ field: "messages", message: "too long" }];
  const s = server(() => ({ status: 422, body: { code: "invalid_request", message: "Invalid request", errors } }));
  await assert.rejects(llm(s.fetch).chat({ model: MODEL, messages: MESSAGES }), (e) => {
    assert.equal(e.code, "invalid_request");
    assert.equal(e.status, 422);
    assert.deepEqual(e.errors, errors);
    assert.equal(e.retryable, false);
    return true;
  });
  const u = server(() => ({ status: 422, body: { code: "unknown_model", message: "Unknown model" } }));
  await assert.rejects(llm(u.fetch).chat({ model: "gpt-x", messages: MESSAGES }), (e) => e.code === "unknown_model" && e.status === 422);
});

test("404 ai_not_available, 503 and 429: typed, the last two retryable", async () => {
  const s404 = server(() => ({ status: 404, body: { code: "ai_not_available", message: "No app behind this key" } }));
  await assert.rejects(llm(s404.fetch).balance(), (e) => e.code === "ai_not_available" && e.status === 404 && !e.retryable);
  const s503 = server(() => ({ status: 503, body: { code: "unavailable", message: "AI unreachable" } }));
  await assert.rejects(llm(s503.fetch).chat({ model: MODEL, messages: MESSAGES }),
    (e) => e instanceof TechnasError && e.code === "unavailable" && e.status === 503 && e.retryable === true);
  const s429 = server(() => ({ status: 429, body: { code: "rate_limited", message: "Slow down" } }));
  await assert.rejects(llm(s429.fetch).models(), (e) => e.code === "rate_limited" && e.retryable === true);
  const down = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(llm(down).models(), (e) => e.code === "unavailable" && e.status === 0 && e.retryable);
});

test("a wrong request is refused before any network call", async () => {
  const s = server(() => ({ status: 200, body: COMPLETION }));
  const l = llm(s.fetch);
  const ok = { model: MODEL, messages: MESSAGES };
  const bad = [
    [null, "request"], ["Bonjour", "request"], [[], "request"],
    [{ ...ok, model: "" }, "model"], [{ ...ok, model: "  " }, "model"], [{ ...ok, model: 3 }, "model"], [{ ...ok, model: null }, "model"],
    [{ model: MODEL }, "messages"], [{ ...ok, messages: [] }, "messages"], [{ ...ok, messages: "Bonjour" }, "messages"],
    [{ ...ok, messages: Array(101).fill(MESSAGES[1]) }, "messages"],
    [{ ...ok, messages: [null] }, "messages[0]"],
    [{ ...ok, messages: [{ role: "tool", content: "x" }] }, "messages[0].role"],
    [{ ...ok, messages: [MESSAGES[1], { role: "developer", content: "x" }] }, "messages[1].role"],
    [{ ...ok, messages: [{ content: "x" }] }, "messages[0].role"],
    [{ ...ok, messages: [{ role: "user", content: ["x"] }] }, "messages[0].content"],
    [{ ...ok, messages: [{ role: "user" }] }, "messages[0].content"],
    [{ ...ok, maxTokens: 0 }, "maxTokens"], [{ ...ok, maxTokens: 4097 }, "maxTokens"], [{ ...ok, maxTokens: 1.5 }, "maxTokens"],
    [{ ...ok, maxTokens: "200" }, "maxTokens"],
    [{ ...ok, temperature: -0.1 }, "temperature"], [{ ...ok, temperature: 2.01 }, "temperature"],
    [{ ...ok, temperature: Number.NaN }, "temperature"], [{ ...ok, temperature: "1" }, "temperature"],
    [{ ...ok, responseFormat: "json" }, "responseFormat"], [{ ...ok, responseFormat: { type: "xml" } }, "responseFormat"],
    [{ ...ok, stream: true }, "stream"], [{ ...ok, max_tokens: 200 }, "max_tokens"],
  ];
  for (const [request, field] of bad) {
    await assert.rejects(l.chat(request), (e) => {
      assert.ok(e instanceof TechnasError);
      assert.equal(e.code, "invalid_request");
      assert.equal(e.status, 0);
      assert.equal(e.errors[0]?.field, field);
      return true;
    }, `refused: ${JSON.stringify(request)?.slice(0, 80)}`);
  }
  assert.equal(s.seen.length, 0, "nothing left the server");
});

test("a missing secret fails at the first call, never at import", async () => {
  const before = [process.env.TECHNAS_SECRET, process.env.TECHNAS_PAY_SECRET];
  delete process.env.TECHNAS_SECRET;
  delete process.env.TECHNAS_PAY_SECRET;
  try {
    const s = server();
    const l = createTechnasLlm({ fetch: s.fetch });
    await assert.rejects(l.balance(), (e) => e.code === "invalid_secret" && !e.message.includes("tps_"));
    assert.equal(s.seen.length, 0);
  } finally {
    if (before[0] !== undefined) process.env.TECHNAS_SECRET = before[0];
    if (before[1] !== undefined) process.env.TECHNAS_PAY_SECRET = before[1];
  }
});

test("one TechnasError class for whatsapp and llm", () => {
  assert.equal(TechnasError, WhatsAppError);
});

test("technas.llm shares the secret and the base URL of the full client", async () => {
  const s = server(() => ({ status: 200, body: { balance: 150, unit: "ai_tokens" } }));
  const t = createTechnas({ secret: SECRET, baseUrl: "https://example.test/", fetch: s.fetch });
  assert.equal(t.llm, t.llm, "created once");
  assert.equal(t.llm.testMode, true);
  assert.deepEqual(await t.llm.balance(), { balance: 150, unit: "ai_tokens" });
  assert.equal(s.seen[0].url, "https://example.test/v1/llm/balance");
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
});

// ── Les noms de Technas : Model ──────────────────────────────────────────────────────────────

test("Model: the names of Technas, never a provider's identifier, and frozen", () => {
  assert.equal(Model, SameModel);
  assert.deepEqual({ ...Model }, { FAST: "technas-fast", BALANCED: "technas-balanced", EXPERT: "technas-expert",
    CLAUDE_HAIKU_4_5: "technas/claude-haiku-4-5", CLAUDE_SONNET_4_6: "technas/claude-sonnet-4-6", CLAUDE_OPUS_4_7: "technas/claude-opus-4-7",
    CLAUDE_HAIKU_5_5: "technas/claude-haiku-5-5", CLAUDE_SONNET_5_6: "technas/claude-sonnet-5-6" });
  assert.ok(Object.isFrozen(Model) && Object.isFrozen(Voice));
  assert.throws(() => { "use strict"; Model.FAST = "claude-haiku-4-5"; }, TypeError);
});

test("chat and stream: a Model constant is sent as its name, no model sends none", async () => {
  const s = server(() => ({ status: 200, body: { ...COMPLETION, model: "technas-fast" } }));
  const l = llm(s.fetch);
  await l.chat({ model: Model.BALANCED, messages: MESSAGES });
  const out = await l.chat({ messages: MESSAGES });
  assert.deepEqual(s.seen[0].body, { model: "technas-balanced", messages: MESSAGES });
  assert.deepEqual(s.seen[1].body, { messages: MESSAGES });        // le défaut est le choix de Technas
  assert.equal(out.model, "technas-fast");
  const bare = server(() => ({ status: 200, body: { choices: [] } }));
  assert.equal((await llm(bare.fetch).chat({ messages: MESSAGES })).model, null);
});

test("models: the price of each name in credits, and the default", async () => {
  const s = server(() => ({ status: 200, body: { default: "technas-fast", models: [
    { id: "technas-fast", credits_per_1k_input: 2, credits_per_1k_output: 10 },
    { id: "technas-expert", credits_per_1k_input: 10, credits_per_1k_output: 50 }] } }));
  assert.deepEqual(await llm(s.fetch).models(), { default: "technas-fast", models: [
    { id: Model.FAST, creditsPer1kInput: 2, creditsPer1kOutput: 10 },
    { id: Model.EXPERT, creditsPer1kInput: 10, creditsPer1kOutput: 50 }] });
});
