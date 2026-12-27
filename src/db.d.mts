// `technas/db`: the documents of your bot, kept by Technas, read and written from `ctx.db`. See db.mjs.
//
//   import { Desc, Gte, Push, Set, Where } from "technas/db";
//   const sessions = ctx.db.collection("sessions");
//   await sessions.insert({ student: message.sender, score: 15 }, { ttlDays: 7 });
//   const last = await sessions.find(new Where({ student: message.sender }), { sort: new Desc("created_at"), limit: 20 });
//
// Also: ctx.db.cache (key → value that expires), ctx.db.sql (tables), ctx.db.graph (nodes and links).
// In your tests: bot.testDb (a MemoryDatabase, the same rules and limits).

/** The limits Technas holds (the same in the database in memory of your tests). */
export declare const MAX_DOCUMENT_BYTES: number;
export declare const MAX_RESULTS: number;
export declare const DEFAULT_LIMIT: number;
export declare const MAX_SKIP: number;
export declare const MAX_COLLECTIONS: number;
export declare const MAX_DOCUMENTS_PER_COLLECTION: number;
export declare const MAX_UPDATED: number;
export declare const MAX_TTL_DAYS: number;
export declare const MAX_LIST: number;
export declare const CACHE_TTL_DEFAULT_S: number;
export declare const CACHE_TTL_MAX_S: number;
export declare const CACHE_VALUE_MAX_BYTES: number;
export declare const CACHE_KEY_MAX: number;
export declare const CACHE_KEYS_PER_BOT: number;
export declare const HISTORY_KEEP_DEFAULT: number;
export declare const HISTORY_KEEP_MAX: number;
export declare const HISTORY_TURNS_PER_CALL: number;
export declare const HISTORY_TEXT_MAX: number;
export declare const HISTORY_TTL_DEFAULT_S: number;
export declare const HISTORY_TTL_MAX_S: number;
export declare const SQL_ROWS_MAX: number;
export declare const SQL_BATCH_MAX: number;
export declare const SQL_TIMEOUT_MS: number;
export declare const GRAPH_DEPTH_MAX: number;

/** What JSON writes. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** The codes of a `DatabaseError`: what was refused here (`invalid_request`…), or what Technas answered. */
export type DatabaseErrorCode = "database_error" | "invalid_request" | "document_too_large" | "limit_reached" | "quota_exceeded"
  | "unavailable" | "timeout" | "not_available" | "unauthorized" | "not_found" | "request_too_large" | "too_large" | "conflict"
  | "sql_error" | "forbidden" | "rate_limited" | (string & {});

/** Something the database of the bot refused or could not do. `code` is stable, the message says why. */
export declare class DatabaseError extends Error {
  static readonly code: DatabaseErrorCode;
  readonly code: DatabaseErrorCode;
  constructor(message: string, code?: DatabaseErrorCode | null);
}
/** A query, a document or a change that the database does not take: the message says what to change. */
export declare class QueryError extends DatabaseError {}
/** A document weighs more than 32 KB as JSON: keep ids rather than texts. */
export declare class DocumentTooLarge extends DatabaseError {}
/** 20 collections per bot, or 10,000 documents per collection: delete old ones, or give them `ttlDays`. */
export declare class LimitReached extends DatabaseError {}
/** The quota of the account is used up (bytes kept, or operations of the day). */
export declare class QuotaExceeded extends DatabaseError {}
/** Technas could not answer in time: try again in a moment. */
export declare class DatabaseUnavailable extends DatabaseError {}
/** This run has no database: the bot was deployed before `ctx.db` existed (deploy again), or it is not opened yet. */
export declare class DatabaseNotAvailable extends DatabaseError {}

