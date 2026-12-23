// The tests of a bot before production: internal, external, production (0.49.0). No network.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";

import { Bot, Context, Reply, ToolResult, Track } from "../src/bot.mjs";
import { main } from "../src/cli.js";
import { createTechnasFunctions, messageEvent } from "../src/functions.js";
import { TOOLS } from "../src/mcp.js";
import { App, Json } from "../src/web.mjs";

const NAME = "suivi_commande";
const FUNCTION = { name: NAME, runtime: "node", version: 3, events: ["whatsapp.message"], tools: [], versions: [], secrets: [] };
const TRACKS = {
  enabled: true, production: { version: 1 },
  internal: { version: 3, max_testers: 20, credits_per_day: 500, testers: [{ id: "a", number: "22890000001", ends_with: null, since: 5 }],
    stats: { messages: 4, replies: 3, failures: 1, credits: 19, active_testers: 1 } },
  external: { version: 2, max_testers: 100, credits_per_day: 500, open: true, ends_at: 99, ended: false,
    testers: [{ id: "b", number: null, ends_with: "42", since: 6 }], stats: {}, code: "ABCD2345", link: "https://wa.me/1?text=test" },
  feedback: [{ at: 8, track: "internal", version: 3, text: "Too long" }], later: "ignored",
};

function client(body, status = 200) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ method: init.method, path: new URL(url).pathname, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, functions: createTechnasFunctions({ secret: "tps_test_pk_x.whsec_y", fetch }) };
}

function folder() {
  const root = mkdtempSync(join(tmpdir(), "technas-tracks-"));
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), `import { Bot, Reply } from "technas/bot";
export const bot = new Bot("${NAME}", { fallback: "Un instant." });
bot.onMessage(() => Reply.text("ok"));
export const handle = bot.handle;
`);
  return root;
}

async function command(argv, body = TRACKS, status = 200) {
  const { seen, functions } = client(body, status);
  const sink = () => ({ text: "", write(chunk) { this.text += chunk; return true; } });
  const [stdout, stderr] = [sink(), sink()];
  const code = await main(argv, { stdin: Readable.from([]), stdout, stderr, env: {}, functions });
  return { code, out: stdout.text, err: stderr.text, seen };
}

const refused = (run) => assert.rejects(run, (error) => error.code === "invalid_request" && !error.message.includes("Kofi"));

test("a run knows its track, and cannot change it", () => {
  assert.equal(new Context().track, Track.PRODUCTION);
  assert.equal(new Context({ track: "internal" }).track, Track.INTERNAL);
  assert.equal(new Context({ track: "beta" }).track, "beta");        // a newer server never breaks the code
  assert.throws(() => { new Context().track = Track.INTERNAL; }, TypeError);
});

test("the handlers read the track of the event: a message, a tool, a request", async () => {
  const bot = new Bot("essai", { fallback: "Un instant." });
  bot.onMessage((message, ctx) => Reply.text(ctx.track));
  bot.tool("piste", { description: "The track of this run." }, (args, ctx) => new ToolResult({ track: ctx.track }));
  const said = async (event) => JSON.stringify(await bot.handle(event, {}));
  assert.ok((await said({ ...messageEvent("a"), track: "external" })).includes("external"));
  assert.ok((await said(messageEvent("a"))).includes("production"));
  assert.ok((await said({ type: "connector.tool", outil: "piste", arguments: {}, from: "22890000000", track: "internal" })).includes("internal"));
  // What the launcher gives never replaces what the event says.
  assert.ok(JSON.stringify(await bot.handle(messageEvent("a"), { track: "internal" })).includes("production"));
  const app = new App("api");
  app.get("/piste", (request, ctx) => new Json({ track: ctx.track }));
  assert.ok(JSON.stringify(await app.handle({ type: "web.request", method: "GET", path: "/piste", track: "external" }, {})).includes("external"));
});

test("a turn played here takes a track, and refuses a wrong one", async () => {
  const bot = new Bot("essai", { fallback: "Un instant." });
  bot.onMessage((message, ctx) => Reply.text(ctx.track));
  bot.onDue((due, ctx) => Reply.text(ctx.track));
  bot.tool("piste", { description: "The track of this run." }, (args, ctx) => new ToolResult({ track: ctx.track }));
  const text = (turn) => JSON.stringify(turn.reply.toWire());
  assert.ok(text(await bot.testMessage("a")).includes("production"));
  assert.ok(text(await bot.testMessage("a", { track: Track.EXTERNAL })).includes("external"));
  assert.ok(text(await bot.testDue({}, { track: Track.INTERNAL })).includes("internal"));
  assert.ok(JSON.stringify(await bot.testTool("piste", {}, { track: Track.INTERNAL })).includes("internal"));
  await assert.rejects(bot.testMessage("a", { track: "beta" }), (error) => error.code === "invalid_event" && error.message.includes("Track.INTERNAL"));
});

test("the tests come back as objects", async () => {
  const { seen, functions } = client(TRACKS);
  const tracks = await functions.tracks(NAME);
  assert.deepEqual(seen, [{ method: "GET", path: `/v1/functions/${NAME}/tracks`, body: undefined }]);
  assert.deepEqual(tracks.internal, { version: 3, testers: [{ id: "a", number: "22890000001", endsWith: null, since: 5 }], maxTesters: 20, creditsPerDay: 500,
    stats: { messages: 4, replies: 3, failures: 1, credits: 19, activeTesters: 1 }, open: null, endsAt: null, ended: false, link: null, code: null });
  assert.deepEqual([tracks.external.testers[0].number, tracks.external.testers[0].endsWith, tracks.external.link, tracks.external.stats.messages], [null, "42", "https://wa.me/1?text=test", 0]);
  assert.equal(tracks.production, 1);
  assert.deepEqual(tracks.feedback, [{ text: "Too long", track: Track.INTERNAL, version: 3, at: 8 }]);
  const empty = await client({}).functions.tracks(NAME);
  assert.deepEqual([empty.production, empty.internal.version, empty.external.testers, empty.feedback], [null, null, [], []]);
});

