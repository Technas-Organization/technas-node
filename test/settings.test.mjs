// 0.16.0: settings changed without deploying.
//
// The bot declares them (`new Bot(name, { settings: [new Setting(...)] })`), the manifest carries them (`reglages`),
// Technas keeps one value per bot and per account, checks it against the version in service, and sends them ALL with
// each event (`settings`). The code reads `ctx.settings.images` or `ctx.settings.get("images", "noir_et_blanc")`.
// Same contract as technas-python 0.16.0. No test reaches a real network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, LIMITS, Reply, Setting, SettingError, Settings, StatusKind, Context } from "../src/bot.mjs";
import { TechnasError, createTechnasFunctions, localSettings, messageEvent, run, toolEvent } from "../src/functions.js";
import { GUIDE } from "../src/guide.js";
import { SECRET, technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-settings-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const IMAGES = () => new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc", description: "Les images du test" });
const QUESTIONS = () => new Setting("questions", { default: 20 });

// A bot that answers with what it reads in ctx.settings.
function anglais() {
  return new Bot("anglais", { settings: [IMAGES(), QUESTIONS(), new Setting("audio", { default: false })] })
    .onMessage((message, ctx) => Reply.text(`${ctx.settings.images} ${ctx.settings.get("questions", 1)} ${ctx.settings.audio}`));
}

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

const said = async (promise) => (await promise).reply.texts[0];

// ---- Declared ---------------------------------------------------------------------------------------

test("a Setting: its type is the one of its default, its choices hold the default, and it is frozen", () => {
  const images = IMAGES();
  assert.deepEqual([images.name, images.type, images.default, [...images.choices], images.description], ["images", "string", "noir_et_blanc", ["noir_et_blanc", "couleur"], "Les images du test"]);
  assert.deepEqual([QUESTIONS().type, new Setting("audio", { default: true }).type, QUESTIONS().choices, QUESTIONS().description], ["number", "boolean", null, null]);
  assert.ok(Object.isFrozen(images) && Object.isFrozen(images.choices));
  assert.deepEqual(images.toWire(), { nom: "images", type: "texte", defaut: "noir_et_blanc", choix: ["noir_et_blanc", "couleur"], description: "Les images du test" });
  assert.deepEqual(QUESTIONS().toWire(), { nom: "questions", type: "nombre", defaut: 20 });
  assert.deepEqual(new Setting("audio", { default: false }).toWire(), { nom: "audio", type: "booleen", defaut: false });
  assert.deepEqual([images.allows("couleur"), images.allows("rouge"), images.allows(1), QUESTIONS().allows(3.5), QUESTIONS().allows("3"), QUESTIONS().allows(true),
    QUESTIONS().allows(Number.NaN)], [true, false, false, true, false, false, false]);
  assert.equal(images.check("couleur"), "couleur");
  assert.throws(() => images.check("rouge"), (e) => e instanceof SettingError && e.code === "invalid_setting" && e.message.includes('"noir_et_blanc", "couleur"'));
  assert.throws(() => QUESTIONS().check("3"), (e) => e instanceof SettingError && e.message.includes("a number"));
});

test("a Setting declared wrong throws SettingError, which says what to write", () => {
  const wrong = [
    [() => new Setting("Images", { default: "a" }), "lowercase letter"],
    [() => new Setting("1images", { default: "a" }), "lowercase letter"],
    [() => new Setting(`a${"b".repeat(40)}`, { default: "a" }), "up to 39"],
    [() => new Setting("get", { default: "a" }), "ctx.settings.get is a method"],
    [() => new Setting("has", { default: "a" }), "ctx.settings.has is a method"],
    [() => new Setting("constructor", { default: "a" }), "is a method"],
    [() => new Setting("images"), "needs a default"],
    [() => new Setting("images", { choices: ["a"] }), "needs a default"],
    [() => new Setting("images", { default: "a", choix: ["a"] }), "`choix` is not one of them"],
    [() => new Setting("images", { default: null }), "a number or true/false"],
    [() => new Setting("images", { default: { a: 1 } }), "a number or true/false"],
    [() => new Setting("images", { default: "x".repeat(LIMITS.settingText + 1) }), `${LIMITS.settingText} characters`],
    [() => new Setting("images", { default: Number.POSITIVE_INFINITY }), "a number or true/false"],
    [() => new Setting("images", { default: "a", choices: "a" }), "is an array"],
    [() => new Setting("audio", { default: true, choices: [true, false] }), "takes no choices"],
    [() => new Setting("images", { default: "a", choices: [] }), "1 to 20"],
    [() => new Setting("images", { default: "a", choices: Array.from({ length: 21 }, (_, i) => `c${i}`) }), "1 to 20"],
    [() => new Setting("images", { default: "a", choices: ["a", 1] }), "is not a string like its default"],
    [() => new Setting("images", { default: "a", choices: ["a", "a"] }), "twice"],
    [() => new Setting("images", { default: "a", choices: ["b", "c"] }), "is not among its choices"],
    [() => new Setting("images", { default: "a", description: "x".repeat(LIMITS.settingDescription + 1) }), `${LIMITS.settingDescription} characters`],
  ];
  for (const [build, word] of wrong) assert.throws(build, (e) => e instanceof SettingError && e.message.includes(word), word);
});

test("the bot: 20 settings at most, each once, Setting objects only; the manifest carries them as reglages", () => {
  assert.deepEqual(anglais().manifest().reglages, [
    { nom: "images", type: "texte", defaut: "noir_et_blanc", choix: ["noir_et_blanc", "couleur"], description: "Les images du test" },
    { nom: "questions", type: "nombre", defaut: 20 }, { nom: "audio", type: "booleen", defaut: false }]);
  assert.deepEqual(anglais().settings.map((setting) => setting.name), ["images", "questions", "audio"]);
  assert.ok(Object.isFrozen(anglais().settings));
  // No setting: nothing in the manifest, as before.
  assert.ok(!("reglages" in new Bot("x1").onMessage(() => "ok").manifest()));
  assert.throws(() => new Bot("x1", { settings: [IMAGES(), IMAGES()] }), (e) => e instanceof SettingError && e.message.includes("twice"));
  assert.throws(() => new Bot("x1", { settings: Array.from({ length: 21 }, (_, i) => new Setting(`s${i}`, { default: 1 })) }),
    (e) => e instanceof SettingError && e.message.includes("20 at most"));
  assert.throws(() => new Bot("x1", { settings: [{ name: "images", default: "a" }] }), (e) => e instanceof BotError && e.message.includes("array of Setting"));
  assert.throws(() => new Bot("x1", { settings: IMAGES() }), (e) => e instanceof BotError && e.message.includes("array of Setting"));
  assert.ok(new Bot("x1", { settings: Array.from({ length: 20 }, (_, i) => new Setting(`s${i}`, { default: 1 })) }));
});

// ---- Read by the code ------------------------------------------------------------------------------

test("ctx.settings: the value the event carries, else the default; frozen, get and has", async () => {
  const seen = [];
  const bot = new Bot("anglais", { settings: [IMAGES(), QUESTIONS()] }).onMessage((message, ctx) => { seen.push(ctx.settings); return "ok"; });
  await bot.handle({ type: "whatsapp.message", text: "a", from: "1", settings: { images: "couleur", questions: 5 } });
  await bot.handle({ type: "whatsapp.message", text: "a", from: "1" });
  const [set, none] = seen;
  assert.ok(set instanceof Settings && Object.isFrozen(set));
  assert.deepEqual({ ...set }, { images: "couleur", questions: 5 });
  assert.deepEqual({ ...none }, { images: "noir_et_blanc", questions: 20 });
  assert.deepEqual([set.images, set.get("images", "x"), set.get("absent", "x"), set.get("absent"), set.has("images"), set.has("absent"), set.absent],
    ["couleur", "couleur", "x", undefined, true, false, undefined]);
  assert.equal(JSON.stringify(set), '{"images":"couleur","questions":5}');
  assert.throws(() => { "use strict"; set.images = "rouge"; }, TypeError);
  assert.equal(set.images, "couleur");
});

test("handle: a setting the bot no longer declares is left out, a value it no longer allows gives the default", async () => {
  const bot = anglais();
  const wire = await bot.handle({ type: "whatsapp.message", text: "a", from: "1",
    settings: { images: "rouge", questions: "5", audio: 1, inconnu: "x" } });
  assert.equal(wire.actions[0].texte, "noir_et_blanc 20 false");
  for (const given of [null, "x", ["couleur"], 3]) {
    assert.equal((await bot.handle({ type: "whatsapp.message", text: "a", from: "1", settings: given })).actions[0].texte, "noir_et_blanc 20 false");
  }
});

test("every event carries them: tool, call, AI steps, reminder, return address, status", async () => {
  const seen = {};
  const keep = (where) => (thing, ctx) => { seen[where] = ctx.settings.images; };
  const bot = new Bot("anglais", { settings: [IMAGES()], timeout: 6 })
    .onMessage((message, ctx) => { seen.message = ctx.settings.images; ctx.later({ after: 30 }); ctx.callback({}); return Reply.text("ok").track("q1"); })
    .onDue((due, ctx) => { keep("due")(due, ctx); })
    .onCallback((result, ctx) => { keep("callback")(result, ctx); })
    .onStatus((status, ctx) => { keep("status")(status, ctx); })
    .onCallStart((start, ctx) => { keep("callStart")(start, ctx); return "Bonjour, je vous écoute."; })
    .onCallSpeech((turn, ctx) => { keep("callSpeech")(turn, ctx); return "D'accord."; })
    .beforeReply((message, ctx) => { keep("beforeReply")(message, ctx); });
  bot.tool("niveau", { description: "Le niveau de la personne" }, (args, ctx) => { seen.tool = ctx.settings.images; return { ok: true }; });
  const settings = { images: "couleur" };
  await bot.testMessage("a", { settings });
  await bot.testTool("niveau", {}, { settings });
  await bot.testDue(null, { settings });
  await bot.testCallback({ ok: true }, { settings });
  await bot.testStatus(StatusKind.READ, { key: "q1", settings });
  await bot.testCallStart({ settings });
  await bot.testCallSpeech("oui", { settings });
  await bot.testBeforeReply("horaires", { settings });
  assert.deepEqual(seen, { message: "couleur", tool: "couleur", due: "couleur", callback: "couleur", status: "couleur", callStart: "couleur",
    callSpeech: "couleur", beforeReply: "couleur" });
  // As Technas sends them: on the wire too.
  for (const event of [{ type: "connector.tool", outil: "niveau", arguments: {}, from: "1" }, { type: "call.start", call: "c1", from: "1" },
    { type: "task.due", task: "t", data: null, attempt: 1, retry: 0, can_reply: true, origin_id: "o", from: "1" }]) {
    seen.tool = seen.callStart = seen.due = null;
    await bot.handle({ ...event, settings: { images: "couleur" } });
    assert.ok([seen.tool, seen.callStart, seen.due].includes("couleur"), event.type);
  }
  // Without settings given, each test plays the defaults.
  await bot.testTool("niveau", {});
  assert.equal(seen.tool, "noir_et_blanc");
});

test("a test on this machine refuses what Technas would refuse: an unknown setting, a value not allowed, not an object", async () => {
  const bot = anglais();
  assert.equal(await said(bot.testMessage("a")), "noir_et_blanc 20 false");
  assert.equal(await said(bot.testMessage("a", { settings: { images: "couleur", questions: 5, audio: true } })), "couleur 5 true");
  await refused(() => bot.testMessage("a", { settings: { inconnu: 1 } }), SettingError, 'no setting "inconnu"', "declared: images, questions, audio", "new Setting(\"inconnu\"");
  await refused(() => bot.testMessage("a", { settings: { images: "rouge" } }), SettingError, '"rouge"', '"noir_et_blanc", "couleur"');
  await refused(() => bot.testMessage("a", { settings: { questions: "5" } }), SettingError, "a number");
  await refused(() => bot.testMessage("a", { settings: { audio: "true" } }), SettingError, "a boolean");
  await refused(() => bot.testMessage("a", { settings: "images=couleur" }), SettingError, "testMessage: `settings` is an object");
  await refused(() => bot.testMedia(new URL("../package.json", import.meta.url).pathname, { settings: { images: "rouge" } }), SettingError, '"rouge"');
  await refused(() => new Bot("b1").onMessage(() => "ok").testMessage("a", { settings: { images: "couleur" } }), SettingError, "declared: none");
});

test("a Context built by hand reads a plain object or a Settings, and has none otherwise", () => {
  assert.deepEqual({ ...new Context({}, {}).settings }, {});
  assert.equal(new Context({}, { settings: { images: "couleur" } }).settings.images, "couleur");
  const given = new Settings({ images: "couleur" });
  assert.equal(new Context({}, { settings: given }).settings, given);
});

// ---- Played on this machine ------------------------------------------------------------------------

const ANGLAIS = `import { Bot, Reply, Setting } from "technas/bot";

const bot = new Bot("anglais", { settings: [
  new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc" }),
  new Setting("questions", { default: 20 }),
  new Setting("code", { default: "07" }),
] });

bot.onMessage((message, ctx) => Reply.text(JSON.stringify({ ...ctx.settings })));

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

test("localSettings: the defaults of the manifest, replaced by what is given; Technas's refusals", () => {
  const manifest = { reglages: [{ nom: "images", type: "texte", defaut: "noir_et_blanc", choix: ["noir_et_blanc", "couleur"] }, { nom: "questions", type: "nombre", defaut: 20 },
    { nom: "audio", type: "booleen", defaut: false }] };
  assert.deepEqual(localSettings(manifest), { images: "noir_et_blanc", questions: 20, audio: false });
  assert.deepEqual(localSettings(manifest, { images: "couleur", questions: 2.5, audio: true }), { images: "couleur", questions: 2.5, audio: true });
  assert.deepEqual(localSettings({}), {});
  for (const [given, word] of [[{ x: 1 }, 'no setting "x"'], [{ images: "rouge" }, '"noir_et_blanc", "couleur"'], [{ questions: "2" }, "a number"],
    [{ audio: 1 }, "a boolean"], [{ questions: Number.NaN }, "a number"], ["x", "is an object"]]) {
    assert.throws(() => localSettings(manifest, given), (e) => e instanceof TechnasError && e.code === "invalid_request" && e.message.includes(word), word);
  }
});

test("run: every event carries the settings, defaults included, as Technas sends them", async () => {
  const root = folder();
  let result = await run(root, messageEvent("a"), { remember: false });
  assert.deepEqual(JSON.parse(result.response.actions[0].texte), { images: "noir_et_blanc", questions: 20, code: "07" });
  result = await run(root, messageEvent("a"), { remember: false, settings: { images: "couleur" } });
  assert.deepEqual(JSON.parse(result.response.actions[0].texte), { images: "couleur", questions: 20, code: "07" });
  await refused(() => run(root, messageEvent("a"), { settings: { images: "rouge" } }), TechnasError, '"rouge"');
  await refused(() => run(root, messageEvent("a"), { settings: { inconnu: 1 } }), TechnasError, "declared: images, questions, code");
});

test("technas run --setting: read as the type the bot declares, refused like in service", async () => {
  const root = folder();
  let r = await technas(["run", root, "--message", "a", "--setting", "images=couleur", "--setting", "questions=5", "--setting", "code=12", "--json"]);
  assert.equal(r.code, 0, r.err);
  // "12" stays a text for a text setting; "5" is a number for a number setting.
  assert.deepEqual(JSON.parse(JSON.parse(r.out).response.actions[0].texte), { images: "couleur", questions: 5, code: "12" });
  r = await technas(["run", root, "--message", "a", "--setting", "images=rouge"]);
  assert.ok(r.code === 1 && r.err.includes('"rouge"'), r.err);
  r = await technas(["run", root, "--message", "a", "--setting", "images"]);
  assert.ok(r.code === 2 && r.err.includes("--setting is written key=value, e.g. --setting images=couleur"), r.err);
  r = await technas(["run", root, "--message", "a", "--setting", "inconnu=1"]);
  assert.ok(r.code === 1 && r.err.includes('no setting "inconnu"'), r.err);
});

// ---- Set at Technas --------------------------------------------------------------------------------

const WIRE = [{ name: "images", type: "string", choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc", description: "Les images", value: "couleur", set: true },
  { name: "questions", type: "number", choices: null, default: 20, value: 20, set: false }];

function hub(body = { settings: WIRE }, status = 200) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ path: new URL(url).pathname, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, functions: createTechnasFunctions({ secret: SECRET, fetch }) };
}

test("t.functions.settings: list, set, unset and put, each returning every setting", async () => {
  const { seen, functions } = hub();
  const listed = await functions.settings.list("anglais");
  assert.deepEqual(listed[0], { name: "images", type: "string", default: "noir_et_blanc", value: "couleur", choices: ["noir_et_blanc", "couleur"], description: "Les images", isSet: true });
  assert.deepEqual(listed[1], { name: "questions", type: "number", default: 20, value: 20, choices: null, description: null, isSet: false });
  await functions.settings.set("anglais", "images", "couleur");
  await functions.settings.unset("anglais", "images");
  await functions.settings.put("anglais", { images: "couleur", questions: null, audio: true });
  // Taken apart, a method still works.
  const { set } = functions.settings;
  await set("anglais", "questions", 5);
  assert.deepEqual(seen.map((r) => [r.method, r.path, r.body]), [
    ["GET", "/v1/functions/anglais/settings", undefined],
    ["PUT", "/v1/functions/anglais/settings", { values: { images: "couleur" } }],
    ["PUT", "/v1/functions/anglais/settings", { values: { images: null } }],
    ["PUT", "/v1/functions/anglais/settings", { values: { images: "couleur", questions: null, audio: true } }],
    ["PUT", "/v1/functions/anglais/settings", { values: { questions: 5 } }]]);
  // Nothing leaves when the request is wrong.
  for (const [call, word] of [[() => functions.settings.set("anglais", "images", null), "settings.unset"], [() => functions.settings.put("anglais", {}), "values is an object"],
    [() => functions.settings.put("anglais", { images: { a: 1 } }), "a text, a number, true or false"], [() => functions.settings.put("anglais", { " ": 1 }), "a setting name"],
    [() => functions.settings.put("anglais", { q: Number.NaN }), "a text, a number"], [() => functions.settings.list("Anglais"), "a function name"]]) {
    await refused(call, TechnasError, word);
  }
  assert.equal(seen.length, 5);
});

test("a refusal of Technas comes back as TechnasError invalid_function; a function lists its settings", async () => {
  const { functions } = hub({ code: "invalid_function", message: "réglage inconnu : 'x' (déclarés par ce bot : images)" }, 422);
  const error = await refused(() => functions.settings.set("anglais", "x", 1), TechnasError, "réglage inconnu");
  assert.equal(error.code, "invalid_function");
  const fn = await hub({ name: "anglais", settings: WIRE }).functions.get("anglais");
  assert.deepEqual(fn.settings.map((x) => [x.name, x.value, x.isSet]), [["images", "couleur", true], ["questions", 20, false]]);
  assert.ok(!("settings" in await hub({ name: "anglais" }).functions.get("anglais")));
});

test("technas settings list, set and unset: the value typed is read as the setting declares it", async () => {
  const reply = (req) => ({ status: 200, body: { settings: req.method === "GET" ? WIRE : [{ ...WIRE[0], value: "noir_et_blanc", set: false }, WIRE[1]] } });
  let r = await technas(["settings", "list", "anglais"], { reply, env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes('images = "couleur" (one of "noir_et_blanc", "couleur")') && r.out.includes("questions = 20 (default) (number)"), r.out);
  r = await technas(["settings", "list", "anglais", "--json"], { reply });
  assert.deepEqual(JSON.parse(r.out).settings, WIRE.map((x) => ({ description: null, ...x })));
  r = await technas(["settings", "set", "anglais", "questions", "10"], { reply });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.seen.at(-1).body, { values: { questions: 10 } });
  assert.ok(r.out.includes("questions set on anglais = 20") && r.out.includes("no deploy needed"), r.out);
  // A text setting keeps "10" a text.
  r = await technas(["settings", "set", "anglais", "images", "10"], { reply });
  assert.deepEqual(r.seen.at(-1).body, { values: { images: "10" } });
  r = await technas(["settings", "unset", "anglais", "images"], { reply });
  assert.deepEqual([r.code, r.seen.at(-1).method, r.seen.at(-1).body], [0, "PUT", { values: { images: null } }]);
  assert.ok(r.out.includes("images back to its default on anglais"), r.out);
  r = await technas(["settings", "list", "anglais"], { reply: () => ({ status: 200, body: { settings: [] } }) });
  assert.ok(r.out.includes("anglais declares no setting"), r.out);
  for (const [argv, word] of [[["settings"], "a command is missing"], [["settings", "set", "anglais", "images"], "a name, a setting and a value"],
    [["settings", "unset", "anglais"], "a name and a setting"], [["settings", "list"], "a name"], [["settings", "set", "a", "b", "c", "d"], "too many arguments"]]) {
    r = await technas(argv);
    assert.ok(r.code === 2 && r.err.includes(word), `${argv.join(" ")}: ${r.err}`);
  }
  r = await technas(["settings", "set", "--help"]);
  assert.ok(r.code === 0 && r.out.includes("technas settings set my_bot images couleur"), r.out);
});

test("the guide says it", () => {
  assert.deepEqual(GUIDE.commands.filter((c) => c.name.startsWith("settings")).map((c) => c.name), ["settings set", "settings unset", "settings list"]);
  assert.ok(GUIDE.classes.find((c) => c.name === "Context").members.some((m) => m.name === "settings"));
  assert.deepEqual(GUIDE.classes.find((c) => c.name === "Settings").members.map((m) => m.name), ["get", "has"]);
  assert.ok(GUIDE.exceptions.some((e) => e.name === "SettingError"));
  assert.ok(GUIDE.limits.some((l) => l.name === "settings" && l.value === 20));
  assert.deepEqual(GUIDE.wire.manifest.reglages[0].choix, ["noir_et_blanc", "couleur"]);
  assert.ok(GUIDE.wire.manifest_rules.startsWith("reglages: optional"));
  assert.ok(GUIDE.commands.find((c) => c.name === "run").options.some((o) => o.flags[0] === "--setting" && o.repeatable));
});
