// La commande `technas` : ce qu'elle envoie, ce qu'elle écrit, ses codes de sortie, et ce qu'elle n'écrit jamais.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { main } from "../src/cli.js";
import { createTechnasFunctions, pack, readManifest } from "../src/functions.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const NAME = "suivi_commande";
const VALUE = "sk_live_tres_secret_9f3a";
const FUNCTION = {
  name: NAME, runtime: "node", version: 3, events: ["whatsapp.message", "connector.tool"], tools: ["etat_commande"],
  timeout_s: 3, memory_mb: 128, fallback: "Un instant.", updated_at: 1797000000,
  versions: [{ version: 3, digest: "abc123abc123abc123", created_at: 1797000000, active: true },
    { version: 2, digest: "def456", created_at: 1796000000, active: false }],
  secrets: ["CLE_API"],
};

const tmp = mkdtempSync(join(tmpdir(), "technas-cli-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

function sink() {
  let text = "";
  return { write: (chunk) => { text += chunk; return true; }, get text() { return text; } };
}

// Joue la commande contre un faux serveur. `stdin` : le texte reçu sur l'entrée standard (pas un terminal).
async function run(argv, { reply = () => ({ status: 200, body: FUNCTION }), stdin = "", tty = false, ask, env = {} } = {}) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { path: u.pathname, query: u.search, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body } = reply(req);
    return new Response(JSON.stringify(body), { status });
  };
  const input = Readable.from(stdin ? [stdin] : []);
  input.isTTY = tty;
  const stdout = sink();
  const stderr = sink();
  const code = await main(argv, { stdin: input, stdout, stderr, env, ask, functions: createTechnasFunctions({ secret: SECRET, fetch }) });
  return { code, out: stdout.text, err: stderr.text, seen };
}

// ---- init ----------------------------------------------------------------------------------------

for (const [runtime, entry] of [["node", "bot.mjs"], ["python", "bot.py"]]) {
  test(`init --runtime ${runtime} creates a folder that deploy accepts`, async () => {
    const root = join(tmp, runtime, "Suivi-Commande");
    const { code, out, err, seen } = await run(["init", root, "--runtime", runtime]);
    assert.deepEqual([code, err, seen.length], [0, "", 0]);
    const manifest = await readManifest(root);   // le manifeste écrit passe les contrôles de deploy
    assert.deepEqual([manifest.nom, manifest.runtime, manifest.entree], ["suivi_commande", runtime, entry]);
    assert.deepEqual(manifest.evenements, ["whatsapp.message", "connector.tool"]);
    assert.equal(manifest.outils[0].nom, "etat_commande");
    assert.deepEqual([manifest.delai_s, manifest.memoire_mo, manifest.reseau, typeof manifest.repli], [3, 128, [], "string"]);
    const source = readFileSync(join(root, entry), "utf8");
    for (const word of ["handle", "whatsapp.message", "connector.tool", "contenu"]) assert.ok(source.includes(word), word);
    assert.ok(out.includes(`created ${join(root, "technas.json")}`) && out.includes("technas deploy"));
    assert.ok((await pack(root)).length < 10_000);
  });
}

test("the node example bot answers both events", async () => {
  const root = join(tmp, "exemple");
  await run(["init", root]);
  const { handle } = await import(pathToFileURL(join(root, "bot.mjs")).href);
  const ctx = { secrets: {}, log() {} };
  assert.deepEqual(await handle({ type: "whatsapp.message", text: "42", from: "22890000000", name: "Awa" }, ctx),
    { actions: [{ type: "texte", texte: "Commande 42 : en préparation." }] });
  assert.deepEqual(await handle({ type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "228" }, ctx),
    { contenu: { numero: "42", etat: "en préparation" } });
});

