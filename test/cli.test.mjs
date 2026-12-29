// La commande `technas` : ce qu'elle envoie, ce qu'elle écrit, ses codes de sortie, et ce qu'elle n'écrit jamais.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { main } from "../src/cli.js";
import { createTechnasFunctions, readManifest } from "../src/functions.js";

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
  test(`init --runtime ${runtime}: a minimal technas.json, and a bot written with objects`, async () => {
    const root = join(tmp, runtime, "Suivi-Commande");
    const { code, out, err, seen } = await run(["init", root, "--runtime", runtime]);
    assert.deepEqual([code, err, seen.length], [0, "", 0]);
    // Le manifeste ne dit que ce que le code ne peut pas dire : tout le reste vient de l'objet Bot.
    assert.deepEqual(JSON.parse(readFileSync(join(root, "technas.json"), "utf8")), { runtime, entree: entry });
    assert.deepEqual(readdirSync(root).sort(), [entry, "technas.json"]);
    const source = readFileSync(join(root, entry), "utf8");
    for (const word of ["Bot(\"suivi_commande\"", "Reply.text(", "etat_commande", "bot.handle", "fallback"]) assert.ok(source.includes(word), word);
    for (const word of ["\"actions\"", "type: \"texte\"", "whatsapp.message", "contenu", "memoire"]) assert.ok(!source.includes(word), `${word}: no wire format in the model`);
    // L'arbre des fichiers créés, puis les commandes suivantes dans leur encadré.
    assert.deepEqual(out.split("\n").slice(2, 5), [`${root}/`, "├─ technas.json", `└─ ${entry}`]);
    assert.ok(out.includes(`Try it here: technas run ${root} --message "42"`) && out.includes(`│ Talk to it:  technas chat ${root}`)
      && out.includes(`Check it:    technas check ${root}`) && out.includes(`Deploy it:   technas deploy ${root}`) && out.trimEnd().endsWith("Everything:  technas guide"));
    assert.equal(out.includes("First: pip install technas"), runtime === "python");
  });
}

