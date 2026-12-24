// 0.40.0: scheduled tasks. `bot.onSchedule(Schedule.daily({ at, timezone }), { name }, handler)` runs code on a
// schedule, with nobody behind it; `Schedule`, `Weekday`, `TimeOfDay`, `ScheduledRun`, `ctx.send`, `Send`,
// `bot.schedules`, `bot.testSchedule`, the manifest, the event of the wire, `technas run --schedule`, the guide.
// The same cases as technas-python (tests/test_schedule.py): the wire is the same. No network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Duration, LIMITS, LocalTime, Reply, ReplyError, Schedule, ScheduleError, ScheduleResult, ScheduledRun, Send, StateError, TimeOfDay,
  Timezone, Weekday, checkSchedule } from "../src/bot.mjs";
import { EVENTS, SCHEDULE_EVENT, TechnasError, check, responseDefects, run, scheduleEvent } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-schedule-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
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

// Friday 18 December 2026, 9:00 in Lomé (universal time all year).
const FRIDAY = new Date("2026-12-18T09:00:00Z");
const stamp = (moment) => `${moment.isoDate} ${String(moment.hour).padStart(2, "0")}:${String(moment.minute).padStart(2, "0")}`;
const at8 = TimeOfDay.at(8);

// Every morning at 8:00 in Lomé, a word to the people who signed up.
function morningBot(options = {}) {
  const bot = new Bot("matin", options);
  bot.onSchedule(Schedule.daily({ at: at8, timezone: Timezone.AFRICA_LOME }), { name: "bonjour" }, async (scheduled, ctx) => {
    for (const person of await ctx.db.collection("inscrits").find()) {
      ctx.send(person.data.numero, Reply.text(`Bonjour ${person.data.prenom}, le mot du jour.`));
    }
    ctx.log(`${scheduled.name} ${stamp(scheduled.scheduled).slice(11)}`);
  });
  return bot;
}

test("the builders write the cron; a Schedule is frozen and keeps its time zone", () => {
  assert.equal(Schedule.daily({ at: at8 }).expression, "0 8 * * *");
  assert.equal(Schedule.daily({ at: TimeOfDay.at(7, 30), timezone: Timezone.AFRICA_LOME }).timezone, "Africa/Lome");
  assert.equal(Schedule.daily({ at: at8 }).timezone, null);
  assert.equal(Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) }).expression, "0 9 * * 1");
  assert.equal(Schedule.monthly(1, { at: TimeOfDay.at(7) }).expression, "0 7 1 * *");
  assert.equal(Schedule.hourly({ minute: 30 }).expression, "30 * * * *");
  assert.equal(Schedule.hourly().expression, "0 * * * *");
  assert.equal(Schedule.cron("0  8 * * 1-5").expression, "0 8 * * 1-5");
  assert.equal(Schedule.cron("0 8 * * *", { timezone: Timezone.EUROPE_PARIS }).timezone, "Europe/Paris");
  // A moment read in its zone (ctx.now()) gives its hour and its minute.
  assert.equal(Schedule.daily({ at: new LocalTime(new Date("2026-12-18T07:45:00Z"), "Africa/Lome") }).expression, "45 7 * * *");
  assert.ok(Object.isFrozen(Schedule.daily({ at: at8 })) && Object.isFrozen(at8));
  assert.deepEqual([Weekday.SUNDAY, Weekday.MONDAY, Weekday.SATURDAY, Object.keys(Weekday).length], [0, 1, 6, 7]);
  assert.deepEqual([String(TimeOfDay.at(8, 5)), new TimeOfDay(23, 59).hour], ["08:05", 23]);
  assert.deepEqual(Schedule.daily({ at: at8, timezone: Timezone.AFRICA_LOME }).toWire("bonjour", "UTC"), { nom: "bonjour", cron: "0 8 * * *", fuseau: "Africa/Lome" });
  assert.deepEqual(Schedule.daily({ at: at8 }).toWire("bonjour"), { nom: "bonjour", cron: "0 8 * * *", fuseau: "UTC" });
});

