// What a person used of a limit (`ctx.limits.usage`), and a limit played on this machine: `bot.testLimit` (a message past
// it), `bot.testCallLimit` (a call refused), `bot.testLimitNear` (an alert before it). The cases are the ones of
// technas-python (tests/test_user_limits.py, tests/test_call_limits.py). No test reaches a network.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Bot, BotError, Channel, Choice, LimitNearTurn, LimitScope, LimitTurn, PerBot, PerUser, Period, Reply, ReplyError, Say, SettingError, Usage } from "../src/bot.mjs";
import * as limits from "../src/limits.js";

const PAY = "https://pay.technas.fr/c/abc";
const WHO = "22890000000";

const coach = () => new Bot("coach").limits(new PerUser({ messages: 3, per: Period.DAY })).onMessage(() => Reply.text("ok"))
  .onLimit((hit) => {
    if (hit.message.choice === "pack") return Reply.text("Voici ton lien.").link("Payer", { button: "Payer", url: PAY });
    if (!hit.first) return null;
    return Reply.choices(`Tu as utilisé tes ${hit.value} messages du jour.`, new Choice("pack", "Acheter 50 messages"));
  });

const desk = () => new Bot("bureau")
  .limits(new PerUser({ calls: 3, per: Period.DAY }), new PerUser({ callMinutes: 60, per: Period.MONTH }), new PerBot({ callMinutes: 2000, per: Period.MONTH }),
    { callAlerts: [80, 95] })
  .onCallSpeech(() => new Say("Bonjour."))
  .onLimit((hit, ctx) => {
    ctx.state.seen = [hit.channel, hit.scope, hit.calls, hit.callMinutes, hit.messages];
    if (!hit.first) return null;
    ctx.limits.grant(hit.sender, { callMinutes: 10 });
    return Reply.text(`Limite de ${hit.value} atteinte, 10 minutes offertes.`);
  })
  .onLimitNear((near, ctx) => {
    ctx.log(`${near.percent} % : ${near.remaining} sur ${near.limit}`);
    ctx.state.near = near.percent;
  });

test("ctx.limits.usage reads what Technas counted, with the message being answered", async () => {
  const seen = [];
  const bot = new Bot("x9").limits(new PerUser({ messages: 3 })).onMessage((message, ctx) => {
    seen.push([ctx.limits.usage(), ctx.limits.usage(Period.MONTH)]);
    if (message.text === "faux") ctx.limits.usage("day of rest");
    return Reply.text("ok");
  });
  const event = { type: "whatsapp.message", text: "hi", from: "22890000001" };
  await bot.handle({ ...event, usage: { day: { used: 3, limit: 3, remaining: 0, resets_at: 1_900_000_000 } } });
  const [[day, month]] = seen;
  assert.ok(day instanceof Usage && Object.isFrozen(day));
  assert.deepEqual([day.used, day.limit, day.remaining, day.resetsAt.getTime()], [3, 3, 0, 1_900_000_000_000]);
  assert.equal(month, null);
  await bot.testMessage("x");
  await bot.handle({ ...event, usage: { day: { used: "3", limit: 3, remaining: 0, resets_at: 1 }, month: null } });
  await bot.handle({ ...event, usage: "3 of 3" });
  assert.deepEqual(seen.slice(1), [[null, null], [null, null], [null, null]]);
  await assert.rejects(bot.testMessage("faux"), /ctx\.limits\.usage\(per\) is Period\.DAY or Period\.MONTH/);
  assert.equal(limits.Usage, Usage);
});

test("a message past a limit is played here: a button, then a pay link, then silence", async () => {
  const bot = coach();
  const turn = await bot.testLimit("encore une question");
  assert.ok(turn instanceof LimitTurn && turn.sent);
  assert.equal(turn.reply.options[0].id, "pack");
  assert.ok(JSON.stringify(turn.wire.actions).includes("tes 3 messages"));
  const paid = await bot.testLimit("", { choice: "pack", first: false });
  assert.equal(paid.reply.links[0].url, PAY);
  const quiet = await bot.testLimit("allo ?", { first: false });
  assert.deepEqual([quiet.sent, quiet.reply, quiet.wire], [false, null, { actions: [] }]);
  await assert.rejects(bot.testLimit("x", { per: Period.MONTH }), (error) => error instanceof BotError && /declares no limit of messages/.test(error.message));
});

