// La commande sur un terminal et hors terminal : couleurs coupées par chaque règle, `--json` intact, la conversation
// de `run` et `invoke`, `--raw`, les étapes de `check` et `deploy`, `init` avec et sans questions, `logs --follow`,
// l'aide groupée, le guide, `technas chat`, et les refus qui proposent la constante. Aucun réseau, aucun terminal réel.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { GUIDE, commandHelp, guideText } from "../src/guide.js";
import { strip } from "../src/tui.js";
import { technas } from "./helpers.mjs";

const ESC = "\u001b";
const tmp = mkdtempSync(join(tmpdir(), "technas-terminal-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const REPO = new URL("../", import.meta.url);
const read = (name) => readFileSync(new URL(name, REPO), "utf8");

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

const BOT = `import { Bot, Choice, Language, Reply, Timezone, t } from "technas/bot";
const bot = new Bot("suivi_commande", { fallback: "Un instant.", timeout: 2, timezone: Timezone.AFRICA_LOME, language: Language.FR });
bot.onMessage((message, ctx) => {
  ctx.log("message", message.text);
  if (message.text === "boum") throw new RangeError("le code est tombé");
  if (message.text === "conseiller") return Reply.handoff("Je préviens l'équipe.");
  if (message.text === "livraison") { ctx.state.step = "waiting_number"; return "Quel numéro ?"; }
  return Reply.text("Commande " + message.text + " : en préparation.")
    .link("Suivre ma commande", { button: "Ouvrir", url: "https://example.com/c/" + message.text })
    .choices("On vous livre ?", new Choice("oui", "Oui, livrez-moi"), new Choice("non", "Non merci"));
});
bot.onChoice("oui", (message, ctx) => { ctx.clearState(); return "C'est noté."; });
bot.tool("etat_commande", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro") } },
  ({ numero }) => ({ numero, etat: "en préparation" }));
export const handle = bot.handle;
`;
const FUNCTION = { name: "suivi_commande", runtime: "node", version: 3, events: ["whatsapp.message", "connector.tool"], tools: ["etat_commande"],
  timeout_s: 2, memory_mb: 128, fallback: "Un instant.", updated_at: 1797000000, versions: [], secrets: [] };

async function inside(directory, work) {
  const before = process.cwd();
  process.chdir(directory);
  try {
    return await work();
  } finally {
    process.chdir(before);
  }
}

// ---- Les couleurs, de bout en bout -------------------------------------------------------------------

test("on a terminal the command is coloured; each rule cuts it, and the lines stay the same", async () => {
  const root = folder({ "bot.mjs": BOT });
  const plain = (await technas(["run", root, "--message", "42"])).out.replace(/\d+ ms/, "N ms");
  assert.ok(!plain.includes(ESC) && !plain.includes("\r"), "in a pipe: no control character");
  const coloured = (await technas(["run", root, "--message", "42"], { outTty: true })).out;
  assert.ok(coloured.includes(`${ESC}[1mTest${ESC}[0m ${ESC}[2m›${ESC}[0m 42`) && coloured.includes(`${ESC}[32mok${ESC}[0m`) && coloured.includes(`${ESC}[1m[Ouvrir]${ESC}[0m https://example.com/c/42`));
  assert.equal(strip(coloured).replace(/\d+ ms/, "N ms"), plain, "the coloured output is the plain one plus the sequences");

  for (const [name, options] of [["NO_COLOR", { env: { NO_COLOR: "1" } }], ["TERM=dumb", { env: { TERM: "dumb" } }], ["CI", { env: { CI: "true" } }],
    ["TECHNAS_PLAIN", { env: { TECHNAS_PLAIN: "1" } }], ["TECHNAS_PLAIN forced", { env: { TECHNAS_PLAIN: "1", FORCE_COLOR: "1" } }]]) {
    const r = await technas(["run", root, "--message", "42"], { outTty: true, ...options });
    assert.equal(r.out.replace(/\d+ ms/, "N ms"), plain, name);
  }
  assert.equal((await technas(["run", root, "--message", "42", "--no-color"], { outTty: true })).out.replace(/\d+ ms/, "N ms"), plain, "--no-color");
  assert.ok((await technas(["run", root, "--message", "42"], { env: { FORCE_COLOR: "1" } })).out.includes(`${ESC}[32mok${ESC}[0m`), "FORCE_COLOR=1 colours a pipe");
  assert.ok((await technas(["run", root, "--message", "42"], { env: { FORCE_COLOR: "1", CI: "true" } })).out.includes(`${ESC}[32mok`), "and CI");
});

test("--json is never touched: the same bytes on a terminal, forced or not, and --no-color changes nothing", async () => {
  const root = folder({ "bot.mjs": BOT });
  const data = (await technas(["check", root, "--json"])).out;
  assert.deepEqual(Object.keys(JSON.parse(data)), ["ok", "manifest", "archive", "bot", "sdk", "files", "bytes", "unpackedBytes", "warnings"]);
  for (const options of [{ outTty: true }, { outTty: true, env: { FORCE_COLOR: "1" } }, { env: { FORCE_COLOR: "1" } }, { outTty: true, env: { TECHNAS_PLAIN: "1" } }]) {
    assert.equal((await technas(["check", root, "--json"], options)).out, data);
  }
  assert.equal((await technas(["check", root, "--json", "--no-color"], { outTty: true })).out, data);
  const ran = await technas(["run", root, "--message", "42", "--json"], { outTty: true, errTty: true, env: { FORCE_COLOR: "1" } });
  assert.deepEqual(Object.keys(JSON.parse(ran.out)), ["ok", "outcome", "version", "ms", "response", "logs", "state"]);
  assert.ok(!ran.out.includes(ESC) && !ran.out.includes("›"));
  // Les erreurs aussi sont des données.
  const failed = await technas(["check", join(tmp, "nulle_part"), "--json"], { outTty: true, errTty: true, env: { FORCE_COLOR: "1" } });
  assert.deepEqual([failed.code, failed.out, Object.keys(JSON.parse(failed.err).error)], [1, "", ["code", "message", "defects", "fix"]]);
  assert.ok(!failed.err.includes(ESC));
  // Un dépôt en --json : ni étape, ni phrase de fin.
  const deployed = await technas(["deploy", root, "--json"], { outTty: true, reply: () => ({ status: 200, body: FUNCTION }) });
  assert.deepEqual(Object.keys(JSON.parse(deployed.out)), ["name", "runtime", "version", "events", "tools", "timeoutS", "memoryMb", "fallback", "instructions", "media", "updatedAt", "versions", "secrets"]);
  assert.ok(deployed.out.startsWith("{\n") && !deployed.out.includes("✓"));
});

test("errors on a terminal: `error:` in red, the fix under it; in a pipe the same words without a sequence", async () => {
  const piped = await technas(["versions", "inconnue"], { reply: () => ({ status: 404, body: { code: "not_found", message: "No such function" } }) });
  assert.equal(piped.err, "error: not_found: No such function\nfix: See the names: technas list.\n");
  const drawn = await technas(["versions", "inconnue"], { errTty: true, env: { TECHNAS_NO_UPDATE_CHECK: "1" }, reply: () => ({ status: 404, body: { code: "not_found", message: "No such function" } }) });
  assert.ok(drawn.err.startsWith(`${ESC}[31merror:${ESC}[0m ${ESC}[1mnot_found:${ESC}[0m No such function\n`));
  assert.equal(strip(drawn.err), piped.err);
});

// ---- run et invoke : une conversation ----------------------------------------------------------------

test("run shows a conversation: the person, messages, a link, choices, a hand-off, the memory, then the state and the journal", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["run", root, "--message", "42", "--sender-name", "Awa"]);
  assert.deepEqual(r.out.replace(/\d+ ms/, "N ms").trimEnd().split("\n"), ["Awa › 42", "Bot › Commande 42 : en préparation.", "Bot › Suivre ma commande",
    "      [Ouvrir] https://example.com/c/42", "Bot › On vous livre ?", "      [ Oui, livrez-moi ]  [ Non merci ]", "ok · local · N ms", "logs:", "  message 42"]);
  r = await technas(["run", root, "--message", "livraison"]);
  assert.deepEqual(r.out.replace(/\d+ ms/, "N ms").trimEnd().split("\n"), ["Test › livraison", "Bot › Quel numéro ?", "memory · step=waiting_number", "ok · local · N ms", "logs:", "  message livraison",
    `memory kept in ${join(root, ".technas", "state.json")} for the next run (start over: --state '{}')`]);
  r = await technas(["run", root, "--choice", "oui"]);
  assert.deepEqual(r.out.trimEnd().split("\n").slice(0, 3), ["Test › [ oui ]", "Bot › C'est noté.", "memory · forgotten"]);
  assert.ok(r.out.trimEnd().endsWith("memory of the conversation: forgotten"));
  r = await technas(["run", root, "--message", "conseiller"]);
  assert.deepEqual(r.out.split("\n").slice(0, 3), ["Test › conseiller", "Bot › Je préviens l'équipe.", "      handed over to a person of your team"]);
  r = await technas(["run", root, "--tool", "etat_commande", "--arg", "numero=42"]);
  assert.deepEqual(r.out.replace(/\d+ ms/, "N ms").trimEnd().split("\n"), ["AI › etat_commande(numero=42)", "  numero: 42", "  etat: en préparation", "ok · local · N ms"]);
  r = await technas(["run", root, "--message", "boum"], { outTty: true });
  assert.ok(r.code === 1 && r.out.includes(`${ESC}[31mcrash${ESC}[0m · local`) && r.out.includes("RangeError"), "a crash is red");
});