test("a schedule written wrong throws at once, and says what to write", async () => {
  for (const [build, words] of [
    [() => Schedule.cron("0 8 * *"), "five fields"], [() => Schedule.cron("61 8 * * *"), "the minute goes from 0 to 59"],
    [() => Schedule.cron("0 8 * * MON"), "names (MON, JAN) are not read"], [() => Schedule.cron("0 8 * * 1-"), "not a range of numbers"],
    [() => Schedule.cron("*/0 8 * * *"), "the step after /"], [() => Schedule.cron(8), "five fields"],
    [() => Schedule.daily({ at: "8h" }), "TimeOfDay.at(8)"], [() => Schedule.daily({ at: 8 }), "TimeOfDay.at(8)"],
    [() => Schedule.daily(at8), "the options are an object"], [() => Schedule.daily({ at: at8, zone: "UTC" }), "`zone` is not one of at, timezone"],
    [() => TimeOfDay.at(24), "an hour from 0 to 23"], [() => TimeOfDay.at(8, 30.5), "a minute from 0 to 59"],
    [() => Schedule.monthly(31, { at: at8 }), "1 to 28"], [() => Schedule.weekly(9, { at: at8 }), "Weekday.MONDAY"],
    [() => Schedule.weekly("monday", { at: at8 }), "Weekday.MONDAY"], [() => Schedule.hourly({ minute: 60 }), "0 to 59"],
    [() => Schedule.daily({ at: at8, timezone: "Lune/Mer" }), "not an IANA time zone"], [() => Schedule.daily({ at: at8, timezone: "africa/lome" }), "Timezone.AFRICA_LOME"],
    [() => Schedule.cron("0 8 * * *").nextRuns({ count: 0 }), "1 to 1000"], [() => Schedule.cron("0 8 * * *").nextRuns({ after: "demain" }), "a Date"],
  ]) {
    const error = await refused(build, ScheduleError, words);
    assert.ok(error instanceof BotError && error.code === "invalid_schedule");
  }
});

test("the next runs, in the time zone; a date that comes once in four years; summer time", () => {
  const monday = Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(7, 30), timezone: Timezone.AFRICA_LOME });
  const runs = monday.nextRuns({ after: FRIDAY, count: 2 });
  assert.deepEqual(runs.map(stamp), ["2026-12-21 07:30", "2026-12-28 07:30"]);
  assert.ok(runs[0] instanceof LocalTime && runs[0].timezone === "Africa/Lome" && runs[0].weekday === 1);
  assert.equal(Schedule.cron("0 0 29 2 *").nextRuns({ after: FRIDAY, count: 1 })[0].isoDate, "2028-02-29");
  assert.equal(Schedule.cron("0 8 * * *").nextRuns().length, 3);
  // The time zone of the bot serves when the schedule has none; UTC without it.
  assert.equal(Schedule.cron("0 8 * * *").nextRuns({ after: FRIDAY, count: 1, timezone: Timezone.EUROPE_PARIS })[0].date.toISOString(), "2026-12-19T07:00:00.000Z");
  assert.equal(Schedule.cron("0 8 * * *").nextRuns({ after: FRIDAY, count: 1 })[0].date.toISOString(), "2026-12-19T08:00:00.000Z");
  // 2:30 does not exist the night summer time starts (it is skipped), and comes twice the night it ends (the first one plays).
  const night = Schedule.cron("30 2 * * *", { timezone: Timezone.EUROPE_PARIS });
  assert.deepEqual(night.nextRuns({ after: new Date("2027-03-27T12:00:00Z"), count: 2 }).map((one) => one.date.toISOString()),
    ["2027-03-29T00:30:00.000Z", "2027-03-30T00:30:00.000Z"]);
  assert.deepEqual(night.nextRuns({ after: new Date("2027-10-30T12:00:00Z"), count: 2 }).map((one) => one.date.toISOString()),
    ["2027-10-31T00:30:00.000Z", "2027-11-01T01:30:00.000Z"]);
});

