// Ce qui se passe sur la machine du développeur : le manifeste lu dans l'objet Bot, l'archive et ce qu'elle
// embarque, `run`, `check`, `guide`, `init --more`, les paquets installés, le SDK dans le bot. Aucun appel réseau.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { TechnasError, check, messageEvent, pack, readManifest, responseDefects, run, toolEvent } from "../src/functions.js";
import { GUIDE, commandHelp, guideText } from "../src/guide.js";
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
  assert.deepEqual(Object.keys(files), ["bot.mjs", "lib/util.mjs", "node_modules/technas/bot.mjs", "node_modules/technas/package.json", "technas.json"]);
  assert.ok(files["node_modules/technas/bot.mjs"].equals(readFileSync(join(REPO, "src/bot.mjs"))), "the very file of the SDK");
  const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  assert.deepEqual(JSON.parse(files["node_modules/technas/package.json"]), { name: "technas", version: pkg.version, type: "module", exports: { "./bot": "./bot.mjs" } });
  assert.ok((await pack(root)).equals(await pack(root)), "the same folder always gives the same archive");
});

test("the archive REALLY works: unzipped where no SDK is installed, the launcher gets its answers", async () => {
  const archive = await pack(folder({ "bot.mjs": BOT }));
  let r = hosted(archive, { type: "whatsapp.message", id: "wamid.1", text: "42", choice: null, from: "22890000000", name: "Awa", country: "TG",
    language: "fr", timezone: "Africa/Lome", now: 1797000000, state: {} });
  assert.deepEqual(r.answer, { actions: [{ type: "texte", texte: "Commande 42 : en préparation." },
    { type: "choix", texte: "On vous livre ?", options: [{ id: "oui", titre: "Oui" }, { id: "non", titre: "Non" }] }], etat: null });
  assert.ok(r.lines.includes("LOG message 42 de 22890000000"));
  assert.deepEqual(responseDefects("whatsapp.message", r.answer), []);
  r = hosted(archive, { type: "whatsapp.message", text: "Oui", choice: "oui", from: "22890000000", name: "Awa", state: {} });
  assert.deepEqual(r.answer, { actions: [{ type: "texte", texte: "C'est noté." }], etat: null });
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
  assert.deepEqual(Object.keys(files), ["bot.mjs", "node_modules/autre/index.js", "node_modules/technas/bot.mjs", "node_modules/technas/package.json", "technas.json"]);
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
  assert.ok(r.code === 0 && r.out.includes("bare handle(event, ctx)"));
});

// ---- technas run ----------------------------------------------------------------------------------

test("run: a message, a tool, a choice, on this machine, without a key and without a call", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["run", root, "--message", "42"]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  assert.ok(r.out.startsWith("ok  local  ") && r.out.includes('"texte": "Commande 42 : en préparation."') && r.out.includes("logs:\n  message 42 de 22890000000"));
  r = await technas(["run", root, "--tool", "etat_commande", "--arg", "numero=42", "--arg", "colis=3", "--json"]);
  assert.deepEqual([JSON.parse(r.out).response, JSON.parse(r.out).version, JSON.parse(r.out).state], [{ contenu: { numero: "42", colis: 3, etat: "en préparation" } }, null, null]);
  r = await technas(["run", root, "--choice", "oui", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response.actions, [{ type: "texte", texte: "C'est noté." }]);
  r = await technas(["run", root, "--message", "heure", "--from", "33612345678", "--json"]);
  assert.equal(JSON.parse(r.out).response.actions[0].texte, "Africa/Lome fr true");
  r = await technas(["run", root, "--tool", "etat_commande", "--json"]);
  assert.ok(r.code === 0 && JSON.parse(r.out).response.contenu.includes("`numero` is required"), "wrong arguments are told to the AI");

  assert.deepEqual(await run(root, toolEvent("etat_commande", { numero: "7" })),
    { ok: true, outcome: "ok", version: null, ms: (await run(root, toolEvent("etat_commande", { numero: "7" }))).ms, response: { contenu: { numero: "7", colis: 1, etat: "en préparation" } }, logs: "", state: null });
  await refused(run(root, { text: "sans type" }), "invalid_request");
});

