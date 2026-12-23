// Les modules speech et llm.stream : chaque méthode, son verbe, son chemin, son corps, ses erreurs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTechnas } from "../src/index.js";
import { createTechnasLlm } from "../src/llm.js";
import { TechnasError, createTechnasSpeech } from "../src/speech.js";
import { TechnasError as WhatsAppError } from "../src/whatsapp.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const BASE = "https://pay-api.technas.fr";
const MESSAGES = [{ role: "user", content: "Bonjour" }];

// Un faux serveur qui note chaque requête (le corps tel qu'il part) et rend la réponse prévue.
function server(reply) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    seen.push({ url: u.href, path: u.pathname, method: init.method, headers: init.headers, body: init.body });
    return reply(seen.at(-1));
  };
  return { seen, fetch };
}
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const speech = (fetch, more = {}) => createTechnasSpeech({ secret: SECRET, fetch, ...more });
const refused = async (run, code, status = 0) => {
  await assert.rejects(run, (e) => e instanceof TechnasError && e.code === code && e.status === status);
};

test("transcribe: POST multipart to /v1/speech/transcriptions, the key as Bearer, no model", async () => {
  const s = server(() => json({ text: "Bonjour.", language: "fr", duration_seconds: 4.15, credits_charged: 1 }));
  const out = await speech(s.fetch).transcribe({ audio: new TextEncoder().encode("OggS-son"), filename: "note.ogg",
    contentType: "audio/ogg", language: "fr", prompt: "Technas" });
  assert.deepEqual(out, { text: "Bonjour.", language: "fr", durationSeconds: 4.15, creditsCharged: 1 });
  const [req] = s.seen;
  assert.equal(req.method, "POST");
  assert.equal(req.url, `${BASE}/v1/speech/transcriptions`);
  assert.equal(req.headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(req.headers["Content-Type"], undefined, "fetch sets the multipart boundary itself");
  assert.ok(req.body instanceof FormData);
  assert.deepEqual([...req.body.keys()].sort(), ["file", "language", "prompt"]);
  const file = req.body.get("file");
  assert.equal(file.name, "note.ogg");
  assert.equal(file.type, "audio/ogg");
  assert.equal(await file.text(), "OggS-son");
  assert.equal(req.body.get("language"), "fr");
});

test("transcribe: a Blob and an ArrayBuffer are sent, optional fields are left out", async () => {
  const s = server(() => json({ text: "a" }));
  const out = await speech(s.fetch).transcribe({ audio: new Blob(["son"], { type: "audio/wav" }) });
  assert.deepEqual(out, { text: "a", language: null, durationSeconds: 0, creditsCharged: 0 });
  await speech(s.fetch).transcribe({ audio: new TextEncoder().encode("son").buffer });
  for (const req of s.seen) {
    assert.deepEqual([...req.body.keys()], ["file"]);
    assert.equal(await req.body.get("file").text(), "son");
  }
  assert.equal(s.seen[0].body.get("file").type, "audio/wav");
});

test("transcribe: a wrong request is refused before any network call", async () => {
  const s = server(() => json({}));
  const bytes = new Uint8Array([1, 2, 3]);
  const wrong = [[undefined, "request"], [{ audio: "note.ogg" }, "audio"], [{ audio: new Uint8Array(0) }, "audio"],
    [{ audio: bytes, language: "french" }, "language"], [{ audio: bytes, prompt: "p".repeat(501) }, "prompt"],
    [{ audio: bytes, model: "whisper-1" }, "model"]];
  for (const [request, field] of wrong) {
    await assert.rejects(() => speech(s.fetch).transcribe(request),
      (e) => e.code === "invalid_request" && e.status === 0 && e.errors[0].field === field, JSON.stringify(field));
  }
  await refused(() => speech(s.fetch, { maxAudioBytes: 2 }).transcribe({ audio: bytes }), "audio_too_large");
  assert.equal(s.seen.length, 0);
});

test("synthesize: POST /v1/speech/synthesis, the audio and the credits from the headers", async () => {
  const s = server(() => new Response(new Uint8Array([73, 68, 51]), { status: 200,
    headers: { "content-type": "audio/ogg", "x-credits-charged": "51", "x-request-id": "appel-1" } }));
  const out = await speech(s.fetch).synthesize({ text: "Bonjour", voice: "nova", format: "opus", instructions: "Ton calme." });
  assert.deepEqual(out, { audio: new Uint8Array([73, 68, 51]), contentType: "audio/ogg", creditsCharged: 51, requestId: "appel-1" });
  const [req] = s.seen;
  assert.equal(req.url, `${BASE}/v1/speech/synthesis`);
  assert.equal(req.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(req.body), { text: "Bonjour", format: "opus", voice: "nova", instructions: "Ton calme." });
  await speech(s.fetch).synthesize({ text: "Bonjour" });
  assert.deepEqual(JSON.parse(s.seen[1].body), { text: "Bonjour", format: "mp3" });
});

test("synthesize: a wrong request is refused before any network call", async () => {
  const s = server(() => json({}));
  const wrong = [[{ text: "" }, "text"], [{ text: "a".repeat(4001) }, "text"], [{ text: "a", format: "flac" }, "format"],
    [{ text: "a", voice: "" }, "voice"], [{ text: "a", instructions: "i".repeat(501) }, "instructions"],
    [{ text: "a", model: "tts-1" }, "model"]];
  for (const [request, field] of wrong) {
    await assert.rejects(() => speech(s.fetch).synthesize(request), (e) => e.code === "invalid_request" && e.errors[0].field === field);
  }
  assert.equal(s.seen.length, 0);
});

test("voices, and the server's errors keep their code", async () => {
  const s = server(() => json({ voices: [{ id: "alloy" }, { id: "nova" }], default: "alloy" }));
  assert.deepEqual(await speech(s.fetch).voices(), { voices: [{ id: "alloy" }, { id: "nova" }], default: "alloy" });
  assert.equal(s.seen[0].url, `${BASE}/v1/speech/voices`);
  const low = server(() => json({ code: "insufficient_credits", message: "Not enough AI credits" }, 402));
  await refused(() => speech(low.fetch).synthesize({ text: "a" }), "insufficient_credits", 402);
  await refused(() => speech(low.fetch).transcribe({ audio: new Uint8Array([1]) }), "insufficient_credits", 402);
  const down = server(() => new Response("<html>", { status: 503 }));
  await assert.rejects(() => speech(down.fetch).voices(), (e) => e.code === "unavailable" && e.retryable);
  await refused(() => speech(async () => { throw new Error("réseau"); }).voices(), "unavailable");
  await refused(() => createTechnasSpeech({ secret: "tps_live_faux" }).voices(), "invalid_secret");
  assert.equal(TechnasError, WhatsAppError);
});

// Un faux WebSocket : note l'ouverture, joue les événements donnés.
function sockets(script = []) {
  const opened = [];
  class FakeSocket {
    constructor(url, init) {
      this.listeners = {};
      this.sent = [];
      this.closed = false;
      opened.push({ url, init, socket: this });
      queueMicrotask(() => {
        this.emit("open", {});
        for (const event of script) this.emit(event === "close" ? "close" : "message", event === "close" ? {} : { data: typeof event === "string" ? event : JSON.stringify(event) });
      });
    }
    addEventListener(name, listener) { (this.listeners[name] ??= []).push(listener); }
    emit(name, event) { for (const listener of this.listeners[name] ?? []) listener(event); }
    send(text) { this.sent.push(text); }
    close() { this.closed = true; this.emit("close", {}); }
  }
  return { opened, FakeSocket };
}

test("realtime: opens wss …/v1/speech/realtime with the key, relays events unchanged", async () => {
  const done = { type: "response.done", response: { id: "r1" } };
  const { opened, FakeSocket } = sockets([{ type: "session.created" }, "pas du json", done, "close"]);
  const session = await speech(undefined, { WebSocket: FakeSocket }).realtime();
  session.send({ type: "session.update", session: { instructions: "Sois bref." } });
  const events = [];
  for await (const event of session) events.push(event);
  assert.deepEqual(events, [{ type: "session.created" }, done]);
  assert.equal(opened[0].url, "wss://pay-api.technas.fr/v1/speech/realtime");
  assert.deepEqual(opened[0].init, { headers: { Authorization: "Bearer pk_demo12345678" } });
  assert.deepEqual(opened[0].socket.sent.map((t) => JSON.parse(t)), [{ type: "session.update", session: { instructions: "Sois bref." } }]);
  assert.throws(() => session.send({ sans: "type" }), (e) => e.code === "invalid_request");
  session.close();
  assert.equal(opened[0].socket.closed, true);
});

test("realtime: a refusal by Technas throws, an error of the model is an event", async () => {
  const mistake = { type: "error", error: { type: "invalid_request_error", code: "invalid_value", message: "x" } };
  const refusal = { type: "error", error: { type: "technas_error", code: "insufficient_credits", message: "Not enough AI credits" } };
  const { FakeSocket } = sockets([mistake, refusal, { type: "jamais.lu" }]);
  const session = await speech(undefined, { WebSocket: FakeSocket }).realtime();
  const events = [];
  await assert.rejects(async () => { for await (const event of session) events.push(event); },
    (e) => e instanceof TechnasError && e.code === "insufficient_credits" && e.status === 402);
  assert.deepEqual(events, [mistake]);
});

test("realtime: no WebSocket, or a socket that fails to open", async () => {
  const saved = globalThis.WebSocket;
  globalThis.WebSocket = undefined;
  try {
    await refused(() => speech().realtime(), "realtime_not_available");
  } finally {
    globalThis.WebSocket = saved;
  }
  class Broken {
    constructor() { this.listeners = {}; queueMicrotask(() => this.listeners.error?.forEach((l) => l({}))); }
    addEventListener(name, listener) { (this.listeners[name] ??= []).push(listener); }
  }
  await refused(() => speech(undefined, { WebSocket: Broken }).realtime(), "unavailable");
});

test("realtimeEndpoint: what an OpenAI Realtime tool needs, the key out of the logs", () => {
  const where = speech().realtimeEndpoint();
  assert.equal(where.url, "wss://pay-api.technas.fr/v1/speech/realtime");
  assert.equal(where.baseUrl, "wss://pay-api.technas.fr/v1/speech");
  assert.equal(where.apiKey, "pk_demo12345678");
  assert.ok(!JSON.stringify(where).includes("pk_demo") && !Object.keys(where).includes("apiKey"));
  assert.equal(createTechnasSpeech({ secret: SECRET, baseUrl: "http://localhost:8080/" }).realtimeEndpoint().url,
    "ws://localhost:8080/v1/speech/realtime");
});

test("technas.speech shares the secret and the base URL of the full client", async () => {
  const s = server(() => json({ voices: [], default: null }));
  const t = createTechnas({ secret: SECRET, baseUrl: "https://example.test/", fetch: s.fetch });
  await t.speech.voices();
  assert.equal(s.seen[0].url, "https://example.test/v1/speech/voices");
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(t.speech, t.speech);
  assert.equal(t.speech.testMode, true);
});

// ── llm.stream ────────────────────────────────────────────────────────────────────────────────

const sse = (...events) => events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
// Le flux arrive en morceaux coupés n'importe où : au milieu d'une ligne et d'un caractère accentué.
function pieces(text, size) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
}
const llm = (fetch, more = {}) => createTechnasLlm({ secret: SECRET, fetch, ...more });
const all = async (stream) => { const out = []; for await (const chunk of stream) out.push(chunk); return out; };