declare class Condition {
  readonly value: unknown;
}
/** Greater than: `new Where({ score: new Gt(10) })`. */
export declare class Gt extends Condition { constructor(value: unknown); }
/** Greater than or equal: `new Where({ score: new Gte(10) })`. */
export declare class Gte extends Condition { constructor(value: unknown); }
/** Less than: `new Where({ score: new Lt(10) })`. */
export declare class Lt extends Condition { constructor(value: unknown); }
/** Less than or equal: `new Where({ score: new Lte(10) })`. */
export declare class Lte extends Condition { constructor(value: unknown); }
/** Not equal: `new Where({ kind: new Ne("test") })`. */
export declare class Ne extends Condition { constructor(value: unknown); }
/** One of these values: `new Where({ kind: new In("test", "exam") })` (or one array), 100 at most. */
export declare class In extends Condition { constructor(...values: unknown[]); }
/** None of these values: `new Where({ kind: new NotIn("draft") })`. */
export declare class NotIn extends In {}
/** The field is there (`new Exists()`) or not (`new Exists(false)`). */
export declare class Exists extends Condition { constructor(present?: boolean); }

/** A value to equal, or a condition: `new Gte(10)`, `new In("a", "b")`, `new Exists(false)`. */
export type FieldCondition = Gt | Gte | Lt | Lte | Ne | In | NotIn | Exists | unknown;

/**
 * Which documents: every field given must match. `new Where()` matches every document of the collection.
 * `new Where({ student: "22890000000", score: new Gte(10) })`; `level__name` names the field `name` inside `level`;
 * `new Where({ id: doc.id })`: one document, by its id.
 */
export declare class Where {
  readonly fields: Record<string, FieldCondition>;
  constructor(fields?: Record<string, FieldCondition>);
  /** A field named with dots, as it is written in the document: `Where.field("level.name", "B1")`. */
  static field(path: string, value: FieldCondition): Where;
}
/** Any of these: `new Or(new Where({ kind: "test" }), new Where({ kind: "exam", score: new Gte(10) }))`. */
export declare class Or {
  readonly choices: Array<Where | Or>;
  constructor(...choices: Array<Where | Or>);
}
export type Filter = Where | Or;

/** Smallest first: `{ sort: new Asc("score") }`. `new Asc("created_at")`: oldest first (the default). */
export declare class Asc {
  readonly field: string;
  constructor(field: string);
}
/** Largest first: `{ sort: new Desc("score") }`. `new Desc("created_at")`: newest first. */
export declare class Desc {
  readonly field: string;
  constructor(field: string);
}
export type SortOrder = Asc | Desc | Array<Asc | Desc>;

declare class Change {
  readonly fields: Record<string, unknown>;
}
/** Give fields a value: `new Set({ score: 16, level__name: "B2" })`. In a file that also uses the Set of JavaScript: `import { Set as SetFields } from "technas/db"`. */
export declare class Set extends Change { constructor(fields: Record<string, unknown>); }
/** Add to a number: `new Inc({ tries: 1 })`, `new Inc({ credits: -2 })`. */
export declare class Inc extends Change { constructor(fields: Record<string, number>); }
/** Add one value at the end of a list (the list is created): `new Push({ answers: { q: "q3", given: "b" } })`. */
export declare class Push extends Change { constructor(fields: Record<string, unknown>); }
/** Remove fields: `new Unset("draft", "level__name")`. */
export declare class Unset extends Change { constructor(...names: string[]); }
export type DocumentChange = Set | Unset | Inc | Push;

/** One document, read-only. */
export declare class Document {
  /** The id Technas gave. */
  readonly id: string;
  /** When it was kept. */
  readonly createdAt: Date | null;
  /** When it goes; null: it stays until deleted. */
  readonly expiresAt: Date | null;
  constructor(id: string, data?: Record<string, unknown>, createdAt?: Date | null, expiresAt?: Date | null);
  /** A copy of the document, as a plain object. */
  get data(): Record<string, any>;
  /** One field, or `fallback` when the document does not have it. */
  get<T = any>(key: string, fallback?: T | null): T | null;
  has(key: string): boolean;
  keys(): string[];
  /** The document as an instance of your class: the fields that class declares, nothing else. */
  to<T>(Kind: new () => T): T;
  toJSON(): { id: string; createdAt: Date | null; expiresAt: Date | null; data: Record<string, any> };
}

export interface FindOptions {
  /** `new Desc("created_at")`: newest first. Default: oldest first. Three keys at most. */
  sort?: SortOrder | null;
  /** 20 by default, 100 at most. */
  limit?: number;
  /** For the next page: 10,000 at most. */
  skip?: number;
}

