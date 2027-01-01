// Ce qui se passe sur la machine du développeur : le manifeste lu dans l'objet Bot, l'archive et ce qu'elle
// embarque, `run`, `check`, `guide`, `init --more`, les paquets installés, le SDK dans le bot. Aucun appel réseau.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { EVENTS, MESSAGE_EVENTS, TechnasError, afterReplyEvent, beforeReplyEvent, callEndEvent, callSpeechEvent, callStartEvent, check, messageEvent, pack, readManifest, responseDefects,
  run, toolCallEvent, toolEvent, unknownEvent } from "../src/functions.js";
import { GUIDE, commandHelp, guideText } from "../src/guide.js";
import { installedGlobally, latestVersion, parseVersion } from "../src/update.js";
import { SECRET, technas, unzip } from "./helpers.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "technas-local-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
// Un sous-processus lancé depuis un essai ne doit pas se croire lui-même dans le lanceur d'essais.
const { NODE_TEST_CONTEXT, ...ENV } = process.env;

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

const BOT = `import { Bot, Reply, t } from "technas/bot";
const bot = new Bot("suivi_commande", { fallback: "Un instant.", timeout: 2 });
bot.onMessage((message, ctx) => {
  ctx.log("message", message.text, "de", message.sender);
  if (message.text === "boum") throw new RangeError("le code est tombé");
  if (message.text === "cle") return ctx.secret("CLE_API");
  if (message.text === "compte") { ctx.state.n = (ctx.state.n ?? 0) + 1; return "tour " + ctx.state.n; }
  if (message.text === "oublie") { ctx.clearState(); return "oublié"; }
  if (message.text === "heure") return ctx.timezone + " " + message.language + " " + (ctx.now().hour >= 0);
  return Reply.text("Commande " + message.text + " : en préparation.").choices("On vous livre ?", { oui: "Oui", non: "Non" });
});
bot.onChoice("oui", () => "C'est noté.");
bot.tool("etat_commande", { description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro"), colis: t.integer().default(1) } }, ({ numero, colis }) => ({ numero, colis, etat: "en préparation" }));
export const handle = bot.handle;
`;

const refused = async (promise, code) => {
  const error = await promise.then(() => assert.fail("should have thrown"), (e) => e);
  assert.ok(error instanceof TechnasError, String(error?.stack ?? error));
  assert.equal(error.code, code);
  return error;
};

// Ce que fait le lanceur de Technas, dans un dossier où le SDK n'est PAS installé : importer l'entrée, appeler handle.
const LAUNCHER = `
import { pathToFileURL } from "node:url";
const [entry, event, secrets] = process.argv.slice(2);
globalThis.fetch = async (url, init) => { console.log("FETCH " + url + " " + init.headers.Authorization); return new Response(JSON.stringify({ model: "technas-fast", choices: [{ message: { role: "assistant", content: "de l'IA" }, finish_reason: "stop" }] }), { status: 200 }); };
const ctx = { function: "suivi_commande", version: 1, secrets: JSON.parse(secrets ?? "{}"), deadline: Date.now() + 3000, log: (...parts) => console.log("LOG " + parts.join(" ")) };
Object.defineProperty(ctx, "secrets", { enumerable: false });
const loaded = await import(pathToFileURL(entry).href);
console.log("ANSWER " + JSON.stringify(await (loaded.handle ?? loaded.default)(JSON.parse(event), ctx)));
`;
function hosted(archive, event, secrets = {}) {
  const home = mkdtempSync(join(tmp, "hosted-"));
  for (const [name, data] of Object.entries(unzip(archive))) {
    mkdirSync(dirname(join(home, "code", name)), { recursive: true });
    writeFileSync(join(home, "code", name), data);
  }
  writeFileSync(join(home, "launcher.mjs"), LAUNCHER);
  const done = spawnSync(process.execPath, [join(home, "launcher.mjs"), join(home, "code", "bot.mjs"), JSON.stringify(event), JSON.stringify(secrets)],
    { cwd: home, env: ENV, encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  const lines = done.stdout.trim().split("\n");
  return { answer: JSON.parse(lines.find((l) => l.startsWith("ANSWER ")).slice(7)), lines };
}

// ---- Le manifeste vient de l'objet Bot ------------------------------------------------------------

test("readManifest: technas.json holds runtime and entree, the Bot object gives the rest, and the code wins", async () => {
  const root = folder({ "bot.mjs": BOT });
  const manifest = await readManifest(root);
  assert.deepEqual(manifest, { runtime: "node", entree: "bot.mjs", nom: "suivi_commande", evenements: ["whatsapp.message", "connector.tool"],
    outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro.", parametres: { type: "object",
      properties: { numero: { type: "string", description: "Le numéro" }, colis: { type: "integer", default: 1 } }, required: ["numero"] } }],
    delai_s: 2, fuseau: "Africa/Lome", langue: "fr", reseau: [], repli: "Un instant." });
  const both = folder({ "bot.mjs": BOT, "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs", nom: "ancien_nom", delai_s: 6, memoire_mo: 128 }) });
  const merged = await readManifest(both);
  assert.deepEqual([merged.nom, merged.delai_s, merged.memoire_mo], ["suivi_commande", 2, 128]);
});

test("a bot that cannot be read says why, and what to write", async () => {
  const cases = [
    [BOT.replace("export const handle = bot.handle;", ""), "builds a Bot but does not export its handle", "export const handle = bot.handle;"],
    [BOT.replace("L'état d'une commande, par son numéro.", "Court"), "could not be loaded: ToolError", "10 to 600 characters"],
    [BOT.replace('"suivi_commande"', '"Suivi"'), "could not be loaded: BotError", "name of a bot"],
    [`import "pas-installe";\n${BOT}`, "Cannot find package 'pas-installe'", "npm install"],
    [`${BOT}\nthrow new Error("au chargement");`, "could not be loaded: Error: au chargement"],
    [`${BOT}\nprocess.exit(3);`, "stopped before its Bot object could be read"],
    [BOT.replace("bot.onMessage(", "bot.onMessage(1); bot.onMessage("), "takes a function"],
  ];
  for (const [source, ...words] of cases) {
    const error = await refused(check(folder({ "bot.mjs": source })), "invalid_function");
    for (const word of words) assert.ok(error.defects[0].includes(word), `« ${word} » is not in: ${error.defects[0]}`);
  }
  const noName = await refused(check(folder({ "bot.mjs": "export async function handle() { return {}; }\n" })), "invalid_function");
  assert.ok(noName.defects[0].includes("`nom` is required") && noName.defects[0].includes("new Bot(name)"));
});

// ---- L'archive embarque le module, et fonctionne --------------------------------------------------

test("pack: a bot written with technas/bot carries the module, one file and a minimal package.json", async () => {
  const root = folder({ "bot.mjs": BOT, "lib/util.mjs": "export const X = 1;\n" });
  const files = unzip(await pack(root));
  assert.deepEqual(Object.keys(files), ["bot.mjs", "lib/util.mjs", "node_modules/technas/bot.mjs", "node_modules/technas/db.mjs", "node_modules/technas/files.mjs", "node_modules/technas/package.json", "technas.json"]);
  assert.ok(files["node_modules/technas/bot.mjs"].equals(readFileSync(join(REPO, "src/bot.mjs"))), "the very file of the SDK");
  const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  assert.deepEqual(JSON.parse(files["node_modules/technas/package.json"]), { name: "technas", version: pkg.version, type: "module", exports: { "./bot": "./bot.mjs", "./db": "./db.mjs", "./files": "./files.mjs" } });
  assert.ok((await pack(root)).equals(await pack(root)), "the same folder always gives the same archive");
});

test("the archive REALLY works: unzipped where no SDK is installed, the launcher gets its answers", async () => {
  const archive = await pack(folder({ "bot.mjs": BOT }));
  let r = hosted(archive, { type: "whatsapp.message", id: "wamid.1", text: "42", choice: null, from: "22890000000", name: "Awa", country: "TG",
    language: "fr", timezone: "Africa/Lome", now: 1797000000, state: {} });
  assert.deepEqual(r.answer, { actions: [{ type: "texte", texte: "Commande 42 : en préparation." },
    { type: "choix", texte: "On vous livre ?", options: [{ id: "oui", titre: "Oui" }, { id: "non", titre: "Non" }] }] });
  assert.ok(r.lines.includes("LOG message 42 de 22890000000"));
  assert.deepEqual(responseDefects("whatsapp.message", r.answer), []);
  r = hosted(archive, { type: "whatsapp.message", text: "Oui", choice: "oui", from: "22890000000", name: "Awa", state: {} });
  assert.deepEqual(r.answer, { actions: [{ type: "texte", texte: "C'est noté." }] });
  r = hosted(archive, { type: "whatsapp.message", text: "oublie", from: "22890000000", name: "Awa", state: { n: 2 } });
  assert.deepEqual(r.answer, { actions: [{ type: "texte", texte: "oublié" }], etat: null });
  r = hosted(archive, { type: "whatsapp.message", text: "compte", from: "22890000000", name: "Awa", state: { n: 2 } });
  assert.deepEqual(r.answer, { actions: [{ type: "texte", texte: "tour 3" }], etat: { n: 3 } });
  r = hosted(archive, { type: "whatsapp.message", text: "cle", from: "228", name: "Awa" }, { CLE_API: "sk_1" });
  assert.equal(r.answer.actions[0].texte, "sk_1");
  r = hosted(archive, { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42", colis: "2" }, from: "22890000000" });
  assert.deepEqual(r.answer, { contenu: { numero: "42", colis: 2, etat: "en préparation" } });
  assert.deepEqual(responseDefects("connector.tool", r.answer), []);
});

test("the embedded module is written LAST: a technas of the folder does not hide it", async () => {
  const root = folder({ "bot.mjs": BOT, "node_modules/technas/package.json": '{"name":"technas","version":"0.0.1"}', "node_modules/technas/src/index.js": "old",
    "node_modules/technas/bot.mjs": "throw new Error('an old module');", "node_modules/autre/index.js": "export default 1;\n" });
  const files = unzip(await pack(root));
  assert.deepEqual(Object.keys(files), ["bot.mjs", "node_modules/autre/index.js", "node_modules/technas/bot.mjs", "node_modules/technas/db.mjs", "node_modules/technas/files.mjs", "node_modules/technas/package.json", "technas.json"]);
  assert.ok(files["node_modules/technas/bot.mjs"].equals(readFileSync(join(REPO, "src/bot.mjs"))));
});

// ---- Compatibilité 0.5.0 --------------------------------------------------------------------------

test("a 0.5.0 bot (bare handle, complete technas.json) still checks, runs and deploys as before", async () => {
  const manifest = { nom: "ancien_bot", runtime: "node", entree: "bot.mjs", evenements: ["whatsapp.message", "connector.tool"],
    outils: [{ nom: "etat_commande", description: "Donne l'état d'une commande à partir de son numéro.",
      parametres: { type: "object", properties: { numero: { type: "string" } }, required: ["numero"] } }],
    delai_s: 3, memoire_mo: 128, reseau: [], repli: "Désolé, réessayez dans un instant." };
  const root = folder({ "technas.json": JSON.stringify(manifest), "bot.mjs": `export async function handle(event, ctx) {
  if (event.type === "whatsapp.message") { ctx.log("message", event.text); return { actions: [{ type: "texte", texte: "Commande " + event.text + " : en préparation." }] }; }
  if (event.type === "connector.tool") return { contenu: { numero: event.arguments.numero, etat: "en préparation", cle: ctx.secrets.CLE ?? null } };
  return { actions: [{ type: "humain" }] };
}
` });
  const found = await check(root);
  assert.deepEqual([found.bot, found.sdk, found.manifest, found.files], [false, false, manifest, ["bot.mjs", "technas.json"]]);
  let r = await technas(["deploy", root], { reply: () => ({ status: 200, body: { name: "ancien_bot", runtime: "node", version: 4 } }) });
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 1]);
  assert.deepEqual(r.seen[0].body.manifest, manifest);
  assert.deepEqual(Object.keys(unzip(Buffer.from(r.seen[0].body.archive, "base64"))), ["bot.mjs", "technas.json"]);
  r = await technas(["run", root, "--message", "42", "--json"]);
  assert.deepEqual([r.code, JSON.parse(r.out).response, JSON.parse(r.out).logs], [0, { actions: [{ type: "texte", texte: "Commande 42 : en préparation." }] }, "message 42\n"]);
  r = await technas(["run", root, "--tool", "etat_commande", "--arg", "numero=42", "--secret", "CLE=k", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response, { contenu: { numero: "42", etat: "en préparation", cle: "k" } });
  r = await technas(["check", root]);
  assert.ok(r.code === 0 && r.out.includes("a bare handle(event, ctx)"));
});

// ---- technas run ----------------------------------------------------------------------------------

test("run: a message, a tool, a choice, on this machine, without a key and without a call", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["run", root, "--message", "42"]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  assert.ok(r.out.startsWith("Test › 42\nBot › Commande 42 : en préparation.\nBot › On vous livre ?\n      [ Oui ]  [ Non ]\nok · local · ") && r.out.includes(" ms\nlogs:\n  message 42 de 22890000000"), r.out);
  r = await technas(["run", root, "--tool", "etat_commande", "--arg", "numero=42", "--arg", "colis=3", "--json"]);
  assert.deepEqual([JSON.parse(r.out).response, JSON.parse(r.out).version, JSON.parse(r.out).state], [{ contenu: { numero: "42", colis: 3, etat: "en préparation" } }, null, null]);
  r = await technas(["run", root, "--choice", "oui", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response.actions, [{ type: "texte", texte: "C'est noté." }]);
  r = await technas(["run", root, "--message", "heure", "--sender", "33612345678", "--json"]);
  assert.equal(JSON.parse(r.out).response.actions[0].texte, "Africa/Lome fr true");
  r = await technas(["run", root, "--tool", "etat_commande", "--json"]);
  assert.ok(r.code === 0 && JSON.parse(r.out).response.contenu.includes("`numero` is required"), "wrong arguments are told to the AI");

  const { ms, ...played } = await run(root, toolEvent("etat_commande", { numero: "7" }));
  assert.ok(Number.isInteger(ms) && ms >= 0, "a duration, whatever the machine");
  assert.deepEqual(played,
    { ok: true, outcome: "ok", version: null, response: { contenu: { numero: "7", colis: 1, etat: "en préparation" } }, logs: "", state: null });
  await refused(run(root, { text: "sans type" }), "invalid_request");
});

test("run keeps the memory of the conversation in .technas/state.json, per number", async () => {
  const root = folder({ "bot.mjs": BOT });
  const play = async (...argv) => JSON.parse((await technas(["run", root, ...argv, "--json"])).out);
  assert.deepEqual((await play("--message", "compte")).state, { n: 1 });
  assert.equal((await play("--message", "compte")).response.actions[0].texte, "tour 2");
  assert.equal((await play("--message", "compte", "--sender", "33612345678")).response.actions[0].texte, "tour 1", "another number, another memory");
  let said = await technas(["run", root, "--message", "compte", "--sender", "33600000000"]);
  assert.ok(said.out.trimEnd().endsWith(`memory kept in ${join(root, ".technas", "state.json")} for the next run (start over: --state '{}')`), said.out);
  said = await technas(["run", root, "--message", "oublie", "--sender", "33600000000"]);
  assert.ok(said.out.trimEnd().endsWith("memory of the conversation: forgotten"), said.out);
  said = await technas(["run", root, "--message", "oublie", "--sender", "33600000000"]);
  assert.ok(!said.out.includes("memory"), "nothing kept, nothing forgotten: nothing said");
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".technas/state.json"), "utf8")), { 22890000000: { n: 2 }, 33612345678: { n: 1 } });
  assert.equal(readFileSync(join(root, ".technas/.gitignore"), "utf8"), "*\n");
  assert.equal((await play("--message", "compte", "--state", '{"n": 40}')).response.actions[0].texte, "tour 41", "--state starts from this memory");
  assert.equal((await play("--message", "compte", "--state", "{}")).response.actions[0].texte, "tour 1", "'{}' forgets");
  assert.deepEqual((await play("--message", "oublie")).state, {});
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".technas/state.json"), "utf8")), { 33612345678: { n: 1 } });
  assert.ok(!Object.keys(unzip(await pack(root))).some((name) => name.startsWith(".technas")), "the memory never leaves in the archive");
  assert.deepEqual((await run(root, messageEvent("compte"), { remember: false })).state, { n: 1 });
  assert.ok(!("22890000000" in JSON.parse(readFileSync(join(root, ".technas/state.json"), "utf8"))));
});

