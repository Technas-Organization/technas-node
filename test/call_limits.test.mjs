// 0.27.0: the limits of calls, as for messages. `bot.limits(new PerUser({ calls }), new PerBot({ callMinutes }),
// new MaxCallDuration({ minutes }), { callAlerts, callMessage })` writes `limites_d_appel` in the manifest;
// `bot.onLimit` hears `limit.reached` (a message or a call), `bot.onLimitNear` hears `limit.near`;
// `ctx.limits.grant` lifts a limit for one person; `MaxPricePerMinute` refuses a country by the price of a minute.
// The shapes are the ones the hub reads. No test reaches a network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as botModule from "../src/bot.mjs";
import { Bot, BotError, Setting, SettingError, Channel, LIMIT_CAPS, LimitHit, LimitNear, LimitScope, MaxCallDuration, PerBot, PerUser, Reply, ReplyError, Say } from "../src/bot.mjs";
import * as functions from "../src/functions.js";
import { LIMIT_EVENTS, check, responseDefects } from "../src/functions.js";
import { Period } from "../src/index.js";
import { Allowed, Country, LimitMessage, MaxPricePerMinute, PrixMaxParMinute, countriesToWire } from "../src/limits.js";

const NOON = 1797000000;
const WHO = "22890000000";

const talking = (name = "accueil") => new Bot(name).onMessage(() => Reply.text("hi")).onCallSpeech(() => new Say("Bonjour."));

// The events as the hub builds them (limites_des_appels.Atteinte.en_evenement, Alerte.en_evenement, plus `communs`).
const refusedCall = (limit, more = {}) => ({ type: "limit.reached", call: "c1", limit, count: 3, resets_at: NOON, first: true, channel: "call",
  reprise: "demain à partir de 1 h (heure de Lomé)", from: WHO, country: "TG", language: "fr", timezone: "Africa/Lome", now: NOON - 60, state: {}, ...more });
const refusedMessage = (more = {}) => ({ type: "limit.reached", channel: "whatsapp", id: "wamid.1", text: "encore une", choice: null, from: WHO, name: "Afi",
  country: "TG", language: "fr", timezone: "Africa/Lome", now: NOON - 60, state: {}, limit: { messages: 50, period: "day" }, count: 50, resets_at: NOON, first: false,
  reprise: "demain", ...more });

test("the objects are the same from every entry, frozen, and never a bare value", () => {
  assert.equal(functions.PerUser, PerUser);
  assert.equal(functions.PerBot, PerBot);
  assert.equal(functions.Period, Period);
  assert.equal(botModule.Period, Period);
  assert.equal(functions.LimitMessage, botModule.LimitMessage);
  assert.deepEqual(LimitScope, { USER: "user", BOT: "bot" });
  for (const object of [LimitScope, LIMIT_CAPS, LIMIT_CAPS.user.calls, new PerUser({ calls: 3 }), new PerBot({ calls: 3 }), new MaxCallDuration({ minutes: 5 }),
    new MaxPricePerMinute({ eur: 0.08 })]) assert.ok(Object.isFrozen(object));
  const limit = new PerUser({ callMinutes: 60, per: Period.MONTH });
  assert.deepEqual([limit.messages, limit.calls, limit.callMinutes, limit.per, limit.scope], [null, null, 60, "month", "user"]);
  assert.equal(new PerUser({ calls: 3 }).per, Period.DAY);
});

