// 0.12.0: voice calls led by our AI, with the tools of the bot. `Calls.AI` and `Calls.CODE`, the option `calls` of a
// Bot, what is refused where it is written, the key `appels` of the manifest, the row `calls` of check and deploy, what
// run, chat and invoke say of it, the docs and the model. No network: Technas is a stand-in.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Calls, LIMITS, Say, ToolError, ToolResult, t } from "../src/bot.mjs";
import { TechnasError, createTechnasFunctions, readManifest } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { SECRET, technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-calls-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

function refused(build, Kind, ...words) {
  let error = null;
  try {
    build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
  return error;
}

const TOOL = { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro de la commande") } };
const state = ({ numero }) => new ToolResult({ numero, etat: "expédiée" }).link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" });
const byAi = (options = {}) => new Bot("accueil", { calls: Calls.AI, timeout: 5, ...options });

test("Calls: two frozen constants, the same in the code and in the types, and the limits of a call led by our AI", () => {
  assert.deepEqual({ ...Calls }, { AI: "ia", Code: "code" });
  assert.ok(Object.isFrozen(Calls));
  assert.deepEqual([LIMITS.callTools, LIMITS.callToolCalls], [8, 40]);
  const types = read("src/bot.d.mts");
  for (const word of ["export declare const Calls: {", 'readonly AI: "ia";', 'readonly Code: "code";', "calls?: CallsMode | null;", "readonly calls: CallsMode | null;",
    "callTools: number;", "callToolCalls: number;"]) assert.ok(types.includes(word), word);
  assert.ok(read("src/functions.d.ts").includes('calls?: "ia";'));
});

test("a bot without `calls`, or with Calls.CODE, is what it was: the manifest is the same, byte for byte", () => {
  const build = (options) => new Bot("accueil", { timeout: 5, ...options }).tool("etat_commande", TOOL, state).onMessage(() => "Bonjour")
    .onCallStart(() => new Say("Bonjour, je vous écoute.")).onCallSpeech(() => new Say("Elle part demain.")).onCallEnd(() => undefined);
  const before = '{"nom":"accueil","evenements":["whatsapp.message","connector.tool","call.start","call.speech","call.end"],"outils":[{"nom":"etat_commande",'
    + '"description":"L\'état d\'une commande, par son numéro.","parametres":{"type":"object","properties":{"numero":{"type":"string","description":"Le numéro de la commande"}},'
    + '"required":["numero"]}}],"delai_s":5,"fuseau":"Africa/Lome","langue":"fr","reseau":[]}';
  assert.equal(JSON.stringify(build({}).manifest()), before);
  assert.equal(JSON.stringify(build({ calls: Calls.CODE }).manifest()), before);
  assert.equal(JSON.stringify(build({ calls: null }).manifest()), before);
  assert.deepEqual([build({}).calls, build({ calls: Calls.CODE }).calls, byAi().calls], [null, "code", "ia"]);
  // Code mode keeps its own rule: a greeting needs the handler that answers.
  refused(() => new Bot("accueil", { calls: Calls.CODE }).onCallStart(() => "Bonjour, vous êtes bien à la boutique.").manifest(), BotError, "has bot.onCallStart but no bot.onCallSpeech");
  refused(() => new Bot("accueil", { calls: "ai" }), BotError, "`calls` is a Calls constant: Calls.AI (our AI answers the phone with the tools and the instructions of this bot) "
    + "or Calls.CODE (your code answers each turn, with bot.onCallSpeech), received \"ai\".");
  refused(() => new Bot("accueil", { calls: true }), BotError, "`calls` is a Calls constant");
});

test("Calls.AI: the manifest says `appels: { mode: \"ia\" }`, without call.speech; the greeting and the end stay possible", async () => {
  const bot = byAi().tool("etat_commande", TOOL, state).onMessage(() => "Bonjour").onCallStart(() => new Say("Bonjour, vous êtes bien à la boutique.")).onCallEnd(() => "Merci pour votre appel.");
  bot.instructions("Vouvoie toujours.");
  const manifest = bot.manifest();
  assert.deepEqual(manifest.appels, { mode: "ia" });
  assert.deepEqual(manifest.evenements, ["whatsapp.message", "connector.tool", "call.start", "call.end"]);
  assert.deepEqual([manifest.consignes, manifest.outils.map((tool) => tool.nom)], ["Vouvoie toujours.", ["etat_commande"]]);
  // Tools alone, instructions alone (with something that receives an event): both are enough.
  assert.deepEqual(byAi().tool("etat_commande", TOOL, state).manifest().appels, { mode: "ia" });
  assert.deepEqual(byAi().tool("etat_commande", TOOL, state).manifest().evenements, ["connector.tool"]);
  const told = byAi().onMessage(() => "Bonjour");
  told.instructions("Vouvoie toujours.");
  assert.deepEqual([told.manifest().appels, told.manifest().evenements], [{ mode: "ia" }, ["whatsapp.message"]]);
  // The same tool, declared once, is played as in writing: its result, its link, and the same guard with an empty text.
  const result = await bot.testTool("etat_commande", { numero: "42" });
  assert.deepEqual(result.toWire(), { contenu: { numero: "42", etat: "expédiée" }, liens: [{ texte: "Suivre", bouton: "Ouvrir", url: "https://example.com/c/42" }] });
  assert.deepEqual(await bot.handle({ type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" } }, {}), result.toWire());
  const guarded = byAi().tool("etat_commande", TOOL, state).onToolCall((call) => (call.text === "" ? call.deny("Pas au téléphone.") : call.allow()));
  assert.deepEqual(await guarded.handle({ type: "ai.tool_call", tool: "etat_commande", arguments: { numero: "42" }, text: "", from: "228" }, {}),
    { decision: "refuser", raison: "Pas au téléphone." });
  assert.deepEqual((await bot.testCallStart()).say.sentence, "Bonjour, vous êtes bien à la boutique.");
});

test("Calls.AI: what Technas would refuse is refused where it is written, with what to do", async () => {
  refused(() => byAi().onCallSpeech(() => "Bonjour"), BotError, "bot.onCallSpeech does not go with calls: Calls.AI: our AI answers the caller, so your code is never asked what to say. "
    + "Remove bot.onCallSpeech, or build the bot with calls: Calls.CODE.");
  refused(() => byAi().onMessage(() => "Bonjour").manifest(), BotError, "The bot accueil is built with calls: Calls.AI but has neither a tool nor instructions: "
    + "our AI would have nothing to say on the phone. Add bot.tool(...) or bot.instructions(\"...\").");
  refused(() => byAi().manifest(), BotError, "neither a tool nor instructions");
  const alone = byAi();
  alone.instructions("Vouvoie toujours.");
  refused(() => alone.manifest(), BotError, "The bot accueil has instructions and nothing else: add bot.tool(...) (our AI calls it on the phone and in writing)");
  // 0.13.0: the same 8 tools as in writing; our hand-off to the team comes on top.
  const full = byAi();
  for (let i = 1; i <= 8; i += 1) full.tool(`outil_${i}`, TOOL, state);
  assert.equal(full.manifest().outils.length, 8);
  refused(() => full.tool("outil_9", TOOL, state), ToolError, "A bot built with calls: Calls.AI has 8 tools at most, the same as in writing (our hand-off to your team comes on top): "
    + "outil_9 is one too many. Join two tools, or put the others in a second bot.");
  // The same bot in code mode keeps the 8 tools of a bot.
  const wide = new Bot("accueil", { timeout: 5 });
  for (let i = 1; i <= 8; i += 1) wide.tool(`outil_${i}`, TOOL, state);
  assert.equal(wide.manifest().outils.length, 8);
  // A call turn never reaches the code: said, with what is played instead.
  const bot = byAi().tool("etat_commande", TOOL, state);
  const error = await bot.testCallSpeech("Où est ma commande ?").then(() => null, (caught) => caught);
  assert.ok(error instanceof BotError && error.code === "no_handler", String(error));
  assert.equal(error.message, "The bot accueil is built with calls: Calls.AI: our AI answers the caller, so no call turn reaches your code. "
    + "Play one of its tools instead (bot.testTool(name, args), or technas run . --tool NAME). The voice itself is not simulated.");
});

test("a manifest written by hand: `appels` is checked as Technas checks it", async () => {
  const bare = "export const handle = async () => ({ contenu: \"ok\" });\n";
  const tool = (nom) => ({ nom, description: "L'état d'une commande, par son numéro." });
  const base = { runtime: "node", entree: "bot.mjs", nom: "accueil", evenements: ["connector.tool"], outils: [tool("etat_commande")], delai_s: 5 };
  const defectsOf = async (changes) => readManifest(folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) }))
    .then(() => [], (error) => { assert.ok(error instanceof TechnasError && error.code === "invalid_function", String(error)); return error.defects; });
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" } }), []);
  assert.deepEqual(await defectsOf({ appels: { mode: "code" } }), []);
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" }, evenements: ["connector.tool", "call.start", "call.end"] }), []);
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" }, evenements: ["whatsapp.message"], outils: [], consignes: "Vouvoie toujours." }), []);
  const shape = "`appels` is { \"mode\": \"ia\" } (our AI answers the phone with your tools and your instructions) or { \"mode\": \"code\" } "
    + "(your code answers each turn, by \"call.speech\"). The Bot object writes it for new Bot(name, { calls: Calls.AI })";
  for (const wrong of ["ia", { mode: "ai" }, { mode: "ia", voix: "x" }, {}, null]) assert.deepEqual(await defectsOf({ appels: wrong }), [shape], JSON.stringify(wrong));
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" }, evenements: ["connector.tool", "call.speech"] }),
    ["`appels`: with { \"mode\": \"ia\" } our AI answers the caller: remove \"call.speech\" from `evenements` (bot.onCallSpeech in the code), or use { \"mode\": \"code\" }"]);
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" }, evenements: ["whatsapp.message"], outils: [] }),
    ["`appels`: with { \"mode\": \"ia\" } declare at least one tool or instructions. Without them our AI has nothing to say on the phone"]);
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" }, outils: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => tool(`outil_${i}`)) }), []);
  assert.deepEqual(await defectsOf({ appels: { mode: "ia" }, outils: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => tool(`outil_${i}`)) }),
    ["`outils`: 9 tools, 8 at most"]);
  // Code mode keeps the rule of before.
  assert.deepEqual(await defectsOf({ appels: { mode: "code" }, evenements: ["connector.tool", "call.start"] }),
    ["`evenements`: \"call.start\" needs \"call.speech\", the event that answers the caller. Without it nobody would speak"]);
});