/** The documents of one collection of the bot. Get it with `ctx.db.collection("sessions")`. */
export declare class Collection {
  readonly name: string;
  /** Keep a document (an object, or an instance of a class of yours). `ttlDays`: gone after that many days. */
  insert(document: object, options?: { ttlDays?: number | null }): Promise<Document>;
  /** The document with this id, or null. */
  get(id: string): Promise<Document | null>;
  /** The documents that match, `limit` at most. Every document: `find()`, or `find(null, { limit: 50 })`. */
  find(where?: Filter | null, options?: FindOptions): Promise<Document[]>;
  /** The first document that matches, or null. */
  first(where?: Filter | null, options?: { sort?: SortOrder | null }): Promise<Document | null>;
  /** How many documents match (all of them without `where`). */
  count(where?: Filter | null): Promise<number>;
  /** Change the documents that match, 100 at most. Gives how many changed. */
  update(where: Filter, ...changes: DocumentChange[]): Promise<number>;
  /** Delete the documents that match. `new Where()` deletes them all. Gives how many. */
  delete(where: Filter): Promise<number>;
  /** Delete the whole collection. Gives how many documents went. */
  drop(): Promise<number>;
}

/** `ctx.db.cache`: fast key → value of the bot. Expires (1 day by default, 30 at most); 64 KB a value, 10,000 live keys. */
export declare class Cache {
  /** The value, or `fallback` when the key is missing or expired. */
  get<T = any>(key: string, fallback?: T | null): Promise<T | null>;
  /** Keep `value` (JSON) for `ttl` seconds; `onlyIfAbsent`: only a free key. Says whether it was kept. */
  set(key: string, value: unknown, options?: { ttl?: number | null; onlyIfAbsent?: boolean }): Promise<boolean>;
  delete(key: string): Promise<boolean>;
  /** The same cache, every key under `prefix`. Scopes nest. */
  scoped(prefix: string): Cache;
  /** Add `by` atomically, give the new value; a new key starts at 0 with `ttl` seconds. `renew`: `ttl` starts again at each call. */
  incr(key: string, by?: number, options?: { ttl?: number | null; renew?: boolean }): Promise<number>;
  /** Take a short lock: true for the one turn that gets it, until `unlock` or `ttl` seconds (30 by default). Anyone can `unlock` it: see `acquire`. */
  lock(key: string, options?: { ttl?: number }): Promise<boolean>;
  /** Take a named lock as an object: `lock.acquired`, `await lock.release()`. Only its owner releases it. */
  acquire(key: string, options?: { ttl?: number }): Promise<Lock>;
  /** Run `work` while holding the lock, then release it (also when it throws). Held by another turn: `work` is not run, the answer is `busy`. */
  withLock<T, B = undefined>(key: string, work: (lock: Lock) => T | Promise<T>, options?: { ttl?: number; busy?: B }): Promise<T | B>;
  /** Free a lock whoever holds it. Prefer `acquire` and `lock.release()`. */
  unlock(key: string): Promise<boolean>;
  /** Seconds left before the key expires; null when it is missing. */
  ttl(key: string): Promise<number | null>;
}

/** A named lock, as `await ctx.db.cache.acquire("report")` gives it. */
export declare class Lock {
  /** The name of the lock. */
  readonly key: string;
  /** What proves this turn owns it. Never shown to the person. */
  readonly token: string;
  /** Whether this turn holds the lock. */
  acquired: boolean;
  /** Whether `keep()` was asked. */
  kept: boolean;
  /** Give the lock back. True when it was still held by this turn. */
  release(): Promise<boolean>;
  /** Leave the lock held until its `ttl`, even at the end of `withLock`. */
  keep(): Lock;
}

/** Who said an entry of the conversation. */
export declare const Author: { readonly USER: "user"; readonly ASSISTANT: "assistant" };
export type Author = (typeof Author)[keyof typeof Author];