test("the next run is the one Technas computes: the cases of its own tests", () => {
  for (const [expression, expected] of [["0 8 * * *", "2026-12-19 08:00"], ["30 7 * * 1", "2026-12-21 07:30"], ["0 12 13 * 5", "2026-12-18 12:00"],
    ["0 8 * * 7", "2026-12-20 08:00"]]) {
    assert.equal(stamp(Schedule.cron(expression, { timezone: Timezone.AFRICA_LOME }).nextRuns({ after: FRIDAY, count: 1 })[0]), expected, expression);
  }
});

test("the manifest declares the task and the event; the time zone of the bot is the default", () => {
  const manifest = morningBot().manifest();
  assert.deepEqual(manifest.evenements, ["schedule.run"]);
  assert.deepEqual(manifest.planifiees, [{ nom: "bonjour", cron: "0 8 * * *", fuseau: "Africa/Lome" }]);
  const bot = new Bot("matin", { timezone: Timezone.EUROPE_PARIS });
  bot.onSchedule(Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) }), { name: "lundi" }, () => {});
  assert.deepEqual(bot.manifest().planifiees, [{ nom: "lundi", cron: "0 9 * * 1", fuseau: "Europe/Paris" }]);
  assert.ok(!("planifiees" in new Bot("echo").onMessage(() => "ok").manifest()));
  // With a conversation: the event comes after task.callback, as technas-python writes it.
  const both = new Bot("deux").onMessage(() => "ok").onDue(() => undefined).onSchedule(Schedule.hourly(), { name: "heure" }, () => {});
  assert.deepEqual(both.manifest().evenements, ["whatsapp.message", "task.due", "schedule.run"]);
  assert.ok(EVENTS.includes("schedule.run") && SCHEDULE_EVENT === "schedule.run");
});

test("bot.onSchedule: the name of the function or { name }; bot.schedules; it chains", () => {
  const bot = new Bot("matin");
  const same = bot.onSchedule(Schedule.daily({ at: at8 }), async function morning() {});
  const evening = () => {};
  bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(18) }), evening);
  bot.onSchedule(Schedule.hourly(), { name: "chaque_heure" }, () => {});
  assert.equal(same, bot);
  assert.deepEqual(Object.keys(bot.schedules), ["morning", "evening", "chaque_heure"]);
  assert.ok(bot.schedules.morning instanceof Schedule && bot.schedules.morning.expression === "0 8 * * *" && Object.isFrozen(bot.schedules));
  assert.deepEqual(new Bot("vide").onMessage(() => "ok").schedules, {});
});

test("too often or never throws when the task is declared", async () => {
  for (const [schedule, words] of [[Schedule.cron("*/5 * * * *"), "15 minutes"], [Schedule.cron("0 0 30 2 *"), "never comes"],
    [Schedule.cron("0,10 8 * * *"), "runs more often than every 15 minutes"]]) {
    const error = await refused(() => new Bot("matin").onSchedule(schedule, { name: "t" }, () => {}), BotError, words, "\"t\"");
    assert.ok(error instanceof ScheduleError);
  }
  // Exactly 15 minutes apart runs.
  new Bot("matin").onSchedule(Schedule.cron("*/15 * * * *"), { name: "t" }, () => {});
  assert.throws(() => checkSchedule(Schedule.cron("*/5 * * * *"), "t"), ScheduleError);
  assert.equal(checkSchedule(Schedule.cron("0 0 29 2 *"), "t", "Africa/Lome"), undefined);
});

test("twice the same name, a sixth task, a wrong name, a wrong call", async () => {
  const bot = new Bot("matin");
  for (let i = 0; i < LIMITS.schedules; i++) bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(i) }), { name: `t${i}` }, () => {});
  await refused(() => bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(9) }), { name: "t9" }, () => {}), BotError, "5 scheduled tasks");
  const other = new Bot("yy").onSchedule(Schedule.daily({ at: TimeOfDay.at(9) }), { name: "a" }, () => {});
  await refused(() => other.onSchedule(Schedule.daily({ at: TimeOfDay.at(10) }), { name: "a" }, () => {}), BotError, "Two scheduled tasks are named \"a\"");
  await refused(() => new Bot("zz").onSchedule(Schedule.daily({ at: at8 }), { name: "Matin" }, () => {}), BotError, "1 to 32");
  // An arrow written in place has no name: the sentence says where to give one.
  await refused(() => new Bot("zz").onSchedule(Schedule.daily({ at: at8 }), () => {}), BotError, "1 to 32", "{ name: \"morning\" }");
  await refused(() => new Bot("zz").onSchedule("0 8 * * *", () => {}), BotError, "takes a Schedule first");
  await refused(() => new Bot("zz").onSchedule(Schedule.daily({ at: at8 }), { name: "t" }), BotError, "takes a function");
  await refused(() => new Bot("zz").onSchedule(Schedule.daily({ at: at8 }), { nom: "t" }, () => {}), BotError, "then { name }");
  assert.deepEqual([LIMITS.schedules, LIMITS.scheduleName, LIMITS.scheduleGapMinutes, LIMITS.sendsPerRun, LIMITS.scheduleLateMinutes], [5, 32, 15, 50, 60]);
});

