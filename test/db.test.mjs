// `ctx.db` (`technas/db`): the documents, the cache, the SQL tables and the graph of a bot, kept by Technas.
//
// Technas puts in the envelope of each run an address and a token for THIS bot and THIS turn; `ctx.db` calls it, the
// token in a header, never in the address. The developer writes objects (Where, Gte, Desc, Set…), never operator
// strings. On this machine, `bot.testDb` is a database in memory with the same rules. No test reaches a real network:
// the hosted path talks to a server on 127.0.0.1. The same cases as the Python package (tests/test_db.py,
// test_cache.py, test_sql.py, test_graph.py).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, Context, Reply } from "../src/bot.mjs";
import {
  Asc, Cache, Collection, Database, DatabaseError, DatabaseNotAvailable, DatabaseUnavailable, Desc, Document, DocumentTooLarge, Exists, Graph, Gt, Gte, In, Inc,
  LimitReached, Lt, Lte, MAX_COLLECTIONS, MAX_DOCUMENT_BYTES, MemoryDatabase, Ne, Node, NotIn, Or, Path, Push, QueryError, QuotaExceeded, Rows, Set as SetFields, Sql,
  Transaction, Unset, Where, databaseFromContext,
} from "../src/db.mjs";
import { pack } from "../src/functions.js";
import { unzip } from "./helpers.mjs";

const REPO = new URL("../", import.meta.url);
const SQLITE = await MemoryDatabase.sqlAvailable();
// Node 18 has no SQLite: the SQL of the tests is then not played (the client itself is, against a fake Technas).
const sqlite = { skip: SQLITE ? false : "the SQL of the tests runs on node:sqlite (Node 22.13 and later)" };

class Session {
  student = "";
  kind = "";
  score = 0;
  questions = [];

  constructor(student = "", kind = "", score = 0, questions = []) {
    Object.assign(this, { student, kind, score, questions });
  }
}

function sessionsBot() {
  const bot = new Bot("dodokpo");
  bot.onMessage(async (message, ctx) => {
    const sessions = ctx.db.collection("sessions");
    if (message.text === "oublie") return Reply.text(`${await ctx.db.forgetPerson()} effacée(s)`);
    if (/^\d+$/.test(message.text)) await sessions.insert(new Session(message.sender, "test", Number(message.text), ["q1", "q2"]), { ttlDays: 7 });
    const mine = await sessions.find(new Where({ student: message.sender }), { sort: new Desc("created_at") });
    return Reply.text(mine.map((doc) => doc.get("score")).join(", ") || "aucune");
  });
  return bot;
}

const scores = (found) => found.map((doc) => doc.get("score"));
const refused = (Kind, code) => (error) => error instanceof Kind && error instanceof DatabaseError && (code === undefined || error.code === code);

// ── on this machine ──────────────────────────────────────────────────────────

test("the turns played here share one database in memory", async () => {
  const bot = sessionsBot();
  assert.deepEqual((await bot.testMessage("12")).reply.texts, ["12"]);
  assert.deepEqual((await bot.testMessage("15")).reply.texts, ["15, 12"]);
  assert.deepEqual((await bot.testMessage("9", { sender: "22890000002" })).reply.texts, ["9"]);
  assert.ok(bot.testDb instanceof MemoryDatabase && bot.testDb === bot.testDb);
  assert.equal(await bot.testDb.collection("sessions").count(), 3);
  assert.deepEqual((await bot.testMessage("oublie")).reply.texts, ["2 effacée(s)"]);          // this person only
  assert.equal(await bot.testDb.collection("sessions").count(), 1);
  bot.testDb.clear();
  assert.deepEqual(await bot.testDb.collections(), {});
});

test("every kind of turn played here reads the same database, as its person", async () => {
  const bot = new Bot("tours");
  const keep = (what) => async (_, ctx) => { await ctx.db.collection("seen").insert({ what }); };
  bot.onMessage(async (message, ctx) => { await keep("message")(message, ctx); return "ok"; });
  bot.onDue(keep("due"));
  bot.onCallback(keep("callback"));
  bot.tool("note", { description: "Keeps a note.", params: {} }, async (_, ctx) => { await ctx.db.collection("seen").insert({ what: "tool" }); return { ok: true }; });
  bot.onCallSpeech(async (turn, ctx) => { await ctx.db.collection("seen").insert({ what: "call" }); return "Bien noté."; });
  await bot.testMessage("a", { sender: "22890000007" });
  await bot.testDue({}, { sender: "22890000007" });
  await bot.testCallback({ ok: true }, { sender: "22890000007" });
  await bot.testTool("note", {}, { sender: "22890000007" });
  await bot.testCallSpeech("allo", { sender: "22890000007" });
  await bot.testMessage("b", { sender: "22890000008" });
  const seen = bot.testDb.collection("seen");
  assert.deepEqual((await seen.find()).map((doc) => doc.get("what")), ["message", "due", "callback", "tool", "call", "message"]);
  // The view of one person forgets what that person left, through whichever turn.
  assert.equal(await bot.testDb._for("22890000007").forgetPerson(), 5);
  assert.equal(await seen.count(), 1);
  await assert.rejects(bot.testDb.forgetPerson(), refused(QueryError));      // the database of the tests itself has no person
});

test("a bot that does not use the database answers the same wire", async () => {
  const bot = new Bot("echo");
  bot.onMessage(() => Reply.text("ok"));
  const event = { type: "whatsapp.message", text: "x", from: "22890000001", state: {} };
  const plain = { function: "echo", version: 1, secrets: {}, deadline: 9e12 };
  const raw = Object.defineProperty({ ...plain }, "documents", { value: { url: "https://bot.technas.fr/fonctions/documents", jeton: "a.b" }, enumerable: false });
  assert.deepEqual(await bot.handle(event, raw), await bot.handle(event, plain));
});