test("llm.stream: POSTs stream: true and yields the pieces, then the count", async () => {
  const body = sse({ id: "c1", model: "m", choices: [{ index: 0, delta: { content: "Bien" }, finish_reason: null }] },
    { id: "c1", model: "m", choices: [{ index: 0, delta: { content: "tôt là" }, finish_reason: "stop" }] },
    { id: "c1", model: "m", choices: [], usage: { prompt_tokens: 300, completion_tokens: 700, total_tokens: 1000 }, credits_charged: 4 },
    "[DONE]", { choices: [{ delta: { content: "après la fin" } }] });
  for (const size of [7, 4096]) {
    const s = server(() => pieces(body, size));
    const chunks = await all(llm(s.fetch).stream({ model: "m", messages: MESSAGES, maxTokens: 10 }));
    assert.deepEqual(chunks, [{ content: "Bien", finishReason: null }, { content: "tôt là", finishReason: "stop" },
      { content: "", finishReason: null, creditsCharged: 4, usage: { promptTokens: 300, completionTokens: 700, totalTokens: 1000 } }]);
    assert.equal(s.seen[0].url, `${BASE}/v1/llm/chat/completions`);
    assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
    assert.deepEqual(JSON.parse(s.seen[0].body), { model: "m", messages: MESSAGES, max_tokens: 10, stream: true });
  }
});