test("the node model passes check, answers both events, and deploys with the manifest of its Bot", async () => {
  const root = join(tmp, "exemple", NAME);
  await run(["init", root]);
  let r = await run(["check", root, "--json"]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);

  r = await run(["run", root, "--message", "42", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response.actions[0], { type: "texte", texte: "Commande 42 : en préparation." });
  r = await run(["run", root, "--tool", "etat_commande", "--arg", "numero=42", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response, { contenu: { numero: "42", etat: "en préparation" } });

  r = await run(["deploy", root]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(r.seen[0].body.manifest, { runtime: "node", entree: "bot.mjs", nom: NAME, evenements: ["whatsapp.message", "connector.tool"],
    outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro.",
      parametres: { type: "object", properties: { numero: { type: "string", description: "Le numéro de la commande" } }, required: ["numero"] } }],
    delai_s: 3, fuseau: "Africa/Lome", langue: "fr", reseau: [], repli: "Un conseiller vous répond dans un instant." });
});

test("init never replaces a file; --name is checked", async () => {
  const root = join(tmp, "deja");
  mkdirSync(root);
  writeFileSync(join(root, "technas.json"), "mine");
  writeFileSync(join(root, "bot.mjs"), "mine too");
  let r = await run(["init", root]);
  assert.ok(r.code === 0 && r.out.includes("├─ technas.json   kept (already there)") && r.out.includes("└─ bot.mjs   kept (already there)") && !r.out.includes("Next"));
  assert.equal(readFileSync(join(root, "technas.json"), "utf8"), "mine");
  assert.equal(readFileSync(join(root, "bot.mjs"), "utf8"), "mine too");
  rmSync(join(root, "bot.mjs"));
  r = await run(["init", root, "--json"]);
  assert.deepEqual([JSON.parse(r.out).created, JSON.parse(r.out).kept], [["bot.mjs"], ["technas.json"]]);
  r = await run(["init", root, "--more"]);
  assert.ok(r.out.includes("├─ bot.mjs   kept (already there)") && r.out.includes("├─ bot.test.mjs\n") && r.out.includes("│  └─ livraison.mjs\n"));
  assert.equal(readFileSync(join(root, "technas.json"), "utf8"), "mine");

  await run(["init", join(tmp, "a"), "--name", "stock"]);
  assert.equal((await readManifest(join(tmp, "a"))).nom, "stock");
  r = await run(["init", join(tmp, "9 lives")]);
  assert.ok(r.code === 0 && readFileSync(join(tmp, "9 lives", "bot.mjs"), "utf8").includes("new Bot(\"my_bot\""), "a folder name that cannot be a bot name");
  r = await run(["init", join(tmp, "p"), "--runtime", "python", "--more"]);
  assert.ok(r.code === 2 && r.err.includes("python command") && !existsSync(join(tmp, "p")));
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
  // Les étapes d'abord (hors terminal : une ligne chacune, une fois le dépôt réussi), puis ce qui est en service.
  const lines = out.split("\n");
  assert.ok(/^✓ Read the bot · suivi_commande · node \(bot\.mjs\) · \d+ ms$/.test(lines[0]) && lines[1] === "✓ Install the packages · none to install", out);
  assert.ok(/^✓ Pack · █░{7} [\d.]+ KB of 10\.0 MB · 6 files · \d+ ms$/.test(lines[2]) && /^✓ Send · [\d.]+ KB · \d+ ms$/.test(lines[3]) && lines[4] === "✓ Put in service · v3", out);
  assert.ok(out.includes(`\n✓ Deployed ${NAME} · v3 · node\n`) && out.includes("  tools     etat_commande\n") && out.includes(`Try it: technas invoke ${NAME} --message "42"`));
  assert.ok(!out.includes("TECHNAS_SECRET"), "a bot without the SDK needs no key");
});

test("deploy lists the defects one per line and exits 1", async () => {
  const root = join(tmp, "faux");
  mkdirSync(root);
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "X", runtime: "php", entree: "bot.mjs" }));
  let r = await run(["deploy", root]);
  assert.deepEqual([r.code, r.out, r.seen.length], [1, "", 0]);
  const lines = r.err.trimEnd().split("\n");
  assert.equal(lines.length, 4);
  assert.ok(lines[0].startsWith("error: invalid_function:") && lines[1].startsWith("- `nom`") && lines[2].startsWith("- `runtime`"));
  assert.equal(lines[3], "fix: Fix each line listed, then run: technas check.", "the last line says what to do");

  const defects = ["5 fonctions au plus par compte", "`entree` : `bot.mjs` n'exporte pas `handle`"];
  r = await run(["deploy", join(tmp, NAME), "--json"],
    { reply: () => ({ status: 422, body: { code: "invalid_function", message: "Function refused", defects } }) });
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.deepEqual(JSON.parse(r.err), { error: { code: "invalid_function", message: "Function refused", defects, fix: "Fix each line listed, then run: technas check." } });
});

test("unavailable says hosting is stopped and no longer speaks of a pilot", async () => {
  const r = await run(["list"], { reply: () => ({ status: 503, body: { code: "unavailable", message: "Functions are off" } }) });
  assert.ok(r.code === 1 && r.out === "" && r.err.startsWith("error: unavailable: Functions are off") && r.err.includes("write to Technas") && !r.err.includes("pilot"));
});

// ---- list, versions, rollback, remove, logs ------------------------------------------------------