test("insert, find, get, count, update, delete", async () => {
  const db = new MemoryDatabase();
  const sessions = db.collection("sessions");
  assert.ok(sessions instanceof Collection && sessions.name === "sessions" && db.document === db);
  const first = await sessions.insert({ student: "a", score: 12, level: { name: "A2" } });
  assert.ok(first instanceof Document && first.id && first.get("score") === 12 && first.expiresAt === null && first.createdAt instanceof Date);
  const timed = await sessions.insert(new Session("a", "exam", 15), { ttlDays: 7 });
  assert.equal(Math.round((timed.expiresAt - timed.createdAt) / 86_400_000), 7);
  await sessions.insert({ student: "b", score: 9 });
  assert.deepEqual(scores(await sessions.find(new Where({ score: new Gte(10) }), { sort: new Desc("score") })), [15, 12]);
  assert.deepEqual(scores(await sessions.find(null, { sort: new Asc("score"), limit: 2, skip: 1 })), [12, 15]);
  assert.deepEqual(scores(await sessions.find()), [12, 15, 9]);                               // the order they were kept
  assert.deepEqual(scores(await sessions.find(null, { sort: new Desc("created_at") })), [9, 15, 12]);
  assert.deepEqual((await sessions.get(first.id)).data, first.data);
  assert.equal(await sessions.get("nope"), null);
  assert.equal((await sessions.find(new Where({ level__name: "A2" })))[0].id, first.id);
  assert.equal((await sessions.find(Where.field("level.name", "A2")))[0].id, first.id);
  assert.equal(await sessions.count(new Or(new Where({ score: new Lt(10) }), new Where({ kind: "exam" }))), 2);
  assert.equal(await sessions.count(new Where({ kind: new Exists(false) })), 2);
  assert.equal(await sessions.count(new Where({ kind: new In("exam", "x") })), 1);
  assert.equal(await sessions.count(new Where({ student: new Ne("a") })), 1);
  assert.equal(await sessions.count(new Where({ student: new NotIn(["a"]) })), 1);
  assert.equal(await sessions.count(new Where({ score: new Gt(100) })), 0);
  assert.equal(await sessions.count(new Where({ score: new Lte(12), student: "a" })), 1);
  assert.equal(await sessions.count(new Where({ questions: "q1" })), 0);
  assert.equal(await sessions.update(new Where({ id: first.id }), new SetFields({ reviewed: true }), new Inc({ score: 1 }), new Push({ notes: "revu" }), new Unset("level")), 1);
  assert.deepEqual((await sessions.get(first.id)).data, { student: "a", score: 13, reviewed: true, notes: ["revu"] });
  const best = await sessions.first(new Where({ student: "a" }), { sort: new Desc("score") });
  assert.deepEqual(best.to(Session), new Session("a", "exam", 15));
  assert.ok(best.to(Session) instanceof Session && best.has("kind") && !best.has("id") && best.get("nope", "rien") === "rien");
  assert.deepEqual(await db.collections(), { sessions: 3 });
  assert.equal(await sessions.delete(new Where({ student: "b" })), 1);
  assert.equal(await sessions.delete(new Where()), 2);
  await sessions.insert({ a: 1 });
  assert.equal(await sessions.drop(), 1);
  assert.equal(await sessions.first(), null);
});

test("what a document gives back is a copy: changing it changes nothing kept", async () => {
  const sessions = new MemoryDatabase().collection("sessions");
  const given = { tags: ["a"] };
  const doc = await sessions.insert(given);
  given.tags.push("b");
  doc.data.tags.push("c");
  doc.get("tags").push("d");
  assert.deepEqual((await sessions.get(doc.id)).data, { tags: ["a"] });
  assert.deepEqual(doc.keys(), ["tags"]);
  assert.ok(inspect(doc).startsWith("Document(id=") && JSON.parse(JSON.stringify(doc)).id === doc.id);
});

test("a document past its lifetime is gone", async () => {
  const db = new MemoryDatabase();
  db.now = 1_000_000;
  const sessions = db.collection("sessions");
  await sessions.insert({ a: 1 }, { ttlDays: 7 });
  await sessions.insert({ a: 2 });
  db.now += 8 * 86400;
  assert.deepEqual((await sessions.find()).map((doc) => doc.get("a")), [2]);
  assert.throws(() => { db.now = "tomorrow"; }, refused(QueryError));
});

const MISTAKES = {
  "a document that names id": (c) => c.insert({ id: "x" }),
  "a key that starts with $": (c) => c.insert({ $set: 1 }),
  "a key with a dot": (c) => c.insert({ "a.b": 1 }),
  "a text as a document": (c) => c.insert("text"),
  "an array as a document": (c) => c.insert([{ a: 1 }]),
  "a function in a document": (c) => c.insert({ a: () => 1 }),
  "a condition in a document": (c) => c.insert({ a: new Gte(1) }),
  "a number JSON cannot write": (c) => c.insert({ a: Infinity }),
  "ttlDays: 0": (c) => c.insert({ a: 1 }, { ttlDays: 0 }),
  "ttlDays: true": (c) => c.insert({ a: 1 }, { ttlDays: true }),
  "an option that does not exist": (c) => c.insert({ a: 1 }, { ttl_days: 7 }),
  "an object of operators": (c) => c.find({ score: { $gt: 1 } }),            // objects only
  "operators inside a Where": (c) => c.find(new Where({ score: { $gt: 1 } })),
  "limit: 101": (c) => c.find(null, { limit: 101 }),
  "skip: -1": (c) => c.find(null, { skip: -1 }),
  "an update written as operators": (c) => c.update(new Where(), { $set: { a: 1 } }),
  "an update without a change": (c) => c.update(new Where()),
  "an update without a Where": (c) => c.update(null, new SetFields({ a: 1 })),
  "a delete without a Where": (c) => c.delete(null),
  "a sort written as a text": (c) => c.find(null, { sort: "score" }),
  "four sort keys": (c) => c.find(null, { sort: [new Asc("a"), new Asc("b"), new Asc("c"), new Asc("d")] }),
  "the id in a Set": () => new SetFields({ id: 1 }),
  "an Inc that is not a number": () => new Inc({ a: "1" }),
  "a Set without a field": () => new SetFields({}),
  "a field name with a space": () => new Where({ "a b": 1 }),
  "101 values in an In": () => new In(...Array.from({ length: 101 }, (_, i) => i)),
  "an Or of something else": () => new Or({ a: 1 }),
  "an Exists that is not a boolean": () => new Exists("yes"),
  "a get that is not an id": (c) => c.get(12),
};