test("the limit follows its setting, and an unknown setting is refused", async () => {
  const turn = await coach().testLimit("", { settings: { messages_per_day: 10 } });
  assert.ok(JSON.stringify(turn.wire.actions).includes("tes 10 messages"));
  await assert.rejects(coach().testLimit("", { settings: { nothing: 1 } }), SettingError);
  // Fixed in the code: no setting, the value of the code.
  let hit;
  const fixed = new Bot("fixe").limits(new PerUser({ messages: 7, per: Period.MONTH, adjustable: false })).onMessage(() => Reply.text("ok")).onLimit((given) => { hit = given; });
  const now = new Date("2027-01-04T08:00:00Z");
  await fixed.testLimit("x", { per: Period.MONTH, now });
  assert.deepEqual([hit.value, hit.count, hit.period, hit.message.text, hit.sender], [7, 7, Period.MONTH, "x", WHO]);
  assert.equal(hit.resetsAt.getTime() - now.getTime(), 31 * 86400 * 1000);
  await fixed.testLimit("x", { per: Period.MONTH, count: 12 });
  assert.equal(hit.count, 12);
});

test("what the handler granted, kept and logged comes back with the turn", async () => {
  const bot = new Bot("vip").limits(new PerUser({ messages: 3 })).onMessage(() => Reply.text("ok")).onLimit((hit, ctx) => {
    ctx.limits.grant(hit, { messages: 50 });
    ctx.profile.cadeau = true;
    ctx.state.told = (ctx.state.told ?? 0) + 1;
    ctx.log("cadeau", hit.value);
    return Reply.text("Cadeau : 50 messages.");
  });
  const turn = await bot.testLimit();
  assert.deepEqual(turn.granted, [{ de: WHO, messages: 50 }]);
  assert.deepEqual([turn.wire.accorder, turn.wire.etat, turn.wire.profil], [turn.granted, { told: 1 }, { cadeau: true }]);
  assert.deepEqual([turn.state, turn.profile, turn.logs], [{ told: 1 }, { cadeau: true }, ["cadeau 3"]]);
  assert.deepEqual((await bot.testLimit("", { state: turn.state })).state, { told: 2 });
});

test("a refused call is played here", async () => {
  const bot = desk();
  const turn = await bot.testCallLimit();
  assert.ok(turn instanceof LimitTurn && turn.sent);
  assert.deepEqual(turn.reply.texts, ["Limite de 3 atteinte, 10 minutes offertes."]);
  assert.deepEqual(turn.granted, [{ de: WHO, minutes_d_appel: 10 }]);
  assert.deepEqual(turn.state.seen, [Channel.CALL, "user", 3, null, null]);
  const again = await bot.testCallLimit({ first: false });
  assert.deepEqual([again.sent, again.wire.actions, again.granted], [false, [], []]);
  const month = await bot.testCallLimit({ callMinutes: true, per: Period.MONTH });
  assert.deepEqual(month.state.seen, [Channel.CALL, "user", null, 60, null]);
  const whole = await bot.testCallLimit({ per: Period.MONTH, scope: LimitScope.BOT });
  assert.deepEqual(whole.state.seen, [Channel.CALL, "bot", null, 2000, null]);
  const closed = await bot.testCallLimit({ window: false });       // a call does not open the 24 hours: nothing is written
  assert.ok(!closed.sent && closed.reply !== null);
  await assert.rejects(bot.testCallLimit({ per: Period.DAY, scope: LimitScope.BOT }), /no such limit/);
  await assert.rejects(bot.testCallLimit({ calls: true, callMinutes: true }), /one measure/);
  await assert.rejects(bot.testCallLimit({ scope: "everybody" }), /LimitScope\.USER or LimitScope\.BOT/);
  const mute = new Bot("y2").limits(new PerUser({ calls: 1 })).onCallSpeech(() => new Say("Bonjour.")).onLimit(() => new Say("Trop d'appels."));
  await assert.rejects(mute.testCallLimit(), ReplyError);
});

test("an alert is played here", async () => {
  const bot = desk();
  const turn = await bot.testLimitNear();
  assert.ok(turn instanceof LimitNearTurn);
  assert.deepEqual([turn.logs, turn.state, turn.wire], [["80 % : 0 sur 3"], { near: 80 }, { passer: true, etat: { near: 80 } }]);
  const late = await bot.testLimitNear(95, { callMinutes: true, per: Period.MONTH });
  assert.deepEqual(late.logs, ["95 % : 3 sur 60"]);
  assert.deepEqual((await bot.testLimitNear({ per: Period.MONTH })).logs, ["80 % : 12 sur 60"]);
  await assert.rejects(bot.testLimitNear(50), /declares the alerts \[80,95\]/);
  await assert.rejects(new Bot("y3").limits(new PerUser({ calls: 1 })).testLimitNear(), /declares no alert/);
});