test("a run writes to the people who signed up: bot.testSchedule gives the run, the sends, the logs and the wire", async () => {
  const bot = morningBot();
  await bot.testDb.collection("inscrits").insert({ numero: "22890000001", prenom: "Awa" });
  const played = await bot.testSchedule();
  assert.ok(played instanceof ScheduleResult && played.run instanceof ScheduledRun && Object.isFrozen(played) && Object.isFrozen(played.run));
  assert.deepEqual([played.run.name, played.run.timezone, played.run.expression, played.run.retry, played.run.late.seconds], ["bonjour", "Africa/Lome", "0 8 * * *", 0, 0]);
  assert.ok(played.run.scheduled instanceof LocalTime && played.run.scheduled.hour === 8 && played.run.scheduled.minute === 0);
  assert.equal(played.run.id, `bonjour-${played.run.scheduled.date.getTime() / 1000}`);
  assert.equal(played.logs.at(-1), "bonjour 08:00");
  assert.equal(played.sends.length, 1);
  assert.ok(played.sends[0] instanceof Send && played.sends[0].to === "22890000001");
  assert.deepEqual(played.sends[0].reply.texts, ["Bonjour Awa, le mot du jour."]);
  assert.deepEqual(played.wire, { envois: [{ a: "22890000001", actions: [{ type: "texte", texte: "Bonjour Awa, le mot du jour." }] }] });
  assert.deepEqual(new Send("22890000001", "Bonjour").toWire(), { a: "22890000001", actions: [{ type: "texte", texte: "Bonjour" }] });
  // Nobody signed up: nothing to send, an empty answer.
  assert.deepEqual((await morningBot().testSchedule("bonjour")).wire, {});
});

test("the event of Technas is read; the answer carries no memory and no profile", async () => {
  const bot = new Bot("matin");
  const seen = [];
  bot.onSchedule(Schedule.daily({ at: at8, timezone: Timezone.AFRICA_LOME }), { name: "bonjour" }, (scheduled, ctx) => {
    seen.push([scheduled, ctx.user, ctx.timezone, ctx.now().date.getTime()]);
  });
  const answer = await bot.handle({ type: "schedule.run", schedule: "bonjour", run: "bonjour-1797310800", scheduled: 1797310800, cron: "0 8 * * *", late: 3, retry: 1,
    timezone: "Africa/Lome", now: 1797310803 });
  assert.deepEqual(answer, {});
  const [[scheduled, user, timezone, now]] = seen;
  assert.deepEqual([scheduled.id, scheduled.retry, scheduled.late.seconds, scheduled.scheduled.hour, scheduled.expression], ["bonjour-1797310800", 1, 3, 5, "0 8 * * *"]);
  assert.ok(scheduled.late instanceof Duration);
  assert.deepEqual([user, timezone, now, scheduled.scheduled.date.getTime()], [null, "Africa/Lome", 1797310803000, 1797310800000]);
  // A task the bot no longer declares: the sentence names those it has.
  await refused(() => bot.handle({ type: "schedule.run", schedule: "soir" }), BotError, "the scheduled task \"soir\"", "declares bonjour", "technas deploy");
  // A zone this machine does not know is read in universal time, and a field left out has its default.
  const bare = ScheduledRun.fromEvent({ schedule: "bonjour", timezone: "Lune/Mer" });
  assert.deepEqual([bare.timezone, bare.retry, bare.late.seconds, bare.id, bare.scheduled.date.getTime()], ["UTC", 0, 0, "", 0]);
});