for (const [name, mistake] of Object.entries(MISTAKES)) {
  test(`a mistake is refused here before any call: ${name}`, async () => {
    const calls = [];
    const db = new MemoryDatabase();
    db._transport = async (demand) => { calls.push(demand); return {}; };
    await assert.rejects(async () => mistake(db.collection("x")), (error) => refused(QueryError, "invalid_request")(error) && error.name === "QueryError");
    assert.deepEqual(calls, []);
  });
}

test("a collection name is checked", () => {
  for (const name of ["Sessions", "1x", "a".repeat(41), "", "a-b", null, undefined, 12]) {
    assert.throws(() => new MemoryDatabase().collection(name), refused(QueryError), String(name));
  }
  assert.equal(new MemoryDatabase().collection(`a${"b".repeat(39)}`).name.length, 40);
});

test("the limits of Technas hold in memory", async () => {
  const db = new MemoryDatabase();
  await assert.rejects(db.collection("x").insert({ t: "a".repeat(MAX_DOCUMENT_BYTES) }), refused(DocumentTooLarge, "document_too_large"));
  assert.deepEqual(await db.collections(), {});
  for (let i = 0; i < MAX_COLLECTIONS; i++) await db.collection(`c${i}`).insert({});
  await assert.rejects(db.collection("one_too_many").insert({}), refused(LimitReached, "limit_reached"));
  await db.collection("c0").insert({ again: true });                     // a collection that exists still takes documents
  const big = await db.collection("c1").insert({ t: "a".repeat(MAX_DOCUMENT_BYTES - 50) });
  await assert.rejects(db.collection("c1").update(new Where({ id: big.id }), new Push({ more: "b".repeat(100) })), refused(DocumentTooLarge));
  assert.equal((await db.collection("c1").get(big.id)).has("more"), false);
  // 100 documents changed at most by one update, and every change is checked before any is written.
  const many = db.collection("c2");
  for (let i = 0; i < 101; i++) await many.insert({ n: i });
  await assert.rejects(many.update(new Where(), new SetFields({ seen: true })), refused(QueryError));
  assert.equal(await many.count(new Where({ seen: true })), 0);
  await assert.rejects(many.update(new Where({ n: new Lt(3) }), new Inc({ n: 1 }), new Push({ n: 1 })), refused(QueryError));
  assert.deepEqual((await many.find(new Where({ n: new Exists() }), { limit: 3 })).map((doc) => doc.get("n")), [0, 1, 2]);
});

// ── hosted: the call to Technas ──────────────────────────────────────────────

async function withHub(answer, play) {
  const seen = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      seen.push({ path: request.url, method: request.method, headers: request.headers, raw: body, body: JSON.parse(body || "{}") });
      const [status, said] = typeof answer === "function" ? answer(seen[seen.length - 1]) : answer;
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(typeof said === "string" ? said : JSON.stringify(said));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await play(`http://127.0.0.1:${server.address().port}/fonctions`, seen);
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
}

// What the launcher gives the handler: `documents` is there, and not enumerable.
const hosted = (url, more = {}) => Object.defineProperty({ function: "dodokpo", version: 1, secrets: {}, deadline: Date.now() + 5000 }, "documents",
  { value: { url: `${url}/documents`, jeton: "charge.signature", ...more }, enumerable: false });
const dbOf = (url, more) => new Context(hosted(url, more), {}).db;

test("hosted: each call goes to Technas with the token in a header", async () => {
  const answer = [200, { documents: [{ id: "65a", created: "2026-12-17T10:00:00Z", expires: null, document: { score: 15 } }] }];
  await withHub(answer, async (url, seen) => {
    const found = await dbOf(url).collection("sessions").find(new Where({ student: "22890000001", score: new Gte(10) }), { sort: new Desc("created_at"), limit: 5 });
    assert.ok(found[0].get("score") === 15 && found[0].createdAt.getUTCFullYear() === 2026 && found[0].expiresAt === null && found[0].id === "65a");
    const call = seen[0];
    assert.ok(call.path === "/fonctions/documents" && call.method === "POST" && !call.path.includes("signature"));
    assert.equal(call.headers.authorization, "Bearer charge.signature");
    assert.deepEqual([call.headers["content-type"], call.headers.accept, call.headers["user-agent"]], ["application/json", "application/json", "technas-node"]);
    // The bytes of the Python package: the same keys in the same order, no space.
    assert.equal(call.raw, '{"op":"find","collection":"sessions","limit":5,"skip":0,"filter":{"student":"22890000001","score":{"$gte":10}},"sort":[["id",-1]]}');
  });
});

