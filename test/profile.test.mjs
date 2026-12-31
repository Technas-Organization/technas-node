// 0.18.0: what a bot keeps of one person, `ctx.profile`.
//
// Technas sends `profile` with every event that has a person (`{}` when nothing is kept, absent or null without a
// person); the code changes `ctx.profile` in place; the SDK answers `profil` only when it changed (`null` once
// emptied). 4,096 bytes of JSON at most, `ProfileError` beyond, with the size and the limit. Read and deleted by
// number: `t.functions.profiles`, `technas profile`. A test on this machine takes `{ profile }` and its result has
// `.profile`; `technas run --profile` keeps it in `.technas/profile.json`. Same contract as technas-python 0.18.0.
// No test reaches a real network.
import { Product } from "../src/sales.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Bot, Context, LIMITS, ProfileError, Reply, Say, StatusKind, PerUser, Period } from "../src/bot.mjs";
import { TechnasError, createTechnasFunctions, messageEvent, responseDefects, run, toolEvent } from "../src/functions.js";
import { GUIDE } from "../src/guide.js";
import { SECRET, technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-profile-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

async function refused(build, Kind, ...words) {
  let error = null;
  try {
    await build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
  return error;
}

// A bot that keeps a level: "oublie" clears it, "gros" breaks the limit, "fonction" is not JSON, "" only reads.
function anglais() {
  return new Bot("anglais")
    .onMessage((message, ctx) => {
      if (message.text === "oublie") ctx.profile.clear();
      else if (message.text === "gros") ctx.profile.x = "a".repeat(LIMITS.profile);
      else if (message.text === "fonction") ctx.profile.quand = () => 1;
      else if (message.text === "grand") ctx.profile.n = 10n;
      else if (message.text === "boucle") { const loop = {}; loop.loop = loop; ctx.profile.loop = loop; }
      else if (message.text === "get") ctx.profile.get = "B1";
      else if (message.text === "remplace") ctx.profile = { langue: "en" };
      else if (message.text) ctx.profile.niveau = message.text;
      return Reply.text(String(ctx.profile.get("niveau", "aucun")));
    })
    .tool("niveau", { description: "Le niveau de la personne, gardé d'un message à l'autre." }, (args, ctx) => {
      ctx.profile.vu = true;
      return String(ctx.profile.get("niveau", "aucun"));
    });
}

// ---- The wire ---------------------------------------------------------------------------------------

test("profil is sent only when it changed, null once emptied, never for an empty profile left empty", async () => {
  const bot = anglais();
  let turn = await bot.testMessage("B1");
  assert.deepEqual(turn.profile, { niveau: "B1" });
  // Read, not changed: the profile comes back, nothing is sent.
  turn = await bot.testMessage("", { profile: turn.profile });
  assert.deepEqual([turn.reply.texts[0], turn.profile], ["B1", { niveau: "B1" }]);
  const wire = (text, profile) => bot.handle({ type: "whatsapp.message", text, from: "22890000000", ...(profile === undefined ? {} : { profile }) });
  assert.deepEqual(await wire("C1", { langue: "en" }), { actions: [{ type: "texte", texte: "C1" }], profil: { langue: "en", niveau: "C1" } });
  assert.ok(!("profil" in await wire("", { niveau: "B1" })), "read only: nothing sent");
  assert.ok(!("profil" in await wire("B1", { niveau: "B1" })), "the same value written again: nothing sent");
  assert.deepEqual((await wire("oublie", { niveau: "B1" })).profil, null);
  assert.ok(!("profil" in await wire("oublie", {})), "empty stays empty: nothing to erase");
  assert.deepEqual((await wire("remplace", { niveau: "B1" })).profil, { langue: "en" });
  // The memory and the profile travel side by side.
  const both = await bot.handle({ type: "whatsapp.message", text: "B2", from: "22890000000", state: { a: 1 }, profile: {} });
  assert.deepEqual([both.etat, both.profil], [{ a: 1 }, { niveau: "B2" }]);
});

test("without a person (no profile in the event, or null): ctx.profile is empty and never sent", async () => {
  const bot = anglais();
  for (const profile of [undefined, null, ["B1"], "B1"]) {
    const answer = await bot.handle({ type: "whatsapp.message", text: "C1", from: "22890000000", ...(profile === undefined ? {} : { profile }) });
    assert.deepEqual(answer, { actions: [{ type: "texte", texte: "C1" }] }, String(profile));
  }
  assert.deepEqual(await bot.handle({ type: "connector.tool", outil: "niveau", arguments: {} }), { contenu: "aucun" });
  // A tool may change it too: profil rides along with the content.
  assert.deepEqual(await bot.handle({ type: "connector.tool", outil: "niveau", arguments: {}, profile: { niveau: "A2" } }),
    { contenu: "A2", profil: { niveau: "A2", vu: true } });
  assert.deepEqual(responseDefects("connector.tool", { contenu: "A2", profil: { niveau: "A2" } }), []);
});

test("a reminder, a return address, a status, a call and the AI steps answer profil on the wire", async () => {
  const bot = anglais()
    .onDue((due, ctx) => { ctx.profile.rappel = true; })
    .onCallback((result, ctx) => { ctx.profile.retour = true; })
    .onStatus((status, ctx) => { ctx.profile.lu = true; })
    .onCallSpeech((turn, ctx) => { ctx.profile.appel = true; return Say.text("Bien noté."); })
    .beforeReply((message, ctx) => { ctx.profile.avant = true; })
    .onToolCall((call, ctx) => { ctx.profile.outil = true; });
  const person = { from: "22890000000", profile: { niveau: "B1" } };
  const due = await bot.handle({ type: "task.due", channel: "whatsapp", task: "t1", data: null, attempt: 1, can_reply: true, ...person });
  assert.deepEqual(due.profil, { niveau: "B1", rappel: true });
  const back = await bot.handle({ type: "task.callback", channel: "whatsapp", task: "t1", data: null, body: { ok: true }, attempt: 1, can_reply: true, ...person });
  assert.deepEqual(back.profil, { niveau: "B1", retour: true });
  const status = await bot.handle({ type: "whatsapp.status", id: "wamid.1", status: "read", ...person });
  assert.deepEqual(status, { profil: { niveau: "B1", lu: true } });
  assert.deepEqual(responseDefects("whatsapp.status", status), []);
  assert.deepEqual((await bot.handle({ type: "call.speech", call: "c1", text: "allô", turn: 1, elapsed: 0, ...person })).profil, { niveau: "B1", appel: true });
  assert.deepEqual(await bot.handle({ type: "ai.before_reply", text: "horaires", ...person }), { passer: true, profil: { niveau: "B1", avant: true } });
  assert.deepEqual((await bot.handle({ type: "ai.tool_call", tool: "rembourser", arguments: {}, ...person })).profil, { niveau: "B1", outil: true });
  // The test of a status shows the same wire.
  assert.deepEqual((await bot.testStatus(StatusKind.READ, { profile: { niveau: "B1" } })).wire, { profil: { niveau: "B1", lu: true } });
});

test("more than 4,096 bytes, or not JSON: ProfileError with the size and the limit", async () => {
  const bot = anglais();
  const heavy = await refused(() => bot.testMessage("gros"), ProfileError, "ctx.profile weighs 4,104 bytes as JSON, 4,096 at most", "your own database");
  assert.equal(heavy.code, "invalid_profile");
  await refused(() => bot.handle({ type: "whatsapp.message", text: "gros", from: "1", profile: {} }), ProfileError, "4,104 bytes");
  // Exactly 4,096 bytes is kept; UTF-8 counts.
  const fits = new Bot("juste").onMessage((message, ctx) => { ctx.profile.x = "é".repeat((LIMITS.profile - 8) / 2); return "ok"; });
  assert.equal(JSON.stringify((await fits.testMessage("a")).profile).length, LIMITS.profile - (LIMITS.profile - 8) / 2);
  for (const text of ["fonction", "grand", "boucle"]) await refused(() => bot.testMessage(text), ProfileError, "ctx.profile must be JSON");
});

test("get and clear are methods: out of JSON and of Object.keys; a key of that name is refused", async () => {
  const ctx = new Context({}, { profile: { niveau: "B1", get: "ignored", clear: "ignored" } });
  assert.deepEqual([Object.keys(ctx.profile), JSON.stringify(ctx.profile), ctx.profile.get("niveau"), ctx.profile.get("langue", "fr")],
    [["niveau"], '{"niveau":"B1"}', "B1", "fr"]);
  assert.deepEqual({ ...ctx.profile }, { niveau: "B1" });
  assert.equal(typeof ctx.profile.clear, "function");
  assert.throws(() => { ctx.profile.clear = 1; }, ProfileError);
  await refused(() => anglais().testMessage("get"), ProfileError, 'a key cannot be called "get"');
  assert.throws(() => { ctx.profile = { get: 1 }; }, ProfileError);
  assert.throws(() => { ctx.profile = ["B1"]; }, (e) => e instanceof ProfileError && e.message.includes("plain object"));
  ctx.profile = { langue: "en" };
  assert.deepEqual({ ...ctx.profile }, { langue: "en" });
  ctx.profile.clear();
  assert.deepEqual(Object.keys(ctx.profile), []);
  // A key "__proto__" stays a key.
  const odd = new Context({}, { profile: JSON.parse('{"__proto__": {"x": 1}}') });
  assert.deepEqual([Object.keys(odd.profile), Object.getPrototypeOf(odd.profile) === Object.prototype], [["__proto__"], true]);
  // A Context built by hand has no person: empty.
  assert.deepEqual(Object.keys(new Context().profile), []);
});

test("every bot.test… takes { profile } and its result has .profile, the profile after the handler", async () => {
  const bot = anglais()
    .onMedia((message, ctx) => { ctx.profile.fichier = true; return "reçu"; })
    .onDue((due, ctx) => { ctx.profile.rappel = true; })
    .onCallback((result, ctx) => { ctx.profile.retour = true; })
    .onStatus((status, ctx) => { ctx.profile.lu = true; })
    .onCallStart((call, ctx) => { ctx.profile.debut = true; return "Bonjour, je vous écoute."; })
    .onCallSpeech((turn, ctx) => { ctx.profile.parole = true; return "Bien noté."; })
    .onCallKeys((turn, ctx) => { ctx.profile.touches = turn.keys; return "Bien noté."; })
    .onCallVideo((image, ctx) => { ctx.profile.image = image.data.length; })
    .onCallCamera((camera, ctx) => { ctx.profile.camera = camera.on; })
    .onCallMicrophone((microphone, ctx) => { ctx.profile.micro = microphone.on; })
    .onCallInterrupted((interrupted, ctx) => { ctx.profile.coupe = interrupted.at; })
    .callStream()
    .onCallStream((change, ctx) => { ctx.profile.flux = change.state; })
    .onCallEnd((call, ctx) => { ctx.profile.fin = true; })
    .beforeReply((message, ctx) => { ctx.profile.avant = true; })
    .onToolCall((call, ctx) => { ctx.profile.outil = true; })
    .afterReply((reply, ctx) => { ctx.profile.apres = true; })
    .onUnknown((message, ctx) => { ctx.profile.inconnu = true; })
    .limits(new PerUser({ messages: 3, per: Period.DAY }), new PerUser({ calls: 3, per: Period.DAY }), { callAlerts: [80] })
    .onLimit((hit, ctx) => { ctx.profile.limite = true; })
    .onLimitNear((near, ctx) => { ctx.profile.alerte = true; })
    .sell([new Product("exam", "Mock exam", { description: "A full exam.", stars: 77 })], { support: "help@example.com", terms: "https://example.com/terms" })
    .onPaid((sale, ctx) => { ctx.profile.paye = sale.product; })
    .onRefunded((sale, ctx) => { ctx.profile.rendu = sale.product; });
  const profile = { niveau: "B1" };
  const media = join(tmp, "photo.jpg");
  writeFileSync(media, Buffer.from([0xff, 0xd8, 0xff]));
  const played = {
    testMessage: [await bot.testMessage("C1", { profile }), { niveau: "C1" }],
    testMedia: [await bot.testMedia(media, { profile }), { fichier: true }],
    testDue: [await bot.testDue(null, { profile }), { rappel: true }],
    testCallback: [await bot.testCallback({ ok: true }, { profile }), { retour: true }],
    testStatus: [await bot.testStatus(StatusKind.READ, { profile }), { lu: true }],
    testTool: [await bot.testTool("niveau", {}, { profile }), { vu: true }],
    testCallStart: [await bot.testCallStart({ profile }), { debut: true }],
    testCallSpeech: [await bot.testCallSpeech("allô", { profile }), { parole: true }],
    testCallKeys: [await bot.testCallKeys("12", { profile }), { touches: "12" }],
    testCallVideo: [await bot.testCallVideo(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), { profile }), { image: 4 }],
    testCallCamera: [await bot.testCallCamera(false, { profile }), { camera: false }],
    testCallMicrophone: [await bot.testCallMicrophone(false, { profile }), { micro: false }],
    testCallInterrupted: [await bot.testCallInterrupted({ at: 3, profile }), { coupe: 3 }],
    testCallStream: [await bot.testCallStream("stopped", { profile }), { flux: "stopped" }],
    testCallEnd: [await bot.testCallEnd({ profile }), { fin: true }],
    testBeforeReply: [await bot.testBeforeReply("horaires", { profile }), { avant: true }],
    testToolCall: [await bot.testToolCall("rembourser", {}, { profile }), { outil: true }],
    testAfterReply: [await bot.testAfterReply("Demain.", { profile }), { apres: true }],
    testUnknown: [await bot.testUnknown("Mars ?", { profile }), { inconnu: true }],
    testLimit: [await bot.testLimit("encore", { profile }), { limite: true }],
    testCallLimit: [await bot.testCallLimit({ profile }), { limite: true }],
    testLimitNear: [await bot.testLimitNear(80, { profile }), { alerte: true }],
    testPaid: [await bot.testPaid("exam", { profile }), { paye: "exam" }],
    testRefunded: [await bot.testRefunded("exam", { profile }), { rendu: "exam" }],
  };
  // Every test… of the bot is here (a method: `bot.testIdentity` is the identity its turns read, not a turn).
  // But `bot.testSchedule`: nobody is behind a scheduled task, so there is no profile to give or to read.
  const methods = Object.getOwnPropertyNames(Bot.prototype)
    .filter((name) => /^test[A-Z]/.test(name) && name !== "testSchedule" && name !== "testChannelConnected" && name !== "testAccountChange" && name !== "testLinking" && typeof Object.getOwnPropertyDescriptor(Bot.prototype, name).value === "function").sort();
  assert.deepEqual(Object.keys(played).sort(), methods);
  for (const [name, [result, added]] of Object.entries(played)) {
    assert.deepEqual(result.profile, { niveau: "B1", ...added }, name);
    assert.ok(Object.isFrozen(result), name);
  }
  assert.equal(played.testTool[0].content, "B1");
  assert.deepEqual(played.testTool[0].toWire(), { contenu: "B1" });
  // The profile given is never changed by the test.
  assert.deepEqual(profile, { niveau: "B1" });
  // Without { profile }: an empty one.
  assert.deepEqual((await bot.testMessage("")).profile, {});
  for (const wrong of [["B1"], "B1", 3]) await refused(() => bot.testMessage("", { profile: wrong }), ProfileError, "testMessage: `profile` is a plain object");
  await refused(() => bot.testTool("niveau", {}, { profile: { clear: 1 } }), ProfileError, 'cannot hold a key "clear"');
});

// ---- Played on this machine ------------------------------------------------------------------------

const ANGLAIS = `import { Bot, Reply } from "technas/bot";

const bot = new Bot("anglais");

bot.onMessage((message, ctx) => {
  if (message.text === "oublie") ctx.profile.clear();
  else if (message.text) ctx.profile.niveau = message.text;
  return Reply.text(String(ctx.profile.get("niveau", "aucun")));
});

export const handle = bot.handle;
`;

let count = 0;
function folder(source = ANGLAIS) {
  const root = join(tmp, `anglais_${++count}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), source);
  return root;
}

test("run: the profile given is on the event played; without one, an empty one", async () => {
  const root = folder();
  let result = await run(root, messageEvent(""), { remember: false, profile: { niveau: "B2" } });
  assert.deepEqual([result.ok, result.response.actions[0].texte, "profil" in result.response], [true, "B2", false]);
  result = await run(root, messageEvent(""), { remember: false });
  assert.equal(result.response.actions[0].texte, "aucun");
  result = await run(root, messageEvent("C1"), { remember: false, profile: { niveau: "B2" } });
  assert.deepEqual(result.response.profil, { niveau: "C1" });
  await refused(() => run(root, messageEvent(""), { profile: ["B2"] }), TechnasError, "profile is an object");
  // The event given is not changed.
  const event = toolEvent("lire");
  const tool = folder(`import { Bot } from "technas/bot";
const bot = new Bot("lecteur").tool("lire", { description: "Lit ce que le bot garde de la personne." }, (args, ctx) => JSON.stringify({ ...ctx.profile }));
export const handle = bot.handle;
`);
  result = await run(tool, event, { remember: false, profile: { a: 1 } });
  assert.equal(result.response.contenu, '{"a":1}', result.logs);
  assert.ok(!("profile" in event) && !("settings" in event));
});

test("technas run --profile: kept per sender in .technas/profile.json, read again, '{}' starts over", async () => {
  const root = folder();
  const said = async (...more) => {
    const r = await technas(["run", root, "--json", ...more]);
    assert.equal(r.code, 0, r.err);
    return JSON.parse(r.out).response.actions[0].texte;
  };
  const file = join(root, ".technas", "profile.json");
  assert.equal(await said("--message", "C1"), "C1");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { 22890000000: { niveau: "C1" } });
  assert.equal(await said("--message", ""), "C1", "the next run reads it back");
  assert.equal(await said("--message", "", "--sender", "22890000001"), "aucun", "per sender");
  assert.equal(await said("--message", "", "--profile", '{"niveau": "A1"}'), "A1", "--profile replaces it");
  assert.equal(await said("--message", ""), "A1", "and keeps it");
  assert.equal(await said("--message", "", "--profile", "{}"), "aucun", "'{}' starts over");
  assert.equal(await said("--message", "B2"), "B2");
  assert.equal(await said("--message", "oublie"), "aucun");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {}, "null forgets it");
  let r = await technas(["run", root, "--message", "B1", "--no-color"]);
  assert.ok(r.out.includes(`profile kept in ${file} for the next run (start over: --profile '{}')`), r.out);
  r = await technas(["run", root, "--message", "oublie", "--no-color"]);
  assert.ok(r.out.includes("profile of the person: forgotten"), r.out);
  for (const wrong of ["[1]", "nope", "null", "1"]) {
    r = await technas(["run", root, "--message", "", "--profile", wrong]);
    assert.ok(r.code === 2 && r.err.includes("--profile is a JSON object") && r.err.includes("('{}' starts over)"), r.err);
  }
  assert.ok(existsSync(join(root, ".technas", ".gitignore")));
});

// ---- Read and deleted by number --------------------------------------------------------------------

function hub(body = {}, status = 200) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push([init.method, new URL(url).pathname]);
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, functions: createTechnasFunctions({ secret: SECRET, fetch }) };
}

test("t.functions.profiles: get, delete, export, erase, by the public routes, the number without its +", async () => {
  let h = hub({ profile: { niveau: "B1" } });
  assert.deepEqual(await h.functions.profiles.get("anglais", "+228 90-00.00 (00)"), { niveau: "B1" });
  assert.deepEqual(h.seen, [["GET", "/v1/functions/anglais/profiles/22890000000"]]);
  h = hub({ deleted: true });
  assert.equal(await h.functions.profiles.delete("anglais", "22890000000"), true);
  assert.equal(await hub({ deleted: false }).functions.profiles.delete("anglais", "22890000000"), false);
  assert.deepEqual(h.seen, [["DELETE", "/v1/functions/anglais/profiles/22890000000"]]);
  h = hub({ profiles: { anglais: { niveau: "B1" } } });
  assert.deepEqual(await h.functions.profiles.export("+22890000000"), { anglais: { niveau: "B1" } });
  assert.deepEqual(h.seen, [["GET", "/v1/profiles/22890000000"]]);
  h = hub({ deleted: ["anglais"] });
  assert.deepEqual(await h.functions.profiles.erase("22890000000"), ["anglais"]);
  assert.deepEqual(h.seen, [["DELETE", "/v1/profiles/22890000000"]]);
  assert.deepEqual(await hub({}).functions.profiles.get("anglais", "22890000000"), {});
  assert.deepEqual(await hub({}).functions.profiles.export("22890000000"), {});
  assert.deepEqual(await hub({}).functions.profiles.erase("22890000000"), []);
});

test("t.functions.profiles refuses a wrong number or name before sending anything", async () => {
  const h = hub();
  for (const call of [() => h.functions.profiles.get("anglais", "abc"), () => h.functions.profiles.export("12345"), () => h.functions.profiles.erase("2289000000000000"),
    () => h.functions.profiles.delete("anglais", "+"), () => h.functions.profiles.export("++22890000000"), () => h.functions.profiles.get("anglais", null),
    () => h.functions.profiles.get("Mal nom", "22890000000")]) {
    const error = await refused(call, TechnasError);
    assert.ok(["invalid_request", "not_found"].includes(error.code), error.code);
  }
  await refused(() => h.functions.profiles.export("12345"), TechnasError, "number is a phone number with its country code, e.g. +22890000000");
  assert.deepEqual(h.seen, []);
  // 6 and 15 digits are the bounds.
  await hub().functions.profiles.export("123456");
  await hub().functions.profiles.export("+123456789012345");
});

test("technas profile get, delete, export and erase", async () => {
  const replies = { "GET /v1/functions/anglais/profiles/22890000000": { profile: { niveau: "B1" } },
    "DELETE /v1/functions/anglais/profiles/22890000000": { deleted: false }, "GET /v1/profiles/22890000000": { profiles: {} },
    "DELETE /v1/profiles/22890000000": { deleted: ["anglais", "quiz"] } };
  const reply = (req) => ({ status: 200, body: replies[`${req.method} ${req.path}`] });
  let r = await technas(["profile", "get", "anglais", "+22890000000", "--json"], { reply });
  assert.deepEqual([r.code, JSON.parse(r.out)], [0, { profile: { niveau: "B1" } }]);
  r = await technas(["profile", "get", "anglais", "+22890000000"], { reply });
  assert.ok(r.out.includes('"niveau": "B1"'), r.out);
  r = await technas(["profile", "delete", "anglais", "22890000000"], { reply });
  assert.ok(r.code === 0 && r.out.includes("anglais kept nothing of this person"), r.out);
  r = await technas(["profile", "export", "22890000000"], { reply });
  assert.ok(r.code === 0 && r.out.includes("no bot keeps anything of this person"), r.out);
  r = await technas(["profile", "erase", "+22890000000", "--json"], { reply });
  assert.deepEqual(JSON.parse(r.out), { deleted: ["anglais", "quiz"] });
  r = await technas(["profile", "erase", "+22890000000"], { reply });
  assert.ok(r.out.includes("forgotten in 2 bots: anglais, quiz"), r.out);
  assert.deepEqual(r.seen.map((req) => [req.method, req.path]), [["DELETE", "/v1/profiles/22890000000"]]);
  r = await technas(["profile", "export", "abc"], { reply });
  assert.ok(r.code === 1 && r.err.includes("invalid_request") && !r.seen.length, r.err);
  for (const [argv, word] of [[["profile"], "a command is missing"], [["profile", "get", "anglais"], "a name and a phone number"],
    [["profile", "export"], "a phone number"], [["profile", "erase", "1", "2"], "too many arguments"]]) {
    r = await technas(argv);
    assert.ok(r.code === 2 && r.err.includes(word), `${argv.join(" ")}: ${r.err}`);
  }
  r = await technas(["profile", "export", "--help"]);
  assert.ok(r.code === 0 && r.out.includes("technas profile export +22890000000"), r.out);
});

// ---- Said everywhere -------------------------------------------------------------------------------

test("the guide, the limits and the docs say it, with 0.18.0 and after", () => {
  assert.equal(LIMITS.profile, 4096);
  assert.deepEqual(GUIDE.commands.filter((c) => c.name.startsWith("profile")).map((c) => c.name), ["profile get", "profile delete", "profile export", "profile erase"]);
  assert.ok(GUIDE.classes.find((c) => c.name === "Context").members.some((m) => m.name === "profile" && m.summary.includes("Not for sensitive data")));
  assert.ok(GUIDE.exceptions.some((e) => e.name === "ProfileError"));
  assert.ok(GUIDE.limits.some((l) => l.name === "profile" && l.value === 4096 && l.text.includes("Not for sensitive data")));
  assert.ok(GUIDE.wire.profile.includes("only when it changed"));
  assert.deepEqual([GUIDE.wire.events[0].event.profile, GUIDE.wire.events[0].answer.profil], [{ niveau: "B1" }, { niveau: "B2" }]);
  assert.ok(GUIDE.commands.find((c) => c.name === "run").options.some((o) => o.flags[0] === "--profile"));
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const said of ["ctx.profile", "ProfileError", "{ profile", "technas profile export", "functions.profiles", "--profile"]) {
      assert.ok(text.includes(said), `${name}: ${said}`);
    }
    assert.ok(text.includes("4,096") || text.includes("4 096"), `${name}: the limit`);
    assert.ok(/sensitive data|données sensibles/.test(text), `${name}: not for sensitive data`);
    assert.ok(/never a list|jamais une liste/.test(text), `${name}: by number, never a list`);
  }
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) assert.ok(read(name).includes("technas-node#v0.82.0"), name);
  for (const name of ["src/bot.d.mts", "src/functions.d.ts"]) assert.ok(read(name).includes("profile"), name);
});