test("init never replaces a file; --name is checked", async () => {
  const root = join(tmp, "deja");
  mkdirSync(root);
  writeFileSync(join(root, "technas.json"), "mine");
  writeFileSync(join(root, "bot.mjs"), "mine too");
  let r = await run(["init", root]);
  assert.ok(r.code === 0 && r.out.includes("kept") && !r.out.includes("created"));
  assert.equal(readFileSync(join(root, "technas.json"), "utf8"), "mine");
  assert.equal(readFileSync(join(root, "bot.mjs"), "utf8"), "mine too");
  rmSync(join(root, "bot.mjs"));
  r = await run(["init", root, "--json"]);
  assert.deepEqual([JSON.parse(r.out).created, JSON.parse(r.out).kept], [["bot.mjs"], ["technas.json"]]);
  assert.equal(readFileSync(join(root, "technas.json"), "utf8"), "mine");

  await run(["init", join(tmp, "a"), "--name", "stock"]);
  assert.equal((await readManifest(join(tmp, "a"))).nom, "stock");
  r = await run(["init", join(tmp, "b"), "--name", "Stock!"]);
  assert.ok(r.code === 2 && r.err.includes("--name") && !existsSync(join(tmp, "b")));
  r = await run(["init", join(tmp, "c"), "--runtime", "ruby"]);
  assert.ok(r.code === 2 && !existsSync(join(tmp, "c")));
});

// ---- deploy --------------------------------------------------------------------------------------

test("deploy sends the folder and says what is in service", async () => {
  const root = join(tmp, NAME);
  await run(["init", root]);
  const { code, out, err, seen } = await run(["deploy", root]);
  assert.deepEqual([code, err], [0, ""]);
  assert.deepEqual([seen[0].method, seen[0].path], ["PUT", `/v1/functions/${NAME}`]);
  assert.deepEqual(Object.keys(seen[0].body).sort(), ["archive", "manifest"]);
  assert.ok(out.startsWith(`Deployed ${NAME}  v3  node`) && out.includes("tools: etat_commande"));
});

test("deploy lists the defects one per line and exits 1", async () => {
  const root = join(tmp, "faux");
  mkdirSync(root);
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "X", runtime: "php", entree: "bot.mjs" }));
  let r = await run(["deploy", root]);
  assert.deepEqual([r.code, r.out, r.seen.length], [1, "", 0]);
  const lines = r.err.trimEnd().split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith("error: invalid_function:") && lines[1].startsWith("- `nom`") && lines[2].startsWith("- `runtime`"));

  const defects = ["5 fonctions au plus par compte", "`entree` : `bot.mjs` n'exporte pas `handle`"];
  r = await run(["deploy", join(tmp, NAME), "--json"],
    { reply: () => ({ status: 422, body: { code: "invalid_function", message: "Function refused", defects } }) });
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.deepEqual(JSON.parse(r.err), { error: { code: "invalid_function", message: "Function refused", defects } });
});

test("unavailable says the account is not in the pilot yet", async () => {
  const r = await run(["list"], { reply: () => ({ status: 503, body: { code: "unavailable", message: "Functions are off" } }) });
  assert.ok(r.code === 1 && r.out === "" && r.err.startsWith("error: unavailable: Functions are off") && r.err.includes("pilot"));
});

// ---- list, versions, rollback, remove, logs ------------------------------------------------------

test("list, versions, rollback and remove", async () => {
  let r = await run(["list"], { reply: () => ({ status: 200, body: { functions: [FUNCTION] } }) });
  assert.ok(r.code === 0 && r.out.startsWith(`${NAME}  v3  node`) && r.seen[0].path === "/v1/functions");
  r = await run(["list"], { reply: () => ({ status: 200, body: { functions: [] } }) });
  assert.ok(r.code === 0 && r.out.includes("technas init"));

  r = await run(["versions", NAME]);
  assert.equal(r.seen[0].path, `/v1/functions/${NAME}`);
  assert.deepEqual(r.out.trimEnd().split("\n"), ["v3  2026-12-11 14:40:00Z  abc123abc123  in service", "v2  2026-11-30 00:53:20Z  def456"]);

  r = await run(["rollback", NAME], { reply: () => ({ status: 200, body: { ...FUNCTION, version: 2 } }) });
  assert.deepEqual([r.code, r.out.trim(), r.seen[0].body], [0, `${NAME} is back on v2`, {}]);
  r = await run(["rollback", NAME, "2"]);
  assert.ok(r.seen[0].path.endsWith("/rollback"));
  assert.deepEqual(r.seen[0].body, { version: 2 });

  r = await run(["remove", NAME], { reply: () => ({ status: 200, body: { removed: true } }) });
  assert.deepEqual([r.code, r.out.trim(), r.seen[0].method], [0, `Removed ${NAME}`, "DELETE"]);

  r = await run(["versions", "inconnue"], { reply: () => ({ status: 404, body: { code: "not_found", message: "No such function" } }) });
  assert.deepEqual([r.code, r.err.trim()], [1, "error: not_found: No such function"]);
});