test("--raw prints what the bot answered as it travels, and nothing else; --json stays the whole result", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["run", root, "--message", "livraison", "--raw"], { outTty: true });
  assert.deepEqual([r.code, JSON.parse(r.out)], [0, { actions: [{ type: "texte", texte: "Quel numéro ?" }], etat: { step: "waiting_number" } }]);
  assert.equal(r.out, `${JSON.stringify(JSON.parse(r.out), null, 2)}\n`, "no colour, no journal, no hint");
  r = await technas(["run", root, "--message", "boum", "--raw"]);
  assert.deepEqual([r.code, r.out], [1, "null\n"]);
  const answer = { ok: true, outcome: "ok", version: 3, ms: 41, response: { contenu: { numero: "42" } }, logs: "" };
  r = await technas(["invoke", "suivi_commande", "--tool", "etat_commande", "--arg", "numero=42", "--raw"], { reply: () => ({ status: 200, body: answer }) });
  assert.deepEqual([r.code, JSON.parse(r.out)], [0, { contenu: { numero: "42" } }]);
  r = await technas(["invoke", "suivi_commande", "--tool", "etat_commande", "--arg", "numero=42"], { reply: () => ({ status: 200, body: answer }) });
  assert.equal(r.out, "AI › etat_commande(numero=42)\n  numero: 42\nok · v3 · 41 ms\n");
  r = await technas(["invoke", "suivi_commande", "--message", "42", "--json"], { reply: () => ({ status: 200, body: answer }) });
  assert.deepEqual(JSON.parse(r.out), answer);
});

