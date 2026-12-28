// 0.9.0 : le renvoi à l'équipe fait ce qu'il dit. L'équipe du bot (`Team`), la clé `equipe` du manifeste, la ligne
// `team` de `check` et de `deploy`, le client (`handoffs`, `handBack`, `handBackAll`), les commandes `handoffs` et
// `handback`, ce que `run` et `invoke` disent sous un renvoi, et le silence que `chat` simule. Aucun réseau.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Duration, LIMITS, Notify, Reply, Team } from "../src/bot.mjs";
import { Handoff, HandoffBy, TechnasError, createTechnasFunctions, readManifest } from "../src/functions.js";
import { GUIDE, commandHelp, guideText } from "../src/guide.js";
import { handedOver, span, strip } from "../src/tui.js";
import { SECRET, technas } from "./helpers.mjs";

const ESC = "\u001b";
const tmp = mkdtempSync(join(tmpdir(), "technas-handoffs-"));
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

function refused(build, type, ...words) {
  let error = null;
  try {
    build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof type, `should have thrown ${type.name}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} is missing in: ${error.message}`);
  return error;
}

async function rejected(promise, type, ...words) {
  const error = await promise.then(() => null, (caught) => caught);
  assert.ok(error instanceof type, `should have thrown ${type.name}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} is missing in: ${error.message}`);
  return error;
}

// Le même bot, avec et sans équipe : il passe la main sur « conseiller », en appel aussi.
const bot = (team) => `import { Bot, Reply, Say, Team } from "technas/bot";
const bot = new Bot("accueil", { fallback: "Un instant."${team ? ', team: new Team({ email: "equipe@example.com" })' : ""} });
bot.onMessage((message, ctx) => (message.text === "conseiller" ? Reply.text("Je note.").handoff("Je préviens l'équipe.") : Reply.text("Bonjour !")));
bot.onCallSpeech((turn, ctx) => new Say("Je préviens l'équipe, on vous rappelle.").handoff());
export const handle = bot.handle;
`;
const WITH_TEAM = bot(true);
const WITHOUT_TEAM = bot(false);
const HINT = "handed to your team · in production the bot then stays silent for this person for 2 hours, or until: technas handback";

// Ce que rend GET /v1/handoffs : une personne qui attend, une à qui le bot répond de nouveau.
const WAITING = { number: "22890000001", at: 1797000000, by: "bot", said: "Je veux parler à un conseiller", silent_s: 5400,
  since: [{ at: 1797000060, said: "Vous êtes là ?" }, { at: 1797000120, said: "Allô" }] };
const ANSWERED = { number: "22890000002", at: 1796990000, by: "ai", said: "Vous livrez\nsur Mars ?", silent_s: 0, since: [] };
const LIST = { handoffs: [WAITING, ANSWERED], pause_s: 7200, team: true };

// ---- Team, et le manifeste --------------------------------------------------------------------------

test("Team: one e-mail address, checked when it is built, and never changed after", () => {
  const team = new Team({ email: "  equipe@example.com " });
  assert.deepEqual([team.email, team.toWire(), Object.isFrozen(team)], ["equipe@example.com", { email: "equipe@example.com" }, true]);
  assert.equal(new Team({ email: `${"a".repeat(242)}@exemple.com` }).email.length, LIMITS.emailLength);
  for (const wrong of ["", "   ", "equipe", "equipe@", "@exemple.com", "equipe@exemple", "a b@exemple.com", "a@exemple.com, b@exemple.com", "a@exemple.com;b@exemple.com",
    "Awa <awa@exemple.com>", "a@@exemple.com", "a@exemple.com."]) {
    refused(() => new Team({ email: wrong }), BotError, "`email`", "equipe@example.com");
  }
  refused(() => new Team({ email: "a@b.c, d@e.f" }), BotError, "ONE e-mail address", "a group or a shared mailbox");
  refused(() => new Team({ email: `${"a".repeat(243)}@exemple.com` }), BotError, "255 characters, 254 at most");
  for (const wrong of [null, 42, ["equipe@example.com"]]) refused(() => new Team({ email: wrong }), BotError, "`email` is the e-mail address of your team");
  refused(() => new Team({ email: undefined }), BotError, "A team needs a contact");
  refused(() => new Team({}), BotError, "A team needs a contact", 'new Team({ whatsapp: "+22890000000" })');
  refused(() => new Team("equipe@example.com"), BotError, 'new Team({ email: "equipe@example.com" })');
  refused(() => new Team(), BotError, 'new Team({ email: "equipe@example.com" })');
  refused(() => new Team({ email: "equipe@example.com", phone: "22890000000" }), BotError, "Unknown field `phone`");
  assert.equal(refused(() => new Team({ email: "x" }), BotError).code, "invalid_bot");
});

test("Team: an e-mail, a WhatsApp number, or both; Notify says how, and the manifest stays compatible", () => {
  assert.deepEqual({ ...Notify }, { Both: "les_deux", First: "le_premier" });
  assert.ok(Object.isFrozen(Notify));
  const both = new Team({ email: "equipe@example.com", whatsapp: " +22890000000 " });
  assert.deepEqual([both.email, both.whatsapp, both.notify, both.toWire()],
    ["equipe@example.com", "22890000000", Notify.BOTH, { email: "equipe@example.com", whatsapp: "22890000000" }]);
  const first = new Team({ email: "equipe@example.com", whatsapp: "22890000000", notify: Notify.FIRST });
  assert.deepEqual(first.toWire(), { email: "equipe@example.com", whatsapp: "22890000000", avis: "le_premier" });
  const phone = new Team({ whatsapp: "+33752956448" });
  assert.deepEqual([phone.email, phone.toWire()], [null, { whatsapp: "33752956448" }]);
  assert.deepEqual(new Team({ email: "equipe@example.com" }).toWire(), { email: "equipe@example.com" }, "the old shape, unchanged");
  assert.deepEqual(new Team({ email: "a@b.co", notify: Notify.BOTH }).toWire(), { email: "a@b.co" }, "avis left out for the default");
  assert.equal(new Team({ whatsapp: "12345678" }).whatsapp, "12345678");
  assert.equal(new Team({ whatsapp: "123456789012345" }).whatsapp, "123456789012345");
  for (const wrong of ["", "1234567", "1234567890123456", "+228 90 00 00 00", "228-90000000", "++22890000000", "abc", 22890000000, null]) {
    refused(() => new Team({ whatsapp: wrong }), BotError, "`whatsapp` is the number of your team", "8 to 15");
  }
  for (const wrong of ["les_deux_", "both", "BOTH", 1, null, { both: true }]) refused(() => new Team({ email: "a@b.co", notify: wrong }), BotError, "Notify.BOTH or Notify.FIRST");
  refused(() => new Team({ notify: Notify.FIRST }), BotError, "A team needs a contact");
  assert.ok(Object.isFrozen(both));
  assert.deepEqual(new Bot("accueil", { team: first }).onMessage(() => "Bonjour").manifest().equipe, { email: "equipe@example.com", whatsapp: "22890000000", avis: "le_premier" });
});

