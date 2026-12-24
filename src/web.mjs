// `technas/web`: a small JSON backend, hosted by Technas. A request comes in, JSON goes out.
//
//   import { App, Field, Json, Origin, Status } from "technas/web";
//
//   const Path = Object.freeze({ Prices: "/api/tarifs", Price: "/api/tarifs/{code}", Bookings: "/api/rendez-vous" });
//
//   class Booking {                          // the body this route expects: refused (422) before your code when it does not fit
//     static fields = { service: Field.text(), day: Field.text(), phone: Field.text() };
//   }
//
//   const app = new App("garage_api", { origins: [new Origin("https://example.com")] });
//
//   app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));
//   app.get(Path.Price, (request, ctx) =>
//     request.params.code === "vidange" ? new Json({ price: 15000 }) : Json.error(Status.NOT_FOUND, "unknown service"));
//   app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
//     ctx.log("booking", request.body.service, request.body.day);
//     return new Json({ number: request.id }, { status: Status.CREATED });
//   });
//
//   export const handle = app.handle;        // the one line Technas looks for
//
// Try it without a network or a key: `await app.testRequest(Method.GET, Path.Prices)`, or `technas run . --web`.
//
// JSON only: no page, no cookie, no session. A function is EITHER a bot (technas/bot) OR a web app: two
// functions of the same account, two entry files.
//
// THIS FILE TRAVELS WITH YOUR CODE, next to bot.mjs: `technas deploy` copies both into the archive,
// because the hosted function has no SDK installed. It imports bot.mjs and nothing else. Keep it so.
import { BotError, Context, LIMITS as BOT_LIMITS, Language, Timezone, constants, namesOf, plainOf } from "./bot.mjs";

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const LANGUAGE_RE = /^[a-z]{2}(-[A-Z]{2})?$/;
const SEGMENT_RE = /^[a-z0-9._-]+$/;
const PARAM_RE = /^\{([a-z][a-z0-9_]*)\}$/;
const WEB = "web.request";
const BUILD = Symbol("build");

/** What Technas accepts for a web app. Checked when you build the object, so a mistake never leaves your machine. */
export const LIMITS = Object.freeze({
  /** Routes of one app. */
  routes: 20,
  /** Origins of one app (or `Origin.Any` alone). */
  origins: 5,
  /** Characters of the path of a route. */
  pathLength: 200,
  /** Bytes of the body of one request. A heavier one is refused (413) before your code. */
  requestBytes: 16 * 1024,
  /** Bytes of one answer, as JSON. */
  responseBytes: 64 * 1024,
  /** Seconds one answer may take: least and most. */
  timeoutMin: BOT_LIMITS.timeoutMin,
  timeoutMax: BOT_LIMITS.timeoutMax,
  /** Hosts declared in `network`. */
  hosts: BOT_LIMITS.hosts,
  /** Requests one visitor may send in a minute, for now. Past it: 429. */
  visitorRequestsPerMinute: 20,
  /** Characters of the message of `Json.error`. */
  messageLength: 300,
});

// ---- Errors: what is wrong, then what to do ------------------------------------------------------

/** An app, a route, an origin or an answer written wrong. `code` is stable: test it, not the message. */
export class WebError extends BotError {
  /**
   * @param {string} code
   * @param {string} message
   * @param {string[]} [fields] with "unprocessable": the fields that do not fit
   */
  constructor(code, message, fields = []) {
    super(code, message);
    /** With `code === "unprocessable"`: the names of the fields that do not fit. */
    this.fields = Object.freeze([...fields]);
  }
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isPlain = (value) => isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const show = (value) => {
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "a function";
  if (value instanceof Promise) return "a Promise (did you forget `await`?)";
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text.length > 60 ? `${text.slice(0, 57)}...` : text;
  } catch {
    return Object.prototype.toString.call(value);
  }
};
const utf8 = (text) => {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};
const deepFreeze = (value) => {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};

// ---- Constants instead of strings: methods, statuses ---------------------------------------------