test("a limit takes one measure, from 1 to the cap the hub keeps, per day or per month", () => {
  // The caps of the hub (limites_des_appels.PLAFONDS): the last value allowed, and the first refused.
  const caps = [
    [PerUser, "calls", Period.DAY, 20], [PerUser, "calls", Period.MONTH, 200], [PerUser, "callMinutes", Period.DAY, 120], [PerUser, "callMinutes", Period.MONTH, 1200],
    [PerBot, "calls", Period.DAY, 2000], [PerBot, "calls", Period.MONTH, 30000], [PerBot, "callMinutes", Period.DAY, 6000], [PerBot, "callMinutes", Period.MONTH, 100000],
  ];
  for (const [Kind, measure, per, most] of caps) {
    assert.equal(new Kind({ [measure]: most, per })[measure], most);
    assert.equal(new Kind({ [measure]: 1, per })[measure], 1);
    assert.throws(() => new Kind({ [measure]: most + 1, per }), (e) => e instanceof RangeError && e.message.includes(`from 1 to ${most.toLocaleString("en-US")}`), `${Kind.name} ${measure} ${per}`);
    for (const wrong of [0, -1, 1.5, "3", true, null]) assert.throws(() => new Kind({ [measure]: wrong, per }), RangeError);
  }
  assert.throws(() => new PerUser({ calls: 3, callMinutes: 10 }), /exactly one of messages, calls, callMinutes \(got calls, callMinutes\)/);
  assert.throws(() => new PerUser({}), /exactly one of/);
  assert.throws(() => new PerUser(), TypeError);
  assert.throws(() => new PerUser({ minutes: 10 }), /exactly one of/);
  assert.throws(() => new PerBot({ messages: 10 }), /exactly one of calls, callMinutes/);
  assert.throws(() => new PerUser({ calls: 3, per: Period.HOUR }), /Period\.DAY or Period\.MONTH/);
  assert.throws(() => new PerUser({ calls: 3, per: "jour" }), RangeError);
  assert.equal(new MaxCallDuration({ minutes: 30 }).minutes, 30);
  for (const wrong of [0, 31, 2.5, "10", undefined]) assert.throws(() => new MaxCallDuration({ minutes: wrong }), /from 1 to 30/);
});

test("bot.limits writes limites_d_appel as the hub reads it, and limites for messages", () => {
  const bot = talking().limits(
    new PerUser({ messages: 50, per: Period.DAY }),
    new PerUser({ calls: 3, per: Period.DAY }), new PerUser({ callMinutes: 60, per: Period.MONTH }),
    new PerBot({ callMinutes: 2000, per: Period.MONTH }), new MaxCallDuration({ minutes: 30 }),
    { callAlerts: [95, 80], callMessage: new LimitMessage("  Rappelle-moi {reprise}.  "), message: new LimitMessage("À demain !", { times: 2 }) });
  const manifest = bot.manifest();
  assert.deepEqual(manifest.limites_d_appel, {
    limites: [{ appels: 3, periode: "jour" }, { minutes: 60, periode: "mois" }, { minutes: 2000, periode: "mois", portee: "bot" }],
    duree_max_min: 30, alertes: [80, 95], mot: { texte: "Rappelle-moi {reprise}.", fois: 1 },
  });
  assert.deepEqual(manifest.limites, [{ messages: 50, periode: "jour", reglage: "messages_per_day" }]);
  assert.deepEqual(manifest.reglages, [{ nom: "messages_per_day", type: "nombre", defaut: 50, description: "Messages per person per day" }]);
  assert.deepEqual(manifest.mot_de_limite, { texte: "À demain !", fois: 2 });
  assert.ok(!manifest.evenements.includes("limit.reached") && !manifest.evenements.includes("limit.near"));

  // Only what was declared is written: a duration alone, alerts alone, nothing at all.
  assert.deepEqual(talking().limits(new MaxCallDuration({ minutes: 10 })).manifest().limites_d_appel, { duree_max_min: 10 });
  assert.deepEqual(talking().limits({ callAlerts: [50] }).manifest().limites_d_appel, { alertes: [50] });
  assert.deepEqual(talking().limits(new PerBot({ calls: 500 })).manifest().limites_d_appel, { limites: [{ appels: 500, periode: "jour", portee: "bot" }] });
  const plain = talking().manifest();
  assert.ok(!("limites_d_appel" in plain) && !("limites" in plain));
  const texts = talking().limits({ message: new LimitMessage("À demain !") }).manifest();
  assert.ok(!("limites_d_appel" in texts) && !("limites" in texts));
});

