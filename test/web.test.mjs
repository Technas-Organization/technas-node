// 0.11.0: a web app, hosted like a bot. A request comes in, JSON goes out. The objects of `technas/web` (App, Request,
// Json, Origin, Field, Status, Method), the manifest they write, the event read and the answer returned, the local
// server of `technas run --web` and its refusals, `init --web`, `check`, `deploy`, `invoke --get/--post`, `logs`, and
// the docs. No network beyond this machine: the local server listens on 127.0.0.1, Technas is a stand-in.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Bot, BotError, Context, Language, Timezone, ToolResult, plainOf } from "../src/bot.mjs";
import { EVENTS, TechnasError, VERSION, WEB_EVENT, WEB_METHODS, WEB_PORT, check, createTechnasFunctions, messageEvent, pack, readManifest, responseDefects, run, serve,
  webEvent } from "../src/functions.js";
import { GUIDE, commandHelp, guideText } from "../src/guide.js";
import { Country, Currency, Money } from "../src/pay.js";
import { App, Field, Json, LIMITS, Method, Origin, Request, Status, WebError } from "../src/web.mjs";
import { SECRET, sink, technas, unzip } from "./helpers.mjs";
import { main } from "../src/cli.js";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "technas-web-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const { NODE_TEST_CONTEXT, ...ENV } = process.env;

let count = 0;
function folder(files, name = `app_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "web.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

function refused(build, code, ...words) {
  let error = null;
  try {
    build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof WebError, `should have thrown WebError: ${error}`);
  assert.equal(error.code, code, error.message);
  for (const word of words) assert.ok(error.message.includes(word), `${word} is missing in: ${error.message}`);
  return error;
}

const throwsTechnas = async (promise, code) => {
  const error = await promise.then(() => assert.fail("should have thrown"), (e) => e);
  assert.ok(error instanceof TechnasError, String(error?.stack ?? error));
  assert.equal(error.code, code);
  return error;
};

const Path = Object.freeze({ Prices: "/api/tarifs", Price: "/api/tarifs/{code}", Bookings: "/api/rendez-vous" });
class Booking {
  static fields = { service: Field.text(), day: Field.text(), phone: Field.text() };

  get label() {
    return `${this.service} on ${this.day}`;
  }
}

function garage(options = { origins: [new Origin("https://example.com")] }) {
  const calls = [];
  const app = new App("garage_api", options);
  app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));
  app.get(Path.Price, (request, ctx) => (request.params.code === "vidange" ? new Json({ price: 15000 }) : Json.error(Status.NOT_FOUND, "unknown service")));
  app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
    calls.push(request);
    ctx.log("booking", request.body.service, request.body.day);
    return new Json({ number: request.id }, { status: Status.CREATED });
  });
  return { app, calls };
}

// The same app as a folder: what `technas init --web` would leave, shorter.
const WEB = `import { App, Field, Json, Origin, Status } from "technas/web";
const Path = Object.freeze({ Prices: "/api/tarifs", Price: "/api/tarifs/{code}", Bookings: "/api/rendez-vous", Echo: "/api/echo", Boom: "/api/boum", Big: "/api/gros" });
class Booking { static fields = { service: Field.text(), day: Field.text(), phone: Field.text() }; }
const app = new App("garage_api", { origins: [new Origin("https://example.com")], timeout: 2 });
app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));
app.get(Path.Price, (request, ctx) => (request.params.code === "vidange" ? new Json({ price: 15000 }) : Json.error(Status.NOT_FOUND, "unknown service")));
app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
  ctx.log("booking", request.body.service, request.body.day);
  return new Json({ number: request.id.length > 0, service: request.body.service }, { status: Status.CREATED });
});
app.put(Path.Echo, (request, ctx) => ({ body: request.body, query: request.query, headers: request.headers, origin: request.origin, visitor: request.visitor,
  zone: ctx.timezone, key: Object.keys(ctx.secrets) }));
app.get(Path.Boom, () => { throw new RangeError("the code fell"); });
app.get(Path.Big, () => process.exit(3));
export const handle = app.handle;
`;

// ---- The constants and the small objects ---------------------------------------------------------

test("Method and Status are frozen constants; Json.error names the status in lowercase", () => {
  assert.deepEqual({ ...Method }, { Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE" });
  assert.deepEqual({ ...Status }, { Ok: 200, Created: 201, Accepted: 202, BadRequest: 400, Unauthorized: 401, Forbidden: 403, NotFound: 404, Conflict: 409, Gone: 410,
    Unprocessable: 422, TooManyRequests: 429, ServerError: 500, Unavailable: 503 });
  assert.ok(Object.isFrozen(Method) && Object.isFrozen(Status) && Object.isFrozen(LIMITS));
  assert.deepEqual(Object.values(Method), WEB_METHODS);
  const names = Object.values(Status).filter((status) => status >= 400).map((status) => Json.error(status, "no").value.error);
  assert.deepEqual(names, ["bad_request", "unauthorized", "forbidden", "not_found", "conflict", "gone", "unprocessable", "too_many_requests", "server_error", "unavailable"]);
  assert.deepEqual(Json.error(Status.NOT_FOUND, "unknown service").toWire(), { status: 404, json: { error: "not_found", message: "unknown service" } });
  refused(() => Json.error(Status.OK, "fine"), "invalid_json", "400 or more", "Status.OK");
  refused(() => Json.error(Status.NOT_FOUND, ""), "invalid_json", "one sentence");
  refused(() => Json.error(404.5, "no"), "invalid_json", "Status constant");
  assert.deepEqual({ ...LIMITS }, { routes: 20, origins: 5, pathLength: 200, requestBytes: 16384, responseBytes: 65536, timeoutMin: 1, timeoutMax: 30, hosts: 20,
    visitorRequestsPerMinute: 20, messageLength: 300 });
});

test("a Json is plain data and a Status constant: an object of your own class is written with its fields", () => {
  const json = new Json({ a: [1, "two", null, true] });
  assert.deepEqual([json.status, json.ok, json.value], [200, true, { a: [1, "two", null, true] }]);
  assert.ok(Object.isFrozen(json) && Object.isFrozen(json.value) && Object.isFrozen(json.value.a));
  assert.deepEqual(new Json(null).toWire(), { status: 200, json: null });
  assert.deepEqual(new Json("text", { status: Status.ACCEPTED }).toWire(), { status: 202, json: "text" });
  const booking = Object.assign(new Booking(), { service: "vidange", day: "2026-12-20", phone: "+22890000001" });
  assert.deepEqual(new Json([booking]).value, [{ service: "vidange", day: "2026-12-20", phone: "+22890000001" }]);
  assert.equal(new Json({ error: "x" }, { status: Status.CONFLICT }).ok, false);
  refused(() => new Json(undefined), "invalid_json", "new Json(null)");
  refused(() => new Json(() => 1), "invalid_json", "a function");
  refused(() => new Json({}, { status: 204 }), "invalid_json", "Status constant", "received 204");
  refused(() => new Json({}, { status: 304 }), "invalid_json");
  refused(() => new Json({}, { status: "200" }), "invalid_json");
  refused(() => new Json({}, { headers: {} }), "invalid_json", "{ status }");
  refused(() => new Json("x".repeat(LIMITS.responseBytes)), "invalid_json", "65538 bytes", "65536 at most");
  const loop = {};
  loop.self = loop;
  refused(() => new Json(loop), "invalid_json", "The value of a Json holds a loop at `self`", "Give its id");
  assert.equal(Json.from(json), json);
  assert.deepEqual(Json.from({ a: 1 }).toWire(), { status: 200, json: { a: 1 } });
  refused(() => Json.from(undefined, "The handler of GET /x"), "invalid_json", "The handler of GET /x returned nothing", "new Json(");
});

test("an Origin is checked when it is built: https and a host, nothing after; Origin.Any, Origin.local", () => {
  assert.equal(new Origin("https://example.com").address, "https://example.com");
  assert.equal(String(new Origin("https://shop.example.com")), "https://shop.example.com");
  assert.equal(Origin.local(5173).address, "http://localhost:5173");
  assert.equal(new Origin("http://localhost:3000").address, "http://localhost:3000");
  assert.ok(Origin.Any instanceof Origin && Origin.Any.address === "*" && Object.isFrozen(Origin.Any));
  for (const wrong of ["https://example.com/", "https://example.com/shop", "http://example.com", "example.com", "https://example.com:8443", "https://localhost", "http://localhost",
    "https://Example.com", "https://example.com?x=1", " https://example.com", 42, null, undefined]) refused(() => new Origin(wrong), "invalid_origin", "new Origin(\"https://example.com\")");
  refused(() => new Origin("https://example.com/shop"), "invalid_origin", "Remove what follows the host: new Origin(\"https://example.com\")");
  refused(() => new Origin("*"), "invalid_origin", "Origin.Any");
  for (const wrong of [0, 70000, 1.5, "5173"]) refused(() => Origin.local(wrong), "invalid_origin", "Origin.local(5173)");
});

test("an App is checked when it is built, and each route when it is declared", () => {
  for (const wrong of ["x", "Garage", "garage-api", "1api", "", 42, "a".repeat(33)]) refused(() => new App(wrong), "invalid_app", "name of an app");
  refused(() => new App("garage_api", { origin: [] }), "invalid_app", "Unknown option `origin`", "origins, timeout, timezone, language, network, sdk");
  refused(() => new App("garage_api", { origins: ["https://example.com"] }), "invalid_app", "list of Origin objects");
  refused(() => new App("garage_api", { origins: [Origin.Any, Origin.local(1)] }), "invalid_app", "origins: [Origin.Any]");
  refused(() => new App("garage_api", { origins: [1, 2, 3, 4, 5, 6].map((n) => new Origin(`https://s${n}.example.com`)) }), "invalid_app", "6 origins, 5 at most");
  refused(() => new App("garage_api", { origins: [new Origin("https://example.com"), new Origin("https://example.com")] }), "invalid_app", "twice");
  for (const timeout of [0, 31, "3", NaN]) refused(() => new App("garage_api", { timeout }), "invalid_app", "from 1 to 30");
  refused(() => new App("garage_api", { timezone: "Lome" }), "invalid_app", "Timezone.AFRICA_LOME");
  refused(() => new App("garage_api", { language: "french" }), "invalid_app", "Language.FR");
  refused(() => new App("garage_api", { network: ["https://api.example.com/v1"] }), "invalid_app", "names only");
  refused(() => new App("garage_api", { sdk: "yes" }), "invalid_app", "true or false");
  const app = new App("garage_api", { origins: [Origin.Any], timeout: 10, timezone: Timezone.EUROPE_PARIS, language: Language.EN, network: ["api.example.com"] });
  assert.deepEqual([app.name, app.origins, app.timeout, app.timezone, app.language, app.network, app.sdk], ["garage_api", [Origin.Any], 10, "Europe/Paris", "en", ["api.example.com"], false]);
  assert.ok(Object.isFrozen(app) && Object.isFrozen(app.origins));
  refused(() => app.manifest(), "invalid_app", "answers nothing yet", "app.get(");

  const handler = () => new Json(null);
  for (const path of ["api", "", "/", "/api/", "//api", "/Api", "/api/tarifs?x=1", "/api/{Code}", "/api/{1a}", "/api/{a}{b}", "/api/a b", "/api/..", "/api/é", 42, `/${"a".repeat(200)}`]) {
    refused(() => app.get(path, handler), "invalid_route");
  }
  refused(() => app.get("/api/{code}/{code}", handler), "invalid_route", "names the parameter {code} twice");
  refused(() => app.get("/api/tarifs/", handler), "invalid_route", "Remove the \"/\" at the end");
  refused(() => app.get(Path.Prices), "invalid_route", "then a function (request, ctx) => new Json(");
  refused(() => app.post(Path.Bookings, { body: Booking }), "invalid_route", "{ body: Booking }, handler)");
  refused(() => app.post(Path.Bookings, { schema: Booking }, handler), "invalid_route", "Unknown option `schema`");
  refused(() => app.get(Path.Prices, { body: Booking }, handler), "invalid_route", "A GET request carries no body", "request.query");
  refused(() => app.delete(Path.Price, { body: Booking }, handler), "invalid_route", "A DELETE request carries no body");
  for (const body of [{}, class {}, class { static fields = {}; }, class { static fields = { a: "text" }; }, "Booking"]) {
    refused(() => app.post(Path.Bookings, { body }, handler), "invalid_app", "a class that lists its fields", "static fields");
  }
  refused(() => new Field(), "invalid_app", "Field.text()");
  assert.equal(app.get(Path.Prices, handler).post(Path.Prices, handler).put(Path.Prices, handler).patch(Path.Prices, handler).delete(Path.Prices, handler), app);
  refused(() => app.get(Path.Prices, handler), "invalid_route", "GET /api/tarifs is declared twice");
  assert.deepEqual(app.routes.map((route) => route.method), WEB_METHODS);
  for (let n = app.routes.length; n < LIMITS.routes; n++) app.get(`/r/${n}`, handler);
  refused(() => app.get("/one/too/many", handler), "invalid_route", "20 routes at most");
});