test("run keeps the memory of the conversation in .technas/state.json, per number", async () => {
  const root = folder({ "bot.mjs": BOT });
  const play = async (...argv) => JSON.parse((await technas(["run", root, ...argv, "--json"])).out);
  assert.deepEqual((await play("--message", "compte")).state, { n: 1 });
  assert.equal((await play("--message", "compte")).response.actions[0].texte, "tour 2");
  assert.equal((await play("--message", "compte", "--from", "33612345678")).response.actions[0].texte, "tour 1", "another number, another memory");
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
  assert.ok(r.out.startsWith("crash  local") && r.out.includes("MissingSecret") && r.out.includes("technas secrets set suivi_commande CLE_API"));
  r = await technas(["run", root, "--message", "cle", "--secret", "sk_tres_secret_9f3a"]);
  assert.ok(r.code === 2 && !(r.out + r.err).includes("sk_tres_secret_9f3a"));
});

test("run: a crash, an answer Technas would refuse and a run that is too slow exit 1 and say why", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["run", root, "--message", "boum"]);
  assert.equal(r.code, 1);
  assert.ok(r.out.startsWith("crash  local") && r.out.includes("RangeError: le code est tombé") && r.out.includes("message boum"));
  const bare = (body) => folder({ "technas.json": JSON.stringify({ nom: "nu", runtime: "node", entree: "bot.mjs", delai_s: 1 }), "bot.mjs": `export async function handle(event) { ${body} }\n` });
  r = await technas(["run", bare('return { actions: [{ type: "lien", texte: "Seul", bouton: "Ouvrir", url: "https://a.b" }] };'), "--message", "a", "--json"]);
  assert.deepEqual([r.code, JSON.parse(r.out).outcome], [1, "invalid_response"]);
  assert.ok(JSON.parse(r.out).logs.includes("at least one texte, humain or choix"));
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
  wrong({ actions: [{ type: "media" }] }, "type among");
  wrong({ actions: [{ type: "texte", texte: "x".repeat(3501) }] }, "3500");
  wrong({ actions: [{ type: "humain" }] }, "humain");
  wrong({ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "oui", titre: "Oui" }] }, text] }, "LAST");
  wrong({ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "a", titre: "A" }, { id: "a", titre: "B" }] }] }, "choix");
  wrong({ actions: [text, ...Array(3).fill({ type: "lien", texte: "a", bouton: "b", url: "https://a.b" })] }, "2 links");
  wrong({ actions: [text], etat: { gros: "x".repeat(4100) } }, "4096");
  wrong({ actions: [text], gros: "x".repeat(65 * 1024) }, "64 KB");
  fine({ contenu: [1] }, "connector.tool");
  wrong({}, "`contenu`", "connector.tool");
  wrong({ contenu: "a", liens: [{ texte: "a", bouton: "b", url: "http://a.b" }] }, "`liens`", "connector.tool");
});

// ---- technas check --------------------------------------------------------------------------------

test("check: everything deploy checks, nothing sent, exit 0 or 1", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["check", root]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  for (const word of ["suivi_commande is ready to deploy. Nothing was sent.", "written with a Bot object", "events: whatsapp.message, connector.tool",
    "tools: etat_commande", "timeout: 2 s", "time zone: Africa/Lome", "archive: 4 files", `technas deploy ${root}`]) assert.ok(r.out.includes(word), word);
  r = await technas(["check", root, "--json"]);
  const data = JSON.parse(r.out);
  assert.deepEqual([data.ok, data.bot, data.sdk, data.manifest.nom, data.files.length, data.bytes > 1000, "archive" in data], [true, true, false, "suivi_commande", 4, true, false]);

  const broken = folder({ "bot.mjs": BOT.replace("export const handle = bot.handle;", "") });
  r = await technas(["check", broken]);
  assert.deepEqual([r.code, r.out, r.seen.length], [1, "", 0]);
  assert.ok(r.err.startsWith("error: invalid_function:") && r.err.includes("- bot.mjs builds a Bot but does not export its handle"));
  r = await technas(["check", broken, "--json"]);
  assert.equal(JSON.parse(r.err).error.code, "invalid_function");
  assert.equal(JSON.parse(r.err).error.defects.length, 1);
  r = await technas(["deploy", broken]);
  assert.deepEqual([r.code, r.seen.length], [1, 0], "deploy sends nothing either");
});

// ---- technas guide, et l'aide ---------------------------------------------------------------------