test("bot.limits refuses what the hub would refuse, and says what to write", () => {
  const refused = (build, word) => assert.throws(build, (e) => e instanceof BotError && e.message.includes(word), word);
  refused(() => talking().limits(new PerUser({ calls: 3 }), new PerUser({ calls: 5 })), "one limit of calls per day for a person, not two");
  refused(() => talking().limits(new PerBot({ callMinutes: 30, per: Period.MONTH }), new PerBot({ callMinutes: 40, per: Period.MONTH })), "for the bot, not two");
  refused(() => talking().limits(new PerUser({ messages: 5 }), new PerUser({ messages: 6 })), "one limit of messages per day");
  refused(() => talking().limits(new MaxCallDuration({ minutes: 5 }), new MaxCallDuration({ minutes: 6 })), "one MaxCallDuration at most");
  refused(() => talking().limits(3), "PerUser, PerBot and MaxCallDuration objects");
  refused(() => talking().limits("3 calls a day"), "Never a number or a plain object");
  refused(() => talking().limits(new LimitMessage("x")), "PerUser, PerBot and MaxCallDuration objects");
  refused(() => talking().limits(new PerUser({ calls: 3 }), { callMessage: "Rappelle demain" }), "callMessage: new LimitMessage");
  refused(() => talking().limits(new PerUser({ calls: 3 }), { alerts: [80] }), "the options are message, abuseMessage, callAlerts and callMessage");
  for (const wrong of [[], [0], [100], [80, 80], [1, 2, 3, 4, 5, 6], [80.5], ["80"], 80]) {
    refused(() => talking().limits({ callAlerts: wrong }), "different whole numbers from 1 to 99");
  }
  assert.deepEqual(talking().limits({ callAlerts: [1, 25, 50, 75, 99] }).manifest().limites_d_appel.alertes, [1, 25, 50, 75, 99]);
  const once = talking().limits(new PerUser({ calls: 3 }));
  refused(() => once.limits(new MaxCallDuration({ minutes: 5 })), "called once");
  // The same call may sit on the same period for a person and for the bot, and on two measures.
  assert.equal(talking().limits(new PerUser({ calls: 3 }), new PerBot({ calls: 300 }), new PerUser({ callMinutes: 30 })).manifest().limites_d_appel.limites.length, 3);
  // The text at the anti-abuse cap keeps its own call, before or after.
  const two = talking().limits({ abuseMessage: new LimitMessage("Trop de messages.") }).limits(new PerUser({ calls: 3 }));
  assert.deepEqual([two.manifest().mot_anti_abus.texte, two.manifest().limites_d_appel.limites.length], ["Trop de messages.", 1]);
});

test("bot.onLimit: a refused call arrives with its channel, scope and measure; what it returns is written", async () => {
  const seen = [];
  const bot = talking().limits(new PerUser({ calls: 3 })).onLimit((hit, ctx) => {
    seen.push(hit);
    ctx.state.refused = (ctx.state.refused ?? 0) + 1;
    return hit.first ? Reply.text(`Plus d'appel pour le moment. Rappelle-moi ${hit.localResume()}.`) : null;
  });
  assert.ok(bot.manifest().evenements.includes("limit.reached"));
  const answer = await bot.handle(refusedCall({ calls: 3, period: "day", scope: "user" }));
  assert.deepEqual(answer, { actions: [{ type: "texte", texte: "Plus d'appel pour le moment. Rappelle-moi demain à partir de 1 h (heure de Lomé)." }], etat: { refused: 1 } });
  assert.deepEqual(responseDefects("limit.reached", answer), []);
  const [hit] = seen;
  assert.ok(hit instanceof LimitHit && Object.isFrozen(hit));
  assert.deepEqual([hit.channel, hit.scope, hit.period, hit.calls, hit.callMinutes, hit.messages, hit.value, hit.count, hit.first, hit.sender, hit.callId, hit.onCall, hit.message],
    [Channel.CALL, LimitScope.USER, Period.DAY, 3, null, null, 3, 3, true, WHO, "c1", true, null]);
  assert.equal(hit.resetsAt.getTime(), NOON * 1000);
  assert.equal(hit.reprise, "demain à partir de 1 h (heure de Lomé)");
  assert.equal(hit.repriseLocale(), hit.localResume());

  // The minutes of the whole bot, for a month, not the first refusal: the handler stays quiet, nothing is sent.
  const quiet = await bot.handle(refusedCall({ call_minutes: 2000, period: "month", scope: "bot" }, { first: false, reprise: undefined, state: { refused: 1 } }));
  assert.deepEqual(quiet, { actions: [], etat: { refused: 2 } });
  assert.deepEqual(responseDefects("limit.reached", quiet), []);
  assert.deepEqual([seen[1].scope, seen[1].period, seen[1].callMinutes, seen[1].calls, seen[1].value, seen[1].first, seen[1].reprise],
    [LimitScope.BOT, Period.MONTH, 2000, null, 2000, false, null]);
  assert.equal(seen[1].localResume(), "2026-12-11 14:40 UTC");

  // A Say cannot answer a call that was never taken; one onLimit per bot; a bot that hears nothing cannot have one.
  await assert.rejects(talking().onLimit(() => new Say("Au revoir")).handle(refusedCall({ calls: 3, period: "day", scope: "user" })), ReplyError);
  assert.throws(() => talking().onLimit(() => null).onLimit(() => null), /ONE bot\.onLimit/);
  assert.throws(() => talking().onLimit("non"), BotError);
  assert.throws(() => new Bot("outil").tool("heure", { description: "L'heure qu'il est." }, () => "midi").onLimit(() => null).manifest(), /nothing that answers a message or a call/);
  await assert.rejects(talking().handle(refusedCall({ calls: 3 })), /has no bot\.onLimit/);
  // A bot that only takes calls hears the limit too.
  assert.ok(new Bot("voix").onCallSpeech(() => new Say("Bonjour.")).onLimit(() => null).manifest().evenements.includes("limit.reached"));
});