/** The method of a request: `request.method === Method.POST`. */
export const Method = constants({ Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE" });
const METHODS = Object.freeze(Object.values(Method));
/** The methods that carry a body. */
const WITH_BODY = Object.freeze([Method.POST, Method.PUT, Method.PATCH]);

/** The status of an answer: `new Json(value, { status: Status.CREATED })`, `Json.error(Status.NOT_FOUND, "…")`. */
export const Status = constants({
  Ok: 200,
  Created: 201,
  Accepted: 202,
  BadRequest: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  Gone: 410,
  Unprocessable: 422,
  TooManyRequests: 429,
  ServerError: 500,
  Unavailable: 503,
});
// The name of each status, as `Json.error` writes it in "error".
const STATUS_NAMES = Object.freeze({ 200: "ok", 201: "created", 202: "accepted", 400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
  409: "conflict", 410: "gone", 422: "unprocessable", 429: "too_many_requests", 500: "server_error", 503: "unavailable" });
const STATUS_KEYS = Object.freeze(Object.fromEntries(namesOf(Status).map((key) => [Status[key], key])));

function statusOf(value, what) {
  if (!Object.hasOwn(STATUS_NAMES, value) || typeof value !== "number") {
    throw new WebError("invalid_json", `${what} is a Status constant (${namesOf(Status).map((key) => `Status.${key}`).join(", ")}), received ${show(value)}.`);
  }
  return value;
}

// ---- Who may read the answers from a browser -----------------------------------------------------

/**
 * A site whose pages may read the answers of the app from a browser: `new Origin("https://example.com")`.
 * `Origin.Any`: every site (a public API). `Origin.local(5173)`: a page served by this machine, for a try.
 * Without any origin, no page of another site reads the answers (a call from a server always passes).
 */
export class Origin {
  /** @param {string} address "https://example.com": https, a host, nothing after it */
  constructor(address, token) {
    if (token !== BUILD) {
      if (address === "*") throw new WebError("invalid_origin", "Every site is written Origin.Any, not new Origin(\"*\").");
      let url = null;
      try {
        url = typeof address === "string" && !/\s/.test(address) ? new URL(address) : null;
      } catch { /* not an address: said below */ }
      const bare = url && address === `${url.protocol}//${url.host}`;
      const local = bare && url.protocol === "http:" && url.hostname === "localhost" && url.port !== "";
      if (!bare || !(local || (url.protocol === "https:" && url.port === "" && HOST_RE.test(url.hostname)))) {
        const tail = url && /^https?:$/.test(url.protocol) && typeof address === "string" && address.startsWith(`${url.protocol}//${url.host}`) && !bare;
        throw new WebError("invalid_origin", `An origin is the address of a site, https and its host, with nothing after it, e.g. new Origin("https://example.com"), received ${show(address)}.`
          + (tail ? ` Remove what follows the host: new Origin("${url.protocol}//${url.host}").` : " For a page served by this machine: Origin.local(5173)."));
      }
    }
    /** The origin as a browser sends it: "https://example.com". */
    this.address = address;
    Object.freeze(this);
  }

  /**
   * A page served by this machine, for a try: `Origin.local(5173)` is "http://localhost:5173".
   *
   * @param {number} port
   */
  static local(port) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new WebError("invalid_origin", `Origin.local takes the port of the page on this machine, e.g. Origin.local(5173), received ${show(port)}.`);
    }
    return new Origin(`http://localhost:${port}`, BUILD);
  }

  toString() {
    return this.address;
  }
}
/** Every site may read the answers: a public API. Alone in `origins`. */
Object.defineProperty(Origin, "Any", { value: new Origin("*", BUILD), enumerable: true });

// ---- A typed body: its fields --------------------------------------------------------------------

const KINDS = Object.freeze({
  text: { name: "a text", accepts: (v) => typeof v === "string", read: (v) => v },
  number: { name: "a number", accepts: (v) => typeof v === "number" && Number.isFinite(v), read: (v) => (typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : v) },
  integer: { name: "a whole number", accepts: (v) => Number.isInteger(v), read: (v) => (typeof v === "string" && /^\s*-?\d+\s*$/.test(v) ? Number(v) : v) },
  boolean: { name: "true or false", accepts: (v) => typeof v === "boolean", read: (v) => (v === "true" ? true : v === "false" ? false : v) },
});

/**
 * One field of a typed body (or of a typed query). Build it with `Field.text()`, `Field.number()`,
 * `Field.integer()` or `Field.boolean()`, never with `new`; `.optional()` lets the request leave it out.
 *
 *   class Booking {
 *     static fields = { service: Field.text(), day: Field.text(), phone: Field.text(), note: Field.text().optional() };
 *   }
 */
export class Field {
  #kind;
  #required;