test("guide --json: commands, options, classes, limits and errors, as data", async () => {
  const r = await technas(["guide", "--json"]);
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  const guide = JSON.parse(r.out);
  assert.deepEqual(guide, JSON.parse(JSON.stringify(GUIDE)));
  assert.deepEqual(Object.keys(guide), ["package", "version", "summary", "steps", "commands", "globalOptions", "exitCodes", "classes", "runtime", "limits", "errors", "wire"]);
  assert.equal(guide.version, JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version);
  assert.deepEqual(guide.commands.map((c) => c.name), ["guide", "init", "run", "check", "deploy", "list", "versions", "rollback", "secrets set", "secrets unset",
    "secrets list", "logs", "invoke", "remove"]);
  for (const command of guide.commands) {
    assert.ok(command.usage.startsWith(`technas ${command.name}`) && command.summary && command.examples.length >= 1 && typeof command.network === "boolean", command.name);
    for (const example of command.examples) assert.ok(example.includes(`technas ${command.name}`), example);
    for (const option of command.options) assert.ok(option.flag && option.description, command.name);
  }
  assert.deepEqual(guide.classes.map((c) => c.name), ["Bot", "Message", "Reply", "Context", "t", "ToolResult", "Choice / Link", "Errors"]);
  for (const error of guide.errors) assert.ok(error.code && error.where && error.meaning && error.remedy, error.code);
  for (const code of ["invalid_function", "runtime_missing", "not_found", "unavailable", "invalid_secret", "usage", "invalid_reply", "invalid_tool", "invalid_state",
    "missing_secret", "sdk_off", "outcome crash", "outcome timeout", "outcome invalid_response"]) assert.ok(guide.errors.some((e) => e.code === code), code);
  const limits = Object.fromEntries(guide.limits.map((l) => [l.name, l.value]));
  assert.ok(limits.archive.includes("10 MB") && limits.archive.includes("5,000 files") && limits.memory.includes("128 MB") && limits["conversation state"].includes("4,096"));
  const where = guide.runtime.join(" ");
  for (const word of ["Node 22", "Python 3.13", "128 MB", "Standard library only", "universal time", "ctx.now()", ".technas/deps", "sdk: true", "same quotas, same credits",
    "30 seconds at most, 6 seconds when it has tools", "technas mcp", "python"]) assert.ok(where.includes(word), word);
});