test("run: a secret for this run, never printed; a missing one names the command", async () => {
  const root = folder({ "bot.mjs": BOT.replace('return ctx.secret("CLE_API");', 'ctx.log("la clé", ctx.secret("CLE_API")); return "clé lue " + ctx.secret("CLE_API").length;') });
  let r = await technas(["run", root, "--message", "cle", "--secret", "CLE_API=sk_tres_secret_9f3a"]);
  assert.ok(r.code === 0 && r.out.includes("clé lue 19") && r.out.includes("la clé ***"));
  assert.ok(!(r.out + r.err).includes("sk_tres_secret_9f3a"));
  r = await technas(["run", root, "--message", "cle"]);
  assert.equal(r.code, 1);
  assert.ok(r.out.startsWith("Test › cle\ncrash · local\n") && r.out.includes("MissingSecret") && r.out.includes("technas secrets set suivi_commande CLE_API"));
  r = await technas(["run", root, "--message", "cle", "--secret", "sk_tres_secret_9f3a"]);
  assert.ok(r.code === 2 && !(r.out + r.err).includes("sk_tres_secret_9f3a"));
});

test("run: a crash, an answer Technas would refuse and a run that is too slow exit 1 and say why", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["run", root, "--message", "boum"]);
  assert.equal(r.code, 1);
  assert.ok(r.out.startsWith("Test › boum\ncrash · local\n") && r.out.includes("RangeError: le code est tombé") && r.out.includes("message boum"));
  assert.ok(r.out.trimEnd().endsWith("fix: read the last line above, correct the code, run the same command again."));
  const bare = (body) => folder({ "technas.json": JSON.stringify({ nom: "nu", runtime: "node", entree: "bot.mjs", delai_s: 1 }), "bot.mjs": `export async function handle(event) { ${body} }\n` });
  r = await technas(["run", bare('return { actions: [{ type: "lien", texte: "Seul", bouton: "Ouvrir", url: "https://a.b" }] };'), "--message", "a", "--json"]);
  assert.deepEqual([r.code, JSON.parse(r.out).outcome], [1, "invalid_response"]);
  assert.ok(JSON.parse(r.out).logs.includes("at least one texte, media, humain or choix"));
  r = await technas(["run", bare('return { actions: [{ type: "texte", texte: "a" }], etat: "x" };'), "--message", "a", "--json"]);
  assert.ok(JSON.parse(r.out).logs.includes("`etat` is an object"));
  r = await technas(["run", bare("return 42;"), "--message", "a", "--json"]);
  assert.equal(JSON.parse(r.out).outcome, "invalid_response");
  r = await technas(["run", bare('await new Promise((r) => setTimeout(r, 1100)); return { actions: [{ type: "texte", texte: "tard" }] };'), "--message", "a", "--json"]);
  assert.deepEqual([r.code, JSON.parse(r.out).outcome, JSON.parse(r.out).ms >= 1000], [1, "timeout", true]);
  r = await technas(["run", bare("process.exit(0);"), "--message", "a", "--json"]);
  assert.deepEqual([JSON.parse(r.out).outcome, JSON.parse(r.out).logs.includes("stopped the process")], ["crash", true]);

  for (const argv of [["run", root], ["run", root, "--message", "a", "--tool", "etat_commande"], ["run", root, "{}"], ["run", root, "--arg", "a=1", "--message", "x"]]) {
    r = await technas(argv);
    assert.deepEqual([r.code, r.out], [2, ""], argv.join(" "));
  }
  r = await technas(["run", join(tmp, "nulle_part"), "--message", "a"]);
  assert.ok(r.code === 1 && r.err.includes("is not a folder"));
});

test("responseDefects: what Technas would refuse, as the hub checks it", () => {
  const fine = (response, type = "whatsapp.message") => assert.deepEqual(responseDefects(type, response), []);
  const wrong = (response, word, type = "whatsapp.message") => assert.ok(responseDefects(type, response)[0]?.includes(word), `${word}: ${responseDefects(type, response)}`);
  const text = { type: "texte", texte: "a" };
  fine({ actions: [text], etat: null });
  fine({ actions: [text, { type: "choix", texte: "Q ?", options: [{ id: "oui", titre: "Oui" }] }], etat: { a: 1 } });
  wrong(null, "object");
  wrong({ actions: [] }, "1 to 5");
  wrong({ actions: Array(6).fill(text) }, "1 to 5");
  wrong({ actions: [{ type: "sondage" }] }, "type among");
  wrong({ actions: [{ type: "texte", texte: "x".repeat(3501) }] }, "3500");
  wrong({ actions: [{ type: "humain" }] }, "humain");
  wrong({ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "oui", titre: "Oui" }] }, text] }, "LAST");
  wrong({ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "a", titre: "A" }, { id: "a", titre: "B" }] }] }, "choix");
  wrong({ actions: [text, ...Array(3).fill({ type: "lien", texte: "a", bouton: "b", url: "https://a.b" })] }, "2 links");
  wrong({ actions: [text], etat: { gros: "x".repeat(4100) } }, "4096");
  wrong({ actions: [text], gros: "x".repeat(65 * 1024) }, "64 KB");
  // 0.7.0 : un appel.
  fine({ dire: "Bonjour, je vous écoute." }, "call.start");
  fine({ dire: "x".repeat(400), etat: { a: 1 } }, "call.start");
  wrong({}, "`dire`", "call.start");
  wrong({ dire: "Ah" }, "3 to 400", "call.start");
  wrong({ dire: "x".repeat(401) }, "3 to 400", "call.start");
  wrong({ dire: "Bonjour.", fin: "raccrocher" }, "`dire` only", "call.start");
  wrong({ dire: "Bonjour.", actions: [text] }, "`dire` only", "call.start");
  fine({ dire: "Oui." }, "call.speech");
  fine({ dire: "x".repeat(600), fin: "raccrocher", actions: [text, text, { type: "lien", texte: "a", bouton: "b", url: "https://a.b" }], etat: null }, "call.speech");
  fine({ dire: "On vous rappelle.", fin: "humain", actions: [] }, "call.speech");
  wrong({ dire: "" }, "never silent", "call.speech");
  wrong({ actions: [text] }, "`dire`", "call.speech");
  wrong({ dire: "x".repeat(601) }, "1 to 600", "call.speech");
  wrong({ dire: "Oui.", fin: "transferer" }, "`fin`", "call.speech");
  wrong({ dire: "Oui.", actions: [text, text, text, text] }, "0 to 3", "call.speech");
  wrong({ dire: "Oui.", actions: [{ type: "humain", texte: "a" }] }, "type among texte, lien", "call.speech");
  wrong({ dire: "Oui.", actions: [{ type: "choix", texte: "Q ?", options: [{ id: "oui", titre: "Oui" }] }] }, "type among texte, lien", "call.speech");
  wrong({ dire: "Oui.", etat: [1] }, "`etat`", "call.speech");
  fine({}, "call.end");
  fine({ actions: [text], etat: { a: 1 } }, "call.end");
  wrong({ actions: [{ type: "humain", texte: "a" }] }, "type among texte, lien", "call.end");
  wrong({ actions: Array(4).fill(text) }, "0 to 3", "call.end");
  // 0.7.0 : les reprises sur notre IA.
  for (const type of ["ai.before_reply", "ai.after_reply", "ai.unknown"]) {
    fine({ passer: true }, type);
    fine({ passer: true, etat: { a: 1 } }, type);
    fine({ actions: [text, { type: "lien", texte: "a", bouton: "b", url: "https://a.b" }, { type: "humain", texte: "a" }], etat: null }, type);
    wrong({}, "`passer: true`", type);
    wrong({ passer: false }, "`passer: true`", type);
    wrong({ passer: true, actions: [text] }, "do not go together", type);
    wrong({ actions: [] }, "1 to 5", type);
    wrong({ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "oui", titre: "Oui" }] }] }, "type among texte, lien, media, humain", type);
  }
  fine({ decision: "permettre" }, "ai.tool_call");
  fine({ decision: "refuser", raison: "Une personne s'en charge.", etat: { a: 1 } }, "ai.tool_call");
  fine({ decision: "modifier", arguments: { montant: 50 } }, "ai.tool_call");
  wrong({}, "`decision`", "ai.tool_call");
  wrong({ decision: "allow" }, "`decision`", "ai.tool_call");
  wrong({ decision: "refuser" }, "`raison`", "ai.tool_call");
  wrong({ decision: "refuser", raison: "x".repeat(301) }, "300", "ai.tool_call");
  wrong({ decision: "modifier", arguments: [50] }, "`arguments`", "ai.tool_call");
  fine({ contenu: [1] }, "connector.tool");
  wrong({}, "`contenu`", "connector.tool");
  wrong({ contenu: "a", liens: [{ texte: "a", bouton: "b", url: "http://a.b" }] }, "`liens`", "connector.tool");
});

// ---- technas check --------------------------------------------------------------------------------

test("check: everything deploy checks, nothing sent, exit 0 or 1", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["check", root]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  for (const word of ["suivi_commande is ready to deploy. Nothing was sent.", "  runtime   node (bot.mjs)", "  events    whatsapp.message, connector.tool",
    "  tools     etat_commande(numero, colis)", "  timeout   2 s", "  network   no host named", "  clock     Africa/Lome, language fr", "  fallback  Un instant.",
    "  sdk       technas/bot only", "  archive   6 files, ", " of 10.0 MB", `Next: technas deploy ${root}`]) assert.ok(r.out.includes(word), word);
  r = await technas(["check", root, "--json"]);
  const data = JSON.parse(r.out);
  assert.deepEqual([data.ok, data.bot, data.sdk, data.manifest.nom, data.files.length, data.bytes > 1000, data.archive, data.warnings],
    [true, true, false, "suivi_commande", 6, true, { bytes: data.bytes, files: 6 }, []]);

  const broken = folder({ "bot.mjs": BOT.replace("export const handle = bot.handle;", "") });
  r = await technas(["check", broken]);
  assert.deepEqual([r.code, r.out, r.seen.length], [1, "", 0]);
  assert.ok(r.err.startsWith("error: invalid_function:") && r.err.includes("- bot.mjs builds a Bot but does not export its handle")
    && r.err.trimEnd().endsWith("fix: Fix each line listed, then run: technas check."));
  r = await technas(["check", broken, "--json"]);
  assert.equal(JSON.parse(r.err).error.code, "invalid_function");
  assert.equal(JSON.parse(r.err).error.defects.length, 1);
  r = await technas(["deploy", broken]);
  assert.deepEqual([r.code, r.seen.length], [1, 0], "deploy sends nothing either");
});

// ---- technas guide, et l'aide ---------------------------------------------------------------------