test("bot.onLimit: a message past a limit arrives with what the person wrote", async () => {
  let got = null;
  const bot = talking().limits(new PerUser({ messages: 50 })).onLimit((hit) => { got = hit; return Reply.text(`Reviens ${hit.localResume()}.`); });
  const answer = await bot.handle(refusedMessage());
  assert.deepEqual(answer, { actions: [{ type: "texte", texte: "Reviens demain." }] });
  assert.deepEqual([got.channel, got.scope, got.period, got.messages, got.calls, got.callMinutes, got.count, got.first, got.onCall, got.callId],
    [Channel.WHATSAPP, LimitScope.USER, Period.DAY, 50, null, null, 50, false, false, null]);
  assert.deepEqual([got.message.text, got.message.sender, got.sender], ["encore une", WHO, WHO]);
});

test("bot.onLimitNear: limit.near arrives as an object, sends nothing, and needs an alert", async () => {
  const seen = [];
  const bot = talking().limits(new PerUser({ callMinutes: 60, per: Period.MONTH }), { callAlerts: [80, 95] }).onLimitNear((near, ctx) => {
    seen.push(near);
    ctx.state.warned = near.percent;
  });
  const manifest = bot.manifest();
  assert.ok(manifest.evenements.includes("limit.near") && !manifest.evenements.includes("limit.reached"));
  // As the hub sends it (limites_des_appels.Alerte.en_evenement).
  const answer = await bot.handle({ type: "limit.near", call: "c1", limit: { call_minutes: 60, period: "month", scope: "user" }, percent: 80, used: 48, remaining: 12,
    resets_at: NOON, channel: "call", from: WHO, country: "TG", language: "fr", timezone: "Africa/Lome", now: NOON - 60, state: {} });
  assert.deepEqual(answer, { passer: true, etat: { warned: 80 } });
  assert.deepEqual(responseDefects("limit.near", answer), []);
  const [near] = seen;
  assert.ok(near instanceof LimitNear && Object.isFrozen(near));
  assert.deepEqual([near.limit, near.percent, near.used, near.remaining, near.channel, near.scope, near.period, near.callMinutes, near.calls, near.sender],
    [60, 80, 48, 12, Channel.CALL, LimitScope.USER, Period.MONTH, 60, null, WHO]);
  assert.equal(near.resetsAt.getTime(), NOON * 1000);

  await assert.rejects(talking().limits({ callAlerts: [80] }).onLimitNear(() => Reply.text("x")).handle({ type: "limit.near", limit: { calls: 3 }, percent: 80 }), ReplyError);
  // Declared without an alert: said when the manifest is built, whatever the order of the calls.
  assert.throws(() => talking().onLimitNear(() => {}).manifest(), /has bot\.onLimitNear and no alert.*callAlerts: \[80, 95\]/s);
  assert.throws(() => talking().onLimitNear(() => {}).limits(new PerUser({ calls: 3 })).manifest(), /no alert/);
  assert.ok(talking().onLimitNear(() => {}).limits({ callAlerts: [90] }).manifest().evenements.includes("limit.near"));
  assert.throws(() => talking().onLimitNear(() => {}).onLimitNear(() => {}), /ONE bot\.onLimitNear/);
  await assert.rejects(talking().handle({ type: "limit.near", limit: { calls: 3 }, percent: 80 }), /has no bot\.onLimitNear/);
});

