// Phone calls (0.62.0): `Channel.PHONE`, `call.channel` on the four call events, `t.phone.numbers.list()` and
// `technas phone`. No network: a false server answers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Bot, BotError, CallEnd, CallKeys, CallStart, CallTurn, Channel, KeysEnd, Reply, Say } from "../src/bot.mjs";
import { TechnasError as FunctionsError, callEndEvent, callKeysEvent, callSpeechEvent, callStartEvent } from "../src/functions.js";
import { GUIDE } from "../src/guide.js";
import { VERSION, createTechnas } from "../src/index.js";
import { LimitReached, NumberMode, PhoneError, TechnasError, createTechnasPhone } from "../src/phone.js";
import { SECRET, technas } from "./helpers.mjs";

const BASE = "https://pay-api.technas.fr";

// A false server that notes each request and gives the planned answer. `body: undefined` answers without JSON.
function server(reply = () => ({ status: 200, body: {} })) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { url: u.href, path: u.pathname, query: u.search, method: init.method, headers: init.headers, body: init.body };
    seen.push(req);
    const { status, body, text } = reply(req);
    return new Response(text ?? (body === undefined ? "" : JSON.stringify(body)), { status });
  };
  return { seen, fetch };
}

const thrown = async (promise) => promise.then(() => assert.fail("should have thrown"), (error) => error);

function refused(build) {
  try {
    build();
  } catch (error) {
    return error;
  }
  return assert.fail("should have thrown");
}

function speaking() {
  const bot = new Bot("accueil");
  bot.onCallStart((call) => new Say(`Bonjour ${call.channel}.`));
  bot.onCallSpeech((turn) => new Say(`Entendu ${turn.channel}.`));
  bot.onCallKeys((entry) => new Say(`Touches ${entry.channel}.`));
  bot.onCallEnd((call) => Reply.text(`Fini ${call.channel}.`));
  return bot;
}

// ---- The constant, and what a call event says ---------------------------------------------------

test("phone is a channel, and never one people write on", () => {
  assert.equal(Channel.PHONE, "phone");
  assert.equal(Channel.Phone, Channel.PHONE);
  assert.ok(!new Bot("accueil").channels.includes(Channel.PHONE));
  const error = refused(() => new Bot("accueil", { channels: [Channel.PHONE] }));
  assert.ok(error instanceof BotError);
  assert.ok(error.message.includes("\"phone\" is not a channel people write on"), error.message);
  assert.ok(error.message.includes("phone calls are answered with the call handlers") && error.message.includes("nothing to declare"), error.message);
  // The hint of a call still going on is still the one of Channel.CALL, and another text gets none.
  const call = refused(() => new Bot("accueil", { channels: [Channel.CALL] }));
  assert.ok(!call.message.includes("phone calls") && call.message.includes("calls are answered with bot.onCallSpeech"), call.message);
  assert.ok(refused(() => new Bot("accueil", { channels: ["sms"] })).message.endsWith("Channel.TECHNAS_CHAT."));
  assert.ok(refused(() => new Bot("accueil", { channels: [Channel.WHATSAPP, "phone"] })) instanceof BotError);
});

for (const Kind of [CallStart, CallTurn, CallKeys, CallEnd]) {
  test(`${Kind.name}: channel says where the call takes place`, () => {
    assert.equal(new Kind({ channel: "phone", sender: "33612345678" }).channel, Channel.PHONE);
    assert.equal(new Kind({ channel: "technas_chat" }).channel, Channel.TECHNAS_CHAT);
    assert.equal(new Kind({ channel: "whatsapp" }).channel, Channel.WHATSAPP);
    // A Technas of before says nothing: a WhatsApp call, as it always was.
    for (const silent of [{}, { channel: undefined }, { channel: null }, { channel: "" }]) {
      assert.equal(new Kind(silent).channel, Channel.WHATSAPP, JSON.stringify(silent));
    }
    assert.equal(new Kind().channel, Channel.WHATSAPP);
    // A channel this version does not know yet is kept as its text, as message.channel does.
    assert.equal(new Kind({ channel: "radio" }).channel, "radio");
    assert.ok(Object.isFrozen(new Kind({ channel: "phone" })));
  });
}

