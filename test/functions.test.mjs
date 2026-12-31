// Le module functions : chaque méthode, son verbe, son chemin, son corps, l'archive, et ses erreurs.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";

import { createTechnas } from "../src/index.js";
import { EVENTS, TechnasError, afterReplyEvent, beforeReplyEvent, callEndEvent, callSpeechEvent, callStartEvent, createTechnasFunctions, messageEvent, pack, readManifest,
  toolCallEvent, toolEvent, unknownEvent } from "../src/functions.js";
import { aiWithFunctions, replyWithFunction } from "../src/whatsapp.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const BASE = "https://pay-api.technas.fr";
const NAME = "suivi_commande";
const MANIFEST = {
  nom: NAME, runtime: "node", entree: "bot.mjs", evenements: ["whatsapp.message", "connector.tool"],
  outils: [{ nom: "etat_commande", description: "L'état d'une commande.",
    parametres: { type: "object", properties: { numero: { type: "string" } } } }],
  delai_s: 3, memoire_mo: 128, reseau: ["api.exemple.com"], repli: "Un instant, je reviens vers vous.",
};
const FUNCTION = {
  name: NAME, runtime: "node", version: 3, events: ["whatsapp.message", "connector.tool"], tools: ["etat_commande"],
  timeout_s: 3, memory_mb: 128, fallback: "Un instant, je reviens vers vous.", updated_at: 1797000000,
  versions: [{ version: 3, digest: "abc123", created_at: 1797000000, active: true },
    { version: 2, digest: "def456", created_at: 1796000000, active: false }],
  secrets: ["CLE_API"], a_field_from_the_future: true,
};
const PARSED = {
  name: NAME, runtime: "node", version: 3, events: ["whatsapp.message", "connector.tool"], tools: ["etat_commande"],
  timeoutS: 3, memoryMb: 128, fallback: "Un instant, je reviens vers vous.", updatedAt: 1797000000,
  versions: [{ version: 3, digest: "abc123", createdAt: 1797000000, active: true, note: null },
    { version: 2, digest: "def456", createdAt: 1796000000, active: false, note: null }],
  secrets: ["CLE_API"], instructions: false, media: false,
};

// Un faux serveur qui note chaque requête et rend la réponse prévue.
export function server(reply = () => ({ status: 200, body: FUNCTION })) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { url: u.href, path: u.pathname, query: u.search, method: init.method, headers: init.headers,
      signal: init.signal, body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body, text } = reply(req);
    return new Response(text ?? JSON.stringify(body), { status });
  };
  return { seen, fetch };
}

const functions = (fetch) => createTechnasFunctions({ secret: SECRET, fetch });

