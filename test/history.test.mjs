// `ctx.history` (0.63.0): the conversation of one person with the bot, as objects, walled, a sliding window; and
// what `ctx.db.cache` gained with it: a lock only its owner releases, a counter whose life starts again, a scope.
// The same cases as the Python package (tests/test_history.py, tests/test_cache.py).
import assert from "node:assert/strict";
import { test } from "node:test";

import { Bot, Reply } from "../src/bot.mjs";
import {
  Author, Cache, DatabaseNotAvailable, DocumentTooLarge, Entry, HISTORY_KEEP_MAX, HISTORY_TEXT_MAX, HISTORY_TURNS_PER_CALL,
  History, Lock, MemoryDatabase, NoConversation, QueryError, databaseFromContext,
} from "../src/db.mjs";

const AWA = "22890000001";
const KOSSI = "22890000002";
const said = (entries) => entries.map((entry) => [entry.author, entry.text]);

function historyBot() {
  const bot = new Bot("essai_historique");
  bot.onMessage(async (message, ctx) => {
    const before = await ctx.history.read();
    const answer = (await ctx.history.isEmpty()) ? "Enchanté" : `Tu m'as déjà dit : ${before.at(-2).text}`;
    await ctx.history.add(Entry.user(message.text), Entry.assistant(answer));
    return Reply.text(answer);
  });
  return bot;
}

test("history: a bot reads what the person told it, never what another person said", async () => {
  const bot = historyBot();
  assert.deepEqual((await bot.testMessage("Je veux un master", { sender: AWA })).reply.texts, ["Enchanté"]);
  assert.deepEqual((await bot.testMessage("Bonjour", { sender: KOSSI })).reply.texts, ["Enchanté"]);
  assert.deepEqual((await bot.testMessage("Et la licence ?", { sender: AWA })).reply.texts, ["Tu m'as déjà dit : Je veux un master"]);
  const thread = await bot.testDb.historyOf(AWA).read();
  assert.deepEqual(said(thread), [["user", "Je veux un master"], ["assistant", "Enchanté"], ["user", "Et la licence ?"],
    ["assistant", "Tu m'as déjà dit : Je veux un master"]]);
  assert.equal(thread[0].author, Author.USER);
  assert.ok(thread.every((entry) => entry.at instanceof Date));
  assert.equal((await bot.testDb.historyOf(KOSSI).read()).length, 2);
});

test("history: the last ones, the last of an author, replace, clear", async () => {
  const h = new MemoryDatabase().historyOf(AWA);
  assert.equal(await h.isEmpty(), true);
  assert.equal(await h.last(), null);
  assert.equal(await h.add(Entry.user("a"), Entry.assistant("b")), 2);
  assert.equal(await h.add(Entry.user("c")), 3);
  assert.deepEqual(said(await h.read({ limit: 2 })), [["assistant", "b"], ["user", "c"]]);
  assert.equal((await h.last()).text, "c");
  assert.equal((await h.last(Author.ASSISTANT)).text, "b");
  assert.equal(await h.replace([Entry.assistant("résumé")]), 1);
  assert.deepEqual(said(await h.read()), [["assistant", "résumé"]]);
  assert.equal(await h.clear(), true);
  assert.equal(await h.clear(), false);
  assert.equal(await h.add(), 0);
  assert.equal(await h.isEmpty(), true);
});

test("history: a sliding window that expires", async () => {
  const db = new MemoryDatabase();
  const h = db.historyOf(AWA);
  db.now = 1000;
  for (let n = 0; n < 5; n += 1) await h.add(Entry.user(`m${n}`), { keep: 3, ttl: 60 });
  assert.deepEqual((await h.read()).map((entry) => entry.text), ["m2", "m3", "m4"]);
  db.now = 1059;
  await h.add(Entry.assistant("là"), { keep: 3, ttl: 60 });               // a write pushes the end back
  db.now = 1118;
  assert.equal((await h.read()).length, 3);
  db.now = 1120;
  assert.equal(await h.isEmpty(), true);
  await h.add(Entry.user("x"));                                            // by default: 7 days, 50 kept
  db.now = 1120 + 7 * 86_400 - 1;
  assert.equal((await h.read()).length, 1);
  db.now += 2;
  assert.equal(await h.isEmpty(), true);
  for (let n = 0; n < 60; n += 1) await h.add(Entry.user(String(n)));
  const kept = await h.read();
  assert.equal(kept.length, 50);
  assert.equal(kept[0].text, "10");
});

