// 0.13.0: a server that calls back. `ctx.callback({ expires, data })` gives a return address (a link, kept like a
// secret) that a server of yours calls once; `bot.onCallback` receives a `CallbackResult`. `Callback`, `CallbackTurn`,
// `bot.testCallback`, the manifest, `technas check`, run, chat and invoke, the guide, the types, the docs and the
// model. No network: Technas is a stand-in. Open at Technas, during a call too.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { test } from "node:test";

import { Blocked, Bot, BotError, CALLBACK_SIGNATURE_HEADER, Callback, CallbackResult, CallbackTurn, LIMITS, LOCAL_CALLBACK_URL, Quoted, Reply,
  callbackSignature } from "../src/bot.mjs";
import { CALLBACK_EVENT, EVENTS, TechnasError, callbackEvent, readManifest, responseDefects, run } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { SECRET, technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-callback-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const ESC = "\u001b";
const ID = /^[A-Za-z0-9_-]{43}$/;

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

// A bot whose partner calls back: the address is asked at « doc », the result is said when it comes.
function documents() {
  const bot = new Bot("documents");
  bot.onMessage((message, ctx) => {
    const job = ctx.callback({ expires: 600, data: { doc: "a1" } });
    ctx.log("asked", job.url);
    return Reply.text("Je m'en occupe.");
  });
  bot.onCallback((result, ctx) => {
    if (result.expired) return Reply.text("Cela n'a pas abouti.");
    if (!result.canReply) {
      ctx.state.kept = result.body.lien;
      return undefined;
    }
    return Reply.text(`Document ${result.data.doc} : ${result.body.lien}`);
  });
  return bot;
}

const CALLBACK_BOT = `import { Bot, Reply } from "technas/bot";
const bot = new Bot("documents");
bot.onMessage((message, ctx) => {
  const job = ctx.callback({ expires: 600, data: { doc: "a1" } });
  ctx.log("asked", job.url);
  return Reply.text("Je m'en occupe.");
});
bot.onCallback((result, ctx) => {
  if (result.expired) return Reply.text("Cela n'a pas abouti.");
  return Reply.text("Document " + result.data.doc + " : " + result.body.lien);
});
export const handle = bot.handle;
`;

// ---- The names and the objects ---------------------------------------------------------------------

test("the new names and the limits", () => {
  assert.deepEqual([LIMITS.callbackMin, LIMITS.callbackMax, LIMITS.callbackDataBytes, LIMITS.callbackBodyBytes, LIMITS.callbackPerReply, LIMITS.callbackPerPerson,
    LIMITS.callbackPerAccount, LIMITS.key, LIMITS.cancelKeys, LIMITS.retries, LIMITS.retryDelays], [30, 86400, 4096, 16384, 2, 3, 20, 64, 20, 2, [30, 120]]);
  assert.equal(CALLBACK_SIGNATURE_HEADER, "X-Technas-Signature");
  assert.equal(CALLBACK_EVENT, "task.callback");
  assert.ok(EVENTS.includes("task.callback"));
  assert.equal(LOCAL_CALLBACK_URL, "https://example.com/technas/callbacks/");
  assert.throws(() => new Callback(null, { id: "x", url: "u", expires: 60, data: null }), BotError);
});

test("a CallbackResult reads the event, and an expired one has no body", () => {
  const result = new CallbackResult({ data: { doc: "a1" }, key: "document", body: { lien: "L" }, expires: 1797003600, received: 1797001234, attempt: 2, retry: 1,
    blocked: Blocked.HANDED_OVER, origin: "wamid.1", sender: "22890000000" });
  assert.deepEqual([result.body, result.data, result.key, result.expired, result.received, result.attempt, result.retry, result.canReply, result.blocked,
    result.origin instanceof Quoted], [{ lien: "L" }, { doc: "a1" }, "document", false, 1797001234, 2, 1, false, "handed_over", true]);
  assert.deepEqual([new CallbackResult().key, new CallbackResult().retry], [null, 0]);
  assert.ok(Object.isFrozen(result));
  const expired = new CallbackResult({ body: { lien: "L" }, expired: true, received: 1797001234 });
  assert.deepEqual([expired.body, expired.received, expired.canReply], [null, null, true]);
});

test("ctx.callback gives an address on example.com here, and the answer claims it in retours", async () => {
  const bot = documents();
  const turn = await bot.testMessage("doc");
  const [job] = turn.callbacks;
  assert.ok(job instanceof Callback && job.url.startsWith(LOCAL_CALLBACK_URL) && job.url.endsWith(job.id) && ID.test(job.id));
  assert.deepEqual([job.expires, job.data, job.key, job.signed, job.secret, job.toWire()], [600, { doc: "a1" }, null, false, null,
    { id: job.id, expire_s: 600, data: { doc: "a1" } }]);
  assert.equal("token" in job, false);
  const wire = await bot.handle({ type: "whatsapp.message", text: "doc", from: "22890000000",
    callbacks: [{ id: "a".repeat(32), url: "https://bot.technas.fr/fonctions/retours/aaa", secret: "s3cret" }] }, { log: () => {} });
  assert.deepEqual(wire.retours, [{ id: "a".repeat(32), expire_s: 600, data: { doc: "a1" } }]);
});

test("the link and the secret are never shown by console.log, JSON.stringify nor ctx.log", async () => {
  const lines = [];
  const turn = await documents().testMessage("doc", { log: (...values) => lines.push(values) });
  const [job] = turn.callbacks;
  assert.ok(!inspect(job).includes(job.id) && !JSON.stringify(job).includes(job.id) && !JSON.stringify(turn.callbacks).includes(job.id));
  assert.ok(inspect(job).includes(`${LOCAL_CALLBACK_URL}***`) && JSON.stringify(job).includes(`${LOCAL_CALLBACK_URL}***`));
  assert.deepEqual(lines, [["asked", `${LOCAL_CALLBACK_URL}***`]]);
  const objects = [];
  const bot = new Bot("objets");
  let secret = "";
  bot.onMessage((message, ctx) => {
    const asked = ctx.callback({ signed: true });
    secret = asked.secret;
    ctx.log({ url: asked.url, secret: asked.secret });
    return "ok";
  });
  bot.onCallback(() => undefined);
  const signed = await bot.testMessage("x", { log: (...values) => objects.push(values) });
  const [kept] = signed.callbacks;
  assert.ok(ID.test(secret) && kept.signed && kept.secret === secret);
  assert.ok(!JSON.stringify(objects).includes(secret) && !JSON.stringify(objects).includes(kept.id) && JSON.stringify(objects).includes("***"));
  assert.ok(!inspect(kept).includes(secret) && !JSON.stringify(kept).includes(secret));
  assert.deepEqual(kept.toWire(), { id: kept.id, expire_s: 3600, data: null, signe: true });
});

test("a signed result: callbackSignature gives sha256= and the hex of the HMAC-SHA256 of the body", async () => {
  const { createHmac } = await import("node:crypto");
  const body = JSON.stringify({ lien: "https://example.com/d.pdf" });
  const expected = `sha256=${createHmac("sha256", "s3cret").update(body).digest("hex")}`;
  assert.equal(await callbackSignature("s3cret", body), expected);
  assert.equal(await callbackSignature("s3cret", new TextEncoder().encode(body)), expected);
  await refused(() => callbackSignature("", body), BotError, "job.secret");
  await refused(() => callbackSignature("s3cret", { lien: "L" }), BotError, "the very bytes you send");
  const bare = new Bot("nu");
  bare.onMessage((message, ctx) => ctx.callback({ signed: true }) && "ok");
  bare.onCallback(() => undefined);
  await refused(() => bare.handle({ type: "whatsapp.message", text: "x", from: "1", callbacks: [{ id: "a".repeat(43), url: "https://bot.technas.fr/fonctions/retours/a" }] }, {}),
    BotError, "no secret to sign with");
});

test("a key names the address: given back in result.key, once per answer, and ctx.cancel takes it back", async () => {
  const bot = new Bot("cles");
  bot.onMessage((message, ctx) => {
    if (message.text === "annuler") {
      ctx.cancel("document");
      return "C'est annulé.";
    }
    if (message.text === "tout") {
      ctx.cancel();
      return "Tout est annulé.";
    }
    ctx.callback({ key: "document" });
    return "ok";
  });
  bot.onCallback((result) => `${result.key} ${result.retry}`);
  const asked = await bot.testMessage("doc");
  assert.deepEqual([asked.callbacks[0].key, asked.callbacks[0].toWire().cle, asked.cancelled, asked.cancelledAll], ["document", "document", [], false]);
  const cancelled = await bot.testMessage("annuler");
  assert.deepEqual([cancelled.reply.texts, cancelled.cancelled, cancelled.cancelledAll], [["C'est annulé."], ["document"], false]);
  const wire = await bot.handle({ type: "whatsapp.message", text: "annuler", from: "1" }, {});
  assert.deepEqual(wire.annuler, { retours: ["document"] });
  assert.deepEqual((await bot.handle({ type: "whatsapp.message", text: "tout", from: "1" }, {})).annuler, { retours: true });
  assert.deepEqual((await bot.testMessage("tout")).cancelledAll, true);
  const back = await bot.testCallback({ ok: true }, { key: "document", retry: 2 });
  assert.deepEqual(back.reply.texts, ["document 2"]);
  await refused(() => bot.testCallback(null, { retry: 3 }), BotError, "0 the first time, 1 or 2");
  await refused(() => bot.testCallback(null, { key: "a b" }), BotError, "1 to 64 characters");
  const twice = new Bot("deux_fois");
  twice.onMessage((message, ctx) => [ctx.callback({ key: "k" }), ctx.callback({ key: "k" })] && "ok");
  twice.onCallback(() => undefined);
  await refused(() => twice.testMessage("x"), BotError, "one return address per key");
});

test("the offers of Technas are used in order, and an event without any says so", async () => {
  const offers = [{ id: "1".repeat(43), url: "https://bot.technas.fr/fonctions/retours/1", secret: "s1" },
    { id: "2".repeat(43), url: "https://bot.technas.fr/fonctions/retours/2", secret: "s2" }];
  const bot = new Bot("deux");
  bot.onMessage((message, ctx) => {
    const ids = [ctx.callback({ data: 1 }).id, ctx.callback({ data: 2 }).id];
    return ids.join(",");
  });
  bot.onCallback(() => undefined);
  const wire = await bot.handle({ type: "whatsapp.message", text: "x", from: "1", callbacks: offers }, {});
  assert.deepEqual(wire.retours.map((one) => [one.id, one.expire_s, one.data]), [["1".repeat(43), 3600, 1], ["2".repeat(43), 3600, 2]]);
  const one = new Bot("une");
  one.onMessage((message, ctx) => {
    try {
      ctx.callback();
      ctx.callback();
    } catch (error) {
      return error.message;
    }
    return "deux";
  });
  one.onCallback(() => undefined);
  const said = await one.handle({ type: "whatsapp.message", text: "x", from: "1", callbacks: offers.slice(0, 1) }, {});
  assert.ok(said.actions[0].texte.includes("could not prepare a return address"));
  const none = await one.handle({ type: "whatsapp.message", text: "x", from: "1", callbacks: [] }, {});
  assert.ok(none.actions[0].texte.includes("could not prepare a return address"));
  const off = await one.handle({ type: "whatsapp.message", text: "x", from: "1" }, {});
  assert.ok(off.actions[0].texte.includes("carries no return address") && off.actions[0].texte.includes("deploy this version, then try again"));
  assert.ok(!off.actions[0].texte.includes("switched off"));
});

test("ctx.callback refuses at the call what Technas would refuse", async () => {
  for (const [asked, said] of [[{ expires: 29 }, "30 seconds to 24 hours"], [{ expires: 86401 }, "30 seconds to 24 hours"], [{ expires: 60.5 }, "whole number"],
    [{ expires: "60" }, "number of seconds"], [{ data: "x".repeat(4096) }, "4096 at most"], [{ after: 60 }, "`after` is not one of them"], ["60", "takes { expires, data, key, signed }"], [{ key: "a b" }, "1 to 64 characters"],
    [{ key: "x".repeat(65) }, "1 to 64 characters"], [{ signed: "yes" }, "true or false"]]) {
    const bot = new Bot("bornes");
    bot.onMessage((message, ctx) => ctx.callback(asked) && "ok");
    bot.onCallback(() => undefined);
    await refused(() => bot.testMessage("x"), BotError, said);
  }
  const three = new Bot("trois");
  three.onMessage((message, ctx) => [1, 2, 3].map(() => ctx.callback()) && "ok");
  three.onCallback(() => undefined);
  await refused(() => three.testMessage("x"), BotError, "2 times at most in one answer");
});

test("ctx.callback without onCallback, and where it does not belong", async () => {
  const bot = new Bot("sans");
  bot.onMessage((message, ctx) => ctx.callback() && "ok");
  await refused(() => bot.testMessage("x"), BotError, "add bot.onCallback((result, ctx)");
  const tool = new Bot("outil");
  tool.onMessage(() => "ok");
  tool.onCallback(() => undefined);
  tool.tool("demander", { description: "Demande un document au partenaire." }, (args, ctx) => ctx.callback() && "ok");
  await refused(() => tool.testTool("demander", {}), BotError, "not in a tool");
});

test("onDue may ask a return address, and onCallback may ask ctx.later and another one", async () => {
  const bot = new Bot("chaine");
  bot.onMessage((message, ctx) => {
    ctx.later({ after: 60, data: { step: 1 } });
    return "ok";
  });
  bot.onDue((due, ctx) => {
    ctx.callback({ expires: 120, data: { step: 2 } });
    return undefined;
  });
  bot.onCallback((result, ctx) => {
    ctx.later({ after: 30, data: { step: 3 } });
    ctx.callback({ data: { step: 4 } });
    return undefined;
  });
  const due = await bot.testDue({ step: 1 });
  assert.deepEqual(due.callbacks.map((one) => [one.expires, one.data]), [[120, { step: 2 }]]);
  const back = await bot.testCallback({ ok: true }, { data: { step: 2 }, attempt: 2 });
  assert.ok(back instanceof CallbackTurn);
  assert.deepEqual([back.later.map((one) => one.data), back.callbacks.map((one) => one.data), back.reply, back.sent], [[{ step: 3 }], [{ step: 4 }], null, false]);
  const lonely = new Bot("seul");
  lonely.onMessage(() => "ok");
  lonely.onCallback((result, ctx) => ctx.later({ after: 60 }) && undefined);
  await refused(() => lonely.testCallback({ ok: true }), BotError, "add bot.onDue");
});

test("onCallback answers, says nothing, or keeps the result when it cannot be sent", async () => {
  const bot = documents();
  const done = await bot.testCallback({ lien: "L" }, { data: { doc: "a1" } });
  assert.deepEqual([done.sent, done.reply.texts], [true, ["Document a1 : L"]]);
  const late = await bot.testCallback(null, { data: { doc: "a1" }, expired: true });
  assert.deepEqual([late.sent, late.reply.texts], [true, ["Cela n'a pas abouti."]]);
  const kept = await bot.testCallback({ lien: "L" }, { data: { doc: "a1" }, canReply: false });
  assert.deepEqual([kept.sent, kept.reply, kept.state], [false, null, { kept: "L" }]);
  const handed = await bot.testCallback({ lien: "L" }, { data: { doc: "a1" }, blocked: Blocked.HANDED_OVER });
  assert.deepEqual([handed.sent, handed.state], [false, { kept: "L" }]);
});

test("testCallback refuses what Technas never sends", async () => {
  const bot = documents();
  await refused(() => bot.testCallback({ ok: true }, { expired: true }), BotError, "has no body");
  await refused(() => bot.testCallback({ big: "x".repeat(16 * 1024) }), BotError, "16384 at most", "413");
  await refused(() => bot.testCallback(Number.NaN), BotError, "plain JSON");
  await refused(() => bot.testCallback(null, { data: "x".repeat(4096) }), BotError, "4096 at most");
  await refused(() => bot.testCallback(null, { attempt: 101 }), BotError, "1 to 100");
  await refused(() => bot.testCallback(null, { blocked: "busy" }), BotError, "Blocked constant");
  await refused(() => bot.testCallback(null, { expired: "yes" }), BotError, "true or false");
});

test("the manifest declares task.callback alone; onCallback needs a handler of messages, and comes once", async () => {
  const bot = documents();
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message", "task.callback"]);
  const alone = new Bot("seul");
  alone.onCallback(() => undefined);
  await refused(() => alone.manifest(), BotError, "has bot.onCallback and nothing that answers a written message");
  assert.throws(() => documents().onCallback(() => undefined), /already set/);
  assert.throws(() => new Bot("autre").onCallback("non"), /takes a function/);
});

test("handle plays task.callback as Technas sends it", async () => {
  const wire = await documents().handle({ type: "task.callback", channel: "whatsapp", task: "3f9c", data: { doc: "a1" }, body: { lien: "L" }, expired: false,
    expires: 1797003600, received: 1797001234, attempt: 1, can_reply: true, reply_window_s: 85000, blocked: null, origin_id: "wamid.1", from: "22890000000",
    name: "Awa", state: { a: 1 } }, {});
  assert.deepEqual(wire, { actions: [{ type: "texte", texte: "Document a1 : L" }], etat: { a: 1 } });
  const kept = await documents().handle({ type: "task.callback", data: { doc: "a1" }, body: { lien: "L" }, can_reply: false, blocked: "window_closed", from: "1" }, {});
  assert.deepEqual(kept, { actions: [], etat: { kept: "L" } });
});

// ---- The wire, run, check, invoke, chat --------------------------------------------------------------

test("a manifest with task.callback is checked as the hub checks it, and so is retours", async () => {
  const root = folder({ "technas.json": JSON.stringify({ nom: "retour_seul", runtime: "node", entree: "bot.mjs", evenements: ["task.callback"] }), "bot.mjs": "export const handle = () => ({});\n" });
  await refused(() => readManifest(root), TechnasError, "\"task.callback\" needs \"whatsapp.message\"");
  const claim = { id: "a".repeat(32), expire_s: 3600, data: { job: "a1" } };
  assert.deepEqual(responseDefects("whatsapp.message", { actions: [{ type: "texte", texte: "ok" }], retours: [claim] }, [claim.id]), []);
  assert.deepEqual(responseDefects("task.callback", { actions: [], retours: [claim] }), []);
  for (const wrong of [[], [claim, claim, claim], [{ ...claim, expire_s: 29 }], [{ ...claim, extra: 1 }], [{ ...claim, data: "x".repeat(4096) }]]) {
    assert.equal(responseDefects("whatsapp.message", { actions: [{ type: "texte", texte: "ok" }], retours: wrong }).length, 1, JSON.stringify(wrong).slice(0, 80));
  }
  assert.ok(responseDefects("whatsapp.message", { actions: [{ type: "texte", texte: "ok" }], retours: [claim] }, ["b".repeat(32)])[0].includes("THIS event"));
  assert.ok(responseDefects("whatsapp.message", { actions: [{ type: "texte", texte: "ok" }], retours: [claim, claim] })[0].includes("once each"));
  // A key, a signature and what an answer cancels, as the hub reads them.
  const text = [{ type: "texte", texte: "ok" }];
  assert.deepEqual(responseDefects("whatsapp.message", { actions: text, retours: [{ ...claim, cle: "document", signe: true }],
    plus_tard: [{ dans_s: 30, data: null, cle: "report" }], annuler: { rappels: ["report"], retours: true } }), []);
  for (const wrong of [{ retours: [{ ...claim, cle: "a b" }] }, { retours: [{ ...claim, signe: "oui" }] }, { plus_tard: [{ dans_s: 30, cle: "k" }, { dans_s: 30, cle: "k" }] },
    { annuler: {} }, { annuler: { rappels: [] } }, { annuler: { tout: true } }, { annuler: { retours: Array.from({ length: 21 }, (_, i) => `k${i}`) } }]) {
    assert.equal(responseDefects("task.due", { actions: [], ...wrong }).length, 1, JSON.stringify(wrong).slice(0, 80));
  }
});

test("the event builder writes the wire, and refuses what Technas refuses", () => {
  assert.deepEqual(callbackEvent({ lien: "L" }, { data: { doc: "a1" } }),
    { type: "task.callback", data: { doc: "a1" }, body: { lien: "L" }, expired: false, attempt: 1, name: "Test", from: "22890000000" });
  assert.deepEqual(callbackEvent(null, { expired: true, attempt: 2, from: "33612345678", state: { a: 1 } }),
    { type: "task.callback", data: null, body: null, expired: true, attempt: 2, name: "Test", from: "33612345678", state: { a: 1 } });
  assert.throws(() => callbackEvent({ ok: true }, { expired: true }), /no body/);
  assert.throws(() => callbackEvent({ big: "x".repeat(16 * 1024) }), /16384 at most/);
  assert.throws(() => callbackEvent(null, { data: "x".repeat(4096) }), /4096 at most/);
  assert.throws(() => callbackEvent(null, { attempt: 0 }), /1 to 100/);
  assert.deepEqual(callbackEvent(null, { key: "document" }).key, "document");
  assert.throws(() => callbackEvent(null, { key: "a b" }), /1 to 64 characters/);
});

test("run on this machine gives two addresses on example.com, and the journal masks the link", async () => {
  const root = folder({ "bot.mjs": CALLBACK_BOT });
  const result = await run(root, { type: "whatsapp.message", text: "doc", from: "22890000000" });
  assert.ok(result.ok, result.logs);
  const [claim] = result.response.retours;
  assert.deepEqual([claim.expire_s, claim.data, claim.id.length], [600, { doc: "a1" }, 43]);
  assert.ok(result.logs.includes(`asked ${LOCAL_CALLBACK_URL}***`) && !result.logs.includes(claim.id), result.logs);
});

test("run plays a callback, and says how to play the one it asks", async () => {
  const root = folder({ "bot.mjs": CALLBACK_BOT });
  let r = await technas(["run", root, "--message", "doc"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`callback waits 10 min · {"doc":"a1"} (play it: technas run ${root} --callback '{"ok":true}' --data '{"doc":"a1"}', `
    + "or --callback --expired --data '{\"doc\":\"a1\"}')"), r.out);
  r = await technas(["run", root, "--callback", "{\"lien\": \"L\"}", "--data", "{\"doc\": \"a1\"}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.code === 0 && r.out.includes("Callback · {\"lien\":\"L\"} · data {\"doc\":\"a1\"}") && r.out.includes("Bot › Document a1 : L"), r.out);
  r = await technas(["run", root, "--callback", "--expired", "--data", "{\"doc\": \"a1\"}", "--json"]);
  assert.deepEqual([r.code, JSON.parse(r.out).response.actions], [0, [{ type: "texte", texte: "Cela n'a pas abouti." }]]);
});

test("run refuses a wrong callback before anything is played", async () => {
  const root = folder({ "bot.mjs": CALLBACK_BOT });
  for (const [argv, said] of [[["--callback", "{nope"], "--callback is the body your server sends as JSON"], [["--callback", "{}", "--expired"], "an expired return address has no body"],
    [["--message", "x", "--expired"], "--expired goes with --callback"], [["--callback", "--data", "{nope"], "--data is what ctx.callback({ data }) gave"],
    [["--callback", "--attempt", "x"], "--attempt is the place of the address"]]) {
    const r = await technas(["run", root, ...argv]);
    assert.ok(r.code === 2 && r.err.includes(said), `${argv.join(" ")}: ${r.err}`);
  }
});

test("check says a server calls back, with nothing turned off", async () => {
  const r = await technas(["check", folder({ "bot.mjs": CALLBACK_BOT })], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("  events    whatsapp.message, task.callback\n"), r.out);
  assert.ok(r.out.includes("callbacks a server of yours calls the address of ctx.callback once, or it expires (onCallback)\n"), r.out);
  assert.ok(!r.out.includes("switched off"), r.out);
});

test("invoke sends the callback to the version in service; one asked during a try is not kept", async () => {
  const answered = { ok: true, outcome: "ok", version: 3, ms: 12, response: { actions: [], retours: [{ id: "a".repeat(32), expire_s: 60, data: { doc: "a1" } }] }, logs: "" };
  const r = await technas(["invoke", "documents", "--callback", "{\"lien\": \"L\"}", "--data", "{\"doc\": \"a1\"}"],
    { reply: () => ({ status: 200, body: answered }), env: { TECHNAS_SECRET: SECRET, NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.seen[0].body, { event: { type: "task.callback", data: { doc: "a1" }, body: { lien: "L" }, expired: false, attempt: 1, name: "Test", from: "22890000000" } });
  assert.ok(r.out.includes("callback waits 1 min · {\"doc\":\"a1\"}\na return address asked during a try is not kept: nothing comes back"), r.out);
});

test("chat plays the call of the server, and the expiry; the link is never shown", async () => {
  const root = folder({ "bot.mjs": CALLBACK_BOT });
  const r = await technas(["chat", root], { outTty: true, keys: ["/callback\r", "doc\r", "/callback {\"lien\": \"L\"}\r", "doc\r", "/callback\r", "doc\r", "/callback {nope\r", "\u0003"],
    env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  const shown = r.out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, ""));
  for (const line of ["A return address (ctx.callback) is on example.com: /callback BODY_JSON plays the call of your server, /callback alone its expiry.",
    "  │ no return address is waiting: ctx.callback(…) asks one", "  │ callback waits 10 min at https://example.com/technas/callbacks/***  (/callback BODY_JSON plays the call, /callback its expiry)",
    "Callback · {\"lien\":\"L\"} · data {\"doc\":\"a1\"}", "Bot › Document a1 : L", "Callback · expired: nobody called · data {\"doc\":\"a1\"}", "Bot › Cela n'a pas abouti."]) {
    assert.ok(shown.includes(line), `${line}\n${shown.join("\n")}`);
  }
  assert.ok(r.out.includes("/callback is followed by the body your server sends, as JSON"), r.out);
  assert.ok(!/callbacks\/[A-Za-z0-9_-]{43}/.test(r.out), "the link is never shown");
});

// ---- The guide, the types, the model, the docs ---------------------------------------------------------

test("the guide tells the callback as it is", () => {
  for (const name of ["run", "invoke"]) {
    const command = GUIDE.commands.find((c) => c.name === name);
    assert.ok(command.options.some((o) => o.flags[0] === "--callback" && o.takes_value) && command.options.some((o) => o.flags[0] === "--expired" && !o.takes_value), name);
    assert.ok(command.examples.some((e) => e.includes("--callback '{\"ok\": true}'")), name);
  }
  const members = (name) => GUIDE.classes.find((c) => c.name === name).members.map((m) => m.name);
  assert.ok(members("Bot").includes("onCallback") && members("Bot").includes("testCallback") && members("Context").includes("callback"));
  assert.deepEqual(members("CallbackTurn"), ["reply", "say", "sent", "state", "profile", "later", "callbacks", "cancelled", "cancelledAll"]);
  assert.ok(["key", "signed", "secret"].every((name) => members("Callback").includes(name)) && !members("Callback").includes("token"));
  assert.ok(members("CallbackResult").includes("key") && members("CallbackResult").includes("retry") && members("Context").includes("cancel"));
  assert.ok(members("CallbackResult").includes("onCall") && members("CallbackResult").includes("callId"));
  const limit = (name) => GUIDE.limits.find((one) => one.name === name).value;
  assert.deepEqual(["callback_expires", "callback_data", "callback_body", "callback_per_reply", "callback_per_person", "callback_per_account"].map(limit),
    [[30, 86400], 4096, 16, 2, 3, 20]);
  const wire = GUIDE.wire.events.find((one) => one.event.type === "task.callback");
  assert.deepEqual(wire.answer.retours, [{ id: "hUE_…", expire_s: 3600, data: { job: "a1" }, cle: "document", signe: false }]);
  assert.deepEqual([wire.event.key, wire.event.retry, wire.event.callbacks[0].secret], ["document", 0, "…"]);
  const said = [GUIDE.media.callback.summary, ...GUIDE.media.callback.honest].join(" ");
  for (const word of ["ctx.callback({ expires: 3600", "no other header", "Keep job.url like a secret", "16 KB", "202", "401", "404", "413", "429", "503",
    "ONE call", "result.expired", "never show the secret", "X-Technas-Signature", "callbackSignature(job.secret, body)", "ctx.cancel(key)", "result.retry",
    "Choose ctx.later when your server cannot call back", "result.onCall"]) assert.ok(said.includes(word), word);
  assert.ok(!/token|Bearer/.test(JSON.stringify(GUIDE.media.callback)) && !/token|Bearer/.test(JSON.stringify(wire)));
  assert.ok(!said.includes("switched off") && !GUIDE.media.later.honest.join(" ").includes("switched off"));
  assert.ok(!JSON.stringify(GUIDE).includes("witched off"));
  const text = guideText().replace(/\n\s+/g, " ");
  for (const word of ["A server that calls back: ctx.callback and bot.onCallback", "bot.onCallback(", "--callback BODY_JSON", "/callback BODY_JSON"]) {
    assert.ok(text.includes(word), word);
  }
});

test("the types declare what the code exports", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["export declare class Callback", "export declare class CallbackResult", "export declare class CallbackTurn", "callbackBodyBytes: number;",
    "callback(request?: { expires?: number; data?: unknown; key?: string; signed?: boolean }): Callback;", "cancel(...keys: string[]): void;",
    "export declare function callbackSignature(secret: string, body: string | Uint8Array): Promise<string>;",
    "export declare const CALLBACK_SIGNATURE_HEADER: \"X-Technas-Signature\";", "readonly retry: number;", "onCallback(handler: CallbackHandler): this;",
    "testCallback(body?: unknown, options?: TestCallbackOptions): Promise<CallbackTurn>;", "readonly callbacks: readonly Callback[];",
    "export declare const LOCAL_CALLBACK_URL"]) assert.ok(types.includes(word), word);
  const functions = read("src/functions.d.ts");
  for (const word of ["export declare const CALLBACK_EVENT: \"task.callback\";", "export interface CallbackEvent", "export declare function callbackEvent("]) {
    assert.ok(functions.includes(word), word);
  }
});

test("the model of init --more: a partner that calls back, or never does; ctx.later is open", () => {
  const model = read("src/templates/node-more/bot.mjs");
  for (const word of ["// ---- A server that calls back: a document made by a partner", "bot.onCallback((result, ctx) => {",
    "const job = ctx.callback({ expires: 3600, data: { modele: \"attestation\" }, key: Job.Document });", "if (result.expired || typeof link !== \"string\") {", "if (!result.canReply) {",
    "ctx.state[Kept.Document] = link;", "Choose ctx.later (above)", "Choose ctx.callback", "callback_url: job.url", "https://api.example.com/documents",
    "technas run . --message \"document\"", "result.onCall", "DOCUMENT_NAME"]) assert.ok(model.includes(word), word);
  assert.ok(!model.includes("switched off") && !model.includes("remove bot.onCallback") && !model.includes("job.token"));
  assert.ok(!model.includes("remove bot.onDue"));
  const tests = read("src/templates/node-more/bot.test.mjs");
  for (const word of ["bot.testCallback(", "expired: true", "canReply: false", "started.callbacks", "\"task.callback\""]) assert.ok(tests.includes(word), word);
  for (const text of [model, tests]) {
    assert.deepEqual(["—", "AWS", "Lambda", "Amazon", "Claude", "Anthropic"].filter((word) => text.includes(word)), []);
    for (const word of [/\btap\b/i, /\bclick/i, /\btouche\b/i, /\bclique/i]) assert.ok(!word.test(text), String(word));
  }
});

test("the docs tell the callback", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["ctx.callback(", "bot.onCallback(", "testCallback(", "--callback", "X-Technas-Signature", "signed: true", "callbackSignature(",
      "ctx.cancel(", ".retry", "202", "401", "404", "413", "429", "CallbackResult"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    for (const word of ["job.token", "Bearer <", "callback_token"]) assert.ok(!text.includes(word), `${name}: ${word}`);
    assert.deepEqual(["—", "AWS", "Lambda", "Amazon", "Claude", "Anthropic"].filter((word) => text.includes(word)), [], name);
  }
});