test("ctx.limits.grant: one key per grant, as the hub reads `accorder`", async () => {
  const bot = talking().onLimit((hit, ctx) => {
    ctx.limits.grant(hit.sender, { calls: 2 });
    ctx.limits.grant(`+${hit.sender}`, { callMinutes: 30 });
    ctx.limits.grant(hit, { unlimitedCalls: true });
    ctx.limits.grant(ctx.user, { unlimitedCalls: false });
    ctx.limits.grant(hit.sender, { revokeCalls: true });
    ctx.limits.revokeCalls(hit.sender);
    ctx.limits.grant(hit.sender, { messages: 100 });
    ctx.limits.grant(hit.sender, { unlimited: true });
    ctx.limits.revoke(hit.sender);
    return null;
  });
  const answer = await bot.handle(refusedCall({ calls: 3, period: "day", scope: "user" }));
  assert.deepEqual(answer, { actions: [], accorder: [
    { de: WHO, appels: 2 }, { de: WHO, minutes_d_appel: 30 }, { de: WHO, appels_illimites: true }, { de: WHO, appels_illimites: false },
    { de: WHO, retirer_appels: true }, { de: WHO, retirer_appels: true }, { de: WHO, messages: 100 }, { de: WHO, illimite: true }, { de: WHO, retirer: true }] });
  assert.deepEqual(responseDefects("limit.reached", answer), []);

  // From a message too; nothing asked, nothing written.
  const shop = new Bot("boutique").onMessage((message, ctx) => {
    if (message.text === "payé") ctx.limits.grant(message, { callMinutes: 60 });
    return Reply.text("ok");
  });
  const event = (text) => ({ type: "whatsapp.message", channel: "whatsapp", text, from: WHO, language: "fr", timezone: "UTC", now: NOON, state: {} });
  assert.deepEqual((await shop.handle(event("payé"))).accorder, [{ de: WHO, minutes_d_appel: 60 }]);
  assert.ok(!("accorder" in await shop.handle(event("bonjour"))));

  const wrong = async (grant, word, person = WHO) => {
    const one = new Bot("refus").onMessage((message, ctx) => { ctx.limits.grant(person, grant); return Reply.text("ok"); });
    await assert.rejects(one.handle(event("x")), (e) => e instanceof BotError && e.message.includes(word), word);
  };
  await wrong({ calls: 2, callMinutes: 30 }, "exactly one of");
  await wrong({}, "exactly one of");
  await wrong(undefined, "exactly one of");
  await wrong({ appels: 2 }, "exactly one of");
  await wrong({ calls: 0 }, "from 1 to 1,000,000");
  await wrong({ callMinutes: 1_000_001 }, "from 1 to 1,000,000");
  await wrong({ calls: "2" }, "whole number");
  await wrong({ unlimitedCalls: 1 }, "true or false");
  await wrong({ revokeCalls: false }, "only true");
  await wrong({ calls: 2 }, "the person is a number", "Afi");
  await wrong({ calls: 2 }, "the person is a number", 22890000000);
  const many = new Bot("trop").onMessage((message, ctx) => { for (let i = 0; i < 21; i++) ctx.limits.grant(WHO, { calls: 1 }); return Reply.text("ok"); });
  await assert.rejects(many.handle(event("x")), /20 grants at most/);
  // Not in a tool the AI calls: the hub would drop it without a word.
  const tool = new Bot("outil").tool("cadeau", { description: "Offre un appel à la personne." }, (args, ctx) => { ctx.limits.grant(WHO, { calls: 1 }); return "fait"; });
  await assert.rejects(tool.handle({ type: "connector.tool", outil: "cadeau", arguments: {}, from: WHO }), /not in a tool called by the AI/);
});

