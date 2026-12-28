// 0.67.0: `technas login <code>` connects a machine with the one-use code of the Console, `technas logout`
// revokes its key. The key is kept in a file readable by its owner alone and read when TECHNAS_SECRET is not set.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createTechnasFunctions } from "../src/functions.js";
import { GUIDE, commandHelp, guideText } from "../src/guide.js";
import { LoginError, SecretSource, Session, cleanCode, credentialsPath, resolveSecret, secretSource } from "../src/login.js";
import { resolveSecret as secretOfTheSdk } from "../src/secret.js";
import { technas } from "./helpers.mjs";

const CODE = "4821-7391-0264";
const KEY = "tps_test_pk_machine1234.ws_secretdelamachine";
const OTHER = "tps_test_pk_ci12345678.ws_secretdelaci";

const home = () => ({ TECHNAS_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "technas-login-")) });
const modeOf = (file) => fs.statSync(file).mode & 0o777;

/** A fake Technas: each code works once, a key can be revoked once. */
function gateway({ down = false } = {}) {
  const seen = [];
  const used = new Set();
  const revoked = new Set();
  const fetch = async (url, init) => {
    if (down) throw new Error(`connect ECONNREFUSED ${url} ${init.body}`);
    const body = JSON.parse(init.body);
    seen.push({ url, headers: init.headers, body });
    const answer = (status, data) => new Response(JSON.stringify(data), { status });
    if (url.endsWith("/v1/cli/login")) {
      if (body.code !== "482173910264" || used.has(body.code)) return answer(400, { code: "invalid_code", message: "This code is unknown, expired or already used." });
      used.add(body.code);
      return answer(200, { secret: KEY, key_id: "key_1", mode: "test", device: body.machine, app: { id: "app_1", name: "Ma boutique" }, account: "Studio Azur" });
    }
    if (url.endsWith("/v1/cli/logout")) {
      const key = init.headers.Authorization;
      if (revoked.has(key)) return answer(404, { code: "key_not_found", message: "Unknown key." });
      revoked.add(key);
      return answer(200, { id: "key_1", active: false });
    }
    return answer(404, {});
  };
  return { fetch, seen, revoked };
}

test("a code is twelve digits, as pasted; anything else is refused before any request", () => {
  assert.equal(cleanCode(" 4821-7391-0264 "), "482173910264");
  assert.equal(cleanCode("4821 7391 0264"), "482173910264");
  for (const wrong of ["", "4821-7391", "4821-7391-026a", KEY, null]) {
    assert.throws(() => cleanCode(wrong), (error) => error instanceof LoginError && error.code === "invalid_code" && !error.message.includes("tps_"));
  }
});

test("login exchanges the code once and keeps the key in a file of the owner alone", async () => {
  const env = home();
  const { fetch, seen } = gateway();
  const session = await Session.open(CODE, { device: "macbook-de-awa", fetch, env });
  assert.deepEqual([session.app, session.account, session.mode, session.testMode, session.device, session.keyId], ["Ma boutique", "Studio Azur", "test", true, "macbook-de-awa", "key_1"]);
  assert.equal(session.secret, KEY);
  // The code travels in the body of a POST, never in the address; no key is sent with it.
  assert.equal(seen[0].url, "https://pay-api.technas.fr/v1/cli/login");
  assert.deepEqual(seen[0].body, { code: "482173910264", machine: "macbook-de-awa" });
  assert.equal(seen[0].headers.Authorization, undefined);
  const file = credentialsPath(env);
  if (process.platform !== "win32") {
    assert.equal(modeOf(file), 0o600);
    assert.equal(modeOf(path.dirname(file)), 0o700);
  }
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["credentials.json"]);          // no temporary file left
  assert.equal(Session.current(env).secret, KEY);
  // The secret never shows when the session is printed.
  for (const shown of [JSON.stringify(session), String(session), (await import("node:util")).inspect(session, { showHidden: false, depth: 5 })]) assert.ok(!shown.includes("ws_secret"), shown);
  // The same code a second time is refused, and the first login stays.
  await assert.rejects(Session.open(CODE, { fetch, env }), (error) => error instanceof LoginError && error.code === "invalid_code" && error.status === 400);
  assert.equal(Session.current(env).secret, KEY);
});