test("Duration and the silence of a team: an object from 0 to 24 hours, to the minute, never a bare number", () => {
  assert.deepEqual([Duration.minutes(30).seconds, Duration.hours(2).minutes, Duration.ZERO.seconds, Duration.seconds(90).minutes], [1800, 120, 0, 1.5]);
  assert.deepEqual([String(Duration.minutes(30)), String(Duration.hours(2)), String(Duration.seconds(90))], ["30 min", "2 h", "90 s"]);
  assert.ok(Object.isFrozen(Duration.ZERO) && Duration.ZERO instanceof Duration);
  for (const wrong of [-1, Number.NaN, Infinity, "30", null]) refused(() => Duration.minutes(wrong), BotError, "Duration.minutes(…) takes a number");
  refused(() => Duration.seconds(1.5), BotError, "not a whole number of seconds");
  assert.equal(new Team({ email: "a@b.co" }).silence, null);
  assert.ok(!("silence_min" in new Team({ email: "a@b.co" }).toWire()));
  assert.deepEqual(new Team({ email: "a@b.co", silence: Duration.minutes(30) }).toWire(), { email: "a@b.co", silence_min: 30 });
  assert.deepEqual(new Team({ whatsapp: "22890000000", silence: Duration.ZERO }).toWire(), { whatsapp: "22890000000", silence_min: 0 });
  assert.equal(new Team({ email: "a@b.co", silence: Duration.hours(24) }).toWire().silence_min, 1440);
  for (const wrong of [30, 1800, "30", true, { minutes: 30 }, null]) refused(() => new Team({ email: "a@b.co", silence: wrong }), BotError, "`silence` is a Duration, never a bare number");
  refused(() => new Team({ email: "a@b.co", silence: Duration.minutes(24 * 60 + 1) }), BotError, "from 0 to 24 hours");
  refused(() => new Team({ email: "a@b.co", silence: Duration.seconds(90) }), BotError, "counted to the minute");
});

test("the manifest: `equipe` takes an e-mail, a number, or both, and `avis`; the old { email } stays valid", async () => {
  const bare = "export const handle = () => ({ actions: [{ type: \"texte\", texte: \"Bonjour\" }] });\n";
  const written = (equipe) => folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ nom: "accueil", runtime: "node", entree: "bot.mjs", equipe }) });
  for (const right of [{ email: "equipe@example.com" }, { whatsapp: "22890000000" }, { email: "a@b.co", whatsapp: "22890000000", avis: "le_premier" },
    { email: "a@b.co", avis: "les_deux" }, { email: "a@b.co", silence_min: 0 }, { email: "a@b.co", silence_min: 1440 }]) {
    assert.deepEqual((await readManifest(written(right))).equipe, right);
  }
  for (const wrong of [{ avis: "le_premier" }, { whatsapp: "+22890000000" }, { whatsapp: "1234567" }, { whatsapp: 22890000000 }, { email: "a@b.co", avis: "both" },
    { email: "a@b.co", telephone: "22890000000" }, { email: "a@b.co", silence_min: 1441 }, { email: "a@b.co", silence_min: -1 },
    { email: "a@b.co", silence_min: 30.5 }, { email: "a@b.co", silence_min: "30" }, { email: "a@b.co", silence_min: true }]) {
    await rejected(readManifest(written(wrong)), TechnasError, "`equipe` is {");
  }
});