// ---- check et deploy : les étapes ---------------------------------------------------------------------

test("check and deploy in a pipe: one line per step, no control character, then the table", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["check", root]);
  let lines = r.out.split("\n");
  assert.ok(!r.out.includes(ESC) && !r.out.includes("\r"));
  assert.ok(/^✓ Read the bot · suivi_commande · node \(bot\.mjs\) · \d+ ms$/.test(lines[0]), lines[0]);
  assert.equal(lines[1], "✓ Install the packages · none to install");
  assert.ok(/^✓ Pack · █░░░░░░░ \d+\.\d KB of 10\.0 MB · 6 files · \d+ ms$/.test(lines[2]), lines[2]);
  assert.deepEqual([lines[3], lines[4], lines[5], lines.at(-2)], ["", "✓ suivi_commande is ready to deploy. Nothing was sent.", "  runtime   node (bot.mjs)", `Next: technas deploy ${root}`]);

  r = await technas(["deploy", root], { reply: () => ({ status: 200, body: FUNCTION }), io: { random: () => 0 } });
  lines = r.out.trimEnd().split("\n");
  assert.ok(/^✓ Send · \d+\.\d KB · \d+ ms$/.test(lines[3]) && lines[4] === "✓ Put in service · v3", r.out);
  assert.deepEqual(lines.slice(5), ["", "✓ Deployed suivi_commande · v3 · node", "  events    whatsapp.message, connector.tool", "  tools     etat_commande", "  timeout   2 s",
    "  team      none declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads", 'Try it: technas invoke suivi_commande --message "42"', "It is live. WhatsApp will not know what hit it."]);
});

test("the closing line of a deploy varies, is never data, and TECHNAS_PLAIN=1 cuts it", async () => {
  const root = folder({ "bot.mjs": BOT });
  const reply = () => ({ status: 200, body: FUNCTION });
  const last = async (random, options = {}) => (await technas(["deploy", root], { reply, io: { random: () => random }, ...options })).out.trimEnd().split("\n").at(-1);
  const said = new Set([await last(0), await last(0.2), await last(0.4), await last(0.6), await last(0.8), await last(0.999)]);
  assert.equal(said.size, 6, "six sentences, picked by chance");
  for (const sentence of said) assert.ok(!sentence.includes("—") && sentence.length < 80, sentence);
  assert.equal(await last(0, { env: { TECHNAS_PLAIN: "1" } }), 'Try it: technas invoke suivi_commande --message "42"');
  const data = await technas(["deploy", root, "--json"], { reply });
  for (const sentence of said) assert.ok(!data.out.includes(sentence));
});

test("check on a terminal: the steps are drawn live, and a step that fails stays in red above its fix", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["check", root], { outTty: true });
  assert.ok(r.out.startsWith(`\r${ESC}[2K⠋ Read the bot`), "the spinner first");
  assert.ok(r.out.includes(`\r${ESC}[2K${ESC}[32m✓${ESC}[0m Read the bot · ${ESC}[1msuivi_commande${ESC}[0m · node (bot.mjs) · ${ESC}[2m`) && r.out.includes(`${ESC}[32m✓${ESC}[0m Pack · █░░░░░░░ `));
  assert.ok(strip(r.out).includes("  runtime   node (bot.mjs)\n") && r.out.includes(`${ESC}[2mruntime  ${ESC}[0m node (bot.mjs)`), "the table: dim labels, plain values");

  const broken = folder({ "bot.mjs": BOT.replace("export const handle = bot.handle;", "") });
  r = await technas(["check", broken], { outTty: true, errTty: true, env: { TECHNAS_NO_UPDATE_CHECK: "1" } });
  assert.equal(r.code, 1);
  assert.ok(new RegExp(`\\r${ESC}\\[2K${ESC}\\[31m✗${ESC}\\[0m Read the bot · ${ESC}\\[2m\\d+ ms${ESC}\\[0m\\n$`).test(r.out), JSON.stringify(r.out));
  assert.ok(strip(r.err).startsWith("error: invalid_function:") && strip(r.err).trimEnd().endsWith("fix: Fix each line listed, then run: technas check."));
  // Hors terminal, une commande qui échoue n'écrit que son erreur.
  r = await technas(["check", broken]);
  assert.deepEqual([r.code, r.out], [1, ""]);
});