test("a file left readable by others is closed before it is read", { skip: process.platform === "win32" }, async () => {
  const env = home();
  await Session.open(CODE, { fetch: gateway().fetch, env });
  fs.chmodSync(credentialsPath(env), 0o644);
  assert.equal(Session.current(env).secret, KEY);
  assert.equal(modeOf(credentialsPath(env)), 0o600);
});

test("TECHNAS_SECRET wins over the login, and the login serves when it is not set", async () => {
  const env = home();
  assert.equal(resolveSecret(env), undefined);
  assert.equal(secretSource(env), SecretSource.NONE);
  await Session.open(CODE, { fetch: gateway().fetch, env });
  assert.equal(resolveSecret(env), KEY);
  assert.equal(secretSource(env), SecretSource.LOGIN);
  assert.equal(resolveSecret({ ...env, TECHNAS_SECRET: OTHER }), OTHER);
  assert.equal(resolveSecret({ ...env, TECHNAS_PAY_SECRET: OTHER }), OTHER);
  assert.equal(secretSource({ ...env, TECHNAS_SECRET: OTHER }), SecretSource.ENVIRONMENT);
  // An environment built by hand, with no home: no login at all, never the one of the machine.
  assert.equal(resolveSecret({}), undefined);
  assert.equal(Session.current({}), null);
});

test("every client of the SDK reads the login when no variable is set", { skip: typeof process.getBuiltinModule !== "function" }, async () => {
  const before = { ...process.env };
  try {
    Object.assign(process.env, home());
    assert.equal(secretOfTheSdk(undefined), undefined);
    await Session.open(CODE, { fetch: gateway().fetch });
    assert.equal(secretOfTheSdk(undefined), KEY);
    assert.equal(secretOfTheSdk("tps_test_pk_given.ws_given"), "tps_test_pk_given.ws_given");
    process.env.TECHNAS_SECRET = OTHER;
    assert.equal(secretOfTheSdk(undefined), OTHER);
    delete process.env.TECHNAS_SECRET;
    const seen = [];
    const functions = createTechnasFunctions({ fetch: async (url, init) => { seen.push(init.headers); return new Response(JSON.stringify({ functions: [] }), { status: 200 }); } });
    await functions.list();
    assert.ok(JSON.stringify(seen[0]).includes("pk_machine1234"));
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
    Object.assign(process.env, before);
  }
});

test("logout revokes the key with the key itself, then forgets it; twice is quiet", async () => {
  const env = home();
  const { fetch, seen, revoked } = gateway();
  await Session.open(CODE, { fetch, env });
  const closed = await Session.close({ fetch, env });
  assert.equal(closed.device.length > 0, true);
  assert.equal(seen[1].url, "https://pay-api.technas.fr/v1/cli/logout");
  assert.equal(seen[1].headers.Authorization, "Bearer pk_machine1234");
  assert.equal(revoked.size, 1);
  assert.equal(Session.current(env), null);
  assert.equal(fs.existsSync(credentialsPath(env)), false);
  assert.equal(await Session.close({ fetch, env }), null);
});

test("Technas out of reach: the error never quotes the request, and logout still forgets the key here", async () => {
  const env = home();
  await assert.rejects(Session.open(CODE, { fetch: gateway({ down: true }).fetch, env }),
    (error) => error instanceof LoginError && error.code === "unreachable" && !error.message.includes("4821") && error.cause === undefined);
  assert.equal(Session.current(env), null);
  await Session.open(CODE, { fetch: gateway().fetch, env });
  await assert.rejects(Session.close({ fetch: gateway({ down: true }).fetch, env }), (error) => error.code === "unreachable");
  assert.equal(Session.current(env), null);
});