test("llm.stream: checked before any call, the refusal and a mid-stream error are thrown", async () => {
  const s = server(() => json({ code: "insufficient_credits", message: "Not enough AI credits" }, 402));
  assert.throws(() => llm(s.fetch).stream({ model: "m", messages: [] }), (e) => e.code === "invalid_request" && e.status === 0);
  assert.equal(s.seen.length, 0);
  await refused(() => all(llm(s.fetch).stream({ model: "m", messages: MESSAGES })), "insufficient_credits", 402);
  const broken = server(() => pieces(sse({ choices: [{ delta: { content: "Bo" } }] },
    { error: { code: "unavailable", message: "AI temporarily unavailable" } }), 4096));
  const got = [];
  await assert.rejects(async () => { for await (const chunk of llm(broken.fetch).stream({ model: "m", messages: MESSAGES })) got.push(chunk.content); },
    (e) => e.code === "unavailable" && e.retryable);
  assert.deepEqual(got, ["Bo"]);
  await assert.rejects(() => llm(s.fetch).chat({ model: "m", messages: MESSAGES, stream: true }), (e) => e.errors[0].field === "stream");
});

test("everything goes through Technas: an own provider handed to the public package is not used", async () => {
  // 12/12/2026 : le paquet public ne prend aucun autre fournisseur. Un objet passé à sa place n'est pas appelé.
  const s = server((request) => request.url.endsWith("/v1/speech/voices") ? json({ voices: [], default: null })
    : json({ choices: [{ message: { content: "de Technas" } }], credits_charged: 1 }));
  let called = 0;
  const mine = new Proxy({}, { get: () => () => { called += 1; return {}; } });
  const t = createTechnas({ secret: SECRET, fetch: s.fetch, llm: mine, speech: mine, provider: mine });
  assert.equal((await t.llm.chat({ model: "m", messages: MESSAGES })).content, "de Technas");
  assert.equal((await createTechnasLlm({ secret: SECRET, fetch: s.fetch, provider: mine }).chat({ model: "m", messages: MESSAGES })).content, "de Technas");
  await createTechnasSpeech({ secret: SECRET, fetch: s.fetch, provider: mine }).voices();
  assert.equal(called, 0);
  assert.equal(s.seen.length, 3);
});