test("hosted: every operation writes the wire of the Python package", async () => {
  const said = { id: "1", document: { a: 1 }, documents: [], count: 2, modified: 1, deleted: 3, collections: [{ name: "sessions", count: 12 }] };
  await withHub([200, said], async (url, seen) => {
    const db = dbOf(url);
    const sessions = db.collection("sessions");
    assert.equal((await sessions.insert({ student: "a", at: new Date("2026-12-17T10:00:00Z"), tags: new Map([["x", 1]]), skipped: undefined }, { ttlDays: 7 })).id, "1");
    await sessions.insert({ a: 1 });
    await sessions.get("65a");
    await sessions.find();
    assert.equal(await sessions.count(), 2);
    assert.equal(await sessions.update(new Or(new Where({ a: new In("x", "y") }), new Where({ b: new Exists() })), new SetFields({ level__name: "B2" }), new SetFields({ seen: true }), new Unset("draft"), new Inc({ tries: -1 })), 1);
    assert.equal(await sessions.delete(new Where()), 3);
    assert.equal(await sessions.drop(), 3);
    assert.deepEqual(await db.collections(), { sessions: 12 });
    assert.equal(await db.forgetPerson(), 3);
    assert.deepEqual(seen.map((call) => call.raw), [
      '{"op":"insert","collection":"sessions","document":{"student":"a","at":"2026-12-17T10:00:00.000Z","tags":{"x":1}},"ttl_days":7}',
      '{"op":"insert","collection":"sessions","document":{"a":1}}',
      '{"op":"get","collection":"sessions","id":"65a"}',
      '{"op":"find","collection":"sessions","limit":20,"skip":0}',
      '{"op":"count","collection":"sessions","filter":{}}',
      '{"op":"update","collection":"sessions","filter":{"$or":[{"a":{"$in":["x","y"]}},{"b":{"$exists":true}}]},"update":{"$set":{"level.name":"B2","seen":true},"$unset":{"draft":""},"$inc":{"tries":-1}}}',
      '{"op":"delete","collection":"sessions","filter":{}}',
      '{"op":"drop","collection":"sessions"}',
      '{"op":"collections"}',
      '{"op":"forget_person"}',
    ]);
    assert.ok(seen.every((call) => call.path === "/fonctions/documents"));
  });
});

test("hosted: a handler reaches Technas through ctx.db, whatever the launcher hid", async () => {
  const bot = new Bot("dodokpo");
  bot.onMessage(async (message, ctx) => Reply.text(String(await ctx.db.collection("sessions").count(new Where({ student: message.sender })))));
  await withHub([200, { count: 4 }], async (url, seen) => {
    const wire = await bot.handle({ type: "whatsapp.message", text: "x", from: "22890000001", state: {} }, hosted(url));
    assert.equal(wire.actions[0].texte, "4");
    assert.deepEqual(seen[0].body, { op: "count", collection: "sessions", filter: { student: "22890000001" } });
    assert.ok(!JSON.stringify(wire).includes("signature"));
  });
});

for (const [status, code, Kind] of [[413, "document_too_large", DocumentTooLarge], [409, "limit_reached", LimitReached], [429, "quota_exceeded", QuotaExceeded],
  [422, "invalid_request", QueryError], [503, "unavailable", DatabaseUnavailable], [401, "unauthorized", DatabaseNotAvailable], [404, "not_found", DatabaseNotAvailable],
  [429, "rate_limited", LimitReached], [403, "forbidden", QueryError], [409, "conflict", QueryError], [400, "sql_error", QueryError], [504, "timeout", DatabaseUnavailable],
  [413, "too_large", DocumentTooLarge], [413, "request_too_large", DocumentTooLarge], [502, "", DatabaseUnavailable], [418, "", DatabaseError], [418, "teapot", DatabaseError]]) {
  test(`hosted: a refusal becomes a clear error (${status} ${code || "without a code"})`, async () => {
    await withHub([status, code ? { error: code, message: "la phrase de Technas" } : {}], async (url) => {
      await assert.rejects(dbOf(url).collection("sessions").count(), (error) => {
        assert.equal(error.constructor, Kind);
        assert.equal(error.message, code ? "la phrase de Technas" : `the database answered ${status}`);
        assert.equal(error.code, code || Kind.code);
        return true;
      });
    });
  });
}

test("hosted: an answer that is not JSON, and Technas out of reach, are unavailable", async () => {
  await withHub([200, "<html>"], async (url) => {
    await assert.rejects(dbOf(url).collection("x").count(), refused(DatabaseUnavailable, "unavailable"));
  });
  await withHub([500, "<html>"], async (url) => {
    await assert.rejects(dbOf(url).collection("x").count(), (error) => refused(DatabaseUnavailable)(error) && error.message === "the database answered 500");
  });
  await assert.rejects(dbOf("http://127.0.0.1:9/fonctions").collection("x").count(), (error) => refused(DatabaseUnavailable)(error) && /could not be reached/.test(error.message));
});

test("a run without access says why on first use only", async () => {
  const ctx = new Context({ function: "x", version: 1, secrets: {}, deadline: 9e12 }, {});
  assert.ok(ctx.db instanceof Database && ctx.db === ctx.db);
  const sessions = ctx.db.collection("sessions");                        // nothing is called yet
  await assert.rejects(sessions.count(), (error) => refused(DatabaseNotAvailable, "not_available")(error) && /deploy the bot again/.test(error.message));
  await assert.rejects(ctx.db.forgetPerson(), refused(DatabaseNotAvailable));
  for (const access of [null, undefined, "x", {}, { url: "https://x" }, { jeton: "j" }, { url: 1, jeton: "j" }]) {
    await assert.rejects(databaseFromContext(access).collections(), refused(DatabaseNotAvailable));
  }
  const open = new Context(hosted("https://bot.technas.fr/fonctions", { cache: "https://bot.technas.fr/fonctions/cache" }), {});
  assert.ok(!inspect(open, { depth: 6 }).includes("charge") && !inspect(open.db, { depth: 6 }).includes("charge") && !JSON.stringify(open.db).includes("charge"));
});

