// `technas mcp`: the server a coding agent talks to. What each tool runs, and what none of them does. No network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { main } from "../src/cli.js";
import { VERSION, createTechnasFunctions } from "../src/functions.js";
import { PROTOCOLS, TOOLS, serve } from "../src/mcp.js";
import { SECRET, screen, sink } from "./helpers.mjs";

const NAME = "suivi_commande";
const VALUE = "sk_live_tres_secret";
const FUNCTION = { name: NAME, runtime: "node", version: 3, events: ["whatsapp.message"], tools: [], timeout_s: 3, memory_mb: 128, updated_at: 1797000000,
  versions: [{ version: 3, digest: "abc", created_at: 1797000000, active: true }], secrets: ["CLE_API"] };
const PLAYED = { ok: true, outcome: "ok", version: 3, ms: 41, response: { actions: [] }, logs: [] };
const REPO = fileURLToPath(new URL("..", import.meta.url));

const tmp = mkdtempSync(join(tmpdir(), "technas-mcp-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const lines = (messages) => messages.map((m) => `${typeof m === "string" ? m : JSON.stringify(m)}\n`).join("");

// The client of the server, on a false network.
function client(body = FUNCTION) {
  const seen = [];
  const functions = createTechnasFunctions({ secret: SECRET, fetch: async (url, init) => {
    seen.push({ path: new URL(url).pathname, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status: 200 });
  } });
  return { functions, seen };
}

async function mcp(messages, functions) {
  const stdout = sink();
  assert.equal(await serve({ stdin: Readable.from([lines(messages)]), stdout, env: {}, functions }), 0);
  return stdout.text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

const toolCall = (name, args, id = 7) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

async function call(name, args, functions) {
  const [answer] = await mcp([toolCall(name, args)], functions);
  assert.deepEqual([answer.id, answer.jsonrpc], [7, "2.0"]);
  return { text: answer.result.content[0].text, failed: answer.result.isError };
}

const BOT = `import { Bot, Decision, Reply, Say } from "technas/bot";
const bot = new Bot("${NAME}", { fallback: "Un instant.", media: true });
bot.onMessage((message) => {
  if (message.location) return Reply.text("Noté : " + message.location.latitude + ", " + message.location.longitude + ".");
  if (message.replyTo) return Reply.text("Vous répondez à " + message.replyTo.id + ".");
  return Reply.text("écrit : " + message.text);
});
bot.onMedia((message) => Reply.text("Reçu : " + message.media.name));
bot.onCallStart(() => new Say("Bonjour, vous êtes bien à la boutique."));
bot.onCallSpeech(() => new Say("Au revoir.").hangup());
bot.onCallEnd((call) => Reply.text("Merci pour votre appel : " + call.reason));
bot.beforeReply(() => Reply.text("Ouvert de 8 h à 18 h"));
bot.onToolCall((call) => (call.arguments.montant > 100 ? call.deny("Trop élevé pour « " + call.text + " ».") : Decision.allow()));
bot.afterReply((answer) => Reply.text(answer.text + " (question : " + answer.question + ")"));
bot.onUnknown(() => null);
export const handle = bot.handle;
`;

function folder() {
  const root = mkdtempSync(join(tmp, "bot-"));
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), BOT);
  return root;
}

test("initialize, ping, notifications, and what is not a request", async () => {
  const answers = await mcp([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {} } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { jsonrpc: "2.0", id: 3, method: "resources/list" },
    "not json",
    { id: 4 },
  ]);
  assert.deepEqual(answers.map((a) => a.id), [1, 2, 3, null, 4], "a notification gets no answer");
  const first = answers[0].result;
  assert.deepEqual([first.protocolVersion, first.capabilities, first.serverInfo.name, first.serverInfo.version],
    ["2025-03-26", { tools: { listChanged: false } }, "technas", VERSION]);
  assert.ok(first.instructions.includes("technas_guide") && first.instructions.includes("secret"));
  assert.deepEqual([answers[1].result, answers[2].error.code, answers[3].error.code, answers[4].error.code], [{}, -32601, -32700, -32600]);
  const [unknown] = await mcp([{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } }]);
  assert.equal(unknown.result.protocolVersion, PROTOCOLS[0]);
});