test("check refuses an unknown time zone or language with the closest constant, and too long a timeout with the value to write", async () => {
  const check = async (from, to) => {
    const r = await technas(["check", folder({ "bot.mjs": BOT.replace(from, to) })]);
    assert.deepEqual([r.code, r.out], [1, ""]);
    return r.err;
  };
  let err = await check("Timezone.AFRICA_LOME", '"Africa/Lomé"');
  assert.ok(err.startsWith("error: invalid_function:") && err.includes('received "Africa/Lomé". Did you mean Timezone.AFRICA_LOME? Write timezone: Timezone.AFRICA_LOME.'), err);
  err = await check("Timezone.AFRICA_LOME", '"Paris"');
  assert.ok(err.includes("Did you mean Timezone.EUROPE_PARIS?"), err);
  err = await check("Language.FR", '"FR"');
  assert.ok(err.includes('received "FR". Did you mean Language.FR? Write language: Language.FR.'), err);
  err = await check("timeout: 2", "timeout: 10");
  assert.ok(err.includes("A bot with tools has 6 seconds at most, for the whole bot, messages included") && err.includes("build it with { timeout: 6 }"), err);
  err = await check("timeout: 2", "timeout: 45");
  assert.ok(err.includes("you choose, from 1 to 30, received 45. Write timeout: 30."), err);
  // Une chaîne connue reste acceptée, comme en 0.6.0 ; un décalage fixe part sur le fil avec le signe de la norme.
  let r = await technas(["check", folder({ "bot.mjs": BOT.replace("Timezone.AFRICA_LOME", '"Europe/Paris"').replace("Language.FR", '"en"') }), "--json"]);
  assert.deepEqual([JSON.parse(r.out).manifest.fuseau, JSON.parse(r.out).manifest.langue], ["Europe/Paris", "en"]);
  r = await technas(["check", folder({ "bot.mjs": BOT.replace("Timezone.AFRICA_LOME", "Timezone.offset(1)").replace("Language.FR", "Language.FR_FR") }), "--json"]);
  assert.deepEqual([JSON.parse(r.out).manifest.fuseau, JSON.parse(r.out).manifest.langue], ["Etc/GMT-1", "fr-FR"]);
});

// ---- init ---------------------------------------------------------------------------------------------

test("init --more without a name creates mon_bot_exhaustif: its tree, a second file, and the next commands in their frame", async () => {
  const home = mkdtempSync(join(tmp, "init-"));
  const r = await inside(home, () => technas(["init", "--more"]));
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(r.out.trimEnd().split("\n"), ["Technas · bot mon_bot_exhaustif · node, the complete model", "", "mon_bot_exhaustif/", "├─ technas.json", "├─ bot.mjs", "├─ boutique/",
    "│  └─ livraison.mjs", "├─ bot.test.mjs", "└─ package.json", "", "Next", '│ Try it here: technas run mon_bot_exhaustif --message "livraison"', "│ Talk to it:  technas chat mon_bot_exhaustif",
    "│ Check it:    technas check mon_bot_exhaustif", "│ Deploy it:   technas deploy mon_bot_exhaustif", "│ Its tests:   node --test   (in the folder, with technas installed in the project)",
    "│ Everything:  technas guide"]);
  const source = readFileSync(join(home, "mon_bot_exhaustif", "bot.mjs"), "utf8");
  assert.ok(source.includes('new Bot("mon_bot_exhaustif", {') && source.includes('from "./boutique/livraison.mjs"'));
  assert.equal(JSON.parse(readFileSync(join(home, "mon_bot_exhaustif", "package.json"), "utf8")).name, "mon_bot_exhaustif");
  // Avec un dossier ou un nom, rien ne change : le dossier donné, le nom donné.
  await inside(home, () => technas(["init", "--more", "--name", "stock"]));
  assert.ok(readFileSync(join(home, "bot.mjs"), "utf8").includes('new Bot("stock", {') && existsSync(join(home, "boutique", "livraison.mjs")));
});