test("the command: login says where the key is kept and never prints the code nor the key", async () => {
  const env = home();
  const { fetch } = gateway();
  const first = await technas(["login", CODE, "--device", "poste-1"], { env, io: { loginFetch: fetch } });
  assert.equal(first.code, 0, first.err);
  assert.ok(first.out.includes("Connected to Ma boutique (test), account Studio Azur"));
  assert.ok(first.out.includes(credentialsPath(env)) && first.out.includes("technas logout"));
  const again = await technas(["login", CODE], { env, io: { loginFetch: fetch } });
  assert.equal(again.code, 1);
  assert.ok(again.err.includes("invalid_code") && again.err.includes("Copy a new line from the Console"));
  const json = await technas(["login", CODE, "--json"], { env, io: { loginFetch: fetch } });
  assert.equal(JSON.parse(json.err).error.code, "invalid_code");
  for (const said of [first.out, first.err, again.out, again.err, json.err]) assert.ok(!said.includes("4821") && !said.includes("482173910264") && !said.includes("ws_secret"), said);
  const missing = await technas(["login"], { env });
  assert.equal(missing.code, 2);
  assert.ok(missing.err.includes("the code is missing"));
  // With the variable set, the login is kept and the command says which one wins.
  const both = await technas(["login", CODE], { env: { ...env, TECHNAS_SECRET: OTHER }, io: { loginFetch: gateway().fetch } });
  assert.ok(both.out.includes("TECHNAS_SECRET is set in this terminal and wins over the login"));
  assert.ok(!both.out.includes("ws_secretdelaci"));
});

test("the command: logout revokes, unless a hosted bot runs with the key", async () => {
  const bots = (list) => ({ list: async () => list });
  let env = home();
  let net = gateway();
  await technas(["login", CODE], { env, io: { loginFetch: net.fetch } });
  const held = await technas(["logout"], { env, io: { loginFetch: net.fetch, functions: bots([{ name: "suivi", secrets: ["TECHNAS_SECRET"] }, { name: "autre", secrets: ["CLE"] }]) } });
  assert.equal(held.code, 0);
  assert.ok(held.out.includes("The key is still valid. suivi may run with it"));
  assert.equal(net.revoked.size, 0);
  assert.equal(Session.current(env), null);

  env = home();
  net = gateway();
  await technas(["login", CODE], { env, io: { loginFetch: net.fetch } });
  const kept = await technas(["logout", "--keep-key", "--json"], { env, io: { loginFetch: net.fetch, functions: bots([]) } });
  assert.deepEqual(JSON.parse(kept.out), { logged_out: true, revoked: false, app: "Ma boutique", mode: "test", device: JSON.parse(kept.out).device, bots: [] });
  assert.equal(net.revoked.size, 0);

  env = home();
  net = gateway();
  await technas(["login", CODE], { env, io: { loginFetch: net.fetch } });
  const done = await technas(["logout"], { env, io: { loginFetch: net.fetch, functions: bots([{ name: "autre", secrets: [] }]) } });
  assert.ok(done.out.includes("is revoked and forgotten"), done.out + done.err);
  assert.equal(net.revoked.size, 1);
  const nobody = await technas(["logout"], { env, io: { loginFetch: net.fetch } });
  assert.ok(nobody.out.includes("Nobody is logged in"));
});

test("the help and the guide teach login first, and keep the variable for a CI", async () => {
  const help = (await technas(["--help"])).out;
  assert.ok(help.includes("Connect  this machine to your app, once") && help.includes("  login <code>"));
  assert.ok(help.includes("Ship  at Technas, once connected") && help.includes("a CI sets TECHNAS_SECRET instead"));
  const steps = GUIDE.steps.map((step) => step.command);
  assert.ok(steps.indexOf("technas login 4821-7391-0264") > 0 && steps.indexOf("technas login 4821-7391-0264") < steps.indexOf("technas deploy suivi_commande"));
  assert.ok(!steps.includes("export TECHNAS_SECRET=tps_test_…"));
  const text = guideText();
  assert.ok(text.includes("technas login 4821-7391-0264") && text.includes("export TECHNAS_SECRET=tps_test_…"));
  assert.ok(GUIDE.errors.some((error) => error.code === "invalid_code"));
  assert.ok(commandHelp("login").includes("usage: technas login [-h] [--json] [--no-color] [--device NAME] code") && commandHelp("login").includes("Works without a secret."));
  assert.ok(commandHelp("logout").includes("--keep-key") && commandHelp("deploy").includes("else the key kept by `technas login`"));
});
