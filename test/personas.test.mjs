// Personas (the person picks who talks) and what Technas reads while a call opens. No network.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Context, Language, MAX_PERSONAS, MAX_PRELOADS, Menu, Persona, Preload, ProfileError, Reply, Say, Voice, Warmth } from "../src/bot.mjs";
import { check, readManifest } from "../src/functions.js";

const CAMILLE = new Persona("camille", "Camille", { tone: "Warm and patient.", voice: Voice.CEDAR, pace: 0.8, warmth: Warmth.WARM });
const MAX = new Persona("max", "Max", { tone: "Direct.", pace: 1.1, warmth: Warmth.LIVELY });

const plain = (name = "persona_bot") => new Bot(name).onMessage(() => Reply.text("Bonjour."));
const botWith = (options) => plain().personas(CAMILLE, MAX, ...(options ? [options] : []));
const context = (event = {}) => new Context({}, event);

test("the personas go in the manifest as Technas reads them", () => {
  assert.deepEqual(botWith({ default: "max" }).manifest().personas, { liste: [
    { id: "camille", nom: "Camille", ton: "Warm and patient.", voix: "cedar", debit: 0.8, chaleur: "warm" },
    { id: "max", nom: "Max", ton: "Direct.", voix: "marin", debit: 1.1, chaleur: "lively" }], defaut: "max" });
  assert.equal(botWith().manifest().personas.defaut, "camille");
  assert.equal(botWith({ default: MAX }).manifest().personas.defaut, "max");
  assert.ok(!("personas" in plain().manifest()));
  const bare = new Persona("a", "A").toWire();
  assert.deepEqual([bare.debit, bare.chaleur, bare.voix, bare.ton], [0.9, "calm", "marin", ""]);
});

test("a wrong persona is refused, with its reason", () => {
  for (const [id, name, options] of [["Camille", "Camille"], ["a-b", "Camille"], ["camille", ""], ["camille", "x".repeat(21)], ["camille", "Camille", { tone: "x".repeat(601) }],
    ["camille", "Camille", { voice: "robot" }], ["camille", "Camille", { pace: 0.4 }], ["camille", "Camille", { pace: true }], ["camille", "Camille", { pace: NaN }],
    ["camille", "Camille", { warmth: "hot" }], ["camille", "Camille", { manner: "x".repeat(301) }], ["camille", "Camille", { manner: 3 }], ["camille", "Camille", { tempo: 1 }]]) {
    assert.throws(() => new Persona(id, name, options), BotError, JSON.stringify([id, name, options]).slice(0, 80));
  }
  assert.throws(() => new Persona("camille", "Camille", { voice: "robot" }), /Voice\.CEDAR/);
});

test("the list is checked when it is declared", () => {
  assert.throws(() => plain().personas(), BotError);
  assert.throws(() => plain().personas(CAMILLE, CAMILLE), /same id/);
  assert.throws(() => plain().personas(CAMILLE, { default: "max" }), /one of them \(camille\)/);
  assert.throws(() => plain().personas({ id: "camille" }), BotError);
  assert.throws(() => plain().personas(...Array.from({ length: MAX_PERSONAS + 1 }, (_, i) => new Persona(`p${i}`, `P${i}`))), BotError);
  assert.throws(() => botWith().personas(MAX), /once/);
});

test("ctx.persona is the pick of the profile, else what Technas sent", () => {
  const bot = botWith();
  assert.equal(context({ persona: "max", profile: {} }).persona, "max");
  assert.equal(context({ persona: "camille", profile: { _persona: "max" } }).persona, "max");
  assert.equal(bot.personaOf(context({ persona: "max", profile: {} })), MAX);
  assert.equal(bot.personaOf(context({ profile: { _persona: "gone" } })), CAMILLE);
  assert.equal(plain().personaOf(context()), null);
  assert.equal(context().persona, null);
});

test("a pick is kept in the profile, and can be forgotten", () => {
  const ctx = context({ persona: "camille", profile: {} });
  ctx.persona = MAX;
  assert.deepEqual([{ ...ctx.profile }, ctx.persona], [{ _persona: "max" }, "max"]);
  ctx.persona = null;
  assert.deepEqual([{ ...ctx.profile }, ctx.persona], [{}, null]);
  assert.throws(() => { ctx.persona = "Not An Id"; }, ProfileError);
});

test("the question offers one button per persona, and the pick leaves in the answer", async () => {
  const bot = new Bot("persona_bot").personas(CAMILLE, MAX);
  bot.onMessage((message, ctx) => (ctx.choosePersona(message.choice) ? Reply.text(`Noted: ${bot.personaOf(ctx).name}.`) : bot.personaQuestion("Who should talk with you?")));
  const event = { type: "whatsapp.message", from: "22890000000", text: "hi", state: {}, profile: {}, persona: "camille", now: 1797000000 };
  const asked = await bot.handle(event, {});
  assert.deepEqual(asked.actions[0].options.map((option) => option.id), ["persona_camille", "persona_max"]);
  assert.ok(!("profil" in asked));
  const kept = await bot.handle({ ...event, text: "Max", choice: "persona_max" }, {});
  assert.deepEqual([kept.actions[0].texte, kept.profil], ["Noted: Max.", { _persona: "max" }]);
  const ctx = context({ profile: {} });
  assert.deepEqual([ctx.choosePersona("oui"), ctx.choosePersona(null), ctx.persona], [false, false, null]);
  const eight = plain().personas(...Array.from({ length: MAX_PERSONAS }, (_, i) => new Persona(`p${i}`, `P${i}`)));
  assert.equal(eight.personaQuestion("Who?").toWire().actions[0].options.length, MAX_PERSONAS);
  assert.throws(() => plain().personaQuestion("?"), /needs bot\.personas/);
});