test("init asks nothing outside a terminal, nor with an argument on a terminal", async () => {
  const home = mkdtempSync(join(tmp, "init-"));
  // Pas un terminal : `technas init` écrit ici, comme en 0.6.0, sans rien demander.
  let r = await inside(home, () => technas(["init"]));
  assert.ok(r.code === 0 && !r.out.includes("?") && readdirSync(home).sort().join() === "bot.mjs,technas.json");
  // Un terminal, mais un argument : les touches tapées ne sont pas lues.
  const typed = ["autre\r", "\r", "\r"];
  r = await technas(["init", join(home, "donne")], { outTty: true, keys: typed, env: { NO_COLOR: "1" } });
  assert.ok(r.code === 0 && !r.out.includes("?") && existsSync(join(home, "donne", "bot.mjs")) && !existsSync(join(home, "autre")));
  for (const argv of [["init", "--runtime", "node"], ["init", "--name", "stock"], ["init", "--more"], ["init", "--json"]]) {
    const where = mkdtempSync(join(tmp, "init-"));
    r = await inside(where, () => technas(argv, { outTty: true, keys: typed, env: { NO_COLOR: "1" } }));
    assert.ok(r.code === 0 && !r.out.includes("? Name"), argv.join(" "));
    assert.ok(!existsSync(join(where, "autre")), argv.join(" "));
  }
  // Un terminal en CI, ou TECHNAS_PLAIN=1 : pas de question non plus.
  for (const env of [{ CI: "true" }, { TECHNAS_PLAIN: "1" }]) {
    const where = mkdtempSync(join(tmp, "init-"));
    r = await inside(where, () => technas(["init"], { outTty: true, keys: typed, env }));
    assert.ok(r.code === 0 && existsSync(join(where, "bot.mjs")) && !existsSync(join(where, "autre")));
  }
});

test("init on a terminal, without argument: three questions, answered with the keyboard", async () => {
  const home = mkdtempSync(join(tmp, "init-"));
  // Un nom refusé puis le bon, node (entrée), le modèle complet (flèche droite puis entrée).
  let r = await inside(home, () => technas(["init"], { outTty: true, keys: ["Ma Boutique\r", "ma_boutique\r", "\r", `${ESC}[C\r`], env: { NO_COLOR: "1" } }));
  assert.deepEqual([r.code, r.err], [0, ""]);
  const shown = r.out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, ""));
  assert.deepEqual(shown.slice(0, 4), ["Technas · a new bot", "✓ Name of the bot · ma_boutique", "✓ Language · node", "✓ Model · complete"]);
  assert.ok(r.out.includes(`! a lowercase letter, then 1 to 31 lowercase letters, digits or underscores`) && r.out.includes("? Model  [ simple ]  [▸complete ]  [ menu ]"));
  assert.deepEqual(readdirSync(join(home, "ma_boutique")).sort(), ["bot.mjs", "bot.test.mjs", "boutique", "package.json", "technas.json"]);
  assert.ok(readFileSync(join(home, "ma_boutique", "bot.mjs"), "utf8").includes('new Bot("ma_boutique", {'));
  assert.ok(shown.includes("ma_boutique/") && shown.includes('│ Try it here: technas run ma_boutique --message "livraison"'));

  // Entrée seule : le nom par défaut ; python : la troisième question n'est pas posée.
  r = await inside(home, () => technas(["init"], { outTty: true, keys: ["\r", `${ESC}[C\r`], env: { NO_COLOR: "1" } }));
  assert.equal(r.code, 0);
  assert.ok(r.out.includes("✓ Name of the bot · my_bot\n") && r.out.includes("✓ Language · python\n") && !r.out.includes("Model"));
  assert.deepEqual([readdirSync(join(home, "my_bot")).sort(), JSON.parse(readFileSync(join(home, "my_bot", "technas.json"), "utf8"))], [["bot.py", "technas.json"], { runtime: "python", entree: "bot.py" }]);
  // Ctrl-C : rien n'est écrit, code 2.
  const empty = mkdtempSync(join(tmp, "init-"));
  r = await inside(empty, () => technas(["init"], { outTty: true, keys: ["abc", "\u0003"], env: { NO_COLOR: "1" } }));
  assert.deepEqual([r.code, readdirSync(empty)], [2, []]);
  assert.ok(r.err.startsWith("error: usage: cancelled"));
});

// ---- logs, upgrade, l'aide, le guide ------------------------------------------------------------------

const RUNS = [{ at: 1797000100, version: 3, event: "whatsapp.message", outcome: "ok", ms: 12, lines: "message 42" },
  { at: 1797000090, version: 3, event: "whatsapp.message", outcome: "crash", ms: 9, lines: "TypeError: x" },
  { at: 1797000080, version: 3, event: "connector.tool", outcome: "timeout", ms: 3000, lines: "" },
  { at: 1797000070, version: 3, event: "whatsapp.message", outcome: "unavailable", ms: 1, lines: "" }];

test("logs on a terminal: ok green, crash and timeout red, unavailable yellow, the journal indented", async () => {
  const r = await technas(["logs", "suivi_commande"], { outTty: true, reply: () => ({ status: 200, body: { logs: RUNS } }) });
  for (const word of [`${ESC}[32mok${ESC}[0m`, `${ESC}[31mcrash${ESC}[0m`, `${ESC}[31mtimeout${ESC}[0m`, `${ESC}[33munavailable${ESC}[0m`, `${ESC}[2m  message 42${ESC}[0m`]) assert.ok(r.out.includes(word), word);
  assert.deepEqual(strip(r.out).trimEnd().split("\n").slice(0, 3), ["2026-12-11 14:41:40Z  v3  whatsapp.message  ok  12 ms", "  message 42", "2026-12-11 14:41:30Z  v3  whatsapp.message  crash  9 ms"]);
});

