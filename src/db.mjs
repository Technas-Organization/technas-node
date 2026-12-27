// `technas/db`: the documents of your bot, kept by Technas, read and written from `ctx.db`.
//
//   import { Bot, Reply } from "technas/bot";
//   import { Desc, Gte, Push, Set, Where } from "technas/db";
//
//   bot.onMessage(async (message, ctx) => {
//     const sessions = ctx.db.collection("sessions");
//     await sessions.insert({ student: message.sender, kind: "test", score: 15 }, { ttlDays: 7 });
//     const last = await sessions.find(new Where({ student: message.sender }), { sort: new Desc("created_at"), limit: 20 });
//     const good = await sessions.count(new Where({ student: message.sender, score: new Gte(10) }));
//     await sessions.update(new Where({ id: last[0].id }), new Set({ reviewed: true }), new Push({ notes: "revu" }));
//     await sessions.delete(new Where({ student: message.sender }));
//     return Reply.text(`${last.length} sessions, ${good} passed.`);
//   });
//
// A bot never sees the address nor the password of a database: each call goes to Technas, for THIS bot and THIS
// turn only, and Technas talks to the database. Another bot, even yours, cannot read these documents.
//
// What it holds:
//
// - collections named in lower case ("sessions", 1 to 40 letters, digits and _), 20 per bot;
// - documents of plain JSON (an object, or an instance of a class of yours), 32 KB each, 10,000 per collection.
//   `id` is the one key you cannot use: it is the id Technas gives (`doc.id`);
// - a lifetime per document: `{ ttlDays: 7 }` and the document is gone after 7 days; without it, it stays until
//   your code (or the owner of the bot) deletes it;
// - a safe subset of queries: equality, Gt, Gte, Lt, Lte, Ne, In, NotIn, Exists, Or; sort, limit (100 at most),
//   skip; Set, Unset, Inc, Push to change documents in place;
// - it counts in the quota of your account (bytes kept and operations of the day).
//
// Every document written while a person talks to the bot is tied to that person: `await ctx.db.forgetPerson()`
// deletes everything this person left in the bot, in one call (a person who asks to be forgotten).
//
// Each call is one quick round trip to Technas: `await` it. A mistake is refused before any call, on your machine,
// with a sentence that says what to change (QueryError); a limit gives LimitReached, QuotaExceeded or
// DocumentTooLarge; Technas out of reach gives DatabaseUnavailable.
//
// The same `ctx.db` holds `ctx.db.cache` (key → value, everything expires), `ctx.db.sql` (tables) and
// `ctx.db.graph` (nodes and links).
//
// On your machine, `bot.testMessage(…)` gives the bot a database in memory, the same rules included:
// `await bot.testDb.collection("sessions").count()` reads what a turn wrote, `bot.testDb.clear()` empties it.
//
// This file travels with your code (next to the bot module, which imports it): it imports nothing when it loads.
// One thing is loaded later, only when asked for: the SQLite of Node, for `bot.testDb.sql` on your machine.

/** The limits Technas holds (the same in the database in memory of your tests). */
export const MAX_DOCUMENT_BYTES = 32 * 1024;
export const MAX_RESULTS = 100;
export const DEFAULT_LIMIT = 20;
export const MAX_SKIP = 10_000;
export const MAX_COLLECTIONS = 20;
export const MAX_DOCUMENTS_PER_COLLECTION = 10_000;
export const MAX_UPDATED = 100;
export const MAX_TTL_DAYS = 3650;
export const MAX_LIST = 100;
const COLLECTION_RE = /^[a-z][a-z0-9_]{0,39}$/;
const SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;
const RESERVED = "id";
const TIMEOUT_MS = 5000;
// Sent with every call: the edge of Technas refuses a call without one.
const USER_AGENT = "technas-node";

const isObject = (value) => typeof value === "object" && value !== null;
const isPlain = (value) => isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const kindOf = (value) => (value === null ? "null" : Array.isArray(value) ? "an array" : isObject(value) ? value.constructor?.name ?? "Object" : typeof value);

function show(value) {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "function") return "a function";
  if (typeof value === "bigint") return `${value}n`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// An object whose keys are all its own, whatever their name.
const record = () => Object.create(null);


// ── Errors ───────────────────────────────────────────────────────────────────

/** Something the database of the bot refused or could not do. `code` is stable, the message says why. */
export class DatabaseError extends Error {
  static code = "database_error";

  /** @param {string} message @param {string | null} [code] */
  constructor(message, code = null) {
    super(message);
    this.name = new.target.name;
    this.code = code || new.target.code;
  }
}

/** A query, a document or a change that the database does not take: the message says what to change. */
export class QueryError extends DatabaseError {
  static code = "invalid_request";
}

/** A document weighs more than 32 KB as JSON: keep ids rather than texts. */
export class DocumentTooLarge extends DatabaseError {
  static code = "document_too_large";
}

/** 20 collections per bot, or 10,000 documents per collection: delete old ones, or give them `ttlDays`. */
export class LimitReached extends DatabaseError {
  static code = "limit_reached";
}

/** The quota of the account is used up (bytes kept, or operations of the day). */
export class QuotaExceeded extends DatabaseError {
  static code = "quota_exceeded";
}

/** Technas could not answer in time: try again in a moment. */
export class DatabaseUnavailable extends DatabaseError {
  static code = "unavailable";
}

/**
 * This run has no database: the bot was deployed before `ctx.db` existed (deploy again), or the platform has not
 * opened it yet.
 */
export class DatabaseNotAvailable extends DatabaseError {
  static code = "not_available";
}

/** This turn has no person (a scheduled task, a web request): there is no conversation to read or write. */
export class NoConversation extends DatabaseError {
  static code = "no_conversation";
}

const ERRORS = Object.freeze({
  no_conversation: NoConversation,
  invalid_request: QueryError, document_too_large: DocumentTooLarge, limit_reached: LimitReached,
  quota_exceeded: QuotaExceeded, unavailable: DatabaseUnavailable, timeout: DatabaseUnavailable,
  unauthorized: DatabaseNotAvailable, not_found: DatabaseNotAvailable, request_too_large: DocumentTooLarge,
  too_large: DocumentTooLarge, conflict: QueryError, sql_error: QueryError, forbidden: QueryError,
  rate_limited: LimitReached,
});


// ── JSON, as the database keeps it ───────────────────────────────────────────

// What is never the content of a document: the objects of this module, and what JSON cannot write.
const notData = (value) => [Condition, Where, Or, Sort, Change, Document, Collection, Database, Cache, Lock, History, Entry, Sql, Graph,
  globalThis.Set, WeakMap, WeakSet, Promise, RegExp, Error, ArrayBuffer].some((Kind) => value instanceof Kind) || ArrayBuffer.isView(value);

// Plain JSON: an instance of a class becomes an object, a Map too, a Date its ISO text. A key left undefined is not written.
function plain(value, where, depth = 0) {
  if (depth > 30) throw new QueryError(`${where}: nested too deep.`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new QueryError(`${where}: ${value} is not a number JSON can write.`);
    if (Math.abs(value) >= 2 ** 63) throw new QueryError(`${where}: an integer fits in 64 bits.`);
    return value;
  }
  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new QueryError(`${where}: ${value}n does not fit in a JSON number here: keep it as a text.`);
    }
    return Number(value);
  }
  if (Array.isArray(value)) return Array.from(value, (item) => plain(item, where, depth + 1));
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new QueryError(`${where}: this Date is not a date.`);
    return value.toISOString();
  }
  if (isObject(value) && !notData(value)) {
    const found = record();
    for (const [key, item] of value instanceof Map ? value.entries() : Object.entries(value)) {
      if (item === undefined) continue;
      if (typeof key !== "string" || !key || key.startsWith("$") || key.includes(".") || [...key].length > 200) {
        throw new QueryError(`${where}: ${show(key)} is not a key the database takes (a text, without a leading $ nor a dot, 200 characters at most).`);
      }
      found[key] = plain(item, where, depth + 1);
    }
    return found;
  }
  throw new QueryError(`${where}: ${kindOf(value)} is not a value the database keeps: give an object, an array, a text, a number, true, false or null.`);
}

const sizeOf = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
const thousands = (n) => n.toLocaleString("en-US");

function documentOf(value) {
  if (!isObject(value) || Array.isArray(value) || value instanceof Date) {
    throw new QueryError(`insert(…) takes an object or an instance of a class of yours, e.g. insert({ student: message.sender, score: 15 }), not ${kindOf(value)}.`);
  }
  const found = plain(value, "insert(…)");
  if (RESERVED in found) throw new QueryError('insert(…): "id" is the id the database gives (doc.id): name your field otherwise.');
  const size = sizeOf(found);
  if (size > MAX_DOCUMENT_BYTES) {
    throw new DocumentTooLarge(`The document weighs ${thousands(size)} bytes as JSON, ${thousands(MAX_DOCUMENT_BYTES)} at most: keep ids rather than texts.`);
  }
  return found;
}

function dateOf(text) {
  if (typeof text !== "string") return null;
  const found = new Date(text);
  return Number.isNaN(found.getTime()) ? null : found;
}

// The options of a call: a plain object, and only the names the call knows.
function optionsOf(options, known, where) {
  if (options === undefined || options === null) return {};
  if (!isPlain(options)) throw new QueryError(`${where}: the options are an object, { ${known.join(", ")} }, received ${show(options)}.`);
  const unknown = Object.keys(options).find((name) => !known.includes(name));
  if (unknown) throw new QueryError(`${where}: \`${unknown}\` is not an option (${known.join(", ")}).`);
  return options;
}


// ── Conditions, sort, changes: objects, never operator strings ───────────────

class Condition {
  static op = "";

  constructor(value) {
    this.value = value;
  }

  /** @internal */
  _wire() {
    return { [this.constructor.op]: plain(this.value, `${this.constructor.name}(…)`) };
  }
}

/** Greater than: `new Where({ score: new Gt(10) })`. */
export class Gt extends Condition {
  static op = "$gt";
}

/** Greater than or equal: `new Where({ score: new Gte(10) })`. */
export class Gte extends Condition {
  static op = "$gte";
}

/** Less than: `new Where({ score: new Lt(10) })`. */
export class Lt extends Condition {
  static op = "$lt";
}

/** Less than or equal: `new Where({ score: new Lte(10) })`. */
export class Lte extends Condition {
  static op = "$lte";
}

/** Not equal: `new Where({ kind: new Ne("test") })`. */
export class Ne extends Condition {
  static op = "$ne";
}

/** One of these values: `new Where({ kind: new In("test", "exam") })` (or one array). */
export class In extends Condition {
  static op = "$in";