test("ctx.send is bounded: 50 people per run", async () => {
  const bot = new Bot("matin");
  bot.onSchedule(Schedule.daily({ at: at8 }), { name: "tous" }, (scheduled, ctx) => {
    for (let i = 0; i <= LIMITS.sendsPerRun; i++) ctx.send(`2289000${String(i).padStart(4, "0")}`, "Bonjour");
  });
  await refused(() => bot.testSchedule(), BotError, `${LIMITS.sendsPerRun} people`, "ctx.db");
  const full = new Bot("matin");
  full.onSchedule(Schedule.daily({ at: at8 }), { name: "tous" }, (scheduled, ctx) => {
    for (let i = 0; i < LIMITS.sendsPerRun; i++) ctx.send(`2289000${String(i).padStart(4, "0")}`, "Bonjour");
  });
  assert.equal((await full.testSchedule()).wire.envois.length, 50);
});

test("what a task does not do: a wrong number, a hand-off, twice the same person, a memory, an answer", async () => {
  for (const [body, Kind, words] of [
    [(ctx) => { ctx.send("+228 90", "x"); }, BotError, "digits only"],
    [(ctx) => { ctx.send("22890000001", Reply.handoff("x")); }, ReplyError, "hand over"],
    [(ctx) => { ctx.send("22890000001", "a"); ctx.send("22890000001", "b"); }, BotError, "twice"],
    [(ctx) => { ctx.send("22890000001", { text: "a" }); }, ReplyError, "a Reply (Reply.text"],
    [(ctx) => { ctx.send("22890000001", "x".repeat(LIMITS.textLength + 1)); }, ReplyError, "3500"],
    [(ctx) => { ctx.state.x = 1; }, StateError, "ctx.db"],
    [() => "Bonjour", ReplyError, "nobody wrote"],
    [(ctx) => { ctx.later({ after: 30 }); }, BotError, "ctx.later"],
    [(ctx) => { ctx.limits.grant("22890000001", { messages: 10 }); }, BotError, "not in a scheduled task"],
  ]) {
    const bot = new Bot("matin").onSchedule(Schedule.daily({ at: at8 }), { name: "t" }, (scheduled, ctx) => body(ctx));
    const error = await refused(() => bot.testSchedule(), Kind, words);
    assert.ok(error instanceof BotError);
  }
  // The Send comes back, and a number written as a number is read.
  const bot = new Bot("matin").onSchedule(Schedule.daily({ at: at8 }), { name: "t" }, (scheduled, ctx) => {
    const made = ctx.send(22890000001, Reply.text("a").text("b"));
    assert.ok(made instanceof Send && made.to === "22890000001");
  });
  assert.deepEqual((await bot.testSchedule()).wire.envois[0].actions.map((action) => action.texte), ["a", "b"]);
});

test("ctx.send outside a task says what to do", async () => {
  const bot = new Bot("echo").onMessage((message, ctx) => {
    ctx.send("22890000001", "x");
    return "ok";
  });
  const error = await refused(() => bot.testMessage("salut"), BotError, "return the Reply", "bot.onSchedule");
  assert.equal(error.code, "invalid_send");
});