test("MaxPricePerMinute: prix_max_minute_ueur in whole micro-euros, next to the price of a message", () => {
  const { pays } = talking().countries(new Allowed(Country.TG), new functions.MaxPricePerMessage({ eur: 0.01 }), new MaxPricePerMinute({ eur: 0.08 })).manifest();
  assert.deepEqual(pays, { autorises: ["TG"], prix_max_ueur: 10000, prix_max_minute_ueur: 80000 });
  assert.deepEqual(talking().pays(new PrixMaxParMinute({ euros: 0.0123457 })).manifest().pays, { prix_max_minute_ueur: 12346 });
  assert.ok(Number.isInteger(talking().countries(new MaxPricePerMinute({ eur: 0.1 + 0.2 })).manifest().pays.prix_max_minute_ueur));
  assert.equal(talking().countries(new MaxPricePerMinute({ eur: 10 })).manifest().pays.prix_max_minute_ueur, 10_000_000);
  for (const wrong of [0, -1, 10.01, "0.08", 0.0000001, undefined]) assert.throws(() => new MaxPricePerMinute({ eur: wrong }), /above 0 and at most 10/);
  assert.throws(() => talking().countries(0.08), BotError);
  // Without deploying, the price of a minute cannot be set yet: said, never dropped in silence.
  assert.throws(() => countriesToWire([new Allowed(Country.TG), new MaxPricePerMinute({ eur: 0.08 })]), /declared in the code of the bot/);
});

const tmp = mkdtempSync(join(tmpdir(), "technas-call-limits-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

function folder(name, body) {
  const root = join(tmp, name);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), `import { Bot, LimitMessage, MaxCallDuration, PerBot, PerUser, Period, Reply, Say } from "technas/bot";\n`
    + `const bot = new Bot("${name}", { fallback: "Un souci." });\nbot.onMessage(() => Reply.text("hi"));\nbot.onCallSpeech(() => new Say("Bonjour."));\n${body}\nexport const handle = bot.handle;\n`);
  return root;
}

test("check: a bot written with technas/bot alone passes with its limits, its onLimit and its onLimitNear", async () => {
  assert.deepEqual(LIMIT_EVENTS, ["envelope.threshold", "limit.reached", "limit.near"]);
  const found = await check(folder("limites", `bot.limits(new PerUser({ calls: 3, per: Period.DAY }), new PerBot({ callMinutes: 2000, per: Period.MONTH }),
  new MaxCallDuration({ minutes: 10 }), { callAlerts: [80], callMessage: new LimitMessage("Rappelle-moi {reprise}.") });
bot.onLimit((hit) => Reply.text(hit.localResume()));
bot.onLimitNear(() => {});`));
  assert.deepEqual(found.manifest.evenements, ["whatsapp.message", "call.speech", "limit.reached", "limit.near"]);
  assert.deepEqual(found.manifest.limites_d_appel, { limites: [{ appels: 3, periode: "jour" }, { minutes: 2000, periode: "mois", portee: "bot" }], duree_max_min: 10,
    alertes: [80], mot: { texte: "Rappelle-moi {reprise}.", fois: 1 } });
  // The alert of the envelope is an event the command knows too (a Threshold of technas/functions, here its shape).
  const envelope = await check(folder("enveloppe", "bot.onEnvelope({ kind: \"percent\", value: 20, toWire: () => ({ pourcentage: 20 }) }, () => {});"));
  assert.ok(envelope.manifest.evenements.includes("envelope.threshold"));
  // What the bot object refuses is said by check, with the sentence of the object.
  await assert.rejects(check(folder("sans_alerte", "bot.onLimitNear(() => {});")), (e) => e.defects.some((d) => d.includes("callAlerts: [80, 95]")));
  await assert.rejects(check(folder("trop", "bot.limits(new PerUser({ calls: 21, per: Period.DAY }));")), (e) => e.defects.some((d) => d.includes("from 1 to 20")));
});

test("responseDefects: what a limit answers, as the hub checks it", () => {
  assert.deepEqual(responseDefects("limit.reached", { actions: [] }), []);
  assert.deepEqual(responseDefects("limit.reached", {}), []);
  assert.deepEqual(responseDefects("limit.reached", { actions: [{ type: "texte", texte: "À demain." }], accorder: [{ de: WHO, appels: 1 }] }), []);
  assert.equal(responseDefects("limit.reached", { actions: [{ type: "inconnu" }] }).length, 1);
  assert.deepEqual(responseDefects("limit.near", { passer: true }), []);
  assert.equal(responseDefects("limit.near", { actions: [] }).length, 1);
  assert.deepEqual(responseDefects("envelope.threshold", { actions: [] }), []);
});