  constructor(...values) {
    if (values.length === 1 && (Array.isArray(values[0]) || values[0] instanceof globalThis.Set)) values = [...values[0]];
    if (values.length > MAX_LIST) throw new QueryError(`${new.target.name}(…) takes ${MAX_LIST} values at most (got ${values.length}).`);
    super(values);
  }
}

/** None of these values: `new Where({ kind: new NotIn("draft") })`. */
export class NotIn extends In {
  static op = "$nin";
}

/** The field is there (`new Exists()`) or not (`new Exists(false)`). */
export class Exists extends Condition {
  static op = "$exists";

  constructor(present = true) {
    if (typeof present !== "boolean") throw new QueryError("Exists(…) takes true or false.");
    super(present);
  }
}

// A name given as a key names a field: `level__name` is the field `name` inside `level` (`level.name`).
const pathOf = (name) => (typeof name === "string" ? name.replaceAll("__", ".") : name);

function checkPath(path, what) {
  if (path === RESERVED) return path;
  if (typeof path !== "string" || !path) throw new QueryError(`${what}: a field name is a text.`);
  const parts = path.split(".");
  if (parts.length > 8 || !parts.every((part) => SEGMENT_RE.test(part))) {
    throw new QueryError(`${what}: ${show(path)} is not a field name (letters, digits, _ and -; a__b for b inside a).`);
  }
  return path;
}

/**
 * Which documents: every field given must match. `new Where()` matches every document of the collection.
 *
 *     new Where({ student: "22890000000" })                        equal
 *     new Where({ student: "22890000000", score: new Gte(10) })    and
 *     new Where({ level__name: "B1" })                             a field inside a field (level.name)
 *     new Where({ id: doc.id })                                    one document, by its id
 */
export class Where {
  /** @param {Record<string, unknown>} [fields] */
  constructor(fields = {}) {
    if (!isPlain(fields)) {
      throw new QueryError(`Where(…) takes an object of fields, e.g. new Where({ student: message.sender, score: new Gte(10) }), received ${show(fields)}.`);
    }
    /** The fields asked, by their path (`level.name`). */
    this.fields = record();
    for (const [name, value] of Object.entries(fields)) this.fields[checkPath(pathOf(name), "Where(…)")] = value;
  }

  /** A field named with dots, as it is written in the document: `Where.field("level.name", "B1")`. */
  static field(path, value) {
    const where = new Where();
    where.fields[checkPath(path, "Where.field(…)")] = value;
    return where;
  }

  /** @internal */
  _wire() {
    const wire = record();
    for (const [path, value] of Object.entries(this.fields)) {
      if (value instanceof Condition) wire[path] = value._wire();
      else if (value instanceof Where || value instanceof Or) {
        throw new QueryError("Where(…): a field takes a value or a condition (new Gte(10), new In(…)), not a Where.");
      } else if (value === undefined) {
        throw new QueryError(`Where(…): ${show(path)} is undefined: give a value, null, or a condition (new Exists(false) for a missing field).`);
      } else wire[path] = plain(value, "Where(…)");
    }
    return wire;
  }
}

/** Any of these: `new Or(new Where({ kind: "test" }), new Where({ kind: "exam", score: new Gte(10) }))`. */
export class Or {
  /** @param {...(Where | Or)} choices */
  constructor(...choices) {
    if (!choices.length || choices.length > MAX_LIST) throw new QueryError(`Or(…) takes 1 to ${MAX_LIST} Where(…).`);
    for (const choice of choices) {
      if (!(choice instanceof Where || choice instanceof Or)) throw new QueryError(`Or(…) takes Where(…) objects, not ${kindOf(choice)}.`);
    }
    this.choices = [...choices];
  }

  /** @internal */
  _wire() {
    return { $or: this.choices.map((choice) => choice._wire()) };
  }
}

class Sort {
  static way = 1;

  /** @param {string} field */
  constructor(field) {
    this.field = checkPath(pathOf(field), `${new.target.name}(…)`);
  }
}

/** Smallest first: `{ sort: new Asc("score") }`. `new Asc("created_at")`: oldest first (the default). */
export class Asc extends Sort {
  static way = 1;
}

/** Largest first: `{ sort: new Desc("score") }`. `new Desc("created_at")`: newest first. */
export class Desc extends Sort {
  static way = -1;
}

class Change {
  static op = "";

  constructor(fields) {
    const name = new.target.name;
    if (!isPlain(fields)) throw new QueryError(`${name}(…) takes an object of fields, e.g. new ${name}({ ${name === "Inc" ? "tries: 1" : name === "Push" ? 'notes: "revu"' : "reviewed: true"} }), received ${show(fields)}.`);
    if (!Object.keys(fields).length) throw new QueryError(`${name}(…) takes at least one field.`);
    this.fields = record();
    for (const [key, value] of Object.entries(fields)) {
      const path = checkPath(pathOf(key), `${name}(…)`);
      if (path.split(".")[0] === RESERVED) throw new QueryError("The id of a document does not change.");
      if (value === undefined) throw new QueryError(`${name}(…): ${show(path)} is undefined: give a value (new Unset("${path}") removes a field).`);
      this.fields[path] = value;
    }
  }

  /** @internal */
  _wire() {
    const fields = record();
    for (const [path, value] of Object.entries(this.fields)) fields[path] = plain(value, `${this.constructor.name}(…)`);
    return { [this.constructor.op]: fields };
  }
}

// Named `Set` for who imports it; inside this file `Set` stays the one of JavaScript.
const SetFields = class Set extends Change {
  static op = "$set";
};

/** Add to a number: `new Inc({ tries: 1 })`, `new Inc({ credits: -2 })`. */
export class Inc extends Change {
  static op = "$inc";

  /** @param {Record<string, number>} fields */
  constructor(fields) {
    if (isPlain(fields)) {
      for (const [name, value] of Object.entries(fields)) {
        if (typeof value !== "number") throw new QueryError(`Inc({ ${name}: … }) takes a number.`);
      }
    }
    super(fields);
  }
}

/** Add one value at the end of a list (the list is created): `new Push({ answers: { q: "q3", given: "b" } })`. */
export class Push extends Change {
  static op = "$push";
}

/** Remove fields: `new Unset("draft", "level__name")`. */
export class Unset extends Change {
  static op = "$unset";

  /** @param {...string} names */
  constructor(...names) {
    const fields = record();
    for (const name of names) {
      if (typeof name !== "string") throw new QueryError(`Unset(…) takes the names of the fields, e.g. new Unset("draft"), received ${show(name)}.`);
      fields[name] = "";
    }
    super({ ...fields });
  }
}

export {
  /** Give fields a value: `new Set({ score: 16, level__name: "B2" })`. */
  SetFields as Set,
};


// ── A document ───────────────────────────────────────────────────────────────

/**
 * One document, read-only: `doc.id`, `doc.get("score")`, `doc.data` (a copy, as an object), `doc.createdAt`,
 * `doc.expiresAt` (null: no end), `doc.to(Session)` (an instance of your class).
 */
export class Document {
  #data;

  /**
   * @param {string} id
   * @param {Record<string, unknown>} [data]
   * @param {Date | null} [createdAt]
   * @param {Date | null} [expiresAt]
   */
  constructor(id, data = {}, createdAt = null, expiresAt = null) {
    /** The id Technas gave. */
    this.id = id;
    /** When it was kept. */
    this.createdAt = createdAt;
    /** When it goes; null: it stays until deleted. */
    this.expiresAt = expiresAt;
    this.#data = clone(isObject(data) ? data : {});
  }

  /** @internal */
  static _fromWire(wire) {
    return new Document(String(wire.id), wire.document ?? {}, dateOf(wire.created), dateOf(wire.expires));
  }

