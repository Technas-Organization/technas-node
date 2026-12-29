// The capabilities of the two Technas SDK (`test/capabilities.json`): what each one offers, one by one.
//
// The same file, byte for byte, is in technas-python (`tests/capabilities.json`). A capability is `present`, `planned`
// (not yet in that SDK) or `none` (no meaning there). This test goes red when a capability written `present` for node is
// not exported, and when the bot, the context, a client or the command gains something the file does not name: adding to
// one SDK means writing the line, and deciding what the other SDK does. No network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Bot, Context } from "../src/bot.mjs";
import { createTechnas } from "../src/index.js";

const RAW = readFileSync(new URL("./capabilities.json", import.meta.url));
const CAPABILITIES = JSON.parse(RAW.toString("utf8")).capabilities;
// The same file in technas-python. A capability added or caught up changes the two files, and this.
const CONTRACT_SHA256 = "ca2989c59595c252dcf861ed3e00e2816932ba503956acaf74b05f0bd939d4cc";
const SECRET = "tps_test_pk_x.whsec_y";
const STATES = ["present", "planned", "none"];
// The products whose methods must each be named. `accounts` and `pay.client` belong to the thin packages.
const PRODUCTS = ["pay", "whatsapp", "functions", "llm", "speech", "images", "identity", "social", "phone"];
const SAMPLES = { Bot: () => new Bot("garde"), Context: () => new Context() };

function help() {
  const ran = spawnSync(process.execPath, [fileURLToPath(new URL("../bin/technas.js", import.meta.url)), "--help"], { encoding: "utf8" });
  return ran.stdout.split("\nExamples")[0];
}

const commandsOf = (text) => new Set([...text.matchAll(/^ {2}([a-z]+)(?: |$)/gm)].map((found) => found[1]));

function reach(start, path) {
  let found = start;
  for (const name of path.split(".")) {
    if (found === null || found === undefined || !(name in Object(found))) return undefined;
    found = found[name];
  }
  return found === undefined ? null : found;
}

// "bot.mjs:Reply.text" (on the export), "bot.mjs:Bot#onMessage" (on an instance), "client:llm.chat", "cli:deploy".
async function missing(where, client, commands) {
  const cut = where.indexOf(":");
  const [kind, path] = [where.slice(0, cut), where.slice(cut + 1)];
  if (kind === "cli") return !commands.has(path);
  if (kind === "client") return reach(client, path) === undefined;
  let module;
  try { module = await import(new URL(`../src/${kind}`, import.meta.url)); } catch { return true; }
  const [name, member] = path.split("#");
  const found = reach(module, name);
  if (found === undefined) return true;
  if (member === undefined) return false;
  if (typeof found !== "function") return true;
  return !(member in found.prototype) && !(SAMPLES[name] && member in SAMPLES[name]());
}

const members = (name, type) => [...new Set([...Object.getOwnPropertyNames(type.prototype), ...Object.keys(SAMPLES[name]())])]
  .filter((member) => member !== "constructor" && !member.startsWith("_")).map((member) => `bot.mjs:${name}#${member}`);

function leaves(found, prefix, depth = 0) {
  return Object.keys(found).flatMap((name) => {
    const value = found[name];
    if (typeof value !== "object" || value === null || depth) return [`${prefix}.${name}`];
    return `${prefix}.${name}` === "pay.client" ? [] : leaves(value, `${prefix}.${name}`, depth + 1);
  });
}

const named = () => new Set(CAPABILITIES.filter((capability) => capability.node.state === "present").flatMap((capability) => capability.node.where));

test("the file is the one of technas-python", () => {
  assert.equal(createHash("sha256").update(RAW).digest("hex"), CONTRACT_SHA256,
    "test/capabilities.json changed: copy it to technas-python (tests/capabilities.json) and write the new SHA-256 in the two tests.");
});

test("each capability says where it stands in the two SDK", () => {
  const ids = CAPABILITIES.map((capability) => capability.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const capability of CAPABILITIES) {
    assert.ok(capability.what.trim(), capability.id);
    for (const sdk of ["python", "node"]) {
      const side = capability[sdk];
      assert.ok(STATES.includes(side.state), capability.id);
      assert.equal(Boolean(side.where && side.where.length), side.state === "present", `${capability.id} (${sdk})`);
    }
    assert.ok([capability.python.state, capability.node.state].includes("present"), capability.id);
  }
  for (const sdk of ["python", "node"]) assert.ok(CAPABILITIES.filter((capability) => capability[sdk].state === "present").length >= 50);
});

test("what is written present is exported", async () => {
  const [client, commands] = [createTechnas({ secret: SECRET }), commandsOf(help())];
  const absent = [];
  for (const capability of CAPABILITIES) {
    if (capability.node.state !== "present") continue;
    for (const where of capability.node.where) if (await missing(where, client, commands)) absent.push(`${capability.id}: ${where}`);
  }
  assert.deepEqual(absent, [], `written present for node in test/capabilities.json, but not exported: ${absent.join(", ")}`);
});

test("nothing public is left out of the file", () => {
  const client = createTechnas({ secret: SECRET });
  const all = [...members("Bot", Bot), ...members("Context", Context),
    ...PRODUCTS.flatMap((product) => leaves(client[product], product).map((leaf) => `client:${leaf}`)),
    ...[...commandsOf(help())].sort().map((command) => `cli:${command}`)];
  const known = named();
  const unnamed = all.filter((where) => !known.has(where));
  assert.deepEqual(unnamed, [], `not named in test/capabilities.json: ${unnamed.join(", ")}. Add each to a capability `
    + "(present for node; for python: present, planned or none), in the two repositories.");
});

test("the guard sees what is missing", async () => {
  const [client, commands] = [createTechnas({ secret: SECRET }), commandsOf(help())];
  assert.ok(commands.size >= 15 && commands.has("deploy"));
  assert.equal(await missing("bot.mjs:Bot#onMessage", client, commands), false);
  for (const where of ["bot.mjs:Bot#onNothing", "bot.mjs:Nothing", "nothing.mjs:Bot", "bot.mjs:Reply.nothing", "client:functions.nothing",
    "client:nothing.deploy", "cli:nothing"]) {
    assert.equal(await missing(where, client, commands), true, where);
  }
});