// ── Les noms de Technas : Voice ──────────────────────────────────────────────────────────────

test("Voice: the names of Technas, sent as names; a wrong voice is refused before any call", async () => {
  const { Voice } = await import("../src/speech.js");
  const { Voice: SameVoice } = await import("../src/index.js");
  assert.equal(Voice, SameVoice);
  assert.deepEqual(Object.values(Voice), ["alba", "eliott", "flore", "nina", "oscar", "sophie", "marin", "cedar", "marin"]);
  assert.equal(Voice.CALL, Voice.MARIN, "the voice of the calls");
  const s = server(() => new Response(new Uint8Array([1]), { status: 200, headers: { "x-credits-charged": "1" } }));
  await speech(s.fetch).synthesize({ text: "Bonjour", voice: Voice.NINA });
  await speech(s.fetch).synthesize({ text: "Bonjour" });
  assert.equal(JSON.parse(s.seen[0].body).voice, "nina");
  assert.equal("voice" in JSON.parse(s.seen[1].body), false);
  for (const voice of ["", 3, null, ["alba"]]) {
    await assert.rejects(() => speech(s.fetch).synthesize({ text: "Bonjour", voice }),
      (e) => e.code === "invalid_request" && e.status === 0 && e.message.includes("Voice.ALBA"));
  }
  assert.equal(s.seen.length, 2);
});