test("deploy --note: sent with the version, shown on one line by versions, refused when too long", async () => {
  const root = join(tmp, "noted");
  await run(["init", root, "--name", NAME]);
  for (const argv of [["--note", "Fixes the price"], ["--note=Fixes the price"]]) {
    const r = await run(["deploy", root, ...argv]);
    assert.deepEqual([r.code, r.err, r.seen[0].body.note], [0, "", "Fixes the price"]);
  }
  let r = await run(["deploy", root, "--note", "x".repeat(501)]);
  assert.ok(r.code === 1 && r.err.includes("500 characters at most") && !r.seen.length, r.err);
  r = await run(["versions", NAME], { reply: () => ({ status: 200, body: { ...FUNCTION, versions: [{ ...FUNCTION.versions[0], note: "Fixes\n\tthe   price\n" }, FUNCTION.versions[1]] } }) });
  assert.deepEqual(r.out.trimEnd().split("\n"), ["v3  2026-12-11 14:40:00Z  abc123abc123  in service  Fixes the price", "v2  2026-11-30 00:53:20Z  def456"]);
  r = await run(["deploy", root, "--sekret=sk_live_x"]);
  assert.ok(r.code === 2 && r.err.includes("unknown option") && !r.err.includes("sk_live_x"), r.err);
});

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
  assert.deepEqual([r.code, r.err.trim()], [1, "error: not_found: No such function\nfix: See the names: technas list."]);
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