// ---- The manifest, the event and the answer ------------------------------------------------------

test("the manifest is read from the App: routes, origins, the event, and nothing of a bot", () => {
  const { app } = garage();
  assert.deepEqual(app.manifest(), { nom: "garage_api", evenements: ["web.request"],
    web: { routes: [{ method: "GET", path: "/api/tarifs" }, { method: "GET", path: "/api/tarifs/{code}" }, { method: "POST", path: "/api/rendez-vous" }],
      origines: ["https://example.com"] },
    delai_s: 3, fuseau: "Africa/Lome", langue: "fr", reseau: [] });
  assert.deepEqual(garage({ origins: [Origin.Any] }).app.manifest().web.origines, ["*"]);
  assert.deepEqual(garage({}).app.manifest().web.origines, []);
  assert.deepEqual(garage({ origins: [Origin.local(5173)] }).app.manifest().web.origines, ["http://localhost:5173"]);
  assert.equal(app.handle.app, app);
  assert.equal(WEB_EVENT, "web.request");
  assert.ok(EVENTS.includes(WEB_EVENT));
});

test("handle reads the event of the contract and returns { status, json }", async () => {
  const { app, calls } = garage();
  const lines = [];
  const ctx = { function: "garage_api", version: 4, secrets: { CLE_API: "k" }, deadline: Date.now() + 3000, log: (...parts) => lines.push(parts.join(" ")) };
  const event = { type: "web.request", id: "3f9a", method: "GET", path: "/api/tarifs", query: { jour: "2026-12-20" },
    headers: { "accept-language": "fr", "content-type": "application/json", "user-agent": "curl/8" }, body: null, visitor: "v_3f9a", origin: "https://example.com" };
  assert.deepEqual(await app.handle(event, ctx), { status: 200, json: [{ code: "vidange", price: 15000 }] });
  assert.deepEqual(await app.handle({ ...event, path: "/api/tarifs/vidange" }, ctx), { status: 200, json: { price: 15000 } });
  assert.deepEqual(await app.handle({ ...event, path: "/api/tarifs/peinture" }, ctx), { status: 404, json: { error: "not_found", message: "unknown service" } });
  const body = { service: "vidange", day: "2026-12-20", phone: "+22890000001" };
  assert.deepEqual(await app.handle({ ...event, method: "POST", path: "/api/rendez-vous", body }, ctx), { status: 201, json: { number: "3f9a" } });
  const [request] = calls;
  assert.ok(request instanceof Request && Object.isFrozen(request));
  assert.deepEqual([request.id, request.method, request.path, request.route, request.params, request.query, request.visitor, request.origin],
    ["3f9a", Method.POST, "/api/rendez-vous", Path.Bookings, {}, { jour: "2026-12-20" }, "v_3f9a", "https://example.com"]);
  assert.deepEqual(request.headers, { "accept-language": "fr", "content-type": "application/json", "user-agent": "curl/8" });
  assert.ok(request.body instanceof Booking && Object.isFrozen(request.body), "the body is an object of the class the route declares");
  assert.deepEqual([{ ...request.body }, request.body.label], [body, "vidange on 2026-12-20"]);
  assert.deepEqual(lines, ["booking vidange 2026-12-20"]);
  // Outside the routes (Technas answers these itself before the code): a 404 all the same.
  assert.deepEqual(await app.handle({ ...event, path: "/nope" }, ctx), { status: 404, json: { error: "not_found", message: "No route answers GET /nope." } });
  assert.equal((await app.handle({ ...event, method: "DELETE" }, ctx)).status, 404);
  // An event that is not a request of the web is not answered: a bot is another function.
  await assert.rejects(app.handle(messageEvent("42"), ctx), (error) => error instanceof WebError && error.code === "invalid_event" && error.message.includes("technas/bot"));
  await assert.rejects(app.handle(null, ctx), (error) => error.code === "invalid_event");
});

test("a typed body that does not fit: 422 with the fields, and the handler is not called", async () => {
  const { app, calls } = garage();
  const post = (body) => app.testRequest(Method.POST, Path.Bookings, { body });
  let answer = await post({ service: "vidange", day: "2026-12-20" });
  assert.deepEqual([answer.status, answer.value], [422, { error: "unprocessable", message: "The body does not fit: `phone` is missing.", fields: ["phone"] }]);
  answer = await post({ service: "vidange", day: 20, phone: "+22890000001", colour: "red" });
  assert.deepEqual(answer.value, { error: "unprocessable", message: "The body does not fit: `day` is a text, received 20; `colour` is not expected.", fields: ["day", "colour"] });
  answer = await post({ service: null, day: "d", phone: "p" });
  assert.deepEqual(answer.value.fields, ["service"], "null is a missing field");
  answer = await post([{ service: "vidange" }]);
  assert.deepEqual([answer.status, answer.value.fields], [422, []]);
  assert.ok(answer.value.message.startsWith("The body is a JSON object with `service`, `day`, `phone`, received"));
  answer = await app.testRequest(Method.POST, Path.Bookings);
  assert.equal(answer.value.message, "The body is missing: send a JSON object with `service`, `day`, `phone`.");
  assert.equal(calls.length, 0, "the handler never ran");

  // Every kind of field, and the optional ones.
  class Order {
    static fields = { name: Field.text(), price: Field.number(), seats: Field.integer(), paid: Field.boolean(), note: Field.text().optional(), tip: Field.number().optional() };
  }
  const app2 = new App("orders").post("/o", { body: Order }, (request) => new Json({ ...request.body, hasNote: "note" in request.body }));
  answer = await app2.testRequest(Method.POST, "/o", { body: { name: "a", price: 1.5, seats: 2, paid: false } });
  assert.deepEqual([answer.status, answer.value], [200, { name: "a", price: 1.5, seats: 2, paid: false, hasNote: false }]);
  answer = await app2.testRequest(Method.POST, "/o", { body: { name: 1, price: "1.5", seats: 2.5, paid: "false", note: 3, tip: null } });
  assert.deepEqual(answer.value.fields, ["name", "price", "seats", "paid", "note"], "a body is typed JSON: a number written as a text is refused");
  assert.equal(answer.value.message, "The body does not fit: `name` is a text, received 1; `price` is a number, received \"1.5\"; `seats` is a whole number, received 2.5; "
    + "`paid` is true or false, received \"false\"; `note` is a text, received 3.");
  assert.deepEqual([Field.text().required, Field.text().optional().required, Field.integer().kind, Field.boolean().optional().kind], [true, false, "integer", "boolean"]);
});

test("request.queryAs reads a typed query from its texts, and answers 422 when it does not fit", async () => {
  class Search {
    static fields = { day: Field.text(), max: Field.integer().optional(), open: Field.boolean().optional() };
  }
  const app = new App("garage_api").get("/api/tarifs", (request) => new Json(request.queryAs(Search)));
  let answer = await app.testRequest(Method.GET, "/api/tarifs", { query: { day: "2026-12-20", max: "3", open: "true" } });
  assert.deepEqual([answer.status, answer.value], [200, { day: "2026-12-20", max: 3, open: true }]);
  answer = await app.testRequest(Method.GET, "/api/tarifs", { query: { max: "three", page: "2" } });
  assert.deepEqual([answer.status, answer.value], [422, { error: "unprocessable", fields: ["day", "max", "page"],
    message: "The query does not fit: `day` is missing; `max` is a whole number, received \"three\"; `page` is not expected." }]);
});