test("fourteen tools, and none sets a secret", async () => {
  const [{ result: { tools } }] = await mcp([{ jsonrpc: "2.0", id: 1, method: "tools/list" }]);
  assert.deepEqual(tools.map((t) => t.name), ["technas_guide", "technas_init", "technas_check", "technas_run", "technas_deploy", "technas_list", "technas_versions",
    "technas_tracks", "technas_promote", "technas_rollback", "technas_logs", "technas_invoke", "technas_remove", "technas_secrets_list"]);
  for (const { name, description, inputSchema } of tools) {
    assert.ok(inputSchema.type === "object" && inputSchema.additionalProperties === false && description.length > 30, name);
    assert.deepEqual(Object.keys(inputSchema.properties).filter((p) => /secret/i.test(p) || ["value", "values"].includes(p)), [], name);
    assert.ok(!name.split("_").includes("set"), name);
  }
  assert.deepEqual(tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name), ["technas_remove"]);
  assert.deepEqual(tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name),
    ["technas_guide", "technas_check", "technas_list", "technas_versions", "technas_tracks", "technas_logs", "technas_secrets_list"]);
});

test("the guide, a new bot, its check and its run", async () => {
  let r = await call("technas_guide", {});
  assert.ok(!r.failed && r.text.includes("1. FROM THE EMPTY FOLDER TO THE ROLLBACK"));
  r = await call("technas_guide", { format: "json" });
  assert.equal(JSON.parse(r.text).version, VERSION);
  const root = join(tmp, NAME);
  r = await call("technas_init", { directory: root, name: NAME });
  assert.deepEqual([r.failed, readFileSync(join(root, "bot.mjs"), "utf8").includes("Reply.text(")], [false, true]);
  r = await call("technas_check", { directory: root });
  assert.deepEqual([r.failed, JSON.parse(r.text).manifest.nom], [false, NAME]);
  r = await call("technas_run", { directory: root, message: "42" });
  assert.equal(JSON.parse(r.text).response.actions[0].texte, "Commande 42 : en préparation.");
  r = await call("technas_run", { directory: root, tool: "etat_commande", arguments: { numero: 42 } });
  assert.deepEqual(JSON.parse(r.text).response, { contenu: { numero: "42", etat: "en préparation" } });
  writeFileSync(join(root, "bot.mjs"), "import { Bot } from \"technas/bot\";\nconst bot = new Bot(\"Mauvais\");\nexport const handle = bot.handle;\n");
  r = await call("technas_check", { directory: root });
  assert.deepEqual([r.failed, JSON.parse(r.text).error.code], [true, "invalid_function"]);
});

test("calls Technas with the client of the server", async () => {
  let { functions, seen } = client({ functions: [FUNCTION] });
  let r = await call("technas_list", {}, functions);
  assert.deepEqual([r.failed, JSON.parse(r.text)[0].name, seen[0].path], [false, NAME, "/v1/functions"]);
  ({ functions, seen } = client(PLAYED));
  r = await call("technas_invoke", { name: NAME, message: "42" }, functions);
  assert.deepEqual([r.failed, JSON.parse(r.text).outcome, seen.at(-1).body.event.text], [false, "ok", "42"]);
  await call("technas_invoke", { name: NAME, tool_call: "rembourser", arguments: { montant: 150, motif: "42" } }, functions);
  assert.deepEqual([seen.at(-1).body.event.type, seen.at(-1).body.event.arguments], ["ai.tool_call", { montant: 150, motif: "42" }], "150 stays a number, \"42\" a text");
  await call("technas_invoke", { name: NAME, call_end: true, reason: "silence" }, functions);
  assert.equal(seen.at(-1).body.event.reason, "silence");
  r = await call("technas_secrets_list", { name: NAME }, client().functions);
  assert.ok(!r.failed && r.text.includes("CLE_API"));
});

