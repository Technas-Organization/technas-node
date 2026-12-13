// whatsapp.calls : la voix qui décroche, le pavé et ses trois choix, les douze touches, les touches remises.
import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";

import { Key, Voice, createTechnas } from "../src/index.js";
import { ALL_KEYS, Keypad, SIGNATURE_HEADER, TechnasError, createTechnasWhatsApp, keysReply, signKeys } from "../src/whatsapp.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const BASE = "https://pay-api.technas.fr";
const LINE = "109876543210123";
const URL_ = "https://shop.example/technas/keys";

function server(reply = () => ({ status: 200, body: { phone_number_id: LINE, configured: true } })) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { url: u.href, path: u.pathname, method: init.method, headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body } = reply(req);
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, fetch };
}

const calls = (fetch) => createTechnasWhatsApp({ secret: SECRET, fetch }).calls;
const event = (keys, more = {}) => JSON.stringify({ type: "whatsapp.call.keys_pressed", call_id: "call_9f2",
  phone_number_id: LINE, keys, ...more });
const refused = (code) => (e) => e instanceof TechnasError && e.code === code;

test("the twelve keys and their signs", () => {
  assert.deepEqual(Object.keys(Key), ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "STAR", "HASH"]);
  assert.deepEqual([...ALL_KEYS], ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "#"]);
  assert.ok(Object.isFrozen(Key));
});

const CHOICES = [
  ["toVoice", Keypad.toVoice(), { tell_voice: true, accept: [...ALL_KEYS] }],
  ["toVoiceAndApp", Keypad.toVoiceAndApp(URL_, { accept: [Key.ONE, Key.TWO] }), { tell_voice: true, accept: ["1", "2"], deliver_to: URL_ }],
  ["toApp", Keypad.toApp(URL_, { accept: [Key.HASH, Key.FOUR, Key.HASH] }), { tell_voice: false, accept: ["#", "4"], deliver_to: URL_ }],
];
for (const [name, keypad, sent] of CHOICES) {
  test(`calls.put sends the keypad choice ${name}`, async () => {
    const s = server();
    await calls(s.fetch).put(LINE, { instructions: "You answer for Salon Awa.", keypad });
    assert.deepEqual(s.seen[0].body.keypad, sent);
  });
}

test("calls.put: PUT /v1/whatsapp/lines/{id}/calls, the key as Bearer, the answer in camelCase", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: true, instructions: "You answer for Salon Awa.",
    greeting: "Salon Awa, bonjour !", voice: "nina", keypad: { tell_voice: false, deliver_to: URL_, accept: ["1", "#", "A"] } } }));
  const out = await createTechnas({ secret: SECRET, fetch: s.fetch }).whatsapp.calls.put(LINE, {
    instructions: "You answer for Salon Awa.", greeting: "Salon Awa, bonjour !", voice: Voice.NINA,
    keypad: Keypad.toApp(URL_, { accept: [Key.ONE, Key.HASH] }) });
  assert.equal(s.seen[0].method, "PUT");
  assert.equal(s.seen[0].url, `${BASE}/v1/whatsapp/lines/${LINE}/calls`);
  assert.equal(s.seen[0].headers.Authorization, "Bearer pk_demo12345678");
  assert.deepEqual(s.seen[0].body, { instructions: "You answer for Salon Awa.", greeting: "Salon Awa, bonjour !", voice: "nina",
    keypad: { tell_voice: false, accept: ["1", "#"], deliver_to: URL_ } });
  // Une touche qu'un serveur plus récent ajouterait est laissée de côté.
  assert.deepEqual(out, { phoneNumberId: LINE, configured: true, instructions: "You answer for Salon Awa.",
    greeting: "Salon Awa, bonjour !", voice: "nina", keypad: { tellVoice: false, deliverTo: URL_, accept: ["1", "#"] } });
});

test("without keypad nothing about keys is sent", async () => {
  const s = server();
  await calls(s.fetch).put(LINE, { instructions: "You answer for Salon Awa." });
  assert.deepEqual(s.seen[0].body, { instructions: "You answer for Salon Awa." });
});

test("calls.get and calls.remove", async () => {
  const s = server(() => ({ status: 200, body: { phone_number_id: LINE, configured: false } }));
  assert.deepEqual(await calls(s.fetch).get(LINE), { phoneNumberId: LINE, configured: false });
  assert.deepEqual(await calls(s.fetch).remove(LINE), { phoneNumberId: LINE, configured: false });
  assert.deepEqual(s.seen.map((r) => [r.method, r.path, r.body]), [
    ["GET", `/v1/whatsapp/lines/${LINE}/calls`, undefined], ["DELETE", `/v1/whatsapp/lines/${LINE}/calls`, undefined]]);
});