test("invoke with a message, a choice, a tool or JSON; exit 1 when the code failed, 2 on a wrong event", async () => {
  const answer = { ok: true, outcome: "ok", version: 3, ms: 41,
    response: { actions: [{ type: "texte", texte: "Commande 42 : en préparation." }] }, logs: "message 42\n" };
  const reply = () => ({ status: 200, body: answer });
  let r = await run(["invoke", NAME, "--message", "42"], { reply });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual([r.seen[0].method, r.seen[0].path], ["POST", `/v1/functions/${NAME}/invoke`]);
  assert.deepEqual(r.seen[0].body, { event: { type: "whatsapp.message", text: "42", from: "22890000000", name: "Test" } });
  // La réponse comme une conversation, puis l'état et le journal.
  assert.equal(r.out, "Test › 42\nBot › Commande 42 : en préparation.\nok · v3 · 41 ms\nlogs:\n  message 42\n");

  // Plus de JSON à la main : un outil et ses arguments, un choix, une mémoire, un autre numéro.
  r = await run(["invoke", NAME, "--tool", "etat_commande", "--arg", "numero=42", "--arg", "note=a=b"], { reply });
  assert.deepEqual(r.seen[0].body, { event: { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42", note: "a=b" }, from: "22890000000" } });
  r = await run(["invoke", NAME, "--tool", "ping", "--sender", "33612345678"], { reply });
  assert.deepEqual(r.seen[0].body, { event: { type: "connector.tool", outil: "ping", arguments: {}, from: "33612345678" } });
  r = await run(["invoke", NAME, "--choice", "oui"], { reply });
  assert.deepEqual(r.seen[0].body, { event: { type: "whatsapp.message", text: "", from: "22890000000", name: "Test", choice: "oui" } });
  r = await run(["invoke", NAME, "--message", "Oui", "--choice", "oui", "--state", '{"etape": 2}', "--sender", "22891111111", "--sender-name", "Awa"], { reply });
  assert.deepEqual(r.seen[0].body, { event: { type: "whatsapp.message", text: "Oui", from: "22891111111", name: "Awa", choice: "oui", state: { etape: 2 } } });

  // 0.7.0 : un appel et les reprises sur notre IA. Le serveur complète le reste (call, turn, reason…).
  const sent = async (...argv) => (await run(["invoke", NAME, ...argv], { reply })).seen[0].body.event;
  assert.deepEqual(await sent("--call-start"), { type: "call.start", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(await sent("--call-speech", "Où est ma commande ?", "--sender", "33612345678"), { type: "call.speech", text: "Où est ma commande ?", channel: "whatsapp", from: "33612345678" });
  assert.deepEqual(await sent("--call-end"), { type: "call.end", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(await sent("--call-end", "--reason", "silence", "--state", '{"etape": 2}'), { type: "call.end", reason: "silence", channel: "whatsapp", from: "22890000000", state: { etape: 2 } });
  assert.deepEqual(await sent("--before-reply", "horaires"), { type: "ai.before_reply", text: "horaires", from: "22890000000" });
  assert.deepEqual(await sent("--tool-call", "rembourser", "--arg", "montant=150", "--arg", "motif=retard", "--arg", "express=false", "--arg", "ref=007"),
    { type: "ai.tool_call", tool: "rembourser", arguments: { montant: 150, motif: "retard", express: false, ref: "007" }, from: "22890000000" });
  assert.deepEqual(await sent("--tool-call", "agenda__creer", "--message", "Un rendez-vous demain"),
    { type: "ai.tool_call", tool: "agenda__creer", arguments: {}, text: "Un rendez-vous demain", from: "22890000000" });
  assert.deepEqual(await sent("--after-reply", "Elle part demain.", "--message", "Où est ma commande ?"),
    { type: "ai.after_reply", text: "Où est ma commande ?", reply: "Elle part demain.", from: "22890000000" });
  assert.deepEqual(await sent("--after-reply", "Bonjour !"), { type: "ai.after_reply", reply: "Bonjour !", from: "22890000000" });
  assert.deepEqual(await sent("--unknown", "Vous livrez sur Mars ?"), { type: "ai.unknown", text: "Vous livrez sur Mars ?", from: "22890000000" });
  assert.deepEqual(await sent("--unknown", "Bonjour", "--reason", "no_credits"), { type: "ai.unknown", text: "Bonjour", reason: "no_credits", from: "22890000000" });
  const spoken = { ok: true, outcome: "ok", version: 3, ms: 12, response: { dire: "Votre commande part demain.", fin: "raccrocher" }, logs: "" };
  r = await run(["invoke", NAME, "--call-speech", "Où est ma commande ?"], { reply: () => ({ status: 200, body: spoken }) });
  assert.deepEqual([r.code, r.out], [0, "Caller › Où est ma commande ?\nBot (voice) › Votre commande part demain.\n      hangs up\nok · v3 · 12 ms\n"]);
  r = await run(["invoke", NAME, "--call-speech", "Où est ma commande ?", "--raw"], { reply: () => ({ status: 200, body: spoken }) });
  assert.deepEqual(JSON.parse(r.out), spoken.response);

  // Le JSON brut reste accepté.
  const event = { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "22890000000" };
  r = await run(["invoke", NAME, JSON.stringify(event), "--json"], { reply });
  assert.deepEqual(r.seen[0].body, { event });
  assert.deepEqual(JSON.parse(r.out).response, answer.response);

  const crash = { ok: false, outcome: "crash", version: 3, ms: 9, response: null, logs: "TypeError: x" };
  r = await run(["invoke", NAME, "--message", "42"], { reply: () => ({ status: 200, body: crash }) });
  assert.deepEqual([r.code, r.out], [1, "Test › 42\ncrash · v3 · 9 ms\nlogs:\n  TypeError: x\n"]);

  for (const argv of [["invoke", NAME], ["invoke", NAME, "{not json"], ["invoke", NAME, "[]"], ["invoke", NAME, "{}", "--message", "x"],
    ["invoke", NAME, "--message", "x", "--tool", "etat_commande"], ["invoke", NAME, "--message", "x", "--arg", "a=1"], ["invoke", NAME, "--tool", "t", "--arg", "sans_valeur"],
    ["invoke", NAME, "--tool", "t", "--state", "{}"], ["invoke", NAME, "--message", "x", "--state", "[1]"], ["invoke", NAME, "--message", "x", "--state", "{"],
    ["invoke", NAME, "--message", "x", "--sender", "+228 90"], ["invoke", NAME, "--tool"]]) {
    r = await run(argv);
    assert.deepEqual([r.code, r.out, r.seen.length], [2, "", 0], argv.join(" "));
    assert.ok(r.err.startsWith("error: usage:") && r.err.trimEnd().endsWith("fix: See the examples: technas invoke --help."), r.err);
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
  for (const command of ["upgrade", "guide", "init", "run", "chat", "check", "deploy", "list", "versions", "rollback", "secrets set", "secrets unset", "secrets list", "logs", "invoke", "remove"]) {
    assert.ok(help.includes(`  ${command}`), command);
  }
  assert.ok(help.split("\n").find((line) => line && !line.startsWith("usage:")).includes("technas guide"), "the first line after the usage names the guide");
});