test("technas_deploy: a note that starts with dashes stays a note", async () => {
  const deploy = TOOLS.find((tool) => tool.name === "technas_deploy");
  assert.deepEqual(deploy.argv({ directory: "bot", note: "--no-key" }), ["deploy", "bot", "--note=--no-key"]);
  assert.deepEqual(deploy.argv({ directory: "bot", note: "  " }), ["deploy", "bot"]);
  assert.equal(deploy.describe().inputSchema.properties.note.maxLength, 500);
  const { functions, seen } = client();
  const r = await call("technas_deploy", { directory: folder(), note: "--no-key" }, functions);
  assert.ok(!r.failed, r.text);
  assert.equal(seen[0].body.note, "--no-key");
  assert.ok((await call("technas_deploy", { directory: ".", note: 3 })).text.includes("`note` is a string"));
});

test("refuses to set a secret, and gives the command the person runs", async () => {
  const { functions, seen } = client();
  for (const name of ["technas_secrets_set", "technas_secret_set", "technas_secrets_put", "technas_secrets_unset"]) {
    const { text, failed } = await call(name, { name: NAME, key: "CLE_API", value: VALUE }, functions);
    assert.ok(failed && text.includes(`technas secrets set ${NAME} CLE_API`) && text.includes("never pass through an agent") && !text.includes(VALUE), name);
  }
  assert.deepEqual(seen, []);
  let r = await call("technas_run", { directory: ".", message: "x", secrets: { CLE_API: VALUE } });
  assert.ok(r.failed && r.text.includes("does not take `secrets`") && r.text.includes("A secret never goes through a tool") && !r.text.includes("sk_live"));
  r = await call("technas_deploy", { directory: ".", secret: "x" });
  assert.ok(r.failed && r.text.includes("does not take `secret`"));
});

test("exposes neither the settings, the profiles, the hand-offs, the channels nor the upgrade", async () => {
  const { functions, seen } = client();
  for (const name of ["technas_settings_set", "technas_profile_get", "technas_profile_erase", "technas_handback", "technas_channels_connect", "technas_upgrade", "technas_chat"]) {
    const [answer] = await mcp([toolCall(name, { name: NAME })], functions);
    assert.equal(answer.error.code, -32602, name);
  }
  assert.deepEqual(seen, []);
});

test("a wrong call is said plainly", async () => {
  const [unknown] = await mcp([toolCall("technas_fly", {})]);
  assert.ok(unknown.error.code === -32602 && unknown.error.message.includes("technas_guide"));
  for (const [name, args, said] of [
    ["technas_check", {}, "`directory` is required"],
    ["technas_versions", { name: "--json" }, "cannot start with a dash"],
    ["technas_rollback", { name: NAME, version: "2" }, "whole number"],
    ["technas_run", { directory: ".", call_start: "yes" }, "`call_start` is true or false"],
    ["technas_run", { directory: ".", call_speech: 3 }, "`call_speech` is a string"],
    ["technas_run", { directory: ".", post: "/a", data: "text" }, "`data` is an object or a list"],
    ["technas_run", { directory: ".", tool: "x", arguments: [1] }, "`arguments` is an object"],
    ["technas_run", { directory: ".", message: "x", location: "ici" }, "--location is the latitude"],
    ["technas_run", { directory: ".", call_start: true, call_end: true }, "give one event"],
  ]) {
    const { text, failed } = await call(name, args);
    assert.ok(failed && text.includes(said), `${said} / ${text}`);
  }
});