test("LimitMessage.perLanguage: one text per language of the person, as the hub reads it", () => {
  const { Language, LIMIT_MESSAGE_LANGUAGES, MessageDeLimite } = botModule;
  assert.equal(functions.LimitMessage, LimitMessage);
  assert.deepEqual([...LIMIT_MESSAGE_LANGUAGES], ["fr", "en", "de", "es", "pt", "it"]);
  // The simple form is what it was: one text, said as it is.
  const simple = new LimitMessage("  À demain !  ", { times: 2 });
  assert.deepEqual(simple.toWire(), { texte: "À demain !", fois: 2 });
  assert.deepEqual([simple.text, simple.times, simple.texts, simple.isPerLanguage, Object.isFrozen(simple)], ["À demain !", 2, null, false, true]);
  assert.deepEqual(new MessageDeLimite("À demain !", { fois: 3 }).toWire(), { texte: "À demain !", fois: 3 });
  assert.deepEqual(new LimitMessage("x").toWire(), { texte: "x", fois: 1 });

  const both = LimitMessage.perLanguage(new Map([[Language.FR, " Rappelle-moi {reprise}. "], [Language.EN, "Call me again {reprise}."]]), { default: " Call back {reprise}. ", times: 2 });
  assert.deepEqual(both.toWire(), { texte: "Call back {reprise}.", textes: { en: "Call me again {reprise}.", fr: "Rappelle-moi {reprise}." }, fois: 2 });
  assert.ok(both instanceof LimitMessage && both.isPerLanguage && Object.isFrozen(both) && Object.isFrozen(both.texts));
  // Without a default, `texte` is not written: the other languages get the sentence of Technas.
  const alone = LimitMessage.perLanguage(new Map([[Language.DE, "Bis {reprise}."]]));
  assert.deepEqual(alone.toWire(), { textes: { de: "Bis {reprise}." }, fois: 1 });
  assert.ok(!("texte" in alone.toWire()) && alone.text === null);
  const every = LimitMessage.perLanguage(new Map(LIMIT_MESSAGE_LANGUAGES.map((language) => [language, `x ${language}`])));
  assert.deepEqual(Object.keys(every.toWire().textes), ["de", "en", "es", "fr", "it", "pt"]);
  const french = MessageDeLimite.parLangue(new Map([[Language.FR, "À demain."]]), { defaut: "Tomorrow.", fois: 5 });
  assert.ok(french instanceof MessageDeLimite && french.estParLangue);
  assert.deepEqual(french.toWire(), { texte: "Tomorrow.", textes: { fr: "À demain." }, fois: 5 });

  // In the manifest: the messages and the calls.
  const manifest = talking().limits(new PerUser({ calls: 3 }), { message: both, callMessage: alone }).manifest();
  assert.deepEqual(manifest.mot_de_limite, both.toWire());
  assert.deepEqual(manifest.limites_d_appel.mot, { textes: { de: "Bis {reprise}." }, fois: 1 });
});