test("bot.testSchedule: at, retry and late; the name when there are several; mistakes said", async () => {
  const bot = morningBot();
  let played = await bot.testSchedule("bonjour", { retry: 2, late: Duration.minutes(3) });
  assert.deepEqual([played.run.retry, played.run.late.seconds], [2, 180]);
  played = await bot.testSchedule({ at: new Date("2027-01-04T08:00:00Z"), late: 5 });
  assert.deepEqual([played.run.scheduled.isoDate, played.run.id, played.run.late.seconds], ["2027-01-04", "bonjour-1799049600", 5]);
  played = await bot.testSchedule("bonjour", { at: new LocalTime(new Date("2027-01-05T08:00:00Z"), "Africa/Lome") });
  assert.equal(played.run.scheduled.isoDate, "2027-01-05");
  // ctx.now() is the moment the run is played: when it was due, plus how late.
  const clock = new Bot("heure").onSchedule(Schedule.hourly(), { name: "h" }, (scheduled, ctx) => ctx.log(ctx.now().date.toISOString()));
  assert.deepEqual((await clock.testSchedule({ at: new Date("2027-01-04T08:00:00Z"), late: 90 })).logs, ["2027-01-04T08:01:30.000Z"]);
  bot.onSchedule(Schedule.hourly(), { name: "heure" }, () => {});
  await refused(() => bot.testSchedule(), BotError, "the bot has 2 tasks", "bonjour, heure");
  await refused(() => bot.testSchedule("soir"), BotError, "the tasks are bonjour, heure");
  await refused(() => bot.testSchedule("heure", { retry: 3 }), BotError, "testSchedule: `retry`");
  await refused(() => bot.testSchedule("heure", { at: "demain" }), BotError, "`at` is the time the run was due");
  await refused(() => bot.testSchedule("heure", { late: -1 }), BotError, "`late` is a Duration");
  await refused(() => bot.testSchedule("heure", { sender: "22890000001" }), BotError, "`sender` is not one of them");
  await refused(() => new Bot("echo").onMessage(() => "ok").testSchedule(), BotError, "has no bot.onSchedule");
});

const FOLDER_BOT = `import { Bot, Reply, Schedule, TimeOfDay, Timezone } from "technas/bot";
const bot = new Bot("matin", { timezone: Timezone.AFRICA_LOME });
bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: "bonjour" }, (run, ctx) => {
  ctx.log(run.name + " " + run.scheduled.hour + ":" + run.scheduled.minute + " retry " + run.retry + " " + run.timezone);
  if (ctx.settings.get("envoyer")) ctx.send("22890000001", Reply.text("Bonjour Awa."));
});
export const handle = bot.handle;
`;
const TWO_TASKS = `${FOLDER_BOT.replace("export const handle", "bot.onSchedule(Schedule.hourly(), { name: \"heure\" }, () => {});\nexport const handle")}`;
const withSetting = (code) => code.replace("{ timezone: Timezone.AFRICA_LOME }", "{ timezone: Timezone.AFRICA_LOME, settings: [new Setting(\"envoyer\", { default: false })] }")
  .replace("import { Bot,", "import { Bot, Setting,");

test("check and run know the tasks: the manifest is read with them, a run is played here", async () => {
  const root = folder({ "bot.mjs": withSetting(FOLDER_BOT) });
  assert.deepEqual((await check(root, { cache: false })).manifest.planifiees, [{ nom: "bonjour", cron: "0 8 * * *", fuseau: "Africa/Lome" }]);
  // 1797321600: 15 December 2026, 8:00 in Lomé.
  let played = await run(root, { type: "schedule.run", schedule: "bonjour", scheduled: 1797321600 });
  assert.deepEqual([played.ok, played.response, played.state], [true, {}, null]);
  assert.ok(played.logs.includes("bonjour 8:0 retry 0 Africa/Lome"), played.logs);
  // Without a name, the only task of the bot is played; a setting changes what it does.
  played = await run(root, scheduleEvent(null, { retry: 1 }), { settings: { envoyer: true } });
  assert.deepEqual(played.response, { envois: [{ a: "22890000001", actions: [{ type: "texte", texte: "Bonjour Awa." }] }] });
  assert.ok(played.logs.includes("retry 1"), played.logs);
  await refused(() => run(root, { type: "schedule.run", schedule: "soir" }), TechnasError, "no scheduled task \"soir\"", "its tasks are bonjour");
  await refused(() => run(folder({ "bot.mjs": withSetting(TWO_TASKS) }), scheduleEvent()), TechnasError, "2 scheduled tasks", "bonjour, heure", "--schedule bonjour");
  const echo = folder({ "bot.mjs": "import { Bot } from \"technas/bot\";\nconst bot = new Bot(\"echo\");\nbot.onMessage(() => \"ok\");\nexport const handle = bot.handle;\n" });
  await refused(() => run(echo, scheduleEvent("bonjour")), TechnasError, "does not receive schedule.run", "bot.onSchedule");
});