test("a route that throws: 500 server_error, the trace in the journal, never in the answer", async () => {
  const app = new App("garage_api");
  app.get("/boum", () => { throw new RangeError("the database password is hunter2"); });
  app.get("/rien", () => {});
  app.get("/memoire", (request, ctx) => new Json(ctx.state));
  app.get("/oubli", (request, ctx) => { ctx.clearState(); return new Json(null); });
  app.get("/sdk", (request, ctx) => new Json(typeof ctx.technas));
  app.get("/ctx", (request, ctx) => new Json({ context: ctx instanceof Context, zone: ctx.timezone, language: ctx.language, hour: ctx.now().hour, key: ctx.secret("CLE_API"),
    left: ctx.remaining() > 0, name: ctx.function }));
  const lines = [];
  const log = (...parts) => lines.push(parts.join(" "));
  let answer = await app.testRequest(Method.GET, "/boum", { log });
  assert.deepEqual([answer.status, answer.value], [500, { error: "server_error" }]);
  assert.ok(lines[0].startsWith("The handler of GET /boum failed: RangeError: the database password is hunter2\n    at "), lines[0]);
  assert.deepEqual(await app.handle({ type: "web.request", method: "GET", path: "/boum" }, { log }), { status: 500, json: { error: "server_error" } });
  answer = await app.testRequest(Method.GET, "/rien", { log });
  assert.equal(answer.status, 500);
  assert.ok(lines.at(-1).includes("The handler of GET /rien returned nothing: return new Json("));
  // The same Context as a bot, without the memory of a conversation.
  for (const path of ["/memoire", "/oubli"]) {
    assert.equal((await app.testRequest(Method.GET, path, { log })).status, 500);
    assert.ok(lines.at(-1).includes("ctx.state does not exist in a web app") && lines.at(-1).includes("your own database"), lines.at(-1));
  }
  assert.equal((await app.testRequest(Method.GET, "/sdk", { log })).status, 500);
  assert.ok(lines.at(-1).includes("new App(\"garage_api\", { sdk: true })"));
  answer = await app.testRequest(Method.GET, "/sdk", { technas: { pay: {} } });
  assert.deepEqual([answer.status, answer.value], [200, "object"]);
  answer = await app.testRequest(Method.GET, "/ctx", { secrets: { CLE_API: "k" }, now: new Date("2026-12-14T10:30:00Z") });
  assert.deepEqual(answer.value, { context: true, zone: "Africa/Lome", language: "fr", hour: 10, key: "k", left: true, name: "garage_api" });
});

test("testRequest plays a request as a visitor would send it, and refuses a request that cannot exist", async () => {
  const seen = [];
  const app = new App("garage_api", { origins: [new Origin("https://example.com")] });
  app.put("/api/echo", (request) => { seen.push(request); return { ok: true }; });
  app.get("/api/tarifs/special", () => "the special");
  app.get("/api/tarifs/{code}", (request) => request.params.code);
  let answer = await app.testRequest(Method.PUT, "/api/echo", { body: [1, 2], query: { a: "1" }, headers: { "Accept-Language": "fr" }, origin: new Origin("https://example.com") });
  assert.deepEqual([answer.status, answer.value, seen[0].body, seen[0].query, seen[0].headers, seen[0].origin, seen[0].visitor, seen[0].id],
    [200, { ok: true }, [1, 2], { a: "1" }, { "accept-language": "fr" }, "https://example.com", "v_test", "test"]);
  await app.testRequest(Method.PUT, "/api/echo", { origin: new Origin("https://other.example.com") });
  assert.deepEqual([seen[1].origin, seen[1].body], [null, null], "an origin the app does not allow never reaches the code");
  assert.equal((await app.testRequest(Method.GET, "/api/tarifs/special")).value, "the special", "a part written in full wins over a parameter");
  assert.equal((await app.testRequest(Method.GET, "/api/tarifs/vidange")).value, "vidange");
  assert.equal((await app.testRequest(Method.GET, "/api/tarifs")).status, 404);
  for (const [build, word] of [[() => app.testRequest("GET ", "/x"), "Method constant"], [() => app.testRequest(Method.GET, "x"), "the path asked"],
    [() => app.testRequest(Method.GET, "/x?a=1"), "{ query: { … } }"], [() => app.testRequest(Method.GET, "/x", { query: { a: 1 } }), "object of texts"],
    [() => app.testRequest(Method.GET, "/x", { body: {} }), "carries no body"], [() => app.testRequest(Method.PUT, "/api/echo", { body: "text" }), "an object or a list"],
    [() => app.testRequest(Method.GET, "/x", { origin: "https://example.com" }), "is an Origin"]]) {
    await assert.rejects(build(), (error) => error instanceof WebError && error.code === "invalid_event" && error.message.includes(word), word);
  }
  assert.ok(new WebError("x", "y") instanceof BotError, "one family of errors with technas/bot");
});

// ---- The folder: manifest, checks, archive, local run ----------------------------------------------

test("readManifest and check read the App of the entry file; the archive carries technas/web next to technas/bot", async () => {
  const root = folder({ "web.mjs": WEB });
  const manifest = await readManifest(root);
  assert.deepEqual(manifest, { runtime: "node", entree: "web.mjs", nom: "garage_api", evenements: ["web.request"],
    web: { routes: [{ method: "GET", path: "/api/tarifs" }, { method: "GET", path: "/api/tarifs/{code}" }, { method: "POST", path: "/api/rendez-vous" },
      { method: "PUT", path: "/api/echo" }, { method: "GET", path: "/api/boum" }, { method: "GET", path: "/api/gros" }], origines: ["https://example.com"] },
    delai_s: 2, fuseau: "Africa/Lome", langue: "fr", reseau: [] });
  const found = await check(root);
  assert.deepEqual([found.bot, found.sdk, found.files], [true, false, ["node_modules/technas/bot.mjs", "node_modules/technas/db.mjs", "node_modules/technas/files.mjs", "node_modules/technas/package.json", "node_modules/technas/web.mjs", "technas.json", "web.mjs"]]);
  const files = unzip(await pack(root));
  assert.deepEqual(JSON.parse(files["node_modules/technas/package.json"]), { name: "technas", version: VERSION, type: "module", exports: { "./bot": "./bot.mjs", "./db": "./db.mjs", "./files": "./files.mjs", "./web": "./web.mjs" } });
  assert.ok(files["node_modules/technas/web.mjs"].equals(readFileSync(join(REPO, "src/web.mjs"))));
  // As the hosted launcher does, in a folder where the SDK is NOT installed: import the entry, call handle.
  const home = mkdtempSync(join(tmp, "hosted-"));
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(dirname(join(home, name)), { recursive: true });
    writeFileSync(join(home, name), data);
  }
  writeFileSync(join(home, "launcher.mjs"), `const { handle } = await import("./web.mjs");
console.log(JSON.stringify(await handle({ type: "web.request", id: "r1", method: "POST", path: "/api/rendez-vous", query: {}, headers: {}, body: { service: "vidange", day: "d", phone: "p" },
  visitor: "v_1", origin: null }, { function: "garage_api", version: 1, secrets: {}, deadline: Date.now() + 3000, log: () => {} })));`);
  const done = spawnSync(process.execPath, [join(home, "launcher.mjs")], { cwd: home, env: ENV, encoding: "utf8" });
  assert.deepEqual([done.status, JSON.parse(done.stdout)], [0, { status: 201, json: { number: true, service: "vidange" } }], done.stderr);

  // An app that does not export its handle, or imports technas/pay without the SDK: said with the words of an app.
  let error = await throwsTechnas(readManifest(folder({ "web.mjs": WEB.replace("export const handle = app.handle;", "") })), "invalid_function");
  assert.ok(error.defects[0].includes("builds an App but does not export its handle") && error.defects[0].includes("export const handle = app.handle;"), error.defects[0]);
  error = await throwsTechnas(readManifest(folder({ "web.mjs": `import { Money } from "technas/pay";\n${WEB}` })), "invalid_function");
  assert.ok(error.defects[0].includes("new App(name, { sdk: true })"), error.defects[0]);
  error = await throwsTechnas(readManifest(folder({ "web.mjs": WEB.replace('"garage_api"', '"Garage"') })), "invalid_function");
  assert.ok(error.defects[0].includes("could not be loaded: WebError") && error.defects[0].includes("name of an app"), error.defects[0]);
});

test("a bot project is packed exactly as before: no web module, the same package.json", async () => {
  const root = folder({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }),
    "bot.mjs": 'import { Bot } from "technas/bot";\nconst bot = new Bot("suivi_commande");\nbot.onMessage(() => "Bonjour");\nexport const handle = bot.handle;\n' });
  const files = unzip(await pack(root));
  assert.deepEqual(Object.keys(files).sort(), ["bot.mjs", "node_modules/technas/bot.mjs", "node_modules/technas/db.mjs", "node_modules/technas/files.mjs", "node_modules/technas/package.json", "technas.json"]);
  assert.deepEqual(JSON.parse(files["node_modules/technas/package.json"]), { name: "technas", version: VERSION, type: "module", exports: { "./bot": "./bot.mjs", "./db": "./db.mjs", "./files": "./files.mjs" } });
  assert.deepEqual((await readManifest(root)).evenements, ["whatsapp.message"]);
  // The bot module still loads without the SDK: it imports the two modules that travel with it, nothing else.
  assert.deepEqual(read("src/bot.mjs").match(/^import .*$/gm), ['import { Database, Document, MemoryDatabase, databaseFromContext } from "./db.mjs";',
    'import { Files, MemoryFiles, StoredFile, filesFromContext } from "./files.mjs";']);
  assert.equal(read("src/db.mjs").match(/^import .*$/gm), null);
  assert.equal(read("src/files.mjs").match(/^import .*$/gm), null);
  assert.deepEqual(read("src/web.mjs").match(/^import .*$/gm), ['import { BotError, Context, LIMITS as BOT_LIMITS, Language, Timezone, constants, namesOf, plainOf } from "./bot.mjs";']);
});

