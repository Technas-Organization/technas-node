// 0.15.0: what became of a message, and the 24 hours of WhatsApp.
//
// `Reply.track(key)` asks Meta's statuses for the LAST message of a reply; `bot.onStatus` hears them (sent, delivered,
// read, failed) and answers nothing. `ctx.replyWindowUntil` says until when a free message may still go;
// `t.whatsapp.replyWindow(number)` says it outside a bot. `read` may never come: nothing here waits for it.
// No test reaches a real network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as botModule from "../src/bot.mjs";
import { Bot, BotError, Reply, ReplyError, Status, StatusKind, StatusResult } from "../src/bot.mjs";
import * as functions from "../src/functions.js";
import { EVENTS, STATUSES, STATUS_EVENT, TechnasError, check, messageEvent, responseDefects, run, statusEvent } from "../src/functions.js";
import { VERSION } from "../src/index.js";
import { TechnasError as WhatsAppError, createTechnasWhatsApp } from "../src/whatsapp.js";
import { technas } from "./helpers.mjs";

const NOON = 1797000000;          // an epoch, as the hub writes them
const AT_NOON = new Date(NOON * 1000);
const SECRET = "tps_test_pk_demo12345678.whsec_demo";

const tmp = mkdtempSync(join(tmpdir(), "technas-status-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

const STATUS_BOT = `import { Bot, Reply, StatusKind } from "technas/bot";

const bot = new Bot("quiz", { fallback: "Un souci." });

bot.onMessage((message, ctx) => {
  ctx.state.window = ctx.replyWindowUntil !== null;
  return Reply.text("Question 1 ?").track("q1");
});

bot.onStatus([StatusKind.READ, StatusKind.FAILED], (status, ctx) => {
  ctx.state.last = status.kind;
  ctx.state.key = status.key;
  ctx.state.window = ctx.replyWindowUntil !== null;
});

export const handle = bot.handle;
`;

// A quiz bot that keeps every status it hears; `kinds`: what bot.onStatus names (none: the four).
function quiz(...kinds) {
  const bot = new Bot("quiz", { fallback: "Un souci." });
  bot.onMessage(() => Reply.text("Question 1 ?").track("q1"));
  const heard = (status, ctx) => {
    ctx.state.seen = [...(ctx.state.seen ?? []), [status.kind, status.key]];
  };
  return kinds.length ? bot.onStatus(kinds, heard) : bot.onStatus(heard);
}

let count = 0;
function folder(source = STATUS_BOT) {
  const root = join(tmp, `quiz_${++count}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), source);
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

// ---- The names ------------------------------------------------------------------------------------

test("the new names and the version", () => {
  for (const name of ["Status", "StatusKind", "StatusResult"]) assert.ok(name in botModule, name);
  for (const name of ["STATUS_EVENT", "STATUSES", "statusEvent"]) assert.ok(name in functions, name);
  assert.ok(STATUS_EVENT === "whatsapp.status" && EVENTS.includes(STATUS_EVENT));
  assert.deepEqual([...STATUSES], ["sent", "delivered", "read", "failed"]);
  assert.deepEqual(Object.values(StatusKind), [...STATUSES]);
  assert.ok(Object.isFrozen(StatusKind));
  assert.deepEqual([VERSION, functions.VERSION, JSON.parse(read("package.json")).version], ["0.43.0", "0.43.0", "0.43.0"]);
});

// ---- The reply that asks, the manifest --------------------------------------------------------------

test("track puts the key on the wire and survives the chain", () => {
  const reply = Reply.text("Question 1 ?").track("q1").text("Et la 2 ?").quote("wamid.9");
  assert.equal(reply.tracked, "q1");
  assert.deepEqual(reply.toWire(), { actions: [{ type: "texte", texte: "Question 1 ?" }, { type: "texte", texte: "Et la 2 ?" }], citer: "wamid.9", suivre: "q1" });
  assert.equal(Reply.text("x").quote("wamid.1").track("q2").choices("Oui ?", { oui: "Oui" }).tracked, "q2");
  assert.ok(!("suivre" in Reply.text("rien").toWire()) && Reply.text("rien").tracked === null);
  for (const wrong of ["", "a".repeat(65), "q 1", "é", 12, null, undefined]) {
    assert.throws(() => Reply.text("x").track(wrong), (error) => error instanceof ReplyError && error.message.includes("Reply.track"), String(wrong));
  }
  assert.throws(() => Reply.text("x").track("q1").track("q2"), /ONE key/);
});

test("the manifest lists the event, and only the statuses asked", () => {
  const all = quiz().manifest();
  assert.ok(all.evenements.includes("whatsapp.status") && !("statuts" in all));
  const some = quiz(StatusKind.READ, StatusKind.FAILED).manifest();
  assert.deepEqual(some.statuts, ["read", "failed"]);
  assert.equal(some.evenements.at(-1), "whatsapp.status");
  assert.deepEqual(quiz(StatusKind.READ).statusKinds, ["read"]);
  const alone = new Bot("seul").onStatus(() => {});
  assert.throws(() => alone.manifest(), (error) => error instanceof BotError && error.message.includes("bot.onMessage") && error.message.includes("bot.onStatus"));
  // The kinds are StatusKind constants, each once, in a list that is not empty; one handler per bot.
  for (const [kinds, said] of [[["lu"], "StatusKind"], [[StatusKind.READ, StatusKind.READ], "twice"], [[], "empty list"], ["read", "takes the kinds"]]) {
    assert.throws(() => new Bot("quiz").onStatus(kinds, () => {}), (error) => error instanceof BotError && error.message.includes(said), said);
  }
  assert.throws(() => quiz().onStatus(() => {}), /already set/);
  assert.throws(() => new Bot("quiz").onStatus([StatusKind.READ]), /takes a function/);
});

test("track without onStatus is refused before it leaves", async () => {
  const bot = new Bot("quiz").onMessage(() => Reply.text("Question 1 ?").track("q1"));
  await refused(() => bot.testMessage("go"), ReplyError, "bot.onStatus", ".track(\"q1\")");
  // In a reminder too: the same answer as a message.
  const later = new Bot("quiz").onMessage(() => "ok").onDue(() => Reply.text("Rappel").track("r1"));
  await refused(() => later.testDue(null), ReplyError, "bot.onStatus");
  assert.equal((await quiz().testMessage("go")).reply.tracked, "q1");
});

test("check refuses a wrong status manifest", async () => {
  const base = { nom: "quiz", runtime: "node", entree: "bot.mjs" };
  const defects = async (extra) => {
    const root = join(tmp, `manifest_${++count}`);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "technas.json"), JSON.stringify({ ...base, ...extra }));
    writeFileSync(join(root, "bot.mjs"), "export async function handle() { return {}; }\n");
    try {
      await check(root);
      return [];
    } catch (error) {
      assert.ok(error instanceof TechnasError, String(error));
      return error.defects ?? [];
    }
  };
  for (const [extra, said] of [[{ evenements: ["whatsapp.status"] }, "\"whatsapp.status\" needs \"whatsapp.message\""],
    [{ evenements: ["whatsapp.message"], statuts: ["read"] }, "`statuts` without"],
    [{ evenements: ["whatsapp.message", "whatsapp.status"], statuts: ["lu"] }, "`statuts` is a list"],
    [{ evenements: ["whatsapp.message", "whatsapp.status"], statuts: ["read", "read"] }, "each once"],
    [{ evenements: ["whatsapp.message", "whatsapp.status"], statuts: [] }, "`statuts` is a list"],
    [{ evenements: ["whatsapp.message", "whatsapp.status"], statuts: "read" }, "`statuts` is a list"]]) {
    const found = await defects(extra);
    assert.ok(found.some((defect) => defect.includes(said)), `${JSON.stringify(extra)}: ${found}`);
  }
  const fine = await defects({ evenements: ["whatsapp.message", "whatsapp.status"], statuts: ["delivered", "read"] });
  assert.deepEqual(fine.filter((defect) => defect.includes("statut") || defect.includes("whatsapp.status")), []);
});

test("the hub's rules: a status answers {} or { etat }; suivre is a key", () => {
  assert.deepEqual(responseDefects(STATUS_EVENT, {}), []);
  assert.deepEqual(responseDefects(STATUS_EVENT, { etat: { lu: true } }), []);
  assert.ok(responseDefects(STATUS_EVENT, { actions: [{ type: "texte", texte: "lu !" }] })[0].includes("{} or { etat }"));
  const message = { actions: [{ type: "texte", texte: "Question 1 ?" }] };
  assert.deepEqual(responseDefects("whatsapp.message", { ...message, suivre: "q1" }), []);
  assert.ok(responseDefects("whatsapp.message", { ...message, suivre: "q 1" })[0].includes("`suivre`"));
  assert.ok(responseDefects("task.due", { actions: [], suivre: "" })[0].includes("`suivre`"));
});

// ---- Hearing a status ----------------------------------------------------------------------------

test("testStatus plays the handler and answers nothing", async () => {
  const turn = await quiz().testStatus(StatusKind.READ, { key: "q1" });
  assert.ok(turn instanceof StatusResult && turn.status instanceof Status);
  assert.deepEqual(turn.state, { seen: [["read", "q1"]] });
  assert.deepEqual(turn.wire, { etat: { seen: [["read", "q1"]] } });
  assert.deepEqual(turn.logs, []);
  // Nothing kept, nothing to say: the empty answer. A memory erased: etat null.
  const quiet = new Bot("quiz").onMessage(() => "ok").onStatus(() => {});
  assert.deepEqual((await quiet.testStatus()).wire, {});
  const forget = new Bot("quiz").onMessage(() => "ok").onStatus((status, ctx) => ctx.clearState());
  assert.deepEqual((await forget.testStatus(StatusKind.SENT, { state: { a: 1 } })).wire, { etat: null });
  // What the handler logs comes back in .logs, and still reaches the log given.
  const given = [];
  const said = new Bot("quiz").onMessage(() => "ok").onStatus((status, ctx) => { ctx.log("perdu", status.errorCode, { titre: status.errorTitle }); });
  const lost = await said.testStatus(StatusKind.FAILED, { errorCode: 131047, errorTitle: "Re-engagement message", log: (...values) => given.push(values) });
  assert.deepEqual(lost.logs, ["perdu 131047 {\"titre\":\"Re-engagement message\"}"]);
  assert.equal(given.length, 1);
});

test("a kind the bot does not receive is refused in a test, and error fields go with FAILED only", async () => {
  await refused(() => quiz(StatusKind.READ).testStatus(StatusKind.DELIVERED), BotError, "Technas would not call it");
  await refused(() => quiz().testStatus(StatusKind.READ, { errorCode: 131047 }), BotError, "FAILED only");
  await refused(() => quiz().testStatus(StatusKind.READ, { errorTitle: "x" }), BotError, "FAILED only");
  await refused(() => quiz().testStatus("lu"), BotError, "StatusKind.SENT");
  await refused(() => quiz().testStatus(StatusKind.READ, { key: "q 1" }), BotError, "testStatus({ key })");
  await refused(() => quiz().testStatus(StatusKind.READ, { at: "hier" }), BotError, "`at`");
  await refused(() => new Bot("quiz").onMessage(() => "ok").testStatus(), BotError, "bot.onStatus");
});

test("a status handler that returns a reply is refused", async () => {
  const bot = new Bot("quiz").onMessage(() => "ok").onStatus(() => Reply.text("lu !"));
  await refused(() => bot.testStatus(StatusKind.READ), ReplyError, "sends nothing");
  const said = new Bot("quiz").onMessage(() => "ok").onStatus(() => "lu !");
  await refused(() => said.testStatus(StatusKind.READ), ReplyError, "sends nothing");
});

test("handle reads the wire of a status", async () => {
  const event = { type: "whatsapp.status", channel: "whatsapp", id: "wamid.abc", key: "q1", status: "failed", at: NOON + 60, sent_at: NOON,
    error: { code: 131047, title: "Re-engagement message" }, reply_window_until: null, from: "22890000000", name: "Awa", country: "TG", now: NOON, state: {} };
  const seen = [];
  const bot = new Bot("quiz").onMessage(() => "ok").onStatus((status, ctx) => { seen.push([status, ctx.replyWindowUntil]); });
  assert.deepEqual(await bot.handle(event, {}), {});
  const [[status, window]] = seen;
  assert.deepEqual([status.kind, status.key, status.messageId, status.errorCode, status.errorTitle, status.sender, status.name, status.country],
    [StatusKind.FAILED, "q1", "wamid.abc", 131047, "Re-engagement message", "22890000000", "Awa", "TG"]);
  assert.ok(status.failed && !status.read && Object.isFrozen(status));
  assert.equal(status.at.getTime() - status.sentAt.getTime(), 60_000);
  assert.equal(window, null);                                   // closed
  // A status the bot keeps, then one without error: error fields null; a read one.
  const kept = await quiz().handle({ ...event, status: "read", error: null, reply_window_until: NOON + 3600 }, {});
  assert.deepEqual(kept, { etat: { seen: [["read", "q1"]] } });
  // No onStatus: the error names it.
  await refused(() => new Bot("quiz").onMessage(() => "ok").handle({ type: "whatsapp.status", status: "read" }, {}), BotError, "onStatus");
  await refused(() => new Bot("quiz").onMessage(() => "ok").handle({ type: "whatsapp.reaction" }, {}), BotError, "Unknown event type", "\"whatsapp.status\"");
});

// ---- The 24 hours --------------------------------------------------------------------------------

test("replyWindowUntil is a Date while open, and null once closed or absent", async () => {
  const seen = [];
  const bot = new Bot("quiz").onMessage((message, ctx) => { seen.push(ctx.replyWindowUntil); return "ok"; });
  const play = (window) => bot.handle({ type: "whatsapp.message", text: "go", from: "22890000000", now: NOON, ...(window === undefined ? {} : { reply_window_until: window }) }, {});
  await play(NOON + 3600);
  await play(NOON - 1);
  await play(NOON);
  await play(undefined);
  await play(null);
  assert.ok(seen[0] instanceof Date && seen[0].getTime() === (NOON + 3600) * 1000);
  assert.deepEqual(seen.slice(1), [null, null, null, null]);
});

test("the tests give an open window, and a closed one when the 24 hours are over", async () => {
  const seen = {};
  const bot = new Bot("quiz")
    .onMessage((message, ctx) => { seen.message = ctx.replyWindowUntil; ctx.later({ after: 30 }); return "ok"; })
    .onDue((due, ctx) => { seen.due = ctx.replyWindowUntil; })
    .onCallback((result, ctx) => { seen.callback = ctx.replyWindowUntil; })
    .onStatus((status, ctx) => { seen.status = ctx.replyWindowUntil; });
  const open = (NOON + 24 * 3600 - 15 * 60) * 1000;
  await bot.testMessage("go", { now: AT_NOON });
  assert.equal(seen.message.getTime(), open);
  await bot.testDue(null, { now: AT_NOON });
  assert.equal(seen.due.getTime(), open);
  await bot.testDue(null, { canReply: false, now: AT_NOON });
  assert.equal(seen.due, null);
  await bot.testDue(null, { blocked: "handed_over", now: AT_NOON });      // the team has it: the 24 hours still run
  assert.equal(seen.due.getTime(), open);
  await bot.testCallback({ ok: true }, { now: AT_NOON });
  assert.equal(seen.callback.getTime(), open);
  await bot.testCallback({ ok: true }, { canReply: false, now: AT_NOON });
  assert.equal(seen.callback, null);
  await bot.testStatus(StatusKind.DELIVERED, { now: AT_NOON });
  assert.equal(seen.status.getTime(), open);
});

// ---- The event to give to invoke, run, the command line ------------------------------------------

test("statusEvent checks what it is given", () => {
  assert.deepEqual(statusEvent("read", { key: "q1" }), { type: "whatsapp.status", status: "read", id: "wamid.essai", key: "q1", from: "22890000000" });
  assert.deepEqual(statusEvent(StatusKind.FAILED, { error: { code: 131047, title: "x" } }).error, { code: 131047, title: "x" });
  assert.deepEqual(statusEvent("sent", { at: NOON, messageId: "wamid.1", from: "22890000001", state: { a: 1 } }),
    { type: "whatsapp.status", status: "sent", id: "wamid.1", at: NOON, from: "22890000001", state: { a: 1 } });
  for (const [status, options] of [["lu", {}], ["read", { key: "q 1" }], ["read", { at: -1 }], ["read", { at: 1.5 }], ["read", { error: { code: 1 } }],
    ["failed", { error: "131047" }], ["read", { messageId: "" }], ["read", { messageId: "x".repeat(201) }]]) {
    assert.throws(() => statusEvent(status, options), (error) => error instanceof TechnasError && error.code === "invalid_request", `${status} ${JSON.stringify(options)}`);
  }
});

test("run completes a status as Technas does", async () => {
  const root = folder();
  assert.deepEqual((await check(root)).manifest.statuts, ["read", "failed"]);
  let result = await run(root, statusEvent("read", { key: "q1" }), { remember: false });
  assert.ok(result.ok, result.logs);
  assert.deepEqual(result.response, { etat: { last: "read", key: "q1", window: true } });
  const asked = await run(root, messageEvent("go"), { remember: false });
  assert.ok(asked.ok, asked.logs);
  assert.equal(asked.response.suivre, "q1");
  assert.deepEqual(asked.response.etat, { window: true });
  // What run fills in, read by a bot that writes it all down.
  const echo = folder(`import { Bot } from "technas/bot";
const bot = new Bot("quiz");
bot.onMessage(() => "ok");
bot.onStatus((status, ctx) => {
  ctx.state.seen = { at: status.at.getTime() / 1000, sent: status.sentAt.getTime() / 1000, code: status.errorCode, title: status.errorTitle,
    window: ctx.replyWindowUntil === null ? null : ctx.replyWindowUntil.getTime() / 1000, now: ctx.now().date.getTime() / 1000 };
});
export const handle = bot.handle;
`);
  result = await run(echo, statusEvent("failed"), { remember: false });
  assert.ok(result.ok, result.logs);
  const { at, sent, code, title, window, now } = result.response.etat.seen;
  assert.deepEqual([at, sent, code, title, window], [now, now, 131047, "Re-engagement message", now + 85500]);
  result = await run(echo, statusEvent("delivered", { at: NOON, error: undefined }), { remember: false });
  assert.deepEqual([result.response.etat.seen.at, result.response.etat.seen.sent, result.response.etat.seen.code], [NOON, NOON, null]);
  // A reminder whose window is shut: null; the message window is open.
  const deaf = folder(STATUS_BOT.split("bot.onStatus")[0].replace(".track(\"q1\")", "") + "export const handle = bot.handle;\n");
  await refused(() => run(deaf, statusEvent("read"), { remember: false }), TechnasError, "bot.onStatus", "does not receive whatsapp.status");
});

test("technas run plays a status", async () => {
  const root = folder();
  let r = await technas(["run", root, "--status", "failed", "--key", "q1", "--json", "--state", "{}"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).response.etat.last, "failed");
  r = await technas(["run", root, "--status", "read", "--key", "q1", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  r = await technas(["run", root, "--message", "x", "--status", "read"]);
  assert.ok(r.code === 2 && r.err.includes("give one event") && r.err.includes("--status read"), r.err);
  r = await technas(["run", root, "--status", "lu"]);
  assert.ok(r.code === 2 && r.err.includes("--status: status is one of sent, delivered, read, failed"), r.err);
  r = await technas(["run", root, "--message", "x", "--key", "q1"]);
  assert.ok(r.code === 2 && r.err.includes("--key goes with --due, --callback or --status"), r.err);
  // invoke sends the same event to the version in service.
  r = await technas(["invoke", "quiz", "--status", "read", "--key", "q1", "--json"], { reply: () => ({ status: 200, body: { ok: true, outcome: "ok", response: {} } }) });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.seen.at(-1).body.event, { type: "whatsapp.status", status: "read", id: "wamid.essai", key: "q1", from: "22890000000" });
});

// ---- Outside a bot: t.whatsapp.replyWindow ------------------------------------------------------

function hub(body) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url: String(url), method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { whatsapp: createTechnasWhatsApp({ secret: SECRET, fetch }), seen };
}

test("replyWindow sends the number in the body and reads the answer", async () => {
  const { whatsapp, seen } = hub({ open: true, until: "2026-12-17T09:45:00Z", until_ts: 1797500700,
    lines: [{ phone_number_id: "1234567890", until: "2026-12-17T09:45:00Z" }] });
  const window = await whatsapp.replyWindow("+228 90 12 34 56");
  assert.equal(window.open, true);
  assert.equal(window.until.getTime(), 1797500700 * 1000);
  assert.deepEqual(window.lines.map((line) => [line.phoneNumberId, line.until.toISOString()]), [["1234567890", "2026-12-17T09:45:00.000Z"]]);
  assert.equal(seen.length, 1);
  const [request] = seen;
  assert.deepEqual([request.method, request.url], ["POST", "https://pay-api.technas.fr/v1/whatsapp/reply-window"]);   // never in the address
  assert.deepEqual(request.body, { to: "+22890123456" });
});

test("a closed or unknown number reads closed, and a wrong one never leaves", async () => {
  const { whatsapp, seen } = hub({ open: false, until: null, until_ts: null, lines: [] });
  assert.deepEqual(await whatsapp.replyWindow("22890123456"), { open: false, until: null, lines: [] });
  for (const wrong of ["abc", "+12", "", "228901234567890123456789012345678", "+228-90", null, 22890123456]) {
    const error = await refused(() => whatsapp.replyWindow(wrong), WhatsAppError);
    assert.equal(error.code, "invalid_request");
    assert.ok(!(typeof wrong === "string" && wrong && error.message.includes(wrong)), "the number is never echoed");
  }
  assert.equal(seen.length, 1);
  // An open answer without a moment is not open.
  assert.equal((await hub({ open: true, until_ts: null, lines: [] }).whatsapp.replyWindow("22890123456")).open, false);
});

// ---- The guide, the types, the docs ------------------------------------------------------------

test("the guide, and the types, say it", async () => {
  const guide = JSON.parse((await technas(["guide", "--json"])).out);
  const exchange = guide.wire.events.find((one) => one.event.type === "whatsapp.status");
  assert.deepEqual(exchange.answer, { etat: {} });
  assert.ok(exchange.rules.includes("read NEVER comes") && exchange.rules.includes("suivre"));
  const run = guide.commands.find((c) => c.name === "run");
  assert.ok(run.options.some((o) => o.flags[0] === "--status") && run.examples.includes("technas run my_bot --status read --key q1"));
  const types = read("src/bot.d.mts");
  for (const word of ["export declare const StatusKind", "export declare class Status", "export declare class StatusResult", "track(key: string): Reply;",
    "readonly tracked: string | null;", "onStatus(kinds: readonly StatusKindName[], handler: StatusHandler): this;", "readonly replyWindowUntil: Date | null;",
    "testStatus(kind?: StatusKindName, options?: TestStatusOptions): Promise<StatusResult>;"]) assert.ok(types.includes(word), word);
  const declared = read("src/functions.d.ts");
  for (const word of ["export declare const STATUS_EVENT: \"whatsapp.status\";", "export declare const STATUSES", "export interface StatusEvent",
    "export declare function statusEvent(", "suivre?: string;"]) assert.ok(declared.includes(word), word);
  assert.ok(read("src/whatsapp.d.ts").includes("replyWindow(number: string): Promise<ReplyWindow>;"));
});

for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
  test(`${name} names it and says read may never come`, () => {
    const text = read(name);
    for (const said of ["bot.onStatus(", ".track(", "StatusKind.READ", "replyWindowUntil", ".whatsapp.replyWindow(", "testStatus(", "--status read"]) {
      assert.ok(text.includes(said), `${name}: ${said}`);
    }
    assert.ok(text.includes("never come") || text.includes("jamais venir"), name);
  });
}