test("history: the bounds refuse before anything leaves", async () => {
  const h = new MemoryDatabase().historyOf(AWA);
  assert.throws(() => Entry.user("x".repeat(HISTORY_TEXT_MAX + 1)), DocumentTooLarge);
  assert.ok(Entry.assistant("x".repeat(HISTORY_TEXT_MAX)));
  assert.throws(() => new Entry("system", "x"), QueryError);
  assert.throws(() => Entry.user(3), QueryError);
  await assert.rejects(h.add({ role: "user", text: "x" }), QueryError);           // never a plain object
  await assert.rejects(h.add(...Array(HISTORY_TURNS_PER_CALL + 1).fill(Entry.user("x"))), QueryError);
  for (const refused of [0, HISTORY_KEEP_MAX + 1, true, "3", 1.5]) {
    await assert.rejects(h.add(Entry.user("x"), { keep: refused }), QueryError);
    await assert.rejects(h.read({ limit: refused }), QueryError);
  }
  await assert.rejects(h.add(Entry.user("x"), { ttl: 31 * 86_400 }), QueryError);
  await assert.rejects(h.add(Entry.user("x"), { garde: 3 }), QueryError);
  await assert.rejects(h.replace(Entry.user("x")), QueryError);
  await assert.rejects(h.last("system"), QueryError);
  assert.equal(await h.isEmpty(), true);
});

test("history: a turn nobody wrote has none", async () => {
  await assert.rejects(new MemoryDatabase().history.read(), NoConversation);
  await assert.rejects(new MemoryDatabase().historyOf("schedule").add(Entry.user("x")), NoConversation);
});

test("history: what leaves for Technas and what comes back", async () => {
  const seen = [];
  const h = new History(async (demand) => {
    seen.push(demand);
    return demand.op === "read" ? { turns: [{ role: "user", text: "Bonjour", at: 1_700_000_000 }] } : { count: 2, deleted: true };
  });
  assert.equal(await h.add(Entry.user("a"), Entry.assistant("b"), { keep: 20, ttl: 172_800 }), 2);
  assert.deepEqual(seen.at(-1), { op: "append", turns: [{ role: "user", text: "a" }, { role: "assistant", text: "b" }], keep: 20, ttl_s: 172_800 });
  await h.add(Entry.user("a"));
  assert.deepEqual(seen.at(-1), { op: "append", turns: [{ role: "user", text: "a" }] });      // the defaults are those of Technas
  const read = await h.read({ limit: 5 });
  assert.deepEqual(seen.at(-1), { op: "read", limit: 5 });
  assert.deepEqual(said(read), [["user", "Bonjour"]]);
  assert.equal(read[0].at.getTime(), 1_700_000_000_000);
  await h.replace([Entry.assistant("r")]);
  assert.deepEqual(seen.at(-1), { op: "replace", turns: [{ role: "assistant", text: "r" }] });
  assert.equal(await h.clear(), true);
  assert.deepEqual(seen.at(-1), { op: "clear" });
});

test("history: without it in the turn, the error says why", async () => {
  const db = databaseFromContext({ url: "https://x/fonctions/documents", jeton: "j" });
  assert.ok(db.history instanceof History);
  await assert.rejects(db.history.read(), DatabaseNotAvailable);
  const open = databaseFromContext({ url: "https://x/fonctions/documents", jeton: "j", historique: "https://x/fonctions/historique" });
  assert.notEqual(open.history._transport, null);
  assert.equal(open.cache._transport, null);
});

test("history: clearing the database of the tests clears the histories", async () => {
  const db = new MemoryDatabase();
  await db.historyOf(AWA).add(Entry.user("x"));
  db.clear();
  assert.equal(await db.historyOf(AWA).isEmpty(), true);
});