test("the manifest of a web app written by hand is checked: routes, origins, and never mixed with a bot", async () => {
  const bare = "export const handle = async () => ({ status: 200, json: null });\n";
  const base = { runtime: "node", entree: "web.mjs", nom: "garage_api", evenements: ["web.request"], web: { routes: [{ method: "GET", path: "/api/tarifs" }], origines: [] } };
  const defectsOf = async (changes) => (await throwsTechnas(readManifest(folder({ "web.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) })), "invalid_function")).defects;
  assert.deepEqual(await readManifest(folder({ "web.mjs": bare, "technas.json": JSON.stringify(base) })), base);
  assert.deepEqual((await readManifest(folder({ "web.mjs": bare, "technas.json": JSON.stringify({ ...base, web: { routes: base.web.routes, origines: ["*"] } }) }))).web.origines, ["*"]);
  const cases = [
    [{ web: undefined }, "\"web.request\" needs `web`"],
    [{ evenements: undefined }, "`web` needs \"web.request\" in `evenements`"],
    [{ evenements: ["whatsapp.message"] }, "`web` needs \"web.request\""],
    [{ evenements: ["web.request", "whatsapp.message"] }, "EITHER a bot OR a web app"],
    [{ evenements: ["web.request", "call.speech"] }, "EITHER a bot OR a web app"],
    [{ evenements: ["web.request", "ai.before_reply"] }, "EITHER a bot OR a web app"],
    [{ outils: [{ nom: "etat_commande", description: "L'état d'une commande." }] }, "EITHER a bot OR a web app"],
    [{ web: [] }, "`web` is { \"routes\""],
    [{ web: { routes: base.web.routes, cache: 60 } }, "`web` is { \"routes\""],
    [{ web: { routes: [] } }, "`web.routes`: 1 to 20 routes, this app has 0"],
    [{ web: { routes: Array.from({ length: 21 }, (_, n) => ({ method: "GET", path: `/r/${n}` })) } }, "1 to 20 routes, this app has 21"],
    [{ web: { routes: [{ method: "HEAD", path: "/api/tarifs" }] } }, "`web.routes[0]` is { \"method\", \"path\" }, with a method among GET, POST, PUT, PATCH, DELETE"],
    [{ web: { routes: [{ method: "GET", path: "api" }] } }, "`web.routes[0].path` starts with \"/\""],
    [{ web: { routes: [{ method: "GET", path: "/Api" }] } }, "`web.routes[0].path`"],
    [{ web: { routes: [{ method: "GET", path: `/${"a".repeat(200)}` }] } }, "200 characters at most"],
    [{ web: { routes: [{ method: "GET", path: "/a/{b}/{b}" }] } }, "each with its own name"],
    [{ web: { routes: [{ method: "GET", path: "/a" }, { method: "GET", path: "/a" }] } }, "GET /a is declared twice"],
    [{ web: { routes: base.web.routes, origines: ["http://example.com"] } }, "`web.origines`: 5 addresses at most"],
    [{ web: { routes: base.web.routes, origines: ["https://example.com/"] } }, "nothing after it"],
    [{ web: { routes: base.web.routes, origines: ["*", "https://example.com"] } }, "[\"*\"] alone"],
    [{ web: { routes: base.web.routes, origines: [1, 2, 3, 4, 5, 6].map((n) => `https://s${n}.example.com`) } }, "5 addresses at most"],
  ];
  for (const [changes, word] of cases) {
    const defects = await defectsOf(changes);
    assert.ok(defects.some((defect) => defect.includes(word)), `${word} is missing in: ${defects.join(" | ")}`);
  }
});

test("responseDefects: a web app answers { status, json } and nothing else", () => {
  assert.deepEqual(responseDefects("web.request", { status: 200, json: null }), []);
  assert.deepEqual(responseDefects("web.request", { status: 599, json: [1] }), []);
  for (const status of [199, 600, 204, 304, 200.5, "200", undefined]) {
    assert.deepEqual(responseDefects("web.request", { status, json: {} }), ["`status` is a whole number from 200 to 599, except 204 and 304: an answer always carries JSON"]);
  }
  assert.deepEqual(responseDefects("web.request", { status: 200 }), ["`json` is required: what the visitor receives (null is allowed)"]);
  assert.deepEqual(responseDefects("web.request", { status: 200, json: 1, etat: {} }),
    ["a web app answers { status, json } and nothing else: `etat` is not sent (a request has no conversation to remember)"]);
  assert.deepEqual(responseDefects("web.request", { status: 200, json: 1, headers: {} }), ["a web app answers { status, json } and nothing else: `headers` is not sent"]);
  assert.deepEqual(responseDefects("web.request", { status: 200, json: "x".repeat(70000) }), ["the answer weighs more than 64 KB"]);
});

test("webEvent builds a request; run plays it on this machine, without a memory", async () => {
  assert.deepEqual(webEvent("GET", "/api/tarifs?jour=2026-12-20&jour=2026-12-21&x=1"), { type: "web.request", method: "GET", path: "/api/tarifs",
    query: { jour: "2026-12-21", x: "1" }, headers: {}, body: null });
  assert.deepEqual(webEvent("post", "/api/rendez-vous", { body: { a: 1 }, query: { b: "2" }, origin: "https://example.com", headers: { "accept-language": "fr" } }),
    { type: "web.request", method: "POST", path: "/api/rendez-vous", query: { b: "2" }, headers: { "accept-language": "fr" }, body: { a: 1 }, origin: "https://example.com" });
  for (const build of [() => webEvent("HEAD", "/x"), () => webEvent("GET", "x"), () => webEvent("GET", "/x", { body: {} }), () => webEvent("POST", "/x", { body: "text" }),
    () => webEvent("POST", "/x", { body: { big: "x".repeat(17000) } }), () => webEvent("GET", "/x", { query: { a: 1 } }), () => webEvent("GET", "/x", { origin: "example.com" })]) {
    assert.throws(build, (error) => error instanceof TechnasError && error.code === "invalid_request");
  }
  const root = folder({ "web.mjs": WEB });
  let result = await run(root, webEvent("GET", "/api/tarifs/vidange"));
  assert.deepEqual([result.ok, result.outcome, result.response, result.state, result.version], [true, "ok", { status: 200, json: { price: 15000 } }, null, null]);
  result = await run(root, webEvent("PUT", "/api/echo?a=1", { body: { b: 2 }, headers: { "accept-language": "fr", cookie: "session=1", authorization: "Bearer x" },
    origin: "https://example.com" }), { secrets: { CLE_API: "valeur-secrete" } });
  assert.deepEqual(result.response, { status: 200, json: { body: { b: 2 }, query: { a: "1" }, headers: { "accept-language": "fr" }, origin: "https://example.com",
    visitor: "v_local", zone: "Africa/Lome", key: ["CLE_API"] } }, "three headers and no more: never a cookie, never an authorization");
  result = await run(root, webEvent("POST", "/api/rendez-vous", { body: { service: "vidange", day: "2026-12-20", phone: "+22890000001" } }));
  assert.deepEqual([result.response, result.logs], [{ status: 201, json: { number: true, service: "vidange" } }, "booking vidange 2026-12-20\n"]);
  result = await run(root, webEvent("GET", "/api/boum"));
  assert.deepEqual([result.ok, result.response], [true, { status: 500, json: { error: "server_error" } }]);
  assert.ok(result.logs.includes("RangeError: the code fell"));
  result = await run(root, webEvent("GET", "/api/gros"));
  assert.deepEqual([result.ok, result.outcome, result.response], [false, "crash", null]);
  assert.equal(readdirSync(root).includes(".technas"), false, "no memory is written for a web app");
  // A bot is not played with a request, nor a web app with a message.
  let error = await throwsTechnas(run(root, messageEvent("42")), "invalid_request");
  assert.ok(error.message.includes("this folder holds a web app, not a bot") && error.message.includes("technas run . --web"));
  const bot = folder({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }),
    "bot.mjs": 'import { Bot } from "technas/bot";\nconst bot = new Bot("suivi_commande");\nbot.onMessage(() => "Bonjour");\nexport const handle = bot.handle;\n' });
  error = await throwsTechnas(run(bot, webEvent("GET", "/api/tarifs")), "invalid_request");
  assert.ok(error.message.includes("this folder holds a bot, not a web app"));
  error = await throwsTechnas(serve(bot, { port: 0 }), "invalid_request");
  assert.ok(error.message.includes("technas init --web"));
});

// ---- The local server: the same refusals as Technas ------------------------------------------------

test("serve: 127.0.0.1 only, and each request answered as Technas would (preflight, 404, 405, 413, 400, CORS, 502)", async () => {
  const root = folder({ "web.mjs": WEB });
  const told = [];
  const server = await serve(root, { port: 0, secrets: { CLE_API: "valeur-secrete" }, onRequest: (request) => told.push(request) });
  try {
    assert.ok(server.port > 0 && server.url === `http://127.0.0.1:${server.port}`);
    assert.deepEqual([server.name, server.origins, server.routes.length], ["garage_api", ["https://example.com"], 6]);
    const ask = async (method, path, { headers = {}, body } = {}) => {
      const response = await fetch(`${server.url}${path}`, { method, headers, body });
      const text = await response.text();
      return { status: response.status, headers: Object.fromEntries(response.headers), json: text ? JSON.parse(text) : null };
    };
    const SITE = { Origin: "https://example.com" };
    const OTHER = { Origin: "https://other.example.com" };
    const cors = (answer) => Object.fromEntries(Object.entries(answer.headers).filter(([name]) => name.startsWith("access-control-") || name === "vary"));

    let answer = await ask("GET", "/api/tarifs?jour=2026-12-20", { headers: SITE });
    assert.deepEqual([answer.status, answer.json], [200, [{ code: "vidange", price: 15000 }]]);
    assert.deepEqual([answer.headers["content-type"], answer.headers["cache-control"], answer.headers["x-content-type-options"]], ["application/json; charset=utf-8", "no-store", "nosniff"]);
    assert.deepEqual(cors(answer), { "access-control-allow-origin": "https://example.com", vary: "Origin" });
    assert.ok(!("access-control-allow-credentials" in answer.headers) && !("set-cookie" in answer.headers));
    // Another site, or a server (no Origin): the code answers, a browser of that site could not read it.
    answer = await ask("GET", "/api/tarifs", { headers: OTHER });
    assert.deepEqual([answer.status, cors(answer)], [200, { vary: "Origin" }]);
    assert.deepEqual(cors(await ask("GET", "/api/tarifs")), { vary: "Origin" });
    assert.equal((await ask("GET", "/api/tarifs", { headers: { Origin: " HTTPS://Example.com " } })).headers["access-control-allow-origin"], "https://example.com", "compared trimmed, in lowercase");

    // The preflight: 204, never the code; the CORS headers only for an origin of the app.
    answer = await ask("OPTIONS", "/api/rendez-vous", { headers: { ...SITE, "Access-Control-Request-Method": "POST" } });
    assert.deepEqual([answer.status, answer.json, cors(answer)], [204, null, { "access-control-allow-origin": "https://example.com", vary: "Origin",
      "access-control-allow-methods": "GET, POST, PUT", "access-control-allow-headers": "content-type", "access-control-max-age": "600" }]);
    assert.equal(answer.headers["cache-control"], "no-store");
    answer = await ask("OPTIONS", "/api/rendez-vous", { headers: { ...OTHER, "Access-Control-Request-Method": "POST" } });
    assert.deepEqual([answer.status, cors(answer)], [204, { vary: "Origin" }], "refused: no CORS header, the browser stops there");
    assert.equal((await ask("OPTIONS", "/nope", { headers: SITE })).status, 204, "the preflight is answered before the path is read");

    // What Technas answers by itself.
    assert.deepEqual(await ask("GET", "/nope").then((a) => [a.status, a.json]), [404, { error: "not_found", message: "Not found" }]);
    assert.deepEqual(await ask("DELETE", "/api/tarifs").then((a) => [a.status, a.json, a.headers.allow]), [405, { error: "method_not_allowed", message: "Method not allowed" }, "GET"]);
    assert.deepEqual(await ask("PATCH", "/api/rendez-vous", { headers: SITE }).then((a) => [a.status, a.headers.allow, cors(a)]),
      [405, "POST", { "access-control-allow-origin": "https://example.com", vary: "Origin" }]);
    assert.equal((await ask("GET", `/${"a".repeat(2000)}`)).status, 404, "a path longer than 2,000 characters is not found");
    // The route first, then the body: a body too heavy on a path that does not exist is a 404.
    assert.equal((await ask("POST", "/nope", { body: "x".repeat(17000) })).status, 404);
    // On DELETE a body is not read (but one too heavy is refused); a query too long is not valid.
    assert.equal((await ask("DELETE", "/api/tarifs", { body: "not json" })).status, 405);
    assert.deepEqual(await ask("GET", `/api/tarifs?x=${"a".repeat(2001)}`).then((a) => [a.status, a.json]), [400, { error: "bad_request", message: "The request is not valid" }]);
    assert.deepEqual(await ask("POST", "/api/rendez-vous", { body: "service=vidange" }).then((a) => [a.status, a.json]),
      [400, { error: "bad_request", message: "The request is not valid" }]);
    assert.equal((await ask("POST", "/api/rendez-vous", { body: "42" })).status, 400, "a JSON body is an object or a list");
    assert.deepEqual(await ask("POST", "/api/rendez-vous", { body: JSON.stringify({ service: "x".repeat(17000) }) }).then((a) => [a.status, a.json]),
      [413, { error: "payload_too_large", message: "The body is too large (16 KB at most)" }]);

    // What the code answers: a typed body refused, a booking, the three headers, the visitor.
    answer = await ask("POST", "/api/rendez-vous", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ service: "vidange", day: "2026-12-20" }) });
    assert.deepEqual([answer.status, answer.json], [422, { error: "unprocessable", message: "The body does not fit: `phone` is missing.", fields: ["phone"] }]);
    answer = await ask("POST", "/api/rendez-vous", { body: JSON.stringify({ service: "vidange", day: "2026-12-20", phone: "+22890000001" }) });
    assert.deepEqual([answer.status, answer.json], [201, { number: true, service: "vidange" }]);
    assert.equal((await ask("POST", "/api/rendez-vous")).status, 422, "no body: null reaches the code, which refuses it");
    answer = await ask("PUT", "/api/echo?a=1&a=2", { headers: { ...SITE, "Accept-Language": "fr", "Content-Type": "application/json", "User-Agent": "essai", Cookie: "session=1",
      Authorization: "Bearer secret", "X-Forwarded-For": "203.0.113.9" }, body: JSON.stringify([1, 2]) });
    assert.deepEqual([answer.json.body, answer.json.query, answer.json.headers, answer.json.origin, answer.json.zone, answer.json.key],
      [[1, 2], { a: "2" }, { "accept-language": "fr", "content-type": "application/json", "user-agent": "essai" }, "https://example.com", "Africa/Lome", ["CLE_API"]]);
    assert.match(answer.json.visitor, /^v_[0-9a-f]{24}$/);
    assert.equal((await ask("PUT", "/api/echo", { headers: OTHER })).json.origin, null);
    assert.deepEqual((await ask("GET", "/api/tarifs/peinture")).json, { error: "not_found", message: "unknown service" });

    // A handler that throws answers 500 itself; a code that stops before answering is a 502.
    assert.deepEqual(await ask("GET", "/api/boum").then((a) => [a.status, a.json]), [500, { error: "server_error" }]);
    assert.deepEqual(await ask("GET", "/api/gros").then((a) => [a.status, a.json]), [502, { error: "unavailable", message: "The service is temporarily unavailable" }]);

    // One line per request: the method, the path, the route as declared, the status, and the journal.
    assert.deepEqual(told.map((t) => `${t.method} ${t.path} ${t.status}`).slice(0, 6),
      ["GET /api/tarifs 200", "GET /api/tarifs 200", "GET /api/tarifs 200", "GET /api/tarifs 200", "OPTIONS /api/rendez-vous 204", "OPTIONS /api/rendez-vous 204"]);
    assert.deepEqual(told.filter((t) => t.method === "OPTIONS").map((t) => t.note), ["preflight", "preflight refused: this origin is not one of the app", "preflight"]);
    assert.equal(told.find((t) => t.status === 201).logs, "booking vidange 2026-12-20\n");
    assert.deepEqual(told.find((t) => t.path === "/api/tarifs/peinture").route, "/api/tarifs/{code}");
    assert.ok(told.find((t) => t.path === "/api/boum").logs.includes("RangeError: the code fell"));
    assert.deepEqual([told.find((t) => t.status === 502).outcome, told.find((t) => t.status === 404).route, told.find((t) => t.status === 404).outcome], ["crash", null, null]);
    assert.ok(told.every((t) => !JSON.stringify(t).includes("valeur-secrete") && Number.isInteger(t.ms)));

    // The code is read again at each request: a route added while the server runs answers.
    writeFileSync(join(root, "web.mjs"), WEB.replace("export const handle", 'app.get("/api/nouveau", () => ({ nouveau: true }));\nexport const handle'));
    assert.deepEqual(await ask("GET", "/api/nouveau").then((a) => [a.status, a.json]), [200, { nouveau: true }]);
    // A file that no longer loads: 502, and the reason in the line of the request, never in the answer.
    writeFileSync(join(root, "web.mjs"), `${WEB}\nthis is not javascript`);
    answer = await ask("GET", "/api/tarifs");
    assert.deepEqual([answer.status, answer.json], [502, { error: "unavailable", message: "The service is temporarily unavailable" }]);
    assert.ok(told.at(-1).logs.includes("could not be loaded"), told.at(-1).logs);

    // The port is taken: said, with another one to try.
    const error = await throwsTechnas(serve(folder({ "web.mjs": WEB }), { port: server.port }), "invalid_request");
    assert.ok(error.message.includes(`port ${server.port} is already taken`) && error.message.includes(`--port ${server.port + 1}`));
  } finally {
    await server.close();
  }
  await assert.rejects(fetch(`${server.url}/api/tarifs`), "the server is stopped");
});