test("the database travels with the bot, and loads nothing of its own", async () => {
  const root = mkdtempSync(join(tmpdir(), "technas-db-"));
  writeFileSync(join(root, "bot.mjs"), 'import { Bot, Reply } from "technas/bot";\nimport { Where } from "technas/db";\nconst bot = new Bot("essai");\n'
    + 'bot.onMessage(async (message, ctx) => Reply.text(String(await ctx.db.collection("x").count(new Where()))));\nexport const handle = bot.handle;\n');
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "essai", runtime: "node", entree: "bot.mjs" }));
  const files = unzip(await pack(root, { cache: false }));
  assert.deepEqual(Object.keys(files).sort(), ["bot.mjs", "node_modules/technas/bot.mjs", "node_modules/technas/db.mjs", "node_modules/technas/files.mjs", "node_modules/technas/package.json", "technas.json"]);
  assert.ok(files["node_modules/technas/db.mjs"].equals(readFileSync(new URL("src/db.mjs", REPO))), "the very file of the SDK");
  assert.deepEqual(JSON.parse(files["node_modules/technas/package.json"]).exports, { "./bot": "./bot.mjs", "./db": "./db.mjs", "./files": "./files.mjs" });
  // With the whole SDK it travels too, under its entry.
  const whole = unzip(await pack(root, { cache: false, sdk: true }));
  assert.ok("node_modules/technas/src/db.mjs" in whole && JSON.parse(whole["node_modules/technas/package.json"]).exports["./db"].default === "./src/db.mjs");
  const source = readFileSync(new URL("src/db.mjs", REPO), "utf8");
  assert.deepEqual(source.match(/^\s*import\s[^(]/gm), null, "no static import");
  assert.ok(!/\brequire\(/.test(source) && !/\bBuffer\b|(?<!globalThis\.)\bprocess\b/.test(source), "nothing of Node when it loads");
  assert.deepEqual([...source.matchAll(/\bimport\(([^)]+)\)/g)].map(([, what]) => what), ['"node:sqlite"'], "SQLite, only for the SQL of the tests");
  const pkg = JSON.parse(readFileSync(new URL("package.json", REPO), "utf8"));
  assert.deepEqual(pkg.exports["./db"], { types: "./src/db.d.mts", default: "./src/db.mjs" });
});

test("the types name what the module exports", async () => {
  const types = readFileSync(new URL("src/db.d.mts", REPO), "utf8");
  const module = await import("../src/db.mjs");
  const untyped = Object.keys(module).filter((name) => !new RegExp(`export declare (class|const|function) ${name}\\b`).test(types));
  assert.deepEqual(untyped, []);
  const bot = readFileSync(new URL("src/bot.d.mts", REPO), "utf8");
  assert.ok(bot.includes("get db(): Database;") && bot.includes("readonly testDb: MemoryDatabase;"));
});

// ── ctx.db.cache ─────────────────────────────────────────────────────────────

function cacheBot() {
  const bot = new Bot("essai_cache");
  bot.onMessage(async (message, ctx) => {
    const n = await ctx.db.cache.incr("minute", 1, { ttl: 60 });
    if (n > 2) return Reply.text("Doucement");
    await ctx.db.document.collection("vus").insert({ n });
    return Reply.text(`${n} ${await ctx.db.collection("vus").count()}`);
  });
  return bot;
}

test("cache: a counter per minute, and the documents by the two paths", async () => {
  const bot = cacheBot();
  bot.testDb.now = 1_000;
  assert.deepEqual((await bot.testMessage("a")).reply.texts, ["1 1"]);
  assert.deepEqual((await bot.testMessage("a")).reply.texts, ["2 2"]);
  assert.deepEqual((await bot.testMessage("a")).reply.texts, ["Doucement"]);
  bot.testDb.now = 1_061;                                                // the minute is over: the counter starts again
  assert.deepEqual((await bot.testMessage("a")).reply.texts, ["1 3"]);
});

test("cache: set, get, lock and the limits in memory", async () => {
  const db = cacheBot().testDb;
  db.now = 5_000;                                                        // the clock of the database, held still
  const c = db.cache;
  assert.ok(c instanceof Cache);
  assert.equal(await c.get("x", "rien"), "rien");
  assert.equal(await c.get("x"), null);
  assert.equal(await c.set("x", { a: 1 }), true);
  assert.deepEqual(await c.get("x"), { a: 1 });
  assert.equal(await c.set("x", 2, { onlyIfAbsent: true }), false);
  assert.deepEqual([await c.lock("v"), await c.lock("v"), await c.unlock("v"), await c.lock("v")], [true, false, true, true]);
  assert.deepEqual([await c.ttl("x"), await c.ttl("absente"), await c.ttl("v")], [86_400, null, 30]);
  await assert.rejects(c.set("x", 1, { ttl: 31 * 86_400 }), refused(QueryError));
  await assert.rejects(c.set("x", 1, { ttl: 0 }), refused(QueryError));
  await assert.rejects(c.set("x", 1, { ttl_s: 5 }), refused(QueryError));
  await assert.rejects(c.set("x", 10n), refused(QueryError));
  await assert.rejects(c.get(""), refused(QueryError));
  await assert.rejects(c.get("k".repeat(201)), refused(QueryError));
  await assert.rejects(c.get(12), refused(QueryError));
  await assert.rejects(c.set("x", "a".repeat(70_000)), refused(DocumentTooLarge, "too_large"));
  await assert.rejects(c.incr("x"), refused(QueryError, "conflict"));          // not a whole number
  await assert.rejects(c.incr("n", 1.5), refused(QueryError, "invalid_request"));
  assert.deepEqual([await c.incr("n", 5), await c.incr("n"), await c.incr("n", -2)], [5, 6, 4]);
  assert.deepEqual([await c.delete("n"), await c.delete("n")], [true, false]);
  await c.set("court", 1, { ttl: 10 });
  db.now += 11;
  assert.equal(await c.get("court", "parti"), "parti");
  db.clear();
  assert.equal(await c.get("x"), null);
});