test("guide --json: the same shape as the guide of the python command", async () => {
  const r = await technas(["guide", "--json"]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  const guide = JSON.parse(r.out);
  assert.deepEqual(guide, JSON.parse(JSON.stringify(GUIDE)));
  // Les clés du guide python, dans son ordre ; `update` s'y ajoute.
  assert.deepEqual(Object.keys(guide), ["version", "summary", "steps", "example", "commands", "exit_codes", "classes", "exceptions", "tool_parameters", "flow",
    "calls", "ai_hooks", "media", "handoffs", "web", "server", "limits", "errors", "outcomes", "wire", "mcp", "update"]);
  assert.equal(guide.version, JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version);
  assert.equal(guide.steps.length, 13);
  for (const step of guide.steps) assert.deepEqual(Object.keys(step), ["do", "command"]);
  assert.deepEqual(guide.commands.map((c) => c.name), ["guide", "init", "run", "chat", "check", "menus record", "deploy", "list", "versions", "promote", "tracks", "rollback", "secrets set", "secrets unset",
    "secrets list", "settings set", "settings unset", "settings list", "channels connect", "channels disconnect", "channels list", "profile get", "profile delete", "profile export", "profile erase", "logs", "handoffs", "phone", "handback", "invoke", "remove", "login", "logout", "upgrade", "mcp"]);
  for (const command of guide.commands) {
    assert.deepEqual(Object.keys(command), ["name", "summary", "usage", "arguments", "options", "examples", "needs_secret"]);
    assert.ok(command.usage.startsWith(`technas ${command.name} [-h] [--json] [--no-color]`) && command.summary && command.examples.length >= 1, command.name);
    for (const example of command.examples) assert.ok(example.includes(`technas ${command.name}`), example);
    for (const option of command.options) assert.ok(Array.isArray(option.flags) && option.help && typeof option.takes_value === "boolean" && typeof option.repeatable === "boolean");
    for (const argument of command.arguments) assert.deepEqual(Object.keys(argument), ["name", "help", "required"]);
    assert.equal(command.needs_secret, !["guide", "init", "run", "chat", "check", "login", "logout", "upgrade", "mcp"].includes(command.name), command.name);
  }
  const run = guide.commands.find((c) => c.name === "run");
  const events = ["--call-start", "--call-speech", "--call-keys", "--keys-end", "--call-video", "--video-at", "--call-camera", "--camera-at", "--call-microphone", "--microphone-at", "--call-interrupted", "--interrupted-at", "--call-stream-state", "--can-show", "--call-end", "--before-reply", "--tool-call", "--after-reply", "--unknown", "--reason", "--due", "--callback", "--expired", "--attempt", "--key", "--status", "--channel-connected", "--schedule", "--channel"];
  // 0.66.0: the live stream of a call is served on this machine, so `run` alone takes it.
  const streams = ["--call-stream", "--stream-audio", "--stream-video", "--stream-seconds", "--stream-port"];
  // 0.11.0 : une requête d'appli web, jouée une fois ; `run` sait aussi la servir (--web, --port).
  const requests = ["--get", "--post", "--put", "--patch", "--delete", "--data", "--origin"];
  assert.deepEqual(run.options.map((o) => o.flags[0]), ["--json", "--no-color", "--message", "--choice", "--media", "--reply-to", "--location", "--state", "--tool", "--arg", "--sender", "--sender-name", ...events.flatMap((flag) => (flag === "--can-show" ? [flag, ...streams] : [flag])), "--secret", "--setting", "--profile", "--raw", "--web", "--port", ...requests]);
  const invoke = guide.commands.find((c) => c.name === "invoke");
  assert.deepEqual(invoke.options.map((o) => o.flags[0]), ["--json", "--no-color", "--message", "--choice", "--media", "--reply-to", "--location", "--state", "--tool", "--arg", "--sender", "--sender-name", ...events.filter((flag) => flag !== "--channel-connected"), "--track", "--raw", ...requests]);
  assert.deepEqual(run.options.filter((o) => !o.takes_value).map((o) => o.flags[0]), ["--json", "--no-color", "--call-start", "--call-interrupted", "--can-show", "--call-stream", "--call-end", "--expired", "--raw", "--web"]);
  for (const flag of events.filter((one) => one !== "--keys-end" && one !== "--reason" && one !== "--attempt" && one !== "--key" && one !== "--expired")) for (const c of [run, invoke]) {
    if ((flag !== "--channel" && flag !== "--channel-connected") || c === run) assert.ok(c.examples.some((e) => e.includes(flag)), `${c.name} shows ${flag}`);
  }
  assert.deepEqual(run.options.filter((o) => o.repeatable).map((o) => o.flags[0]), ["--arg", "--secret", "--setting"]);
  assert.deepEqual(guide.commands.find((c) => c.name === "init").options.find((o) => o.flags[0] === "--runtime").choices, ["node", "python"]);
  assert.deepEqual(Object.keys(guide.exit_codes), ["0", "1", "2"]);
  assert.deepEqual(guide.classes.map((c) => c.name), ["Bot", "Setting", "Settings", "Team", "Duration", "Notify", "Timezone", "Language", "Channel", "Calls", "CallStreamState", "CallStreamEnd", "KeysEnd", "KeySound", "Keypad", "Persona", "Warmth", "Preload", "MediaKind", "MediaRefused", "Message", "Media", "Location", "Quoted", "Receiver", "Context", "Proofs", "Reply", "Card", "Attachment", "Choice", "Link", "ToolResult", "Say", "CallUsage", "CallStart", "CallStream", "CallStreamLink", "CallStreamChange", "CallTurn", "CallKeys", "CallVideo", "CallCamera", "CallMicrophone", "CallInterrupted", "Show", "CallEnd",
    "ToolCall", "AiReply", "MessageResult", "Later", "Due", "Blocked", "DueResult", "Callback", "CallbackResult", "CallbackTurn",
    "Schedule", "TimeOfDay", "Weekday", "ScheduledRun", "Send", "ScheduleResult", "Spoken", "Watched", "AfterCall", "Hooked", "Guarded", "Param", "LocalTime"]);
  const members = (name) => guide.classes.find((c) => c.name === name).members.map((m) => m.name);
  for (const method of ["onCallStart", "onCallSpeech", "onCallEnd", "beforeReply", "onToolCall", "afterReply", "onUnknown", "instructions", "testCallStart", "testCallSpeech",
    "testCallEnd", "testBeforeReply", "testToolCall", "testAfterReply", "testUnknown"]) assert.ok(members("Bot").includes(method), method);
  assert.ok(members("Message").includes("reason"));
  assert.deepEqual(members("Say").filter((m) => ["text", "link", "hangup", "handoff", "toWire"].includes(m)), ["text", "link", "hangup", "handoff", "toWire"]);
  assert.deepEqual(members("ToolCall"), ["tool", "arguments", "text", "sender", "allow", "deny", "replace"]);
  assert.deepEqual(members("AiReply"), ["text", "question", "tools", "sender"]);
  assert.deepEqual([members("Spoken"), members("AfterCall"), members("Hooked"), members("Guarded")],
    [["say", "state", "profile", "later", "callbacks", "cancelled", "cancelledAll", "closesStream"], ["reply", "passed", "state", "profile"], ["reply", "passed", "state", "profile"], ["decision", "reason", "arguments", "passed", "state", "profile"]]);
  for (const cls of guide.classes) {
    assert.deepEqual(Object.keys(cls), ["name", "summary", "constructor", "members"]);
    for (const m of cls.members) assert.ok(["attribute", "method"].includes(m.kind) && m.name && m.signature && typeof m.summary === "string", `${cls.name}.${m.name}`);
  }
  assert.deepEqual(guide.exceptions.map((e) => e.name), ["BotError", "ReplyError", "ToolError", "StateError", "ProfileError", "ProofError", "DatabaseError", "CreditsError", "FileError", "SettingError", "MissingSecret", "MediaError"]);
  assert.deepEqual(Object.keys(guide.tool_parameters), ["types", "rule"]);
  assert.deepEqual(guide.flow.map((way) => [Object.keys(way), way.action]), [[["want", "node", "action", "note"], { type: "ia", fonction: "suivi_commande" }],
    [["want", "node", "action", "note"], { type: "ia", fonctions: ["suivi_commande"] }]]);
  assert.deepEqual(Object.keys(guide.server), ["python", "node", "architecture", "memory_mb", "clock", "packages", "module", "sdk", "payment"]);
  assert.deepEqual([guide.server.python, guide.server.node, guide.server.memory_mb], ["3.13", "22", 128]);
  assert.deepEqual(guide.limits.map((l) => l.name), ["archive", "archive_unzipped", "archive_files", "functions", "versions", "timeout", "timeout_with_tools", "memory",
    "answer", "actions", "text", "links", "button", "choices", "state", "profile", "tools", "fallback", "network", "network_sent", "secrets", "settings", "calls", "not_from_code",
    "call_say", "call_greeting", "call_messages", "call_functions", "call_tools", "call_tool_calls", "call_keys", "call_keys_silence", "call_video_every", "call_stream_fps", "call_stream_send_audio", "call_stream_send_image", "call_silence_wait",
    "later_delay", "later_data", "later_per_reply", "later_chain", "later_chain_time", "later_interval", "later_per_person", "later_per_account",
    "schedules", "schedule_gap", "schedule_sends", "schedule_late",
    "callback_expires", "callback_data", "callback_body", "callback_per_reply", "callback_per_person", "callback_per_account", "key", "cancel_keys", "hook_timeout", "hook_reply", "deny_reason", "instructions",
    "media_sent", "media_caption", "media_received", "handoff_silence", "handoff_emails", "web_request", "quote"]);
  assert.deepEqual(["media_sent", "media_caption", "media_received", "quote"].map((name) => guide.limits.find((l) => l.name === name).value), [3, 1000, 16, 200]);
  for (const limit of guide.limits) assert.deepEqual(Object.keys(limit), ["name", "value", "unit", "text"]);
  const value = (name) => guide.limits.find((l) => l.name === name).value;
  assert.deepEqual([value("archive"), value("archive_unzipped"), value("archive_files"), value("timeout"), value("timeout_with_tools"), value("state"), value("answer")],
    [10, 50, 5000, [1, 30], 6, 4096, 64]);
  assert.deepEqual([value("call_say"), value("call_greeting"), value("call_messages"), value("call_functions"), value("hook_timeout"), value("hook_reply"), value("deny_reason"),
    value("instructions")], [600, [3, 400], 3, 1, 6, 5, 300, 2000]);

  // Les appels et les reprises : ce qu'on écrit, ce qui se passe quand le code tombe, et ce qui n'existe pas encore.
  // 0.13.0 : revenir plus tard (ctx.later, bot.onDue) a la même forme, rangé sous media pour garder les clés du guide python.
  for (const part of [guide.calls, guide.ai_hooks, guide.media, guide.media.later, guide.media.callback, guide.media.schedule]) {
    assert.deepEqual(Object.keys(part).filter((k) => k !== "rules" && k !== "modes" && k !== "stream" && k !== "show" && k !== "canvas" && k !== "later" && k !== "callback" && k !== "schedule"), ["summary", "honest", "example", "handlers", "fallbacks"]);
    for (const handler of part.handlers) assert.deepEqual(Object.keys(handler), ["method", "receives", "returns", "try"]);
    for (const fallback of part.fallbacks) assert.deepEqual(Object.keys(fallback), ["when", "then"]);
    assert.equal(part.fallbacks.length, 4);
    assert.ok(part.example.includes("technas/bot") && part.example.includes("export const handle = bot.handle;") && !part.example.includes('"dire"') && !part.example.includes("passer"));
  }
  assert.deepEqual(guide.calls.handlers.map((h) => h.method), ["onCallStart", "onCallSpeech", "onCallKeys", "onCallVideo", "onCallCamera", "onCallMicrophone", "onCallInterrupted", "onCallStream", "onCallEnd"]);
  assert.deepEqual(guide.ai_hooks.handlers.map((h) => h.method), ["beforeReply", "onToolCall", "afterReply", "onUnknown", "instructions"]);
  const honest = guide.calls.honest.join(" ");
  for (const word of ["opened account by account by Technas", "The voice is a model", "may rephrase", "not transferred to a phone", "onCallEnd receives it with the reason \"silence\""]) {
    assert.ok(honest.includes(word), word);
  }
  const rules = guide.ai_hooks.honest.join(" ");
  for (const word of ["ADDS your instructions after the rules of Technas", "never replaces them", "are not shown and cannot be changed", "60 a minute, 2,000 a day", "No choices"]) {
    assert.ok(rules.includes(word), word);
  }
  const fallbacks = [...guide.calls.fallbacks, ...guide.ai_hooks.fallbacks].map((f) => `${f.when}: ${f.then}`).join(" | ");
  for (const word of ["the greeting of Technas", "the fallback of the bot and the call goes on", "twice in a row", "hangs up", "the call is already over", "the AI answers",
    "leaves as it is", "the handoff of Technas is sent", "the tool is NOT called"]) assert.ok(fallbacks.includes(word), word);
  assert.deepEqual(guide.errors.map((e) => e.code), ["usage", "invalid_secret", "invalid_code", "invalid_function", "runtime_missing", "not_found", "tracks_closed", "unavailable", "invalid_request",
    "rate_limited", "io", "upgrade_failed"]);
  for (const error of guide.errors) assert.deepEqual(Object.keys(error), ["code", "where", "meaning", "fix"]);
  assert.deepEqual(guide.outcomes.map((o) => o.outcome), ["ok", "crash", "timeout", "memory", "invalid_response", "suspended", "unavailable"]);
  assert.deepEqual(Object.keys(guide.wire), ["note", "technas.json", "manifest", "manifest_rules", "profile", "events", "web_manifest", "ctx"]);
  assert.deepEqual(guide.wire.events.map((exchange) => exchange.event.type), EVENTS);
  // Chaque exemple du fil est une réponse que Technas accepterait.
  for (const { event, answer } of guide.wire.events.slice(2)) assert.deepEqual(responseDefects(event.type, answer), [], event.type);
  assert.equal(guide.wire.manifest.consignes, "…");
  assert.ok(guide.wire.events[0].rules.includes("an object replaces the memory, null erases it, absent leaves it"));
  assert.deepEqual(Object.keys(guide.mcp), ["command", "config", "note"]);
  assert.ok(guide.mcp.note.includes("No MCP tool sets a secret") && !guide.mcp.note.includes("python"));
  const where = Object.values(guide.server).join(" ");
  for (const word of [".technas/deps", "sdk: true", "same quotas, same credits", "30 seconds at most (6 with tools)", "--no-key", "npm install --omit=dev"]) assert.ok(where.includes(word), word);
});

test("guide: the text names every class, command, limit and error, and reads without a network", async () => {
  const r = await technas(["guide"], { errTty: true });
  assert.deepEqual([r.code, r.out, r.err, r.seen.length], [0, `${guideText()}\n`, "", 0]);
  for (const word of ["1. FROM THE EMPTY FOLDER TO THE ROLLBACK", "technas init suivi_commande", "bot.onMessage(", "bot.onChoice(", "bot.tool(", "export const handle = bot.handle;",
    "Reply.choices(", ".state: object", ".now()", ".secret(name)", ".technas", "t.enum(", "ToolResult", "MissingSecret", "technas rollback", "technas secrets set", "--no-key",
    "--no-cache", "technas upgrade", "TECHNAS_NO_UPDATE_CHECK", "invalid_function", " Do: ", "13. THE WIRE FORMAT", "\"etat\"", "Node 22 or Python 3.13",
    "5. VOICE CALLS", "6. AROUND THE TECHNAS AI", "bot.onCallStart(", "bot.onCallSpeech(", "bot.onCallEnd(", "new Say(", ".hangup()", ".handoff()", "bot.beforeReply(",
    "bot.onToolCall(", "call.deny(", "call.replace(", "bot.afterReply(", "bot.onUnknown(", "bot.instructions(", "--call-speech", "--tool-call", "--after-reply", "--unknown",
    "opened account by account by Technas", "The voice is a model", "not transferred to a phone", "the reason \"silence\"", "ADDS your instructions",
    "the tool is NOT called", "\"dire\"", "\"passer\"", "\"decision\"", "testCallSpeech", "testToolCall",
    // 0.8.0 : les fichiers, la citation, la position, le canal.
    "7. FILES, QUOTES, PLACES AND CHANNELS", "bot.onMedia(", "media.download()", ".quote(message)", "Reply.image(", ".document(", "Reply.audio(", "Reply.video(", "message.location",
    "message.replyTo", "message.channel", "Channel.WHATSAPP", "MediaKind.IMAGE", "MediaRefused.TOO_LARGE", "{ media: true }", "testMedia(", "--media", "--reply-to", "--location",
    "/media FILE", "kept 24 hours", "lives 15 minutes", "16 MB", "[image photo.jpg · 120.4 KB]", "[location 6.13, 1.22]", "replying to <id>", "MediaError", "media_expired",
    "\"citer\"", "\"genre\"", "\"medias\"", "\"reply_to\"", "put it online first"]) assert.ok(r.out.includes(word), word);
  // Le format du fil n'apparaît que dans sa section : avant elle, le guide ne montre que des objets.
  const objects = r.out.slice(0, r.out.indexOf("13. THE WIRE FORMAT"));
  for (const word of ['"dire"', '"passer"', '"decision"', '"fin"', '"raison"', '"citer"', '"genre"', '"legende"', '"medias"']) assert.ok(!objects.replace(/toWire\(\)\n.*\n?.*/g, "").includes(word), `${word} before the wire format`);
  const long = r.out.split("\n").filter((l) => l.length > 120 && !/^(Receives|Answers|technas\.json): |^The manifest sent | {4}\{"mcpServers"/.test(l));
  assert.deepEqual(long, []);
  assert.deepEqual(["AWS", "Lambda", "Amazon", "\u2014"].filter((w) => r.out.includes(w)), []);
});

test("each command has its own --help, with examples", async () => {
  for (const { name, examples } of GUIDE.commands) {
    const r = await technas([...name.split(" "), "--help"]);
    assert.deepEqual([r.code, r.err, r.out], [0, "", commandHelp(name)], name);
    assert.ok(r.out.startsWith(`usage: technas ${name}`) && r.out.includes("examples:") && r.out.includes(examples[0]), name);
  }
  assert.ok((await technas(["run", "--help"])).out.includes("--secret") && (await technas(["deploy", "-h"])).out.includes("--no-key"));
  let r = await technas(["--help"]);
  assert.ok(r.out.includes("New here? Run: technas guide") && r.out.indexOf("technas guide") < r.out.indexOf("commands") + 400);
  r = await technas(["frobnicate"]);
  assert.deepEqual([r.code, r.err.trimEnd().split("\n").at(-1)], [2, "fix: See: technas --help, or technas guide."]);
});

// ---- Une version plus récente : l'avis, et `technas upgrade` --------------------------------------

test("versions: only vX.Y.Z tags count, compared as numbers", async () => {
  assert.deepEqual([parseVersion("v0.6.1"), parseVersion("0.10.0"), parseVersion("v1.0.0-rc1"), parseVersion("nightly"), parseVersion(7)], [[0, 6, 1], [0, 10, 0], null, null, null]);
  const fetch = async () => new Response(JSON.stringify([{ name: "v0.9.0" }, { name: "v0.10.0" }, { name: "0.99.0" }, { name: "v2.0.0-beta" }, {}, null]), { status: 200 });
  assert.equal(await latestVersion({ fetch }), "0.10.0", "0.10 is after 0.9; a tag without v, or a pre-release, is not a version");
  assert.equal(await latestVersion({ fetch: async () => new Response("[]", { status: 200 }) }), null);
  assert.equal(await latestVersion({ fetch: async () => { throw new Error("down"); } }), null);
  assert.equal(await installedGlobally(REPO), false, "run from the package itself: not a global install");
});

const HERE = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version;
const [MAJOR, MINOR, PATCH] = HERE.split(".").map(Number);
const NEXT = `${MAJOR}.${MINOR}.${PATCH + 1}`;
// Les étiquettes du dépôt, comme GitHub les rend : la plus grande `vX.Y.Z` est la dernière version.
function tags(names, seen = []) {
  return async (url, init) => {
    seen.push({ url: String(url), headers: init.headers, hasBody: "body" in init, signal: init.signal });
    return new Response(JSON.stringify(names.map((name) => ({ name, commit: { sha: "abc" } }))), { status: 200 });
  };
}

test("the notice: after the command, on stderr, once a day, and nothing about the developer is sent", async () => {
  const home = mkdtempSync(join(tmp, "home-"));
  const env = { HOME: home };
  const seen = [];
  const fetch = tags(["v0.1.0", `v${NEXT}`, "v0.0.9", "nightly", `v${MAJOR}.${MINOR}.${PATCH + 1}-rc1`, HERE], seen);
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["check", root], { env, io: { fetch }, errTty: true });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes("is ready to deploy"), "the command first");
  assert.equal(r.err, `\ntechnas ${NEXT} is available (you have ${HERE}).\nUpdate: technas upgrade\n`);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "https://api.github.com/repos/Technas-Organization/technas-node/tags");
  assert.deepEqual([seen[0].headers, seen[0].hasBody, seen[0].signal instanceof AbortSignal], [{ "User-Agent": "technas-cli", Accept: "application/vnd.github+json" }, false, true]);
  const cache = JSON.parse(readFileSync(join(home, ".technas/update-node.json"), "utf8"));
  assert.deepEqual([Object.keys(cache), cache.latest, Math.abs(cache.checked_at - Date.now() / 1000) < 60], [["checked_at", "latest"], NEXT, true]);

  r = await technas(["check", root], { env, io: { fetch }, errTty: true });
  assert.deepEqual([r.err, seen.length], ["", 1], "at most one look a day");
  writeFileSync(join(home, ".technas/update-node.json"), JSON.stringify({ checked_at: Math.floor(Date.now() / 1000) - 25 * 3600, latest: HERE }));
  r = await technas(["list"], { env, io: { fetch }, errTty: true, reply: () => ({ status: 200, body: { functions: [] } }) });
  assert.ok(r.err.includes(`technas ${NEXT} is available`) && seen.length === 2, "a day later, it looks again");
});