test("check and deploy: the `team` line with a WhatsApp number says the 24 h window, and both or first", async () => {
  const withNumber = (fields) => folder({ "bot.mjs": `import { Bot, Notify, Reply, Team } from "technas/bot";
const bot = new Bot("accueil", { fallback: "Un instant.", team: new Team(${fields}) });
bot.onMessage(() => Reply.text("Bonjour !"));
export const handle = bot.handle;
` });
  let r = await technas(["check", withNumber('{ email: "equipe@example.com", whatsapp: "+22890000000" }')]);
  assert.ok(r.out.includes("\n  team      equipe@example.com · +22890000000 (WhatsApp when its 24 h window is open), both\n"), r.out);
  r = await technas(["check", withNumber('{ email: "equipe@example.com", whatsapp: "+22890000000", notify: Notify.FIRST }')]);
  assert.ok(r.out.includes("\n  team      equipe@example.com · +22890000000 (WhatsApp when its 24 h window is open), first\n"), r.out);
  r = await technas(["check", withNumber('{ whatsapp: "+22890000000" }')]);
  assert.ok(r.out.includes("\n  team      +22890000000 (WhatsApp when its 24 h window is open)\n"), r.out);
  const hosted = { name: "accueil", runtime: "node", version: 1, events: ["whatsapp.message"], tools: [], timeout_s: 3, versions: [], secrets: [] };
  r = await technas(["deploy", withNumber('{ email: "equipe@example.com", whatsapp: "+22890000000", notify: Notify.FIRST }')],
    { reply: () => ({ status: 200, body: hosted }), env: { TECHNAS_PLAIN: "1" } });
  assert.ok(r.out.includes("\n  team      equipe@example.com · +22890000000 (WhatsApp when its 24 h window is open), first\n"), r.out);
  assert.deepEqual(r.seen[0].body.manifest.equipe, { email: "equipe@example.com", whatsapp: "22890000000", avis: "le_premier" });
  const quiet = (fields) => folder({ "bot.mjs": `import { Bot, Duration, Reply, Team } from "technas/bot";
const bot = new Bot("accueil", { fallback: "Un instant.", team: new Team(${fields}) });
bot.onMessage((message) => (message.text === "conseiller" ? Reply.handoff("Je préviens l'équipe.") : Reply.text("Bonjour !")));
export const handle = bot.handle;
` });
  const thirty = quiet('{ email: "equipe@example.com", whatsapp: "+22890000000", silence: Duration.minutes(30) }');
  r = await technas(["deploy", thirty], { reply: () => ({ status: 200, body: hosted }), env: { TECHNAS_PLAIN: "1" } });
  assert.ok(r.out.includes("\n  team      equipe@example.com · +22890000000 (WhatsApp when its 24 h window is open), both, silent 30 min\n"), r.out);
  assert.equal(r.seen[0].body.manifest.equipe.silence_min, 30);
  const never = quiet('{ email: "equipe@example.com", silence: Duration.ZERO }');
  r = await technas(["check", never]);
  assert.ok(r.out.includes("\n  team      equipe@example.com (told by e-mail at each hand-off), never silent\n"), r.out);
  // run says the silence the folder declares; chat plays it (never silent with Duration.ZERO).
  r = await technas(["run", thirty, "--message", "conseiller"]);
  assert.ok(r.out.includes("in production the bot then stays silent for this person for 30 minutes, or until: technas handback"), r.out);
  r = await technas(["run", never, "--message", "conseiller"]);
  assert.ok(r.out.includes("handed to your team · in production your team is told, and the bot never goes silent for this person"), r.out);
  r = await technas(["chat", never], { outTty: true, keys: ["conseiller\r", "encore\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.ok(r.out.includes("Bot › Bonjour !") && !r.out.includes("the bot stays silent"), r.out);
});

test("Bot: `team` takes a Team and nothing else; the manifest carries `equipe` only when a team is declared", () => {
  const team = new Team({ email: "equipe@example.com" });
  const withTeam = new Bot("accueil", { team }).onMessage(() => "Bonjour");
  assert.equal(withTeam.team, team);
  assert.deepEqual(withTeam.manifest().equipe, { email: "equipe@example.com" });
  assert.deepEqual(Object.keys(withTeam.manifest()).at(-1), "equipe");
  for (const none of [{}, { team: null }, { team: undefined }]) {
    const alone = new Bot("accueil", none).onMessage(() => "Bonjour");
    assert.equal(alone.team, null);
    assert.ok(!("equipe" in alone.manifest()), "no key without a team");
  }
  for (const wrong of ["equipe@example.com", { email: "equipe@example.com" }, true, 42]) {
    refused(() => new Bot("accueil", { team: wrong }), BotError, "`team` is a Team object", 'team: new Team({ email: "equipe@example.com" })');
  }
  // Un renvoi reste un renvoi, avec ou sans équipe.
  assert.deepEqual(Reply.handoff("À vous.").toWire(), { actions: [{ type: "humain", texte: "À vous." }] });
});

test("the manifest read from a folder: `equipe` with a team, absent without, and refused in any other shape", async () => {
  assert.deepEqual((await readManifest(folder({ "bot.mjs": WITH_TEAM }))).equipe, { email: "equipe@example.com" });
  assert.ok(!("equipe" in await readManifest(folder({ "bot.mjs": WITHOUT_TEAM }))));
  const bare = "export const handle = () => ({ actions: [{ type: \"texte\", texte: \"Bonjour\" }] });\n";
  const written = (equipe) => folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ nom: "accueil", runtime: "node", entree: "bot.mjs", equipe }) });
  assert.deepEqual((await readManifest(written({ email: "equipe@example.com" }))).equipe, { email: "equipe@example.com" });
  for (const wrong of ["equipe@example.com", {}, { email: "equipe" }, { email: "a@b.c", nom: "Awa" }, { email: `${"a".repeat(243)}@exemple.com` }, ["a@b.c"], null]) {
    const error = await rejected(readManifest(written(wrong)), TechnasError, "`equipe` is { \"email\"?: \"equipe@example.com\", \"whatsapp\"?: \"22890000000\"");
    assert.equal(error.code, "invalid_function");
  }
});

// ---- check et deploy --------------------------------------------------------------------------------

test("check: the `team` line says who is told, or, in yellow, that the account owner is", async () => {
  const told = folder({ "bot.mjs": WITH_TEAM });
  const nobody = folder({ "bot.mjs": WITHOUT_TEAM });
  let r = await technas(["check", told]);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes("\n  team      equipe@example.com (told by e-mail at each hand-off)\n  sdk       technas/bot only"), r.out);
  r = await technas(["check", nobody]);
  assert.ok(r.out.includes("\n  team      none declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads\n  sdk       technas/bot only"), r.out);
  assert.ok(!r.out.includes(ESC));
  r = await technas(["check", nobody], { outTty: true, env: { FORCE_COLOR: "1" } });
  assert.ok(r.out.includes(`${ESC}[33mnone declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads${ESC}[0m`), "yellow on a terminal");
  r = await technas(["check", told], { outTty: true, env: { FORCE_COLOR: "1" } });
  assert.ok(strip(r.out).includes("equipe@example.com (told by e-mail at each hand-off)") && !r.out.includes(`${ESC}[33m`));
  // --json : le manifeste, avec `equipe` quand elle est déclarée, et rien de plus qu'avant sans elle.
  assert.deepEqual(JSON.parse((await technas(["check", told, "--json"])).out).manifest.equipe, { email: "equipe@example.com" });
  const data = JSON.parse((await technas(["check", nobody, "--json"])).out);
  assert.ok(!("equipe" in data.manifest));
  assert.deepEqual(Object.keys(data), ["ok", "manifest", "archive", "bot", "sdk", "files", "bytes", "unpackedBytes", "warnings"]);
});