test("cache: without it in the turn, the error says why; with it, the calls go to its address", async () => {
  const db = databaseFromContext({ url: "https://x/fonctions/documents", jeton: "j" });
  assert.ok(db instanceof Database && db.cache instanceof Cache && db.document === db);
  await assert.rejects(db.cache.get("k"), refused(DatabaseNotAvailable));
  await assert.rejects(new Cache().get("k"), refused(DatabaseNotAvailable));
  const answers = { get: { found: true, value: { a: 1 } }, set: { stored: true }, incr: { value: 3 }, lock: { acquired: true }, unlock: { deleted: true },
    delete: { deleted: false }, ttl: { found: true, ttl_s: 42 } };
  await withHub((call) => [200, answers[call.body.op]], async (url, seen) => {
    const c = dbOf(url, { cache: `${url}/cache` }).cache;
    assert.deepEqual(await c.get("k"), { a: 1 });
    assert.equal(await c.set("k", { a: 1 }, { ttl: 60.9, onlyIfAbsent: true }), true);
    assert.equal(await c.set("k", 0), true);
    assert.equal(await c.incr("n", 2, { ttl: 60 }), 3);
    assert.deepEqual([await c.lock("v"), await c.unlock("v"), await c.delete("k"), await c.ttl("k")], [true, true, false, 42]);
    assert.deepEqual(seen.map((call) => call.raw), [
      '{"op":"get","key":"k"}',
      '{"op":"set","key":"k","value":{"a":1},"ttl_s":60,"only_if_absent":true}',
      '{"op":"set","key":"k","value":0,"only_if_absent":false}',
      '{"op":"incr","key":"n","by":2,"ttl_s":60}',
      '{"op":"lock","key":"v","ttl_s":30}',
      '{"op":"unlock","key":"v"}',
      '{"op":"delete","key":"k"}',
      '{"op":"ttl","key":"k"}',
    ]);
    assert.ok(seen.every((call) => call.path === "/fonctions/cache" && call.headers.authorization === "Bearer charge.signature"));
  });
});

// ── ctx.db.sql ───────────────────────────────────────────────────────────────

function sqlBot() {
  const bot = new Bot("essai_sql");
  bot.onMessage(async (message, ctx) => {
    const { sql } = ctx.db;
    await sql.execute("create table if not exists achats (client text, total int)");
    await sql.execute("insert into achats (client, total) values (:client, :total)", { client: "x", total: Number(message.text) });
    return Reply.text(String((await sql.query("select sum(total) as s from achats where client = :c", { c: "x" })).scalar()));
  });
  return bot;
}

test("sql: the turns share the database and the parameters", sqlite, async () => {
  const bot = sqlBot();
  assert.deepEqual((await bot.testMessage("5")).reply.texts, ["5"]);
  assert.deepEqual((await bot.testMessage("7")).reply.texts, ["12"]);
  assert.deepEqual(await bot.testDb.sql.tables(), ["achats"]);
  assert.equal(await bot.testDb.sql.execute("update achats set total = total + 1"), 2);
  bot.testDb.clear();
  assert.deepEqual(await bot.testDb.sql.tables(), []);
});

test("sql: a transaction is all or nothing", sqlite, async () => {
  const { sql } = sqlBot().testDb;
  assert.equal(await sql.execute("create table comptes (id int primary key, solde int check (solde >= 0))"), 0);
  assert.equal(await sql.execute("insert into comptes values (1, 10)"), 1);
  await assert.rejects(sql.transaction((tx) => {
    tx.execute("update comptes set solde = solde + 5 where id = :id", { id: 1 });
    tx.execute("update comptes set solde = solde - 100 where id = :id", { id: 1 });
  }), refused(QueryError, "conflict"));
  assert.equal((await sql.query("select solde from comptes")).scalar(), 10);
  let kept;
  const results = await sql.transaction(async (tx) => {
    assert.ok(tx instanceof Transaction);
    kept = tx;
    tx.execute("update comptes set solde = solde - 3 where id = 1");
    tx.execute("select solde from comptes");
  });
  assert.equal(results[1].scalar(), 7);
  assert.equal(kept.results, results);
  // A function that throws sends nothing.
  await assert.rejects(sql.transaction((tx) => { tx.execute("delete from comptes"); throw new Error("stop"); }), /stop/);
  assert.equal((await sql.query("select count(*) as n from comptes")).scalar(), 1);
  assert.deepEqual(await sql.transaction(() => {}), []);
});

test("sql: the bounds in memory", sqlite, async () => {
  const { sql } = sqlBot().testDb;
  await sql.execute("create table t (n int)");
  await sql.transaction((tx) => { for (let i = 0; i < 50; i++) tx.execute("insert into t values (:i)", { i }); });
  const rows = await sql.query("select n from t order by n", null, { limit: 3 });
  assert.ok(rows instanceof Rows && rows.truncated && rows.length === 3);
  assert.deepEqual([...rows], [{ n: 0 }, { n: 1 }, { n: 2 }]);
  assert.deepEqual([rows.columns, rows.first(), rows.scalar()], [["n"], { n: 0 }, 0]);
  assert.ok(!(rows.map((row) => row.n) instanceof Rows));
  const none = await sql.query("select n from t where n > :n", { n: 1000 });
  assert.deepEqual([none.length, none.first(), none.scalar(), none.truncated, none.columns], [0, null, null, false, ["n"]]);
  assert.deepEqual([...await sql.query("insert into t values (:n) returning n", { n: 99, unused: true })], [{ n: 99 }]);
  assert.deepEqual([...await sql.query("select :a as a, :b as b, :c as c", { a: true, b: [1, 2], c: null })], [{ a: 1, b: "[1,2]", c: null }]);
  await assert.rejects(sql.query("select 1; select 2"), refused(QueryError, "invalid_request"));
  await assert.rejects(sql.query("select 1 -- a comment"), refused(QueryError, "invalid_request"));
  await assert.rejects(sql.query("select nope from t"), refused(QueryError, "sql_error"));
  await assert.rejects(sql.query("select :missing as a"), refused(QueryError, "sql_error"));
  await assert.rejects(sql.query("select n from t", null, { limit: 1001 }), refused(QueryError));
  await assert.rejects(sql.transaction((tx) => { for (let i = 0; i < 51; i++) tx.execute("select 1"); }), refused(QueryError));
  assert.equal((await sql.query("select count(*) as n from t")).scalar(), 51);
});