test("the notice stays silent: --json, no terminal, guide, upgrade, TECHNAS_NO_UPDATE_CHECK, CI, nothing newer, no network", async () => {
  const root = folder({ "bot.mjs": BOT });
  const fresh = () => ({ HOME: mkdtempSync(join(tmp, "home-")) });
  const seen = [];
  const fetch = tags([`v${NEXT}`], seen);
  const quiet = async (argv, options) => {
    const r = await technas(argv, { io: { fetch }, errTty: true, env: fresh(), ...options });
    assert.ok(!r.err.includes("is available"), argv.join(" "));
    return r;
  };
  await quiet(["check", root, "--json"]);
  await quiet(["check", root], { errTty: false });
  await quiet(["guide"]);
  await quiet(["check", root], { env: { ...fresh(), TECHNAS_NO_UPDATE_CHECK: "1" } });
  await quiet(["check", root], { env: { ...fresh(), CI: "true" } });
  await quiet(["--version"]);
  assert.equal(seen.length, 0, "none of them even looks");

  let env = fresh();
  let r = await quiet(["check", root], { env, io: { fetch: tags([`v${HERE}`, "v0.1.0"]) } });
  assert.deepEqual([r.code, r.err], [0, ""], "up to date: nothing to say");
  // Sans réseau, lent ou refusé : la commande a réussi, rien n'est dit, et on ne redemande pas avant un jour.
  env = fresh();
  let calls = 0;
  const down = async () => { calls += 1; throw new TypeError("fetch failed"); };
  r = await quiet(["check", root], { env, io: { fetch: down } });
  assert.deepEqual([r.code, r.err, JSON.parse(readFileSync(join(env.HOME, ".technas/update-node.json"), "utf8")).latest], [0, "", null]);
  await quiet(["check", root], { env, io: { fetch: down } });
  assert.equal(calls, 1);
  r = await quiet(["check", root], { io: { fetch: async () => new Response("rate limited", { status: 403 }) } });
  assert.equal(r.code, 0);
  r = await quiet(["check", root], { io: { fetch: async () => new Response("<html>proxy</html>", { status: 200 }) } });
  assert.equal(r.code, 0);
  // Un dossier personnel où l'on ne peut pas écrire ne casse rien non plus.
  r = await quiet(["check", root], { env: { HOME: join(root, "bot.mjs") } });
  assert.equal(r.code, 0);
  // Une commande qui échoue garde son code de sortie.
  r = await technas(["check", join(tmp, "nulle_part")], { env: { ...fresh(), NO_COLOR: "1" }, io: { fetch }, errTty: true });
  assert.ok(r.code === 1 && r.err.startsWith("error: ") && r.err.includes(`technas ${NEXT} is available`));
});

test("upgrade --check says whether a newer version exists; already up to date is said too", async () => {
  let r = await technas(["upgrade", "--check"], { io: { fetch: tags(["v0.1.0", `v${NEXT}`]) } });
  assert.deepEqual([r.code, r.err, r.out], [0, "", `technas ${NEXT} is available (you have ${HERE}).\nUpdate: technas upgrade\n`]);
  r = await technas(["upgrade", "--check", "--json"], { io: { fetch: tags([`v${NEXT}`]) } });
  assert.deepEqual(JSON.parse(r.out), { current: HERE, latest: NEXT, update_available: true, upgraded: false });
  for (const argv of [["upgrade"], ["upgrade", "--check"]]) {
    r = await technas(argv, { io: { fetch: tags([`v${HERE}`, "v0.1.0"]) } });
    assert.deepEqual([r.code, r.out], [0, `technas ${HERE} is up to date.\n`]);
  }
  r = await technas(["upgrade", "--json"], { io: { fetch: tags(["v0.1.0"]) } });
  assert.deepEqual(JSON.parse(r.out), { current: HERE, latest: "0.1.0", update_available: false, upgraded: false });
  r = await technas(["upgrade"]);
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.ok(r.err.startsWith("error: unavailable: The latest version could not be read from GitHub.") && r.err.includes("fix: Check your connection")
    && r.err.includes("npm install technas@latest"));
  r = await technas(["upgrade", "maintenant"]);
  assert.equal(r.code, 2);
});

test("upgrade installs the latest version with npm: in the project, or with -g where the command is global", { skip: process.platform === "win32" }, async () => {
  const npm = fakeNpm("process.exit(0);");
  const fetch = tags(["v0.1.0", `v${NEXT}`]);
  const spec = `technas@${NEXT}`;
  // Dans un projet où `technas` est installé : là, sans -g.
  const project = join(tmp, "projet-maj");
  mkdirSync(join(project, "node_modules"), { recursive: true });
  mkdirSync(join(project, "src/deep"), { recursive: true });
  symlinkSync(REPO, join(project, "node_modules/technas"));
  let r = await technas(["upgrade"], { env: { TECHNAS_NPM: npm.file, PATH: process.env.PATH }, io: { fetch, cwd: join(project, "src/deep") } });
  assert.deepEqual([r.code, r.err, r.out], [0, "", `technas ${NEXT} is installed (you had ${HERE}), in this project.\n`]);
  assert.deepEqual(npm.calls().at(-1).args, ["install", spec]);
  assert.ok(npm.calls().at(-1).cwd.endsWith(join("projet-maj", "src", "deep")));
  // Ailleurs : la commande est celle de toute la machine.
  const elsewhere = mkdtempSync(join(tmp, "ailleurs-"));
  r = await technas(["upgrade", "--json"], { env: { TECHNAS_NPM: npm.file, PATH: process.env.PATH }, io: { fetch, cwd: elsewhere } });
  assert.deepEqual(JSON.parse(r.out), { current: HERE, latest: NEXT, update_available: true, upgraded: true, global: true, command: `npm install -g ${spec}` });
  assert.deepEqual(npm.calls().at(-1).args, ["install", "-g", spec]);
  assert.equal(npm.calls().length, 2);
  r = await technas(["upgrade", "--check"], { env: { TECHNAS_NPM: npm.file }, io: { fetch, cwd: elsewhere } });
  assert.equal(npm.calls().length, 2, "--check installs nothing");

  const failing = fakeNpm('console.error("npm ERR! code EACCES\\nnpm ERR! permission denied"); process.exit(243);');
  r = await technas(["upgrade"], { env: { TECHNAS_NPM: failing.file, PATH: process.env.PATH }, io: { fetch, cwd: elsewhere } });
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.equal(r.err, `error: upgrade_failed: npm could not install technas ${NEXT}: npm ERR! permission denied\nfix: Run it yourself to see everything: npm install -g ${spec}\n`);
  r = await technas(["upgrade"], { env: { TECHNAS_NPM: join(tmp, "pas-de-npm-ici") }, io: { fetch, cwd: elsewhere } });
  assert.ok(r.code === 1 && r.err.includes("npm was not found on this machine"));
});