const REFUSED = [
  ["no instructions", {}],
  ["empty instructions", { instructions: " " }],
  ["instructions too long", { instructions: "x".repeat(8001) }],
  ["blank greeting", { instructions: "ok", greeting: " " }],
  ["a keypad that is not one", { instructions: "ok", keypad: { voice: true } }],
  ["hidden from the voice, handed to nobody", { instructions: "ok", keypad: { tellVoice: false, deliverTo: null, accept: ["1"] } }],
  ["no key kept", { instructions: "ok", keypad: Keypad.toVoice({ accept: [] }) }],
  ["a key that does not exist", { instructions: "ok", keypad: Keypad.toVoice({ accept: ["A"] }) }],
  ["two signs in one key", { instructions: "ok", keypad: Keypad.toVoice({ accept: ["12"] }) }],
  ["an http address", { instructions: "ok", keypad: Keypad.toApp("http://shop.example/keys") }],
  ["a secret in the address", { instructions: "ok", keypad: Keypad.toApp(`${URL_}?token=abc`) }],
];
for (const [name, answering] of REFUSED) {
  test(`refused before any call: ${name}`, async () => {
    const s = server();
    await assert.rejects(calls(s.fetch).put(LINE, answering), (e) => refused("invalid_request")(e) && e.status === 0);
    assert.equal(s.seen.length, 0);
  });
}

test("a refused key is never quoted", async () => {
  await assert.rejects(calls(server().fetch).put(LINE, { instructions: "ok", keypad: Keypad.toVoice({ accept: ["4821"] }) }),
    (e) => !e.message.includes("4821"));
});

test("a line that is not digits never reaches a URL", async () => {
  const s = server();
  await assert.rejects(calls(s.fetch).get("../admin"), refused("not_found"));
  await assert.rejects(calls(s.fetch).remove("../admin"), refused("not_found"));
  assert.equal(s.seen.length, 0);
});

test("the errors of the server come back as they are", async () => {
  const s = server(() => ({ status: 404, body: { code: "calls_not_available", message: "Calls are not open on this number" } }));
  await assert.rejects(calls(s.fetch).get(LINE), (e) => refused("calls_not_available")(e) && e.status === 404);
});

test("keysPressed reads a signed delivery, in the order pressed", async () => {
  const body = event(["4", "2", "#"], { reference: "order-42" });
  const out = await calls().keysPressed(body, await signKeys(body, "whsec_demo"));
  assert.deepEqual([...out.keys], [Key.FOUR, Key.TWO, Key.HASH]);
  assert.equal(out.digits, "42#");
  assert.deepEqual({ ...out }, { callId: "call_9f2", phoneNumberId: LINE, reference: "order-42", keyCount: 3 });
  assert.equal(SIGNATURE_HEADER, "X-Technas-Signature");
});

test("keysPressed accepts the raw bytes", async () => {
  const body = new TextEncoder().encode(event(["*"]));
  assert.deepEqual([...(await calls().keysPressed(body, await signKeys(body, "whsec_demo"))).keys], ["*"]);
});

test("the signature is the same as the Python SDK's", async () => {
  // hmac_sha256("whsec_demo", "1700000000.{}") calculé par Python.
  assert.equal(await signKeys("{}", "whsec_demo", 1700000000),
    "t=1700000000,s=4d63be28e1b05ad75c48d37b00e6bec48e978c20ebfb85345cd338fd1fc49483");
});

test("a wrong, missing or old signature is refused", async () => {
  const body = event(["1"]);
  const wrong = [null, "", "t=abc,s=00", "s=00", await signKeys(body, "another_secret"), await signKeys(`${body} `, "whsec_demo"),
    await signKeys(body, "whsec_demo", 1)];
  for (const signature of wrong) await assert.rejects(calls().keysPressed(body, signature), refused("invalid_signature"));
});

test("a signed body that is not keys is refused", async () => {
  const body = JSON.stringify({ type: "payment.succeeded" });
  await assert.rejects(calls().keysPressed(body, await signKeys(body, "whsec_demo")), refused("invalid_request"));
});

test("keys never show in console.log nor in JSON", async () => {
  const body = event(["4", "8", "2", "1"]);
  const out = await calls().keysPressed(body, await signKeys(body, "whsec_demo"));
  assert.ok(!inspect(out).includes("4821") && !inspect(out).includes("'4'"));
  assert.ok(!JSON.stringify(out).includes('"4"'));
  assert.equal(out.keyCount, 4);
});

test("keysReply is the body the route answers with", () => {
  assert.deepEqual(keysReply(), {});
  assert.deepEqual(keysReply("Order 42 is ready."), { note: "Order 42 is ready." });
  assert.equal(keysReply("x".repeat(5000)).note.length, 2000);
});