  /** A copy of the document, as a plain object. */
  get data() {
    return clone(this.#data);
  }

  /** One field, or `fallback` when the document does not have it: `doc.get("level", "A1")`. */
  get(key, fallback = null) {
    return Object.hasOwn(this.#data, key) ? clone(this.#data[key]) : fallback;
  }

  /** Does the document have this field. */
  has(key) {
    return Object.hasOwn(this.#data, key);
  }

  /** The names of its fields. */
  keys() {
    return Object.keys(this.#data);
  }

  /**
   * The document as an instance of your class: `new Kind()`, then the fields that class declares, nothing else
   * (a class that declares none receives them all).
   * @template T @param {new () => T} Kind @returns {T}
   */
  to(Kind) {
    if (typeof Kind !== "function" || !Kind.prototype) throw new QueryError(`Document.to(…) takes a class, e.g. doc.to(Session), not ${show(Kind)}.`);
    const made = new Kind();
    const declared = Object.keys(made);
    for (const [key, value] of Object.entries(this.data)) if (!declared.length || declared.includes(key)) made[key] = value;
    return made;
  }

  toJSON() {
    return { id: this.id, createdAt: this.createdAt, expiresAt: this.expiresAt, data: this.data };
  }

  [Symbol.for("nodejs.util.inspect.custom")]() {
    return `Document(id=${show(this.id)}, data=${JSON.stringify(this.#data)})`;
  }
}


// ── A collection ─────────────────────────────────────────────────────────────

function filterOf(where, what) {
  if (where === null || where === undefined) return null;
  if (!(where instanceof Where || where instanceof Or)) {
    throw new QueryError(`${what} takes new Where({…}) or new Or(…), not ${kindOf(where)}: e.g. new Where({ student: message.sender }).`);
  }
  return where._wire();
}

function ttlOf(ttlDays) {
  if (ttlDays === null || ttlDays === undefined) return null;
  if (typeof ttlDays !== "number" || !(ttlDays > 0 && ttlDays <= MAX_TTL_DAYS)) {
    throw new QueryError(`ttlDays is a number of days, more than 0 and ${MAX_TTL_DAYS} at most (or nothing: no end).`);
  }
  return ttlDays;
}

function whole(value, low, high, name) {
  if (!Number.isInteger(value) || value < low || value > high) throw new QueryError(`${name} is a whole number from ${low} to ${high}.`);
  return value;
}

// `created_at` sorts by the order documents were kept (their id grows with time).
const SORT_ALIASES = { created_at: RESERVED };

function sortOf(sort) {
  const keys = sort instanceof Sort ? [sort] : Array.isArray(sort) ? sort : null;
  if (!keys || !keys.length || keys.length > 3 || !keys.every((key) => key instanceof Asc || key instanceof Desc)) {
    throw new QueryError('sort takes new Asc("field") or new Desc("field"), or an array of 3 of them at most.');
  }
  return keys.map((key) => [Object.hasOwn(SORT_ALIASES, key.field) ? SORT_ALIASES[key.field] : key.field, key.constructor.way]);
}

/** The documents of one collection of the bot. Get it with `ctx.db.collection("sessions")`. */
export class Collection {
  #db;

  /** @internal Given by the database: `ctx.db.collection(name)`. */
  constructor(database, name) {
    this.#db = database;
    /** The name of the collection. */
    this.name = name;
  }

  #call(op, fields = {}) {
    return this.#db._call({ op, collection: this.name, ...fields });
  }

  /**
   * Keep a document (an object, or an instance of a class of yours). `ttlDays`: gone after that many days
   * (nothing: no end). Gives the `Document`, with its `id`.
   * @param {object} document @param {{ ttlDays?: number | null }} [options] @returns {Promise<Document>}
   */
  async insert(document, options) {
    const { ttlDays } = optionsOf(options, ["ttlDays"], "insert(document, options)");
    const fields = { document: documentOf(document) };
    const ttl = ttlOf(ttlDays);
    if (ttl !== null) fields.ttl_days = ttl;
    return Document._fromWire(await this.#call("insert", fields));
  }

  /** The document with this id, or null. @param {string} id @returns {Promise<Document | null>} */
  async get(id) {
    if (typeof id !== "string") throw new QueryError(`get(…) takes the id of a document (doc.id), not ${kindOf(id)}.`);
    const found = (await this.#call("get", { id })).document;
    return found ? Document._fromWire(found) : null;
  }

  /**
   * The documents that match, `limit` at most (20 by default, 100 at most). `sort: new Desc("created_at")`: newest
   * first (default: oldest first). `skip`: for the next page. Every document: `find()`, or `find(null, { limit: 50 })`.
   * @param {Where | Or | null} [where]
   * @param {{ sort?: Asc | Desc | Array<Asc | Desc>, limit?: number, skip?: number }} [options]
   * @returns {Promise<Document[]>}
   */
  async find(where = null, options) {
    const filter = filterOf(where, "find(…)");
    const { sort, limit = DEFAULT_LIMIT, skip = 0 } = optionsOf(options, ["sort", "limit", "skip"], "find(where, options)");
    const fields = { limit: whole(limit, 1, MAX_RESULTS, "limit"), skip: whole(skip, 0, MAX_SKIP, "skip") };
    if (filter !== null) fields.filter = filter;
    if (sort !== undefined && sort !== null) fields.sort = sortOf(sort);
    return (await this.#call("find", fields)).documents.map((found) => Document._fromWire(found));
  }

  /**
   * The first document that matches, or null: `first(new Where({ student }), { sort: new Desc("created_at") })`.
   * @param {Where | Or | null} [where] @param {{ sort?: Asc | Desc | Array<Asc | Desc> }} [options]
   * @returns {Promise<Document | null>}
   */
  async first(where = null, options) {
    const { sort } = optionsOf(options, ["sort"], "first(where, options)");
    const found = await this.find(where, { sort, limit: 1 });
    return found[0] ?? null;
  }

  /** How many documents match (all of them without `where`). @param {Where | Or | null} [where] @returns {Promise<number>} */
  async count(where = null) {
    return Number((await this.#call("count", { filter: filterOf(where, "count(…)") ?? {} })).count);
  }

  /**
   * Change the documents that match, 100 at most:
   * `update(new Where({ id: doc.id }), new Set({ score: 16 }), new Inc({ tries: 1 }))`. Gives how many changed.
   * Every change is checked before any is written.
   * @param {Where | Or} where @param {...(Set | Unset | Inc | Push)} changes @returns {Promise<number>}
   */
  async update(where, ...changes) {
    const filter = filterOf(where, "update(…)");
    if (filter === null) throw new QueryError("update(…) takes which documents first: new Where({…}), or new Where() for all of them.");
    if (!changes.length) throw new QueryError("update(…) takes at least one change: new Set({…}), new Unset(…), new Inc({…}) or new Push({…}).");
    const merged = record();
    for (const change of changes) {
      if (!(change instanceof Change)) throw new QueryError(`update(…) takes new Set({…}), new Unset(…), new Inc({…}) or new Push({…}), not ${kindOf(change)}.`);
      for (const [op, fields] of Object.entries(change._wire())) merged[op] = Object.assign(merged[op] ?? record(), fields);
    }
    return Number((await this.#call("update", { filter, update: merged })).modified);
  }

  /** Delete the documents that match. `new Where()` deletes them all. Gives how many. @param {Where | Or} where @returns {Promise<number>} */
  async delete(where) {
    const filter = filterOf(where, "delete(…)");
    if (filter === null) throw new QueryError("delete(…) takes which documents: new Where({…}), or new Where() for all of them.");
    return Number((await this.#call("delete", { filter })).deleted);
  }

  /** Delete the whole collection. Gives how many documents went. @returns {Promise<number>} */
  async drop() {
    return Number((await this.#call("drop")).deleted);
  }
}


// ── The cache of the bot: key → value, fast, everything expires ──────────────

/** The limits of `ctx.db.cache`, the same as Technas keeps them. */
export const CACHE_TTL_DEFAULT_S = 86_400;
export const CACHE_TTL_MAX_S = 30 * 86_400;
export const CACHE_VALUE_MAX_BYTES = 65_536;
export const CACHE_KEY_MAX = 200;
export const CACHE_KEYS_PER_BOT = 10_000;

function ttlSeconds(ttl) {
  if (ttl === null || ttl === undefined) return null;
  if (typeof ttl !== "number" || !(ttl >= 1 && ttl <= CACHE_TTL_MAX_S)) throw new QueryError(`ttl is a number of seconds, from 1 second to 30 days (got ${show(ttl)}).`);
  return Math.trunc(ttl);
}

// What a call carries: nothing is said of what was not given.
function given(demand) {
  const said = {};
  for (const [key, value] of Object.entries(demand)) if (value !== null && value !== undefined) said[key] = value;
  return said;
}

/**
 * `ctx.db.cache`: fast key → value of the bot. Expires (1 day by default, 30 at most); 64 KB a value, 10,000
 * live keys.
 */
export class Cache {
  /** @internal Given by the database: `ctx.db.cache`. */
  constructor(transport = null, prefix = "") {
    /** @internal */
    this._transport = typeof transport === "function" ? transport : null;
    /** @internal */
    this._prefix = prefix;
  }

  /**
   * The same cache, every key under `prefix`: `const mine = ctx.db.cache.scoped(`person:${message.sender}:`)`, then
   * `await mine.get("step")` reads `person:…:step`. Scopes nest.
   * @param {string} prefix @returns {Cache}
   */
  scoped(prefix) {
    if (typeof prefix !== "string" || prefix === "") throw new QueryError(`A scope is a text that is not empty (got ${show(prefix)}).`);
    return new Cache(this._transport, this._prefix + prefix);
  }

  /** The value, or `fallback` when the key is missing or expired. */
  async get(key, fallback = null) {
    const said = await this.#call({ op: "get", key });
    return said.found ? said.value : fallback;
  }

  /**
   * Keep `value` (JSON) for `ttl` seconds; `onlyIfAbsent`: only a free key. Says whether it was kept.
   * @param {string} key @param {unknown} value @param {{ ttl?: number | null, onlyIfAbsent?: boolean }} [options]
   * @returns {Promise<boolean>}
   */
  async set(key, value, options) {
    const { ttl, onlyIfAbsent = false } = optionsOf(options, ["ttl", "onlyIfAbsent"], "cache.set(key, value, options)");
    let written;
    try {
      written = JSON.stringify(value);
    } catch { /* said below */ }
    if (written === undefined && value !== undefined) throw new QueryError(`cache.set(…): ${kindOf(value)} is not a value JSON can write: give an object, an array, a text, a number, true, false or null.`);
    return Boolean((await this.#call({ op: "set", key, value, ttl_s: ttlSeconds(ttl), only_if_absent: Boolean(onlyIfAbsent) })).stored);
  }

  /** Forget the key. Says whether it was there. @returns {Promise<boolean>} */
  async delete(key) {
    return Boolean((await this.#call({ op: "delete", key })).deleted);
  }

  /**
   * Add `by` atomically, give the new value; a new key starts at 0 with `ttl` seconds. `renew`: `ttl` starts
   * again at each call (a counter that lives as long as it is used), not only at the first.
   * @param {string} key @param {number} [by] @param {{ ttl?: number | null, renew?: boolean }} [options] @returns {Promise<number>}
   */
  async incr(key, by = 1, options) {
    if (!Number.isInteger(by)) throw new QueryError(`cache.incr(key, by): by is a whole number, e.g. incr("minute", 1, { ttl: 60 }), received ${show(by)}.`);
    const { ttl, renew = false } = optionsOf(options, ["ttl", "renew"], "cache.incr(key, by, options)");
    if (typeof renew !== "boolean") throw new QueryError(`cache.incr(key, by, { renew }): renew is true or false, received ${show(renew)}.`);
    return Number((await this.#call({ op: "incr", key, by, ttl_s: ttlSeconds(ttl), renew: renew ? true : null })).value);
  }

  /**
   * Take a named lock and get it as an object: `const lock = await ctx.db.cache.acquire("report", { ttl: 15 })`,
   * `lock.acquired` says whether THIS turn holds it, `await lock.release()` gives it back. Only its owner releases
   * it: a turn that ran past `ttl` does not free the lock another turn took since.
   * @param {string} key @param {{ ttl?: number }} [options] @returns {Promise<Lock>}
   */
  async acquire(key, options) {
    const { ttl = 30 } = optionsOf(options, ["ttl"], "cache.acquire(key, options)");
    const token = lockToken();
    const said = await this.#call({ op: "lock", key, ttl_s: ttlSeconds(ttl), token });
    return new Lock((demand) => this.#call(demand), key, token, Boolean(said.acquired));
  }

  /**
   * Run `work` while holding the lock, then release it (also when `work` throws). When another turn holds it,
   * `work` is not run and the answer is `busy` (undefined by default).
   * @template T, B
   * @param {string} key @param {(lock: Lock) => T | Promise<T>} work @param {{ ttl?: number, busy?: B }} [options]
   * @returns {Promise<T | B | undefined>}
   */
  async withLock(key, work, options) {
    const { ttl = 30, busy } = optionsOf(options, ["ttl", "busy"], "cache.withLock(key, work, options)");
    if (typeof work !== "function") throw new QueryError(`cache.withLock(key, work): work is a function, received ${show(work)}.`);
    const lock = await this.acquire(key, { ttl });
    if (!lock.acquired) return busy;
    try {
      return await work(lock);
    } finally {
      if (!lock.kept) await lock.release();
    }
  }

  /**
   * Take a short lock: true for the one turn that gets it, until `unlock` or `ttl` seconds (30 by default).
   * @param {string} key @param {{ ttl?: number }} [options] @returns {Promise<boolean>}
   */
  async lock(key, options) {
    const { ttl = 30 } = optionsOf(options, ["ttl"], "cache.lock(key, options)");
    return Boolean((await this.#call({ op: "lock", key, ttl_s: ttlSeconds(ttl) })).acquired);
  }

  /** Free a lock whoever holds it. Prefer `acquire` and `lock.release()`: only the owner frees its lock. @returns {Promise<boolean>} */
  async unlock(key) {
    return Boolean((await this.#call({ op: "unlock", key })).deleted);
  }

  /** Seconds left before the key expires; null when it is missing. @returns {Promise<number | null>} */
  async ttl(key) {
    const said = await this.#call({ op: "ttl", key });
    return said.found ? said.ttl_s ?? null : null;
  }

  async #call(demand) {
    const { key } = demand;
    if (typeof key !== "string" || key.length < 1 || [...this._prefix].length + [...key].length > CACHE_KEY_MAX) {
      throw new QueryError(`A cache key is a text of 1 to ${CACHE_KEY_MAX} characters, its scope included (got ${show(key)}).`);
    }
    if (this._transport === null) throw new DatabaseNotAvailable("This run has no cache: deploy the bot again, or ask Technas to open it.");
    return this._transport(given({ ...demand, key: this._prefix + key }));
  }
}

// The token only tells two turns apart, it is no secret: this file loads nothing, and Node 18 has no global `crypto`.
function lockToken() {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * A named lock, as `await ctx.db.cache.acquire("report")` gives it. `acquired`: whether THIS turn holds it.
 * `release()` gives it back; `keep()` leaves it held until its `ttl` (a message sent: nobody sends it again before).
 */
export class Lock {
  #call;

  /** @internal Given by the cache: `ctx.db.cache.acquire(key)`. */
  constructor(call, key, token, acquired) {
    this.#call = call;
    /** @type {string} The name of the lock. */
    this.key = key;
    /** @type {string} What proves this turn owns it. Never shown to the person. */
    this.token = token;
    /** @type {boolean} Whether this turn holds the lock. */
    this.acquired = acquired;
    /** @type {boolean} Whether `keep()` was asked. */
    this.kept = false;
  }

  /** Give the lock back. True when it was still held by this turn. @returns {Promise<boolean>} */
  async release() {
    if (!this.acquired) return false;
    this.acquired = false;
    return Boolean((await this.#call({ op: "unlock", key: this.key, token: this.token })).deleted);
  }

  /** Leave the lock held until its `ttl`, even at the end of `withLock`. @returns {Lock} */
  keep() {
    this.kept = true;
    return this;
  }
}


// ── The history of the conversation (`ctx.history`) ──────────────────────────

export const HISTORY_KEEP_DEFAULT = 50;
export const HISTORY_KEEP_MAX = 200;
export const HISTORY_TURNS_PER_CALL = 50;
export const HISTORY_TEXT_MAX = 16_000;
export const HISTORY_TTL_DEFAULT_S = 7 * 86_400;
export const HISTORY_TTL_MAX_S = 30 * 86_400;

/** Who said an entry of the conversation. */
export const Author = Object.freeze({
  /** The person who writes to the bot. */
  USER: "user",
  /** The bot. */
  ASSISTANT: "assistant",
});

/**
 * One thing said in the conversation: `Entry.user("Bonjour")`, `Entry.assistant("Bonjour Awa")`. `at` is when
 * Technas kept it (a Date; null on an entry you have just built).
 */
export class Entry {
  /** @param {string} author `Author.USER` or `Author.ASSISTANT` @param {string} text @param {Date | null} [at] */
  constructor(author, text, at = null) {
    if (!Object.values(Author).includes(author)) throw new QueryError(`An entry is said by Author.USER or Author.ASSISTANT (got ${show(author)}).`);
    if (typeof text !== "string") throw new QueryError(`The text of an entry is a string (got ${kindOf(text)}).`);
    if (text.length > HISTORY_TEXT_MAX) {
      throw new DocumentTooLarge(`The text of an entry is ${thousands(HISTORY_TEXT_MAX)} characters at most (got ${thousands(text.length)}): keep a summary, or put the long text in ctx.db.`, "too_large");
    }
    /** @type {string} */
    this.author = author;
    /** @type {string} */
    this.text = text;
    /** @type {Date | null} */
    this.at = at;
    Object.freeze(this);
  }

  /** What the person said. @returns {Entry} */
  static user(text) {
    return new Entry(Author.USER, text);
  }

  /** What the bot said. @returns {Entry} */
  static assistant(text) {
    return new Entry(Author.ASSISTANT, text);
  }
}

function keepOf(keep, name = "keep") {
  if (keep === null || keep === undefined) return null;
  if (!Number.isInteger(keep) || keep < 1 || keep > HISTORY_KEEP_MAX) throw new QueryError(`${name} is from 1 to ${HISTORY_KEEP_MAX} entries (got ${show(keep)}).`);
  return keep;
}

/**
 * `ctx.history`: what the person and the bot said, entry after entry, kept by Technas for THIS person and THIS
 * bot. Another bot cannot read it, and this bot cannot read the conversation of another person.
 *
 *     await ctx.history.add(Entry.user(message.text), Entry.assistant(answer));
 *     for (const entry of await ctx.history.read({ limit: 20 })) …      // the 20 last, the oldest first
 *     if (await ctx.history.isEmpty()) …                                 // a person the bot has not met
 *
 * A sliding window, not an archive: the `keep` last entries stay (50 by default, 200 at most), 7 days after the
 * last write (`ttl` seconds: 30 days at most). An entry is 16,000 characters at most, a call 50 entries at most:
 * past that the call is refused, nothing is cut. A turn nobody wrote (`bot.onSchedule`, a web request) has no
 * history: `NoConversation`. In your tests: `bot.testDb.historyOf("22890000000")`.
 */
export class History {
  /** @internal Given by the database: `ctx.history`. */
  constructor(transport = null) {
    /** @internal */
    this._transport = typeof transport === "function" ? transport : null;
  }

  /** The last entries kept, the oldest first (all of them, or the `limit` last). @param {{ limit?: number }} [options] @returns {Promise<Entry[]>} */
  async read(options) {
    const { limit } = optionsOf(options, ["limit"], "history.read(options)");
    const said = await this.#call({ op: "read", limit: keepOf(limit, "limit") });
    return said.turns.map((turn) => new Entry(turn.role, turn.text, typeof turn.at === "number" ? new Date(turn.at * 1000) : null));
  }

  /** The last entry kept, or the last one said by `author`; null when there is none. @param {string} [author] @returns {Promise<Entry | null>} */
  async last(author) {
    if (author !== undefined && !Object.values(Author).includes(author)) throw new QueryError(`history.last(author): Author.USER or Author.ASSISTANT (got ${show(author)}).`);
    const entries = await this.read();
    return entries.reverse().find((entry) => author === undefined || entry.author === author) ?? null;
  }

  /** Whether nothing is kept: a person the bot has not met, or whose conversation expired. @returns {Promise<boolean>} */
  async isEmpty() {
    return (await this.read({ limit: 1 })).length === 0;
  }

  /**
   * Add entries at the end, in one go (two written by two messages at once are both kept). The last argument may
   * be the options `{ keep, ttl }`. Gives how many entries the history holds.
   * @param {...(Entry | { keep?: number, ttl?: number })} entries @returns {Promise<number>}
   */
  async add(...entries) {
    const options = entries.length && !(entries.at(-1) instanceof Entry) && isObject(entries.at(-1)) ? entries.pop() : undefined;
    return this.#write("append", entries, options, "history.add(...entries, options)");
  }

  /**
   * Put these entries in place of the whole history (a summary in place of a long exchange).
   * @param {Entry[]} entries @param {{ keep?: number, ttl?: number }} [options] @returns {Promise<number>}
   */
  async replace(entries, options) {
    if (!Array.isArray(entries)) throw new QueryError(`history.replace(entries): an array of Entry, received ${kindOf(entries)}.`);
    return this.#write("replace", entries, options, "history.replace(entries, options)");
  }

  /** Forget the conversation. True when there was one. @returns {Promise<boolean>} */
  async clear() {
    return Boolean((await this.#call({ op: "clear" })).deleted);
  }

  async #write(op, entries, options, where) {
    const { keep, ttl } = optionsOf(options, ["keep", "ttl"], where);
    if (entries.some((entry) => !(entry instanceof Entry))) throw new QueryError('The history takes Entry objects: Entry.user("…"), Entry.assistant("…").');
    if (entries.length > HISTORY_TURNS_PER_CALL) throw new QueryError(`${HISTORY_TURNS_PER_CALL} entries at most in one call (got ${entries.length}).`);
    const turns = entries.map((entry) => ({ role: entry.author, text: entry.text }));
    return Number((await this.#call({ op, turns, keep: keepOf(keep), ttl_s: ttlSeconds(ttl) })).count);
  }

  async #call(demand) {
    if (this._transport === null) {
      throw new DatabaseNotAvailable("This run has no history: the turn has no person, or the bot was deployed before ctx.history existed (deploy it again), or Technas has not opened it.");
    }
    return this._transport(given(demand));
  }
}


// ── SQL: a relational database of the bot (`ctx.db.sql`) ─────────────────────

export const SQL_ROWS_MAX = 1000;
export const SQL_BATCH_MAX = 50;
export const SQL_TIMEOUT_MS = 2000;

/** Rows as objects; `columns` in order; `truncated`: more matched than `limit`. */
export class Rows extends Array {
  // What map, filter and slice give back is a plain array.
  static get [Symbol.species]() {
    return Array;
  }

  /** @param {string[]} columns @param {unknown[][]} rows @param {boolean} [truncated] */
  constructor(columns = [], rows = [], truncated = false) {
    super();
    for (const row of rows) this.push(Object.fromEntries(columns.map((column, at) => [column, row[at]])));
    /** @type {string[]} The names of the columns, in order. */
    this.columns = [...columns];
    /** More rows matched than `limit`. */
    this.truncated = Boolean(truncated);
  }

  /** The first row, or null. */
  first() {
    return this.length ? this[0] : null;
  }

  /** First column of the first row, or null. */
  scalar() {
    return this.length && this.columns.length ? this[0][this.columns[0]] ?? null : null;
  }
}

// The values of a statement, by name: a Date goes as its ISO text.
function named(params, where) {
  if (params === null || params === undefined) return {};
  if (!isPlain(params)) throw new QueryError(`${where}: the values are an object by name, e.g. { client: message.sender }, received ${show(params)}.`);
  const said = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (typeof value === "bigint") said[key] = plain(value, where);
    else said[key] = value instanceof Date ? value.toISOString() : value;
  }
  return said;
}

const textOf = (sql, where) => {
  if (typeof sql !== "string" || !sql.trim()) throw new QueryError(`${where} takes the statement as a text, the values apart: e.g. ("select * from orders where client = :client", { client }).`);
  return sql;
};

const rowsOf = (said) => new Rows(said.columns ?? [], said.rows ?? [], said.truncated ?? false);

/**
 * The statements of `ctx.db.sql.transaction(…)`: queued by `tx.execute(…)`, sent together when the function ends,
 * all or none. `tx.results` holds their `Rows` afterwards.
 */
export class Transaction {
  constructor() {
    /** @internal */
    this._statements = [];
    /** @type {Rows[]} The result of each statement, once sent. */
    this.results = [];
  }

  /** Queue one statement: `tx.execute("update stock set n = n - 1 where item = :item", { item: "tee" })`. */
  execute(sql, params) {
    if (this._statements.length >= SQL_BATCH_MAX) throw new QueryError(`A transaction holds ${SQL_BATCH_MAX} statements at most.`);
    this._statements.push({ sql: textOf(sql, "tx.execute(sql, params)"), params: named(params, "tx.execute(sql, params)") });
  }
}

/**
 * `ctx.db.sql`: PostgreSQL of the bot. Values in parameters (`:name`); one statement per call, 2 s and 1,000 rows
 * at most. `await ctx.db.sql.execute("insert into t (a) values (:a)", { a: 1 })`
 */
export class Sql {
  /** @internal Given by the database: `ctx.db.sql`. */
  constructor(transport = null) {
    /** @internal */
    this._transport = typeof transport === "function" ? transport : null;
  }

  /**
   * The rows of a `SELECT` (or of `INSERT … RETURNING`).
   * @param {string} sql @param {Record<string, unknown> | null} [params] @param {{ limit?: number }} [options]
   * @returns {Promise<Rows>}
   */
  async query(sql, params, options) {
    const demand = { op: "query", sql: textOf(sql, "sql.query(sql, params)"), params: named(params, "sql.query(sql, params)") };
    const { limit } = optionsOf(options, ["limit"], "sql.query(sql, params, options)");
    if (limit !== undefined && limit !== null) {
      if (!Number.isInteger(limit) || limit < 1 || limit > SQL_ROWS_MAX) throw new QueryError(`limit is from 1 to ${SQL_ROWS_MAX} (got ${show(limit)}).`);
      demand.limit = limit;
    }
    return rowsOf(await this.#call(demand));
  }

  /**
   * Run one statement (`INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`…). Gives the rows changed.
   * @param {string} sql @param {Record<string, unknown> | null} [params] @returns {Promise<number>}
   */
  async execute(sql, params) {
    const said = await this.#call({ op: "execute", sql: textOf(sql, "sql.execute(sql, params)"), params: named(params, "sql.execute(sql, params)") });
    return Number(said.rowcount ?? 0);
  }

  /**
   * All or nothing: `await ctx.db.sql.transaction((tx) => { tx.execute(…); tx.execute(…); })`. The statements leave
   * together when the function ends (nothing leaves if it throws). Gives the `Rows` of each statement.
   * @param {(tx: Transaction) => unknown} work @returns {Promise<Rows[]>}
   */
  async transaction(work) {
    if (typeof work !== "function") {
      throw new QueryError('sql.transaction(…) takes a function that queues the statements: await ctx.db.sql.transaction((tx) => { tx.execute("…", { … }); }).');
    }
    const tx = new Transaction();
    await work(tx);
    if (tx._statements.length) {
      const said = await this.#call({ op: "batch", statements: tx._statements });
      tx.results = (said.results ?? []).map(rowsOf);
    }
    return tx.results;
  }

  /** The tables of the bot. @returns {Promise<string[]>} */
  async tables() {
    return [...(await this.#call({ op: "tables" })).tables];
  }

  async #call(demand) {
    if (this._transport === null) throw new DatabaseNotAvailable("This run has no SQL database: ask Technas to open it to your account.");
    return this._transport(demand);
  }
}


// ── The graph of the bot (`ctx.db.graph`) ────────────────────────────────────

export const GRAPH_DEPTH_MAX = 6;

/** A node of `ctx.db.graph`: `label`, `key`, `props` (and `depth` when found by `neighbors`). */
export class Node {
  /** @param {string} label @param {string} key @param {Record<string, unknown>} [props] @param {number} [depth] */
  constructor(label, key, props = {}, depth = 0) {
    this.label = label;
    this.key = key;
    this.props = { ...(isObject(props) ? props : {}) };
    this.depth = depth;
  }

  /** One of its props, or `fallback`: `node.get("level", "A1")`. */
  get(name, fallback = null) {
    return Object.hasOwn(this.props, name) ? this.props[name] : fallback;
  }

  /** The same node (same label, same key), whatever its props. */
  equals(other) {
    return other instanceof Node && other.label === this.label && other.key === this.key;
  }
}

/** The nodes of a shortest path, in order; `edges` holds the type of each link between them. */
export class Path extends Array {
  static get [Symbol.species]() {
    return Array;
  }

  /** @param {Node[]} [nodes] @param {string[]} [edges] */
  constructor(nodes = [], edges = []) {
    super();
    for (const node of nodes) this.push(node);
    /** @type {string[]} */
    this.edges = [...edges];
  }
}

const nodeOf = (said) => (said ? new Node(said.label, said.key, said.props, Number(said.depth ?? 0)) : null);

const keyOf = (key, where) => {
  if (typeof key !== "string" && typeof key !== "number") throw new QueryError(`${where}: the key of a node is a text or a number, received ${show(key)}.`);
  return String(key);
};

function refOf(node) {
  if (node instanceof Node) return [node.label, node.key];
  if (Array.isArray(node) && node.length === 2) return [node[0], keyOf(node[1], "A node")];
  throw new QueryError(`A node is [label, key] or a Node (got ${show(node)}).`);
}

// `neighbors(node, "KNOWS", { depth: 2 })` and `neighbors(node, { depth: 2 })` are both read.
function typeAndOptions(type, options, known, where) {
  if (isPlain(type) && options === undefined) [type, options] = [null, type];
  const read = optionsOf(options, ["type", ...known], where);
  return { ...read, type: type ?? read.type ?? null };
}

/**
 * `ctx.db.graph`: the graph of the bot. `mergeNode("Student", key, { level: "B1" })`,
 * `mergeEdge(["Student", a], "KNOWS", ["Student", b])`, `neighbors(["Student", a], "KNOWS", { depth: 2 })`,
 * `shortestPath(a, b)`. Depth 6 at most, 1,000 nodes returned, 2 s.
 */
export class Graph {
  /** @internal Given by the database: `ctx.db.graph`. */
  constructor(transport = null) {
    /** @internal */
    this._transport = typeof transport === "function" ? transport : null;
  }

  /**
   * Create the node or merge `props` into it; `{ inc: { seen: 1 } }` adds to counters.
   * @param {string} label @param {string | number} key @param {Record<string, unknown> | null} [props]
   * @param {{ inc?: Record<string, number> }} [options] @returns {Promise<Node>}
   */
  async mergeNode(label, key, props, options) {
    const { inc } = optionsOf(options, ["inc"], "graph.mergeNode(label, key, props, options)");
    return nodeOf((await this.#call({ op: "merge_node", label, key: keyOf(key, "graph.mergeNode(label, key)"),
      props: named(props, "graph.mergeNode(label, key, props)"), inc: incOf(inc) })).node);
  }

  /**
   * Link two nodes (created if missing); one link per (source, type, target), its `props` merged.
   * @returns {Promise<{ from: [string, string], type: string, to: [string, string], props: Record<string, unknown> }>}
   */
  async mergeEdge(source, type, target, props, options) {
    const { inc } = optionsOf(options, ["inc"], "graph.mergeEdge(source, type, target, props, options)");
    return (await this.#call({ op: "merge_edge", from: refOf(source), type, to: refOf(target),
      props: named(props, "graph.mergeEdge(source, type, target, props)"), inc: incOf(inc) })).edge;
  }

  /** Delete the node and its links. Gives 1, or 0 if it was not there. @returns {Promise<number>} */
  async deleteNode(label, key) {
    return Number((await this.#call({ op: "delete_node", label, key: keyOf(key, "graph.deleteNode(label, key)") })).deleted);
  }

  /** Delete one link. Gives 1, or 0 if it was not there. @returns {Promise<number>} */
  async deleteEdge(source, type, target) {
    return Number((await this.#call({ op: "delete_edge", from: refOf(source), type, to: refOf(target) })).deleted);
  }

  /** One node, or null. @returns {Promise<Node | null>} */
  async node(label, key) {
    return nodeOf((await this.#call({ op: "node", label, key: keyOf(key, "graph.node(label, key)") })).node);
  }

  /**
   * The nodes of a label, `where` their props equal the values given.
   * @param {string} label @param {Record<string, unknown> | null} [where] @param {{ limit?: number }} [options]
   * @returns {Promise<Node[]>}
   */
  async nodes(label, where, options) {
    if (where !== undefined && where !== null && !isPlain(where)) throw new QueryError(`graph.nodes(label, where): where is an object of props, e.g. { level: "B1" }, received ${show(where)}.`);
    const { limit } = optionsOf(options, ["limit"], "graph.nodes(label, where, options)");
    const demand = { op: "nodes", label, where: { ...(where ?? {}) } };
    if (limit !== undefined && limit !== null) demand.limit = limit;
    return (await this.#call(demand)).nodes.map(nodeOf);
  }

  /**
   * The nodes reached from `node` in `depth` hops at most (`direction`: "out", "in" or "both"), nearest first;
   * each carries its `depth`.
   * @param {Node | [string, string | number]} node @param {string | string[] | null} [type]
   * @param {{ direction?: "out" | "in" | "both", depth?: number, label?: string, limit?: number }} [options]
   * @returns {Promise<Node[]>}
   */
  async neighbors(node, type, options) {
    const read = typeAndOptions(type, options, ["direction", "depth", "label", "limit"], "graph.neighbors(node, type, options)");
    const demand = { op: "neighbors", node: refOf(node), type: read.type, direction: read.direction ?? "out", depth: read.depth ?? 1, label: read.label ?? null };
    if (read.limit !== undefined && read.limit !== null) demand.limit = read.limit;
    return (await this.#call(demand)).nodes.map(nodeOf);
  }

  /**
   * The nodes of a shortest path, or null if none within `maxHops` (6 at most).
   * @param {Node | [string, string | number]} source @param {Node | [string, string | number]} target
   * @param {string | string[] | null} [type] @param {{ direction?: "out" | "in" | "both", maxHops?: number }} [options]
   * @returns {Promise<Path | null>}
   */
  async shortestPath(source, target, type, options) {
    const read = typeAndOptions(type, options, ["direction", "maxHops"], "graph.shortestPath(source, target, type, options)");
    const said = await this.#call({ op: "shortest_path", from: refOf(source), to: refOf(target), type: read.type,
      direction: read.direction ?? "out", max_hops: read.maxHops ?? GRAPH_DEPTH_MAX });
    if (said.path === null || said.path === undefined) return null;
    return new Path(said.path.map(nodeOf), said.edges ?? []);
  }

  /** `{ nodes, edges, nodesMax, edgesMax }`. @returns {Promise<{ nodes: number, edges: number, nodesMax: number, edgesMax: number }>} */
  async count() {
    const said = await this.#call({ op: "count" });
    return { nodes: Number(said.nodes), edges: Number(said.edges), nodesMax: Number(said.nodes_max), edgesMax: Number(said.edges_max) };
  }

  async #call(demand) {
    if (this._transport === null) throw new DatabaseNotAvailable("This run has no graph: ask Technas to open it to your account.");
    return this._transport(given(demand));
  }
}

function incOf(inc) {
  if (inc === undefined || inc === null) return null;
  if (!isPlain(inc) || !Object.values(inc).every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new QueryError(`inc takes numbers by name, e.g. { inc: { times: 1 } }, received ${show(inc)}.`);
  }
  return Object.keys(inc).length ? { ...inc } : null;
}


// ── The database of the bot ──────────────────────────────────────────────────

/**
 * The databases of your bot: `ctx.db.document` (documents: `ctx.db.collection("sessions")` is the same),
 * `ctx.db.cache` (key → value, fast), `ctx.db.sql` (tables), `ctx.db.graph` (nodes and links). Nothing else can
 * read them.
 */
export class Database {
  /** @internal Given by the context: `ctx.db`. In a test: `bot.testDb`, or `new MemoryDatabase()`. */
  constructor(transport = null, cache = null, sql = null, graph = null, history = null) {
    /** @internal */
    this._transport = typeof transport === "function" ? transport : null;
    /** @internal */
    this._history = new History(history);
    /** @internal */
    this._cache = new Cache(cache);
    /** @internal */
    this._sql = new Sql(sql);
    /** @internal */
    this._graph = new Graph(graph);
  }

  /** The documents of the bot: `ctx.db.document.collection("sessions")`. @returns {Database} */
  get document() {
    return this;
  }

  /** The fast key → value store of the bot. @returns {Cache} */
  get cache() {
    return this._cache;
  }

  /** The conversation with the person of this turn (`ctx.history` is the same). @returns {History} */
  get history() {
    return this._history;
  }

  /** The relational database of the bot (PostgreSQL at Technas). @returns {Sql} */
  get sql() {
    return this._sql;
  }

  /** The graph of the bot: nodes, links, neighbours, shortest paths. @returns {Graph} */
  get graph() {
    return this._graph;
  }

  /** One collection, by its name (lower case, digits and _, 1 to 40, starting with a letter). @returns {Collection} */
  collection(name) {
    if (typeof name !== "string" || !COLLECTION_RE.test(name)) {
      throw new QueryError(`A collection is named in lower case, digits and _, 1 to 40 characters, starting with a letter, e.g. "sessions" (got ${show(name)}).`);
    }
    return new Collection(this, name);
  }

  /** Every collection of the bot and how many documents it holds: `{ sessions: 12 }`. @returns {Promise<Record<string, number>>} */
  async collections() {
    const found = {};
    for (const one of (await this._call({ op: "collections" })).collections) found[one.name] = Number(one.count);
    return found;
  }

  /** Delete everything the person of this turn left in the bot, in every collection. Gives how many. @returns {Promise<number>} */
  async forgetPerson() {
    return Number((await this._call({ op: "forget_person" })).deleted);
  }

  /** @internal */
  async _call(demand) {
    if (this._transport === null) {
      throw new DatabaseNotAvailable("This run has no database: deploy the bot again (it was deployed before ctx.db existed), or ask Technas to open it to your account.");
    }
    return this._transport(demand);
  }
}

// Each call goes to Technas, the token in a header (never in the address).
function overHttp(url, token) {
  return async (demand) => {
    let response;
    let text;
    try {
      response = await fetch(url, {
        method: "POST", body: JSON.stringify(demand), signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "User-Agent": USER_AGENT },
      });
      text = await response.text();
    } catch (error) {
      throw new DatabaseUnavailable(`Technas could not be reached (${error?.name ?? "Error"}): try again.`);
    }
    if (!response.ok) {
      let said = null;
      try {
        said = JSON.parse(text || "{}");
      } catch { /* not JSON: the status says it */ }
      if (!isObject(said)) said = {};
      const code = String(said.error || "");
      const Kind = Object.hasOwn(ERRORS, code) ? ERRORS[code] : response.status >= 500 ? DatabaseUnavailable : DatabaseError;
      throw new Kind(String(said.message || `the database answered ${response.status}`), code || null);
    }
    try {
      return JSON.parse(text || "{}");
    } catch {
      throw new DatabaseUnavailable("Technas could not be reached (SyntaxError): try again.");
    }
  };
}

/** @internal The database of a run, from what the hosted function received (`ctx.documents`), or one that says why not. */
export function databaseFromContext(access) {
  if (isObject(access) && typeof access.url === "string" && typeof access.jeton === "string") {
    const more = ["cache", "sql", "graph", "historique"].map((kind) => (typeof access[kind] === "string" ? overHttp(access[kind], access.jeton) : null));
    return new Database(overHttp(access.url, access.jeton), ...more);
  }
  return new Database(null);
}


// ── The database in memory, for your tests ───────────────────────────────────

function getPath(document, path) {
  let here = document;
  for (const part of path.split(".")) {
    if (Array.isArray(here)) {
      if (!/^\d+$/.test(part) || Number(part) >= here.length) return [false, null];
      here = here[Number(part)];
    } else if (isObject(here) && Object.hasOwn(here, part)) here = here[part];
    else return [false, null];
  }
  return [true, here];
}

// The same JSON value: the same texts, numbers, lists in order, objects key by key.
function same(a, b) {
  if (a === b) return true;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const [mine, theirs] = [Object.keys(a), Object.keys(b)];
  return mine.length === theirs.length && mine.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function comparable(a, b) {
  if (typeof a === "boolean" || typeof b === "boolean") return typeof a === "boolean" && typeof b === "boolean";
  return (typeof a === "number" && typeof b === "number") || (typeof a === "string" && typeof b === "string");
}

const COMPARE = { $gt: (x, y) => x > y, $gte: (x, y) => x >= y, $lt: (x, y) => x < y, $lte: (x, y) => x <= y };

function matchesValue(present, value, condition) {
  const candidates = present ? [value, ...(Array.isArray(value) ? value : [])] : [null];
  if (isObject(condition) && !Array.isArray(condition) && Object.keys(condition).length && Object.keys(condition).every((key) => key.startsWith("$"))) {
    for (const [op, wanted] of Object.entries(condition)) {
      if (op === "$exists") {
        if (present !== wanted) return false;
      } else if (op === "$eq") {
        if (!candidates.some((c) => same(c, wanted))) return false;
      } else if (op === "$ne") {
        if (candidates.some((c) => same(c, wanted))) return false;
      } else if (op === "$in") {
        if (!candidates.some((c) => wanted.some((w) => same(c, w)))) return false;
      } else if (op === "$nin") {
        if (candidates.some((c) => wanted.some((w) => same(c, w)))) return false;
      } else if (Object.hasOwn(COMPARE, op)) {
        if (!(present && candidates.some((c) => comparable(c, wanted) && COMPARE[op](c, wanted)))) return false;
      } else throw new QueryError(`unknown condition ${show(op)}`);
    }
    return true;
  }
  return candidates.some((c) => same(c, condition));
}

function matches(row, wire) {
  for (const [key, condition] of Object.entries(wire)) {
    if (key === "$or") {
      if (!condition.some((choice) => matches(row, choice))) return false;
    } else if (key === "$and") {
      if (!condition.every((choice) => matches(row, choice))) return false;
    } else if (key === RESERVED) {
      if (!matchesValue(true, row.id, condition)) return false;
    } else if (!matchesValue(...getPath(row.document, key), condition)) return false;
  }
  return true;
}

function apply(before, update) {
  const document = clone(before);
  for (const [op, fields] of Object.entries(update)) {
    for (const [path, value] of Object.entries(fields)) {
      const parts = path.split(".");
      let parent = document;
      for (const part of parts.slice(0, -1)) {
        let next = Object.hasOwn(parent, part) ? parent[part] : null;
        if (next === null) {
          if (op === "$unset") {
            parent = null;
            break;
          }
          next = parent[part] = {};
        }
        if (!isObject(next) || Array.isArray(next)) throw new QueryError(`update(…): ${show(path)} goes through a value that is not an object.`);
        parent = next;
      }
      if (parent === null) continue;
      const leaf = parts[parts.length - 1];
      const had = Object.hasOwn(parent, leaf);
      if (op === "$set") parent[leaf] = clone(value);
      else if (op === "$unset") delete parent[leaf];
      else if (op === "$inc") {
        const was = had ? parent[leaf] : 0;
        if (typeof was !== "number") throw new QueryError(`update(…): Inc on ${show(path)}, which is not a number.`);
        parent[leaf] = was + value;
      } else if (op === "$push") {
        if (!had) parent[leaf] = [];
        if (!Array.isArray(parent[leaf])) throw new QueryError(`update(…): Push on ${show(path)}, which is not a list.`);
        parent[leaf].push(clone(value));
      }
    }
  }
  return document;
}

// The order of values of different kinds: nothing, numbers, booleans, texts, the rest.
function sortKey([present, value]) {
  if (!present || value === null) return [0, 0];
  if (typeof value === "boolean") return [2, Number(value)];
  if (typeof value === "number") return [1, value];
  if (typeof value === "string") return [3, value];
  return [4, JSON.stringify(value)];
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const compareKeys = (a, b) => compare(a[0], b[0]) || compare(a[1], b[1]);
const isoOf = (seconds) => (seconds === null ? null : new Date(seconds * 1000).toISOString());

const GRAPH_NODES_PER_BOT = 100_000;
const GRAPH_EDGES_PER_BOT = 500_000;
const GRAPH_VISITS_MAX = 10_000;
const GRAPH_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const STORE = Symbol("store");

function graphName(value, what) {
  if (typeof value !== "string" || !GRAPH_NAME_RE.test(value)) {
    throw new QueryError(`${what}: letters, digits and _, 40 at most, not starting with a digit (got ${show(value)}).`, "invalid_request");
  }
  return value;
}

function graphProps(old, props, inc) {
  const made = { ...old, ...(props ?? {}) };
  for (const [key, n] of Object.entries(inc ?? {})) made[key] = (typeof made[key] === "number" ? made[key] : 0) + n;
  if (JSON.stringify(made).length > 64 * 1024) throw new QueryError("props: 64 KB at most.", "invalid_request");
  return made;
}

// SQLite of this Node, when it has one (22.13 and later; from 22.5 behind --experimental-sqlite).
let sqliteModule;
async function sqlite() {
  if (sqliteModule === undefined) {
    try {
      sqliteModule = await import("node:sqlite");
    } catch {
      sqliteModule = null;
    }
  }
  return sqliteModule;
}

// The values of one statement, as SQLite binds them: only the names the text uses, a list as its JSON text.
function sqliteParams(text, params) {
  const bound = {};
  const used = new Set([...text.replace(/'(?:[^']|'')*'/g, "''").matchAll(/(?<![:\w])[:@$]([A-Za-z_][A-Za-z0-9_]*)/g)].map((found) => found[1]));
  for (const name of used) {
    if (!Object.hasOwn(params, name)) throw new QueryError(`The statement uses :${name}, and no value was given for it.`, "sql_error");
    const value = params[name];
    if (Array.isArray(value)) bound[name] = JSON.stringify(value);
    else if (typeof value === "boolean") bound[name] = Number(value);
    else if (value === null || typeof value === "string" || typeof value === "number") bound[name] = value;
    else throw new QueryError(`:${name} is a text, a number, true, false, null or a list (got ${kindOf(value)}).`, "sql_error");
  }
  return bound;
}

/**
 * The database of your tests: in memory, the same limits as Technas, nothing leaves your machine.
 *
 * `bot.testDb` is one, shared by the turns you play with `bot.testMessage(…)`. `clear()` empties it, `now` moves
 * the clock (a document past its `ttlDays` is gone). `sql` runs on the SQLite of Node (22.13 and later).
 */
export class MemoryDatabase extends Database {
  #store;
  #person;

  /** Does this Node have the SQLite that `sql` runs on in memory (Node 22.13 and later). @returns {Promise<boolean>} */
  static async sqlAvailable() {
    return (await sqlite()) !== null;
  }

  constructor(view = null) {
    super(null);
    // What every view shares: the documents by collection, the cache, the graph, SQLite, the ids, the clock.
    this.#store = view?.[STORE] ?? { rows: new Map(), keys: new Map(), turns: new Map(), nodes: new Map(), edges: new Map(), sqlite: null, ids: 0, now: null };
    this.#person = view?.[STORE] ? String(view.person ?? "") : "";
    this._transport = async (demand) => this.#serve(demand);
    this._cache = new Cache(async (demand) => this.#serveCache(demand));
    this._history = new History(async (demand) => this.#serveHistory(demand));
    this._sql = new Sql(async (demand) => this.#serveSql(demand));
    this._graph = new Graph(async (demand) => this.#serveGraph(demand));
  }

  /** The clock of the database, in seconds since 1970; null follows the real time. @type {number | null} */
  get now() {
    return this.#store.now;
  }

  set now(seconds) {
    if (seconds !== null && !(typeof seconds === "number" && Number.isFinite(seconds))) {
      throw new QueryError(`now is a number of seconds since 1970, or null to follow the real time, received ${show(seconds)}.`);
    }
    this.#store.now = seconds;
  }

  /** Forget every document, every cache key, every table and the graph. */
  clear() {
    const store = this.#store;
    store.rows.clear();
    store.keys.clear();
    store.turns?.clear();
    store.nodes.clear();
    store.edges.clear();
    store.sqlite?.close();
    store.sqlite = null;
  }

  /** @internal The database of a run on this machine, over what the last one left (`local_db.mjs`). */
  static _over(store, person) {
    return new MemoryDatabase({ [STORE]: store, person });
  }

  /** The history a person has with the bot in your tests: `await bot.testDb.historyOf("22890000000").read()`. @returns {History} */
  historyOf(person) {
    return this._for(String(person)).history;
  }

  /** @internal The same documents, seen by the turn of one person (`forgetPerson` forgets hers). */
  _for(person) {
    return new MemoryDatabase({ [STORE]: this.#store, person });
  }

  #time() {
    return this.#store.now ?? Date.now() / 1000;
  }

  #alive(collection) {
    const moment = this.#time();
    const rows = (this.#store.rows.get(collection) ?? []).filter((row) => row.expires === null || row.expires > moment);
    if (this.#store.rows.has(collection)) this.#store.rows.set(collection, rows);
    return rows;
  }

  #wire(row) {
    return { id: row.id, created: isoOf(row.created), expires: isoOf(row.expires), document: clone(row.document) };
  }

  #serve(asked) {
    const demand = clone(asked);          // what crosses the wire, exactly
    const store = this.#store;
    const { op, collection: name } = demand;
    if (op === "collections") {
      return { collections: [...store.rows.keys()].sort().map((n) => ({ name: n, count: this.#alive(n).length })).filter((one) => one.count) };
    }
    if (op === "forget_person") {
      if (!this.#person) throw new QueryError("forgetPerson: this turn has no person.");
      let gone = 0;
      for (const [n, rows] of store.rows) {
        const kept = rows.filter((row) => row.person !== this.#person);
        gone += rows.length - kept.length;
        store.rows.set(n, kept);
      }
      return { deleted: gone };
    }
    const rows = this.#alive(name);
    const wanted = demand.filter ?? {};
    if (op === "insert") {
      if (!rows.length && [...store.rows.keys()].filter((n) => n !== name && this.#alive(n).length).length >= MAX_COLLECTIONS) {
        throw new LimitReached(`${MAX_COLLECTIONS} collections at most per bot.`);
      }
      if (rows.length >= MAX_DOCUMENTS_PER_COLLECTION) {
        throw new LimitReached(`${thousands(MAX_DOCUMENTS_PER_COLLECTION)} documents at most per collection: delete old ones, or give them a lifetime (ttlDays).`);
      }
      const moment = this.#time();
      const ttl = demand.ttl_days ?? null;
      store.ids += 1;
      const row = { id: `${Math.trunc(moment).toString(16).padStart(8, "0")}${store.ids.toString(16).padStart(16, "0")}`, created: Math.trunc(moment),
        expires: ttl === null ? null : moment + ttl * 86400, person: this.#person, document: demand.document ?? {} };
      rows.push(row);
      store.rows.set(name, rows);
      return this.#wire(row);
    }
    if (op === "get") {
      const found = rows.find((row) => row.id === demand.id);
      return { document: found ? this.#wire(found) : null };
    }
    const chosen = rows.filter((row) => matches(row, wanted));
    if (op === "find") {
      const keys = demand.sort ?? [[RESERVED, 1]];
      const keyOfRow = (row, key) => (key === RESERVED ? [row.created, row.id] : sortKey(getPath(row.document, key)));
      chosen.sort((a, b) => {
        for (const [key, way] of keys) {
          const order = compareKeys(keyOfRow(a, key), keyOfRow(b, key)) * (way === -1 ? -1 : 1);
          if (order) return order;
        }
        return 0;
      });
      const [skip, limit] = [demand.skip ?? 0, demand.limit ?? DEFAULT_LIMIT];
      return { documents: chosen.slice(skip, skip + limit).map((row) => this.#wire(row)) };
    }
    if (op === "count") return { count: chosen.length };
    if (op === "update") {
      if (chosen.length > MAX_UPDATED) throw new QueryError(`update: more than ${MAX_UPDATED} documents match: narrow the filter.`);
      const changed = chosen.map((row) => [row, apply(row.document, demand.update)]);
      for (const [, after] of changed) {
        if (sizeOf(after) > MAX_DOCUMENT_BYTES) {
          throw new DocumentTooLarge(`A document would weigh ${thousands(sizeOf(after))} bytes as JSON, ${thousands(MAX_DOCUMENT_BYTES)} at most: nothing was changed.`);
        }
      }
      for (const [row, after] of changed) row.document = after;
      return { modified: changed.length };
    }
    if (op === "delete") {
      store.rows.set(name, rows.filter((row) => !chosen.includes(row)));
      return { deleted: chosen.length };
    }
    if (op === "drop") {
      const gone = (store.rows.get(name) ?? []).length;
      store.rows.delete(name);
      return { deleted: gone };
    }
    throw new QueryError(`unknown operation ${show(op)}`);
  }

  // `ctx.db.cache` in memory, with the same limits as Technas.
  #serveCache(asked) {
    const demand = clone(asked);
    const keys = this.#store.keys;
    const now = this.#time();
    const { op, key } = demand;
    for (const [k, kept] of keys) if (kept.end <= now) keys.delete(k);
    const ttl = demand.ttl_s || CACHE_TTL_DEFAULT_S;
    if (["set", "incr", "lock"].includes(op) && !keys.has(key) && keys.size >= CACHE_KEYS_PER_BOT) {
      throw new LimitReached(`cache: ${thousands(CACHE_KEYS_PER_BOT)} live keys per bot at most`, "limit_reached");
    }
    if (op === "get") return { found: keys.has(key), value: keys.has(key) ? clone(keys.get(key).value) : null };
    if (op === "ttl") return { found: keys.has(key), ttl_s: keys.has(key) ? Math.trunc(keys.get(key).end - now) : null };
    if (op === "unlock" && demand.token !== undefined) {
      const mine = keys.has(key) && keys.get(key).value?.lock === demand.token;
      if (mine) keys.delete(key);
      return { deleted: mine, released: mine };
    }
    if (op === "delete" || op === "unlock") return { deleted: keys.delete(key) };
    if (op === "set") {
      const value = demand.value ?? null;
      if (sizeOf(value) > CACHE_VALUE_MAX_BYTES) throw new DocumentTooLarge(`value: ${thousands(CACHE_VALUE_MAX_BYTES)} bytes at most in JSON`, "too_large");
      if (demand.only_if_absent && keys.has(key)) return { stored: false };
      keys.set(key, { value, end: now + ttl });
      return { stored: true };
    }
    if (op === "lock") {
      if (keys.has(key)) return { acquired: false };
      keys.set(key, { value: demand.token ? { lock: demand.token } : true, end: now + ttl });
      return { acquired: true };
    }
    if (op !== "incr") throw new QueryError(`unknown operation ${show(op)}`);
    const kept = keys.get(key) ?? { value: 0, end: now + ttl };
    if (!Number.isInteger(kept.value)) throw new QueryError("incr: the value of this key is not a whole number", "conflict");
    keys.set(key, { value: kept.value + Math.trunc(demand.by ?? 1), end: demand.renew ? now + ttl : kept.end });
    return { value: keys.get(key).value };
  }

  // `ctx.history` in memory, with the same limits as Technas. turns: person → { turns: […], end }.
  #serveHistory(asked) {
    const demand = clone(asked);
    const kept = (this.#store.turns ??= new Map());
    const person = this.#person;
    const now = this.#time();
    if (!person || person === "schedule") {
      throw new NoConversation("this turn has no person (a scheduled task, a web request): no history", "no_conversation");
    }
    if (kept.has(person) && kept.get(person).end <= now) kept.delete(person);
    const { op } = demand;
    const turns = () => kept.get(person)?.turns ?? [];
    if (op === "read") return { turns: clone(turns().slice(-(demand.limit ?? HISTORY_KEEP_MAX))) };
    if (op === "clear") return { deleted: kept.delete(person) };
    if (op === "replace") kept.delete(person);
    else if (op !== "append") throw new QueryError(`unknown operation ${show(op)}`);
    const added = (demand.turns ?? []).map((turn) => ({ role: turn.role, text: turn.text, at: Math.trunc(now) }));
    if (added.length) {
      kept.set(person, { turns: [...turns(), ...added].slice(-(demand.keep ?? HISTORY_KEEP_DEFAULT)),
        end: now + (demand.ttl_s ?? HISTORY_TTL_DEFAULT_S) });
    }
    return { count: turns().length };
  }

  async #sqlite() {
    if (this.#store.sqlite === null) {
      const found = await sqlite();
      if (found === null) {
        throw new DatabaseNotAvailable(`bot.testDb.sql runs on the SQLite of Node, in memory: it needs Node 22.13 or later (this is Node ${globalThis.process?.versions?.node ?? "?"}; `
          + "from 22.5, start node with --experimental-sqlite). Once deployed, ctx.db.sql works on every Node.");
      }
      this.#store.sqlite = new found.DatabaseSync(this.#store.file?.() ?? ":memory:");
    }
    return this.#store.sqlite;
  }

  // `ctx.db.sql` in memory (SQLite), for tests only: close to PostgreSQL for plain SQL, with the limits of Technas
  // (one statement, parameters, 1,000 rows, 50 per transaction). PostgreSQL-only syntax is to be tried on Technas.
  async #serveSql(asked) {
    const demand = clone(asked);
    const cx = await this.#sqlite();
    if (demand.op === "tables") {
      return { tables: cx.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by 1").all().map((row) => row.name) };
    }
    const statements = demand.op === "batch" ? demand.statements : [demand];
    if (!Array.isArray(statements) || statements.length < 1 || statements.length > SQL_BATCH_MAX) {
      throw new QueryError(`A transaction holds 1 to ${SQL_BATCH_MAX} statements.`, "invalid_request");
    }
    const limit = Math.trunc(demand.limit || SQL_ROWS_MAX);
    const results = [];
    cx.exec("begin");
    try {
      for (const one of statements) {
        const text = one.sql;
        if (typeof text !== "string" || text.trim().replace(/;+$/, "").includes(";") || text.includes("--") || text.includes("/*")) {
          throw new QueryError("One statement per call, without ; or comments.", "invalid_request");
        }
        const params = sqliteParams(text, one.params ?? {});
        const statement = cx.prepare(text);
        const columns = typeof statement.columns === "function" ? statement.columns().map((column) => column.name) : null;
        const reads = columns ? columns.length > 0 : /^\s*(select|values|pragma|explain)\b|\breturning\b/i.test(text) || /^\s*with\b(?![\s\S]*\b(insert|update|delete)\b)/i.test(text);
        const args = Object.keys(params).length ? [params] : [];
        if (reads) {
          const found = statement.all(...args);
          const names = columns ?? Object.keys(found[0] ?? {});
          results.push({ columns: names, rows: found.slice(0, limit).map((row) => names.map((column) => row[column])),
            truncated: found.length > limit, rowcount: Math.min(found.length, limit) });
        } else {
          const ran = statement.run(...args);
          const writes = /^\s*(with\b[\s\S]*?\)\s*)?(insert|update|delete|replace)\b/i.test(text);
          results.push({ columns: [], rows: [], truncated: false, rowcount: writes ? Math.max(Number(ran.changes), 0) : 0 });
        }
      }
      cx.exec("commit");
    } catch (error) {
      cx.exec("rollback");
      if (error instanceof DatabaseError) throw error;
      // A constraint (unique, check, not null, foreign key) is a conflict; the rest is the text of the statement.
      if (typeof error?.code === "string" && error.code.startsWith("ERR_")) {
        throw new QueryError(String(error.message), error.code === "ERR_SQLITE_ERROR" && (Number(error.errcode) & 0xff) === 19 ? "conflict" : "sql_error");
      }
      throw error;
    }
    return demand.op === "batch" ? { results } : results[0];
  }

  // `ctx.db.graph` in memory: the same operations and bounds as Technas (depth 6, 1,000 nodes returned).
  #serveGraph(asked) {
    const demand = clone(asked);
    const { nodes, edges } = this.#store;       // "label key" → { label, key, props } ; "source type target" → { s, t, d, props }
    const { op } = demand;
    const id = (label, key) => `${label}\u0000${key}`;
    const edgeId = (s, type, d) => `${s}\u0001${type}\u0001${d}`;
    const ref = (value, what) => {
      if (!Array.isArray(value)) throw new QueryError(`${what}: a node is [label, key].`, "invalid_request");
      return id(graphName(value[0], what), String(value[1]));
    };
    const pair = (n) => n.split("\u0000");
    const out = (n, depth = 0) => ({ label: pair(n)[0], key: pair(n)[1], props: clone(nodes.get(n)?.props ?? {}), depth });
    const ensure = (n) => {
      if (nodes.has(n)) return;
      if (nodes.size >= GRAPH_NODES_PER_BOT) throw new LimitReached(`${thousands(GRAPH_NODES_PER_BOT)} nodes at most per bot.`, "limit_reached");
      nodes.set(n, { label: pair(n)[0], key: pair(n)[1], props: {} });
    };
    const bound = (name, fallback, top) => {
      const value = demand[name] ?? fallback;
      if (!Number.isInteger(value) || value < 1 || value > top) throw new QueryError(`${name} is from 1 to ${top} (got ${show(value)}).`, "invalid_request");
      return value;
    };
    const order = (a, b) => compare(pair(a)[0], pair(b)[0]) || compare(pair(a)[1], pair(b)[1]);
    const types = typeof demand.type === "string" ? [demand.type] : demand.type ?? null;
    const direction = demand.direction || "out";
    if (!["out", "in", "both"].includes(direction)) throw new QueryError("direction: out, in or both.", "invalid_request");
    const steps = (frontier) => {
      const found = [];
      for (const { s, t, d } of edges.values()) {
        if (types && types.length && !types.includes(t)) continue;
        if (direction !== "in" && frontier.includes(s)) found.push([s, t, d]);
        if (direction !== "out" && frontier.includes(d)) found.push([d, t, s]);
      }
      return found;
    };
    if (op === "merge_node") {
      const n = id(graphName(demand.label, "label"), String(demand.key));
      ensure(n);
      nodes.get(n).props = graphProps(nodes.get(n).props, demand.props, demand.inc);
      return { node: out(n) };
    }
    if (op === "merge_edge") {
      const [s, d] = [ref(demand.from, "from"), ref(demand.to, "to")];
      const type = graphName(demand.type, "type");
      const e = edgeId(s, type, d);
      ensure(s);
      ensure(d);
      edges.set(e, { s, t: type, d, props: graphProps(edges.get(e)?.props ?? {}, demand.props, demand.inc) });
      return { edge: { from: pair(s), type, to: pair(d), props: clone(edges.get(e).props) } };
    }
    if (op === "delete_node") {
      const n = id(demand.label, String(demand.key));
      for (const [e, edge] of edges) if (edge.s === n || edge.d === n) edges.delete(e);
      return { deleted: nodes.delete(n) ? 1 : 0 };
    }
    if (op === "delete_edge") return { deleted: edges.delete(edgeId(ref(demand.from, "from"), demand.type, ref(demand.to, "to"))) ? 1 : 0 };
    if (op === "node") {
      const n = id(demand.label, String(demand.key));
      return { node: nodes.has(n) ? out(n) : null };
    }
    if (op === "nodes") {
      const limit = bound("limit", SQL_ROWS_MAX, SQL_ROWS_MAX);
      const where = Object.entries(demand.where ?? {});
      const found = [...nodes].filter(([, node]) => node.label === demand.label && where.every(([k, v]) => same(node.props[k] ?? null, v)))
        .map(([n]) => n).sort(order);
      return { nodes: found.slice(0, limit).map((n) => out(n)), truncated: found.length > limit };
    }
    if (op === "neighbors") {
      const [start, depth] = [ref(demand.node, "node"), bound("depth", 1, GRAPH_DEPTH_MAX)];
      const limit = bound("limit", SQL_ROWS_MAX, SQL_ROWS_MAX);
      const seen = new Map([[start, 0]]);
      let frontier = [start];
      for (let level = 1; level <= depth; level++) {
        const next = [];
        for (const [, , d] of steps(frontier)) {
          if (!seen.has(d) && seen.size < GRAPH_VISITS_MAX) {
            seen.set(d, level);
            next.push(d);
          }
        }
        frontier = next;
      }
      const found = [...seen].filter(([n, level]) => level && [null, undefined, pair(n)[0]].includes(demand.label))
        .sort((a, b) => a[1] - b[1] || order(a[0], b[0]));
      return { nodes: found.slice(0, limit).map(([n, level]) => out(n, level)), truncated: found.length > limit };
    }
    if (op === "shortest_path") {
      const [start, end, hops] = [ref(demand.from, "from"), ref(demand.to, "to"), bound("max_hops", GRAPH_DEPTH_MAX, GRAPH_DEPTH_MAX)];
      const parents = new Map([[start, null]]);
      let frontier = [start];
      for (let hop = 0; hop < hops && !parents.has(end) && frontier.length; hop++) {
        const next = [];
        for (const [s, t, d] of steps(frontier)) {
          if (!parents.has(d)) {
            parents.set(d, [s, t]);
            next.push(d);
          }
        }
        frontier = next;
      }
      if (!parents.has(end) || !nodes.has(start)) return { path: null, edges: [] };
      const [path, kinds] = [[end], []];
      while (parents.get(path[path.length - 1]) !== null) {
        const [before, t] = parents.get(path[path.length - 1]);
        kinds.push(t);
        path.push(before);
      }
      return { path: path.reverse().map((n) => out(n)), edges: kinds.reverse() };
    }
    return { nodes: nodes.size, edges: edges.size, nodes_max: GRAPH_NODES_PER_BOT, edges_max: GRAPH_EDGES_PER_BOT };
  }
}

/** Which links to follow in a graph (`direction`). */
export const Direction = Object.freeze({
  /** From the node. The default. */
  OUT: "out",
  /** To the node. */
  IN: "in",
  BOTH: "both",
});