test("deploy: the same `team` line in its table, the address sent in the manifest, and --json as before", async () => {
  const hosted = { name: "accueil", runtime: "node", version: 1, events: ["whatsapp.message", "call.speech"], tools: [], timeout_s: 3, versions: [], secrets: [] };
  const reply = () => ({ status: 200, body: hosted });
  let r = await technas(["deploy", folder({ "bot.mjs": WITH_TEAM })], { reply, env: { TECHNAS_PLAIN: "1" } });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes("\n  timeout   3 s\n  calls     your code answers each turn (onCallSpeech)\n  team      equipe@example.com (told by e-mail at each hand-off)\nTry it:"), r.out);
  assert.deepEqual(r.seen[0].body.manifest.equipe, { email: "equipe@example.com" });
  r = await technas(["deploy", folder({ "bot.mjs": WITHOUT_TEAM })], { reply, env: { TECHNAS_PLAIN: "1" } });
  assert.ok(r.out.includes("\n  timeout   3 s\n  calls     your code answers each turn (onCallSpeech)\n  team      none declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads\nTry it:"), r.out);
  assert.ok(!("equipe" in r.seen[0].body.manifest));
  r = await technas(["deploy", folder({ "bot.mjs": WITH_TEAM }), "--json"], { reply });
  assert.deepEqual(Object.keys(JSON.parse(r.out)), ["name", "runtime", "version", "events", "tools", "timeoutS", "memoryMb", "fallback", "instructions", "media", "updatedAt", "versions", "secrets"]);
  assert.ok(!r.out.includes("equipe@example.com"), "the address never comes back from Technas");
});

// ---- Le client --------------------------------------------------------------------------------------

function client(reply) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    seen.push({ method: init.method, path: u.pathname, query: u.search, body: init.body, authorization: init.headers.Authorization });
    const { status = 200, body } = reply(seen.at(-1));
    return new Response(JSON.stringify(body), { status });
  };
  return { functions: createTechnasFunctions({ secret: SECRET, fetch }), seen };
}

test("functions.handoffs: GET /v1/handoffs, answered with objects, the pause and the team", async () => {
  const { functions, seen } = client(() => ({ body: LIST }));
  const found = await functions.handoffs();
  assert.deepEqual(seen, [{ method: "GET", path: "/v1/handoffs", query: "", body: undefined, authorization: "Bearer pk_demo12345678" }]);
  assert.deepEqual([found.handoffs.length, found.pauseS, found.team], [2, 7200, true]);
  const [first, second] = found.handoffs;
  assert.ok(first instanceof Handoff && Object.isFrozen(first) && Object.isFrozen(first.since) && Object.isFrozen(found) && Object.isFrozen(found.handoffs));
  assert.deepEqual([first.number, first.at.toISOString(), first.by, first.said, first.silentFor, first.waiting],
    ["22890000001", "2026-12-11T14:40:00.000Z", HandoffBy.BOT, "Je veux parler à un conseiller", 5400, true]);
  assert.deepEqual(first.since.map((message) => [message.at.toISOString(), message.said]), [["2026-12-11T14:41:00.000Z", "Vous êtes là ?"], ["2026-12-11T14:42:00.000Z", "Allô"]]);
  assert.deepEqual([second.by, second.silentFor, second.waiting, second.since], [HandoffBy.AI, 0, false, []]);
  // La réponse telle qu'elle est venue, pour qui la veut : une copie, jamais l'objet du client.
  assert.deepEqual(found.toWire(), LIST);
  assert.deepEqual(first.toWire(), WAITING);
  found.toWire().handoffs.length = 0;
  assert.equal(found.toWire().handoffs.length, 2);
  const empty = await client(() => ({ body: { handoffs: [], pause_s: 3600, team: false } })).functions.handoffs();
  assert.deepEqual([empty.handoffs, empty.pauseS, empty.team], [[], 3600, false]);
});