test("LimitMessage.perLanguage refuses what the hub would refuse, and where the hub takes one text only", () => {
  const { Language, CountryMessage } = botModule;
  const refused = (build, word, kind = Error) => assert.throws(build, (e) => e instanceof kind && e.message.includes(word), word);
  const fr = new Map([[Language.FR, "À demain."]]);
  refused(() => LimitMessage.perLanguage(new Map()), "one language at least", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([["nl", "Tot morgen."]])), "Language.FR, Language.EN, Language.DE, Language.ES, Language.PT or Language.IT", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([[Language.NL, "Tot morgen."]])), "(got \"nl\")", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([[Language.FR_FR, "À demain."]])), "(got \"fr-FR\")", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([["FR", "À demain."]])), "(got \"FR\")", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([[Language.FR, "À demain."], [Language.EN, "   "]])), "the text in \"en\" is a text of 1 to 1000 characters", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([[Language.FR, ""]])), "the text in \"fr\"", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([[Language.FR, "x".repeat(1001)]])), "the text in \"fr\"", RangeError);
  refused(() => LimitMessage.perLanguage(new Map([[Language.FR, 3]])), "the text in \"fr\"", RangeError);
  assert.equal(LimitMessage.perLanguage(new Map([[Language.FR, "x".repeat(1000)]])).texts.fr.length, 1000);
  refused(() => LimitMessage.perLanguage(fr, { default: " " }), "default is a text of 1 to 1000 characters", RangeError);
  refused(() => LimitMessage.perLanguage(fr, { default: "x".repeat(1001) }), "default is a text", RangeError);
  for (const times of [0, 6, 1.5, "1"]) refused(() => LimitMessage.perLanguage(fr, { times }), "a whole number from 1 to 5", RangeError);
  refused(() => LimitMessage.perLanguage({ fr: "À demain." }), "a Map of Language constants", TypeError);
  refused(() => LimitMessage.perLanguage("À demain."), "a Map of Language constants", TypeError);
  refused(() => LimitMessage.perLanguage(), "a Map of Language constants", TypeError);
  refused(() => LimitMessage.perLanguage(fr, { fois: 2 }), "the options are default and times (got fois)", TypeError);
  refused(() => botModule.MessageDeLimite.parLangue(fr, { times: 2 }), "the options are defaut and fois (got times)", TypeError);
  refused(() => new LimitMessage(""), "a text of 1 to 1000 characters", RangeError);
  refused(() => new LimitMessage(null), "a text of 1 to 1000 characters", RangeError);
  refused(() => new LimitMessage("x", { times: 6 }), "a whole number from 1 to 5", RangeError);

  // The anti-abuse text and the text to a refused country are ONE text: the hub takes no `textes` there.
  const perLanguage = LimitMessage.perLanguage(fr, { default: "Tomorrow." });
  refused(() => talking().limits({ abuseMessage: perLanguage }), "LimitMessage.perLanguage(...) is for message and callMessage only", BotError);
  refused(() => talking().limits({ messageAntiAbus: perLanguage }), "the anti-abuse text is ONE text", BotError);
  refused(() => talking().limits(new PerUser({ calls: 3 }), { abuseMessage: perLanguage }), "the anti-abuse text is ONE text", BotError);
  refused(() => talking().countries(new Allowed(Country.TG), { message: perLanguage }), "the text to a refused country is ONE text", BotError);
  refused(() => countriesToWire([new Allowed(Country.TG)], perLanguage), "The text to a refused country is ONE text");
  // What they took before, they still take.
  assert.deepEqual(talking().limits({ abuseMessage: new LimitMessage("Trop de messages.") }).manifest().mot_anti_abus, { texte: "Trop de messages.", fois: 1 });
  assert.deepEqual(talking().countries(new Allowed(Country.TG), { message: new LimitMessage("Pas encore.") }).manifest().pays.mot, { texte: "Pas encore.", fois: 1 });
  assert.deepEqual(countriesToWire([new Allowed(Country.TG)], new CountryMessage("Not yet.")).mot, { texte: "Not yet.", fois: 1 });
  // A look-alike is not a LimitMessage.
  refused(() => talking().limits({ message: { text: "x", times: 1, toWire: () => ({ texte: "x", textes: { xx: "y" }, fois: 1 }) } }), "a LimitMessage, never a bare text", BotError);
});

// 0.28.0: a limit of messages fixed in the code takes none of the 20 settings of the bot.
test("a limit with adjustable: false takes no setting, so a bot with 20 settings declares its limits", () => {
  const full = () => new Bot("coach", { settings: Array.from({ length: 20 }, (_, i) => new Setting(`s${i}`, { default: 1 })) })
    .onMessage(() => Reply.text("hi"));
  const manifest = full().limits(new PerUser({ messages: 500, per: Period.DAY, adjustable: false }),
    new PerUser({ messages: 15000, per: Period.MONTH, adjustable: false })).manifest();
  assert.deepEqual(manifest.limites, [{ messages: 500, periode: "jour" }, { messages: 15000, periode: "mois" }]);
  assert.equal(manifest.reglages.length, 20);
  assert.ok(!manifest.reglages.some((r) => r.nom === "messages_per_day"));
  assert.throws(() => full().limits(new PerUser({ messages: 500, per: Period.DAY })), SettingError);     // the 21st
  assert.throws(() => new PerUser({ messages: 5, adjustable: false, setting: "mine" }), TypeError);
  assert.throws(() => new PerUser({ calls: 3, setting: "mine" }), TypeError);
  const named = new PerUser({ messages: 5, per: Period.MONTH, setting: "quota" });
  assert.deepEqual([named.adjustable, named.setting, named.toWire().reglage], [true, "quota", "quota"]);
  assert.deepEqual([new PerUser({ calls: 3 }).adjustable, new PerUser({ calls: 3 }).setting], [false, null]);
});