test("logs", async () => {
  const logs = { logs: [{ at: 1797000100, version: 3, event: "whatsapp.message", outcome: "crash", ms: 12,
    lines: "message 42\nTypeError: x is undefined" }] };
  let r = await run(["logs", NAME, "-n", "5"], { reply: () => ({ status: 200, body: logs }) });
  assert.equal(r.seen[0].query, "?limit=5");
  assert.deepEqual(r.out.trimEnd().split("\n"), ["2026-12-11 14:41:40Z  v3  whatsapp.message  crash  12 ms", "  message 42", "  TypeError: x is undefined"]);
  r = await run(["logs", NAME, "--json"], { reply: () => ({ status: 200, body: logs }) });
  assert.equal(r.seen[0].query, "?limit=20");
  assert.equal(JSON.parse(r.out)[0].outcome, "crash");
});

// ---- secrets -------------------------------------------------------------------------------------

test("secrets set reads the value on standard input and never prints it", async () => {
  const r = await run(["secrets", "set", NAME, "CLE_API"], { stdin: `${VALUE}\n`, reply: () => ({ status: 200, body: { secrets: ["CLE_API"] } }) });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual([r.seen[0].method, r.seen[0].path], ["PUT", `/v1/functions/${NAME}/secrets`]);
  assert.deepEqual(r.seen[0].body, { values: { CLE_API: VALUE } });
  assert.equal(r.out.trim(), `CLE_API set on ${NAME}. Secrets: CLE_API`);
  assert.ok(!(r.out + r.err).includes(VALUE));
});

test("secrets set asks without echo on a terminal", async () => {
  const asked = [];
  const r = await run(["secrets", "set", NAME, "CLE_API", "--json"], { tty: true, ask: async (prompt) => { asked.push(prompt); return VALUE; },
    reply: () => ({ status: 200, body: { secrets: ["CLE_API"] } }) });
  assert.equal(r.code, 0);
  assert.deepEqual(asked, ["Value of CLE_API (hidden): "]);
  assert.deepEqual(r.seen[0].body, { values: { CLE_API: VALUE } });
  assert.deepEqual(JSON.parse(r.out), { secrets: ["CLE_API"] });
  assert.ok(!(r.out + r.err).includes(VALUE));
});

test("the value of a secret is never an argument, and never empty", async () => {
  for (const value of [VALUE, `--${VALUE}`, `-${VALUE}`]) {
    const r = await run(["secrets", "set", NAME, "CLE_API", value]);
    assert.deepEqual([r.code, r.seen.length], [2, 0]);
    assert.ok(!(r.out + r.err).includes(VALUE));
  }
  const r = await run(["secrets", "set", NAME, "CLE_API"], { stdin: "" });
  assert.ok(r.code === 2 && r.seen.length === 0 && r.err.includes("standard input"));
});

test("a server that echoes the value or the key does not make the command print it", async () => {
  const reply = () => ({ status: 422, body: { code: "invalid_request", message: `bad value ${VALUE} for key ${SECRET}`, defects: [`${VALUE} is too long`] } });
  for (const extra of [[], ["--json"]]) {
    const r = await run(["secrets", "set", NAME, "CLE_API", ...extra], { stdin: VALUE, reply, env: { TECHNAS_SECRET: SECRET } });
    assert.equal(r.code, 1);
    assert.ok(!(r.out + r.err).includes(VALUE) && !(r.out + r.err).includes(SECRET) && r.err.includes("***"));
  }
});