test("HandoffBy: frozen constants, the same in the code and in the types, as literals", () => {
  assert.deepEqual([HandoffBy.BOT, HandoffBy.AI, HandoffBy.CALL, HandoffBy.FAILURE], ["bot", "ai", "call", "failure"]);
  assert.deepEqual({ ...HandoffBy }, { Bot: "bot", AI: "ai", Call: "call", Failure: "failure" });
  assert.ok(Object.isFrozen(HandoffBy));
  const types = read("src/functions.d.ts");
  const start = types.indexOf("export declare const HandoffBy: {");
  const declared = Object.fromEntries([...types.slice(start, types.indexOf("\n};", start)).matchAll(/^ {2}readonly (\w+): "([^"]+)";$/gm)].map(([, key, value]) => [key, value]));
  assert.deepEqual(declared, Object.fromEntries(Object.getOwnPropertyNames(HandoffBy).map((name) => [name, HandoffBy[name]])));
  // Un littéral, pas `string` : une faute de frappe dans `handoff.by === "…"` ne compile pas.
  assert.ok(types.includes("export type HandoffByName = (typeof HandoffBy)[keyof typeof HandoffBy];") && types.includes("readonly by: HandoffByName;"));
  for (const word of ["handoffs(): Promise<HandoffList>;", "handBack(number: string): Promise<boolean>;", "handBackAll(): Promise<number>;", "readonly silentFor: number;",
    "readonly waiting: boolean;", "readonly at: Date;", 'equipe?: { email?: string; whatsapp?: string; avis?: "les_deux" | "le_premier"; silence_min?: number };']) assert.ok(types.includes(word), word);
  const botTypes = read("src/bot.d.mts");
  for (const word of ["export declare class Team {", "constructor(fields: TeamFields);", "team?: Team | null;", "readonly team: Team | null;",
    'equipe?: { email?: string; whatsapp?: string; avis?: "le_premier"; silence_min?: number };', "export declare const Notify: {",
    "export declare class Duration {", "static readonly ZERO: Duration;", "readonly silence: Duration | null;", 'readonly Both: "les_deux";', 'readonly First: "le_premier";']) {
    assert.ok(botTypes.includes(word), word);
  }
});

test("functions.handBack and handBackAll: DELETE, with or without +, a boolean and a number", async () => {
  let { functions, seen } = client(() => ({ body: { returned: true } }));
  assert.equal(await functions.handBack("+22890000001"), true);
  assert.equal(await functions.handBack("22890000001"), true);
  assert.deepEqual(seen.map((call) => [call.method, call.path, call.body]), [["DELETE", "/v1/handoffs/22890000001", undefined], ["DELETE", "/v1/handoffs/22890000001", undefined]]);
  assert.equal(await client(() => ({ body: { returned: false } })).functions.handBack("22890000001"), false);
  ({ functions, seen } = client(() => ({ body: { returned: 3 } })));
  assert.equal(await functions.handBackAll(), 3);
  assert.deepEqual(seen.map((call) => [call.method, call.path]), [["DELETE", "/v1/handoffs"]]);
  assert.equal(await client(() => ({ body: { returned: 0 } })).functions.handBackAll(), 0);
});

test("the client: a malformed number never reaches Technas; the errors are those of the functions", async () => {
  const { functions, seen } = client(() => ({ body: { returned: true } }));
  for (const wrong of ["", "+", "abc", "228 90 00 00 01", "22890000001/../functions", "++22890000001", "12345", "1234567890123456", 22890000001, null, undefined]) {
    const error = await rejected(functions.handBack(wrong), TechnasError, "a number is 6 to 15 digits, with its country code, with or without the +: +22890000001");
    assert.equal(error.code, "invalid_request");
  }
  assert.equal(seen.length, 0, "refused before any call");
  const off = client(() => ({ status: 503, body: { code: "unavailable", message: "hosted functions are not open on this account" } })).functions;
  for (const call of [() => off.handoffs(), () => off.handBack("22890000001"), () => off.handBackAll()]) {
    const error = await rejected(call(), TechnasError, "not open");
    assert.deepEqual([error.code, error.status, error.retryable ?? true], ["unavailable", 503, true]);
  }
  const strict = client(() => ({ status: 422, body: { code: "invalid_request", message: "number is malformed" } })).functions;
  assert.deepEqual([(await rejected(strict.handBack("22890000001"), TechnasError)).code, (await rejected(strict.handBack("22890000001"), TechnasError)).status], ["invalid_request", 422]);
  const down = createTechnasFunctions({ secret: SECRET, fetch: async () => { throw new Error("offline"); } });
  assert.equal((await rejected(down.handoffs(), TechnasError, "could not be reached")).code, "unavailable");
  assert.equal((await rejected(createTechnasFunctions({ secret: "" }).handoffs(), TechnasError)).code, "invalid_secret");
});

// ---- technas handoffs, technas handback -------------------------------------------------------------

test("technas handoffs: one line per person, what was written since under it, the hint, without colour the same on every machine", async () => {
  const r = await technas(["handoffs"], { reply: () => ({ status: 200, body: LIST }) });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(r.seen.map((call) => [call.method, call.path]), [["GET", "/v1/handoffs"]]);
  assert.equal(r.out, [
    "+22890000001  2026-12-11 14:40:00Z  bot  Je veux parler à un conseiller  with your team · bot silent for 1 h 30 more",
    "    2026-12-11 14:41:00Z  Vous êtes là ?",
    "    2026-12-11 14:42:00Z  Allô",
    "+22890000002  2026-12-11 11:53:20Z  AI  Vous livrez sur Mars ?  bot answers",
    "Hand a conversation back: technas handback +22890000001",
    ""].join("\n"));
  // Les mêmes lignes dans un terminal sans couleur, en CI, et une fois les couleurs retirées.
  for (const env of [{ NO_COLOR: "1" }, { CI: "true" }, { TECHNAS_PLAIN: "1" }]) {
    assert.equal((await technas(["handoffs"], { reply: () => ({ status: 200, body: LIST }), outTty: true, env })).out, r.out);
  }
  const coloured = await technas(["handoffs"], { reply: () => ({ status: 200, body: LIST }), outTty: true, env: { FORCE_COLOR: "1" } });
  assert.equal(strip(coloured.out), r.out);
  assert.ok(coloured.out.includes(`${ESC}[33mwith your team · bot silent for 1 h 30 more${ESC}[0m`), "who waits: yellow");
  assert.ok(coloured.out.includes(`${ESC}[2mbot answers${ESC}[0m`) && coloured.out.includes(`${ESC}[2mHand a conversation back: technas handback +22890000001${ESC}[0m`), "the rest: dim");
});

test("technas handoffs: who handed over, how long is left, nobody, and the warning without a team address", async () => {
  const one = (fields) => ({ number: "22890000001", at: 1797000000, by: "bot", said: "Bonjour", silent_s: 60, since: [], ...fields });
  const shown = async (body) => (await technas(["handoffs"], { reply: () => ({ status: 200, body }) })).out.split("\n");
  const lines = await shown({ handoffs: [one({ by: "call", said: "", silent_s: 7200 }), one({ by: "failure", silent_s: 0 }), one({ by: "ai", silent_s: 2700 }), one({ silent_s: 1 }),
    one({ silent_s: 3900 })], pause_s: 7200, team: true });
  assert.deepEqual(lines.slice(0, 5), ["+22890000001  2026-12-11 14:40:00Z  call  -  with your team · bot silent for 2 h more",
    "+22890000001  2026-12-11 14:40:00Z  failure  Bonjour  bot answers", "+22890000001  2026-12-11 14:40:00Z  AI  Bonjour  with your team · bot silent for 45 min more",
    "+22890000001  2026-12-11 14:40:00Z  bot  Bonjour  with your team · bot silent for 1 min more", "+22890000001  2026-12-11 14:40:00Z  bot  Bonjour  with your team · bot silent for 1 h 05 more"]);
  assert.deepEqual([span(5400), span(7200), span(3600), span(59), span(60), span(61), span(86400)], ["1 h 30", "2 h", "1 h", "1 min", "1 min", "2 min", "24 h"]);
  // Un texte long est coupé à 120 signes, sur une ligne ; un `by` inconnu s'affiche tel qu'il est venu.
  const long = await shown({ handoffs: [one({ by: "robot", said: `Bonjour\n\n  ${"a".repeat(200)}`, since: [{ at: 1797000060, said: "" }] })], pause_s: 7200, team: true });
  assert.deepEqual(long.slice(0, 2), [`+22890000001  2026-12-11 14:40:00Z  robot  Bonjour ${"a".repeat(111)}…  with your team · bot silent for 1 min more`, "    2026-12-11 14:41:00Z  -"]);
  // Personne : une phrase, et pas d'invitation à rendre une main que personne n'a.
  assert.deepEqual(await shown({ handoffs: [], pause_s: 7200, team: true }), ["No one is with your team.", ""]);
  assert.deepEqual(await shown({ handoffs: [one({ silent_s: 0 })], pause_s: 7200, team: true }), ["+22890000001  2026-12-11 14:40:00Z  bot  Bonjour  bot answers", ""]);
  // Sans adresse sur le compte : l'avertissement, dans la forme node.
  const warning = 'Nobody can be told on this account, so the bot does not hand over. Add team: new Team({ email: "…" }) to your bot.';
  assert.deepEqual(await shown({ handoffs: [], pause_s: 7200, team: false }), ["No one is with your team.", warning, ""]);
  assert.deepEqual((await shown({ handoffs: [one({})], pause_s: 7200, team: false })).slice(1), [warning, "Hand a conversation back: technas handback +22890000001", ""]);
  const coloured = await technas(["handoffs"], { reply: () => ({ status: 200, body: { handoffs: [], pause_s: 7200, team: false } }), outTty: true, env: { FORCE_COLOR: "1" } });
  assert.ok(coloured.out.includes(`${ESC}[33m${warning}${ESC}[0m`));
});

test("technas handoffs --json: the answer of Technas as it is; an error is said like the others", async () => {
  const body = { ...LIST, more: { kept: "as it came" } };
  let r = await technas(["handoffs", "--json"], { reply: () => ({ status: 200, body }) });
  assert.deepEqual([r.code, r.out], [0, `${JSON.stringify(body, null, 2)}\n`]);
  r = await technas(["handoffs", "--json"], { reply: () => ({ status: 200, body }), outTty: true, env: { FORCE_COLOR: "1" } });
  assert.equal(r.out, `${JSON.stringify(body, null, 2)}\n`, "never coloured");
  r = await technas(["handoffs"], { reply: () => ({ status: 503, body: { code: "unavailable", message: "hosted functions are not open on this account" } }) });
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.ok(r.err.startsWith("error: unavailable: hosted functions are not open on this account\nfix: "), r.err);
  r = await technas(["handoffs", "22890000001"]);
  assert.deepEqual([r.code, r.seen.length], [2, 0]);
});

test("technas handback: a person of another channel is named by their id, without a +", async () => {
  // 0.61.1: `technas handback tc-…` answered "+tc-…".
  const back = (returned) => ({ reply: () => ({ status: 200, body: { returned } }) });
  for (const person of ["tc-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c", "instagram-17841400000000000", "messenger-24010000000000009", "telegram-5550001234"]) {
    let r = await technas(["handback", person], back(true));
    assert.deepEqual([r.code, r.out, r.err], [0, `✓ The bot answers ${person} again.\n`, ""]);
    assert.deepEqual(r.seen.map((call) => [call.method, call.path]), [["DELETE", `/v1/handoffs/${person}`]]);
    r = await technas(["handback", person], back(false));
    assert.equal(r.out, `The bot was already answering ${person}.\n`);
  }
});

test("technas handback: one person or everyone, said in one line, --json too", async () => {
  const back = (returned) => ({ reply: () => ({ status: 200, body: { returned } }) });
  let r = await technas(["handback", "+22890000001"], back(true));
  assert.deepEqual([r.code, r.out, r.err], [0, "✓ The bot answers +22890000001 again.\n", ""]);
  assert.deepEqual(r.seen.map((call) => [call.method, call.path]), [["DELETE", "/v1/handoffs/22890000001"]]);
  r = await technas(["handback", "22890000001"], back(true));
  assert.equal(r.out, "✓ The bot answers +22890000001 again.\n", "the number is shown with its +, however it was typed");
  r = await technas(["handback", "+22890000001"], back(false));
  assert.deepEqual([r.code, r.out], [0, "The bot was already answering +22890000001.\n"]);
  r = await technas(["handback", "--all"], back(3));
  assert.deepEqual([r.code, r.out, r.seen.map((call) => [call.method, call.path])], [0, "✓ The bot answers 3 people again.\n", [["DELETE", "/v1/handoffs"]]]);
  assert.equal((await technas(["handback", "--all"], back(1))).out, "✓ The bot answers 1 person again.\n");
  assert.equal((await technas(["handback", "--all"], back(0))).out, "No one was with your team.\n");
  assert.equal((await technas(["handback", "+22890000001", "--json"], back(true))).out, `${JSON.stringify({ returned: true }, null, 2)}\n`);
  assert.equal((await technas(["handback", "+22890000001", "--json"], back(false))).out, `${JSON.stringify({ returned: false }, null, 2)}\n`);
  assert.equal((await technas(["handback", "--all", "--json"], back(3))).out, `${JSON.stringify({ returned: 3 }, null, 2)}\n`);
  r = await technas(["handback", "+22890000001"], { ...back(true), outTty: true, env: { FORCE_COLOR: "1" } });
  assert.equal(r.out, `${ESC}[32m✓${ESC}[0m The bot answers +22890000001 again.\n`);
});

test("technas handback: a wrong command line is said before any call, and the number typed is not echoed", async () => {
  for (const argv of [["handback"], ["handback", "+22890000001", "--all"]]) {
    const r = await technas(argv);
    assert.deepEqual([r.code, r.out, r.seen.length], [2, "", 0]);
    assert.equal(r.err, "error: usage: say who the bot answers again: technas handback +22890000001, or everyone: technas handback --all\nfix: See the examples: technas handback --help.\n");
  }
  for (const wrong of ["abc", "0612", "228-9000-0001", "+228 90 00 00 01"]) {
    const r = await technas(["handback", wrong]);
    assert.deepEqual([r.code, r.out, r.seen.length], [1, "", 0]);
    assert.ok(r.err.startsWith("error: invalid_request: a number is 6 to 15 digits, with its country code, with or without the +: +22890000001 (or the id of a person on another channel: instagram-17841400000000000, tc- then a UUID on Technas Chat)\n") && !r.err.includes(wrong), r.err);
  }
  const r = await technas(["handback", "+22890000001"], { reply: () => ({ status: 422, body: { code: "invalid_request", message: "number is malformed" } }) });
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.ok(r.err.startsWith("error: invalid_request: number is malformed\n"));
});

test("the help and the guide: both commands, the chapter on hand-offs, what handoff does exactly", async () => {
  const help = (await technas(["--help"])).out;
  assert.ok(help.includes("\n  handoffs                        who the bot handed over to your team, and whether it is silent for them\n") && help.includes("\n  handback <number> | --all       give a conversation back to the bot: it answers this person again\n"));
  assert.ok(help.includes("  technas handoffs\n  technas handback +22890000001\n"));
  assert.ok((await technas([])).err.includes("  handoffs  "), "`technas` alone shows them too");
  for (const name of ["handoffs", "handback"]) assert.ok(commandHelp(name).includes(`usage: technas ${name} [-h] [--json] [--no-color]`) && commandHelp(name).includes("Reads the secret from TECHNAS_SECRET, else the key kept by `technas login`."));
  assert.ok(commandHelp("handback").includes("[--all] [number]") && commandHelp("chat").includes("/handback"));
  assert.deepEqual(Object.keys(GUIDE.handoffs), ["summary", "what_happens", "honest", "example", "commands", "sdk"]);
  assert.equal(GUIDE.handoffs.what_happens.length, 4);
  const text = guideText();
  for (const word of ["8. HAND-OFFS TO YOUR TEAM", "new Team({ email", "technas handoffs", "technas handback +22890000001", "technas handback --all", "2 hours by default", "20 messages",
    "30 e-mails an hour", "A failure is not a hand-off", "Voice calls are still answered during the silence", "the owner of the account is told by e-mail", "When nobody can be told", "Notify.FIRST", "24 h window", "functions.handBack(", "functions.handBackAll()",
    "HandoffBy.BOT", "HandoffBy.AI", "HandoffBy.CALL", "HandoffBy.FAILURE", "pauseS", "/handback", "equipe"]) assert.ok(text.includes(word), word);
  const members = (name) => Object.fromEntries(GUIDE.classes.find((c) => c.name === name).members.map((m) => [m.name, m.summary]));
  assert.ok(members("Bot").team.includes("new Team({ email, whatsapp })") && members("Team").email.includes("ONE e-mail address") && members("Team").whatsapp.includes("8 to 15"));
  assert.deepEqual(Object.keys(members("Notify")), ["Both", "First"]);
  assert.ok(members("Reply").handoff.includes("2 hours by default") && members("Reply").handoff.includes("technas handback <number>") && members("Say").handoff.includes("still answered"));
});

test("the docs and the models: what a hand-off does, in every file a developer or their agent reads", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    const english = name === "README.md";
    for (const word of ["new Team({ email", "technas handoffs", "technas handback", "--all", "functions.handoffs()", "functions.handBack(", "functions.handBackAll()", "HandoffBy.BOT", "HandoffBy.AI",
      "HandoffBy.CALL", "HandoffBy.FAILURE", ".silentFor", ".waiting", "pauseS", "/handback", "0.9.0", "20 messages", english ? "2 hours" : "2 heures",
      english ? "30 e-mails an hour" : "30 e-mails par heure", english ? "A failure is not a hand-off" : "ne panne n'est pas un renvoi",
      english ? "the e-mail goes to the owner of the account" : "titulaire du compte", english ? "Voice calls are still answered" : "es appels vocaux restent décrochés"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
    // Les deux contacts de l'équipe, la fenêtre de 24 h, la réponse de l'équipe, et personne de joignable.
    const twoContacts = name === "llms.txt" ? ["whatsapp:", "Notify.BOTH", "Notify.FIRST", "pas de renvoi", "Continuer ici", "Duration.minutes(30)", "silence_min"]
      : ["new Team({ email, whatsapp, notify, silence })", "Continuer ici", "Duration.minutes(30)", "Duration.ZERO", "Notify.BOTH", "Notify.FIRST", "Réponse de l'équipe", "wa.me",
        english ? "24 h window is open" : "fenêtre de 24 h est ouverte", english ? "When nobody can be told" : "Quand personne ne peut être prévenu",
        english ? "the bot does not go silent" : "le bot ne se tait pas", english ? "Declare `team` anyway" : "Déclarez `team` quand même"];
    for (const word of twoContacts) assert.ok(text.includes(word), `${name}: ${word}`);
    assert.deepEqual(["AWS", "Lambda", "Amazon", "—"].filter((word) => text.includes(word)), [], name);
  }
  const model = read("src/templates/node-more/bot.mjs");
  for (const word of ['team: new Team({ email: "equipe@example.com" })', "who is told when the bot hands a conversation over: an e-mail with the person's number and",
    "what they wrote", "technas handoffs", "technas handback <number>", "2 hours by default", "Team, Timezone"]) assert.ok(model.includes(word), word);
  assert.ok(read("src/templates/node-more/bot.test.mjs").includes("manifest.equipe.email"));
  for (const name of ["src/bot.mjs", "src/bot.d.mts"]) {
    for (const word of ["What happens in production, exactly:", "2 hours by default", "20 messages", "30 e-mails an hour", "Without `team`, the owner of the account is told", "A failure is not a hand-off",
      "Voice calls are still answered", "technas handback <number>"]) assert.ok(read(name).includes(word), `${name}: ${word}`);
  }
  // Les 2 heures ne sont écrites qu'à un endroit du code de la commande : là où Technas n'est pas appelé.
  assert.equal(read("src/cli.js").split('"2 hours"').length, 2);
  assert.ok(!/2 h(ours)?\b/.test(read("src/functions.js")), "the client reads pause_s");
});

// ---- run, invoke ------------------------------------------------------------------------------------

test("run after a hand-off: what happens next in production, under the line of the hand-off; in yellow when no team is declared", async () => {
  const told = folder({ "bot.mjs": WITH_TEAM });
  const nobody = folder({ "bot.mjs": WITHOUT_TEAM });
  let r = await technas(["run", told, "--message", "conseiller", "--sender", "22890000001"]);
  assert.equal(r.code, 0);
  assert.deepEqual(r.out.split("\n").slice(0, 5), ["Test › conseiller", "Bot › Je note.", "Bot › Je préviens l'équipe.", "      handed over to a person of your team",
    `      ${HINT} +22890000001`]);
  assert.ok(r.out.split("\n")[5].startsWith("ok · local"), "then the state of the run, as before");
  r = await technas(["run", nobody, "--message", "conseiller"]);
  assert.deepEqual(r.out.split("\n").slice(2, 6), ["Bot › Je préviens l'équipe.", "      handed over to a person of your team", `      ${HINT} +22890000000`,
    "      no team declared: the account owner is told by e-mail"]);
  r = await technas(["run", nobody, "--message", "conseiller"], { outTty: true, env: { FORCE_COLOR: "1" } });
  assert.ok(r.out.includes(`      ${ESC}[2m${HINT} +22890000000${ESC}[0m\n      ${ESC}[33mno team declared: the account owner is told by e-mail${ESC}[0m\n`), "dim, then yellow");
  // Un appel qui se termine par un renvoi : la même chose sous la voix.
  r = await technas(["run", told, "--call-speech", "Un conseiller"]);
  assert.deepEqual(r.out.split("\n").slice(0, 4), ["Caller › Un conseiller", "Bot (voice) › Je préviens l'équipe, on vous rappelle.", "      handed over to a person of your team",
    `      ${HINT} +22890000000`]);
  // Sans renvoi, rien de plus.
  r = await technas(["run", nobody, "--message", "Bonjour"]);
  assert.ok(!r.out.includes("handed") && !r.out.includes("no team declared"));
});

test("run and invoke after a hand-off: --json and --raw are what they were", async () => {
  const root = folder({ "bot.mjs": WITHOUT_TEAM });
  const wire = { actions: [{ type: "texte", texte: "Je note." }, { type: "humain", texte: "Je préviens l'équipe." }] };
  let r = await technas(["run", root, "--message", "conseiller", "--json"]);
  const data = JSON.parse(r.out);
  assert.deepEqual(Object.keys(data), ["ok", "outcome", "version", "ms", "response", "logs", "state"]);
  assert.deepEqual(data.response, wire);
  assert.ok(!r.out.includes("handed to your team") && !r.out.includes("no team"));
  r = await technas(["run", root, "--message", "conseiller", "--raw"]);
  assert.equal(r.out, `${JSON.stringify(wire, null, 2)}\n`);
  // La version en service : la même ligne, et rien sur l'équipe, que la réponse de Technas ne dit pas.
  const hosted = { ok: true, outcome: "ok", version: 4, ms: 12, response: wire, logs: "" };
  r = await technas(["invoke", "accueil", "--message", "conseiller", "--sender", "22890000001"], { reply: () => ({ status: 200, body: hosted }) });
  assert.deepEqual(r.out.split("\n"), ["Test › conseiller", "Bot › Je note.", "Bot › Je préviens l'équipe.", "      handed over to a person of your team", `      ${HINT} +22890000001`,
    "ok · v4 · 12 ms", ""]);
  assert.deepEqual(r.seen.map((call) => call.path), ["/v1/functions/accueil/invoke"], "Technas is not asked for the pause");
  r = await technas(["invoke", "accueil", "--message", "conseiller", "--json"], { reply: () => ({ status: 200, body: hosted }) });
  assert.equal(r.out, `${JSON.stringify(hosted, null, 2)}\n`);
  r = await technas(["invoke", "accueil", "--message", "conseiller", "--raw"], { reply: () => ({ status: 200, body: hosted }) });
  assert.equal(r.out, `${JSON.stringify(wire, null, 2)}\n`);
  // La ligne seule, pour qui dessine une conversation : le numéro manquant se dit `<number>`.
  assert.deepEqual(handedOver({ pause: "2 hours" }), [`      ${HINT} <number>`]);
  assert.deepEqual(handedOver({ number: "+22890000001", pause: "2 hours", team: false }), [`      ${HINT} +22890000001`, "      no team declared: the account owner is told by e-mail"]);
});

// ---- technas chat -----------------------------------------------------------------------------------

const played = (out) => out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, "").replace(/\d+ ms/, "N ms"));