/** One thing said in the conversation: `Entry.user("Bonjour")`, `Entry.assistant("Bonjour Awa")`. */
export declare class Entry {
  readonly author: Author;
  readonly text: string;
  /** When Technas kept it; null on an entry you have just built. */
  readonly at: Date | null;
  constructor(author: Author, text: string, at?: Date | null);
  /** What the person said. */
  static user(text: string): Entry;
  /** What the bot said. */
  static assistant(text: string): Entry;
}

/**
 * `ctx.history`: what the person and the bot said, kept by Technas for THIS person and THIS bot. A sliding window:
 * the `keep` last entries (50 by default, 200 at most), 7 days after the last write (`ttl` seconds: 30 days at most).
 */
export declare class History {
  /** The last entries kept, the oldest first (all of them, or the `limit` last). */
  read(options?: { limit?: number }): Promise<Entry[]>;
  /** The last entry kept, or the last one said by `author`; null when there is none. */
  last(author?: Author): Promise<Entry | null>;
  /** Whether nothing is kept: a person the bot has not met, or whose conversation expired. */
  isEmpty(): Promise<boolean>;
  /** Add entries at the end, in one go. The last argument may be `{ keep, ttl }`. Gives how many entries are kept. */
  add(...entries: Array<Entry | { keep?: number; ttl?: number }>): Promise<number>;
  /** Put these entries in place of the whole history. */
  replace(entries: Entry[], options?: { keep?: number; ttl?: number }): Promise<number>;
  /** Forget the conversation. True when there was one. */
  clear(): Promise<boolean>;
}

/** This turn has no person (a scheduled task, a web request): no conversation to read or write. */
export declare class NoConversation extends DatabaseError {}

/** Rows as objects; `columns` in order; `truncated`: more matched than `limit`. */
export declare class Rows<Row = Record<string, any>> extends Array<Row> {
  readonly columns: string[];
  readonly truncated: boolean;
  constructor(columns?: string[], rows?: unknown[][], truncated?: boolean);
  /** The first row, or null. */
  first(): Row | null;
  /** First column of the first row, or null. */
  scalar<T = any>(): T | null;
}

/** The statements of `ctx.db.sql.transaction(…)`: queued by `tx.execute(…)`, sent together, all or none. */
export declare class Transaction {
  /** The result of each statement, once sent. */
  readonly results: Rows[];
  /** Queue one statement, 50 at most. */
  execute(sql: string, params?: Record<string, unknown> | null): void;
}

/** `ctx.db.sql`: PostgreSQL of the bot. Values in parameters (`:name`); one statement per call, 2 s and 1,000 rows at most. */
export declare class Sql {
  /** The rows of a `SELECT` (or of `INSERT … RETURNING`). */
  query<Row = Record<string, any>>(sql: string, params?: Record<string, unknown> | null, options?: { limit?: number }): Promise<Rows<Row>>;
  /** Run one statement (`INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`…). Gives the rows changed. */
  execute(sql: string, params?: Record<string, unknown> | null): Promise<number>;
  /** All or nothing: the statements queued in the function leave together when it ends. Gives the `Rows` of each. */
  transaction(work: (tx: Transaction) => unknown): Promise<Rows[]>;
  /** The tables of the bot. */
  tables(): Promise<string[]>;
}

/** A node of `ctx.db.graph`: `label`, `key`, `props` (and `depth` when found by `neighbors`). */
export declare class Node {
  readonly label: string;
  readonly key: string;
  readonly props: Record<string, any>;
  readonly depth: number;
  constructor(label: string, key: string, props?: Record<string, unknown>, depth?: number);
  get<T = any>(name: string, fallback?: T | null): T | null;
  /** The same node (same label, same key), whatever its props. */
  equals(other: unknown): boolean;
}
/** The nodes of a shortest path, in order; `edges` holds the type of each link between them. */
export declare class Path extends Array<Node> {
  readonly edges: string[];
  constructor(nodes?: Node[], edges?: string[]);
}
/** A node, by its label and its key, or the `Node` itself. */
export type NodeRef = Node | [label: string, key: string | number];
/** Which links to follow in a graph (`direction`). */
export declare const Direction: {
  /** From the node. The default. */
  readonly OUT: "out";
  /** To the node. */
  readonly IN: "in";
  readonly BOTH: "both";
};
export type Direction = "out" | "in" | "both";
export interface Edge {
  from: [string, string];
  type: string;
  to: [string, string];
  props: Record<string, any>;
}