test("logs --follow reads again every 2 seconds and prints only what is new, oldest first, until it is stopped", async () => {
  const stop = new AbortController();
  const waits = [];
  let reads = 0;
  // Trois lectures : deux exécutions, les mêmes, puis une troisième arrivée entre-temps.
  const reply = () => ({ status: 200, body: { logs: ++reads < 3 ? RUNS.slice(1, 3) : RUNS.slice(0, 3) } });
  const sleep = async (ms) => {
    waits.push(ms);
    if (waits.length === 3) stop.abort();
  };
  let r = await technas(["logs", "suivi_commande", "--follow", "-n", "5"], { reply, io: { sleep, stop } });
  assert.deepEqual([r.code, waits, reads, r.seen.map((s) => s.query)], [0, [2000, 2000, 2000], 3, ["?limit=5", "?limit=5", "?limit=5"]]);
  assert.deepEqual(r.out.trimEnd().split("\n"), ["2026-12-11 14:41:20Z  v3  connector.tool  timeout  3000 ms", "2026-12-11 14:41:30Z  v3  whatsapp.message  crash  9 ms", "  TypeError: x",
    "2026-12-11 14:41:40Z  v3  whatsapp.message  ok  12 ms", "  message 42"]);
  assert.equal(r.err, "Watching suivi_commande: read again every 2 s. Ctrl-C stops.\n");
  // En --json : une exécution par ligne, rien d'autre.
  reads = 0;
  waits.length = 0;
  const again = new AbortController();
  r = await technas(["logs", "suivi_commande", "-f", "--json"], { reply, io: { stop: again, sleep: async () => { if (waits.push(1) === 3) again.abort(); } } });
  assert.deepEqual([r.err, r.out.trimEnd().split("\n").map((text) => JSON.parse(text).outcome)], ["", ["timeout", "crash", "ok"]]);
});

test("upgrade on a terminal shows its progress; in a pipe its output is the one of 0.6.0", async () => {
  const fetch = async () => new Response(JSON.stringify([{ name: "v99.0.0" }]), { status: 200 });
  let r = await technas(["upgrade", "--check"], { io: { fetch } });
  assert.ok(r.out.startsWith("technas 99.0.0 is available") && !r.out.includes("✓"));
  r = await technas(["upgrade", "--check"], { outTty: true, io: { fetch }, env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith(`\r${ESC}[2K⠋ Read the latest version`) && /✓ Read the latest version · 99\.0\.0 · \d+ ms\n/.test(r.out));
  assert.ok(r.out.trimEnd().endsWith("technas 99.0.0 is available (you have " + GUIDE.version + ").\nUpdate: technas upgrade"));
});

test("the help: a short header, the commands in four groups, examples; `technas` alone shows it too", async () => {
  let r = await technas(["--help"]);
  const lines = r.out.split("\n");
  assert.equal(lines[0], `Technas ${GUIDE.version} · host the code of your bot · New here? Run: technas guide`);
  assert.deepEqual(lines.filter((line) => /^[A-Z][a-z]+( {2}|$)/.test(line)).map((line) => line.split("  ")[0]), ["Write", "Try", "Connect", "Ship", "Watch", "Examples", "Options"]);
  const group = (name) => lines.slice(lines.findIndex((line) => line.startsWith(`${name}  `)) + 1).slice(0, lines.slice(lines.findIndex((line) => line.startsWith(`${name}  `)) + 1).indexOf(""))
    .filter((line) => /^ {2}\S/.test(line)).map((line) => line.trim().split(/ [[<-]| {2}/)[0]);
  assert.deepEqual([group("Write"), group("Try"), group("Ship"), group("Watch")], [["guide", "init"], ["run", "chat", "check", "menus record", "invoke"],
    ["deploy", "secrets set", "secrets unset", "secrets list", "settings set", "settings unset", "settings list", "profile get", "profile delete", "profile export", "profile erase", "channels connect", "channels disconnect", "channels list", "promote", "rollback", "remove"], ["list", "versions", "tracks", "logs", "handoffs", "handback", "phone", "upgrade", "mcp"]]);
  // Chaque commande du guide est dans l'aide, et rien d'autre.
  assert.deepEqual(group("Connect"), ["login", "logout"]);
  assert.deepEqual([group("Write"), group("Try"), group("Connect"), group("Ship"), group("Watch")].flat().sort(), GUIDE.commands.map((c) => c.name).sort());
  assert.ok(r.out.includes("--no-color") && !r.out.includes(ESC) && !r.out.includes("—"));
  const drawn = await technas(["--help"], { outTty: true });
  assert.ok(drawn.out.includes(`${ESC}[1mWrite${ESC}[0m`) && drawn.out.includes(`  ${ESC}[1msecrets set${ESC}[0m <name> <KEY>`));
  assert.equal(strip(drawn.out), r.out);
  r = await technas([]);
  assert.deepEqual([r.code, r.out], [2, ""]);
  assert.ok(r.err.startsWith("error: usage: a command is missing") && r.err.endsWith(`\n${(await technas(["--help"])).out}`));
  r = await technas(["--json"]);
  assert.deepEqual([r.code, Object.keys(JSON.parse(r.err))], [2, ["error"]], "as data: the error alone");
});

test("the guide and the help of a command on a terminal: titles in bold, code dim, the same text", async () => {
  const r = await technas(["guide"], { outTty: true });
  assert.equal(strip(r.out), `${guideText()}\n`);
  assert.ok(r.out.includes(`${ESC}[1m1. FROM THE EMPTY FOLDER TO THE ROLLBACK${ESC}[0m`) && r.out.includes(`${ESC}[2m      technas init suivi_commande${ESC}[0m`)
    && r.out.includes(`${ESC}[2m    export const handle = bot.handle;`) && r.out.includes(`${ESC}[1mBot${ESC}[0m: new Bot(`));
  const help = await technas(["run", "--help"], { outTty: true });
  assert.equal(strip(help.out), commandHelp("run"));
  assert.ok(help.out.startsWith(`${ESC}[1musage:${ESC}[0m technas run`) && help.out.includes(`${ESC}[1mexamples:${ESC}[0m`));
  for (const name of ["run", "invoke"]) assert.ok(commandHelp(name).includes("--raw"), name);
  assert.ok(commandHelp("logs").includes("--follow") && commandHelp("chat").includes("--no-color") && guideText().includes("FORCE_COLOR=1") && guideText().includes("TECHNAS_PLAIN=1"));
});

// ---- technas chat --------------------------------------------------------------------------------------

test("chat: a live conversation on this machine, typed and picked with the keyboard, the memory and the journal in the margin", async () => {
  const root = folder({ "bot.mjs": BOT });
  // « livraison », puis « 42 » (lien et boutons), puis le premier bouton (entrée seule), puis Ctrl-C.
  const r = await technas(["chat", root], { outTty: true, keys: ["livraison\r", "42\r", "\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err, r.seen.length], [0, "", 0]);
  const shown = r.out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, "").replace(/\d+ ms/, "N ms"));
  assert.deepEqual(shown, ["Technas chat · suivi_commande · on this machine, nothing is sent", "Write a message and press enter. /media FILE sends a file, /reset forgets the memory, Ctrl-C leaves.", "",
    "Test › livraison", "Bot › Quel numéro ?", "  │ memory · step=waiting_number", "  │ log · message livraison", "  │ ok · N ms", "",
    "Test › 42", "Bot › Commande 42 : en préparation.", "Bot › Suivre ma commande", "      [Ouvrir] https://example.com/c/42", "Bot › On vous livre ?", "      [ Oui, livrez-moi ]  [ Non merci ]",
    "  │ memory · step=waiting_number", "  │ log · message 42", "  │ ok · N ms", "",
    "Test › [ Oui, livrez-moi ]", "Bot › C'est noté.", "  │ memory · forgotten", "  │ ok · N ms", "",
    "Conversation over · 3 messages · next: technas check " + root, ""]);
  assert.ok(r.out.includes("Test › [▸Oui, livrez-moi ]  [ Non merci ]  (arrows, enter; or write)"), "the buttons of the last answer are offered");
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".technas/state.json"), "utf8")), {}, "the memory is the one `run` keeps");
});

