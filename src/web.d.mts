// `technas/web`: a small JSON backend, hosted by Technas. A request comes in, JSON goes out.
//
//   import { App, Field, Json, Origin, Status } from "technas/web";
//   const Path = Object.freeze({ Prices: "/api/tarifs", Bookings: "/api/rendez-vous" });
//   class Booking { static fields = { service: Field.text(), day: Field.text(), phone: Field.text() }; }
//   const app = new App("garage_api", { origins: [new Origin("https://example.com")] });
//   app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));
//   app.post(Path.Bookings, { body: Booking }, (request, ctx) => new Json({ number: request.id }, { status: Status.CREATED }));
//   export const handle = app.handle;
//
// JSON only: no page, no cookie, no session. A function is either a bot (technas/bot) or a web app.
import type { BotError, Context } from "./bot.mjs";

/** What Technas accepts for a web app. Checked when you build the object, so a mistake never leaves your machine. */
export declare const LIMITS: Readonly<{
  /** Routes of one app: 20. */
  routes: 20;
  /** Origins of one app (or `Origin.Any` alone): 5. */
  origins: 5;
  /** Characters of the path of a route: 200. */
  pathLength: 200;
  /** Bytes of the body of one request: 16,384. A heavier one is refused (413) before your code. */
  requestBytes: 16384;
  /** Bytes of one answer, as JSON: 65,536. */
  responseBytes: 65536;
  /** Seconds one answer may take: 1 to 30. */
  timeoutMin: number;
  timeoutMax: number;
  /** Hosts declared in `network`: 20. */
  hosts: number;
  /** Requests one visitor may send in a minute, for now: 20. Past it: 429. */
  visitorRequestsPerMinute: 20;
  /** Characters of the message of `Json.error`: 300. */
  messageLength: 300;
}>;

/**
 * An app, a route, an origin or an answer written wrong. `code` is stable: test it, not the message.
 * "invalid_app", "invalid_route", "invalid_origin", "invalid_json", "invalid_event", "unprocessable" (a typed
 * body or query that does not fit: answered 422), "no_state" (`ctx.state` in a web app), "sdk_off", "sdk_missing".
 */
export declare class WebError extends BotError {
  /** With `code === "unprocessable"`: the names of the fields that do not fit. */
  readonly fields: readonly string[];
  constructor(code: string, message: string, fields?: string[]);
}

/** The method of a request: `request.method === Method.POST`. */
export declare const Method: Readonly<{
  GET: "GET";
  POST: "POST";
  PUT: "PUT";
  PATCH: "PATCH";
  DELETE: "DELETE";
  /** The same as `GET`, the name of before 0.59.0. */
  Get: "GET";
  /** The same as `POST`, the name of before 0.59.0. */
  Post: "POST";
  /** The same as `PUT`, the name of before 0.59.0. */
  Put: "PUT";
  /** The same as `PATCH`, the name of before 0.59.0. */
  Patch: "PATCH";
  /** The same as `DELETE`, the name of before 0.59.0. */
  Delete: "DELETE";
}>;
export type MethodName = (typeof Method)[keyof typeof Method];

/** The status of an answer: `new Json(value, { status: Status.CREATED })`, `Json.error(Status.NOT_FOUND, "…")`. */
export declare const Status: Readonly<{
  OK: 200;
  CREATED: 201;
  ACCEPTED: 202;
  BAD_REQUEST: 400;
  UNAUTHORIZED: 401;
  FORBIDDEN: 403;
  NOT_FOUND: 404;
  CONFLICT: 409;
  GONE: 410;
  UNPROCESSABLE: 422;
  TOO_MANY_REQUESTS: 429;
  SERVER_ERROR: 500;
  UNAVAILABLE: 503;
  /** The same as `OK`, the name of before 0.59.0. */
  Ok: 200;
  /** The same as `CREATED`, the name of before 0.59.0. */
  Created: 201;
  /** The same as `ACCEPTED`, the name of before 0.59.0. */
  Accepted: 202;
  /** The same as `BAD_REQUEST`, the name of before 0.59.0. */
  BadRequest: 400;
  /** The same as `UNAUTHORIZED`, the name of before 0.59.0. */
  Unauthorized: 401;
  /** The same as `FORBIDDEN`, the name of before 0.59.0. */
  Forbidden: 403;
  /** The same as `NOT_FOUND`, the name of before 0.59.0. */
  NotFound: 404;
  /** The same as `CONFLICT`, the name of before 0.59.0. */
  Conflict: 409;
  /** The same as `GONE`, the name of before 0.59.0. */
  Gone: 410;
  /** The same as `UNPROCESSABLE`, the name of before 0.59.0. */
  Unprocessable: 422;
  /** The same as `TOO_MANY_REQUESTS`, the name of before 0.59.0. */
  TooManyRequests: 429;
  /** The same as `SERVER_ERROR`, the name of before 0.59.0. */
  ServerError: 500;
  /** The same as `UNAVAILABLE`, the name of before 0.59.0. */
  Unavailable: 503;
}>;
export type StatusCode = (typeof Status)[keyof typeof Status];
/** The statuses of an error: what `Json.error` takes. */
export type ErrorStatus = Exclude<StatusCode, 200 | 201 | 202>;