  /** @internal */
  constructor(token, kind, required = true) {
    if (token !== BUILD) throw new WebError("invalid_app", "A field is built with Field.text(), Field.number(), Field.integer() or Field.boolean().");
    this.#kind = kind;
    this.#required = required;
    Object.freeze(this);
  }

  /** A text. */
  static text() {
    return new Field(BUILD, "text");
  }

  /** A number, whole or not. */
  static number() {
    return new Field(BUILD, "number");
  }

  /** A whole number. */
  static integer() {
    return new Field(BUILD, "integer");
  }

  /** true or false. */
  static boolean() {
    return new Field(BUILD, "boolean");
  }

  /** The request may leave this field out: your code then reads `undefined`. */
  optional() {
    return new Field(BUILD, this.#kind, false);
  }

  /** "text", "number", "integer" or "boolean". */
  get kind() {
    return this.#kind;
  }

  /** False after `.optional()`. */
  get required() {
    return this.#required;
  }

  /**
   * What is wrong with this value, or null. `fromText`: the value comes from the query, where everything is a text.
   *
   * @internal
   * @returns {{ defect: string | null, value: unknown }}
   */
  read(name, value, fromText = false) {
    if (value === undefined || value === null) return { defect: this.#required ? `\`${name}\` is missing` : null, value: undefined };
    const read = fromText ? KINDS[this.#kind].read(value) : value;
    return KINDS[this.#kind].accepts(read) ? { defect: null, value: read } : { defect: `\`${name}\` is ${KINDS[this.#kind].name}, received ${show(value)}`, value: undefined };
  }
}

function fieldsOf(Type, where) {
  const fields = typeof Type === "function" ? Type.fields : undefined;
  if (!isPlain(fields) || !Object.keys(fields).length || Object.values(fields).some((field) => !(field instanceof Field))) {
    throw new WebError("invalid_app", `${where} is a class that lists its fields: class Booking { static fields = { service: Field.text(), day: Field.text() }; }, received ${show(Type)}.`);
  }
  return fields;
}

// An object of this type, read from what the request carries. Throws WebError "unprocessable" with every defect at once.
function typed(Type, fields, given, what, fromText = false) {
  if (!isObject(given)) {
    const names = Object.keys(fields).map((name) => `\`${name}\``).join(", ");
    throw new WebError("unprocessable", given === undefined ? `The ${what} is missing: send a JSON object with ${names}.`
      : `The ${what} is a JSON object with ${names}, received ${show(given)}.`);
  }
  const defects = [];
  const wrong = [];
  const read = Object.create(Type.prototype);
  for (const [name, field] of Object.entries(fields)) {
    const { defect, value } = field.read(name, Object.hasOwn(given, name) ? given[name] : undefined, fromText);
    if (defect) {
      defects.push(defect);
      wrong.push(name);
    } else if (value !== undefined) read[name] = value;
  }
  for (const name of Object.keys(given)) {
    if (!Object.hasOwn(fields, name)) {
      defects.push(`\`${name}\` is not expected`);
      wrong.push(name);
    }
  }
  if (defects.length) throw new WebError("unprocessable", `The ${what} does not fit: ${defects.join("; ")}.`, wrong);
  return Object.freeze(read);
}

// ---- What your code receives ---------------------------------------------------------------------

/** One request, as your handler receives it. Never changes once built. */
export class Request {
  /** @param {object} fields built by the app for each request: you never build one */
  constructor({ id = "", method = Method.GET, path = "/", route = null, params = {}, query = {}, headers = {}, body = null, visitor = "", origin = null } = {}) {
    /** A random id for this request: write it in your journal, give it back as a reference. */
    this.id = String(id ?? "");
    /** A `Method` constant. */
    this.method = method;
    /** The path asked: "/api/tarifs/vidange". */
    this.path = String(path ?? "");
    /** The route that answers, as you declared it: "/api/tarifs/{code}". */
    this.route = route;
    /** The parameters of the path: `request.params.code`. Texts. */
    this.params = Object.freeze({ ...params });
    /** What follows the "?" of the address: one text per key (the last one wins). Read only. See `queryAs`. */
    this.query = Object.freeze({ ...(isObject(query) ? query : {}) });
    /** Three headers, no more: "accept-language", "content-type" and "user-agent". Never a cookie, never an address. */
    this.headers = Object.freeze({ ...(isObject(headers) ? headers : {}) });
    /** The body: an object of the type the route declares, or the JSON as it came (an object, a list, or null). */
    this.body = body;
    /** An opaque id, the same for one visitor during one day. Never an address. */
    this.visitor = String(visitor ?? "");
    /** The site the request comes from when it is one of the origins of the app, else null. */
    this.origin = typeof origin === "string" ? origin : null;
    Object.freeze(this);
  }

  /**
   * The query as an object of this type: `request.queryAs(Search).day`. Numbers and booleans are read from
   * their text. A query that does not fit is answered 422 before the rest of your handler runs.
   *
   * @param {Function} Type a class that lists its fields: `static fields = { day: Field.text() }`
   */
  queryAs(Type) {
    return typed(Type, fieldsOf(Type, "request.queryAs takes a class: it"), this.query, "query", true);
  }
}

// ---- What your code returns ----------------------------------------------------------------------

/** The answer to a request: a value written as JSON, and a status. Never changes once built. */
export class Json {
  /**
   * @param {unknown} value an object, a list, a text, a number, true, false or null; the objects of your own classes are written
   *   with their fields (a Date as its ISO text). The wire stays JSON: a function, a symbol, a bigint or an object that
   *   contains itself is refused here, when the Json is built
   * @param {{ status?: number }} [options] status: a `Status` constant (default `Status.OK`)
   */
  constructor(value, options = {}) {
    if (!isObject(options) || Object.keys(options).some((key) => key !== "status")) {
      throw new WebError("invalid_json", `The options of a Json are { status }, e.g. new Json(value, { status: Status.CREATED }), received ${show(options)}.`);
    }
    const status = statusOf(options.status ?? Status.OK, "The status of a Json");
    const none = () => new WebError("invalid_json", `The value of a Json is an object, a list, a text, a number, true, false or null, received ${show(value)}. An empty answer is new Json(null).`);
    if (value === undefined || typeof value === "function" || typeof value === "symbol") throw none();
    // The same converter as a tool result of technas/bot: an object of your own class is written with its fields.
    const data = plainOf(value, "The value of a Json", (sentence) => new WebError("invalid_json", sentence));
    if (data === undefined) throw none();
    const size = utf8(JSON.stringify(data));
    if (size > LIMITS.responseBytes) {
      throw new WebError("invalid_json", `The answer weighs ${size} bytes as JSON, ${LIMITS.responseBytes} at most: send a page of the list, not the whole list.`);
    }
    /** A `Status` constant. */
    this.status = status;
    /** The value, as plain data: what the visitor receives. */
    this.value = deepFreeze(data);
    Object.freeze(this);
  }

  /**
   * An error, said the same way everywhere: `{ "error": "not_found", "message": "unknown service" }`.
   * "error" is the name of the status, in lowercase.
   *
   * @param {number} status a `Status` constant of 400 or more
   * @param {string} message what the caller reads, in one sentence
   */
  static error(status, message) {
    if (statusOf(status, "The status of Json.error") < 400) {
      throw new WebError("invalid_json", `Json.error takes a status of 400 or more, e.g. Json.error(Status.NOT_FOUND, "unknown service"), received Status.${STATUS_KEYS[status]}.`);
    }
    if (typeof message !== "string" || !message.trim() || message.length > LIMITS.messageLength) {
      throw new WebError("invalid_json", `The message of Json.error is one sentence, 1 to ${LIMITS.messageLength} characters, e.g. Json.error(Status.NOT_FOUND, "unknown service"), received ${show(message)}.`);
    }
    return new Json({ error: STATUS_NAMES[status], message }, { status });
  }

  /** True under 400. */
  get ok() {
    return this.status < 400;
  }

  /** What your handler returned, as a Json: a Json stays itself, plain data is answered with `Status.OK`. */
  static from(value, where = "The handler") {
    if (value instanceof Json) return value;
    if (value === undefined) throw new WebError("invalid_json", `${where} returned nothing: return new Json({ … }), or Json.error(Status.NOT_FOUND, "…").`);
    return new Json(value);
  }

  /** The answer as it travels to Technas: `{ status, json }`. */
  toWire() {
    return { status: this.status, json: JSON.parse(JSON.stringify(this.value)) };
  }
}

// ---- The context of a request: the one of a bot, without a conversation --------------------------

const NO_STATE = "ctx.state does not exist in a web app: a request belongs to no conversation, so nothing is kept between two requests. "
  + "Keep what must last in your own database, behind your own API.";

class WebContext extends Context {
  get technas() {
    try {
      return super.technas;
    } catch (error) {
      if (error?.code !== "sdk_off") throw error;
      throw new WebError("sdk_off", `ctx.technas needs the SDK next to the code: build the app with new App("${this.function || "name"}", { sdk: true }).`);
    }
  }

  get state() {
    throw new WebError("no_state", NO_STATE);
  }

  set state(value) {
    throw new WebError("no_state", NO_STATE);
  }

  clearState() {
    throw new WebError("no_state", NO_STATE);
  }
}

// ---- Routes --------------------------------------------------------------------------------------

function pathOf(path) {
  const example = "e.g. \"/api/tarifs\" or \"/api/tarifs/{code}\"";
  if (typeof path !== "string" || !path.startsWith("/")) throw new WebError("invalid_route", `The path of a route starts with "/", ${example}, received ${show(path)}.`);
  if (path.length > LIMITS.pathLength) throw new WebError("invalid_route", `The path of a route has ${path.length} characters, ${LIMITS.pathLength} at most.`);
  const names = [];
  for (const segment of path.slice(1).split("/")) {
    const param = PARAM_RE.exec(segment);
    if (param) {
      if (names.includes(param[1])) throw new WebError("invalid_route", `The path ${path} names the parameter {${param[1]}} twice: give each one its own name.`);
      names.push(param[1]);
    } else if (!SEGMENT_RE.test(segment) || segment === "." || segment === "..") {
      throw new WebError("invalid_route", `The path of a route is made of parts separated by "/": lowercase letters, digits, ".", "_" and "-", or a parameter `
        + `in braces whose name is a lowercase letter then lowercase letters, digits or underscores, ${example}, received ${show(path)}.`
        + (path.length > 1 && path.endsWith("/") ? " Remove the \"/\" at the end." : ""));
    }
  }
  return path;
}

/**
 * The route that answers this method and this path, among `routes` ({ method, path }): a part written in
 * full wins over a parameter. `route`: the route found, with its `params`; `allowed`: the methods the path
 * accepts when the method is not one of them.
 *
 * @internal
 */
export function routeOf(routes, method, path) {
  const asked = String(path ?? "").split("/").slice(1);
  let best = null;
  const allowed = [];
  for (const route of routes) {
    const parts = route.path.split("/").slice(1);
    if (parts.length !== asked.length) continue;
    const params = {};
    const shape = [];
    const fits = parts.every((part, i) => {
      const param = PARAM_RE.exec(part);
      shape.push(param ? "1" : "0");
      if (param) {
        params[param[1]] = asked[i];
        return asked[i] !== "";
      }
      return part === asked[i];
    });
    if (!fits) continue;
    if (route.method !== method) {
      if (!allowed.includes(route.method)) allowed.push(route.method);
      continue;
    }
    const rank = shape.join("");
    if (!best || rank < best.rank) best = { route, params, rank };
  }
  return { route: best?.route ?? null, params: best?.params ?? {}, allowed };
}

/**
 * The code of a web app hosted by Technas: routes that receive a request and return JSON. Declare them
 * with `get`, `post`, `put`, `patch` and `delete`, then end the file with `export const handle = app.handle;`.
 */
export class App {
  #routes = [];

  /**
   * @param {string} name the identifier of the app on your account: a lowercase letter, then 1 to 31 lowercase letters,
   *   digits or underscores. It is the name of `technas deploy/invoke/logs/remove <name>`; visitors never see it.
   * @param {{ origins?: Origin[], timeout?: number, timezone?: string, language?: string, network?: string[], sdk?: boolean }} [options]
   *   origins: the sites whose pages may read the answers from a browser (5 at most, or `Origin.Any` alone; none: no other site);
   *   timeout: how long one answer may take, in seconds, from 1 to 30; timezone: a `Timezone` constant (what `ctx.now()` reads in);
   *   language: a `Language` constant; network: the hosts your code calls; sdk: true for `ctx.technas`
   */
  constructor(name, options = {}) {
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      throw new WebError("invalid_app", `The name of an app is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores, e.g. "garage_api", received ${show(name)}.`);
    }
    if (!isObject(options)) throw new WebError("invalid_app", `The options of an app are an object, e.g. new App("${name}", { origins: [new Origin("https://example.com")] }).`);
    const known = ["origins", "timeout", "timezone", "language", "network", "sdk"];
    const unknown = Object.keys(options).find((key) => !known.includes(key));
    if (unknown) throw new WebError("invalid_app", `Unknown option \`${unknown}\`: an app takes ${known.join(", ")}.`);
    const { origins = [], timeout = 3, timezone = Timezone.AFRICA_LOME, language = Language.FR, network = [], sdk = false } = options;
    if (!Array.isArray(origins) || origins.some((origin) => !(origin instanceof Origin))) {
      throw new WebError("invalid_app", `\`origins\` is a list of Origin objects, e.g. origins: [new Origin("https://example.com")], received ${show(origins)}.`);
    }
    if (origins.includes(Origin.Any) && origins.length > 1) {
      throw new WebError("invalid_app", "`origins`: Origin.Any already lets every site read the answers. Write origins: [Origin.Any], or list your sites without it.");
    }
    if (origins.length > LIMITS.origins) throw new WebError("invalid_app", `\`origins\` has ${origins.length} origins, ${LIMITS.origins} at most. For a public API: origins: [Origin.Any].`);
    const twice = origins.find((origin, i) => origins.findIndex((other) => other.address === origin.address) !== i);
    if (twice) throw new WebError("invalid_app", `\`origins\` lists ${twice.address} twice.`);
    if (typeof timeout !== "number" || !(timeout >= LIMITS.timeoutMin && timeout <= LIMITS.timeoutMax)) {
      throw new WebError("invalid_app", `\`timeout\` is how long one answer may take, in seconds, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax}, received ${show(timeout)}.`);
    }
    let zone = typeof timezone === "string" && (timezone.includes("/") || timezone === "UTC");
    try {
      if (zone) new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    } catch {
      zone = false;
    }
    if (!zone) throw new WebError("invalid_app", `\`timezone\` is a Timezone constant of technas/bot, e.g. Timezone.AFRICA_LOME, received ${show(timezone)}.`);
    if (typeof language !== "string" || !LANGUAGE_RE.test(language)) {
      throw new WebError("invalid_app", `\`language\` is a Language constant of technas/bot, e.g. Language.FR, received ${show(language)}.`);
    }
    if (!Array.isArray(network) || network.length > LIMITS.hosts || network.some((host) => typeof host !== "string" || !HOST_RE.test(host))) {
      throw new WebError("invalid_app", `\`network\` is the list of the hosts your code calls, ${LIMITS.hosts} at most, names only: ["api.example.com"], not "https://api.example.com/v1".`);
    }
    if (typeof sdk !== "boolean") throw new WebError("invalid_app", `\`sdk\` is true or false, received ${show(sdk)}.`);
    /** The name of the app: what `technas deploy` puts in service. */
    this.name = name;
    /** The sites whose pages may read the answers from a browser. */
    this.origins = Object.freeze([...origins]);
    /** Seconds one answer may take. */
    this.timeout = timeout;
    /** The time zone `ctx.now()` reads in. */
    this.timezone = timezone;
    /** The language of the app. */
    this.language = language;
    /** The hosts the code calls. */
    this.network = Object.freeze([...network]);
    /** True when the whole SDK travels with the code and `ctx.technas` is there. */
    this.sdk = sdk;
    /**
     * The function Technas calls for each request. Already bound: export it as is.
     *
     *   export const handle = app.handle;
     *
     * @type {(event: object, ctx?: object) => Promise<{ status: number, json: unknown }>}
     */
    this.handle = (event, ctx) => this.#handle(event, ctx);
    Object.defineProperty(this.handle, "app", { value: this });
    Object.freeze(this);
  }

  #add(method, path, second, third) {
    const name = method.toLowerCase();
    const [options, handler] = typeof second === "function" && third === undefined ? [{}, second] : [second, third];
    const call = `app.${name}(${JSON.stringify(typeof path === "string" ? path : "/api/…")}`;
    if (!isObject(options) || typeof handler !== "function") {
      throw new WebError("invalid_route", `${call}, handler) takes the path, then a function (request, ctx) => new Json(…)`
        + `${WITH_BODY.includes(method) ? `; with a typed body: ${call}, { body: Booking }, handler)` : ""}.`);
    }
    const unknown = Object.keys(options).find((key) => key !== "body");
    if (unknown) throw new WebError("invalid_route", `Unknown option \`${unknown}\` for ${call}, …): a route takes body.`);
    pathOf(path);
    if ("body" in options && !WITH_BODY.includes(method)) {
      throw new WebError("invalid_route", `A ${method} request carries no body: read request.query (or request.queryAs(Type)) in ${call}, handler).`);
    }
    const fields = "body" in options ? fieldsOf(options.body, `The body of ${method} ${path}`) : null;
    if (this.#routes.some((route) => route.method === method && route.path === path)) {
      throw new WebError("invalid_route", `${method} ${path} is declared twice: a method and a path have one handler.`);
    }
    if (this.#routes.length >= LIMITS.routes) {
      throw new WebError("invalid_route", `An app has ${LIMITS.routes} routes at most: ${method} ${path} is one too many. Join two routes with a parameter, or make a second app.`);
    }
    this.#routes.push({ method, path, body: fields ? options.body : null, fields, handler });
    return this;
  }

  /**
   * What the app answers to a GET request on this path.
   *
   * @param {string} path "/api/tarifs", or with a parameter "/api/tarifs/{code}" (read in `request.params.code`)
   * @param {(request: Request, ctx: Context) => Json | unknown} handler returns a Json (plain data is answered with `Status.OK`)
   */
  get(path, handler, ...rest) {
    return this.#add(Method.GET, path, handler, ...rest);
  }

  /**
   * What the app answers to a POST request on this path. With `{ body: Type }`, the body is read as an
   * object of that class, and a body that does not fit is answered 422 before your code.
   *
   * @param {string} path
   * @param {{ body?: Function } | Function} options or the handler, for a body read as it came
   * @param {(request: Request, ctx: Context) => Json | unknown} [handler]
   */
  post(path, options, handler) {
    return this.#add(Method.POST, path, options, handler);
  }

  /** What the app answers to a PUT request on this path. Same form as `post`. */
  put(path, options, handler) {
    return this.#add(Method.PUT, path, options, handler);
  }

  /** What the app answers to a PATCH request on this path. Same form as `post`. */
  patch(path, options, handler) {
    return this.#add(Method.PATCH, path, options, handler);
  }

  /** What the app answers to a DELETE request on this path. Same form as `get`. */
  delete(path, handler, ...rest) {
    return this.#add(Method.DELETE, path, handler, ...rest);
  }

  /** The routes declared, in order: `{ method, path }`. */
  get routes() {
    return this.#routes.map(({ method, path }) => Object.freeze({ method, path }));
  }

  /**
   * What `technas deploy` sends with the code: name, routes, origins, timeout, time zone, language, hosts.
   * Built from this object: you write none of it by hand.
   */
  manifest() {
    if (!this.#routes.length) {
      throw new WebError("invalid_app", `The app ${this.name} answers nothing yet: add app.get("/api/…", (request, ctx) => new Json({ … })).`);
    }
    return {
      nom: this.name,
      evenements: [WEB],
      web: { routes: this.#routes.map(({ method, path }) => ({ method, path })), origines: this.origins.map((origin) => origin.address) },
      delai_s: this.timeout,
      fuseau: this.timezone,
      langue: this.language,
      reseau: [...this.network],
    };
  }

  async #answer(event, raw) {
    const method = String(event.method ?? "").toUpperCase();
    const path = String(event.path ?? "");
    const { route, params } = routeOf(this.#routes, method, path);
    if (!route) return Json.error(Status.NOT_FOUND, `No route answers ${METHODS.includes(method) ? method : "this method on"} ${path.length > 100 ? "this path" : path}.`);
    let connect = {};
    if (raw?.technas) connect = { technas: raw.technas };
    else if (this.sdk) {
      try {
        ({ createTechnas: connect.connect } = await import("./index.js"));
      } catch (error) {
        throw new WebError("sdk_missing", `The app ${this.name} is built with { sdk: true } but the Technas SDK is not next to its code `
          + `(${error?.message ?? error}). Put it in service with \`technas deploy\`, which packs the SDK with the app.`);
      }
    }
    const ctx = new WebContext({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, track: event.track },
      { timezone: event.timezone ?? this.timezone, language: event.language ?? this.language, now: event.now, ...connect });
    const where = `The handler of ${route.method} ${route.path}`;
    try {
      const body = route.fields ? typed(route.body, route.fields, event.body ?? undefined, "body") : deepFreeze(event.body ?? null);
      const request = new Request({ id: event.id, method, path, route: route.path, params, query: event.query, headers: event.headers, body,
        visitor: event.visitor, origin: event.origin });
      return Json.from(await route.handler(request, ctx), where);
    } catch (error) {
      if (error instanceof WebError && error.code === "unprocessable") {
        return new Json({ error: STATUS_NAMES[Status.UNPROCESSABLE], message: error.message, fields: [...error.fields] }, { status: Status.UNPROCESSABLE });
      }
      // The trace goes to the journal of the run, never to the visitor.
      ctx.log(`${where} failed: ${error?.stack ?? error}`);
      return new Json({ error: STATUS_NAMES[Status.SERVER_ERROR] }, { status: Status.SERVER_ERROR });
    }
  }

  async #handle(event, raw) {
    if (!isObject(event)) throw new WebError("invalid_event", `handle(event, ctx) takes an event object, received ${show(event)}.`);
    if (event.type !== WEB) {
      throw new WebError("invalid_event", `Unknown event type ${show(event.type)}: a web app receives "${WEB}" only. A bot is written with technas/bot, in a function of its own.`);
    }
    return (await this.#answer(event, raw)).toWire();
  }

  /**
   * Plays a request on this machine, as a visitor would send it: no network, no key, nothing sent.
   * Gives the answer: `.status`, `.value`, `.ok`. A handler that throws gives `Status.SERVER_ERROR`, as in
   * service: pass `{ log: console.log }` to read its trace.
   *
   *   const answer = await app.testRequest(Method.POST, "/api/rendez-vous", { body: { service: "vidange", day: "2026-12-20", phone: "+22890000001" } });
   *
   * @param {string} method a `Method` constant
   * @param {string} path the path asked, parameters filled in: "/api/tarifs/vidange"
   * @param {{ query?: Record<string, string>, body?: unknown, headers?: Record<string, string>, origin?: Origin | null, visitor?: string, id?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   *   technas: what `ctx.technas` is during the test, e.g. a fake client, so that nothing is called
   * @returns {Promise<Json>}
   */
  async testRequest(method, path, options = {}) {
    if (!METHODS.includes(method)) {
      throw new WebError("invalid_event", `testRequest takes a Method constant first (${namesOf(Method).map((key) => `Method.${key}`).join(", ")}), received ${show(method)}.`);
    }
    if (typeof path !== "string" || !path.startsWith("/") || /[?#\s]/.test(path)) {
      throw new WebError("invalid_event", `testRequest takes the path asked, e.g. "/api/tarifs/vidange" (the query goes in { query: { … } }), received ${show(path)}.`);
    }
    if (!isObject(options)) throw new WebError("invalid_event", `testRequest: the options are an object, e.g. { body: { … } }, received ${show(options)}.`);
    const { query = {}, body = null, headers = {}, origin = null, visitor = "v_test", id = "test", secrets = {}, now, log = () => {}, technas } = options;
    if (!isPlain(query) || Object.values(query).some((value) => typeof value !== "string")) {
      throw new WebError("invalid_event", `testRequest: \`query\` is an object of texts, e.g. { query: { day: "2026-12-20" } }, received ${show(query)}.`);
    }
    if (!isPlain(headers) || Object.values(headers).some((value) => typeof value !== "string")) {
      throw new WebError("invalid_event", `testRequest: \`headers\` is an object of texts, e.g. { headers: { "accept-language": "fr" } }, received ${show(headers)}.`);
    }
    if (origin !== null && !(origin instanceof Origin)) {
      throw new WebError("invalid_event", `testRequest: \`origin\` is an Origin, e.g. { origin: new Origin("https://example.com") }, received ${show(origin)}.`);
    }
    if (body !== null && !WITH_BODY.includes(method)) throw new WebError("invalid_event", `testRequest: a ${method} request carries no body: give { query: { … } }.`);
    let sent = null;
    try {
      sent = body === null ? null : JSON.parse(JSON.stringify(body));
    } catch { /* said below */ }
    if (body !== null && (sent === null || typeof sent !== "object")) {
      throw new WebError("invalid_event", `testRequest: \`body\` is what the request carries as JSON, an object or a list, received ${show(body)}.`);
    }
    // As Technas does: the origin reaches the code only when the app allows it.
    const allowed = origin !== null && (this.origins.includes(Origin.Any) || this.origins.some((one) => one.address === origin.address));
    const event = { type: WEB, id, method, path, query: { ...query }, headers: Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])),
      body: sent, visitor, origin: allowed ? origin.address : null, language: this.language, timezone: this.timezone,
      now: Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000) };
    return this.#answer(event, { version: 0, secrets, log, technas, deadline: Date.now() + this.timeout * 1000 });
  }
}