test("chat: the second button with an arrow, /reset, a crash said with the fallback, a secret never shown", async () => {
  const root = folder({ "bot.mjs": BOT.replace('if (message.text === "boum")', 'if (message.text === "cle") { ctx.log("la clé", ctx.secret("CLE_API")); return "lue"; }\n  if (message.text === "boum")') });
  const r = await technas(["chat", root, "--sender-name", "Awa", "--sender", "33612345678", "--secret", "CLE_API=sk_tres_secret_9f3a"],
    { outTty: true, keys: ["42\r", `${ESC}[C\r`, "livraison\r", "/reset\r", "cle\r", "boum\r", "/quit\r"] });
  assert.equal(r.code, 0);
  const text = strip(r.out);
  assert.ok(text.includes("Awa › [ Non merci ]\n") && text.includes("  │ memory · forgotten\n") && text.includes("Bot › lue\n") && text.includes("  │ log · la clé ***\n"));
  assert.ok(!r.out.includes("sk_tres_secret_9f3a"));
  assert.ok(text.includes("  │ crash\n  │ ! the person would receive the fallback: Un instant.\n") && text.includes("RangeError: le code est tombé"));
  assert.ok(r.out.includes(`${ESC}[31mcrash${ESC}[0m`) && text.trimEnd().endsWith(`Conversation over · 5 messages · next: technas check ${root}`));
  assert.ok(!existsSync(join(root, ".technas/state.json")) || !("33612345678" in JSON.parse(readFileSync(join(root, ".technas/state.json"), "utf8"))));
});

