// 0.13.0: come back later. `ctx.later({ after, data })` asks Technas to call `bot.onDue` back; `Due`, `Later`,
// `Blocked`, `DueResult`, `bot.testDue`, the manifest, `technas check`, run, chat and invoke, the guide, the types,
// the docs and the model. No network: Technas is a stand-in. Open at Technas.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Blocked, Bot, BotError, Due, DueResult, LIMITS, Later, MessageResult, Quoted, Reply } from "../src/bot.mjs";
import { DUE_EVENT, EVENTS, TechnasError, dueEvent, readManifest, responseDefects, run } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { keyboard } from "../src/tui.js";
import { SECRET, technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-later-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const ESC = "\u001b";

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

// A long job: the message asks a reminder, the reminder looks again until its second attempt, then answers.
function jobBot(name = "analyses") {
  const bot = new Bot(name);
  bot.onMessage((message, ctx) => {
    ctx.later({ after: 30, data: { job: "a1" } });
    return Reply.text("Je m'en occupe.");
  });
  bot.onDue((due, ctx) => {
    ctx.state.seen = due.attempt;
    if (due.attempt < 2) {
      ctx.later({ after: 10, data: due.data });
      return undefined;
    }
    return Reply.text(`Prêt : ${due.data.job}.`).quote(due.origin);
  });
  return bot;
}

const JOB_BOT = `import { Bot, Reply } from "technas/bot";
const bot = new Bot("analyses");
bot.onMessage((message, ctx) => {
  ctx.later({ after: 30, data: { job: "a1" } });
  return Reply.text("Je m'en occupe.");
});
bot.onDue((due, ctx) => {
  ctx.state.seen = due.attempt;
  if (due.attempt < 2) {
    ctx.later({ after: 10, data: due.data });
    return undefined;
  }
  return Reply.text("Prêt : " + due.data.job + ".");
});
export const handle = bot.handle;
`;

test("the names and the limits: Blocked, Due, Later, DueResult; LIMITS of ctx.later", () => {
  assert.deepEqual({ ...Blocked }, { WindowClosed: "window_closed", HandedOver: "handed_over" });
  assert.ok(Object.isFrozen(Blocked));
  assert.deepEqual([LIMITS.laterMin, LIMITS.laterMax, LIMITS.laterDataBytes, LIMITS.laterPerReply, LIMITS.laterChain, LIMITS.laterPerPerson, LIMITS.laterPerAccount,
    LIMITS.laterChainTime, LIMITS.laterIntervals], [5, 86400, 4096, 3, 100, 3, 20, 86400, [[10, 5], [30, 30], [100, 60]]]);
  assert.equal(DUE_EVENT, "task.due");
  assert.ok(EVENTS.includes("task.due"));
  const due = new Due({ data: { job: "a1" }, attempt: 2, blocked: Blocked.HANDED_OVER, origin: "wamid.1", replyWindow: 0 });
  assert.deepEqual([due.attempt, due.canReply, due.blocked, due.origin instanceof Quoted, due.origin.id], [2, false, "handed_over", true, "wamid.1"]);
  assert.deepEqual([due.key, due.retry, new Due({ key: "report", retry: 2 }).key, new Due({ key: "report", retry: 2 }).retry], [null, 0, "report", 2]);
  assert.ok(Object.isFrozen(due));
  assert.equal(new Due().canReply, true);
  assert.equal(new Due({ origin: null }).origin, null);
  assert.throws(() => new Later(Symbol("x"), 5, null), BotError);
});

test("ctx.later in onMessage: the Later is given back, plus_tard is on the wire; bot.testMessage lists it", async () => {
  const bot = jobBot();
  const turn = await bot.testMessage("analyse");
  assert.ok(turn instanceof MessageResult);
  assert.equal(turn.later.length, 1);
  assert.ok(turn.later[0] instanceof Later);
  assert.deepEqual([turn.later[0].after, turn.later[0].data, turn.later[0].toWire()], [30, { job: "a1" }, { dans_s: 30, data: { job: "a1" } }]);
  const wire = await bot.handle({ type: "whatsapp.message", text: "analyse", from: "22890000000", state: {} });
  assert.deepEqual(wire.plus_tard, [{ dans_s: 30, data: { job: "a1" } }]);
  // A message that asks nothing carries no plus_tard.
  const quiet = new Bot("quiet");
  quiet.onMessage(() => "Bonjour");
  quiet.onDue(() => undefined);
  assert.ok(!("plus_tard" in await quiet.handle({ type: "whatsapp.message", text: "x", from: "1" })));
  assert.deepEqual((await quiet.testMessage("x")).later, []);
});

test("ctx.later refuses at the call: out of bounds, not whole, too heavy, a 4th time, an unknown key, and in a bot without onDue", async () => {
  const asking = (request, times = 1, due = true) => {
    const bot = new Bot("asking");
    bot.onMessage((message, ctx) => {
      for (let i = 0; i < times; i++) ctx.later(request);
      return "ok";
    });
    if (due) bot.onDue(() => undefined);
    return bot.testMessage("x");
  };
  await refused(() => asking({ after: 4 }), BotError, "from 5 seconds to 24 hours", "4 seconds");
  await refused(() => asking({ after: 86401 }), BotError, "86400 seconds");
  await refused(() => asking({ after: 1.5 }), BotError, "whole number of seconds");
  await refused(() => asking({ after: "30" }), BotError, "number of seconds");
  await refused(() => asking({ after: true }), BotError, "number of seconds");
  await refused(() => asking({ after: 30, data: "x".repeat(4095) }), BotError, "4097 bytes", "4096 at most");
  await refused(() => asking({ after: 30, extra: 1 }), BotError, "`extra` is not one of them");
  await refused(() => asking(30), BotError, "takes { after, data, key }");
  await refused(() => asking({ after: 30, key: "a b" }), BotError, "1 to 64 characters");
  await refused(() => asking({ after: 30, key: 7 }), BotError, "1 to 64 characters");
  await refused(() => asking({ after: 30, key: "k" }, 2), BotError, "one reminder per key");
  await refused(() => asking({ after: 30 }, 4), BotError, "3 times at most in one answer");
  await refused(() => asking({ after: 30 }, 1, false), BotError, "has none: add bot.onDue");
  // Exactly the most: 5 seconds, 24 hours, 4,096 bytes, 3 times.
  assert.equal((await asking({ after: 5, data: "x".repeat(4094) }, 3)).later.length, 3);
  assert.equal((await asking({ after: 86400 })).later[0].after, 86400);
  // An object of your own class is unfolded, as a ToolResult is.
  class Job { constructor(id) { this.id = id; } }
  assert.deepEqual((await asking({ after: 5, data: new Job("a1") })).later[0].data, { id: "a1" });
});

test("a key names the reminder; ctx.cancel writes annuler, read first; due.key and due.retry come back", async () => {
  const bot = new Bot("bilan");
  bot.onMessage((message, ctx) => {
    if (message.text === "annuler") {
      ctx.cancel("report");
      return "C'est annulé.";
    }
    if (message.text === "tout") {
      ctx.cancel();
      ctx.later({ after: 30, key: "report" });
      return "On recommence.";
    }
    ctx.later({ after: 30, data: { job: "a1" }, key: "report" });
    return "Je m'en occupe.";
  });
  bot.onDue((due) => `${due.key} ${due.retry}`);
  const asked = await bot.testMessage("bilan");
  assert.deepEqual([asked.later[0].key, asked.later[0].toWire()], ["report", { dans_s: 30, data: { job: "a1" }, cle: "report" }]);
  const cancelled = await bot.testMessage("annuler");
  assert.deepEqual([cancelled.cancelled, cancelled.cancelledAll, cancelled.later], [["report"], false, []]);
  assert.deepEqual((await bot.handle({ type: "whatsapp.message", text: "annuler", from: "1" }, {})).annuler, { rappels: ["report"] });
  const again = await bot.handle({ type: "whatsapp.message", text: "tout", from: "1" }, {});
  assert.deepEqual([again.annuler, again.plus_tard], [{ rappels: true }, [{ dans_s: 30, data: null, cle: "report" }]]);
  assert.deepEqual((await bot.testDue(null, { key: "report", retry: 1 })).reply.texts, ["report 1"]);
  assert.deepEqual((await bot.handle({ type: "task.due", data: null, key: "report", retry: 2, from: "1" }, {})).actions, [{ type: "texte", texte: "report 2" }]);
  const many = new Bot("beaucoup");
  many.onMessage((message, ctx) => ctx.cancel(...Array.from({ length: 21 }, (_, i) => `k${i}`)) || "ok");
  many.onDue(() => undefined);
  await refused(() => many.testMessage("x"), BotError, "20 keys at most");
  const plain = new Bot("sans_rappel");
  plain.onMessage((message, ctx) => ctx.cancel() || "ok");
  await refused(() => plain.testMessage("x"), BotError, "neither bot.onDue nor bot.onCallback");
  const tool = new Bot("outil_annule");
  tool.onMessage(() => "ok");
  tool.onDue(() => undefined);
  tool.tool("annuler", { description: "Annule le bilan en cours." }, (args, ctx) => ctx.cancel() || "ok");
  await refused(() => tool.testTool("annuler", {}), BotError, "not in a tool");
});

test("ctx.later is refused in a tool, at the end of a call and around the AI", async () => {
  const bot = new Bot("ailleurs");
  bot.onMessage(() => "ok");
  bot.onDue(() => undefined);
  bot.beforeReply((message, ctx) => {
    ctx.later({ after: 30 });
    return undefined;
  });
  await refused(() => bot.testBeforeReply("x"), BotError, "at the end of a call or in a step into the Technas AI");
});

test("bot.onDue: one per bot, a function; the manifest declares task.due last, and needs something that answers a message", () => {
  const bot = jobBot();
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message", "task.due"]);
  assert.throws(() => bot.onDue(() => undefined), (error) => error instanceof BotError && error.message.includes("a bot has one reminder handler"));
  assert.throws(() => new Bot("x1").onDue("nope"), BotError);
  const alone = new Bot("seul");
  alone.onDue(() => undefined);
  alone.tool("etat", { description: "L'état d'une commande.", params: {} }, () => "ok");
  assert.throws(() => alone.manifest(), (error) => error instanceof BotError && error.message.includes("has bot.onDue and nothing that answers a written message"));
});

test("bot.testDue: plays a reminder here; nothing returned is a valid answer; canReply false keeps the memory; the chain goes on", async () => {
  const bot = jobBot();
  const first = await bot.testDue({ job: "a1" });
  assert.ok(first instanceof DueResult);
  assert.deepEqual([first.reply, first.sent, first.state, first.later.map((one) => one.toWire())], [null, false, { seen: 1 }, [{ dans_s: 10, data: { job: "a1" } }]]);
  const second = await bot.testDue({ job: "a1" }, { attempt: 2, origin: "wamid.9" });
  assert.deepEqual([second.sent, second.reply.texts, second.reply.quoted, second.state], [true, ["Prêt : a1."], "wamid.9", { seen: 2 }]);
  const closed = await bot.testDue({ job: "a1" }, { attempt: 2, canReply: false });
  assert.deepEqual([closed.sent, closed.reply.texts, closed.state], [false, ["Prêt : a1."], { seen: 2 }]);
  // The handler sees why: WindowClosed by default, HandedOver when given.
  const seen = [];
  const watcher = new Bot("watcher");
  watcher.onMessage(() => "ok");
  watcher.onDue((due) => { seen.push([due.canReply, due.blocked, due.replyWindow, due.attempt, due.late]); });
  await watcher.testDue(null);
  await watcher.testDue(null, { canReply: false });
  await watcher.testDue(null, { blocked: Blocked.HANDED_OVER, attempt: 100, late: 4 });
  assert.deepEqual(seen, [[true, null, 85500, 1, 0], [false, "window_closed", 0, 1, 0], [false, "handed_over", 0, 100, 4]]);
  for (const [options, words] of [[{ attempt: 0 }, "1 to 100"], [{ attempt: 101 }, "1 to 100"], [{ blocked: "late" }, "a Blocked constant"],
    [{ retry: 3 }, "0 the first time, 1 or 2"], [{ retry: -1 }, "0 the first time, 1 or 2"], [{ key: "a b" }, "1 to 64 characters"],
    [{ canReply: "no" }, "true or false"], [{ state: [] }, "plain object"]]) {
    await refused(() => watcher.testDue(null, options), Error, words);
  }
  await refused(() => watcher.testDue("x".repeat(5000)), BotError, "4096 at most");
  await refused(() => new Bot("none").testDue(null), BotError, "no onDue handler");
});

test("handle task.due: the answer of a message, empty actions when nothing is said, etat always; citer from the origin", async () => {
  const bot = jobBot();
  assert.deepEqual(await bot.handle({ type: "task.due", data: { job: "a1" }, attempt: 1, can_reply: true, from: "22890000000", state: {} }),
    { actions: [], etat: { seen: 1 }, plus_tard: [{ dans_s: 10, data: { job: "a1" } }] });
  assert.deepEqual(await bot.handle({ type: "task.due", data: { job: "a1" }, attempt: 2, can_reply: false, blocked: "window_closed", origin_id: "wamid.1", from: "1" }),
    { actions: [{ type: "texte", texte: "Prêt : a1." }], citer: "wamid.1", etat: { seen: 2 } });
});

test("responseDefects and the manifest written by hand: task.due may send nothing, plus_tard is checked; task.due needs whatsapp.message", async () => {
  assert.deepEqual(responseDefects("task.due", { actions: [] }), []);
  assert.deepEqual(responseDefects("task.due", { etat: {} }), []);
  assert.deepEqual(responseDefects("whatsapp.message", { actions: [{ type: "texte", texte: "x" }], plus_tard: [{ dans_s: 30, data: { a: 1 } }] }), []);
  for (const later of [[], [{ dans_s: 4 }], [{ dans_s: 30, extra: 1 }], [{ dans_s: 30.5 }], Array(4).fill({ dans_s: 30 }), [{ dans_s: 30, data: "x".repeat(4095) }], "x"]) {
    assert.equal(responseDefects("task.due", { actions: [], plus_tard: later }).length, 1, JSON.stringify(later).slice(0, 40));
  }
  const root = folder({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs", nom: "a_la_main", evenements: ["task.due"] }),
    "bot.mjs": "export const handle = async () => ({ actions: [] });\n" });
  const error = await refused(() => readManifest(root), TechnasError, "\"task.due\" needs \"whatsapp.message\"");
  assert.equal(error.code, "invalid_function");
});

test("dueEvent: the event of the wire, as Technas plays a try; data and attempt checked before any call", async () => {
  const event = dueEvent({ job: "a1" }, { attempt: 2 });
  assert.deepEqual([event.type, event.data, event.attempt, event.name], ["task.due", { job: "a1" }, 2, "Test"]);
  assert.equal(dueEvent().data, null);
  assert.throws(() => dueEvent("x".repeat(5000)), (error) => error instanceof TechnasError && error.message.includes("4096 at most"));
  assert.throws(() => dueEvent(null, { attempt: 101 }), (error) => error instanceof TechnasError && error.message.includes("1 to 100"));
  assert.equal(dueEvent(null, { key: "report" }).key, "report");
  assert.ok(!("key" in dueEvent(null)));
  // run() fills in what a try leaves out, and keeps the memory of the person.
  const root = folder({ "bot.mjs": JOB_BOT });
  const result = await run(root, dueEvent({ job: "a1" }), { remember: false });
  assert.deepEqual([result.ok, result.response.actions, result.response.etat, result.response.plus_tard], [true, [], { seen: 1 }, [{ dans_s: 10, data: { job: "a1" } }]]);
});

test("run --due: the reminder shown, nothing sent or its answer; how to play the next one; mistakes said before anything runs", async () => {
  const root = folder({ "bot.mjs": JOB_BOT });
  let r = await technas(["run", root, "--message", "analyse", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`Bot › Je m'en occupe.\nreminder in 30 s · {"job":"a1"} (play it: technas run ${root} --due '{"job":"a1"}')\n`), r.out);
  r = await technas(["run", root, "--due", "{\"job\": \"a1\"}", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith("Reminder · attempt 1 · {\"job\":\"a1\"}\n      nothing sent\nmemory · seen=1\n"), r.out);
  assert.ok(r.out.includes(`reminder in 10 s · {"job":"a1"} (play it: technas run ${root} --due '{"job":"a1"}' --attempt 2)`), r.out);
  r = await technas(["run", root, "--due", "{\"job\": \"a1\"}", "--attempt", "2", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith("Reminder · attempt 2 · {\"job\":\"a1\"}\nBot › Prêt : a1.\n"), r.out);
  r = await technas(["run", root, "--due", "null", "--attempt", "2", "--state", "{}", "--raw"]);
  assert.equal(r.code, 1);
  for (const [argv, words] of [[["--due", "{job}"], "--due is the data of the reminder as JSON"], [["--message", "x", "--attempt", "2"], "--attempt goes with --due"],
    [["--due", "1", "--attempt", "101"], "1 to 100"], [["--message", "x", "--key", "report"], "--key goes with --due, --callback or --status"],
    [["--due", "1", "--key", "a b"], "1 to 64 characters"], [["--due", "1", "--attempt", "two"], "--attempt is the place of the reminder"],
    [["--due", "1", "--message", "x"], "give one event"], [["--due", JSON.stringify("x".repeat(5000))], "4096 at most"]]) {
    r = await technas(["run", root, ...argv]);
    assert.ok(r.code === 2 && r.err.includes(words), `${argv.join(" ")}: ${r.err}`);
  }
  r = await technas(["run", root, "--web", "--due", "1"]);
  assert.ok(r.code === 2 && r.err.includes("--web serves the app"), r.err);
  r = await technas(["run", root, "--get", "/x", "--due", "1"]);
  assert.ok(r.code === 2 && r.err.includes("does not go with the options of a bot"), r.err);
});

test("check: the row `reminders`, now open at Technas; a bot without onMessage is refused", async () => {
  let r = await technas(["check", folder({ "bot.mjs": JOB_BOT })], { env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(r.out.includes("  events    whatsapp.message, task.due\n"), r.out);
  assert.ok(r.out.includes("reminders your code is called back after ctx.later (onDue); played again 2 times at most if it fails\n"), r.out);
  assert.ok(!r.out.includes("switched off"), r.out);
  r = await technas(["check", folder({ "bot.mjs": "import { Bot } from \"technas/bot\";\nconst bot = new Bot(\"seul\");\nbot.onMessage(() => \"ok\");\nexport const handle = bot.handle;\n" })]);
  assert.ok(!r.out.includes("reminders"), r.out);
});

test("invoke --due: the event of the wire is sent; a reminder asked during a try is not kept", async () => {
  const answered = { ok: true, outcome: "ok", version: 3, ms: 12, response: { actions: [], etat: { seen: 1 }, plus_tard: [{ dans_s: 10, data: { job: "a1" } }] }, logs: "" };
  const r = await technas(["invoke", "analyses", "--due", "{\"job\": \"a1\"}", "--attempt", "3"], { reply: () => ({ status: 200, body: answered }), env: { TECHNAS_SECRET: SECRET, NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.seen[0].body, { event: { type: "task.due", data: { job: "a1" }, attempt: 3, name: "Test", from: "22890000000" } });
  assert.ok(r.out.includes("reminder in 10 s · {\"job\":\"a1\"}\na reminder asked during a try is not kept: nothing comes back\nok · v3 · 12 ms"), r.out);
});

test("chat: a reminder is said in the margin; /due plays it now, then the next one; /due with none waiting is said", async () => {
  const root = folder({ "bot.mjs": JOB_BOT });
  const r = await technas(["chat", root], { outTty: true, keys: ["/due\r", "analyse\r", "/due\r", "/due\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  const shown = r.out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, ""));
  for (const line of ["A reminder (ctx.later) plays after its delay; /due plays it now.", "  │ no reminder is waiting: ctx.later(…) asks one", "Bot › Je m'en occupe.",
    "  │ reminder in 30 s  (/due plays it now)", "Reminder · attempt 1 · {\"job\":\"a1\"}", "      nothing sent", "  │ reminder in 10 s  (/due plays it now)",
    "Reminder · attempt 2 · {\"job\":\"a1\"}", "Bot › Prêt : a1."]) {
    assert.ok(shown.includes(line), `${line}\n${shown.join("\n")}`);
  }
  assert.ok(shown.at(-2).startsWith("Conversation over · 3 messages"), shown.at(-2));
});

test("the keyboard of a chat wakes up when a reminder is due, and gives the key when one comes first", async () => {
  const { EventEmitter } = await import("node:events");
  const stdin = Object.assign(new EventEmitter(), { isTTY: true, setRawMode() {}, setEncoding() {}, resume() {}, pause() {} });
  const keys = keyboard(stdin);
  assert.deepEqual(await keys.next(10), { name: "woken" });
  const waiting = keys.next(5000);
  stdin.emit("data", "a");
  assert.equal((await waiting).text, "a");
  keys.close();
});

test("the guide: the options, the handler, the classes, the limits, the wire; what is true of a reminder", () => {
  for (const name of ["run", "invoke"]) {
    const command = GUIDE.commands.find((c) => c.name === name);
    assert.ok(command.options.some((o) => o.flags[0] === "--due" && o.takes_value) && command.options.some((o) => o.flags[0] === "--attempt" && o.takes_value), name);
    assert.ok(command.examples.some((e) => e.includes("--due '{\"job\": \"a1\"}'")), name);
  }
  const bot = GUIDE.classes.find((c) => c.name === "Bot").members.map((m) => m.name);
  assert.ok(bot.includes("onDue") && bot.includes("testDue"));
  assert.ok(GUIDE.classes.find((c) => c.name === "Context").members.some((m) => m.name === "later"));
  assert.deepEqual(GUIDE.classes.find((c) => c.name === "Blocked").members.map((m) => m.name), ["WindowClosed", "HandedOver"]);
  assert.deepEqual(GUIDE.classes.find((c) => c.name === "DueResult").members.map((m) => m.name),
    ["reply", "say", "sent", "state", "profile", "later", "callbacks", "cancelled", "cancelledAll"]);
  assert.ok(["key", "retry"].every((name) => GUIDE.classes.find((c) => c.name === "Due").members.some((m) => m.name === name)));
  const limit = (name) => GUIDE.limits.find((one) => one.name === name).value;
  assert.deepEqual(["later_delay", "later_data", "later_per_reply", "later_chain", "later_chain_time", "later_interval", "later_per_person", "later_per_account", "key",
    "cancel_keys"].map(limit), [[5, 86400], 4096, 3, 100, 24, [[10, 5], [30, 30], [100, 60]], 3, 20, 64, 20]);
  const due = GUIDE.wire.events.find((one) => one.event.type === "task.due");
  assert.deepEqual([due.answer.plus_tard, due.answer.annuler, due.event.attempt, due.event.key, due.event.retry],
    [[{ dans_s: 60, data: { job: "a1" }, cle: "report" }], { rappels: ["report"], retours: true }, 1, "report", 0]);
  const text = guideText().replace(/\n\s+/g, " ");
  for (const word of ["Come back later: ctx.later and bot.onDue", "2 times at most", "does no harm", "ctx.cancel(\"report\")", "adjustable by Technas for your account",
    "To give up, count the time", "ctx.state is kept", "During a voice call too", "say it yourself",
    "$ technas run . --due '{\"job\": \"a1\"}'", "--due DATA_JSON", "--attempt N"]) assert.ok(text.includes(word), word);
});

test("the types declare what the code exports", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["export declare const Blocked", "export declare class Due", "export declare class Later", "export declare class DueResult", "laterChain: number",
    "later(request: { after: number; data?: unknown; key?: string }): Later;", "cancel(...keys: string[]): void;", "readonly retry: number;", "onDue(handler: DueHandler): this;", "testDue(data?: unknown, options?: TestDueOptions): Promise<DueResult>;",
    "readonly later: readonly Later[];"]) assert.ok(types.includes(word), word);
  const functions = read("src/functions.d.ts");
  for (const word of ["export declare const DUE_EVENT: \"task.due\";", "export interface DueEvent", "export declare function dueEvent(", "\"task.due\", \"task.callback\", \"whatsapp.status\", \"channel.connected\", \"account.changed\", \"schedule.run\", \"web.request\"]"]) {
    assert.ok(functions.includes(word), word);
  }
});

test("the docs: ctx.later, bot.onDue, what is true of a reminder; nothing that must not be there", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["ctx.later(", "bot.onDue(", "due.canReply", "Blocked.WINDOW_CLOSED", "testDue(", "--due", "/due"]) assert.ok(text.includes(word), `${name}: ${word}`);
    const english = name === "README.md";
    for (const word of english ? ["2 times at most", "does no harm", "24 hours", "the memory is kept", "during a call", "ctx.cancel("]
      : ["2 fois au plus", "rejoué", "24 h", "mémoire", "pendant un appel", "ctx.cancel("]) assert.ok(text.includes(word), `${name}: ${word}`);
    for (const word of ["10 at most in a row", "10 au plus à la suite", "not played again", "n'est pas rejoué"]) assert.ok(!text.includes(word), `${name}: ${word}`);
    assert.deepEqual(["AWS", "Lambda", "Amazon", "\u2014"].filter((word) => text.includes(word)), [], name);
  }
});

test("the model of init --more: a long job, called back until it is ready, the result kept when it cannot be sent; nothing invented", () => {
  const model = read("src/templates/node-more/bot.mjs");
  for (const word of ["// ---- A long job: answer now, come back later", "ctx.later({ after: LOOK_AGAIN, data: report, key: Job.Report });", "bot.onDue((due, ctx) => {",
    "waited >= GIVE_UP", "if (!due.canReply) {", "ctx.state[Kept.Report] = result;", "a run has 30 seconds at most", "ctx.cancel(Job.Report);",
    "return Reply.text(\"C'est annulé.\");", "technas run . --message \"bilan\"", "technas run . --message \"annuler\""]) assert.ok(model.includes(word), word);
  assert.ok(!model.includes("LIMITS") && !model.includes("in a row"));
  assert.ok(!/setTimeout|sleep\(/.test(model), "no pause in the code");
  const tests = read("src/templates/node-more/bot.test.mjs");
  for (const word of ["bot.testDue(asked.data", "canReply: false", "\"task.due\"", "cancelled.cancelled"]) assert.ok(tests.includes(word), word);
  for (const text of [model, tests]) {
    assert.deepEqual(["\u2014", "AWS", "Lambda", "Amazon"].filter((word) => text.includes(word)), []);
    for (const word of [/\btap\b/i, /\bclick/i, /\btouche\b/i, /\bclique/i]) assert.ok(!word.test(text), String(word));
  }
});