/**
 * A site whose pages may read the answers of the app from a browser: `new Origin("https://example.com")`.
 * Without any origin, no page of another site reads the answers (a call from a server always passes).
 */
export declare class Origin {
  /** Every site may read the answers: a public API. Alone in `origins`. */
  static readonly Any: Origin;
  /** A page served by this machine, for a try: `Origin.local(5173)` is "http://localhost:5173". */
  static local(port: number): Origin;
  /** The origin as a browser sends it: "https://example.com" ("*" for `Origin.Any`). */
  readonly address: string;
  /** @param address https, a host, nothing after it. Throws `WebError` ("invalid_origin") otherwise. */
  constructor(address: `https://${string}`);
  toString(): string;
}

/**
 * One field of a typed body (or of a typed query): `Field.text()`, `Field.number()`, `Field.integer()`,
 * `Field.boolean()`; `.optional()` lets the request leave it out (your code then reads `undefined`).
 */
export declare class Field<T = unknown> {
  private constructor();
  /** A text. */
  static text(): Field<string>;
  /** A number, whole or not. */
  static number(): Field<number>;
  /** A whole number. */
  static integer(): Field<number>;
  /** true or false. */
  static boolean(): Field<boolean>;
  /** The request may leave this field out. */
  optional(): Field<T | undefined>;
  readonly kind: "text" | "number" | "integer" | "boolean";
  /** False after `.optional()`. */
  readonly required: boolean;
}

/**
 * A class that lists its fields: what `{ body: Type }` and `request.queryAs(Type)` take. The object your code
 * reads is built from the request without calling the constructor, then frozen.
 *
 *   class Booking {
 *     static fields = { service: Field.text(), day: Field.text(), phone: Field.text() };
 *     declare service: string; declare day: string; declare phone: string;      // for TypeScript
 *   }
 */
export interface Typed<T = unknown> {
  new (...args: any[]): T;
  fields: Record<string, Field>;
}

/** One request, as your handler receives it. Never changes once built. */
export declare class Request<Body = unknown> {
  /** A random id for this request: write it in your journal, give it back as a reference. */
  readonly id: string;
  /** A `Method` constant. */
  readonly method: MethodName;
  /** The path asked: "/api/tarifs/vidange". */
  readonly path: string;
  /** The route that answers, as you declared it: "/api/tarifs/{code}". */
  readonly route: string | null;
  /** The parameters of the path: `request.params.code`. Texts. */
  readonly params: Readonly<Record<string, string>>;
  /** What follows the "?" of the address: one text per key (the last one wins). Read only. */
  readonly query: Readonly<Record<string, string>>;
  /** Three headers, no more: "accept-language", "content-type" and "user-agent". Never a cookie, never an address. */
  readonly headers: Readonly<Record<string, string>>;
  /** The body: an object of the type the route declares, or the JSON as it came (an object, a list, or null). */
  readonly body: Body;
  /** An opaque id, the same for one visitor during one day. Never an address. */
  readonly visitor: string;
  /** The site the request comes from when it is one of the origins of the app, else null. */
  readonly origin: string | null;
  /**
   * The query as an object of this type: numbers and booleans are read from their text. A query that does not
   * fit is answered 422 before the rest of your handler runs.
   */
  queryAs<T>(Type: Typed<T>): T;
}

/** The answer to a request: a value written as JSON, and a status. Never changes once built. */
export declare class Json {
  /** A `Status` constant. */
  readonly status: StatusCode;
  /** The value, as plain data: what the visitor receives. An object of your own class is here with its fields. */
  readonly value: unknown;
  /** True under 400. */
  readonly ok: boolean;
  /**
   * @param value an object, a list, a text, a number, true, false or null (64 KB at most as JSON). An object of
   *   your own class is written with its own fields, each converted in turn: a `Date` gives its ISO text, an
   *   object with `toJSON` what it gives, a `Money` `{ amount, currency }` (the `Plain` type of technas/bot: one
   *   rule for a Json and for a tool result). The wire stays JSON: a function, a symbol, a bigint or an object
   *   that contains itself is refused here, with a `WebError` "invalid_json" that names the place
   * @param options status: a `Status` constant (default `Status.OK`)
   */
  constructor(value: unknown, options?: { status?: StatusCode });
  /** An error, said the same way everywhere: `{ "error": "not_found", "message": "unknown service" }`. */
  static error(status: ErrorStatus, message: string): Json;
  /** What a handler returned, as a Json: plain data is answered with `Status.OK`. */
  static from(value: unknown, where?: string): Json;
  /** The answer as it travels to Technas. */
  toWire(): { status: StatusCode; json: unknown };
}

