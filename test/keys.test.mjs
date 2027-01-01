// 0.13.0: the keys a caller presses during a call (`call.keys`), and a call led by our AI with the same 8 tools
// as writing. `bot.onCallKeys`, `CallKeys`, `KeysEnd`, the manifest, `technas check`, run, chat and invoke, the
// guide, the types, the docs and the model. No network: Technas is a stand-in.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, CallKeys, Calls, KeysEnd, LIMITS, Say, Spoken, t } from "../src/bot.mjs";
import { EVENTS, TechnasError, callKeysEvent, readManifest, responseDefects } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { SECRET, technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-keys-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const ESC = "\u001b";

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
const menu = (turn, ctx) => {
  if (turn.keys === "1") return new Say("Votre numéro de commande, puis dièse.");
  if (turn.end === KeysEnd.TERMINATOR && turn.digits) {
    ctx.state.order = turn.digits;
    return new Say(`La commande ${turn.digits} part demain.`).text(`Suivi de la commande ${turn.digits}`);
  }
  return "Pour une commande, le 1 ; ou votre numéro de commande, puis dièse.";
};
const codeBot = () => new Bot("accueil", { timeout: 5 }).onCallSpeech(() => new Say("Je vous écoute.")).onCallKeys(menu);

test("KeysEnd: three frozen constants; CallKeys: what was pressed, how it ended, the digits only; the limits", () => {
  assert.deepEqual({ ...KeysEnd }, { Terminator: "terminator", Timeout: "timeout", Max: "max" });
  assert.ok(Object.isFrozen(KeysEnd));
  assert.deepEqual([LIMITS.callTools, LIMITS.callToolCalls, LIMITS.callKeys, LIMITS.callKeysSilence], [8, 40, 32, 3]);
  const turn = new CallKeys({ id: "k3", keys: "12*3", end: KeysEnd.TERMINATOR, turn: 4, elapsed: 50, sender: "22890000000", country: "TG", language: "fr" });
  assert.deepEqual([turn.id, turn.keys, turn.end, turn.digits, turn.turn, turn.elapsed, turn.sender, turn.country, turn.language],
    ["k3", "12*3", "terminator", "123", 4, 50, "22890000000", "TG", "fr"]);
  assert.ok(Object.isFrozen(turn));
  assert.deepEqual([new CallKeys().keys, new CallKeys().end, new CallKeys().digits, new CallKeys({ keys: "*", end: "other" }).end], ["", "timeout", "", "timeout"]);
  const types = read("src/bot.d.mts");
  for (const word of ["export declare const KeysEnd: {", 'readonly Terminator: "terminator";', 'readonly Timeout: "timeout";', 'readonly Max: "max";',
    "export declare class CallKeys {", "readonly digits: string;", "readonly end: KeysEndName;", "onCallKeys(handler: CallKeysHandler): this;",
    "testCallKeys(keys?: string, options?: TestCallKeysOptions): Promise<Spoken>;", '"call.keys"', "callKeys: number;", "callKeysSilence: number;"]) {
    assert.ok(types.includes(word), word);
  }
  const wire = read("src/functions.d.ts");
  for (const word of ["export interface CallKeysEvent extends EventCommon {", 'type: "call.keys";', "export declare function callKeysEvent(", '"call.keys", "call.end"']) {
    assert.ok(wire.includes(word), word);
  }
});

test("handle call.keys: the handler receives a CallKeys and answers as for call.speech; the memory is that of the person", async () => {
  const bot = codeBot();
  let seen = null;
  const spy = new Bot("espion", { timeout: 5 }).onCallSpeech(() => "Oui.").onCallKeys((turn) => { seen = turn; return "Bien noté."; });
  const event = { type: "call.keys", call: "k3J9", keys: "1234", end: "terminator", turn: 3, elapsed: 42, from: "22890000001", country: "TG", language: "fr",
    timezone: "Africa/Lome", now: 1797000000, state: { vu: 1 } };
  assert.deepEqual(await spy.handle(event), { dire: "Bien noté.", etat: { vu: 1 } });
  assert.ok(seen instanceof CallKeys);
  assert.deepEqual([seen.id, seen.keys, seen.end, seen.digits, seen.turn, seen.elapsed, seen.sender, seen.country], ["k3J9", "1234", "terminator", "1234", 3, 42, "22890000001", "TG"]);
  assert.deepEqual(await bot.handle({ ...event, state: {} }),
    { dire: "La commande 1234 part demain.", actions: [{ type: "texte", texte: "Suivi de la commande 1234" }], etat: { order: "1234" } });
  assert.deepEqual(await bot.handle({ ...event, keys: "1", end: "timeout", state: {} }), { dire: "Votre numéro de commande, puis dièse." });
  assert.deepEqual(await bot.handle({ ...event, keys: "", end: "terminator", state: {} }), { dire: "Pour une commande, le 1 ; ou votre numéro de commande, puis dièse." });
  // The same endings as a spoken turn.
  const ends = new Bot("fin", { timeout: 5 }).onCallSpeech(() => "Oui.").onCallKeys((turn) => (turn.keys === "0" ? new Say("Je préviens l'équipe.").handoff() : new Say("Au revoir.").hangup()));
  assert.equal((await ends.handle({ ...event, keys: "0" })).fin, "humain");
  assert.equal((await ends.handle({ ...event, keys: "9" })).fin, "raccrocher");
  // A bot without onCallKeys says what to add.
  const error = await new Bot("muet", { timeout: 5 }).onCallSpeech(() => "Oui.").handle(event).then(() => null, (caught) => caught);
  assert.ok(error instanceof BotError && error.code === "no_handler" && error.message.includes("bot.onCallKeys("), String(error));
});

test("bot.testCallKeys: plays the keys here, KeysEnd.TERMINATOR by default; what is not a key or not a KeysEnd is refused", async () => {
  const bot = codeBot();
  const played = await bot.testCallKeys("42");
  assert.ok(played instanceof Spoken);
  assert.deepEqual([played.say.sentence, played.state], ["La commande 42 part demain.", { order: "42" }]);
  assert.ok((await bot.testCallKeys("42", { end: KeysEnd.TIMEOUT })).say.sentence.startsWith("Pour une commande"));
  assert.equal((await bot.testCallKeys(Key1())).say.sentence, "Votre numéro de commande, puis dièse.");
  await assert.rejects(bot.testCallKeys("12a"), /testCallKeys: `keys` is what the caller pressed, 32 keys at most among 0-9, \* and #/);
  await assert.rejects(bot.testCallKeys("1".repeat(33)), /32 keys at most/);
  await assert.rejects(bot.testCallKeys("12", { end: "hash" }), /`end` is a KeysEnd constant \(KeysEnd.TERMINATOR, KeysEnd.TIMEOUT, KeysEnd.MAX\)/);
});
function Key1() {
  return "1";
}

test("the manifest: call.keys among the events, in the order of the wire; with Calls.CODE it needs onCallSpeech, with Calls.AI it goes alone", () => {
  assert.deepEqual(codeBot().manifest().evenements, ["call.speech", "call.keys"]);
  const full = codeBot().onCallStart(() => "Bonjour, vous êtes bien à la boutique.").onCallEnd(() => undefined);
  assert.deepEqual(full.manifest().evenements, ["call.start", "call.speech", "call.keys", "call.end"]);
  refused(() => new Bot("accueil", { timeout: 5 }).onCallKeys(menu).manifest(), BotError,
    "The bot accueil has bot.onCallKeys but no bot.onCallSpeech: nobody would answer what the caller says. "
    + "Add bot.onCallSpeech((turn, ctx) => new Say(\"...\")), or build the bot with calls: Calls.AI (our AI answers the words, your code the keys).");
  refused(() => new Bot("accueil", { calls: Calls.CODE, timeout: 5 }).onCallKeys(menu).manifest(), BotError, "has bot.onCallKeys but no bot.onCallSpeech");
  const ai = new Bot("accueil", { calls: Calls.AI, timeout: 5 }).tool("etat_commande", TOOL, ({ numero }) => ({ numero })).onCallKeys(menu);
  assert.deepEqual([ai.manifest().evenements, ai.manifest().appels], [["connector.tool", "call.keys"], { mode: "ia" }]);
  refused(() => new Bot("accueil", { timeout: 9 }).onCallKeys(menu), BotError, "A bot that answers calls has 6 seconds at most");
  refused(() => codeBot().onCallKeys(menu), BotError, "bot.onCallKeys is already set");
  refused(() => new Bot("accueil").onCallKeys("1"), BotError, "bot.onCallKeys takes a function (turn, ctx) => new Say(\"...\")");
});

test("a manifest written by hand: call.keys is an event, it needs call.speech unless our AI leads the calls", async () => {
  assert.ok(EVENTS.includes("call.keys"));
  const bare = "export const handle = async () => ({ dire: \"Oui.\" });\n";
  const base = { runtime: "node", entree: "bot.mjs", nom: "accueil", delai_s: 5 };
  const defectsOf = async (changes) => readManifest(folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) }))
    .then(() => [], (error) => { assert.ok(error instanceof TechnasError && error.code === "invalid_function", String(error)); return error.defects; });
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.keys"] }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.keys"] }),
    ["`evenements`: \"call.keys\" needs \"call.speech\", the event that answers the caller. Without it nobody would speak"]);
  assert.deepEqual(await defectsOf({ evenements: ["connector.tool", "call.keys"], outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro." }],
    appels: { mode: "ia" } }), []);
});