test("scheduleEvent: the event of the wire, checked before any call", () => {
  const event = scheduleEvent("morning", { at: 1797321600 });
  assert.deepEqual(event, { type: "schedule.run", schedule: "morning", run: "morning-1797321600", scheduled: 1797321600, late: 0, retry: 0, now: 1797321600 });
  assert.deepEqual(scheduleEvent("morning", { at: 1797321600, late: 4, retry: 2 }).now, 1797321604);
  const bare = scheduleEvent();
  assert.ok(!("schedule" in bare) && !("run" in bare) && bare.scheduled === bare.now);
  for (const [build, words] of [[() => scheduleEvent("Morning"), "the name of a scheduled task"], [() => scheduleEvent("morning", { retry: 3 }), "retry is 0"],
    [() => scheduleEvent("morning", { at: 1.5 }), "seconds since 1970"], [() => scheduleEvent("morning", { late: -1 }), "late is whole seconds"]]) {
    assert.throws(build, (error) => error instanceof TechnasError && error.message.includes(words));
  }
});

test("a manifest written by hand is read as Technas reads it", async () => {
  const defects = async (planifiees, evenements) => {
    const root = folder({ "technas.json": JSON.stringify({ nom: "matin", runtime: "node", entree: "bot.mjs", evenements, ...(planifiees === null ? {} : { planifiees }) }),
      "bot.mjs": "export const handle = async () => ({});\n" });
    try {
      await check(root, { cache: false });
      return "";
    } catch (error) {
      return String(error.message);
    }
  };
  for (const [planifiees, evenements, words] of [
    [[{ nom: "t", cron: "*/5 * * * *", fuseau: "UTC" }], ["schedule.run"], "15 minutes"],
    [[{ nom: "t", cron: "0 8 * *", fuseau: "UTC" }], ["schedule.run"], "five fields"],
    [[{ nom: "T", cron: "0 8 * * *" }], ["schedule.run"], "lowercase"],
    [[{ nom: "t", cron: "0 8 * * *" }], ["whatsapp.message"], "without \"schedule.run\""],
    [[{ nom: "t", cron: "0 8 * * *" }, { nom: "t", cron: "0 9 * * *" }], ["schedule.run"], "two tasks have the same name"],
    [[{ nom: "t", cron: "0 8 * * *", heure: 8 }], ["schedule.run"], "`planifiees[0]` is { \"nom\", \"cron\", \"fuseau\" }"],
    [[], ["schedule.run"], "a list of 1 to 5 tasks"],
    [null, ["schedule.run"], "without `planifiees`"],
  ]) {
    const said = await defects(planifiees, evenements);
    assert.ok(said.includes(words), `${words} | ${said}`);
  }
  assert.equal(await defects([{ nom: "t", cron: "0 8 * * *", fuseau: "Africa/Lome" }], ["schedule.run"]), "");
});

test("responseDefects: a run answers {} or { envois }, one message per person, never a hand-off or a memory", () => {
  const send = (a = "22890000001", actions = [{ type: "texte", texte: "Bonjour" }]) => ({ a, actions });
  assert.deepEqual(responseDefects("schedule.run", {}), []);
  assert.deepEqual(responseDefects("schedule.run", { envois: [send(), send("22890000002")] }), []);
  for (const [response, words] of [[{ envois: [send(), send()] }, "one message per person"], [{ envois: [send("+228")] }, "digits only"],
    [{ envois: [send("22890000001", [{ type: "humain", texte: "x" }])] }, "`envois[0]`"], [{ envois: [send("22890000001", [])] }, "1 to 5 actions"],
    [{ etat: { x: 1 } }, "`etat` is not sent"], [{ actions: [] }, "`actions` is not sent"],
    [{ envois: Array.from({ length: 51 }, (_, i) => send(`2289000${String(i).padStart(4, "0")}`)) }, "50 messages at most"]]) {
    const [defect] = responseDefects("schedule.run", response);
    assert.ok(defect && defect.includes(words), `${words} | ${defect}`);
  }
});