test("cache: a lock is an object only its owner releases", async () => {
  const db = new MemoryDatabase();
  db.now = 5000;
  const c = db.cache;
  const a = await c.acquire("fiche", { ttl: 15 });
  let b = await c.acquire("fiche", { ttl: 15 });
  assert.ok(a instanceof Lock && a.acquired && !b.acquired && a.token !== b.token);
  assert.equal(await b.release(), false);
  assert.equal((await c.acquire("fiche")).acquired, false);            // who does not hold it releases nothing
  db.now = 5016;                                                       // a ran past its ttl: b takes it
  b = await c.acquire("fiche", { ttl: 15 });
  assert.equal(b.acquired, true);
  assert.equal(await a.release(), false);
  assert.equal((await c.acquire("fiche")).acquired, false);            // a did NOT free the lock of b
  assert.equal(await b.release(), true);
  assert.equal(await b.release(), false);
  assert.equal(await c.withLock("fiche", async (lock) => {
    assert.equal(lock.acquired, true);
    assert.equal(await c.withLock("fiche", () => "second", { busy: "occupé" }), "occupé");
    return "fait";
  }), "fait");
  assert.equal(await (await c.acquire("fiche")).release(), true);      // released at the end of the work
  await c.withLock("envoi", (lock) => { lock.keep(); }, { ttl: 120 }); // a message sent: held until its ttl
  assert.equal((await c.acquire("envoi")).acquired, false);
  db.now += 121;
  assert.equal((await c.acquire("envoi")).acquired, true);
  await assert.rejects(c.withLock("casse", () => { throw new Error("le travail a échoué"); }), /échoué/);
  assert.equal((await c.acquire("casse")).acquired, true);             // released when the work throws
  assert.equal(await c.unlock("casse"), true);
  assert.equal(await c.lock("casse"), true);                            // the lock by its name works as before
  assert.equal(await c.lock("casse"), false);
  await assert.rejects(c.withLock("k", "pas une fonction"), QueryError);
});

test("cache: a counter can start its life again", async () => {
  const db = new MemoryDatabase();
  const c = db.cache;
  db.now = 1000;
  assert.equal(await c.incr("echanges", 1, { ttl: 60, renew: true }), 1);
  db.now = 1050;
  assert.equal(await c.incr("echanges", 1, { ttl: 60, renew: true }), 2);
  db.now = 1100;
  assert.equal(await c.incr("echanges", 1, { ttl: 60 }), 3);            // still there: its life had started again
  db.now = 1150;
  assert.equal(await c.incr("echanges", 1, { ttl: 60 }), 1);            // without renew it does not
  await assert.rejects(c.incr("echanges", 1, { renew: "oui" }), QueryError);
});

test("cache: a scope puts every key under a prefix", async () => {
  const c = new MemoryDatabase().cache;
  const awa = c.scoped("p:awa:");
  const kossi = c.scoped("p:kossi:");
  await awa.set("etape", 2);
  assert.equal(await awa.get("etape"), 2);
  assert.equal(await kossi.get("etape"), null);
  assert.equal(await c.get("p:awa:etape"), 2);
  assert.equal(await awa.scoped("cv:").incr("n"), 1);
  assert.equal(await c.get("p:awa:cv:n"), 1);
  assert.equal((await awa.acquire("v")).acquired, true);
  assert.equal(await c.lock("p:awa:v"), false);
  assert.equal(await kossi.lock("v"), true);
  assert.throws(() => c.scoped(""), QueryError);
  await assert.rejects(c.scoped("x".repeat(150)).get("y".repeat(51)), QueryError);   // 200 characters, the scope included
});

test("cache: what the lock and the counter send", async () => {
  const seen = [];
  const c = new Cache(async (demand) => {
    seen.push(demand);
    return { acquired: true, deleted: true, value: 1 };
  });
  assert.equal(await c.lock("k", { ttl: 5 }), true);
  assert.deepEqual(seen.at(-1), { op: "lock", key: "k", ttl_s: 5 });    // as before
  const lock = await c.acquire("k", { ttl: 5 });
  assert.deepEqual(seen.at(-1), { op: "lock", key: "k", ttl_s: 5, token: lock.token });
  assert.equal(lock.token.length, 16);
  await lock.release();
  assert.deepEqual(seen.at(-1), { op: "unlock", key: "k", token: lock.token });
  await c.incr("n", 1, { ttl: 60, renew: true });
  assert.deepEqual(seen.at(-1), { op: "incr", key: "n", by: 1, ttl_s: 60, renew: true });
  await c.incr("n");
  assert.deepEqual(seen.at(-1), { op: "incr", key: "n", by: 1 });        // without renew, nothing more than before
});