const head = (options) => `import { Bot, Calls, Say, t } from "technas/bot";
const bot = new Bot("accueil", { timeout: 5${options} });
bot.onMessage((message, ctx) => "Bonjour");
`;
const tools = (n) => Array.from({ length: n }, (unused, i) => `bot.tool("outil_${i + 1}", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro") } }, ({ numero }) => ({ numero, etat: "expédiée" }));\n`).join("");
const END = "export const handle = bot.handle;\n";
const AI_BOT = `${head(", calls: Calls.AI")}bot.instructions("Vouvoie toujours.");\n${tools(2)}${END}`;
const CODE_BOT = `${head("")}bot.onCallSpeech((turn, ctx) => new Say("Elle part demain."));\n${END}`;
const PLAIN_BOT = `${head("")}${tools(1)}${END}`;
const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line));

test("check: the row `calls` says who answers the phone, and is absent for a bot that takes no call", async () => {
  let r = await technas(["check", folder({ "bot.mjs": AI_BOT })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(rowOf(r.out), ["  calls        our AI answers the phone with your 2 tools and your instructions"]);
  assert.ok(r.out.includes("  events       whatsapp.message, connector.tool\n"), r.out);
  r = await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.AI")}${tools(1)}${END}` })]);
  assert.deepEqual(rowOf(r.out), ["  calls     our AI answers the phone with your 1 tool"]);
  r = await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.AI")}bot.instructions("Vouvoie toujours.");\n${END}` })]);
  assert.deepEqual(rowOf(r.out), ["  calls        our AI answers the phone with your instructions"]);
  r = await technas(["check", folder({ "bot.mjs": CODE_BOT })]);
  assert.deepEqual(rowOf(r.out), ["  calls     your code answers each turn (onCallSpeech)"]);
  r = await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.CODE")}bot.onCallSpeech((turn, ctx) => new Say("Elle part demain."));\n${END}` })]);
  assert.deepEqual(rowOf(r.out), ["  calls     your code answers each turn (onCallSpeech)"]);
  r = await technas(["check", folder({ "bot.mjs": PLAIN_BOT })]);
  assert.deepEqual(rowOf(r.out), []);
  // What is refused is refused by check, before anything is sent.
  r = await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.AI")}${END}` })]);
  assert.deepEqual([r.code, r.seen.length], [1, 0]);
  assert.ok(r.err.includes("built with calls: Calls.AI but has neither a tool nor instructions"), r.err);
  r = await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.AI")}${tools(9)}${END}` })]);
  assert.ok(r.code === 1 && r.err.includes("has 8 tools at most, the same as in writing (our hand-off to your team comes on top): outil_9 is one too many"), r.err);
  r = await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.AI")}${tools(1)}bot.onCallSpeech((turn, ctx) => new Say("x"));\n${END}` })]);
  assert.ok(r.code === 1 && r.err.includes("bot.onCallSpeech does not go with calls: Calls.AI"), r.err);
});

test("--json of a bot without `calls` is what it was; with Calls.AI the manifest carries `appels` and nothing else changes", async () => {
  const plain = JSON.parse((await technas(["check", folder({ "bot.mjs": PLAIN_BOT }), "--json"])).out);
  assert.deepEqual(Object.keys(plain), ["ok", "manifest", "archive", "bot", "sdk", "files", "bytes", "unpackedBytes", "warnings"]);
  assert.deepEqual(Object.keys(plain.manifest), ["runtime", "entree", "nom", "evenements", "outils", "delai_s", "fuseau", "langue", "reseau"]);
  const code = JSON.parse((await technas(["check", folder({ "bot.mjs": `${head(", calls: Calls.CODE")}${tools(1)}${END}` }), "--json"])).out);
  assert.deepEqual(code.manifest, plain.manifest);
  const led = JSON.parse((await technas(["check", folder({ "bot.mjs": AI_BOT }), "--json"])).out);
  assert.deepEqual(Object.keys(led), Object.keys(plain));
  assert.deepEqual(led.manifest.appels, { mode: "ia" });
  // run --json: the same keys with and without Calls.AI, and no word about calls.
  const ran = async (source) => JSON.parse((await technas(["run", folder({ "bot.mjs": source }), "--tool", "outil_1", "--arg", "numero=42", "--json"])).out);
  const [a, b] = [await ran(PLAIN_BOT), await ran(AI_BOT)];
  assert.deepEqual(Object.keys(a), ["ok", "outcome", "version", "ms", "response", "logs", "state"]);
  assert.deepEqual([Object.keys(b), b.response], [Object.keys(a), { contenu: { numero: "42", etat: "expédiée" } }]);
});

test("deploy: the row `calls` in its table, and `appels` sent in the manifest only with Calls.AI", async () => {
  const hosted = (events, tools) => ({ name: "accueil", runtime: "node", version: 1, events, tools, timeout_s: 5, versions: [], secrets: [] });
  let r = await technas(["deploy", folder({ "bot.mjs": AI_BOT })], { reply: () => ({ status: 200, body: { ...hosted(["whatsapp.message", "connector.tool"], ["outil_1", "outil_2"]), calls: "ia" } }),
    env: { TECHNAS_PLAIN: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("\n  timeout   5 s\n  calls     our AI answers the phone with your 2 tools and your instructions\n  team      "), r.out);
  assert.deepEqual(r.seen[0].body.manifest.appels, { mode: "ia" });
  r = await technas(["deploy", folder({ "bot.mjs": PLAIN_BOT })], { reply: () => ({ status: 200, body: hosted(["whatsapp.message", "connector.tool"], ["outil_1"]) }), env: { TECHNAS_PLAIN: "1" } });
  assert.deepEqual([rowOf(r.out), "appels" in r.seen[0].body.manifest], [[], false]);
  // What Technas says of a bot in service: `calls` only when our AI leads its calls.
  const functions = (body) => createTechnasFunctions({ secret: SECRET, fetch: async () => new Response(JSON.stringify(body), { status: 200 }) });
  assert.equal((await functions({ ...hosted([], []), calls: "ia" }).get("accueil")).calls, "ia");
  assert.equal("calls" in await functions(hosted([], [])).get("accueil"), false);
});

const LOCAL = "calls: our AI answers the phone with the tools of this bot. Play a tool here: technas run DIR --tool NAME --arg KEY=VALUE. The voice itself is not simulated.";

test("run and chat: one dim line says what is played here when our AI leads the calls; nothing for the other bots", async () => {
  const root = folder({ "bot.mjs": AI_BOT });
  let r = await technas(["run", root, "--tool", "outil_1", "--arg", "numero=42"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.trimEnd().endsWith(LOCAL.replace("DIR", root)), r.out);
  r = await technas(["run", root, "--tool", "outil_1", "--arg", "numero=42"], { outTty: true });
  assert.ok(r.out.includes(`\u001b[2m${LOCAL.replace("DIR", root)}\u001b[0m`), "dim on a terminal");
  r = await technas(["run", root, "--tool", "outil_1", "--arg", "numero=42", "--raw"]);
  assert.deepEqual(JSON.parse(r.out), { contenu: { numero: "42", etat: "expédiée" } });
  // A call turn is not played: the journal says why, and the line says what is.
  r = await technas(["run", root, "--call-speech", "Où est ma commande ?"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 1);
  assert.ok(r.out.includes("our AI answers the caller, so no call turn reaches your code") && r.out.includes(LOCAL.replace("DIR", root)), r.out);
  for (const source of [PLAIN_BOT, CODE_BOT]) {
    r = await technas(["run", folder({ "bot.mjs": source }), "--message", "Bonjour"], { env: { NO_COLOR: "1" } });
    assert.ok(r.code === 0 && !r.out.includes("our AI answers the phone"), r.out);
  }
  r = await technas(["chat", root], { outTty: true, keys: ["\u0003"], env: { NO_COLOR: "1" } });
  assert.ok(r.out.includes(`Ctrl-C leaves.\n${LOCAL.replace("DIR", root)}\n`), r.out);
  r = await technas(["chat", folder({ "bot.mjs": PLAIN_BOT })], { outTty: true, keys: ["\u0003"], env: { NO_COLOR: "1" } });
  assert.ok(!r.out.includes("our AI answers the phone"), r.out);
});

test("invoke: a call turn Technas refuses says what is played instead; a turn that is played is shown as before", async () => {
  const refusal = { status: 422, body: { error: { code: "invalid_function", message: "this function does not receive call.speech" } } };
  let r = await technas(["invoke", "accueil", "--call-speech", "Où est ma commande ?"], { reply: () => refusal, env: { TECHNAS_SECRET: SECRET } });
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("fix: When our AI answers the phone (calls: Calls.AI), no call turn reaches your code. Play a tool of the version in service: "
    + "technas invoke accueil --tool NAME --arg KEY=VALUE. The voice itself is not simulated."), r.err);
  r = await technas(["invoke", "accueil", "--message", "42"], { reply: () => refusal, env: { TECHNAS_SECRET: SECRET } });
  assert.ok(r.code === 1 && !r.err.includes("our AI answers the phone"), r.err);
  const spoken = { ok: true, outcome: "ok", version: 3, ms: 12, response: { dire: "Votre commande part demain." }, logs: "" };
  r = await technas(["invoke", "accueil", "--call-speech", "Où est ma commande ?"], { reply: () => ({ status: 200, body: spoken }), env: { TECHNAS_SECRET: SECRET } });
  assert.deepEqual([r.code, r.out], [0, "Caller › Où est ma commande ?\nBot (voice) › Votre commande part demain.\nok · v3 · 12 ms\n"]);
});

test("the docs, the guide and the model: the two modes, when to choose which, the limits, instructions ADDED, tools declared once", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["Calls.AI", "Calls.CODE", "calls: Calls.AI", "bot.instructions", "bot.onToolCall", "onCallSpeech", "technas run . --tool", "40"]) assert.ok(text.includes(word), `${name}: ${word}`);
    const english = name === "README.md";
    for (const word of english ? ["Choose it when", "declared once, for writing and for voice", "ADDED to the instructions of Technas", "8 tools at most", "40 tool calls per call",
      "The voice itself is not simulated", "hands the caller to your team by itself", "leaves on WhatsApp during the call", "`call.text` is what the caller said"]
      : ["hoisir quand", "une seule fois", "AJOUTENT aux consignes de Technas", "8 outils au plus", "40 appels d'outil par appel", "pas simulée", "à l'équipe", "sur WhatsApp pendant l'appel"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    assert.deepEqual(["AWS", "Lambda", "Amazon", "—"].filter((word) => text.includes(word)), [], name);
  }
  const { modes } = GUIDE.calls;
  assert.deepEqual(modes.choose.map((one) => one.mode), ["Calls.CODE", "Calls.AI"]);
  assert.ok(modes.example.includes("calls: Calls.AI") && modes.rules.length === 16);
  const text = guideText();
  for (const word of ["Your code, or our AI with your tools", "Calls.AI: choose it when", "declared once, for writing and for voice", "ADDED to the instructions of Technas",
    "8 tools at most", "40 tool calls per call", "The voice itself is not simulated", "Calls: Calls.AI, Calls.CODE"]) assert.ok(text.replace(/\n\s+/g, " ").includes(word), word);
  assert.deepEqual(GUIDE.limits.filter((limit) => limit.name.startsWith("call_tool")).map((limit) => [limit.name, limit.value]), [["call_tools", 8], ["call_tool_calls", 40]]);
  // The model: one line, commented out. Uncommented as it says, the model is refused for its onCallSpeech, with the sentence that says so.
  const model = read("src/templates/node-more/bot.mjs");
  const lines = model.split("\n").filter((line) => line.includes("Calls.AI"));
  assert.deepEqual(lines, ["  // calls: Calls.AI,   // our AI answers the phone with the tools of this bot (8 at most): import Calls, and remove bot.onCallSpeech"]);
  assert.ok(!/^import .*\bCalls\b/m.test(model), "the model does not import what it does not use");
});