test("serve: a public API answers every site with *", async () => {
  const root = folder({ "web.mjs": WEB.replace('[new Origin("https://example.com")]', "[Origin.Any]") });
  const server = await serve(root, { port: 0 });
  try {
    const response = await fetch(`${server.url}/api/tarifs`, { headers: { Origin: "https://anything.example.com" } });
    assert.deepEqual([response.status, response.headers.get("access-control-allow-origin"), response.headers.get("vary"), server.origins], [200, "*", null, ["*"]]);
    await response.text();
    const preflight = await fetch(`${server.url}/api/tarifs`, { method: "OPTIONS", headers: { Origin: "https://anything.example.com" } });
    assert.deepEqual([preflight.status, preflight.headers.get("access-control-allow-origin")], [204, "*"]);
  } finally {
    await server.close();
  }
});

// ---- The command -------------------------------------------------------------------------------

test("init --web: a web app commented for a beginner, with its tests, that passes check and its own tests", async () => {
  const project = join(tmp, "projet");
  mkdirSync(join(project, "node_modules"), { recursive: true });
  symlinkSync(REPO, join(project, "node_modules/technas"));
  const root = join(project, "garage_api");
  let r = await technas(["init", root, "--web"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.equal(r.out, ["Technas · web app garage_api · node", "", `${root}/`, "├─ technas.json", "├─ web.mjs", "├─ web.test.mjs", "└─ package.json", "", "Next",
    `│ Try it here: technas run ${root} --web   (then: curl http://127.0.0.1:8787/api/tarifs)`,
    `│ One request: technas run ${root} --get /api/tarifs`,
    `│ Check it:    technas check ${root}`,
    `│ Deploy it:   technas deploy ${root}`,
    "│ Its tests:   node --test   (in the folder, with technas installed in the project)",
    "│ Everything:  technas guide", ""].join("\n"));
  assert.deepEqual(readdirSync(root).sort(), ["package.json", "technas.json", "web.mjs", "web.test.mjs"]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, "technas.json"), "utf8")), { runtime: "node", entree: "web.mjs" });
  assert.deepEqual(JSON.parse(readFileSync(join(root, "package.json"), "utf8")), { name: "garage_api", private: true, type: "module", scripts: { test: "node --test" }, dependencies: {} });
  const source = readFileSync(join(root, "web.mjs"), "utf8");
  assert.equal(source, read("src/templates/node-web/web.mjs").replaceAll("__NAME__", "garage_api"));
  assert.equal(readFileSync(join(root, "web.test.mjs"), "utf8"), read("src/templates/node-web/web.test.mjs"));
  for (const word of ['from "technas/web"', "Object.freeze({", 'new App("garage_api"', 'new Origin("https://example.com")', "Origin.local(5173)", "Origin.Any", "static fields = {", "Field.text()",
    ".optional()", "app.get(Path.Prices", "app.get(Path.Price", "app.post(Path.Bookings, { body: Booking }", "request.params.code", "request.body", "request.id", "ctx.log(",
    "Json.error(Status.NOT_FOUND", "status: Status.CREATED", "export const handle = app.handle;", "technas run . --web", "16 KB", "64 KB", "20 routes", "for now", "No page".toLowerCase(),
    "ANOTHER app"]) assert.ok(source.includes(word), `${word} is not shown`);
  for (const word of ["tap ", "click", "press ", "\u2014", "AWS", "Lambda", "Amazon", "cookie:", "<html"]) assert.ok(!source.includes(word), word);

  r = await technas(["init", root, "--web", "--json"]);
  assert.deepEqual(JSON.parse(r.out), { directory: root, name: "garage_api", runtime: "node", entry: "web.mjs", created: [], kept: ["technas.json", "web.mjs", "web.test.mjs", "package.json"] });

  r = await technas(["check", root]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  for (const line of ["✓ Read the app · garage_api · node (web.mjs)", "✓ garage_api is ready to deploy. Nothing was sent.", "  runtime   node (web.mjs)", "  events    web.request",
    "  routes    GET /api/tarifs, GET /api/tarifs/{code}, POST /api/rendez-vous", "  origins   https://example.com", "  timeout   3 s", "  clock     Africa/Lome, language fr",
    "  limits    16 KB received, 64 KB answered, 20 requests a minute per visitor for now", "  sdk       technas/web only (new App(name, { sdk: true }) adds ctx.technas)",
    `Next: technas deploy ${root}`]) assert.ok(r.out.includes(line), `${line}\n${r.out}`);
  assert.ok(!r.out.includes("team") && !r.out.includes("fallback") && !r.out.includes("tools"), "nothing of a bot");
  r = await technas(["check", root, "--json"]);
  const checked = JSON.parse(r.out);
  assert.deepEqual([checked.ok, checked.manifest.evenements, checked.manifest.web.routes.length, checked.bot, checked.sdk], [true, ["web.request"], 3, true, false]);

  // Its own tests, as the developer runs them.
  const done = spawnSync(process.execPath, ["--test"], { cwd: root, env: ENV, encoding: "utf8" });
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.match(done.stdout, /pass 5/);

  // What init refuses.
  r = await technas(["init", join(tmp, "p"), "--web", "--runtime", "python"]);
  assert.deepEqual([r.code, r.out], [2, ""]);
  assert.ok(r.err.includes("--web with --runtime python is written by the python command: pip install \"technas>=0.11.0\", then technas init --web"));
  r = await technas(["init", join(tmp, "q"), "--web", "--more"]);
  assert.ok(r.code === 2 && r.err.includes("--web and --more are two models"));
  r = await technas(["init", join(tmp, "Mon Site!"), "--web", "--json"]);
  assert.equal(JSON.parse(r.out).name, "mon_site_");
  r = await technas(["init", join(tmp, "9"), "--web", "--json"]);
  assert.equal(JSON.parse(r.out).name, "my_api", "a folder whose name cannot be the name of an app");
});