/** `ctx.db.graph`: the graph of the bot. Depth 6 at most, 1,000 nodes returned, 2 s. */
export declare class Graph {
  /** Create the node or merge `props` into it; `{ inc: { seen: 1 } }` adds to counters. */
  mergeNode(label: string, key: string | number, props?: Record<string, unknown> | null, options?: { inc?: Record<string, number> }): Promise<Node>;
  /** Link two nodes (created if missing); one link per (source, type, target), its `props` merged. */
  mergeEdge(source: NodeRef, type: string, target: NodeRef, props?: Record<string, unknown> | null, options?: { inc?: Record<string, number> }): Promise<Edge>;
  /** Delete the node and its links. Gives 1, or 0 if it was not there. */
  deleteNode(label: string, key: string | number): Promise<number>;
  deleteEdge(source: NodeRef, type: string, target: NodeRef): Promise<number>;
  node(label: string, key: string | number): Promise<Node | null>;
  /** The nodes of a label, `where` their props equal the values given. */
  nodes(label: string, where?: Record<string, unknown> | null, options?: { limit?: number }): Promise<Node[]>;
  /** The nodes reached from `node` in `depth` hops at most, nearest first; each carries its `depth`. */
  neighbors(node: NodeRef, type?: string | string[] | null, options?: { direction?: Direction; depth?: number; label?: string; limit?: number }): Promise<Node[]>;
  neighbors(node: NodeRef, options: { type?: string | string[] | null; direction?: Direction; depth?: number; label?: string; limit?: number }): Promise<Node[]>;
  /** The nodes of a shortest path, or null if none within `maxHops` (6 at most). */
  shortestPath(source: NodeRef, target: NodeRef, type?: string | string[] | null, options?: { direction?: Direction; maxHops?: number }): Promise<Path | null>;
  shortestPath(source: NodeRef, target: NodeRef, options: { type?: string | string[] | null; direction?: Direction; maxHops?: number }): Promise<Path | null>;
  count(): Promise<{ nodes: number; edges: number; nodesMax: number; edgesMax: number }>;
}

/**
 * The databases of your bot: `ctx.db.document` (documents: `ctx.db.collection("sessions")` is the same),
 * `ctx.db.cache`, `ctx.db.sql`, `ctx.db.graph`. Nothing else can read them.
 */
export declare class Database {
  /** The documents of the bot: `ctx.db.document.collection("sessions")`. */
  get document(): Database;
  /** The fast key → value store of the bot. */
  get cache(): Cache;
  /** The conversation with the person of this turn (`ctx.history` is the same). */
  get history(): History;
  /** The relational database of the bot (PostgreSQL at Technas). */
  get sql(): Sql;
  /** The graph of the bot: nodes, links, neighbours, shortest paths. */
  get graph(): Graph;
  /** One collection, by its name (lower case, digits and _, 1 to 40, starting with a letter). */
  collection(name: string): Collection;
  /** Every collection of the bot and how many documents it holds: `{ sessions: 12 }`. */
  collections(): Promise<Record<string, number>>;
  /** Delete everything the person of this turn left in the bot, in every collection. Gives how many. */
  forgetPerson(): Promise<number>;
}

/**
 * The database of your tests: in memory, the same limits as Technas, nothing leaves your machine. `bot.testDb` is
 * one, shared by the turns you play. `sql` runs on the SQLite of Node (22.13 and later).
 */
export declare class MemoryDatabase extends Database {
  /** Does this Node have the SQLite that `sql` runs on in memory. */
  static sqlAvailable(): Promise<boolean>;
  constructor();
  /** The clock of the database, in seconds since 1970; null follows the real time. */
  now: number | null;
  /** Forget every document, every cache key, every history, every table and the graph. */
  clear(): void;
  /** The history a person has with the bot in your tests. */
  historyOf(person: string): History;
}

/** @internal The database of a run, from what the hosted function received. */
export declare function databaseFromContext(access: unknown): Database;