/**
 * The second argument of a handler: the `Context` of technas/bot (`ctx.log`, `ctx.secret(name)`, `ctx.now()`,
 * `ctx.remaining()`, `ctx.technas` with `{ sdk: true }`), without the memory of a conversation: reading or
 * setting `ctx.state` throws `WebError` ("no_state").
 */
export type WebContext = Omit<Context, "state" | "clearState">;

export type Handler<Body = unknown> = (request: Request<Body>, ctx: WebContext) => Json | unknown | Promise<Json | unknown>;

export interface AppOptions {
  /** The sites whose pages may read the answers from a browser: 5 at most, or `Origin.Any` alone. None: no other site. */
  origins?: Origin[];
  /** How long one answer may take, in seconds: 1 to 30. Default 3. */
  timeout?: number;
  /** A `Timezone` constant of technas/bot: what `ctx.now()` reads in. */
  timezone?: string;
  /** A `Language` constant of technas/bot. */
  language?: string;
  /** The hosts your code calls, names only. */
  network?: string[];
  /** True: the whole SDK travels with the code and `ctx.technas` is there. */
  sdk?: boolean;
}

/** The manifest an app writes: what `technas deploy` sends with the code. */
export interface AppManifest {
  nom: string;
  evenements: ["web.request"];
  web: { routes: Array<{ method: MethodName; path: string }>; origines: string[] };
  delai_s: number;
  fuseau: string;
  langue: string;
  reseau: string[];
}

export interface TestRequestOptions {
  /** What follows the "?": texts. */
  query?: Record<string, string>;
  /** What the request carries as JSON: an object or a list. */
  body?: unknown;
  headers?: Record<string, string>;
  /** The site the request comes from. It reaches the code only when the app allows it. */
  origin?: Origin | null;
  visitor?: string;
  id?: string;
  secrets?: Record<string, string>;
  now?: Date;
  /** Where `ctx.log` writes during the test, e.g. `console.log`. Default: nowhere. */
  log?: (...values: unknown[]) => void;
  /** What `ctx.technas` is during the test, e.g. a fake client, so that nothing is called. */
  technas?: object;
}

/**
 * The code of a web app hosted by Technas: routes that receive a request and return JSON. Declare them with
 * `get`, `post`, `put`, `patch` and `delete`, then end the file with `export const handle = app.handle;`.
 */
export declare class App {
  readonly name: string;
  readonly origins: readonly Origin[];
  readonly timeout: number;
  readonly timezone: string;
  readonly language: string;
  readonly network: readonly string[];
  readonly sdk: boolean;
  /** The function Technas calls for each request. Already bound: `export const handle = app.handle;`. */
  readonly handle: (event: object, ctx?: object) => Promise<{ status: StatusCode; json: unknown }>;
  /** The routes declared, in order. */
  readonly routes: ReadonlyArray<Readonly<{ method: MethodName; path: string }>>;
  /** Throws `WebError` ("invalid_app") when the name or an option is wrong. */
  constructor(name: string, options?: AppOptions);
  /** What the app answers to a GET request on this path ("/api/tarifs", or "/api/tarifs/{code}"). */
  get(path: string, handler: Handler<null>): this;
  /** What the app answers to a POST request. With `{ body: Type }`, a body that does not fit is answered 422 before your code. */
  post<T>(path: string, options: { body: Typed<T> }, handler: Handler<T>): this;
  post(path: string, handler: Handler): this;
  put<T>(path: string, options: { body: Typed<T> }, handler: Handler<T>): this;
  put(path: string, handler: Handler): this;
  patch<T>(path: string, options: { body: Typed<T> }, handler: Handler<T>): this;
  patch(path: string, handler: Handler): this;
  /** What the app answers to a DELETE request on this path. */
  delete(path: string, handler: Handler<null>): this;
  /** What `technas deploy` sends with the code. Built from this object: you write none of it by hand. */
  manifest(): AppManifest;
  /** Plays a request on this machine: no network, no key, nothing sent. Gives the answer (`.status`, `.value`, `.ok`). */
  testRequest(method: MethodName, path: string, options?: TestRequestOptions): Promise<Json>;
}