test("the channel of the event reaches the four handlers, with and without the field", async () => {
  const bot = speaking();
  const said = async (event) => (await bot.handle({ from: "33612345678", ...event }, {}));
  assert.equal((await said({ type: "call.start", call: "k3J9xQ2mLp", channel: "phone" })).dire, "Bonjour phone.");
  assert.equal((await said({ type: "call.start", call: "k3J9xQ2mLp" })).dire, "Bonjour whatsapp.");
  assert.equal((await said({ type: "call.speech", text: "Allô", channel: "phone" })).dire, "Entendu phone.");
  assert.equal((await said({ type: "call.speech", text: "Allô", channel: "technas_chat" })).dire, "Entendu technas_chat.");
  assert.equal((await said({ type: "call.speech", text: "Allô" })).dire, "Entendu whatsapp.");
  assert.equal((await said({ type: "call.keys", keys: "1", end: "terminator", channel: "phone" })).dire, "Touches phone.");
  assert.equal((await said({ type: "call.keys", keys: "1", end: "terminator" })).dire, "Touches whatsapp.");
  assert.equal((await said({ type: "call.end", reason: "hangup", channel: "phone" })).actions[0].texte, "Fini phone.");
  assert.equal((await said({ type: "call.end", reason: "hangup" })).actions[0].texte, "Fini whatsapp.");
  assert.equal((await said({ type: "call.start", channel: "radio" })).dire, "Bonjour radio.");
  // The builders write the same wire.
  assert.equal((await bot.handle(callStartEvent({ channel: Channel.PHONE }), {})).dire, "Bonjour phone.");
  assert.equal((await bot.handle(callEndEvent({ channel: "phone" }), {})).actions[0].texte, "Fini phone.");
});

test("a hidden number is read as Technas names it", async () => {
  const bot = new Bot("accueil");
  let seen;
  bot.onCallStart((call) => { seen = call; return new Say("Bonjour à vous."); });
  bot.onCallSpeech(() => new Say("Oui."));
  await bot.handle({ type: "call.start", call: "k3J9xQ2mLp", channel: "phone", from: "tel-anonyme-9f2c1a" }, {});
  assert.deepEqual([seen.sender, seen.channel, seen.id], ["tel-anonyme-9f2c1a", Channel.PHONE, "k3J9xQ2mLp"]);
});

// ---- Played here --------------------------------------------------------------------------------

test("the four tests of a call play a phone call", async () => {
  const bot = speaking();
  assert.equal((await bot.testCallStart({ channel: Channel.PHONE })).say.sentence, "Bonjour phone.");
  assert.equal((await bot.testCallSpeech("Allô", { channel: Channel.PHONE })).say.sentence, "Entendu phone.");
  assert.equal((await bot.testCallKeys("1", { channel: Channel.PHONE })).say.sentence, "Touches phone.");
  assert.deepEqual((await bot.testCallEnd({ channel: Channel.PHONE })).reply.toWire().actions[0].texte, "Fini phone.");
  // The text of the constant is taken too, and Technas Chat is a place where calls happen.
  assert.equal((await bot.testCallStart({ channel: "phone" })).say.sentence, "Bonjour phone.");
  assert.equal((await bot.testCallSpeech("Allô", { channel: Channel.TECHNAS_CHAT })).say.sentence, "Entendu technas_chat.");
});

test("without a channel a test plays a WhatsApp call, as before", async () => {
  const bot = speaking();
  assert.equal((await bot.testCallStart()).say.sentence, "Bonjour whatsapp.");
  assert.equal((await bot.testCallSpeech("Allô")).say.sentence, "Entendu whatsapp.");
  assert.equal((await bot.testCallKeys("1", { end: KeysEnd.TIMEOUT })).say.sentence, "Touches whatsapp.");
  assert.equal((await bot.testCallEnd({ reason: "silence" })).reply.toWire().actions[0].texte, "Fini whatsapp.");
});

test("a test refuses a channel where nobody calls", async () => {
  const bot = speaking();
  const plays = { testCallStart: (options) => bot.testCallStart(options), testCallSpeech: (options) => bot.testCallSpeech("Allô", options),
    testCallKeys: (options) => bot.testCallKeys("1", options), testCallEnd: (options) => bot.testCallEnd(options) };
  for (const [method, play] of Object.entries(plays)) {
    for (const wrong of [Channel.INSTAGRAM, Channel.CALL, "sms", 7]) {
      const error = await thrown(play({ channel: wrong }));
      assert.ok(error instanceof BotError && error.message.startsWith(`${method}: \`channel\``) && error.message.includes("Channel.PHONE"), `${method} ${wrong}: ${error.message}`);
    }
  }
});