test("run takes a call, a step around the AI, a file, a quote and a place", async () => {
  const root = folder();
  const run = async (args) => {
    const { text, failed } = await call("technas_run", { directory: root, ...args });
    assert.ok(!failed, text);
    return JSON.parse(text).response;
  };
  assert.equal((await run({ call_start: true })).dire, "Bonjour, vous êtes bien à la boutique.");
  assert.equal((await run({ call_speech: "au revoir", state: {} })).fin, "raccrocher");
  assert.equal((await run({ call_end: true, reason: "bot" })).actions[0].texte, "Merci pour votre appel : bot");
  assert.equal((await run({ before_reply: "horaires" })).actions[0].texte, "Ouvert de 8 h à 18 h");
  assert.deepEqual(await run({ tool_call: "rembourser", arguments: { montant: 150 }, message: "Remboursez-moi" }),
    { decision: "refuser", raison: "Trop élevé pour « Remboursez-moi »." });
  assert.equal((await run({ after_reply: "Demain.", message: "Quand ?" })).actions[0].texte, "Demain. (question : Quand ?)");
  assert.deepEqual(await run({ unknown: "Mars ?", reason: "off" }), { passer: true });
  assert.equal((await run({ call_start: false, message: "--bonjour" })).actions[0].texte, "écrit : --bonjour", "a text may start with a dash");
  assert.equal((await run({ message: "Celle-ci", reply_to: "wamid.Z9" })).actions[0].texte, "Vous répondez à wamid.Z9.");
  assert.equal((await run({ location: "6.13,1.22" })).actions[0].texte, "Noté : 6.13, 1.22.");
  const photo = join(root, "photo.jpg");
  writeFileSync(photo, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]));
  assert.equal((await run({ media: photo, message: "Ma facture" })).actions[0].texte, "Reçu : photo.jpg");
});

test("the command line of a web request, a reminder and a return address", () => {
  const argv = (name, args) => TOOLS.find((tool) => tool.name === name).argv(args);
  assert.deepEqual(argv("technas_init", { directory: "x", web: true }), ["init", "x", "--web"]);
  assert.deepEqual(argv("technas_run", { directory: "x", post: "/api/rendez-vous", data: { service: "vidange" } }),
    ["run", "x", "--post", "/api/rendez-vous", "--data", "{\"service\":\"vidange\"}"]);
  assert.deepEqual(argv("technas_invoke", { name: NAME, get: "/api/tarifs", origin: "https://example.com" }),
    ["invoke", NAME, "--get", "/api/tarifs", "--origin", "https://example.com"]);
  assert.deepEqual(argv("technas_run", { directory: "x", due: null, attempt: 2 }), ["run", "x", "--due", "null", "--attempt", "2"], "null is a value");
  assert.deepEqual(argv("technas_run", { directory: "x", callback: null, expired: true }), ["run", "x", "--expired", "--callback", "null"]);
  assert.deepEqual(argv("technas_run", { directory: "x", call_keys: "" }), ["run", "x", "--call-keys", ""]);
  assert.deepEqual(argv("technas_logs", { name: NAME, limit: 5 }), ["logs", NAME, "-n", "5"]);
});

test("never writes a control character, whatever the terminal says", async () => {
  const root = join(tmp, "couleur");
  const stdout = screen();
  const calls = [toolCall("technas_guide", {}, 1), toolCall("technas_init", { directory: root }, 2), toolCall("technas_check", { directory: root }, 3),
    toolCall("technas_run", { directory: root, message: "42" }, 4), toolCall("technas_check", { directory: join(tmp, "none") }, 5)];
  assert.equal(await main(["mcp"], { stdin: Readable.from([lines(calls)]), stdout, stderr: screen(), env: { FORCE_COLOR: "1" } }), 0);
  const written = stdout.text.trimEnd().split("\n");
  assert.equal(written.length, 5);
  for (const line of written) assert.doesNotMatch(JSON.parse(line).result.content[0].text, /[\u0000-\u0008\u000b-\u001f]/);
});

test("runs as a process, and reads a message that arrives in pieces", async () => {
  const input = lines([{ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, toolCall("technas_guide", {}, 2)]);
  const done = spawnSync(process.execPath, [join(REPO, "bin/technas.js"), "mcp"], { input, encoding: "utf8", timeout: 60000 });
  const answers = done.stdout.trimEnd().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual([done.status, done.stderr, answers.map((a) => a.id), answers[1].result.isError], [0, "", [1, 2], false]);

  // Cut in the middle of a letter, and without a last line break.
  const bytes = Buffer.from(JSON.stringify(toolCall("technas_é", {})));
  const at = bytes.indexOf(0xc3) + 1;
  const stdout = sink();
  await serve({ stdin: Readable.from([bytes.subarray(0, at), bytes.subarray(at)]), stdout, env: {} });
  assert.ok(JSON.parse(stdout.text).error.message.includes("technas_é"));
});