test("promote moves up only", async () => {
  const { seen, functions } = client(TRACKS);
  await functions.promote(NAME, Track.INTERNAL, Track.EXTERNAL);
  await functions.promote(NAME, "external", "production");
  assert.deepEqual(seen, [["internal", "external"], ["external", "production"]].map(([from, to]) => ({ method: "POST", path: `/v1/functions/${NAME}/promote`, body: { from, to } })));
  for (const wrong of [["production", "external"], ["external", "internal"], ["external", "external"], ["beta", "production"], ["internal"]]) await refused(functions.promote(NAME, ...wrong));
  assert.equal(seen.length, 2);
});

test("testers are added by number, and a wrong one is never echoed", async () => {
  const { seen, functions } = client(TRACKS);
  await functions.addTesters(NAME, ["+228 90 00 00 01"]);
  await functions.addTesters(NAME, "22890000002");
  assert.deepEqual(seen.map((one) => [one.path, one.body]), [["+228 90 00 00 01"], ["22890000002"]].map((numbers) => [`/v1/functions/${NAME}/tracks/internal/testers`, { numbers }]));
  for (const wrong of [[], undefined, ["22890000001", "Kofi 90"], Array(101).fill("22890000001"), [22890000001]]) await refused(functions.addTesters(NAME, wrong));
  assert.equal(seen.length, 2);
});

test("deploy and invoke name the track only when asked", async () => {
  const root = folder();
  try {
    const { seen, functions } = client({ ...FUNCTION, tracks: { internal: 4, external: null, production: 3 } });
    assert.deepEqual((await functions.deploy(root, { track: Track.INTERNAL })).tracks, { internal: 4, external: null, production: 3 });
    await functions.deploy(root);
    assert.equal(seen[0].body.track, "internal");
    assert.ok(!("track" in seen[1].body));
    await refused(functions.deploy(root, { track: "beta" }));
    assert.equal(seen.length, 2);
    const typed = await command(["deploy", root, "--track", "interne"], FUNCTION);      // the French words are read too
    assert.deepEqual([typed.code, typed.seen[0].body.track], [0, "internal"]);
    assert.ok(typed.out.includes("production has not moved") && typed.out.includes(`technas promote ${NAME} --from internal`) && typed.out.includes("--track internal"));
    assert.ok(!(await command(["deploy", root], FUNCTION)).out.includes("promote"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  const { seen, functions } = client({ ok: true, outcome: "answered", version: 4, ms: 1, logs: "" });
  await functions.invoke(NAME, messageEvent("a"), { track: "external" });
  await functions.invoke(NAME, messageEvent("a"));
  assert.equal(seen[0].body.track, "external");
  assert.deepEqual(Object.keys(seen[1].body), ["event"]);
});

test("a function whose tests are not open says nothing of them", async () => {
  assert.ok(!("tracks" in await client(FUNCTION).functions.get(NAME)));
});

test("the command promotes one step, never straight to everyone", async () => {
  let r = await command(["promote", NAME, "--from", "interne"]);
  assert.deepEqual([r.code, r.seen[0].body], [0, { from: "internal", to: "external" }]);
  assert.ok(r.out.includes("v2 is now in the external test"));
  r = await command(["promote", NAME, "--from", "external"]);
  assert.equal(r.seen[0].body.to, "production");
  assert.ok(r.out.includes("v1 is now in production"));
  for (const wrong of [["promote", NAME], ["promote", NAME, "--from", "production"], ["deploy", "x", "--track", "beta"], ["run", ".", "--message", "a", "--track", "internal"]]) {
    r = await command(wrong);
    assert.deepEqual([r.code, r.seen.length], [2, 0], wrong.join(" "));
    assert.ok(r.err);
  }
});

test("the command shows the tests and adds a number", async () => {
  let r = await command(["tracks", NAME]);
  assert.equal(r.code, 0);
  for (const said of ["v3", "1/20 testers", "https://wa.me/1?text=test", "Too long"]) assert.ok(r.out.includes(said), said);
  r = await command(["tracks", NAME, "--add", "22890000001", "--add", "22890000002", "--json"]);
  assert.equal(JSON.parse(r.out).internal.version, 3);
  assert.deepEqual(r.seen[0].body, { numbers: ["22890000001", "22890000002"] });
});

test("tests not open yet say so", async () => {
  const r = await command(["tracks", NAME], { code: "tracks_closed", message: "Tests are not open for this bot yet" }, 404);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("tracks_closed") && !r.err.includes("technas list"));
});

test("an agent says from where to where", () => {
  const tool = (name) => TOOLS.find((one) => one.name === name);
  assert.deepEqual(tool("technas_promote").argv({ name: NAME, from: "external", to: "production" }), ["promote", NAME, "--from=external", "--to=production"]);
  assert.deepEqual(tool("technas_promote").required, ["name", "from", "to"]);
  assert.deepEqual(tool("technas_deploy").argv({ directory: "x", track: "internal" }), ["deploy", "x", "--track=internal"]);
  assert.throws(() => tool("technas_deploy").argv({ directory: "x", track: "beta" }), /internal, external or production/);
});