function folder(manifest = MANIFEST, files = {}) {
  const root = mkdtempSync(join(tmpdir(), "technas-fn-"));
  test.after?.(() => rmSync(root, { recursive: true, force: true }));
  const all = { "technas.json": JSON.stringify(manifest), "bot.mjs": "export async function handle() { return { actions: [] }; }\n", ...files };
  for (const [relative, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

// Lit une archive zip : le répertoire central, puis chaque fichier décompressé.
export function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50);
    const packed = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    files[name] = inflateRawSync(buffer.subarray(start, start + packed)).toString("utf8");
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}

async function refused(promise, code, status = 0) {
  const error = await promise.then(() => assert.fail("should have thrown"), (e) => e);
  assert.ok(error instanceof TechnasError, String(error));
  assert.equal(error.code, code);
  assert.equal(error.status, status);
  return error;
}

// ---- deploy : le manifeste, l'archive, l'appel ---------------------------------------------------

test("deploy: PUT /v1/functions/{name} with the manifest as written and the zip in base64, 60 s to answer", async () => {
  const s = server();
  const root = folder(MANIFEST, { "lib/util.mjs": "export const X = 1;\n" });
  const fn = await functions(s.fetch).deploy(root);
  assert.deepEqual(fn, PARSED);
  assert.equal(s.seen.length, 1);
  const [req] = s.seen;
  assert.equal(req.method, "PUT");
  assert.equal(req.url, `${BASE}/v1/functions/${NAME}`);
  assert.equal(req.headers.Authorization, "Bearer pk_demo12345678");
  assert.equal(req.headers["Content-Type"], "application/json");
  assert.deepEqual(Object.keys(req.body).sort(), ["archive", "manifest"]);
  assert.deepEqual(req.body.manifest, MANIFEST);
  const files = unzip(Buffer.from(req.body.archive, "base64"));
  assert.deepEqual(Object.keys(files), ["bot.mjs", "lib/util.mjs", "technas.json"]);
  assert.equal(files["lib/util.mjs"], "export const X = 1;\n");
  assert.ok(req.signal instanceof AbortSignal, "deploy carries its own 60 s limit");
  await functions(s.fetch).get(NAME);
  assert.equal(s.seen[1].signal, undefined);
});

test("deploy: the note of a version is sent trimmed, and comes back on the version", async () => {
  const noted = { ...FUNCTION, versions: [{ ...FUNCTION.versions[0], note: "Fixes the price." }, FUNCTION.versions[1]] };
  const s = server(() => ({ status: 200, body: noted }));
  const root = folder();
  const fn = await functions(s.fetch).deploy(root, { note: "  Fixes the price. " });
  assert.equal(s.seen[0].body.note, "Fixes the price.");
  assert.deepEqual(fn.versions.map((v) => v.note), ["Fixes the price.", null]);
  // 500 characters, whatever their weight; a line break and a tab are text.
  const longest = `a\n\t${"😀".repeat(497)}`;
  await functions(s.fetch).deploy(root, { note: longest });
  assert.equal(s.seen[1].body.note, longest);
  for (const none of ["", " \n ", null, undefined]) {
    await functions(s.fetch).deploy(root, { note: none });
    assert.ok(!("note" in s.seen.at(-1).body), JSON.stringify(none));
  }
});

test("deploy: a wrong note is refused before the folder is even read", async () => {
  const s = server();
  for (const note of ["x".repeat(501), 5, true, ["a"], "a\u0000b", "a\rb", "a\u001bb"]) {
    const error = await refused(functions(s.fetch).deploy(join(tmpdir(), "no-such-folder"), { note }), "invalid_request");
    assert.ok(error.message.includes("note is a text of 500 characters at most: what this version changes"), error.message);
  }
  assert.deepEqual(s.seen, []);
});

test("the archive leaves out what must not leave, and keeps node_modules", async () => {
  const root = folder(MANIFEST, {
    ".git/config": "x", ".git/objects/ab/cd": "x", "__pycache__/bot.cpython-312.pyc": "x", "lib/__pycache__/u.pyc": "x",
    ".venv/lib/site.py": "x", "venv/bin/python": "x", ".env": "CLE=secret", ".env.local": "CLE=secret",
    "conf/.env.production": "CLE=secret", "old.pyc": "x", ".DS_Store": "x", "lib/.DS_Store": "x",
    "node_modules/left-pad/index.js": "module.exports = 1;\n", "lib/util.mjs": "export const X = 1;\n", "environment.mjs": "export const Y = 2;\n",
  });
  symlinkSync(join(root, ".env"), join(root, "link_to_env"));
  const archive = await pack(root);
  assert.deepEqual(Object.keys(unzip(archive)), ["bot.mjs", "environment.mjs", "lib/util.mjs", "node_modules/left-pad/index.js", "technas.json"]);
  // Ce que la commande range pour elle-même dans le dossier (mémoire locale, paquets installés) et la clé de npm ne partent pas non plus.
  const local = folder(MANIFEST, { ".technas/state.json": "{}", ".technas/deps/abc/node_modules/x/index.js": "x", ".npmrc": "//registry/:_authToken=CLE=secret" });
  assert.deepEqual(Object.keys(unzip(await pack(local))), ["bot.mjs", "technas.json"]);
  assert.ok(!archive.includes("CLE=secret"));
});

test("the same folder always gives the same archive", async () => {
  const root = folder();
  const first = await pack(root);
  utimesSync(join(root, "bot.mjs"), 1, 1);
  assert.ok(first.equals(await pack(root)));
});

const WRONG = [
  [{ nom: "Suivi-Commande" }, "`nom`"], [{ nom: "x" }, "`nom`"], [{ runtime: "ruby" }, "`runtime`"], [{ entree: "" }, "`entree`"],
  [{ entree: "../bot.mjs" }, "`entree`"], [{ entree: "absent.mjs" }, "absent.mjs is not in the folder"],
  [{ entree: "lib/bot.mjs" }, "at the root of the folder"], [{ entree: "bot.py" }, "ends with .mjs"],
  [{ outils: Array.from({ length: 9 }, (_, i) => ({ nom: `outil_${i}`, description: "Un outil de plus." })) }, "9 tools, 8 at most"],
  [{ outils: [{ nom: "etat", description: "court" }], evenements: ["whatsapp.message", "connector.tool"] }, "`outils[0].description`"],
  [{ evenements: ["whatsapp.message"] }, "add \"connector.tool\""], [{ delai_s: 0.5 }, "`delai_s`"], [{ delai_s: 31 }, "from 1 to 30"], [{ delai_s: 7 }, "a bot with tools has 6 seconds at most"], [{ repli: "x".repeat(301) }, "`repli`"],
  [{ repli: " " }, "`repli`"], [{ fuseau: "Lome" }, "`fuseau`"], [{ langue: "french" }, "`langue`"],
  [{ evenements: ["sms.message"] }, "`evenements`"], [{ evenements: [] }, "`evenements`"],
  [{ evenements: ["call.start"] }, "\"call.start\" needs \"call.speech\""], [{ evenements: ["whatsapp.message", "call.end"] }, "\"call.end\" needs \"call.speech\""],
  [{ outils: [], evenements: ["call.speech"], delai_s: 7 }, "answers calls or steps in around the AI has 6 seconds at most"],
  [{ outils: [], evenements: ["whatsapp.message", "ai.tool_call"], delai_s: 30 }, "6 seconds at most"],
  [{ consignes: "" }, "`consignes`"], [{ consignes: "x".repeat(2001) }, "1 to 2000 characters"], [{ consignes: ["Vouvoie"] }, "`consignes`"],
  [{ outils: [{ nom: "Etat", description: "x" }] }, "`outils[0].nom`"], [{ outils: [{ nom: "etat", description: "" }] }, "`outils[0].description`"],
  [{ outils: [{ nom: "etat", description: "x", parametres: [] }] }, "`outils[0].parametres`"],
  [{ delai_s: 7 }, "`delai_s`"], [{ delai_s: 0 }, "`delai_s`"], [{ memoire_mo: 256 }, "`memoire_mo`"],
  [{ reseau: ["https://api.exemple.com/v1"] }, "`reseau`"], [{ repli: 3 }, "`repli`"],
];
for (const [change, expected] of WRONG) {
  test(`a wrong manifest is refused before any call: ${JSON.stringify(change)}`, async () => {
    const s = server();
    const error = await refused(functions(s.fetch).deploy(folder({ ...MANIFEST, ...change })), "invalid_function");
    assert.ok(error.defects.some((d) => d.includes(expected)), error.defects.join(" | "));
    assert.equal(s.seen.length, 0);
  });
}

test("every defect of the manifest is listed at once; a short manifest leaves the defaults to the server", async () => {
  const error = await refused(readManifest(folder({ nom: "X", runtime: "php", delai_s: 60 })), "invalid_function");
  assert.equal(error.defects.length, 4);
  const s = server();
  const short = { nom: NAME, runtime: "node", entree: "bot.mjs" };
  await functions(s.fetch).deploy(folder(short));
  assert.deepEqual(s.seen[0].body.manifest, short);
});

test("a missing or unreadable manifest is refused before any call", async () => {
  const s = server();
  const root = mkdtempSync(join(tmpdir(), "technas-fn-"));
  for (const [name, content] of [["empty", null], ["broken", "{nom:"], ["list", "[]"]]) {
    mkdirSync(join(root, name));
    if (content !== null) writeFileSync(join(root, name, "technas.json"), content);
  }
  for (const [name, word] of [["empty", "missing"], ["broken", "not valid JSON"], ["list", "JSON object"], ["nowhere", "not a folder"]]) {
    const error = await refused(functions(s.fetch).deploy(join(root, name)), "invalid_function");
    assert.ok(error.defects[0].includes(word), error.defects[0]);
  }
  assert.equal(s.seen.length, 0);
  rmSync(root, { recursive: true, force: true });
});

test("more than 5,000 files, 50 MB unpacked or 10 MB zipped is refused before any call, and the heaviest are named", async () => {
  const s = server();
  const many = Object.fromEntries(Array.from({ length: 4999 }, (_, i) => [`node_modules/gros/f${i}.txt`, "x"]));   // 4 999 + 2 = 5 001
  let error = await refused(functions(s.fetch).deploy(folder(MANIFEST, many)), "invalid_function");
  assert.ok(error.defects[0].includes("5001 files, 5000 at most"), error.defects[0]);
  assert.ok(error.defects[0].includes("Heaviest: gros 0.0 MB, your own files"), error.defects[0]);
  delete many["node_modules/gros/f0.txt"];
  assert.equal(Object.keys(unzip(await pack(folder(MANIFEST, many)))).length, 5000);

  const heavy = folder(MANIFEST, { "node_modules/petit/index.js": "x" });
  mkdirSync(join(heavy, "node_modules/@lourd/modele"), { recursive: true });
  writeFileSync(join(heavy, "node_modules/@lourd/modele/poids.bin"), randomBytes(10 * 1024 * 1024 + 1));   // des octets au hasard ne se compriment pas
  error = await refused(functions(s.fetch).deploy(heavy), "invalid_function");
  assert.ok(error.defects[0].includes("the archive weighs 10.0 MB, 10.0 MB at most"), error.defects[0]);
  assert.ok(error.defects[0].includes("Heaviest: @lourd/modele 10.0 MB, your own files 0.0 MB, petit 0.0 MB"), error.defects[0]);

  const wide = folder();
  writeFileSync(join(wide, "zeros.bin"), Buffer.alloc(50 * 1024 * 1024 + 1));   // se comprime à rien, mais pèse une fois déplié
  error = await refused(functions(s.fetch).deploy(wide), "invalid_function");
  assert.ok(error.defects[0].includes("50.0 MB unpacked, 50.0 MB at most"), error.defects[0]);
  assert.equal(s.seen.length, 0);
});

test("a function refused by the server exposes its defects", async () => {
  const defects = ["`entree` : `bot.mjs` n'exporte pas `handle`", "5 fonctions au plus par compte"];
  const s = server(() => ({ status: 422, body: { code: "invalid_function", message: "Function refused", defects } }));
  const error = await refused(functions(s.fetch).deploy(folder()), "invalid_function", 422);
  assert.deepEqual(error.defects, defects);
  assert.equal(error.retryable, false);
});

// ---- Les autres appels ---------------------------------------------------------------------------

test("list and get", async () => {
  const s = server((req) => ({ status: 200, body: req.path === "/v1/functions" ? { functions: [FUNCTION, { name: "autre" }] } : FUNCTION }));
  const found = await functions(s.fetch).list();
  assert.deepEqual(found[0], PARSED);
  assert.deepEqual(found[1], { name: "autre", runtime: null, version: null, events: [], tools: [], timeoutS: null, memoryMb: null,
    fallback: null, updatedAt: null, versions: [], secrets: [], instructions: false, media: false });
  // `instructions` : le bot ajoute des consignes à notre IA. Le texte, lui, ne ressort jamais.
  const withRules = await functions(server(() => ({ status: 200, body: { ...FUNCTION, instructions: true, consignes: "Vouvoie toujours." } })).fetch).get(NAME);
  assert.deepEqual([withRules.instructions, "consignes" in withRules, JSON.stringify(withRules).includes("Vouvoie")], [true, false, false]);
  assert.deepEqual(await functions(s.fetch).get(NAME), PARSED);
  assert.deepEqual(s.seen.map((r) => [r.method, r.path, r.body]), [["GET", "/v1/functions", undefined], ["GET", `/v1/functions/${NAME}`, undefined]]);
});

test("rollback: without a version the previous one, with a version that one", async () => {
  const s = server(() => ({ status: 200, body: { ...FUNCTION, version: 2 } }));
  assert.equal((await functions(s.fetch).rollback(NAME)).version, 2);
  await functions(s.fetch).rollback(NAME, 2);
  assert.deepEqual(s.seen.map((r) => [r.method, r.path, r.body]),
    [["POST", `/v1/functions/${NAME}/rollback`, {}], ["POST", `/v1/functions/${NAME}/rollback`, { version: 2 }]]);
  await refused(functions(s.fetch).rollback(NAME, 0), "invalid_request");
  await refused(functions(s.fetch).rollback(NAME, "2"), "invalid_request");
  assert.equal(s.seen.length, 2);
});

test("remove", async () => {
  const s = server(() => ({ status: 200, body: { removed: true } }));
  assert.deepEqual(await functions(s.fetch).remove(NAME), { removed: true });
  assert.deepEqual([s.seen[0].method, s.seen[0].path, s.seen[0].body], ["DELETE", `/v1/functions/${NAME}`, undefined]);
});

test("secrets.put sets and removes; only names come back; wrong values are refused without being quoted", async () => {
  const s = server(() => ({ status: 200, body: { secrets: ["CLE_API"] } }));
  assert.deepEqual(await functions(s.fetch).secrets.put(NAME, { CLE_API: "sk_tres_secret", ANCIENNE: null }), ["CLE_API"]);
  assert.deepEqual([s.seen[0].method, s.seen[0].path], ["PUT", `/v1/functions/${NAME}/secrets`]);
  assert.deepEqual(s.seen[0].body, { values: { CLE_API: "sk_tres_secret", ANCIENNE: null } });
  for (const values of [{}, { CLE: 3 }, { "": "x" }, "CLE=x", null]) await refused(functions(s.fetch).secrets.put(NAME, values), "invalid_request");
  assert.equal(s.seen.length, 1);
});

test("logs", async () => {
  const line = { at: 1797000100, version: 3, event: "whatsapp.message", outcome: "timeout", ms: 3000, lines: "message 42\n" };
  const s = server(() => ({ status: 200, body: { logs: [line] } }));
  assert.deepEqual(await functions(s.fetch).logs(NAME), [line]);
  await functions(s.fetch).logs(NAME, { limit: 5 });
  assert.deepEqual(s.seen.map((r) => [r.method, r.path, r.query]),
    [["GET", `/v1/functions/${NAME}/logs`, "?limit=20"], ["GET", `/v1/functions/${NAME}/logs`, "?limit=5"]]);
  await refused(functions(s.fetch).logs(NAME, { limit: 0 }), "invalid_request");
  assert.equal(s.seen.length, 2);
});

test("invoke sends the event and reads the answer, even when the code fails", async () => {
  const response = { actions: [{ type: "texte", texte: "Commande 42 : en préparation." }] };
  let s = server(() => ({ status: 200, body: { ok: true, outcome: "ok", version: 3, ms: 41, response, logs: "message 42\n" } }));
  assert.deepEqual(await functions(s.fetch).invoke(NAME, messageEvent("42")),
    { ok: true, outcome: "ok", version: 3, ms: 41, response, logs: "message 42\n" });
  assert.deepEqual([s.seen[0].method, s.seen[0].path], ["POST", `/v1/functions/${NAME}/invoke`]);
  assert.deepEqual(s.seen[0].body, { event: { type: "whatsapp.message", text: "42", from: "22890000000", name: "Test" } });
  await refused(functions(s.fetch).invoke(NAME, { text: "no type" }), "invalid_request");
  assert.equal(s.seen.length, 1);
  s = server(() => ({ status: 200, body: { ok: false, outcome: "crash", version: 3, ms: 12, response: null, logs: "TypeError" } }));
  const run = await functions(s.fetch).invoke(NAME, { type: "connector.tool", outil: "etat_commande", arguments: {}, from: "228" });
  assert.deepEqual([run.ok, run.outcome, run.response, run.logs], [false, "crash", null, "TypeError"]);
});

test("a wrong name never reaches a URL", async () => {
  const s = server();
  const f = functions(s.fetch);
  for (const name of ["Suivi", "a", "suivi-commande", "../lines", "x".repeat(33), "", null, 42]) {
    for (const call of [() => f.get(name), () => f.rollback(name), () => f.remove(name), () => f.logs(name),
      () => f.invoke(name, messageEvent("x")), () => f.secrets.put(name, { A: "b" })]) {
      await refused(call(), "not_found");
    }
  }
  assert.equal(s.seen.length, 0);
});

test("the errors of the server keep their code; an answer that is not ours and a network failure are `unavailable`", async () => {
  for (const [status, code, retryable] of [[404, "not_found", false], [503, "unavailable", true], [422, "invalid_request", false],
    [429, "rate_limited", true], [401, "invalid_api_key", false]]) {
    const s = server(() => ({ status, body: { code, message: "No" } }));
    assert.equal((await refused(functions(s.fetch).get(NAME), code, status)).retryable, retryable);
  }
  const html = server(() => ({ status: 502, text: "<html>Bad gateway</html>" }));
  assert.equal((await refused(functions(html.fetch).list(), "unavailable", 502)).retryable, true);
  await refused(functions(async () => { throw new TypeError("fetch failed"); }).list(), "unavailable");
});

test("the secret: from TECHNAS_SECRET, shared with createTechnas, never quoted", async () => {
  const before = process.env.TECHNAS_SECRET;
  const s = server(() => ({ status: 200, body: { functions: [] } }));
  try {
    process.env.TECHNAS_SECRET = SECRET;
    const alone = createTechnasFunctions({ fetch: s.fetch });
    assert.deepEqual(await alone.list(), []);
    assert.equal(alone.testMode, true);
    process.env.TECHNAS_SECRET = "not-a-secret-value";
    const error = await refused(createTechnasFunctions({ fetch: s.fetch }).list(), "invalid_secret");
    assert.ok(!error.message.includes("not-a-secret-value"));
  } finally {
    before === undefined ? delete process.env.TECHNAS_SECRET : (process.env.TECHNAS_SECRET = before);
  }
  const t = createTechnas({ secret: SECRET, fetch: s.fetch });
  await t.functions.list();
  assert.equal(t.functions, t.functions, "created once");
  assert.deepEqual([...new Set(s.seen.map((r) => r.headers.Authorization))], ["Bearer pk_demo12345678"]);
});

test("messageEvent and toolEvent: the events of the wire, without writing them", () => {
  assert.deepEqual(messageEvent("42"), { type: "whatsapp.message", text: "42", from: "22890000000", name: "Test" });
  assert.deepEqual(messageEvent("Oui", { from: "33612345678", name: "Awa", choice: "oui", state: { etape: 2 } }),
    { type: "whatsapp.message", text: "Oui", from: "33612345678", name: "Awa", choice: "oui", state: { etape: 2 } });
  assert.deepEqual(toolEvent("etat_commande", { numero: "42" }), { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "22890000000" });
  assert.deepEqual(toolEvent("ping", undefined, { from: "228" }), { type: "connector.tool", outil: "ping", arguments: {}, from: "228" });
});

test("the events of a call and of the steps around the AI, without writing them; what is left out, Technas fills in", async () => {
  assert.deepEqual(EVENTS, ["whatsapp.message", "instagram.message", "messenger.message", "telegram.message", "technas_chat.message", "connector.tool", "call.start", "call.speech", "call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "call.stream_state", "call.end", "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown", "task.due", "task.callback", "whatsapp.status", "channel.connected", "account.changed", "schedule.run", "web.request"]);
  assert.deepEqual(callStartEvent(), { type: "call.start", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(callSpeechEvent("Bonjour"), { type: "call.speech", text: "Bonjour", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(callSpeechEvent("Bonjour", { turn: 3, elapsed: 42, from: "33612345678", state: { etape: 2 } }),
    { type: "call.speech", text: "Bonjour", turn: 3, elapsed: 42, channel: "whatsapp", from: "33612345678", state: { etape: 2 } });
  assert.deepEqual(callEndEvent(), { type: "call.end", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(callEndEvent({ reason: "silence", duration: 30, turns: 0, transcript: [{ who: "bot", text: "Bonjour" }] }),
    { type: "call.end", reason: "silence", duration: 30, turns: 0, transcript: [{ who: "bot", text: "Bonjour" }], channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(beforeReplyEvent("horaires"), { type: "ai.before_reply", text: "horaires", from: "22890000000" });
  assert.deepEqual(toolCallEvent("rembourser", { montant: 150 }, { text: "Remboursez-moi" }),
    { type: "ai.tool_call", tool: "rembourser", arguments: { montant: 150 }, text: "Remboursez-moi", from: "22890000000" });
  assert.deepEqual(toolCallEvent("agenda__creer"), { type: "ai.tool_call", tool: "agenda__creer", arguments: {}, from: "22890000000" });
  assert.deepEqual(afterReplyEvent("Elle part demain.", { question: "Où ?", tools: ["etat_commande"] }),
    { type: "ai.after_reply", text: "Où ?", reply: "Elle part demain.", tools: ["etat_commande"], from: "22890000000" });
  assert.deepEqual(unknownEvent("Mars ?", { reason: "off" }), { type: "ai.unknown", text: "Mars ?", reason: "off", from: "22890000000" });

  const answer = { ok: true, outcome: "ok", version: 3, ms: 9, response: { dire: "Oui.", fin: "raccrocher" }, logs: "" };
  const s = server(() => ({ status: 200, body: answer }));
  assert.deepEqual(await functions(s.fetch).invoke(NAME, callSpeechEvent("Au revoir")), answer);
  assert.deepEqual(s.seen[0].body, { event: { type: "call.speech", text: "Au revoir", channel: "whatsapp", from: "22890000000" } });
});

// ---- Les deux actions à poser dans un parcours ---------------------------------------------------

test("the two flow actions", () => {
  assert.deepEqual(replyWithFunction(NAME), { type: "ia", fonction: NAME });
  assert.deepEqual(aiWithFunctions(NAME, "stock"), { type: "ia", fonctions: [NAME, "stock"] });
  assert.deepEqual(aiWithFunctions([NAME]), { type: "ia", fonctions: [NAME] });
});