test("responseDefects: the answer to call.keys is checked as the answer to call.speech", () => {
  assert.deepEqual(responseDefects("call.keys", { dire: "La commande 42 part demain.", fin: "raccrocher" }), []);
  assert.deepEqual(responseDefects("call.keys", { dire: "" }), ["`dire` is what the voice says, 1 to 600 characters: a call is never silent"]);
  assert.deepEqual(responseDefects("call.keys", { dire: "Oui.", fin: "transferer" }), ["`fin` is \"raccrocher\" or \"humain\""]);
  assert.deepEqual(responseDefects("call.keys", { dire: "Oui.", citer: "wamid.1" }), ["`citer` goes with the answer to a written message: there is no message to quote here"]);
});

test("callKeysEvent: the event of the wire, end by default, and keys that a phone cannot press refused before any call", () => {
  assert.deepEqual(callKeysEvent("1234"), { type: "call.keys", keys: "1234", end: "terminator", channel: "whatsapp", from: "22890000000" });
  assert.deepEqual(callKeysEvent("", { end: KeysEnd.TIMEOUT, turn: 2, elapsed: 9, from: "33612345678", state: { vu: 1 } }),
    { type: "call.keys", keys: "", end: "timeout", turn: 2, elapsed: 9, channel: "whatsapp", from: "33612345678", state: { vu: 1 } });
  for (const wrong of ["12a", "1".repeat(33), 12, null]) {
    assert.throws(() => callKeysEvent(wrong), (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("0-9, * and #"));
  }
  assert.throws(() => callKeysEvent("1", { end: "hash" }), /end is a KeysEnd constant: "terminator", "timeout", "max"/);
});

const head = (options) => `import { Bot, Calls, KeysEnd, Say, t } from "technas/bot";
const bot = new Bot("accueil", { timeout: 5${options} });
`;
const KEYS = `bot.onCallKeys((turn, ctx) => {
  if (turn.end === KeysEnd.TERMINATOR && turn.digits) { ctx.state.order = turn.digits; return new Say(\`La commande \${turn.digits} part demain.\`).text("Suivi envoyé."); }
  return new Say(\`Fin \${turn.end}, touches \${turn.keys || "aucune"}.\`);
});
`;
const END = "export const handle = bot.handle;\n";
const CODE_BOT = `${head("")}bot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));\n${KEYS}${END}`;
const SPEECH_BOT = `${head("")}bot.onMessage((message, ctx) => "Bonjour");\nbot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));\n${END}`;
const AI_BOT = `${head(", calls: Calls.AI")}bot.instructions("Vouvoie toujours.");
bot.tool("etat_commande", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro") } }, ({ numero }) => ({ numero }));
${KEYS}${END}`;
const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line));