test("technas run --schedule: the run shown, what it sends and to whom; mistakes said before anything runs", async () => {
  const root = folder({ "bot.mjs": withSetting(FOLDER_BOT) });
  let r = await technas(["run", root, "--schedule", "bonjour"], { env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(r.out.startsWith("Scheduled task · bonjour\n      nothing sent\n"), r.out);
  assert.ok(r.out.includes("retry 0 Africa/Lome"), r.out);
  r = await technas(["run", root, "--schedule", "--setting", "envoyer=true"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Scheduled task · the only task of the bot\nto +22890000001\nBot › Bonjour Awa.\n"), r.out);
  assert.ok(r.out.includes("less than 24 hours ago"), r.out);
  r = await technas(["run", root, "--schedule", "bonjour", "--raw", "--setting", "envoyer=true"]);
  assert.deepEqual(JSON.parse(r.out), { envois: [{ a: "22890000001", actions: [{ type: "texte", texte: "Bonjour Awa." }] }] });
  r = await technas(["run", root, "--schedule", "soir"]);
  assert.ok(r.code !== 0 && r.err.includes("no scheduled task \"soir\""), r.err);
  for (const [argv, words] of [[["--schedule", "Matin"], "--schedule is the name of a scheduled task"], [["--schedule", "bonjour", "--message", "x"], "give one event"],
    [["--schedule", "bonjour", "--state", "{}"], "--state goes with a person"], [["--schedule", "bonjour", "--sender", "22890000001"], "--sender goes with a person"],
    [["--schedule", "bonjour", "--key", "k"], "--key goes with"], [["--web", "--schedule", "bonjour"], "--web serves the app"],
    [["--get", "/x", "--schedule", "bonjour"], "does not go with the options of a bot"]]) {
    r = await technas(["run", root, ...argv]);
    assert.ok(r.code === 2 && r.err.includes(words), `${argv.join(" ")}: ${r.err}`);
  }
});

test("technas invoke --schedule NAME: the event of the wire is sent; the name is needed", async () => {
  let r = await technas(["invoke", "matin", "--schedule", "bonjour", "--raw"],
    { reply: () => ({ status: 200, body: { ok: true, outcome: "ok", version: 3, ms: 12, response: {}, logs: "" } }) });
  assert.equal(r.code, 0, r.err);
  const sent = r.seen.at(-1).body;
  const event = sent.event ?? sent;
  assert.deepEqual([event.type, event.schedule, event.retry, event.late, event.run], ["schedule.run", "bonjour", 0, 0, `bonjour-${event.scheduled}`]);
  assert.ok(!("from" in event) && !("state" in event), JSON.stringify(event));
  r = await technas(["invoke", "matin", "--schedule"]);
  assert.ok(r.code === 2 && r.err.includes("--schedule needs the name of the task with invoke"), r.err);
});

test("the help, the guide and the docs say it", async () => {
  const help = (await technas(["--help"])).out;
  assert.ok(help.includes("--schedule [NAME]"), help);
  const text = guideText();
  for (const word of ["bot.onSchedule", "Schedule.daily({ at: TimeOfDay.at(8)", "ctx.send", "bot.testSchedule", "--schedule", "schedule.run", "envois"]) {
    assert.ok(text.includes(word), word);
  }
  const names = GUIDE.limits.map((limit) => limit.name);
  for (const name of ["schedules", "schedule_gap", "schedule_sends", "schedule_late"]) assert.ok(names.includes(name), name);
  for (const file of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    for (const word of ["bot.onSchedule", "Schedule.daily", "TimeOfDay.at(8)", "ctx.send", "testSchedule", "--schedule"]) assert.ok(read(file).includes(word), `${file}: ${word}`);
  }
  assert.ok(read("CHANGELOG.md").includes("\n## 0.40.0\n"));
  const types = read("src/bot.d.mts");
  for (const word of ["export declare class Schedule ", "export declare class ScheduledRun ", "export declare class TimeOfDay ", "export declare const Weekday:",
    "export declare class Send ", "export declare class ScheduleResult ", "export declare class ScheduleError ", "onSchedule(", "testSchedule(", "send(to: string"]) {
    assert.ok(types.includes(word), word);
  }
  assert.ok(read("src/functions.d.ts").includes("export declare function scheduleEvent("));
});