test("sql: a mistake is refused before any call, without a database it says why", async () => {
  const calls = [];
  const sql = new Sql(async (demand) => { calls.push(demand); return {}; });
  for (const mistake of [() => sql.query(12), () => sql.query(""), () => sql.execute("select 1", "x"), () => sql.query("select 1", [1]), () => sql.query("select 1", {}, { limit: 0 }),
    () => sql.query("select 1", {}, { max: 3 }), () => sql.transaction("select 1"), () => sql.transaction((tx) => tx.execute(null))]) {
    await assert.rejects(async () => mistake(), refused(QueryError, "invalid_request"));
  }
  assert.deepEqual(calls, []);
  const db = databaseFromContext({ url: "https://x/fonctions/documents", jeton: "j" });
  await assert.rejects(db.sql.query("select 1"), refused(DatabaseNotAvailable));
  await assert.rejects(db.sql.transaction((tx) => tx.execute("select 1")), refused(DatabaseNotAvailable));
});

test("sql: the wire sent and the errors of the server", async () => {
  const at = new Date("2026-12-17T10:00:00Z");
  await withHub((call) => (call.body.op === "execute" && call.body.sql.startsWith("delete") ? [429, { error: "rate_limited", message: "trop" }]
    : call.body.op === "batch" ? [200, { results: [{ columns: [], rows: [], rowcount: 1 }, { columns: ["a"], rows: [[7]], truncated: true }] }]
      : call.body.op === "tables" ? [200, { tables: ["orders"] }]
        : [200, { columns: ["a"], rows: [[1]], truncated: false, rowcount: 4 }]), async (url, seen) => {
    const { sql } = dbOf(url, { sql: `${url}/sql` });
    assert.deepEqual([...await sql.query("select :v as a", { v: 1 }, { limit: 5 })], [{ a: 1 }]);
    assert.equal(await sql.execute("insert into t (a, at) values (:a, :at)", { a: 1, at, nothing: undefined }), 4);
    const results = await sql.transaction((tx) => { tx.execute("update t set a = 1"); tx.execute("select a from t where a > :a", { a: 0 }); });
    assert.ok(results.every((rows) => rows instanceof Rows) && results[1].scalar() === 7 && results[1].truncated);
    assert.deepEqual(await sql.tables(), ["orders"]);
    await assert.rejects(sql.execute("delete from t"), (error) => refused(LimitReached, "rate_limited")(error) && error.message === "trop");
    assert.deepEqual(seen.map((call) => call.raw), [
      '{"op":"query","sql":"select :v as a","params":{"v":1},"limit":5}',
      '{"op":"execute","sql":"insert into t (a, at) values (:a, :at)","params":{"a":1,"at":"2026-12-17T10:00:00.000Z"}}',
      '{"op":"batch","statements":[{"sql":"update t set a = 1","params":{}},{"sql":"select a from t where a > :a","params":{"a":0}}]}',
      '{"op":"tables"}',
      '{"op":"execute","sql":"delete from t","params":{}}',
    ]);
    assert.ok(seen.every((call) => call.path === "/fonctions/sql" && call.headers.authorization === "Bearer charge.signature"));
  });
});

// ── ctx.db.graph ─────────────────────────────────────────────────────────────

test("graph: the graph of a bot in memory", async () => {
  const g = new MemoryDatabase().graph;
  assert.ok(g instanceof Graph);
  const ama = await g.mergeNode("Student", "ama", { level: "B1" });
  assert.ok(ama instanceof Node && ama.get("level") === "B1" && ama.props.level === "B1" && ama.get("nope", 0) === 0);
  let edge;
  for (let i = 0; i < 3; i++) edge = await g.mergeEdge(["Student", "ama"], "REVISED", ["Word", "breakfast"], null, { inc: { times: 1 } });
  assert.deepEqual(edge, { from: ["Student", "ama"], type: "REVISED", to: ["Word", "breakfast"], props: { times: 3 } });
  for (const [a, b] of [["ama", "kofi"], ["kofi", "yao"], ["ama", "akos"]]) await g.mergeEdge(["Student", a], "KNOWS", ["Student", b]);
  const friends = await g.neighbors(["Student", "ama"], "KNOWS", { depth: 2 });
  assert.deepEqual(friends.map((n) => [n.key, n.depth]), [["akos", 1], ["kofi", 1], ["yao", 2]]);
  assert.deepEqual((await g.neighbors(ama, { type: ["KNOWS"], depth: 2, limit: 2 })).map((n) => n.key), ["akos", "kofi"]);
  assert.deepEqual((await g.neighbors(ama)).map((n) => n.key), ["akos", "kofi", "breakfast"]);
  assert.deepEqual((await g.neighbors(ama, null, { label: "Word" })).map((n) => n.key), ["breakfast"]);
  assert.deepEqual((await g.neighbors(["Student", "yao"], "KNOWS", { direction: "in", depth: 2 })).map((n) => n.key), ["kofi", "ama"]);
  assert.deepEqual((await g.neighbors(["Student", "kofi"], "KNOWS", { direction: "both" })).map((n) => n.key), ["ama", "yao"]);
  const path = await g.shortestPath(["Student", "ama"], ["Student", "yao"]);
  assert.ok(path instanceof Path && path.every((n) => n instanceof Node));
  assert.deepEqual([path.map((n) => n.key), path.edges], [["ama", "kofi", "yao"], ["KNOWS", "KNOWS"]]);
  assert.equal(await g.shortestPath(["Student", "yao"], ["Student", "ama"]), null);
  assert.deepEqual((await g.shortestPath(["Student", "yao"], ama, { direction: "in" })).map((n) => n.key), ["yao", "kofi", "ama"]);
  assert.equal(await g.shortestPath(ama, ["Student", "yao"], "KNOWS", { maxHops: 1 }), null);
  const found = await g.nodes("Student", { level: "B1" });
  assert.ok(found.length === 1 && found[0].equals(new Node("Student", "ama")) && !found[0].equals(new Node("Word", "ama")));
  assert.equal((await g.nodes("Student")).length, 4);
  assert.equal((await g.mergeNode("Student", "ama", { city: "Lomé" }, { inc: { seen: 2 } })).props.seen, 2);
  assert.deepEqual((await g.node("Student", "ama")).props, { level: "B1", city: "Lomé", seen: 2 });
  assert.equal(await g.node("Student", "nobody"), null);
  assert.equal((await g.mergeNode("Order", 42)).key, "42");
  assert.deepEqual([await g.deleteEdge(["Student", "ama"], "KNOWS", ["Student", "akos"]), await g.deleteEdge(["Student", "ama"], "KNOWS", ["Student", "akos"])], [1, 0]);
  assert.deepEqual([await g.deleteNode("Student", "kofi"), await g.deleteNode("Student", "kofi")], [1, 0]);
  assert.equal(await g.shortestPath(["Student", "ama"], ["Student", "yao"]), null);
  assert.deepEqual(await g.count(), { nodes: 5, edges: 1, nodesMax: 100_000, edgesMax: 500_000 });
});