test("on a call, a menu offers one key per persona, and the key typed gives the persona", () => {
  const bot = botWith();
  const menu = bot.personaMenu("Who should talk with you?", { language: Language.EN });
  assert.ok(menu instanceof Menu);
  assert.deepEqual([menu.intro, menu.choices.map((one) => [one.key, one.label])], ["Who should talk with you?", [["1", CAMILLE.name], ["2", MAX.name]]]);
  assert.ok(menu.say().sentence.includes("press 1") && bot.personaMenu().say().sentence.includes("faites le 1"));
  assert.equal(bot.personaForKey(menu.choice("2").key), MAX);
  assert.throws(() => plain().personaMenu("?"), /personaMenu\(\.\.\.\) needs bot\.personas/);
  assert.deepEqual([bot.personaForKey("2"), bot.personaForKey("3"), bot.personaForKey("0"), bot.personaForKey(""), bot.personaForKey("1.0")], [MAX, null, null, null, null]);
});

test("the manner goes in the manifest only when given; live is off by default", () => {
  assert.equal(new Persona("tome", "Tome", { manner: "Icy and polite.  A pause before each punchline." }).toWire().maniere, "Icy and polite. A pause before each punchline.");
  assert.ok(!("maniere" in CAMILLE.toWire()) && !("en_appel" in botWith().manifest().personas));
  assert.equal(botWith({ live: true }).manifest().personas.en_appel, true);
  assert.throws(() => botWith({ live: "yes" }), BotError);
  assert.throws(() => botWith({ lives: true }), /not one of them/);
});

test("preload goes in the manifest, and is checked", () => {
  const bot = plain().preload(new Preload("memory", { by: "student" }));
  assert.deepEqual(bot.manifest().precharge, [{ collection: "memory", champ: "student" }]);
  assert.ok(!("precharge" in plain().manifest()));
  assert.throws(() => bot.preload(new Preload("notes", { by: "student" })), /once/);
  for (const wrong of [[], [new Preload("a", { by: "x" }), new Preload("a", { by: "y" })], ["memory"],
    Array.from({ length: MAX_PRELOADS + 1 }, (_, i) => new Preload(`c${i}`, { by: "x" }))]) assert.throws(() => plain().preload(...wrong), BotError);
  for (const [collection, by] of [["Memory", "student"], ["memory", "$where"], ["memory", ""], ["memory", undefined]]) {
    assert.throws(() => new Preload(collection, { by }), BotError);
  }
});

test("ctx.preloaded gives the documents read when the call was answered, or null", async () => {
  const ctx = context({ preloaded: { memory: [{ id: "d1", document: { p: "Likes football." } }, "x"], empty: [] } });
  const [doc, ...more] = ctx.preloaded("memory");
  assert.deepEqual([doc.id, doc.get("p"), more.length], ["d1", "Likes football.", 0]);
  assert.deepEqual([ctx.preloaded("empty"), ctx.preloaded("other"), ctx.preloaded("toString")], [[], null, null]);
  assert.deepEqual([context().preloaded("memory"), context({ preloaded: "x" }).preloaded("m")], [null, null]);

  const bot = new Bot("memoire").preload(new Preload("memory", { by: "student" }));
  bot.onCallSpeech((turn, c) => new Say(c.preloaded("memory")?.[0]?.get("p") ?? "Rien."));
  bot.onMessage(() => Reply.text("ok"));
  const event = { type: "call.speech", from: "22890000000", text: "bonjour", state: {}, now: 1797000000 };
  assert.equal((await bot.handle({ ...event, preloaded: { memory: [{ id: "d1", document: { p: "Likes football." } }] } }, {})).dire, "Likes football.");
  assert.equal((await bot.handle(event, {})).dire, "Rien.");
});

test("check accepts a bot with personas and preload, and reads its manifest", async (context) => {
  const root = mkdtempSync(join(tmpdir(), "technas-personas-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), `import { Bot, Persona, Preload, Voice, Warmth } from "technas/bot";
const bot = new Bot("persona_bot");
bot.personas(new Persona("camille", "Camille", { tone: "Warm.", voice: Voice.CEDAR, warmth: Warmth.WARM }), new Persona("max", "Max"), { default: "camille", live: true });
bot.preload(new Preload("memory", { by: "student" }));
bot.onMessage((message, ctx) => (ctx.choosePersona(message.choice) ? "Noted." : bot.personaQuestion("Who should talk with you?")));
export const handle = bot.handle;
`);
  const { manifest } = await check(root);
  assert.deepEqual(manifest.personas.liste.map((one) => one.id), ["camille", "max"]);
  assert.ok(manifest.precharge.length === 1 && manifest.personas.en_appel === true);
  assert.deepEqual(manifest, await readManifest(root));
});