test("chat after a hand-off: the bot stays silent as in production, the margin says `with your team`, /handback gives it back", async () => {
  const root = folder({ "bot.mjs": WITH_TEAM });
  const r = await technas(["chat", root], { outTty: true, keys: ["conseiller\r", "Vous êtes là ?\r", "/media ./rien.jpg\r", "/handback\r", "Bonjour\r", "/handback\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(played(r.out).slice(3), [
    "Test › conseiller", "Bot › Je note.", "Bot › Je préviens l'équipe.", "      handed over to a person of your team",
    "  │ ok · N ms · with your team", "",
    "Test › Vous êtes là ?", "  │ with your team: the bot stays silent  (/handback gives it back)", "",
    "Test › /media ./rien.jpg", "  │ with your team: the bot stays silent  (/handback gives it back)", "",
    "Test › /handback", "  │ handed back · the bot answers again",
    "Test › Bonjour", "Bot › Bonjour !", "  │ ok · N ms", "",
    "Test › /handback", "  │ no one is with your team: the bot answers",
    "Conversation over · 2 messages · next: technas check " + root, ""]);
});

test("chat after a hand-off without a team: the margin says the account owner is told, in yellow", async () => {
  const root = folder({ "bot.mjs": WITHOUT_TEAM });
  let r = await technas(["chat", root], { outTty: true, keys: ["conseiller\r", "\u0003"], env: { NO_COLOR: "1" } });
  assert.deepEqual(played(r.out).slice(7, 10), ["  │ ok · N ms · with your team", "  │ no team declared: the account owner is told by e-mail", ""]);
  r = await technas(["chat", root], { outTty: true, keys: ["conseiller\r", "encore\r", "\u0003"] });
  assert.ok(r.out.includes(`${ESC}[33mwith your team${ESC}[0m`) && r.out.includes(`${ESC}[33mno team declared: the account owner is told by e-mail${ESC}[0m`));
  assert.ok(r.out.includes(`  ${ESC}[2m│ with your team: the bot stays silent  (/handback gives it back)${ESC}[0m`), "the silence: dim");
  assert.ok(strip(r.out).trimEnd().endsWith(`Conversation over · 1 message · next: technas check ${root}`), "a message that is not played is not counted");
});