test("graph: the bounds hold in tests too", async () => {
  const g = new MemoryDatabase().graph;
  await assert.rejects(g.neighbors(["A", "x"], null, { depth: 7 }), refused(QueryError, "invalid_request"));
  await assert.rejects(g.mergeNode("1abc", "x"), refused(QueryError, "invalid_request"));
  await assert.rejects(g.neighbors(["A", "x"], null, { direction: "up" }), refused(QueryError));
  await assert.rejects(g.shortestPath(["A", "x"], ["A", "y"], null, { maxHops: 7 }), refused(QueryError));
  await assert.rejects(g.neighbors("A:x"), refused(QueryError));
  await assert.rejects(g.neighbors(["A", "x"], "KNOWS", { deep: 2 }), refused(QueryError));
  await assert.rejects(g.mergeNode("A", { id: 1 }), refused(QueryError));
  await assert.rejects(g.mergeNode("A", "x", null, { inc: { n: "1" } }), refused(QueryError));
  assert.deepEqual(await g.count(), { nodes: 0, edges: 0, nodesMax: 100_000, edgesMax: 500_000 });
});

test("graph: a handler uses ctx.db.graph", async () => {
  const bot = new Bot("graph_test");
  bot.onMessage(async (message, ctx) => {
    await ctx.db.graph.mergeEdge(["Person", "me"], "LIKES", ["Fruit", message.text]);
    return (await ctx.db.graph.neighbors(["Person", "me"], "LIKES")).map((n) => n.key).join(", ");
  });
  await bot.testMessage("mango");
  assert.deepEqual((await bot.testMessage("papaya")).reply.texts, ["mango, papaya"]);
});

test("graph: without access it says why; with it, the wire of the Python package", async () => {
  await assert.rejects(new Graph().count(), refused(DatabaseNotAvailable));
  await assert.rejects(databaseFromContext({ url: "https://x/fonctions/documents", jeton: "j" }).graph.count(), refused(DatabaseNotAvailable));
  const node = { label: "Student", key: "ama", props: { level: "B1" }, depth: 1 };
  const answers = { merge_node: { node }, merge_edge: { edge: { from: ["Student", "ama"], type: "KNOWS", to: ["Student", "kofi"], props: {} } }, delete_node: { deleted: 1 },
    delete_edge: { deleted: 0 }, node: { node: null }, nodes: { nodes: [node] }, neighbors: { nodes: [node] }, shortest_path: { path: [node, node], edges: ["KNOWS"] },
    count: { nodes: 2, edges: 1, nodes_max: 100000, edges_max: 500000, ms: 3 } };
  await withHub((call) => [200, answers[call.body.op]], async (url, seen) => {
    const g = dbOf(url, { graph: `${url}/graph` }).graph;
    assert.equal((await g.mergeNode("Student", "ama", { level: "B1" }, { inc: { seen: 1 } })).depth, 1);
    await g.mergeNode("Student", 7);
    await g.mergeEdge(["Student", "ama"], "KNOWS", new Node("Student", "kofi"), { since: 2026 });
    assert.deepEqual([await g.deleteNode("Student", "ama"), await g.deleteEdge(["Student", "ama"], "KNOWS", ["Student", "kofi"]), await g.node("Student", "x")], [1, 0, null]);
    assert.equal((await g.nodes("Student", { level: "B1" }, { limit: 10 }))[0].key, "ama");
    await g.neighbors(["Student", "ama"]);
    await g.neighbors(["Student", "ama"], "KNOWS", { direction: "both", depth: 2, label: "Student", limit: 5 });
    const path = await g.shortestPath(["Student", "ama"], ["Student", "kofi"], ["KNOWS", "LIKES"], { maxHops: 3 });
    assert.deepEqual([path.length, path.edges], [2, ["KNOWS"]]);
    assert.deepEqual(await g.count(), { nodes: 2, edges: 1, nodesMax: 100000, edgesMax: 500000 });
    assert.deepEqual(seen.map((call) => call.raw), [
      '{"op":"merge_node","label":"Student","key":"ama","props":{"level":"B1"},"inc":{"seen":1}}',
      '{"op":"merge_node","label":"Student","key":"7","props":{}}',
      '{"op":"merge_edge","from":["Student","ama"],"type":"KNOWS","to":["Student","kofi"],"props":{"since":2026}}',
      '{"op":"delete_node","label":"Student","key":"ama"}',
      '{"op":"delete_edge","from":["Student","ama"],"type":"KNOWS","to":["Student","kofi"]}',
      '{"op":"node","label":"Student","key":"x"}',
      '{"op":"nodes","label":"Student","where":{"level":"B1"},"limit":10}',
      '{"op":"neighbors","node":["Student","ama"],"direction":"out","depth":1}',
      '{"op":"neighbors","node":["Student","ama"],"type":"KNOWS","direction":"both","depth":2,"label":"Student","limit":5}',
      '{"op":"shortest_path","from":["Student","ama"],"to":["Student","kofi"],"type":["KNOWS","LIKES"],"direction":"out","max_hops":3}',
      '{"op":"count"}',
    ]);
    assert.ok(seen.every((call) => call.path === "/fonctions/graph"));
  });
});