test("the event builders write the channel", () => {
  assert.deepEqual(callStartEvent(), { type: "call.start", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(callStartEvent({ from: "33612345678", channel: Channel.PHONE }), { type: "call.start", channel: "phone", from: "33612345678" });
  assert.deepEqual([callSpeechEvent("Allô", { channel: "phone" }).channel, callSpeechEvent("Allô").channel], ["phone", "whatsapp"]);
  assert.deepEqual([callKeysEvent("12", { channel: Channel.TECHNAS_CHAT }).channel, callKeysEvent("12").channel], ["technas_chat", "whatsapp"]);
  assert.deepEqual([callEndEvent({ channel: Channel.PHONE }).channel, callEndEvent().channel], ["phone", "whatsapp"]);
  const builders = [(o) => callStartEvent(o), (o) => callSpeechEvent("Allô", o), (o) => callKeysEvent("1", o), (o) => callEndEvent(o)];
  for (const build of builders) {
    for (const wrong of ["instagram", Channel.CALL, "sms", null]) {
      const error = refused(() => build({ channel: wrong }));
      assert.ok(error instanceof FunctionsError && error.code === "invalid_request" && error.message.includes("whatsapp, phone, technas_chat"), error.message);
    }
  }
});

// ---- t.phone ------------------------------------------------------------------------------------

test("numbers.list: GET /v1/phone/numbers with the key of the secret, read as objects", async () => {
  const s = server(() => ({ status: 200, body: { numbers: [{ number: "+33189310788", mode: "shared", new: 1 }, { number: "+22890000000", mode: "own" },
    { number: "+4420", mode: "rented" }, { number: "+4930" }] } }));
  const t = createTechnas({ secret: SECRET, fetch: s.fetch });
  const found = await t.phone.numbers.list();
  assert.deepEqual(found, { numbers: [{ number: "+33189310788", mode: NumberMode.SHARED }, { number: "+22890000000", mode: NumberMode.OWN },
    { number: "+4420", mode: "rented" }, { number: "+4930", mode: NumberMode.SHARED }] });
  assert.equal(s.seen.length, 1);
  const [request] = s.seen;
  assert.deepEqual([request.method, request.url], ["GET", `${BASE}/v1/phone/numbers`]);
  // The key part of the secret only, as the other products send it; nothing in the body.
  assert.deepEqual(request.headers, { Authorization: "Bearer pk_demo12345678", "User-Agent": `technas-node/${VERSION}` });
  assert.equal(request.body, undefined);
  assert.equal(t.phone, t.phone);
  assert.deepEqual([NumberMode.SHARED, NumberMode.OWN, Object.isFrozen(NumberMode)], ["shared", "own", true]);
});

test("numbers.list: an account without a number reads an empty list", async () => {
  for (const body of [{ numbers: [] }, {}, { numbers: null }]) {
    assert.deepEqual(await createTechnasPhone({ secret: SECRET, fetch: server(() => ({ status: 200, body })).fetch }).numbers.list(), { numbers: [] });
  }
});

test("numbers.list: a Technas that does not serve the numbers yet throws the error of the product", async () => {
  for (const answer of [{ status: 404, body: undefined }, { status: 404, text: "Not Found" }, { status: 404, body: { detail: "Not Found" } }]) {
    const error = await thrown(createTechnasPhone({ secret: SECRET, fetch: server(() => answer).fetch }).numbers.list());
    assert.ok(error instanceof PhoneError && error instanceof TechnasError && error.name === "PhoneError");
    assert.deepEqual([error.code, error.status, error.retryable], ["not_found", 404, false]);
  }
  const named = await thrown(createTechnasPhone({ secret: SECRET, fetch: server(() => ({ status: 404, body: { code: "not_found", message: "No phone here." } })).fetch }).numbers.list());
  assert.ok(named instanceof PhoneError);
  assert.deepEqual([named.code, named.message, named.status], ["not_found", "No phone here.", 404]);
});

test("numbers.list: the other errors are those of the other products", async () => {
  const of = (reply) => thrown(createTechnasPhone({ secret: SECRET, fetch: server(reply).fetch }).numbers.list());
  const unknown = await of(() => ({ status: 401, body: { code: "invalid_secret", message: "Unknown key." } }));
  assert.ok(unknown instanceof PhoneError);
  assert.deepEqual([unknown.code, unknown.status], ["invalid_secret", 401]);
  const down = await of(() => ({ status: 503, body: undefined }));
  assert.ok(down instanceof PhoneError);
  assert.deepEqual([down.code, down.retryable], ["unavailable", true]);
  const limited = await of(() => ({ status: 429, body: { code: "rate_limited", message: "Slow down." } }));
  assert.ok(limited instanceof LimitReached && limited instanceof TechnasError && limited.status === 429);
  const offline = await thrown(createTechnasPhone({ secret: SECRET, fetch: async () => { throw new Error("no route"); } }).numbers.list());
  assert.ok(offline instanceof PhoneError);
  assert.deepEqual([offline.code, offline.status], ["unavailable", 0]);
});

test("numbers.list: a wrong secret is refused before any call, and never quoted", async () => {
  const s = server();
  for (const secret of ["sk_nothing_like_it", ""]) {
    const error = await thrown(createTechnasPhone({ secret, fetch: s.fetch }).numbers.list());
    assert.ok(error instanceof PhoneError && error.code === "invalid_secret" && !error.message.includes("sk_nothing_like_it"));
  }
  assert.equal(s.seen.length, 0);
});

test("the package exports technas/phone, with its types", async () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(pkg.exports["./phone"], { types: "./src/phone.d.ts", default: "./src/phone.js" });
  const types = readFileSync(new URL("../src/phone.d.ts", import.meta.url), "utf8");
  const module = await import("../src/phone.js");
  for (const name of Object.keys(module)) assert.ok(new RegExp(`\\b${name}\\b`).test(types), `${name} is not in phone.d.ts`);
  const bot = readFileSync(new URL("../src/bot.d.mts", import.meta.url), "utf8");
  assert.ok(bot.includes('readonly PHONE: "phone";') && bot.split("readonly channel: ChannelName;").length >= 5);
  assert.ok(readFileSync(new URL("../src/index.d.ts", import.meta.url), "utf8").includes("readonly phone: TechnasPhone;"));
});

// ---- technas phone ------------------------------------------------------------------------------

const command = (argv, reply, more = {}) => {
  const s = server(reply);
  return technas(argv, { io: { phone: createTechnasPhone({ secret: SECRET, fetch: s.fetch }) }, ...more }).then((r) => ({ ...r, asked: s.seen }));
};

test("technas phone: one number per line", async () => {
  const r = await command(["phone"], () => ({ status: 200, body: { numbers: [{ number: "+33189310788", mode: "shared" }, { number: "+22890000000", mode: "own" },
    { number: "+4420", mode: "rented" }] } }));
  assert.deepEqual([r.code, r.err], [0, ""]);
  const lines = r.out.trimEnd().split("\n");
  assert.deepEqual(lines.slice(0, 3), ["+33189310788  shared (lent by Technas)", "+22890000000  own (your number)", "+4420  rented"]);
  assert.ok(lines[3].includes("Channel.PHONE") && lines.length === 4);
  assert.deepEqual(r.asked.map((q) => [q.method, q.path]), [["GET", "/v1/phone/numbers"]]);
  assert.deepEqual(r.seen, [], "the hosted bots are not asked");
});

test("technas phone: says so when the account has no number", async () => {
  const r = await command(["phone"], () => ({ status: 200, body: { numbers: [] } }));
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.equal(r.out, "No phone number on this account. Technas gives a number to an account for now: ask Technas for one.\n");
});

test("technas phone --json: the numbers as data", async () => {
  const body = { numbers: [{ number: "+33189310788", mode: "shared" }] };
  let r = await command(["phone", "--json"], () => ({ status: 200, body }));
  assert.deepEqual([r.code, r.err, JSON.parse(r.out)], [0, "", body]);
  r = await command(["phone", "--json"], () => ({ status: 200, body: { numbers: [] } }));
  assert.deepEqual([r.code, JSON.parse(r.out)], [0, { numbers: [] }]);
});

test("technas phone: fails as the other commands do", async () => {
  let r = await command(["phone"], () => ({ status: 404, body: undefined }));
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.ok(r.err.startsWith("error: not_found: ") && r.err.includes("\nfix: Ask Technas to open phone numbers"), r.err);
  r = await command(["phone", "--json"], () => ({ status: 401, body: { code: "invalid_secret", message: "Unknown key." } }));
  const failed = JSON.parse(r.err).error;
  assert.deepEqual([r.code, r.out, failed.code, failed.message, failed.defects], [1, "", "invalid_secret", "Unknown key.", []]);
  r = await command(["phone"], () => ({ status: 503, body: undefined }));
  assert.ok(r.code === 1 && r.err.includes("error: unavailable:") && !r.err.toLowerCase().includes("hosted bots"), r.err);
  // An argument too many is a usage error, with the help of the command.
  r = await command(["phone", "list"], () => ({ status: 200, body: {} }));
  assert.ok(r.code === 2 && r.asked.length === 0 && r.err.includes("technas phone --help"), r.err);
});

test("technas phone: reads the secret of the environment, and needs no hosted bot", async () => {
  const r = await technas(["phone"], { env: {} });
  assert.deepEqual([r.code, r.out, r.seen], [1, "", []]);
  assert.ok(r.err.includes("error: invalid_secret:"), r.err);
});

test("the help and the guide know the command and the field", async () => {
  const help = await technas(["--help"]);
  assert.ok(/\n {2}phone +the phone numbers/.test(help.out));
  const phone = GUIDE.commands.find((one) => one.name === "phone");
  assert.ok(phone && phone.examples.includes("technas phone --json"));
  const start = GUIDE.wire.events.find((one) => one.event.type === "call.start");
  assert.ok(start.event.channel === "whatsapp | phone | technas_chat" && start.rules.includes("tel-anonyme"));
  assert.ok(JSON.stringify(GUIDE.calls).includes("call.channel is Channel.PHONE") && JSON.stringify(GUIDE.calls).includes("t.phone.numbers.list()"));
  const own = await technas(["phone", "--help"]);
  assert.ok(own.code === 0 && own.out.includes("technas phone --json"));
});