test("chat outside a terminal: a clear error, and what to run instead", async () => {
  const root = folder({ "bot.mjs": BOT });
  for (const options of [{}, { outTty: true }, { keys: ["42\r"] }, { outTty: true, keys: ["42\r"], env: { CI: "true" } }]) {
    const r = await technas(["chat", root], options);
    assert.deepEqual([r.code, r.out], [1, ""]);
    assert.equal(r.err, `error: not_a_terminal: \`technas chat\` is a live conversation: it needs a terminal, on the input and on the output, and no --json.\nfix: Play one message instead: technas run ${root} --message "…" (add --json for a program).\n`);
  }
  let r = await technas(["chat", root, "--json"], { outTty: true, keys: ["42\r"] });
  assert.deepEqual([r.code, JSON.parse(r.err).error.code], [1, "not_a_terminal"]);
  r = await technas(["chat", join(tmp, "nulle_part")], { outTty: true, keys: ["42\r"], env: { NO_COLOR: "1" } });
  assert.ok(r.code === 1 && r.err.startsWith("error: invalid_function:"), "a folder without a bot is said before the first word");
  r = await technas(["chat", root, "trop"], { outTty: true, keys: [] });
  assert.equal(r.code, 2);
});

// ---- Le modèle et les docs, relus ---------------------------------------------------------------------

test("the complete model: constants instead of strings, every parameter of Bot commented, a second file", () => {
  const source = read("src/templates/node-more/bot.mjs");
  // Chaque nom est écrit une fois, dans sa constante.
  for (const once of ['"waiting_number"', '"waiting_confirmation"', '"oui"', '"non"', '"CLE_API"', '"etat_commande"', '"frais_livraison"', '"court"', '"complet"']) {
    assert.equal(source.split(once).length - 1, 1, `${once} is written once, in its constant`);
  }
  assert.ok(!/"[A-Z][a-z]+\/[A-Z]/.test(source) && !/language: "/.test(source), "no time zone and no language as a string");
  for (const word of ["timezone: Timezone.AFRICA_LOME", "language: Language.FR", "model: Model.FAST", "new Choice(Pick.Yes,", "bot.onChoice(Pick.Yes,", "Step.WaitingNumber", "ctx.secret(Secret.OrdersApiKey)",
    "bot.tool(Tool.OrderState,", "t.enum(Object.values(Detail),", 'from "./boutique/livraison.mjs"']) assert.ok(source.includes(word), word);
  const options = source.slice(source.indexOf("export const bot = new Bot("), source.indexOf("});", source.indexOf("export const bot = new Bot(")));
  for (const option of ["fallback", "timeout", "timezone", "language", "network", "sdk"]) {
    assert.ok(new RegExp(`\\n  // ${option}: [^\\n]+\\n(  //[^\\n]*\\n)*  ${option}: `).test(options), `${option} has its comment, just above`);
  }
  const above = source.slice(0, source.indexOf("export const bot = new Bot("));
  for (const said of ["is its name", "technas deploy", "technas remove", '"fonction": "__NAME__"', "never see it", "ANOTHER bot", "with its secrets and its memory"]) assert.ok(above.includes(said), said);
  assert.ok(options.includes("how long one answer may take, in seconds: you choose, from 1 to 30. Past it, the person\n  // gets the fallback.")
    && options.includes("the most you can\n  // choose is 6, for the whole bot (messages included): the AI is waiting for the tool during a live\n  // conversation."));
  assert.ok(options.includes("Prefer a city") && options.includes("Timezone.offset(1)"));
});

test("docs: mon_bot_exhaustif everywhere, constants shown, the terminal and its rules, this version, nothing that must not be there", () => {
  const version = JSON.parse(read("package.json")).version;
  assert.equal(version, "0.81.0");
  assert.equal(GUIDE.version, version);
  const guide = `${guideText()}\n${JSON.stringify(GUIDE)}`;
  for (const [name, text] of [["README.md", read("README.md")], ["README.fr.md", read("README.fr.md")], ["AGENTS.md", read("AGENTS.md")], ["llms.txt", read("llms.txt")], ["guide", guide]]) {
    assert.ok(!text.includes("mon_bot_more") && !text.includes("my_bot_more"), name);
    for (const word of ["mon_bot_exhaustif", "Timezone.AFRICA_LOME", "Timezone.offset(1)", "Etc/GMT-1", "Language.FR", "technas chat", "--follow", "--raw", "--no-color", "NO_COLOR", "FORCE_COLOR",
      "TECHNAS_PLAIN", "livraison.mjs"]) assert.ok(text.includes(word), `${name}: ${word}`);
    assert.ok(!/timezone: "|timezone = "|new Bot\([^)]*language: "/.test(text), `${name}: a time zone or a language of a bot written as a string`);
    assert.ok(/ANOTHER bot|UN AUTRE bot/.test(text), `${name}: what changing the name does`);
    assert.deepEqual(["AWS", "Lambda", "Amazon", "—"].filter((word) => text.includes(word)), [], name);
  }
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) assert.ok(read(name).includes(`technas-node#v${version}`), name);
});

test("the sources of this version: no dash that must not be there, no name of what runs behind", () => {
  for (const name of ["src/tui.js", "src/cli.js", "src/guide.js", "src/bot.mjs", "src/bot.d.mts", "src/update.js", "src/functions.js", "src/templates/node-more/bot.mjs",
    "src/templates/node-more/boutique/livraison.mjs", "src/templates/node-more/bot.test.mjs", "src/templates/node/bot.mjs"]) {
    assert.deepEqual([/\bAWS\b/, /Lambda/, /Amazon/, /—/].filter((word) => word.test(read(name))), [], name);
  }
});