test("secrets unset and list", async () => {
  let r = await run(["secrets", "unset", NAME, "ANCIENNE"], { reply: () => ({ status: 200, body: { secrets: [] } }) });
  assert.deepEqual(r.seen[0].body, { values: { ANCIENNE: null } });
  assert.equal(r.out.trim(), `ANCIENNE unset on ${NAME}. Secrets: none`);
  r = await run(["secrets", "list", NAME]);
  assert.deepEqual([r.code, r.out.trim(), r.seen[0].method, r.seen[0].path], [0, "CLE_API", "GET", `/v1/functions/${NAME}`]);
});

// ---- invoke --------------------------------------------------------------------------------------

test("invoke with a message or with JSON; exit 1 when the code failed, 2 on a wrong event", async () => {
  const answer = { ok: true, outcome: "ok", version: 3, ms: 41,
    response: { actions: [{ type: "texte", texte: "Commande 42 : en préparation." }] }, logs: "message 42\n" };
  let r = await run(["invoke", NAME, "--message", "42"], { reply: () => ({ status: 200, body: answer }) });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual([r.seen[0].method, r.seen[0].path], ["POST", `/v1/functions/${NAME}/invoke`]);
  assert.deepEqual(r.seen[0].body, { event: { type: "whatsapp.message", text: "42", from: "22890000000", name: "Test" } });
  assert.ok(r.out.startsWith("ok  v3  41 ms\n") && r.out.includes("Commande 42 : en préparation.") && r.out.includes("  message 42"));

  const event = { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "22890000000" };
  r = await run(["invoke", NAME, JSON.stringify(event), "--json"], { reply: () => ({ status: 200, body: answer }) });
  assert.deepEqual(r.seen[0].body, { event });
  assert.deepEqual(JSON.parse(r.out).response, answer.response);

  const crash = { ok: false, outcome: "crash", version: 3, ms: 9, response: null, logs: "TypeError: x" };
  r = await run(["invoke", NAME, "--message", "42"], { reply: () => ({ status: 200, body: crash }) });
  assert.ok(r.code === 1 && r.out.startsWith("crash  v3  9 ms\n") && r.out.includes("TypeError"));

  for (const argv of [["invoke", NAME], ["invoke", NAME, "{not json"], ["invoke", NAME, "[]"], ["invoke", NAME, "{}", "--message", "x"]]) {
    r = await run(argv);
    assert.deepEqual([r.code, r.out, r.seen.length], [2, "", 0], argv.join(" "));
    assert.ok(r.err.startsWith("error: usage:"));
  }
});

// ---- La ligne de commande elle-même --------------------------------------------------------------

test("a wrong command line exits 2", async () => {
  for (const argv of [[], ["frobnicate"], ["secrets"], ["secrets", "set", NAME], ["rollback", NAME, "two"], ["logs"], ["logs", NAME, "-n", "x"], ["list", "--frob"]]) {
    const r = await run(argv);
    assert.deepEqual([r.code, r.out, r.seen.length], [2, "", 0], argv.join(" "));
    assert.ok(r.err.startsWith("error: usage:"), r.err);
  }
});

test("without a secret the command says which variable and quotes nothing", async () => {
  const stdout = sink();
  const stderr = sink();
  const code = await main(["list"], { stdout, stderr, env: { TECHNAS_PAY_SECRET: "a-wrong-value-that-must-not-show" } });
  assert.equal(code, 1);
  assert.ok(stderr.text.startsWith("error: invalid_secret") && stderr.text.includes("TECHNAS_SECRET"));
  assert.ok(!(stdout.text + stderr.text).includes("a-wrong-value"));
});

test("the package installs the command: bin/technas.js runs, --help names every command", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(pkg.bin, { technas: "./bin/technas.js" });
  assert.ok(pkg.files.includes("bin"));
  const bin = fileURLToPath(new URL("../bin/technas.js", import.meta.url));
  assert.equal(execFileSync(process.execPath, [bin, "--version"], { encoding: "utf8" }).trim(), `technas ${pkg.version}`);
  const help = execFileSync(process.execPath, [bin, "--help"], { encoding: "utf8" });
  for (const command of ["init", "deploy", "list", "versions", "rollback", "secrets set", "secrets unset", "secrets list", "logs", "invoke", "remove"]) {
    assert.ok(help.includes(`  ${command}`), command);
  }
});