test("guide: the text names every class, command, limit and error, and reads without a network", async () => {
  const r = await technas(["guide"]);
  assert.deepEqual([r.code, r.out, r.seen.length], [0, `${guideText()}\n`, 0]);
  for (const word of ["technas init my_bot --more", "bot.onMessage(", "bot.onChoice(", "bot.tool(", "export const handle = bot.handle;", "Reply.choices(", "ctx.state",
    "ctx.now()", "ctx.secret(name)", "ctx.technas", "t.enum(", "ToolResult", "MissingSecret", "technas rollback", "technas secrets set", "--no-key", "--no-cache",
    "invalid_function", "Do: ", "WIRE FORMAT", "\"etat\"", "exit codes"]) assert.ok(r.out.includes(word), word);
  assert.ok(Math.max(...r.out.split("\n").filter((l) => !/^ {2}(technas\.json:|receives|returns|technas |context|new Bot\(|exit codes)|^Errors:/.test(l)).map((l) => l.length)) <= 110);
  assert.deepEqual(["AWS", "Lambda", "Amazon", "\u2014"].filter((w) => r.out.includes(w)), []);
});

test("each command has its own --help, with examples; `technas mcp` says where it lives", async () => {
  for (const { name, examples } of GUIDE.commands) {
    const r = await technas([...name.split(" "), "--help"]);
    assert.deepEqual([r.code, r.err, r.out], [0, "", commandHelp(name)], name);
    assert.ok(r.out.startsWith(`usage: technas ${name}`) && r.out.includes("examples:") && r.out.includes(examples[0]), name);
  }
  assert.ok((await technas(["run", "--help"])).out.includes("--secret KEY=VALUE") && (await technas(["deploy", "-h"])).out.includes("--no-key"));
  let r = await technas(["--help"]);
  assert.ok(r.out.includes("New here? Run: technas guide") && r.out.indexOf("technas guide") < r.out.indexOf("commands") + 400);
  r = await technas(["mcp"]);
  assert.ok(r.code === 1 && r.err.includes("python command") && r.err.includes("pip install") && r.err.includes("technas guide --json"));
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
  assert.deepEqual(readdirSync(root).sort(), ["bot.mjs", "bot.test.mjs", "package.json", "technas.json"]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, "technas.json"), "utf8")), { runtime: "node", entree: "bot.mjs" });
  assert.deepEqual(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies, {});
  const source = readFileSync(join(root, "bot.mjs"), "utf8");
  // Chaque cas du contrat est montré.
  for (const word of ['new Bot("boutique"', "Reply.text(", ".text(", ".link(", "Reply.handoff(", ".handoff(", "Reply.choices(", "bot.onChoice(", "ctx.state", "ctx.clearState()",
    "ctx.now()", "t.string(", "t.enum(", "t.boolean(", "t.integer(", ".optional()", ".default(", "new ToolResult(", "ctx.secret(", "ctx.log(", "ctx.remaining()", "fetch(",
    "catch (error)", "MissingSecret", "sdk: true", "ctx.technas.pay.payments.create(", "checkoutUrl", "ctx.technas.llm.chat(", "network:", "timezone:", "export const handle = bot.handle;"]) {
    assert.ok(source.includes(word), `${word} is not shown`);
  }
  assert.ok(!source.includes("memoire") && !source.includes('"actions"'));

  r = await technas(["check", root, "--json"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  const found = JSON.parse(r.out);
  assert.deepEqual([found.manifest.nom, found.manifest.outils.map((o) => o.nom), found.manifest.delai_s, found.manifest.reseau, found.sdk],
    ["boutique", ["etat_commande", "frais_livraison"], 5, ["api.example.com"], true]);

  const play = async (...argv) => JSON.parse((await technas(["run", root, ...argv, "--json"])).out);
  assert.deepEqual((await play("--message", "livraison")).state, { step: "waiting_number" });
  const asked = await play("--message", "42");
  assert.deepEqual(asked.response.actions.at(-1).options.map((o) => o.id), ["oui", "non"]);
  assert.deepEqual((await play("--choice", "oui")).response, { actions: [{ type: "texte", texte: "C'est noté : la commande 42 part en livraison." }], etat: null });
  assert.equal((await play("--message", "conseiller")).response.actions[0].type, "humain");
  assert.equal((await play("--tool", "frais_livraison", "--arg", "ville=Lomé", "--arg", "express=true")).response.contenu.frais, 2000);
  const lost = await play("--message", "42");     // sans le secret CLE_API : l'erreur est attrapée, le bot choisit son repli
  assert.deepEqual([lost.ok, lost.response.actions.at(-1).type, lost.logs.includes("technas secrets set boutique CLE_API")], [true, "humain", true]);

  const tests = spawnSync(process.execPath, ["--test"], { cwd: root, env: ENV, encoding: "utf8" });
  assert.equal(tests.status, 0, tests.stdout + tests.stderr);
  assert.ok(/pass 8\b/.test(tests.stdout) && /fail 0\b/.test(tests.stdout), tests.stdout);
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
      "node_modules/technas/package.json", "package-lock.json", "package.json", "technas.json"]);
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
  assert.equal(r.answer.actions[0].texte, "accounts,functions,llm,pay,speech,whatsapp");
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
  assert.ok(r.code === 0 && r.seen.length === 1 && !r.out.includes("TECHNAS_SECRET"), "--no-key leaves it to you");

  r = await technas(["deploy", folder({ "bot.mjs": BOT })], { reply: reply([]) });
  assert.equal(r.seen.length, 1, "a bot without the SDK receives no key");
});

test("run gives ctx.technas the TECHNAS_SECRET of this machine, and only to a bot built with the SDK", async () => {
  const root = folder({ "bot.mjs": SDK_BOT });
  let r = await technas(["run", root, "--message", "produits", "--json"], { env: { TECHNAS_SECRET: SECRET } });
  assert.deepEqual([r.code, JSON.parse(r.out).response.actions[0].texte], [0, "accounts,functions,llm,pay,speech,whatsapp"]);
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
  await withEnv({ PYTHONPATH: join(tmp, "vide") }, async () => {
    const error = await refused(check(py()), "invalid_function");
    assert.ok(error.defects[0].includes("No module named 'technas") && error.defects[0].includes('pip install "technas>=0.6.0"'), error.defects[0]);
  });
  await withEnv({ TECHNAS_PYTHON: join(tmp, "pas-de-python-ici") }, async () => {
    const r = await technas(["check", py()]);
    assert.deepEqual([r.code, r.out], [1, ""]);
    assert.ok(r.err.startsWith("error: runtime_missing: Python 3 was not found") && r.err.includes("https://www.python.org/downloads/"));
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