test("check: the row `calls` says that your code answers the keys, with Calls.CODE and with Calls.AI; refused without onCallSpeech", async () => {
  let r = await technas(["check", folder({ "bot.mjs": CODE_BOT })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(rowOf(r.out), ["  calls     your code answers each turn (onCallSpeech) and the keys pressed (onCallKeys)"]);
  assert.ok(r.out.includes("  events    call.speech, call.keys\n"), r.out);
  r = await technas(["check", folder({ "bot.mjs": AI_BOT })]);
  assert.deepEqual(rowOf(r.out), ["  calls        our AI answers the phone with your 1 tool and your instructions; your code answers the keys pressed (onCallKeys)"]);
  r = await technas(["check", folder({ "bot.mjs": SPEECH_BOT })]);
  assert.deepEqual(rowOf(r.out), ["  calls     your code answers each turn (onCallSpeech)"]);
  r = await technas(["check", folder({ "bot.mjs": `${head("")}bot.onMessage((message, ctx) => "Bonjour");\n${KEYS}${END}` })]);
  assert.deepEqual([r.code, r.seen.length], [1, 0]);
  assert.ok(r.err.includes("has bot.onCallKeys but no bot.onCallSpeech"), r.err);
});

test("run --call-keys: the keys shown as the caller pressed them, then the voice; --keys-end; the memory kept; mistakes said before anything runs", async () => {
  const root = folder({ "bot.mjs": CODE_BOT });
  let r = await technas(["run", root, "--call-keys", "1234", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › [keys] 1234 #\nBot (voice) › La commande 1234 part demain.\nBot › Suivi envoyé.\nmemory · order=1234\n"), r.out);
  r = await technas(["run", root, "--call-keys", "12", "--keys-end", "timeout", "--state", "{}", "--json"]);
  const ran = JSON.parse(r.out);
  assert.deepEqual([ran.ok, ran.response], [true, { dire: "Fin timeout, touches 12." }]);
  r = await technas(["run", root, "--call-keys", "", "--keys-end", "max", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith("Caller › [keys]  · the most keys\nBot (voice) › Fin max, touches aucune.\n"), r.out);
  r = await technas(["run", root, "--call-keys", "", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith("Caller › [keys] #\n"), r.out);
  r = await technas(["run", root, "--call-keys", "7", "--keys-end", "timeout", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith("Caller › [keys] 7 · then 3 s without a key\n"), r.out);
  r = await technas(["run", root, "--call-keys", "12", "--raw", "--state", "{}"]);
  assert.deepEqual(JSON.parse(r.out), { dire: "La commande 12 part demain.", actions: [{ type: "texte", texte: "Suivi envoyé." }], etat: { order: "12" } });
  // Said before anything is played, exit 2.
  for (const [argv, words] of [[["--call-keys", "12a"], "--call-keys is what the caller pressed, 32 keys at most among 0-9, * and #"],
    [["--call-keys", "1".repeat(33)], "32 keys at most"], [["--call-keys", "12", "--keys-end", "hash"], "--keys-end is one of terminator, timeout, max"],
    [["--message", "42", "--keys-end", "timeout"], "--keys-end goes with --call-keys"], [["--call-keys", "1", "--call-speech", "Oui"], "give one event"]]) {
    r = await technas(["run", root, ...argv]);
    assert.ok(r.code === 2 && r.err.includes(words), `${argv.join(" ")}: ${r.err}`);
  }
  r = await technas(["run", root, "--web", "--call-keys", "1"]);
  assert.ok(r.code === 2 && r.err.includes("--web serves the app"), r.err);
  // A bot that does not take keys: what is missing is said, with the fallback.
  r = await technas(["run", folder({ "bot.mjs": SPEECH_BOT }), "--call-keys", "1"], { env: { NO_COLOR: "1" } });
  assert.ok(r.code === 1 && r.out.includes("bot.onCallKeys("), r.out);
  // Calls.AI: the keys reach the code.
  r = await technas(["run", folder({ "bot.mjs": AI_BOT }), "--call-keys", "42", "--state", "{}", "--json"]);
  assert.equal(JSON.parse(r.out).response.dire, "La commande 42 part demain.");
});

test("invoke --call-keys: the event of the wire is sent, and the answer shown as a call", async () => {
  const spoken = { ok: true, outcome: "ok", version: 3, ms: 12, response: { dire: "Votre commande 1234 part demain." }, logs: "" };
  const r = await technas(["invoke", "accueil", "--call-keys", "1234", "--keys-end", "timeout"], { reply: () => ({ status: 200, body: spoken }), env: { TECHNAS_SECRET: SECRET } });
  assert.deepEqual([r.code, r.out], [0, "Caller › [keys] 1234 · then 3 s without a key\nBot (voice) › Votre commande 1234 part demain.\nok · v3 · 12 ms\n"]);
  assert.deepEqual(r.seen[0].body, { event: { type: "call.keys", keys: "1234", end: "timeout", channel: "whatsapp", from: "22890000000" } });
});

test("chat /keys: keys of a call played live, said like a run; a bot without onCallKeys and a wrong line are said", async () => {
  const root = folder({ "bot.mjs": `${head("")}bot.onMessage((message, ctx) => "Bonjour");\nbot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));\n${KEYS}${END}` });
  let r = await technas(["chat", root], { outTty: true, keys: ["/keys 1234\r", "/keys 9 timeout\r", "/keys 12a\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  const shown = r.out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, ""));
  assert.ok(shown.includes("/keys 1234 plays keys pressed during a call (then timeout or max to end them otherwise than by #)."), shown.join("\n"));
  for (const line of ["Caller › [keys] 1234 #", "Bot (voice) › La commande 1234 part demain.", "Bot › Suivi envoyé.", "Caller › [keys] 9 · then 3 s without a key",
    "Bot (voice) › Fin timeout, touches 9.",
    "  │ ! /keys 1234 plays the keys 1234 then #; /keys 1234 timeout or max ends them otherwise (32 keys at most, among 0-9, * and #)"]) {
    assert.ok(shown.includes(line), `${line}\n${shown.join("\n")}`);
  }
  assert.ok(shown.at(-2).startsWith("Conversation over · 2 messages"), shown.at(-2));
  r = await technas(["chat", folder({ "bot.mjs": SPEECH_BOT })], { outTty: true, keys: ["/keys 1\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.ok(r.out.includes("this bot does not receive the keys of a call: add the handler of the keys (bot.onCallKeys in node)") && !r.out.includes("/keys 1234 plays"), r.out);
});

test("the guide: the options, the handler, the classes, the limits, the wire, and the rules of a call led by our AI", () => {
  const run = GUIDE.commands.find((c) => c.name === "run");
  const invoke = GUIDE.commands.find((c) => c.name === "invoke");
  for (const command of [run, invoke]) {
    assert.ok(command.options.some((o) => o.flags[0] === "--call-keys" && o.takes_value) && command.options.some((o) => o.flags[0] === "--keys-end" && o.takes_value), command.name);
    assert.ok(command.examples.some((e) => e.includes("--call-keys 1234")), command.name);
  }
  const bot = GUIDE.classes.find((c) => c.name === "Bot").members.map((m) => m.name);
  assert.ok(bot.includes("onCallKeys") && bot.includes("testCallKeys"));
  assert.deepEqual(GUIDE.classes.find((c) => c.name === "KeysEnd").members.map((m) => m.name), ["Terminator", "Timeout", "Max"]);
  assert.deepEqual(GUIDE.classes.find((c) => c.name === "CallKeys").members.map((m) => m.name), ["id", "keys", "end", "digits", "turn", "elapsed", "sender", "country", "language", "usage", "stream", "canShow"]);
  const limit = (name) => GUIDE.limits.find((one) => one.name === name);
  assert.deepEqual([limit("call_tools").value, limit("call_keys").value, limit("call_keys_silence").value], [8, 32, 3]);
  assert.ok(limit("call_tools").text.includes("8 tools at most, the same as in writing; our hand-off to your team comes on top"));
  assert.ok(limit("call_tool_calls").text.includes("keys pressed included"));
  assert.deepEqual(GUIDE.calls.handlers.find((h) => h.method === "onCallKeys"), { method: "onCallKeys", receives: "CallKeys",
    returns: "Say or string, on every path, as for onCallSpeech: the keys the caller pressed (turn.keys, turn.end, turn.digits)", try: "technas run . --call-keys 1234" });
  const rules = GUIDE.calls.modes.rules.join(" ");
  for (const word of ["call.text is what the caller said", "counted on the AI balance of your account", "the voice says the fallback of the bot and hangs up",
    "8 tools at most, the same as in writing", "bot.onCallKeys stays possible"]) assert.ok(rules.includes(word), word);
  assert.ok(!rules.includes("5 tools") && !rules.includes("call.text is empty"));
  const keys = GUIDE.wire.events.find((one) => one.event.type === "call.keys");
  assert.deepEqual([keys.event.keys, keys.event.end, keys.answer.dire], ["1234", "terminator", "Votre commande 1234 part demain."]);
  assert.ok(GUIDE.wire.manifest_rules.includes("call.start, call.keys or call.end needs call.speech, unless appels is { mode: \"ia\" }"));
  const text = guideText().replace(/\n\s+/g, " ");
  for (const word of ["bot.onCallKeys receives CallKeys", "$ technas run . --call-keys 1234", "KeysEnd: KeysEnd.TERMINATOR, KeysEnd.TIMEOUT, KeysEnd.MAX",
    "--keys-end END", "never write turn.keys in the journal"]) assert.ok(text.includes(word), word);
  assert.ok(!text.includes("5 tools at most"));
});

test("the docs: the keys of a call, the 8 tools, the AI balance, what the guard receives; the media examples; nothing that must not be there", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["bot.onCallKeys(", "KeysEnd.TERMINATOR", "KeysEnd.TIMEOUT", "KeysEnd.MAX", "turn.digits", "--call-keys 1234", "--keys-end timeout", "testCallKeys(", "/keys 1234",
      "call.keys", "speech.transcribe(", "api.example.com/receipts".slice(0, name === "llms.txt" ? 0 : 99)]) assert.ok(text.includes(word), `${name}: ${word}`);
    const english = name === "README.md";
    for (const word of english ? ["8 tools at most, the same as in writing", "counted on the AI balance of your account", "the voice says the `fallback` of the bot and hangs up",
      "`call.text` is what the caller said", "never write `turn.keys` in the logs"]
      : ["8 outils au plus", "les mêmes qu'à l'écrit", "solde IA", "raccroche", "ce que la personne a dit", "journal"]) assert.ok(text.includes(word), `${name}: ${word}`);
    for (const word of ["5 tools at most", "5 outils au plus", "`call.text` est vide", "`call.text` is empty", "`call.text` vide", "Je ne sais pas encore écouter"]) {
      assert.ok(!text.includes(word), `${name}: ${word}`);
    }
    assert.deepEqual(["AWS", "Lambda", "Amazon", "\u2014"].filter((word) => text.includes(word)), [], name);
  }
});

test("the model of init --more: a keypad menu, the voice note written down, the receipt kept; KeysEnd imported, nothing invented", () => {
  const model = read("src/templates/node-more/bot.mjs");
  for (const word of ["bot.onCallKeys((turn, ctx) => {", "// The menu the voice reads: for an order, 1; or the order number, then #.", "turn.keys === Key.Order", "turn.end === KeysEnd.TERMINATOR",
    "turn.digits", "technas run . --call-keys 42", "export const Key = Object.freeze({ Order: \"1\" });", "ctx.technas.speech.transcribe({ audio: data,", "async function keepReceipt(",
    "https://api.example.com/receipts", "Word.Receipt", "(8 at most)"]) assert.ok(model.includes(word), word);
  assert.ok(/^import \{[^}]*\bKeysEnd\b[^}]*\} from "technas\/bot";$/m.test(model));
  assert.ok(!model.includes("receipts?") && !model.includes("Je ne sais pas encore écouter"), "the number never in an address; the voice note is no longer refused");
  const tests = read("src/templates/node-more/bot.test.mjs");
  for (const word of ["bot.testCallKeys(Key.Order)", "KeysEnd.TIMEOUT", "speech: { transcribe:", "\"R-7\"", "\"call.keys\""]) assert.ok(tests.includes(word), word);
  for (const text of [model, tests]) assert.deepEqual(["\u2014", "AWS", "Lambda", "Amazon"].filter((word) => text.includes(word)), []);
});