test("run --get and --post play one request here; the options of a bot and of a web app do not mix", async () => {
  const root = folder({ "web.mjs": WEB });
  let r = await technas(["run", root, "--get", "/api/tarifs/vidange"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.match(r.out, /^GET \/api\/tarifs\/vidange\n200\n\{\n {2}"price": 15000\n\}\nok · local · [1-9]\d* ms\n$/, "never 0 ms");
  r = await technas(["run", root, "--post", "/api/rendez-vous", "--data", '{"service":"vidange","day":"2026-12-20"}']);
  assert.equal(r.code, 0, "the code answered: a 422 is an answer");
  assert.match(r.out, /^POST \/api\/rendez-vous\n\{"service":"vidange","day":"2026-12-20"\}\n422\n\{\n {2}"error": "unprocessable",\n {2}"message": "The body does not fit: `phone` is missing.",\n {2}"fields": \[\n {4}"phone"\n {2}\]\n\}\nok · local · \d+ ms\n$/);
  r = await technas(["run", root, "--post", "/api/rendez-vous", "--data", '{"service":"vidange","day":"2026-12-20","phone":"+22890000001"}']);
  assert.ok(r.out.includes("\n201\n") && r.out.endsWith("logs:\n  booking vidange 2026-12-20\n"), r.out);
  r = await technas(["run", root, "--get", "/api/tarifs?jour=2026-12-20", "--raw"]);
  assert.deepEqual(JSON.parse(r.out), { status: 200, json: [{ code: "vidange", price: 15000 }] });
  r = await technas(["run", root, "--get", "/api/tarifs", "--json"]);
  assert.deepEqual([JSON.parse(r.out).ok, JSON.parse(r.out).response.status, JSON.parse(r.out).state], [true, 200, null]);
  r = await technas(["run", root, "--get", "/api/gros"]);
  assert.equal(r.code, 1);
  assert.ok(r.out.includes('! the visitor would receive 502: { "error": "unavailable" }') && r.out.includes("crash · local") && r.out.includes("fix: read the last line above"), r.out);
  r = await technas(["run", root, "--put", "/api/echo", "--data", "[1]", "--origin", "https://example.com", "--raw"]);
  assert.deepEqual([JSON.parse(r.out).json.body, JSON.parse(r.out).json.origin], [[1], "https://example.com"]);
  for (const [argv, word] of [
    [["run", root, "--get", "/api/tarifs", "--post", "/api/rendez-vous"], "give one request: --get PATH, --post PATH, --put PATH, --patch PATH or --delete PATH"],
    [["run", root, "--data", "{}"], "--data and --origin go with a request"],
    [["run", root, "--get", "/api/tarifs", "--data", "{}"], "--data goes with --post, --put or --patch: a GET request carries no body"],
    [["run", root, "--post", "/api/rendez-vous", "--data", "service=vidange"], "--data is the body of the request as JSON, an object or a list"],
    [["run", root, "--post", "/api/rendez-vous", "--data", "42"], "--data is the body of the request as JSON"],
    [["run", root, "--get", "api/tarifs"], "--get: the path of a request starts with \"/\""],
    [["run", root, "--get", "/api/tarifs", "--message", "42"], "does not go with the options of a bot"],
    [["run", root, "--get", "/api/tarifs", "--web"], "--web serves the app and waits for requests: it goes alone"],
    [["run", root, "--port", "8787", "--get", "/api/tarifs"], "--port goes with --web"],
    [["run", root, "--web", "--port", "http"], "--port is a whole number"],
    [["run", root, "--get"], "--get needs a value"]]) {
    r = await technas(argv);
    assert.deepEqual([r.code, r.out], [2, ""], argv.join(" "));
    assert.ok(r.err.includes(word), `${word}\n${r.err}`);
  }
  r = await technas(["run", root, "--message", "42"]);
  assert.ok(r.code === 1 && r.err.includes("this folder holds a web app, not a bot"), r.err);
});

test("run --web serves the app until it is stopped, one line per request", async () => {
  const root = folder({ "web.mjs": WEB });
  for (const json of [false, true]) {
    const stdout = sink();
    const stderr = sink();
    const stop = new AbortController();
    const running = main(["run", root, "--web", "--port", "0", "--secret", "CLE_API=valeur-secrete", ...(json ? ["--json"] : [])],
      { stdin: process.stdin, stdout, stderr, env: {}, stop, fetch: async () => { throw new Error("no network in tests"); } });
    let url = null;
    for (let i = 0; i < 200 && !url; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      url = /http:\/\/127\.0\.0\.1:\d+/.exec(stdout.text)?.[0] ?? null;
    }
    assert.ok(url, stdout.text + stderr.text);
    const answers = [];
    for (const [method, path, init] of [["GET", "/api/tarifs", {}], ["OPTIONS", "/api/rendez-vous", { headers: { Origin: "https://other.example.com" } }],
      ["POST", "/api/rendez-vous", { body: '{"service":"vidange","day":"2026-12-20"}' }],
      ["POST", "/api/rendez-vous", { body: '{"service":"vidange","day":"2026-12-20","phone":"+22890000001"}' }], ["GET", "/nope", {}]]) {
      const response = await fetch(url + path, { method, ...init });
      answers.push(response.status);
      await response.text();
    }
    assert.deepEqual(answers, [200, 204, 422, 201, 404]);
    stop.abort();
    assert.equal(await running, 0);
    assert.equal(stderr.text, "");
    await assert.rejects(fetch(`${url}/api/tarifs`), "the server stops with the command");
    if (json) {
      const lines = stdout.text.trim().split("\n").map((line) => JSON.parse(line));
      assert.deepEqual(lines[0], { url, port: Number(url.split(":").pop()), name: "garage_api", origins: ["https://example.com"],
        routes: [{ method: "GET", path: "/api/tarifs" }, { method: "GET", path: "/api/tarifs/{code}" }, { method: "POST", path: "/api/rendez-vous" },
          { method: "PUT", path: "/api/echo" }, { method: "GET", path: "/api/boum" }, { method: "GET", path: "/api/gros" }] });
      assert.deepEqual(lines.slice(1).map((line) => [line.method, line.path, line.route, line.status, line.outcome, line.note]),
        [["GET", "/api/tarifs", "/api/tarifs", 200, "ok", null], ["OPTIONS", "/api/rendez-vous", null, 204, null, "preflight refused: this origin is not one of the app"],
          ["POST", "/api/rendez-vous", "/api/rendez-vous", 422, "ok", null], ["POST", "/api/rendez-vous", "/api/rendez-vous", 201, "ok", null], ["GET", "/nope", null, 404, null, null]]);
      assert.equal(lines[4].logs, "booking vidange 2026-12-20\n");
    } else {
      const text = stdout.text.replace(/\d+ ms/g, "N ms");
      assert.equal(text, ["Technas web · garage_api · on this machine, nothing is sent", `Listening on ${url}`, "  GET   /api/tarifs", "  GET   /api/tarifs/{code}", "  POST  /api/rendez-vous",
        "  PUT   /api/echo", "  GET   /api/boum", "  GET   /api/gros", "  origins   https://example.com", `Try it: curl ${url}/api/tarifs`,
        "The code is read again at each request. Ctrl-C stops.", "",
        "GET /api/tarifs · 200 · N ms", "OPTIONS /api/rendez-vous · 204 · preflight refused: this origin is not one of the app · N ms", "POST /api/rendez-vous · 422 · N ms",
        "POST /api/rendez-vous · 201 · N ms", "  booking vidange 2026-12-20", "GET /nope · 404 · N ms", ""].join("\n"));
    }
  }
});

test("invoke --get and --post play a request on the hosted version: the event sent, the status and the JSON shown", async () => {
  const reply = (req) => ({ status: 200, body: { ok: true, outcome: "ok", version: 3, ms: 12,
    response: req.body.event.method === "GET" ? { status: 200, json: [{ code: "vidange", price: 15000 }] } : { status: 201, json: { number: "3f9a" } }, logs: req.body.event.method === "GET" ? "" : "booking vidange 2026-12-20\n" } });
  let r = await technas(["invoke", "garage_api", "--get", "/api/tarifs?jour=2026-12-20"], { reply });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(r.seen, [{ path: "/v1/functions/garage_api/invoke", query: "", method: "POST",
    body: { event: { type: "web.request", method: "GET", path: "/api/tarifs", query: { jour: "2026-12-20" }, headers: {}, body: null } } }]);
  assert.equal(r.out, ['GET /api/tarifs?jour=2026-12-20', "200", "[", "  {", '    "code": "vidange",', '    "price": 15000', "  }", "]", "ok · v3 · 12 ms", ""].join("\n"));
  const data = '{"service":"vidange","day":"2026-12-20","phone":"+22890000001"}';
  r = await technas(["invoke", "garage_api", "--post", "/api/rendez-vous", "--data", data], { reply });
  assert.deepEqual(r.seen[0].body.event, { type: "web.request", method: "POST", path: "/api/rendez-vous", query: {}, headers: {}, body: JSON.parse(data) });
  assert.equal(r.out, ["POST /api/rendez-vous", data, "201", "{", '  "number": "3f9a"', "}", "ok · v3 · 12 ms", "logs:", "  booking vidange 2026-12-20", ""].join("\n"));
  for (const [flag, method] of [["--put", "PUT"], ["--patch", "PATCH"], ["--delete", "DELETE"]]) {
    r = await technas(["invoke", "garage_api", flag, "/api/rendez-vous/42", ...(method === "DELETE" ? [] : ["--data", "{}"])], { reply });
    assert.deepEqual([r.code, r.seen[0].body.event.method, r.seen[0].body.event.body], [0, method, method === "DELETE" ? null : {}]);
  }
  r = await technas(["invoke", "garage_api", "--get", "/api/tarifs", "--raw"], { reply });
  assert.deepEqual(JSON.parse(r.out), { status: 200, json: [{ code: "vidange", price: 15000 }] });
  r = await technas(["invoke", "garage_api", "--get", "/api/tarifs", "--json"], { reply });
  assert.deepEqual(JSON.parse(r.out), { ok: true, outcome: "ok", version: 3, ms: 12, response: { status: 200, json: [{ code: "vidange", price: 15000 }] }, logs: "" });
  // The code failed: no answer of its own, the visitor would receive 502.
  r = await technas(["invoke", "garage_api", "--get", "/api/tarifs"], { reply: () => ({ status: 200, body: { ok: false, outcome: "crash", version: 3, ms: 4, response: null, logs: "Error: boum\n" } }) });
  assert.equal(r.code, 1);
  assert.equal(r.out, ["GET /api/tarifs", '! the visitor would receive 502: { "error": "unavailable" }', "crash · v3 · 4 ms", "logs:", "  Error: boum", ""].join("\n"));
  r = await technas(["invoke", "garage_api", "--get", "/api/tarifs", '{"type":"web.request"}'], { reply });
  assert.ok(r.code === 2 && r.err.includes("does not go with the options of a bot") && r.seen.length === 0);
  // A bot is invoked exactly as before.
  r = await technas(["invoke", "suivi_commande", "--message", "42"], { reply: () => ({ status: 200, body: { ok: true, outcome: "ok", version: 1, ms: 5, response: { actions: [{ type: "texte", texte: "Bonjour" }] }, logs: "" } }) });
  assert.deepEqual(r.seen[0].body.event, { type: "whatsapp.message", text: "42", from: "22890000000", name: "Test" });
  assert.ok(r.out.includes("Bot › Bonjour"));
});

test("deploy prints the routes, the origins and the public address; list and logs show the web", async () => {
  const root = folder({ "web.mjs": WEB });
  const hosted = { name: "garage_api", runtime: "node", version: 1, events: ["web.request"], tools: [], timeout_s: 2, memory_mb: 128, secrets: [],
    web: { url: "https://pay-api.example.com/v1/web/0123456789abcdef", routes: 6, origines: 1 } };
  let r = await technas(["deploy", root], { reply: () => ({ status: 200, body: hosted }) });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(r.seen.map((req) => `${req.method} ${req.path}`), ["PUT /v1/functions/garage_api"]);
  assert.deepEqual(r.seen[0].body.manifest.web.origines, ["https://example.com"]);
  assert.deepEqual([r.seen[0].body.manifest.evenements, r.seen[0].body.manifest.web.routes.length, "outils" in r.seen[0].body.manifest], [["web.request"], 6, false]);
  for (const line of ["✓ Read the app · garage_api · node (web.mjs)", "✓ Deployed garage_api · v1 · node", "  events    web.request",
    "  routes    GET /api/tarifs, GET /api/tarifs/{code}, POST /api/rendez-vous, PUT /api/echo, GET /api/boum, GET /api/gros", "  origins   https://example.com", "  timeout   2 s",
    "  address   https://pay-api.example.com/v1/web/0123456789abcdef", "Try it: technas invoke garage_api --get /api/tarifs",
    "From anywhere: curl https://pay-api.example.com/v1/web/0123456789abcdef/api/tarifs"]) assert.ok(r.out.includes(line), `${line}\n${r.out}`);
  assert.ok(!r.out.includes("team") && !r.out.includes("--message"), "nothing of a bot");
  r = await technas(["deploy", root, "--json"], { reply: () => ({ status: 200, body: hosted }) });
  assert.deepEqual(JSON.parse(r.out).web, { url: "https://pay-api.example.com/v1/web/0123456789abcdef", routes: 6, origins: 1 });
  // An account where Technas gives no address yet: said, not invented.
  r = await technas(["deploy", root], { reply: () => ({ status: 200, body: { ...hosted, web: undefined } }) });
  assert.ok(r.out.includes("  address   not given by Technas yet: technas list shows it") && !r.out.includes("From anywhere"), r.out);
  r = await technas(["list"], { reply: () => ({ status: 200, body: { functions: [hosted, { name: "suivi_commande", runtime: "node", version: 2, events: ["whatsapp.message"] }] } }) });
  assert.equal(r.out, "garage_api  v1  node  events: web.request  https://pay-api.example.com/v1/web/0123456789abcdef\nsuivi_commande  v2  node  events: whatsapp.message\n");
  r = await technas(["list", "--json"], { reply: () => ({ status: 200, body: { functions: [{ name: "suivi_commande", runtime: "node", version: 2, events: ["whatsapp.message"] }] } }) });
  assert.ok(!("web" in JSON.parse(r.out)[0]), "a bot is listed exactly as before");

  const logs = { logs: [{ at: 1797000000, version: 1, event: "web.request", outcome: "ok", ms: 12, lines: "booking vidange 2026-12-20\n", method: "POST", path: "/api/rendez-vous", status: 201 },
    { at: 1797000001, version: 1, event: "web.request", outcome: "ok", ms: 3, lines: "", method: "GET", path: "/api/tarifs/{code}", status: 404 },
    { at: 1797000002, version: 2, event: "whatsapp.message", outcome: "ok", ms: 9, lines: "" }] };
  r = await technas(["logs", "garage_api"], { reply: () => ({ status: 200, body: logs }) });
  assert.equal(r.out, ["2026-12-11 14:40:00Z  v1  POST /api/rendez-vous  201  ok  12 ms", "  booking vidange 2026-12-20", "2026-12-11 14:40:01Z  v1  GET /api/tarifs/{code}  404  ok  3 ms",
    "2026-12-11 14:40:02Z  v2  whatsapp.message  ok  9 ms", ""].join("\n"));
  r = await technas(["logs", "garage_api", "--json"], { reply: () => ({ status: 200, body: logs }) });
  const listed = JSON.parse(r.out);
  assert.deepEqual([listed[0].method, listed[0].path, listed[0].status], ["POST", "/api/rendez-vous", 201]);
  assert.deepEqual(listed[2], { at: 1797000002, version: 2, event: "whatsapp.message", outcome: "ok", ms: 9, lines: "" }, "a run of a bot is listed exactly as before");

  const functions = createTechnasFunctions({ secret: SECRET, fetch: async () => new Response(JSON.stringify({ ok: true, outcome: "ok", version: 1, ms: 2, response: { status: 200, json: null }, logs: "" })) });
  assert.deepEqual((await functions.invoke("garage_api", webEvent("GET", "/api/tarifs"))).response, { status: 200, json: null });
});

// ---- The docs, the guide, the package -----------------------------------------------------------

test("the guide, the help and the docs name every object, every command and every limit of the web", async () => {
  const guide = guideText();
  assert.ok(guide.includes("14. A WEB APP: A REQUEST COMES IN, JSON GOES OUT"));
  assert.deepEqual(GUIDE.web.classes.map((cls) => cls.name), ["App", "Request", "Json", "Origin", "Field", "Status", "Method"]);
  assert.deepEqual(GUIDE.wire.events.at(-1).event.type, "web.request");
  assert.deepEqual(GUIDE.wire.events.at(-1).answer, { status: 200, json: [{ code: "vidange", price: 15000 }] });
  assert.deepEqual(new App("garage_api", { origins: [new Origin("https://example.com")] }).get("/api/tarifs", () => 1).get("/api/tarifs/{code}", () => 1).post("/api/rendez-vous", () => 1).manifest(),
    (({ runtime, entree, ...written }) => written)(GUIDE.wire.web_manifest), "the manifest the guide shows is the one the App writes");
  assert.ok(GUIDE.limits.some((limit) => limit.name === "web_request" && limit.value === 16));
  const names = ["new App(", "app.get(", "app.post(", "{ body: Booking }", "new Json(", "Json.error(", "Status.NOT_FOUND", "Status.CREATED", "new Origin(\"https://example.com\")", "Origin.Any",
    "Origin.local(", "Field.text()", "static fields", "request.params", "request.body", "request.id", "export const handle = app.handle;", "testRequest(", "queryAs(", "technas/web",
    "technas init garage_api --web", "technas run garage_api --web", "--port", "--get /api/tarifs", "--post", "--data", "web.request", "unprocessable", "server_error", "not_found",
    "method_not_allowed", "payload_too_large", "bad_request", "rate_limited", "unavailable", "Allow", "16 K", "64 K", "20 routes", "5 origin", "ctx.state", "127.0.0.1", "8787"];
  for (const [name, text] of [["guide", `${guide}\n${JSON.stringify(GUIDE)}`], ["README.md", read("README.md")], ["README.fr.md", read("README.fr.md")], ["AGENTS.md", read("AGENTS.md")],
    ["llms.txt", read("llms.txt")]]) {
    for (const word of names) assert.ok(text.includes(word), `${name}: ${word}`);
    assert.ok(/for now|pour l'instant/.test(text), `${name}: the limit per visitor is said to be provisional`);
    assert.ok(/no cookie|pas de cookie/.test(text) && /no session|pas de session/.test(text) && /JSON only|JSON seulement/.test(text), `${name}: what it is not`);
    assert.ok(/own counters|propres compteurs|counted apart/.test(text), `${name}: the web has its own counters`);
    assert.ok(/EITHER a bot OR a web app|either a bot or a web app|soit un bot, soit une appli web/.test(text), `${name}: a bot or a web app`);
  }
  for (const [name, opening] of [["README.md", "### A web app: a request comes in, JSON goes out"], ["README.fr.md", "### Une appli web : une requête arrive, du JSON repart"],
    ["AGENTS.md", "### Une appli web : une requête arrive, du JSON repart"]]) {
    const text = read(name);
    const wire = text.indexOf(name === "README.md" ? "### The wire format" : "### Le format du fil");
    assert.ok(text.indexOf(opening) > 0 && text.indexOf(opening) < wire, `${name}: the section stands before the wire format`);
    assert.ok(!text.slice(0, wire).includes('"origines"') && text.slice(wire).includes('"origines"'), `${name}: the manifest keys are shown in the wire format only`);
    assert.ok(text.includes('"technas/web"'), name);
  }
  // The help of each command that plays or serves a request.
  const run = commandHelp("run");
  for (const word of ["--web", "--port", "--get", "--post", "--put", "--patch", "--delete", "--data", "--origin", "technas run my_api --web", "technas run my_api --get /api/tarifs"]) assert.ok(run.includes(word), word);
  const invoke = commandHelp("invoke");
  for (const word of ["--get", "--post", "--data", "technas invoke my_api --get /api/tarifs"]) assert.ok(invoke.includes(word), word);
  assert.ok(!invoke.includes("--port") && !invoke.includes("--web "), "invoke plays a request, it serves nothing");
  assert.ok(commandHelp("init").includes("--web") && commandHelp("init").includes("technas init my_api --web"));
  const r = await technas(["--help"]);
  for (const word of ["--web: a web app instead of a bot", "--web [--port 8787] serves it here", "--get PATH, --post PATH --data '{…}'", "technas init my_api --web",
    "technas invoke my_api --get /api/tarifs"]) assert.ok(r.out.includes(word), word);
  assert.equal(WEB_PORT, 8787);
});

// ---- 0.12.0: objects instead of dictionaries ------------------------------------------------------

class Slot {
  constructor(day, hour) {
    this.day = day;
    this.hour = hour;
  }

  get label() {                              // a getter of the class is not a field: it is not written
    return `${this.day} ${this.hour}h`;
  }
}

class Quote {
  #margin = 0.2;                             // a private field is not written

  constructor() {
    this.service = "vidange";
    this.price = new Money(15000, Currency.XOF);
    this.deposit = Money.cfa(5000);
    this.country = Country.TG;
    this.status = Status.CREATED;            // a frozen constant is its value
    this.method = Method.POST;
    this.at = new Date("2026-12-20T09:30:00.000Z");
    this.slots = [new Slot("2026-12-20", 10), new Slot("2026-12-21", 14)];
    this.note = undefined;                   // left out
  }

  margin() {                                 // a method is not a field
    return this.#margin;
  }
}

const QUOTE = { service: "vidange", price: { amount: 15000, currency: "XOF" }, deposit: { amount: 5000, currency: null }, country: "TG", status: 201, method: "POST",
  at: "2026-12-20T09:30:00.000Z", slots: [{ day: "2026-12-20", hour: 10 }, { day: "2026-12-21", hour: 14 }] };

test("new Json(object): an object of your own class is written with its fields, nested, with Money, Date and constants", () => {
  const json = new Json(new Quote(), { status: Status.CREATED });
  assert.deepEqual(json.toWire(), { status: 201, json: QUOTE });
  assert.deepEqual(json.value, QUOTE);
  assert.ok(Object.isFrozen(json.value) && Object.isFrozen(json.value.slots[0]) && Object.isFrozen(json.value.price));
  assert.deepEqual(new Json([new Slot("2026-12-20", 10)]).toWire().json, [{ day: "2026-12-20", hour: 10 }]);
  assert.deepEqual(new Json(new Date(0)).toWire().json, "1970-01-01T00:00:00.000Z");
  assert.deepEqual(new Json(Currency.EUR).toWire().json, "EUR");
  class Ticket {
    constructor() {
      this.number = 7;
      this.secret = "s";
    }

    toJSON() {                               // the object says itself how it is written
      return { number: this.number, slot: new Slot("2026-12-20", 10) };
    }
  }
  assert.deepEqual(new Json({ ticket: new Ticket() }).toWire().json, { ticket: { number: 7, slot: { day: "2026-12-20", hour: 10 } } });
  // What was given is never changed, and never frozen.
  const quote = new Quote();
  new Json(quote);
  assert.ok(!Object.isFrozen(quote) && !Object.isFrozen(quote.slots) && quote.at instanceof Date);
});

test("the same object gives the same data in a Json and in a tool result: one converter", () => {
  assert.deepEqual(new ToolResult(new Quote()).toWire(), { contenu: QUOTE });
  assert.deepEqual(new ToolResult(new Quote()).toWire().contenu, new Json(new Quote()).toWire().json);
  assert.deepEqual(plainOf(new Quote(), "x", (sentence) => new Error(sentence)), QUOTE);
});

test("new Json(value): what cannot be written is refused when the Json is built, with the place where it sits", () => {
  const order = new Quote();
  order.slots[1].confirm = () => true;
  refused(() => new Json(order), "invalid_json", "The value of a Json holds a function at `slots[1].confirm`", "Give what it returns, or leave the field out.");
  refused(() => new Json({ id: Symbol("a") }), "invalid_json", "The value of a Json holds a symbol at `id`", "Give a text instead");
  refused(() => new Json({ rows: [{ total: 10n }] }), "invalid_json", "The value of a Json holds a bigint at `rows[0].total`", "Number(value) when it fits, or String(value)");
  const parent = new Slot("2026-12-20", 10);
  parent.children = [{ parent }];
  refused(() => new Json({ parent }), "invalid_json", "The value of a Json holds a loop at `parent.children[0].parent`", "this object is inside itself", "Give its id");
  refused(() => new Json([1n]), "invalid_json", "holds a bigint at `[0]`");
  refused(() => new Json({ toJSON() { throw new Error("no"); } }), "invalid_json", "The value of a Json could not be read: a toJSON or a getter of the object failed (no).");
  refused(() => new Json({ toJSON: () => undefined }), "invalid_json", "new Json(null)");
  refused(() => new Json(Symbol("a")), "invalid_json", "The value of a Json is an object, a list");
  // The same object twice is not a loop.
  const slot = new Slot("2026-12-20", 10);
  assert.deepEqual(new Json({ first: slot, again: slot }).toWire().json, { first: { day: "2026-12-20", hour: 10 }, again: { day: "2026-12-20", hour: 10 } });
  // A handler that returns such an object is answered 500, as any handler that fails: nothing half written leaves.
  const app = new App("garage_api").get("/x", () => new Json({ run() {} }));
  return app.testRequest(Method.GET, "/x").then((answer) => assert.deepEqual(answer.toWire(), { status: 500, json: { error: "server_error" } }));
});

// What 0.11.0 answered, byte for byte, for every form it accepted. Written by hand: this test does not ask the code what is right.
const AS_BEFORE = [
  [{ a: [1, "two", null, true] }, '{"a":[1,"two",null,true]}'],
  [[{ code: "vidange", price: 15000 }, { code: "pneus", price: 8000.5 }], '[{"code":"vidange","price":15000},{"code":"pneus","price":8000.5}]'],
  ["text", '"text"'],
  ["", '""'],
  [42, "42"],
  [-0, "0"],
  [1e21, "1e+21"],
  [true, "true"],
  [false, "false"],
  [null, "null"],
  [{}, "{}"],
  [[], "[]"],
  [{ b: 2, a: 1, 10: "x", 2: "y" }, '{"2":"y","10":"x","b":2,"a":1}'],
  [{ note: undefined, kept: null, n: NaN, i: -Infinity }, '{"kept":null,"n":null,"i":null}'],
  [[undefined, , 3], "[null,null,3]"],                      // eslint-disable-line no-sparse-arrays
  [{ at: new Date("2026-12-20T09:30:00.000Z"), never: new Date(NaN) }, '{"at":"2026-12-20T09:30:00.000Z","never":null}'],
  [{ "é": "Lomé \u00e0 midi", quote: 'a "b" \\ c', line: "a\nb", emoji: "\ud83d\ude00" }, '{"é":"Lomé à midi","quote":"a \\"b\\" \\\\ c","line":"a\\nb","emoji":"😀"}'],
  [{ deep: { deeper: { deepest: [[[1]]] } } }, '{"deep":{"deeper":{"deepest":[[[1]]]}}}'],
  [{ n: new Number(3), s: new String("t"), b: new Boolean(false) }, '{"n":3,"s":"t","b":false}'],
  [Object.assign(Object.create(null), { bare: 1 }), '{"bare":1}'],
  [Object.assign(new Booking(), { service: "vidange", day: "2026-12-20", phone: "+22890000001" }), '{"service":"vidange","day":"2026-12-20","phone":"+22890000001"}'],
  [{ toJSON: () => ({ said: "itself" }) }, '{"said":"itself"}'],
  [JSON.parse('{"__proto__":{"x":1},"y":2}'), '{"__proto__":{"x":1},"y":2}'],
  [new Map([["a", 1]]), "{}"],
];

test("the forms 0.11.0 accepted give exactly the same answer on the wire: Json and ToolResult", () => {
  for (const [value, wire] of AS_BEFORE) {
    assert.equal(JSON.stringify(new Json(value).toWire()), `{"status":200,"json":${wire}}`, wire);
    assert.equal(JSON.stringify(Json.from(value).toWire()), `{"status":200,"json":${wire}}`, wire);
    assert.equal(JSON.stringify(new Json(value, { status: Status.CREATED }).toWire()), `{"status":201,"json":${wire}}`, wire);
    // What a tool result accepted: a text, an object, a list.
    if (typeof value === "string" || (value !== null && typeof value === "object")) {
      assert.equal(JSON.stringify(new ToolResult(value).toWire()), `{"contenu":${wire}}`, wire);
      assert.equal(JSON.stringify(new ToolResult(value).link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" }).toWire()),
        `{"contenu":${wire},"liens":[{"texte":"Suivre","bouton":"Ouvrir","url":"https://example.com/c/42"}]}`, wire);
    }
  }
  assert.deepEqual(Json.error(Status.NOT_FOUND, "unknown service").toWire(), { status: 404, json: { error: "not_found", message: "unknown service" } });
  // The value kept is the data itself: a plain object, whatever was given.
  assert.equal(Object.getPrototypeOf(new Json(Object.assign(new Booking(), { service: "vidange" })).value), Object.prototype);
  assert.equal(new ToolResult("Prête.").content, "Prête.");
  assert.deepEqual(new ToolResult({ etat: "prêt" }).content, { etat: "prêt" });
});

test("0.13.0 everywhere, the entry of the package, the files it ships, and nothing that must not be written", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.deepEqual([pkg.version, VERSION, GUIDE.version], ["0.60.0", "0.60.0", "0.60.0"]);
  assert.deepEqual(pkg.exports["./web"], { types: "./src/web.d.mts", default: "./src/web.mjs" });
  assert.deepEqual(pkg.exports["./bot"], { types: "./src/bot.d.mts", default: "./src/bot.mjs" });
  const listed = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: REPO, encoding: "utf8", env: { ...ENV, npm_config_offline: "true" } });
  const files = JSON.parse(listed.stdout)[0].files.map((f) => f.path);
  for (const file of ["src/web.mjs", "src/web.d.mts", "src/templates/node-web/web.mjs", "src/templates/node-web/web.test.mjs"]) assert.ok(files.includes(file), file);
  for (const name of ["src/web.mjs", "src/web.d.mts", "src/templates/node-web/web.mjs", "src/templates/node-web/web.test.mjs", "src/cli.js", "src/guide.js", "src/functions.js", "src/functions.d.ts",
    "README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    assert.deepEqual(["AWS", "Lambda", "Amazon", "\u2014"].filter((word) => text.includes(word)), [], name);
  }
  // Every name of the types exists in the module, and the reverse: nothing public is left untyped but the one internal helper.
  const types = read("src/web.d.mts");
  const declared = [...types.matchAll(/^export declare (?:const|class) (\w+)/gm)].map((found) => found[1]).sort();
  assert.deepEqual(declared, ["App", "Field", "Json", "LIMITS", "Method", "Origin", "Request", "Status", "WebError"]);
  return import("../src/web.mjs").then((module) => assert.deepEqual(Object.keys(module).filter((name) => name !== "routeOf").sort(), declared));
});

test("a bot still loads and answers as before, next to the web module", async () => {
  const bot = new Bot("suivi_commande");
  bot.onMessage((message, ctx) => { ctx.state.seen = true; return "Bonjour"; });
  const { reply, state } = await bot.testMessage("42");
  assert.deepEqual([reply.texts, state], [["Bonjour"], { seen: true }]);
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message"]);
  assert.ok(!("web" in bot.manifest()));
});