// ---- technas init --menu --------------------------------------------------------------------------

test("init --menu: a menu with a sub-menu, that passes check and its own tests; it goes with no other model", async () => {
  const project = join(tmp, "projet-menu");
  mkdirSync(join(project, "node_modules"), { recursive: true });
  symlinkSync(REPO, join(project, "node_modules/technas"));
  const root = join(project, "salon");
  let r = await technas(["init", root, "--menu"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(r.out.startsWith("Technas · bot salon · node, a menu\n") && r.out.includes('--message "bonjour"') && r.out.includes("Its tests:"));
  assert.deepEqual(readdirSync(root).sort(), ["bot.mjs", "bot.test.mjs", "package.json", "technas.json"]);
  const source = readFileSync(join(root, "bot.mjs"), "utf8");
  assert.ok(source.includes('new Bot("salon"') && !source.includes("__NAME__") && !source.includes("\u2014"));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;                               // the tests of the bot run on their own
  const played = spawnSync(process.execPath, ["--test"], { cwd: root, encoding: "utf8", env });
  assert.ok(played.status === 0 && /pass 4/.test(played.stdout), played.stdout + played.stderr);
  r = await technas(["check", root]);
  assert.equal(r.code, 0, r.err);
  r = await technas(["run", root, "--message", "bonjour"]);
  assert.ok(r.code === 0 && r.out.includes("Que souhaitez-vous ?"), r.out + r.err);

  for (const other of ["--more", "--web"]) {
    r = await technas(["init", join(tmp, "m"), "--menu", other]);
    assert.ok(r.code === 2 && r.err.includes("three models") && !existsSync(join(tmp, "m")));
  }
  r = await technas(["init", join(tmp, "m"), "--menu", "--runtime", "python"]);
  assert.ok(r.code === 2 && r.err.includes("python command") && !existsSync(join(tmp, "m")));
});

// ---- technas init --more --------------------------------------------------------------------------

test("init --more: a complete bot that passes check, plays a conversation in two turns, and its own tests", async () => {
  // Comme chez un développeur : un projet où `technas` est installé, et le dossier du bot dedans.
  const project = join(tmp, "projet");
  mkdirSync(join(project, "node_modules"), { recursive: true });
  symlinkSync(REPO, join(project, "node_modules/technas"));
  const root = join(project, "boutique");
  let r = await technas(["init", root, "--more"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(readdirSync(root).sort(), ["bot.mjs", "bot.test.mjs", "boutique", "package.json", "technas.json"]);
  assert.deepEqual(readdirSync(join(root, "boutique")), ["livraison.mjs"], "a bot on several files: a second one, imported with a relative path");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "technas.json"), "utf8")), { runtime: "node", entree: "bot.mjs" });
  assert.deepEqual(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies, {});
  const source = readFileSync(join(root, "bot.mjs"), "utf8");
  // Chaque cas du contrat est montré.
  for (const word of ['new Bot("boutique"', "Reply.text(", ".text(", ".link(", "Reply.handoff(", ".handoff(", "Reply.choices(", "bot.onChoice(", "ctx.state", "ctx.clearState()",
    "ctx.now()", "t.string(", "t.enum(", "t.boolean(", "t.integer(", ".optional()", ".default(", "new ToolResult(", "ctx.secret(", "ctx.log(", "ctx.remaining()", "fetch(",
    "catch (error)", "MissingSecret", "sdk: true", "ctx.technas.pay.payments.create(", "checkoutUrl", "ctx.technas.llm.chat(", "network:", "timezone:", "export const handle = bot.handle;",
    // 0.7.0 : un appel (accueil, tour de parole, raccrocher, passer la main, lien pendant l'appel, message après) et les quatre reprises.
    "bot.onCallStart(", "bot.onCallSpeech(", "bot.onCallEnd(", "new Say(", ".hangup()", ".handoff()", "call.reason", "bot.instructions(", "bot.beforeReply(", "bot.onToolCall(",
    "call.deny(", "call.replace(", "call.allow()", "bot.afterReply(", "reply.tools", "bot.onUnknown(", "message.reason", "They never replace them",
    "opened", "The voice is a model",
    // 0.8.0 : un fichier reçu et lu, la réponse à ce message, une image et un document envoyés, une position, un message cité.
    "bot.onMedia(", "message.media", "message.mediaRefused", "MediaRefused.TOO_LARGE", "MediaKind.AUDIO", ".download()", ".quote(message)", "Reply.image(", ".document(",
    "message.location", "message.replyTo",
    // 0.15.0 : ce qu'est devenu un message envoyé, sans jamais attendre « read ».
    ".track(", "bot.onStatus(", "StatusKind.READ", "status.errorCode", "never wait for it"]) {
    assert.ok(source.includes(word), `${word} is not shown`);
  }
  assert.ok(!source.includes("memoire") && !source.includes('"actions"'));
  for (const word of ["dire:", "\"dire\"", "passer", "permettre", "raccrocher", "\u2014"]) assert.ok(!source.includes(word), `${word}: no wire format in the model`);
  assert.ok(/new Say\([^\n]+\)\n\s+\.text\([^\n]+\)\n\s+\.link\(/.test(source), "a link sent during the call");

  r = await technas(["check", root, "--json"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  const found = JSON.parse(r.out);
  assert.deepEqual([found.manifest.nom, found.manifest.outils.map((o) => o.nom), found.manifest.delai_s, found.manifest.reseau, found.sdk],
    ["boutique", ["etat_commande", "frais_livraison"], 5, ["api.example.com"], true]);
  assert.deepEqual(found.manifest.evenements, EVENTS.filter((event) => event !== "web.request" && event !== "schedule.run" && event !== "channel.connected" && event !== "account.changed" && event !== "call.video" && event !== "call.camera" && event !== "call.microphone" && event !== "call.interrupted" && event !== "call.stream_state" && !MESSAGE_EVENTS.slice(1).includes(event)),
    "every event of a bot but a scheduled task, the camera of a video call, the microphone, the caller cutting in and the live stream; a web app is another function");
  assert.ok(found.manifest.consignes.startsWith("Vouvoie toujours."));

  const play = async (...argv) => JSON.parse((await technas(["run", root, ...argv, "--json"])).out);
  assert.deepEqual((await play("--message", "livraison")).state, { step: "waiting_number" });
  const asked = await play("--message", "42");
  assert.deepEqual(asked.response.actions.at(-1).options.map((o) => o.id), ["oui", "non"]);
  assert.deepEqual((await play("--choice", "oui")).response, { actions: [{ type: "texte", texte: "C'est noté : la commande 42 part en livraison." }], etat: null });
  assert.equal((await play("--message", "conseiller")).response.actions[0].type, "humain");
  assert.equal((await play("--tool", "frais_livraison", "--arg", "ville=Lomé", "--arg", "express=true")).response.contenu.frais, 2000);
  const lost = await play("--message", "42");     // sans le secret CLE_API : l'erreur est attrapée, le bot choisit son repli
  assert.deepEqual([lost.ok, lost.response.actions.at(-1).type, lost.logs.includes("technas secrets set boutique CLE_API")], [true, "humain", true]);

  // Un appel, de l'accueil au message d'après ; la mémoire est celle des messages écrits.
  assert.equal((await play("--call-start", "--state", "{}")).response.dire, "Bonjour, vous êtes bien à la boutique. Dites-moi le numéro de votre commande. Au clavier : pour une commande, le 1 ; ou votre numéro de commande, puis dièse.");
  const spoken = await play("--call-speech", "Où est la commande 42 ?", "--state", "{}");
  assert.deepEqual([spoken.response.dire.startsWith("La commande 42"), spoken.response.actions.map((a) => a.type), spoken.response.etat], [true, ["texte", "lien"], { order: "42" }]);
  assert.equal((await play("--call-speech", "Un conseiller, s'il vous plaît")).response.fin, "humain");
  assert.equal((await play("--call-speech", "Merci, au revoir")).response.fin, "raccrocher");
  assert.ok((await play("--call-end")).response.actions[0].texte.includes("Votre commande 42 est suivie ici."));
  assert.ok((await play("--call-end", "--reason", "silence")).response.actions[0].texte.startsWith("Nous ne vous avons pas entendu"));
  // Les quatre reprises.
  assert.equal((await play("--before-reply", "horaires")).response.actions[0].texte, "Nous ouvrons du lundi au samedi, de 8 h à 18 h.");
  assert.equal((await play("--before-reply", "Où est ma commande ?")).response.passer, true);
  assert.equal((await play("--tool-call", "frais_livraison", "--arg", "ville=Lomé", "--arg", "colis=12")).response.decision, "refuser");
  assert.deepEqual((await play("--tool-call", "etat_commande", "--arg", "numero=42", "--arg", "detail=complet")).response.arguments, { numero: 42, detail: "court" });
  assert.equal((await play("--tool-call", "frais_livraison", "--arg", "ville=Lomé")).response.decision, "permettre");
  assert.equal((await play("--after-reply", "Bonjour !")).response.passer, true);
  assert.equal((await play("--unknown", "Vous livrez sur Mars ?")).response.actions.at(-1).type, "humain");
  assert.equal((await play("--unknown", "Bonjour", "--reason", "no_credits")).response.passer, true);

  const tests = spawnSync(process.execPath, ["--test"], { cwd: root, env: ENV, encoding: "utf8" });
  assert.equal(tests.status, 0, tests.stdout + tests.stderr);
  assert.ok(/pass 29\b/.test(tests.stdout) && /fail 0\b/.test(tests.stdout), tests.stdout);
});

// ---- Les paquets : installés dans l'archive, jamais dans le dossier -------------------------------

// Un faux npm : il note ses arguments et pose ce qu'un vrai aurait installé. Aucun réseau.
function fakeNpm(body = "") {
  const home = mkdtempSync(join(tmp, "npm-"));
  const file = join(home, "npm");
  writeFileSync(file, `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(join(home, "calls.log"))}, JSON.stringify({ args: process.argv.slice(2), files: fs.readdirSync(".").sort(), cwd: process.cwd() }) + "\\n");
${body}
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
for (const name of Object.keys(pkg.dependencies)) {
  fs.mkdirSync("node_modules/" + name, { recursive: true });
  fs.writeFileSync("node_modules/" + name + "/package.json", JSON.stringify({ name, version: "1.0.0", main: "index.js" }));
  fs.writeFileSync("node_modules/" + name + "/index.js", "module.exports = " + JSON.stringify(name + " pour linux") + ";\\n");
}
fs.mkdirSync("node_modules/.bin", { recursive: true });
fs.symlinkSync("../left-pad/index.js", "node_modules/.bin/left-pad");
`);
  chmodSync(file, 0o755);
  return { file, calls: () => (existsSync(join(home, "calls.log")) ? readFileSync(join(home, "calls.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []) };
}

async function withEnv(values, fn) {
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  Object.assign(process.env, values);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

test("dependencies of package.json are installed in the archive for Linux x64, outside the folder, and cached", { skip: process.platform === "win32" }, async () => {
  const npm = fakeNpm();
  const uses = BOT.replace('import { Bot, Reply, t } from "technas/bot";', 'import { Bot, Reply, t } from "technas/bot";\nimport { createRequire } from "node:module";\nconst pad = createRequire(import.meta.url)("left-pad");')
    .replace('if (message.text === "heure")', 'if (message.text === "paquet") return pad;\n  if (message.text === "heure")');
  const root = folder({ "bot.mjs": uses, "package.json": JSON.stringify({ name: "bot", type: "module", dependencies: { "left-pad": "^1.3.0", technas: "*" }, devDependencies: { vitest: "*" } }),
    "package-lock.json": "{}", "node_modules/left-pad/index.js": 'module.exports = "left-pad pour ce poste";\n', "node_modules/left-pad/package.json": '{"name":"left-pad","main":"index.js"}',
    "node_modules/vitest/index.js": "dev" });
  const before = readdirSync(root).sort();
  await withEnv({ TECHNAS_NPM: npm.file }, async () => {
    let r = await technas(["check", root, "--json"]);
    assert.deepEqual([r.code, r.err], [0, ""]);
    assert.deepEqual(JSON.parse(r.out).files, ["bot.mjs", "node_modules/left-pad/index.js", "node_modules/left-pad/package.json", "node_modules/technas/bot.mjs",
      "node_modules/technas/db.mjs", "node_modules/technas/files.mjs", "node_modules/technas/package.json", "package-lock.json", "package.json", "technas.json"]);
    const [call] = npm.calls();
    assert.deepEqual(call.args, ["install", "--omit=dev", "--ignore-scripts", "--os=linux", "--cpu=x64", "--no-audit", "--no-fund"]);
    assert.deepEqual(call.files, ["package-lock.json", "package.json"]);
    assert.ok(!call.cwd.startsWith(root), "installed in a temporary copy");
    // Le dossier du développeur n'a pas bougé : seul `.technas` (le cache) s'y ajoute, et ses paquets restent ceux de son poste.
    assert.deepEqual(readdirSync(root).sort(), [".technas", ...before]);
    assert.equal(readFileSync(join(root, "node_modules/left-pad/index.js"), "utf8"), 'module.exports = "left-pad pour ce poste";\n');
    assert.deepEqual(readdirSync(join(root, "node_modules")).sort(), ["left-pad", "vitest"]);
    const [digest] = readdirSync(join(root, ".technas/deps"));
    assert.ok(/^[0-9a-f]{24}$/.test(digest) && existsSync(join(root, ".technas/deps", digest, "node_modules/left-pad/index.js")));

    // L'archive porte les paquets pour Linux, et le module embarqué est écrit en dernier, par-dessus un paquet « technas ».
    const archive = await pack(root);
    assert.equal(npm.calls().length, 1, "the cache is used");
    const files = unzip(archive);
    assert.equal(String(files["node_modules/left-pad/index.js"]), 'module.exports = "left-pad pour linux";\n');
    assert.ok(files["node_modules/technas/bot.mjs"].equals(readFileSync(join(REPO, "src/bot.mjs"))) && !("node_modules/technas/index.js" in files));
    assert.equal(hosted(archive, { type: "whatsapp.message", text: "paquet", from: "228", name: "Awa" }).answer.actions[0].texte, "left-pad pour linux");
    // En local, `run` prend les paquets du poste.
    r = await technas(["run", root, "--message", "paquet", "--json"]);
    assert.equal(JSON.parse(r.out).response.actions[0].texte, "left-pad pour ce poste");

    r = await technas(["deploy", root], { reply: () => ({ status: 200, body: { name: "suivi_commande", runtime: "node", version: 1 } }) });
    assert.deepEqual([r.code, npm.calls().length], [0, 1]);
    assert.ok("node_modules/left-pad/index.js" in unzip(Buffer.from(r.seen[0].body.archive, "base64")));
    r = await technas(["check", root, "--no-cache"]);
    assert.deepEqual([r.code, npm.calls().length], [0, 2], "--no-cache installs again");
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "bot", type: "module", dependencies: { "left-pad": "^1.3.0", "is-odd": "*" } }));
    assert.ok("node_modules/is-odd/index.js" in unzip(await pack(root)), "a changed package.json is installed again");
    assert.deepEqual([npm.calls().length, readdirSync(join(root, ".technas/deps")).length], [3, 2]);
  });
});

test("dependencies: nothing to install without `dependencies`; npm failing or missing is said clearly", { skip: process.platform === "win32" }, async () => {
  const npm = fakeNpm();
  const dev = folder({ "bot.mjs": BOT, "package.json": JSON.stringify({ name: "bot", dependencies: {}, devDependencies: { vitest: "*" } }), "node_modules/copie/index.js": "x" });
  await withEnv({ TECHNAS_NPM: npm.file }, async () => {
    assert.ok("node_modules/copie/index.js" in unzip(await pack(dev)), "without dependencies, the node_modules of the folder leaves as it is");
    assert.equal(npm.calls().length, 0);
  });
  const root = () => folder({ "bot.mjs": BOT, "package.json": JSON.stringify({ name: "bot", dependencies: { "pas-la": "1.0.0" } }) });
  const failing = fakeNpm('console.error("npm ERR! 404 Not Found - GET https://registry.npmjs.org/pas-la"); process.exit(1);');
  await withEnv({ TECHNAS_NPM: failing.file }, async () => {
    const r = await technas(["check", root()]);
    assert.deepEqual([r.code, r.out], [1, ""]);
    assert.ok(r.err.includes("npm install failed for the dependencies of package.json") && r.err.includes("404 Not Found") && r.err.includes("Fix package.json"));
  });
  await withEnv({ TECHNAS_NPM: join(tmp, "pas-de-npm-ici") }, async () => {
    const r = await technas(["deploy", root()]);
    assert.deepEqual([r.code, r.seen.length], [1, 0]);
    assert.ok(r.err.startsWith("error: runtime_missing: npm was not found") && r.err.includes("https://nodejs.org"));
  });
});

// ---- Le SDK dans le bot ---------------------------------------------------------------------------

const SDK_BOT = `import { Bot } from "technas/bot";
const bot = new Bot("avec_sdk", { sdk: true });
bot.onMessage(async (message, ctx) => {
  if (message.text === "ia") return (await ctx.technas.llm.chat({ messages: [{ role: "user", content: "Bonjour" }] })).content;
  return Object.keys(Object.getOwnPropertyDescriptors(ctx.technas)).sort().join(",");
});
export const handle = bot.handle;
`;

test("{ sdk: true }: the whole SDK travels, and ctx.technas works where nothing is installed", async () => {
  const root = folder({ "bot.mjs": SDK_BOT });
  const found = await check(root);
  assert.equal(found.sdk, true);
  for (const name of ["node_modules/technas/package.json", "node_modules/technas/src/index.js", "node_modules/technas/src/bot.mjs", "node_modules/technas/src/llm.js",
    "node_modules/@technas/pay/package.json", "node_modules/@technas/pay/dist/index.js", "node_modules/@technas/accounts/src/index.js"]) assert.ok(found.files.includes(name), name);
  assert.ok(!found.files.some((name) => /\.(md|d\.ts|d\.mts)$/.test(name) || name.includes("/templates/") || name.endsWith("/cli.js")), "no docs, types or command in the archive");
  assert.ok(found.bytes < 1024 * 1024, `the SDK weighs ${found.bytes} bytes zipped`);
  assert.ok(!("sdk" in found.manifest));
  assert.ok((await pack(root)).equals(found.archive), "pack asks the Bot object too");
  assert.ok(!Object.keys(unzip(await pack(root, { sdk: false }))).includes("node_modules/technas/src/index.js"));

  const secrets = { TECHNAS_SECRET: SECRET };
  let r = hosted(found.archive, { type: "whatsapp.message", text: "produits", from: "228", name: "Awa" }, secrets);
  assert.equal(r.answer.actions[0].texte, "accounts,functions,identity,images,llm,pay,phone,social,speech,whatsapp");
  r = hosted(found.archive, { type: "whatsapp.message", text: "ia", from: "228", name: "Awa" }, secrets);
  assert.equal(r.answer.actions[0].texte, "de l'IA");
  assert.ok(r.lines.some((l) => l.startsWith("FETCH https://pay-api.technas.fr/") && l.endsWith("Bearer pk_demo12345678")), r.lines.join("\n"));
});

test("deploy stores the key of the account as the secret TECHNAS_SECRET of an SDK bot, once, and never prints it", async () => {
  const root = folder({ "bot.mjs": SDK_BOT });
  const fn = (secrets) => ({ name: "avec_sdk", runtime: "node", version: 1, events: ["whatsapp.message"], secrets });
  const reply = (stored) => (req) => ({ status: 200, body: req.path.endsWith("/secrets") ? { secrets: ["TECHNAS_SECRET"] } : fn(stored) });
  let r = await technas(["deploy", root], { reply: reply([]), env: { TECHNAS_SECRET: SECRET } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(r.seen.map((q) => [q.method, q.path]), [["PUT", "/v1/functions/avec_sdk"], ["PUT", "/v1/functions/avec_sdk/secrets"]]);
  assert.deepEqual(r.seen[1].body, { values: { TECHNAS_SECRET: SECRET } });
  assert.ok(r.out.includes("TECHNAS_SECRET stored as a secret of this bot, so ctx.technas works"));
  assert.ok(!(r.out + r.err).includes(SECRET) && !(r.out + r.err).includes("pk_demo12345678"));
  assert.ok(!readFileSync(join(root, ".technas/key"), "utf8").includes("pk_demo") && /^[0-9a-f]{32}\n$/.test(readFileSync(join(root, ".technas/key"), "utf8")));
  assert.ok(!Object.keys(unzip(Buffer.from(r.seen[0].body.archive, "base64"))).some((name) => name.startsWith(".technas")));

  r = await technas(["deploy", root, "--json"], { reply: reply(["TECHNAS_SECRET"]) });
  assert.equal(r.seen.length, 1, "already there and unchanged: not sent again");
  assert.deepEqual([JSON.parse(r.out).keyStored, JSON.parse(r.out).secrets], [false, ["TECHNAS_SECRET"]]);
  r = await technas(["deploy", root], { reply: reply([]) });
  assert.equal(r.seen.length, 2, "removed on the server: stored again");
  rmSync(join(root, ".technas/key"));
  r = await technas(["deploy", root], { reply: reply(["TECHNAS_SECRET"]) });
  assert.equal(r.seen.length, 2, "from another machine, the key may have changed: stored again");
  r = await technas(["deploy", root, "--no-key"], { reply: reply([]) });
  assert.ok(r.code === 0 && r.seen.length === 1, "--no-key leaves it to you");
  assert.ok(r.out.includes("TECHNAS_SECRET is not a secret of this bot yet, and ctx.technas needs it: technas secrets set avec_sdk TECHNAS_SECRET"));
  r = await technas(["deploy", root, "--no-key"], { reply: reply(["TECHNAS_SECRET"]) });
  assert.ok(!r.out.includes("TECHNAS_SECRET"), "already set by hand: nothing to say");

  r = await technas(["deploy", folder({ "bot.mjs": BOT })], { reply: reply([]) });
  assert.equal(r.seen.length, 1, "a bot without the SDK receives no key");
});

test("run gives ctx.technas the TECHNAS_SECRET of this machine, and only to a bot built with the SDK", async () => {
  const root = folder({ "bot.mjs": SDK_BOT });
  let r = await technas(["run", root, "--message", "produits", "--json"], { env: { TECHNAS_SECRET: SECRET } });
  assert.deepEqual([r.code, JSON.parse(r.out).response.actions[0].texte], [0, "accounts,functions,identity,images,llm,pay,phone,social,speech,whatsapp"]);
  assert.ok(!r.out.includes(SECRET));
  r = await technas(["run", root, "--message", "produits"]);
  assert.ok(r.code === 1 && r.out.includes("MissingSecret") && r.out.includes("TECHNAS_SECRET is not set on avec_sdk"));
  const plain = folder({ "bot.mjs": BOT.replace('return ctx.secret("CLE_API");', 'return String(Object.keys(ctx.secrets)) || "aucun";') });
  r = await technas(["run", plain, "--message", "cle", "--json"], { env: { TECHNAS_SECRET: SECRET } });
  assert.equal(JSON.parse(r.out).response.actions[0].texte, "aucun");
});

// ---- Un bot python, déposé par la commande node ---------------------------------------------------

const python = spawnSync("python3", ["--version"], { encoding: "utf8" }).status === 0;
// Le module python `technas.bot` vient du paquet python. Ici, un faux, juste assez pour que la commande le lise.
const PY_MODULE = `import json
class Bot:
    def __init__(self, name, sdk=False):
        self.name, self.sdk, self._on = name, sdk, None
    def on_message(self, fn):
        self._on = fn
        return fn
    def manifest(self):
        return {"nom": self.name, "evenements": ["whatsapp.message"], "outils": [], "delai_s": 3, "fuseau": "Africa/Lome", "langue": "fr", "reseau": []}
    def handle(self, event, ctx):
        ctx.log("message", event["text"])
        return {"actions": [{"type": "texte", "texte": self._on(event["text"], ctx)}], "etat": None}
`;
const PY_BOT = `from technas.bot import Bot
bot = Bot("bot_python")

@bot.on_message
def repondre(text, ctx):
    return "Commande " + text + " (" + ctx.secrets.get("CLE", "sans clé") + ")"

handle = bot.handle
`;

test("a python bot: its manifest is read with python, and `technas.bot` travels in the archive", { skip: !python }, async () => {
  const site = join(tmp, "site-packages");
  mkdirSync(join(site, "technas"), { recursive: true });
  writeFileSync(join(site, "technas/__init__.py"), "");
  writeFileSync(join(site, "technas/bot.py"), PY_MODULE);
  const py = (files = {}) => folder({ "technas.json": JSON.stringify({ runtime: "python", entree: "bot.py" }), "bot.py": PY_BOT, ...files });
  await withEnv({ PYTHONPATH: site, PYTHONDONTWRITEBYTECODE: "1" }, async () => {
    const root = py();
    const found = await check(root);
    assert.deepEqual([found.manifest.nom, found.manifest.runtime, found.bot, found.files], ["bot_python", "python", true, ["bot.py", "technas.json", "technas/__init__.py", "technas/bot.py"]]);
    const files = unzip(found.archive);
    assert.deepEqual([String(files["technas/bot.py"]), files["technas/__init__.py"].length], [PY_MODULE, 0]);
    let r = await technas(["run", root, "--message", "42", "--secret", "CLE=k", "--json"]);
    assert.deepEqual([r.code, JSON.parse(r.out).response.actions[0].texte, JSON.parse(r.out).logs], [0, "Commande 42 (k)", "message 42\n"]);

    let error = await refused(check(py({ "technas/util.py": "x = 1\n" })), "invalid_function");
    assert.ok(error.defects[0].includes("its own `technas` module") && error.defects[0].includes("rename it"));
    error = await refused(check(py({ "requirements.txt": "requests\n" })), "invalid_function");
    assert.ok(error.defects[0].includes("requirements.txt") && error.defects[0].includes("python command"));
    error = await refused(check(py({ "bot.py": PY_BOT.replace('Bot("bot_python")', 'Bot("bot_python", sdk=True)') })), "invalid_function");
    assert.ok(error.defects[0].includes("sdk=True") && error.defects[0].includes("python command"));
    error = await refused(check(py({ "bot.py": `import pas_installe\n${PY_BOT}` })), "invalid_function");
    assert.ok(error.defects[0].includes("No module named 'pas_installe'"));
  });
  // Sans le paquet python, et sans python du tout : on dit quoi installer.
  // `-S` : un python sans ses paquets installés, sinon l'essai dépend de ce que ce poste a déjà.
  const bare = join(tmp, "python-sans-paquets");
  writeFileSync(bare, '#!/bin/sh\nexec python3 -S "$@"\n', { mode: 0o755 });
  await withEnv({ TECHNAS_PYTHON: bare, PYTHONPATH: join(tmp, "vide") }, async () => {
    const error = await refused(check(py()), "invalid_function");
    assert.ok(error.defects[0].includes("No module named 'technas") && error.defects[0].includes('pip install "technas>=0.6.0"'), error.defects[0]);
  });
  await withEnv({ TECHNAS_PYTHON: join(tmp, "pas-de-python-ici") }, async () => {
    const r = await technas(["check", py()]);
    assert.deepEqual([r.code, r.out], [1, ""]);
    assert.ok(r.err.startsWith("error: runtime_missing: Python 3 was not found") && r.err.includes("https://www.python.org/downloads/"));
  });
});

// Le vrai module python, quand il est sur ce poste (le paquet installé, ou TECHNAS_PYTHON_SRC qui pointe sur ses sources) :
// le modèle que la commande node écrit passe `check` et répond avec lui. Sans lui, l'essai est sauté, pas faux.
const realSource = process.env.TECHNAS_PYTHON_SRC;
const realPython = python && spawnSync("python3", ["-c", "import technas.bot as b; b.Bot; b.Reply"],
  { env: { ...ENV, ...(realSource ? { PYTHONPATH: realSource } : {}), PYTHONDONTWRITEBYTECODE: "1" } }).status === 0;

test("the python model of `init` checks and answers with the real python module", { skip: !realPython && "the python package technas is not on this machine" }, async () => {
  await withEnv({ ...(realSource ? { PYTHONPATH: realSource } : {}), PYTHONDONTWRITEBYTECODE: "1" }, async () => {
    const root = join(tmp, "py_reel");
    await technas(["init", root, "--runtime", "python", "--name", "suivi_commande"]);
    let r = await technas(["check", root, "--json"]);
    assert.deepEqual([r.code, r.err], [0, ""]);
    const found = JSON.parse(r.out);
    assert.deepEqual(found.files, ["bot.py", "technas.json", "technas/__init__.py", "technas/bot.py"]);
    assert.deepEqual([found.manifest.nom, found.manifest.runtime, found.manifest.evenements, found.manifest.outils.map((o) => o.nom), found.manifest.fuseau],
      ["suivi_commande", "python", ["whatsapp.message", "connector.tool"], ["etat_commande"], "Africa/Lome"]);
    r = await technas(["run", root, "--message", "42", "--json"]);
    assert.deepEqual(JSON.parse(r.out).response.actions[0], { type: "texte", texte: "Commande 42 : en préparation." });
    assert.ok(!("etat" in JSON.parse(r.out).response), "the same rule in both languages: no memory, no `etat`");
    r = await technas(["run", root, "--tool", "etat_commande", "--arg", "numero=42", "--json"]);
    assert.deepEqual(JSON.parse(r.out).response, { contenu: { numero: "42", etat: "en préparation" } });
  });
});

test("init --runtime python writes a bot with the python objects, in the words of the contract", async () => {
  const root = join(tmp, "py_modele");
  await technas(["init", root, "--runtime", "python", "--name", "suivi_commande"]);
  const source = readFileSync(join(root, "bot.py"), "utf8");
  for (const word of ["from technas.bot import Bot", 'Bot("suivi_commande"', "@bot.on_message", "@bot.tool", "Reply.text(", ".link(", "handle = bot.handle"]) assert.ok(source.includes(word), word);
});

test("the package ships what the command reads: the bot entry, its types, the models", () => {
  const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  assert.deepEqual(pkg.exports["./bot"], { types: "./src/bot.d.mts", default: "./src/bot.mjs" });
  for (const file of ["src/bot.mjs", "src/bot.d.mts", "src/guide.js", "src/templates/node/bot.mjs", "src/templates/node-more/bot.mjs", "src/templates/node-more/bot.test.mjs",
    "src/templates/python/bot.py"]) assert.ok(existsSync(join(REPO, file)), file);
  const listed = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: REPO, encoding: "utf8", env: { ...ENV, npm_config_offline: "true" } });
  const files = JSON.parse(listed)[0].files.map((f) => f.path);
  for (const file of ["src/bot.mjs", "src/bot.d.mts", "src/templates/node-more/bot.test.mjs", "bin/technas.js"]) assert.ok(files.includes(file), file);
});

// ---- 0.7.0 : un appel et les reprises, joués sur le poste -----------------------------------------

const VOICE = `import { Bot, Reply, Say } from "technas/bot";
const bot = new Bot("accueil", { fallback: "Un instant.", timeout: 2 });
bot.instructions("Vouvoie toujours.");
bot.onCallStart((call, ctx) => { ctx.log("call", call.id, "from", call.sender); return new Say("Bonjour, vous êtes bien à la boutique. Je vous écoute."); });
bot.onCallSpeech((turn, ctx) => {
  ctx.state.turns = (ctx.state.turns ?? 0) + 1;
  if (turn.text === "boum") throw new RangeError("le code est tombé");
  if (turn.text === "muet") return undefined;
  if (turn.text === "au revoir") return new Say("Merci, à bientôt.").hangup();
  return new Say("Tour " + turn.turn + " : " + turn.text).text("Le suivi :").link("Suivre", { button: "Ouvrir", url: "https://exemple.com/c/42" });
});
bot.onCallEnd((call, ctx) => (call.reason === "silence" ? undefined : Reply.text("Merci (" + call.reason + ", " + call.duration + " s, " + call.transcript.length + " lignes, " + (ctx.state.turns ?? 0) + " tours).")));
bot.beforeReply((message) => (message.text === "horaires" ? "Ouvert de 8 h à 18 h." : undefined));
bot.onToolCall((call) => (call.arguments.montant > 100 ? call.deny("Une personne s'en charge.") : call.arguments.montant > 50 ? call.replace({ montant: 50 }) : call.allow()));
bot.afterReply((reply) => reply.text + " [" + reply.question + "] [" + reply.tools.join(",") + "]");
bot.onUnknown((message) => (message.reason === "unknown" ? Reply.text("Je note.").handoff("Un conseiller vous écrit.") : undefined));
export const handle = bot.handle;
`;

test("run: a voice call from the greeting to the message after it, on this machine, the memory shared", async () => {
  const root = folder({ "bot.mjs": VOICE });
  const play = async (...argv) => {
    const r = await technas(["run", root, ...argv, "--json"]);
    assert.deepEqual([r.err, r.seen.length], ["", 0], argv.join(" "));
    return { code: r.code, ...JSON.parse(r.out) };
  };
  let r = await play("--call-start");
  assert.deepEqual([r.code, r.response, r.state, r.logs], [0, { dire: "Bonjour, vous êtes bien à la boutique. Je vous écoute." }, {}, "call essai from 22890000000\n"]);
  r = await play("--call-speech", "Où est ma commande ?");
  assert.deepEqual(r.response, { dire: "Tour 1 : Où est ma commande ?", actions: [{ type: "texte", texte: "Le suivi :" },
    { type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://exemple.com/c/42" }], etat: { turns: 1 } });
  // La mémoire du tour précédent est retrouvée, comme pour un message écrit, et par numéro.
  assert.deepEqual((await play("--call-speech", "au revoir")).response, { dire: "Merci, à bientôt.", fin: "raccrocher", etat: { turns: 2 } });
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".technas/state.json"), "utf8")), { 22890000000: { turns: 2 } });
  assert.deepEqual((await play("--call-speech", "a", "--sender", "33612345678")).response.etat, { turns: 1 });
  assert.equal((await play("--call-end")).response.actions[0].texte, "Merci (hangup, 0 s, 0 lignes, 2 tours).");
  assert.deepEqual((await play("--call-end", "--reason", "silence", "--state", "{}")).response, {});
  assert.equal((await play("--call-end", "--reason", "limit", "--state", '{"turns": 9}')).response.actions[0].texte, "Merci (limit, 0 s, 0 lignes, 9 tours).");

  // Un tour muet ou un code qui tombe : sortie 1, et la raison dans le journal. Chez Technas, la voix dirait le repli.
  r = await play("--call-speech", "muet");
  assert.deepEqual([r.code, r.outcome, r.response], [1, "crash", null]);
  assert.ok(r.logs.includes("The onCallSpeech handler returned undefined") && r.logs.includes("never silent"), r.logs);
  r = await play("--call-speech", "boum");
  assert.ok(r.code === 1 && r.outcome === "crash" && r.logs.includes("RangeError: le code est tombé"));

  const text = await technas(["run", root, "--call-speech", "Bonjour", "--state", "{}"]);
  assert.ok(text.code === 0 && text.out.startsWith("Caller › Bonjour\nBot (voice) › Tour 1 : Bonjour\n") && text.out.includes("memory kept in"), text.out);
});

test("run shows a call and the steps around the AI as a conversation: who speaks, what is sent, what Technas does when the code returns nothing", async () => {
  const root = folder({ "bot.mjs": VOICE });
  // Ce que la personne lit, sans la durée ni la ligne qui dit où la mémoire est gardée.
  const shown = async (...argv) => {
    const r = await technas(["run", root, ...argv]);
    assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0], argv.join(" "));
    assert.ok(!/"\w+":/.test(r.out) && !r.out.includes("\u001b"), `no JSON, no colour in a pipe: ${r.out}`);
    return r.out.replace(/ · \d+ ms\n/, "\n").split("\n").filter((line) => line && !line.startsWith("memory kept in") && !line.startsWith("memory of the conversation"));
  };
  const state = ["--state", "{}"];
  const under = "      ";
  assert.deepEqual(await shown("--call-start", ...state), ["Bot (voice) › Bonjour, vous êtes bien à la boutique. Je vous écoute.", "ok · local", "logs:", "  call essai from 22890000000"]);
  assert.deepEqual(await shown("--call-speech", "Où est ma commande ?", ...state), ["Caller › Où est ma commande ?", "Bot (voice) › Tour 1 : Où est ma commande ?",
    "Bot › Le suivi :", "Bot › Suivre", `${under}[Ouvrir] https://exemple.com/c/42`, "memory · turns=1", "ok · local"]);
  assert.deepEqual(await shown("--call-speech", "au revoir", ...state), ["Caller › au revoir", "Bot (voice) › Merci, à bientôt.", `${under}hangs up`, "memory · turns=1", "ok · local"]);
  assert.deepEqual(await shown("--call-end", "--reason", "limit", ...state), ["Call ended · limit · 0 s · 0 turns", "Bot › Merci (limit, 0 s, 0 lignes, 0 tours).", "ok · local"]);
  assert.deepEqual(await shown("--call-end", "--reason", "silence", ...state), ["Call ended · silence · 0 s · 0 turns", `${under}nothing sent`, "ok · local"]);

  assert.deepEqual(await shown("--before-reply", "horaires", ...state), ["Test › horaires", "Bot › Ouvert de 8 h à 18 h.", "ok · local"]);
  assert.deepEqual(await shown("--before-reply", "Bonjour", ...state), ["Test › Bonjour", `${under}left to the Technas AI`, "ok · local"]);
  assert.deepEqual(await shown("--tool-call", "rembourser", "--arg", "montant=20", ...state), ["AI › rembourser(montant=20)", "✓ allowed", "ok · local"]);
  assert.deepEqual(await shown("--tool-call", "rembourser", "--arg", "montant=150", ...state),
    ["AI › rembourser(montant=150)", "✗ denied · Une personne s'en charge.", "ok · local"]);
  // call.replace pose ses arguments par-dessus ceux de l'IA : `commande` reste, `montant` change.
  assert.deepEqual(await shown("--tool-call", "rembourser", "--arg", "montant=80", "--arg", "commande=A-42", ...state),
    ["AI › rembourser(montant=80, commande=A-42)", "! replaced · montant=50, commande=A-42", "ok · local"]);
  assert.deepEqual(await shown("--after-reply", "Elle part demain.", "--message", "Où est ma commande ?", ...state),
    ["AI › Elle part demain.", "Bot › Elle part demain. [Où est ma commande ?] []", "ok · local"]);
  assert.deepEqual(await shown("--unknown", "Vous livrez sur Mars ?", ...state), ["Test › Vous livrez sur Mars ?", "AI › does not know (unknown)", "Bot › Je note.",
    "Bot › Un conseiller vous écrit.", `${under}handed over to a person of your team`,
    `${under}handed to your team · in production the bot then stays silent for this person for 2 hours, or until: technas handback +22890000000`,
    `${under}no team declared: the account owner is told by e-mail`, "ok · local"]);
  assert.deepEqual(await shown("--unknown", "Bonjour", "--reason", "off", ...state),
    ["Test › Bonjour", "AI › does not know (off)", `${under}the Technas handover is sent`, "ok · local"]);

  // Une réponse d'IA laissée telle quelle, une main passée pendant l'appel : d'autres bots, les mêmes formes.
  const quiet = folder({ "bot.mjs": 'import { Bot, Say } from "technas/bot";\nconst bot = new Bot("accueil", { timeout: 2 });\n'
    + 'bot.onCallSpeech(() => new Say("Je préviens l\'équipe.").handoff());\nbot.afterReply(() => undefined);\nexport const handle = bot.handle;\n' });
  let r = await technas(["run", quiet, "--after-reply", "Bonjour !"]);
  assert.ok(r.out.startsWith(`AI › Bonjour !\n${under}sent as it is\n`), r.out);
  r = await technas(["run", quiet, "--call-speech", "Un conseiller"]);
  assert.ok(r.out.startsWith(`Caller › Un conseiller\nBot (voice) › Je préviens l'équipe.\n${under}handed over to a person of your team\n`), r.out);

  // Sur un terminal : les mêmes mots, la décision en couleur. --raw : la réponse telle qu'elle voyage. --json : le résultat entier, sans dessin.
  r = await technas(["run", root, "--tool-call", "rembourser", "--arg", "montant=150", ...state], { outTty: true });
  assert.ok(r.out.includes("\u001b[31m✗\u001b[0m denied · Une personne s'en charge."), JSON.stringify(r.out));
  r = await technas(["run", root, "--call-speech", "au revoir", ...state, "--raw"]);
  assert.deepEqual(JSON.parse(r.out), { dire: "Merci, à bientôt.", fin: "raccrocher", etat: { turns: 1 } });
  r = await technas(["run", root, "--call-speech", "au revoir", ...state, "--json"], { outTty: true });
  assert.ok(!r.out.includes("›") && JSON.parse(r.out).response.fin === "raccrocher");
});

test("run: the four steps around the AI; --message is the question, --arg reads numbers", async () => {
  const root = folder({ "bot.mjs": VOICE });
  const play = async (...argv) => JSON.parse((await technas(["run", root, ...argv, "--json"])).out).response;
  assert.deepEqual(await play("--before-reply", "horaires"), { actions: [{ type: "texte", texte: "Ouvert de 8 h à 18 h." }] });
  assert.deepEqual(await play("--before-reply", "Où est ma commande ?"), { passer: true });
  assert.deepEqual(await play("--tool-call", "rembourser", "--arg", "montant=150"), { decision: "refuser", raison: "Une personne s'en charge." });
  assert.deepEqual(await play("--tool-call", "rembourser", "--arg", "montant=80", "--arg", "commande=A-42", "--arg", "urgent=true", "--message", "Remboursez-moi"),
    { decision: "modifier", arguments: { montant: 50, commande: "A-42", urgent: true } });
  assert.deepEqual(await play("--tool-call", "rembourser"), { decision: "permettre" });
  assert.deepEqual(await play("--after-reply", "Elle part demain.", "--message", "Où est ma commande ?"),
    { actions: [{ type: "texte", texte: "Elle part demain. [Où est ma commande ?] []" }] });
  assert.deepEqual((await play("--unknown", "Vous livrez sur Mars ?")).actions.map((a) => a.type), ["texte", "humain"]);
  assert.deepEqual(await play("--unknown", "Bonjour", "--reason", "off"), { passer: true });
  assert.deepEqual(await play("--before-reply", "a", "--state", '{"step": "b"}'), { passer: true, etat: { step: "b" } });

  // Les mêmes événements depuis le code, sans les écrire.
  assert.deepEqual((await run(root, callSpeechEvent("Bonjour", { turn: 4, state: {} }))).response.dire, "Tour 4 : Bonjour");
  assert.deepEqual((await run(root, callStartEvent({ state: {} }), { remember: false })).response, { dire: "Bonjour, vous êtes bien à la boutique. Je vous écoute." });
  const ended = await run(root, callEndEvent({ reason: "bot", duration: 95, transcript: [{ who: "caller", text: "Bonjour" }], state: { turns: 3 } }), { remember: false });
  assert.deepEqual([ended.response.actions[0].texte, ended.state], ["Merci (bot, 95 s, 1 lignes, 3 tours).", { turns: 3 }]);
  assert.deepEqual((await run(root, beforeReplyEvent("horaires"), { remember: false })).response.actions.length, 1);
  assert.deepEqual((await run(root, toolCallEvent("rembourser", { montant: 150 }), { remember: false })).response.decision, "refuser");
  assert.deepEqual((await run(root, afterReplyEvent("Oui.", { question: "Ouvert ?", tools: ["horaires"] }), { remember: false })).response.actions[0].texte, "Oui. [Ouvert ?] [horaires]");
  assert.deepEqual((await run(root, unknownEvent("a", { reason: "no_credits" }), { remember: false })).response, { passer: true });
});

test("run and invoke: one event at a time, and each new option says where it goes", async () => {
  const root = folder({ "bot.mjs": VOICE });
  for (const argv of [["--call-start", "--call-speech", "a"], ["--call-start", "--message", "a"], ["--call-end", "--unknown", "a"], ["--before-reply", "a", "--tool", "t"],
    ["--call-speech"], ["--tool-call"], ["--reason", "silence"], ["--message", "a", "--reason", "silence"], ["--call-speech", "a", "--reason", "silence"],
    ["--call-end", "--reason", "off"], ["--unknown", "a", "--reason", "silence"], ["--call-end", "--reason", "bored"], ["--call-start", "--arg", "a=1"],
    ["--before-reply", "a", "--arg", "a=1"], ["--tool-call", "t", "--arg", "sans_valeur"], ["--after-reply", "a", "--choice", "oui"], ["--call-start", "--state", "[1]"],
    ["--unknown", "a", "--sender", "+228 90"]]) {
    for (const command of [["run", root], ["invoke", "accueil"]]) {
      const r = await technas([...command, ...argv]);
      assert.deepEqual([r.code, r.out, r.seen.length], [2, "", 0], `${command[0]} ${argv.join(" ")}`);
      assert.ok(r.err.startsWith("error: usage:") && r.err.trimEnd().endsWith(`fix: See the examples: technas ${command[0]} --help.`), r.err);
    }
  }
  const r = await technas(["run", root, "--call-end", "--reason", "bored"]);
  assert.ok(r.err.includes("--reason is one of hangup, silence, bot, handoff, limit, error"));
  for (const command of ["run", "invoke"]) {
    const help = (await technas([command, "--help"])).out;
    for (const word of ["--call-start", "--call-speech", "--call-end", "--reason", "--before-reply", "--tool-call", "--after-reply", "--unknown",
      `technas ${command} my_bot --call-speech "Où est ma commande ?"`, `technas ${command} my_bot --tool-call rembourser --arg montant=150`,
      `technas ${command} my_bot --after-reply "Votre commande part demain." --message "Où est ma commande ?"`]) assert.ok(help.includes(word), `${command}: ${word}`);
  }
  const help = (await technas(["--help"])).out;
  for (const word of ["--call-start", "--call-speech", "--call-end", "--before-reply", "--tool-call", "--after-reply", "--unknown"]) assert.ok(help.includes(word), word);
});

test("check: calls, the steps around the AI and the instructions are shown, and their rules are verified before anything is sent", async () => {
  const root = folder({ "bot.mjs": VOICE });
  let r = await technas(["check", root]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  // Les trois lignes entrent dans le tableau final, alignées avec les autres.
  for (const word of ["accueil is ready to deploy.", "  events       call.start, call.speech, call.end, ai.before_reply, ai.tool_call, ai.after_reply, ai.unknown\n",
    "  calls        your code answers each turn (onCallSpeech)\n",
    "  ai           your code steps in: before_reply, tool_call, after_reply, unknown\n", "  instructions yes\n"]) assert.ok(r.out.includes(word), word);
  assert.ok(!r.out.includes("Vouvoie"), "the text of the instructions is not printed");
  const found = JSON.parse((await technas(["check", root, "--json"])).out);
  assert.deepEqual([found.manifest.evenements, found.manifest.consignes, found.manifest.delai_s],
    [["call.start", "call.speech", "call.end", "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown"], "Vouvoie toujours.", 2]);
  r = await technas(["check", folder({ "bot.mjs": BOT })]);
  assert.ok(!r.out.includes("  calls ") && !r.out.includes("  ai "), "a bot without them shows nothing about them");

  const broken = async (source, ...words) => {
    for (const command of ["check", "deploy"]) {
      const c = await technas([command, folder({ "bot.mjs": source })]);
      assert.deepEqual([c.code, c.out, c.seen.length], [1, "", 0], command);
      assert.ok(c.err.startsWith("error: invalid_function:") && c.err.trimEnd().endsWith("fix: Fix each line listed, then run: technas check."), c.err);
      for (const word of words) assert.ok(c.err.includes(word), `${word}: ${c.err}`);
    }
  };
  const head = 'import { Bot, Reply, Say } from "technas/bot";\n';
  const tail = "\nexport const handle = bot.handle;\n";
  await broken(`${head}const bot = new Bot("accueil");\nbot.onCallStart(() => "Bonjour.");${tail}`, "bot.onCallStart but no bot.onCallSpeech", "nobody would answer");
  await broken(`${head}const bot = new Bot("accueil");\nbot.onCallEnd(() => "Merci.");${tail}`, "bot.onCallEnd but no bot.onCallSpeech");
  await broken(`${head}const bot = new Bot("accueil", { timeout: 10 });\nbot.onCallSpeech(() => "Oui.");${tail}`, "answers calls", "6 seconds at most");
  await broken(`${head}const bot = new Bot("accueil", { timeout: 10 });\nbot.onToolCall((call) => call.allow());${tail}`, "steps in around the AI", "6 seconds at most");
  await broken(`${head}const bot = new Bot("accueil");\nbot.beforeReply(() => {});\nbot.instructions("x".repeat(2001));${tail}`, "2001 characters", "2000 at most");
  await broken(`${head}const bot = new Bot("accueil");\nbot.beforeReply(() => {});\nbot.instructions("a");\nbot.instructions("b");${tail}`, "bot.instructions is already set");
  await broken(`${head}const bot = new Bot("accueil");\nbot.onCallSpeech(() => new Say("x".repeat(601)));\nnew Say("x".repeat(601));${tail}`, "601 characters", "600 at most");

  // Un handle nu (sans objet Bot) : le manifeste écrit à la main suit les mêmes règles.
  const bare = (manifest) => folder({ "technas.json": JSON.stringify({ nom: "nu", runtime: "node", entree: "bot.mjs", ...manifest }), "bot.mjs": "export const handle = () => ({});\n" });
  let error = await refused(check(bare({ evenements: ["call.start", "call.end"] })), "invalid_function");
  assert.ok(error.defects[0].includes('"call.start" needs "call.speech"'));
  error = await refused(check(bare({ evenements: ["call.speech"], delai_s: 8 })), "invalid_function");
  assert.ok(error.defects[0].includes("6 seconds at most"));
  error = await refused(check(bare({ evenements: ["ai.unknown"], consignes: "x".repeat(2001) })), "invalid_function");
  assert.ok(error.defects[0].includes("`consignes`"));
  const fine = await check(bare({ evenements: ["whatsapp.message", "call.speech", "ai.before_reply"], delai_s: 6, consignes: "Vouvoie toujours." }));
  assert.deepEqual([fine.bot, fine.manifest.consignes], [false, "Vouvoie toujours."]);
});

test("the archive REALLY answers a call and the AI steps where no SDK is installed", async () => {
  const archive = await pack(folder({ "bot.mjs": VOICE }));
  assert.deepEqual(hosted(archive, { type: "call.speech", call: "c1", text: "Bonjour", turn: 2, elapsed: 5, from: "22890000000", state: { turns: 1 } }).answer,
    { dire: "Tour 2 : Bonjour", actions: [{ type: "texte", texte: "Le suivi :" }, { type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://exemple.com/c/42" }], etat: { turns: 2 } });
  assert.deepEqual(hosted(archive, { type: "ai.tool_call", tool: "rembourser", arguments: { montant: 150 }, text: "a", from: "22890000000", state: {} }).answer,
    { decision: "refuser", raison: "Une personne s'en charge." });
  assert.deepEqual(hosted(archive, { type: "call.end", call: "c1", reason: "silence", duration: 30, turns: 0, transcript: [], from: "22890000000", state: {} }).answer, {});
});

// ---- ctx.db sur cette machine --------------------------------------------------------------------

const NOTES = `import { Bot } from "technas/bot";
import { Where } from "technas/db";
const bot = new Bot("notes", { fallback: "Un instant." });
bot.onMessage(async (message, ctx) => {
  const notes = ctx.db.collection("notes");
  if (message.text === "oublie") return String(await ctx.db.forgetPerson());
  if (message.text === "tout") {
    await ctx.db.cache.set("vu", { n: 1 });
    await ctx.db.graph.mergeEdge(["Eleve", "awa"], "SUIT", ["Cours", "b1"]);
    return "ok";
  }
  if (message.text === "relis") return JSON.stringify([await ctx.db.cache.get("vu"), (await ctx.db.graph.neighbors(["Eleve", "awa"])).map((n) => n.key)]);
  const kept = await notes.insert({ text: message.text });
  if (message.text === "boum") throw new Error("tombé");
  return (await notes.count()) + " " + kept.id.slice(8).replace(/^0+/, "");
});
export const handle = bot.handle;
`;
const said = (result) => (assert.ok(result.ok, result.logs), result.response.actions[0].texte);

test("ctx.db works in a local run and is kept for the next one", async () => {
  const root = folder({ "bot.mjs": NOTES });
  assert.equal(said(await run(root, messageEvent("un"))), "1 1");
  assert.equal((await run(root, messageEvent("boum"))).ok, false);        // what was kept before the crash stays, as on Technas
  assert.equal(said(await run(root, messageEvent("trois"))), "3 3");      // and the ids keep growing
  assert.equal(said(await run(root, messageEvent("quatre", { from: "33600000000" }))), "4 4");
  assert.equal(said(await run(root, messageEvent("oublie"))), "3");       // only the documents of this person
  assert.equal(readFileSync(join(root, ".technas", ".gitignore"), "utf8"), "*\n");
  assert.equal(existsSync(join(root, ".technas", "db.sqlite")), false);
});

test("the cache and the graph are kept too, and a broken file starts empty", async () => {
  const root = folder({ "bot.mjs": NOTES });
  assert.equal(said(await run(root, messageEvent("tout"))), "ok");
  assert.equal(said(await run(root, messageEvent("relis"))), '[{"n":1},["b1"]]');
  writeFileSync(join(root, ".technas", "db.json"), "{");
  assert.equal(said(await run(root, messageEvent("un"))), "1 1");
});
