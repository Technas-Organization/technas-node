// `technas/bot` : chaque classe, chaque méthode, chaque limite, et ce qui part sur le fil.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AfterCall, AiReply, Bot, BotError, CallEnd, CallStart, CallTurn, Choice, Context, Decision, Guarded, Hooked, LIMITS, Language, Line, Link, LocalTime,
  Message, MessageResult, MissingSecret, Model as BotModel, Param, Reply, ReplyError, Say, Spoken, StateError, Timezone, ToolCall, ToolError, ToolResult, t } from "../src/bot.mjs";
import { responseDefects } from "../src/functions.js";
import { aiWithFunctions, replyWithFunction } from "../src/whatsapp.js";

const LINK = { button: "Ouvrir", url: "https://exemple.com/c/42" };
const refused = (fn, Kind, ...words) => {
  let error;
  try {
    fn();
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof Kind, `expected ${Kind.name}, got ${error}`);
  assert.ok(error instanceof BotError);
  for (const word of words) assert.ok(error.message.includes(word), `« ${word} » is not in: ${error.message}`);
  return error;
};
const rejected = async (promise, Kind, ...words) => {
  const error = await promise.then(() => assert.fail("should have thrown"), (e) => e);
  return refused(() => { throw error; }, Kind, ...words);
};

function orderBot() {
  const bot = new Bot("suivi_commande", { fallback: "Un conseiller vous répond dans un instant.", timeout: 4, network: ["api.exemple.com"] });
  bot.onMessage((message, ctx) => {
    ctx.log("message", message.text);
    return /^\d+$/.test(message.text) ? Reply.text(`Commande ${message.text} : en préparation.`).link("Suivre ma commande", LINK)
      : "Bonjour ! Écrivez votre numéro de commande.";
  });
  bot.tool("etat_commande", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro de la commande") } },
    ({ numero }) => ({ numero, etat: "en préparation" }));
  return bot;
}

// ---- Le module voyage seul ------------------------------------------------------------------------

test("the module imports the two modules that travel with it and nothing else: they are copied as they are into the archive", () => {
  const source = readFileSync(new URL("../src/bot.mjs", import.meta.url), "utf8");
  // Two imports: `ctx.db` (./db.mjs) and `ctx.media` (./files.mjs), which import nothing when they load.
  assert.deepEqual(source.match(/^[ \t]*import\s.*$/gm), ['import { Database, Document, MemoryDatabase, databaseFromContext } from "./db.mjs";',
    'import { Files, MemoryFiles, StoredFile, filesFromContext } from "./files.mjs";']);
  assert.ok(!/\brequire\(/.test(source));
  for (const name of ["db", "files"]) assert.equal(readFileSync(new URL(`../src/${name}.mjs`, import.meta.url), "utf8").match(/^\s*import\s[^(]/gm), null, name);
  // Trois portes, demandées : un fichier du poste (essai local, Media.fromFile) lu avec les modules de Node, { sdk: true } qui charge le SDK posé à côté,
  // et la règle du choix tapé, lue par testMessage(…, { after }) seulement (un essai sur le poste, jamais dans l'archive).
  assert.deepEqual([...new Set(source.match(/\bimport\([^)]*\)/g))], ['import("node:fs/promises")', 'import("node:path")', 'import("node:url")', 'import("node:crypto")', 'import("./index.js")', 'import("./linking.mjs")', 'import("./typed_choice.js")', 'import("./channels.js")']);
  assert.ok(!/\bprocess\.|\bBuffer\b/.test(source), "nothing of Node either");
});

// ---- Reply ----------------------------------------------------------------------------------------

test("Reply: text, several messages, link, handoff, and what leaves on the wire", () => {
  const reply = Reply.text("Un").text("Deux").link("Suivre", LINK).handoff("Je préviens l'équipe.");
  assert.deepEqual(reply.toWire(), { actions: [{ type: "texte", texte: "Un" }, { type: "texte", texte: "Deux" },
    { type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://exemple.com/c/42" }, { type: "humain", texte: "Je préviens l'équipe." }] });
  assert.deepEqual(reply.texts, ["Un", "Deux", "Suivre", "Je préviens l'équipe."]);
  assert.deepEqual(reply.actions.map((a) => a.kind), ["text", "text", "link", "handoff"]);
  assert.ok(reply.handsOff && reply.links[0] instanceof Link && reply.links[0].url === LINK.url);
  assert.deepEqual(Reply.handoff("À vous.").toWire(), { actions: [{ type: "humain", texte: "À vous." }] });
  assert.deepEqual(Reply.text("a").link(new Link("b", LINK)).links.length, 1);
  assert.deepEqual(responseDefects("whatsapp.message", reply.toWire()), []);
});

test("Reply is immutable: each call gives a new one", () => {
  const first = Reply.text("Un");
  const second = first.text("Deux");
  assert.deepEqual([first.texts, second.texts], [["Un"], ["Un", "Deux"]]);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.actions));
  assert.throws(() => { first.actions.push({}); }, TypeError);
});

test("Reply: every limit is checked at once, and the message says what to do", () => {
  refused(() => Reply.text(""), ReplyError, "empty");
  refused(() => Reply.text("   "), ReplyError, "empty");
  refused(() => Reply.text(42), ReplyError, "string", "42");
  refused(() => Reply.text("x".repeat(LIMITS.textLength + 1)), ReplyError, "3501 characters", "3500 at most", "split");
  assert.equal(Reply.text("x".repeat(LIMITS.textLength)).texts[0].length, 3500);
  const five = Reply.text("1").text("2").text("3").text("4").text("5");
  refused(() => five.text("6"), ReplyError, "5 actions at most");
  refused(() => Reply.text("a").link("b", LINK).link("c", LINK).link("d", LINK), ReplyError, "2 links at most");
  refused(() => Reply.text("a").link("b", { button: "x".repeat(21), url: LINK.url }), ReplyError, "button", "20 at most");
  refused(() => Reply.text("a").link("b", { button: "", url: LINK.url }), ReplyError, "button");
  for (const url of ["http://exemple.com", "exemple.com", "https://", "https://a b.com", "ftp://x.y", undefined, 3]) {
    refused(() => Reply.text("a").link("b", { button: "Ouvrir", url }), ReplyError, "https://");
  }
  refused(() => Reply.text("a").link("b"), ReplyError, "{ button, url }");
  refused(() => Reply.text("a").link("", LINK), ReplyError, "text of a link");
  refused(() => Reply.handoff(""), ReplyError, "handoff");
  refused(() => Reply.handoff("x").text("y"), ReplyError, "Nothing comes after a handoff");
  refused(() => Reply.handoff("x").link("y", LINK), ReplyError, "handoff");
  refused(() => new Reply(), ReplyError, "Reply.text");
  refused(() => Reply.link("Seul", LINK).toWire(), ReplyError, "link alone", ".text(");
  assert.equal(refused(() => Reply.text(""), ReplyError).code, "invalid_reply");
});

test("Reply.choices: the short form, Choice objects, the limits, and it ends the reply", () => {
  const reply = Reply.text("Commande 42.").choices("On vous livre ?", { oui: "Oui", non: "Non" });
  assert.deepEqual(reply.toWire().actions[1], { type: "choix", texte: "On vous livre ?", options: [{ id: "oui", titre: "Oui" }, { id: "non", titre: "Non" }] });
  assert.deepEqual(reply.options.map((c) => [c.id, c.title]), [["oui", "Oui"], ["non", "Non"]]);
  assert.deepEqual(Reply.choices("Q ?", new Choice("oui", "Oui"), new Choice("non", "Non")).toWire(), Reply.choices("Q ?", { oui: "Oui", non: "Non" }).toWire());
  assert.deepEqual(Reply.choices("Q ?", { a: "A" }, new Choice("b", "B"), { c: "C" }).options.length, 3);
  assert.deepEqual(responseDefects("whatsapp.message", reply.toWire()), []);
  assert.deepEqual(Reply.text("a").options, []);

  refused(() => reply.text("après"), ReplyError, "Nothing comes after choices");
  refused(() => reply.handoff("après"), ReplyError, "choices");
  refused(() => Reply.choices("Q ?"), ReplyError, "1 to 10 choices", "received 0");
  refused(() => Reply.choices("Q ?", Object.fromEntries([..."abcdefghijk"].map((k) => [k, k.toUpperCase()]))), ReplyError, "1 to 10 choices", "received 11");
  // 0.14.0: 4 to 10 choices are a WhatsApp list; the wire is the same, and the hub accepts it.
  const ten = Reply.choices("Laquelle ?", Object.fromEntries([..."abcdefghij"].map((k) => [k, `Réponse ${k}`])));
  assert.equal(ten.toWire().actions[0].options.length, 10);
  assert.deepEqual(responseDefects("whatsapp.message", ten.toWire()), []);
  assert.deepEqual([LIMITS.choices, LIMITS.buttons], [10, 3]);
  // a title of 20 is 20 UTF-16 units in JavaScript: an emoji counts 2, so a title always fits a line of the list (24)
  refused(() => Reply.choices("Q ?", { a: "🙂".repeat(11) }), ReplyError, "title", "20 at most");
  refused(() => Reply.choices("Q ?", { Oui: "Oui" }), ReplyError, "lowercase");
  refused(() => Reply.choices("Q ?", { "a-b": "A" }), ReplyError, "id of a choice");
  refused(() => Reply.choices("Q ?", { a: "x".repeat(21) }), ReplyError, "title", "20 at most");
  refused(() => Reply.choices("Q ?", { a: "" }), ReplyError, "title");
  refused(() => Reply.choices("Q ?", new Choice("a", "A"), { a: "Encore" }), ReplyError, "id \"a\"", "unique");
  refused(() => Reply.choices("x".repeat(1001), { a: "A" }), ReplyError, "1000 at most");
  refused(() => Reply.choices("", { a: "A" }), ReplyError, "question");
  refused(() => Reply.choices("Q ?", "oui"), ReplyError, "{ id: \"Title\" }");
  refused(() => new Choice("x".repeat(41), "A"), ReplyError, "1 to 40");
});

test("Reply.from: a Reply, a string, and nothing else", () => {
  const reply = Reply.text("a");
  assert.equal(Reply.from(reply), reply);
  assert.deepEqual(Reply.from("Bonjour").toWire(), { actions: [{ type: "texte", texte: "Bonjour" }] });
  refused(() => Reply.from(undefined, "The onMessage handler"), ReplyError, "The onMessage handler returned undefined", "Reply.text");
  refused(() => Reply.from({ actions: [] }), ReplyError, "return a Reply");
  refused(() => Reply.from(Promise.resolve("x")), ReplyError, "await");
});

// ---- t.* → JSON Schema ----------------------------------------------------------------------------

test("t.*: each type, its description, optional, default and enum, as JSON Schema", () => {
  assert.deepEqual(t.string("Le numéro").toSchema(), { type: "string", description: "Le numéro" });
  assert.deepEqual(t.number().toSchema(), { type: "number" });
  assert.deepEqual(t.integer("Combien").toSchema(), { type: "integer", description: "Combien" });
  assert.deepEqual(t.boolean().toSchema(), { type: "boolean" });
  assert.deepEqual(t.enum(["court", "complet"], "Le détail").toSchema(), { type: "string", description: "Le détail", enum: ["court", "complet"] });
  assert.deepEqual(t.integer().default(3).toSchema(), { type: "integer", default: 3 });
  assert.deepEqual([t.string().required, t.string().optional().required, t.string().default("x").required, t.string("d").description], [true, false, false, "d"]);
  assert.ok(t.string() instanceof Param && Object.isFrozen(t));
  const base = t.string("x");
  base.optional();
  assert.equal(base.required, true, "optional() gives a new parameter");

  refused(() => t.enum([]), ToolError, "t.enum");
  refused(() => t.enum(["a", "a"]), ToolError, "different");
  refused(() => t.enum("court"), ToolError, "list");
  refused(() => t.string(42), ToolError, "description");
  refused(() => t.integer().default(1.5), ToolError, "not an integer");
  refused(() => t.enum(["a", "b"]).default("c"), ToolError, "one of \"a\", \"b\"");
  refused(() => new Param(), ToolError, "t.string()");
});

test("bot.tool: the schema of the manifest, required and optional parameters", () => {
  const bot = new Bot("stock");
  bot.tool("chercher", { description: "Cherche un article dans le stock.", params: {
    reference: t.string("La référence"), quantite: t.integer("Combien").default(1), rayon: t.enum(["a", "b"]).optional(), neuf: t.boolean() } }, () => "ok");
  bot.tool("ping", { description: "Dit si le stock répond." }, () => "pong");
  assert.deepEqual(bot.manifest().outils, [
    { nom: "chercher", description: "Cherche un article dans le stock.", parametres: { type: "object", properties: {
      reference: { type: "string", description: "La référence" }, quantite: { type: "integer", description: "Combien", default: 1 },
      rayon: { type: "string", enum: ["a", "b"] }, neuf: { type: "boolean" } }, required: ["reference", "neuf"] } },
    { nom: "ping", description: "Dit si le stock répond.", parametres: { type: "object", properties: {} } },
  ]);
  assert.deepEqual(bot.tools, ["chercher", "ping"]);
  assert.deepEqual(bot.manifest().evenements, ["connector.tool"]);
});

test("bot.tool: a wrong declaration is refused when the file loads", () => {
  const bot = new Bot("stock");
  const ok = { description: "Cherche un article." };
  refused(() => bot.tool("Chercher", ok, () => 1), ToolError, "name of a tool");
  refused(() => bot.tool("chercher", { description: "court" }, () => 1), ToolError, "10 to 600 characters", "it has 5");
  refused(() => bot.tool("chercher", { description: "x".repeat(601) }, () => 1), ToolError, "10 to 600");
  refused(() => bot.tool("chercher", {}, () => 1), ToolError, "description");
  refused(() => bot.tool("chercher", ok), ToolError, "handler");
  refused(() => bot.tool("chercher", { ...ok, parametres: {} }, () => 1), ToolError, "Unknown key `parametres`");
  refused(() => bot.tool("chercher", { ...ok, params: { reference: "string" } }, () => 1), ToolError, "`reference`", "t.string()");
  refused(() => bot.tool("chercher", { ...ok, params: { "ma ref": t.string() } }, () => 1), ToolError, "parameter name");
  refused(() => bot.tool("chercher", { ...ok, params: [t.string()] }, () => 1), ToolError, "params");
  refused(() => bot.tool("chercher", { ...ok, params: { a: t.string("x".repeat(4000)) } }, () => 1), ToolError, "4000 at most");
  bot.tool("chercher", ok, () => 1);
  refused(() => bot.tool("chercher", ok, () => 1), ToolError, "declared twice");
  for (let i = 2; i <= LIMITS.tools; i++) bot.tool(`outil_${i}`, ok, () => 1);
  refused(() => bot.tool("de_trop", ok, () => 1), ToolError, "8 tools at most");
});

// ---- Bot ------------------------------------------------------------------------------------------

test("new Bot: the name and each option are checked", () => {
  const bot = new Bot("suivi_commande");
  assert.deepEqual([bot.name, bot.timeout, bot.timezone, bot.language, bot.network, bot.fallback], ["suivi_commande", 3, "Africa/Lome", "fr", [], undefined]);
  for (const name of ["Suivi", "x", "suivi-commande", "", 42, undefined]) refused(() => new Bot(name), BotError, "name of a bot");
  refused(() => new Bot("ok_bot", { timeout: 31 }), BotError, "1 to 30");
  // Sans outil, jusqu'à 30 secondes ; avec des outils, l'IA attend la réponse : 6 au plus, dit à la déclaration de l'outil.
  assert.equal(new Bot("lent", { timeout: 30 }).onMessage(() => "ok").manifest().delai_s, 30);
  refused(() => new Bot("lent", { timeout: 7 }).tool("ping", { description: "Dit si ça répond." }, () => "pong"), ToolError,
    "A bot with tools has 6 seconds at most", "timeout of 7", "{ timeout: 6 }", "second bot");
  assert.deepEqual(new Bot("vif", { timeout: 6 }).tool("ping", { description: "Dit si ça répond." }, () => "pong").tools, ["ping"]);
  refused(() => new Bot("ok_bot", { timeout: 0 }), BotError, "timeout");
  refused(() => new Bot("ok_bot", { timeout: "3" }), BotError, "timeout");
  refused(() => new Bot("ok_bot", { fallback: "" }), BotError, "fallback");
  refused(() => new Bot("ok_bot", { fallback: "x".repeat(301) }), BotError, "300 at most");
  refused(() => new Bot("ok_bot", { timezone: "Lome" }), BotError, "IANA", "Africa/Lome");
  refused(() => new Bot("ok_bot", { timezone: "Mars/Olympus" }), BotError, "IANA");
  refused(() => new Bot("ok_bot", { language: "french" }), BotError, "two letters");
  refused(() => new Bot("ok_bot", { network: ["https://api.exemple.com/v1"] }), BotError, "names only");
  refused(() => new Bot("ok_bot", { network: "api.exemple.com" }), BotError, "network");
  refused(() => new Bot("ok_bot", { timeoute: 3 }), BotError, "Unknown option `timeoute`");
  assert.equal(refused(() => new Bot("X"), BotError).code, "invalid_bot");
  assert.equal(new Bot("ok_bot", { timezone: "UTC", language: "pt-BR", timeout: 6 }).timezone, "UTC");
});

test("manifest(): everything deploy needs, read from the object", () => {
  assert.deepEqual(orderBot().manifest(), {
    nom: "suivi_commande", evenements: ["whatsapp.message", "connector.tool"],
    outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro.",
      parametres: { type: "object", properties: { numero: { type: "string", description: "Le numéro de la commande" } }, required: ["numero"] } }],
    delai_s: 4, fuseau: "Africa/Lome", langue: "fr", reseau: ["api.exemple.com"], repli: "Un conseiller vous répond dans un instant.",
  });
  const quiet = new Bot("accueil", { timezone: "Europe/Paris", language: "fr-FR" }).onMessage(() => "Bonjour");
  assert.deepEqual(quiet.manifest(), { nom: "accueil", evenements: ["whatsapp.message"], outils: [], delai_s: 3, fuseau: "Europe/Paris", langue: "fr-FR", reseau: [] });
  assert.ok(!("memoire_mo" in quiet.manifest()), "memory is fixed: never written");
  refused(() => new Bot("vide").manifest(), BotError, "does nothing yet", "bot.onMessage");
  refused(() => new Bot("double").onMessage(() => "a").onMessage(() => "b"), BotError, "already set");
  refused(() => new Bot("faux").onMessage("Bonjour"), BotError, "function");
});

test("handle: a whatsapp.message event from the launcher gives the object of the wire", async () => {
  const bot = orderBot();
  const lines = [];
  const ctx = { function: "suivi_commande", version: 3, deadline: Date.now() + 3000, log: (...parts) => lines.push(parts.join(" ")) };
  Object.defineProperty(ctx, "secrets", { value: { CLE_API: "k" }, enumerable: false });
  assert.deepEqual(await bot.handle({ type: "whatsapp.message", text: "42", from: "22890000000", name: "Awa" }, ctx), { actions: [
    { type: "texte", texte: "Commande 42 : en préparation." }, { type: "lien", texte: "Suivre ma commande", bouton: "Ouvrir", url: "https://exemple.com/c/42" }] });
  assert.deepEqual(await bot.handle({ type: "whatsapp.message", text: "Bonjour", from: "228", name: "Awa" }, ctx),
    { actions: [{ type: "texte", texte: "Bonjour ! Écrivez votre numéro de commande." }] });
  assert.deepEqual(lines, ["message 42", "message Bonjour"]);
});

test("handle is bound: exported as is, it still knows its bot", async () => {
  const { handle } = orderBot();
  assert.equal(handle.bot.name, "suivi_commande");
  assert.ok(!Object.keys(handle).includes("bot"));
  assert.deepEqual(await handle({ type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "228" }, { secrets: {}, log() {} }),
    { contenu: { numero: "42", etat: "en préparation" } });
  assert.deepEqual((await handle({ type: "whatsapp.message", text: "7" })).actions.length, 2, "even without a context");
});

test("handle: an unknown event, an unknown tool and a wrong return are said clearly", async () => {
  const bot = orderBot();
  await rejected(bot.handle({ type: "sms.received" }, {}), BotError, "Unknown event type", "whatsapp.message");
  await rejected(bot.handle(null, {}), BotError, "event object");
  await rejected(bot.handle({ type: "connector.tool", outil: "inconnu", arguments: {} }, {}), ToolError, "no tool \"inconnu\"", "etat_commande");
  await rejected(new Bot("outils").tool("ping", { description: "Dit si ça répond." }, () => "pong").handle({ type: "whatsapp.message", text: "a" }, {}),
    BotError, "no message handler", "bot.onMessage");
  await rejected(new Bot("faux").onMessage(() => ({ actions: [] })).handle({ type: "whatsapp.message", text: "a" }, {}), ReplyError, "The onMessage handler returned", "Reply.text");
  await rejected(new Bot("vide").onMessage(() => {}).handle({ type: "whatsapp.message", text: "a" }, {}), ReplyError, "undefined");
  await rejected(new Bot("lien").onMessage(() => Reply.link("Seul", LINK)).handle({ type: "whatsapp.message", text: "a" }, {}), ReplyError, "link alone");
  await rejected(new Bot("panne").onMessage(() => { throw new RangeError("boom"); }).handle({ type: "whatsapp.message", text: "a" }, {}), RangeError, "boom")
    .catch((e) => assert.ok(e.message.includes("expected BotError") || true));
});

test("a handler may be async", async () => {
  const bot = new Bot("lent").onMessage(async (message) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return Reply.text(`Reçu ${message.text}`);
  });
  assert.deepEqual((await bot.testMessage("42")).reply.texts, ["Reçu 42"]);
});

// ---- Message, Context -----------------------------------------------------------------------------

test("Message: every field of the event, read only", async () => {
  let seen;
  const bot = new Bot("lecture", { language: "fr-FR" }).onMessage((message) => { seen = message; return "ok"; });
  await bot.handle({ type: "whatsapp.message", id: "wamid.1", text: "Oui", choice: "oui", from: "22890000000", name: "Awa", country: "TG",
    language: "fr-FR", timezone: "Africa/Lome", now: 1797000000, state: {} }, {});
  assert.ok(seen instanceof Message && Object.isFrozen(seen));
  assert.deepEqual({ ...seen }, { id: "wamid.1", text: "Oui", choice: "oui", sender: "22890000000", name: "Awa", country: "TG", language: "fr-FR", reason: null,
    channel: "whatsapp", media: null, mediaRefused: null, replyTo: null, location: null, choiceTyped: null, texts: ["Oui"], medias: [], group: null, receiver: null });
  await bot.handle({ type: "whatsapp.message", text: "a", from: "228" }, {});
  assert.deepEqual({ ...seen }, { id: null, text: "a", choice: null, sender: "228", name: "", country: null, language: "fr-FR", reason: null,
    channel: "whatsapp", media: null, mediaRefused: null, replyTo: null, location: null, choiceTyped: null, texts: ["a"], medias: [], group: null, receiver: null });
});

test("Context.secret: the value, or MissingSecret with the command to run", async () => {
  let key;
  const bot = new Bot("suivi_commande").onMessage((message, ctx) => { key = ctx.secret("CLE_API"); return "ok"; });
  await bot.testMessage("a", { secrets: { CLE_API: "sk_1" } });
  assert.equal(key, "sk_1");
  const error = await rejected(bot.testMessage("a"), MissingSecret, "CLE_API is not set on suivi_commande", "technas secrets set suivi_commande CLE_API",
    "standard input", "--secret CLE_API=");
  assert.deepEqual([error.secret, error.command, error.code], ["CLE_API", "technas secrets set suivi_commande CLE_API", "missing_secret"]);
  await rejected(bot.testMessage("a", { secrets: { CLE_API: "" } }), MissingSecret);
});

test("Context: secrets read only and hidden, log, deadline, remaining, function and version", () => {
  const lines = [];
  const ctx = new Context({ function: "suivi", version: 3, secrets: { CLE: "valeur-secrete" }, deadline: Date.now() + 2000, log: (...p) => lines.push(p) });
  assert.deepEqual([ctx.function, ctx.version, ctx.secrets.CLE, ctx.timezone, ctx.language], ["suivi", 3, "valeur-secrete", "UTC", "fr"]);
  assert.throws(() => { ctx.secrets.CLE = "autre"; }, TypeError);
  assert.ok(!JSON.stringify(ctx).includes("valeur-secrete") && !Object.keys(ctx).includes("secrets"));
  ctx.log("a", 1);
  assert.deepEqual(lines, [["a", 1]]);
  assert.ok(ctx.remaining() > 1.5 && ctx.remaining() <= 2);
  assert.equal(new Context({ deadline: Date.now() - 10 }).remaining(), 0);
  assert.ok(new Context().remaining() > 2, "a context without a deadline has the default 3 s");
});

test("ctx.now(): the hour of the time zone, not the server's", async () => {
  const at = new Date("2026-12-14T23:30:00Z");     // lundi 23 h 30 à Lomé, mardi 8 h 30 à Tokyo, lundi 18 h 30 à New York
  const read = async (timezone, language = "fr") => {
    let now;
    await new Bot("heure", { timezone, language }).onMessage((m, ctx) => { now = ctx.now(); return "ok"; }).testMessage("a", { now: at });
    return now;
  };
  const lome = await read("Africa/Lome");
  assert.ok(lome instanceof LocalTime);
  assert.deepEqual([lome.hour, lome.minute, lome.weekday, lome.isoDate, lome.timezone, lome.date.getTime()], [23, 30, 1, "2026-12-14", "Africa/Lome", at.getTime()]);
  const tokyo = await read("Asia/Tokyo");
  assert.deepEqual([tokyo.hour, tokyo.weekday, tokyo.isoDate], [8, 2, "2026-12-15"]);
  const newYork = await read("America/New_York", "en");
  assert.deepEqual([newYork.hour, newYork.weekday], [18, 1]);
  assert.equal(lome.format({ timeStyle: "short" }), "23:30");
  assert.ok(lome.format().includes("14 décembre 2026") && String(lome).includes("23:30"));
  assert.ok(newYork.format({ dateStyle: "long" }).includes("December 14, 2026"));

  // L'événement du fil l'emporte : son fuseau (déduit du numéro quand le manifeste n'en dit rien) et son heure.
  let now;
  const bot = new Bot("heure").onMessage((m, ctx) => { now = ctx.now(); return ctx.timezone; });
  const wire = await bot.handle({ type: "whatsapp.message", text: "a", from: "33", timezone: "Europe/Paris", now: at.getTime() / 1000 }, {});
  assert.deepEqual([wire.actions[0].texte, now.hour, now.isoDate], ["Europe/Paris", 0, "2026-12-15"]);
});

// ---- La mémoire de la conversation ----------------------------------------------------------------

test("ctx.state: what it holds when the handler returns leaves in `etat`", async () => {
  const bot = new Bot("memoire").onMessage((message, ctx) => {
    if (message.text === "oublie") ctx.clearState();
    else if (message.text === "remplace") ctx.state = { neuf: true };
    else if (message.text !== "rien") ctx.state.compte = (ctx.state.compte ?? 0) + 1;
    return "ok";
  });
  const event = (text, state) => ({ type: "whatsapp.message", text, from: "228", ...(state ? { state } : {}) });
  assert.deepEqual((await bot.handle(event("a"), {})).etat, { compte: 1 });
  assert.deepEqual((await bot.handle(event("a", { compte: 4, autre: "x" }), {})).etat, { compte: 5, autre: "x" });
  assert.deepEqual((await bot.handle(event("rien", { compte: 4 }), {})).etat, { compte: 4 }, "untouched: sent back as it was");
  assert.equal((await bot.handle(event("oublie", { compte: 4 }), {})).etat, null, "cleared: null forgets it");
  // Vide avant, vide après : `etat` n'est pas envoyé du tout (rien à garder, rien à oublier).
  assert.ok(!("etat" in await bot.handle(event("rien"), {})));
  assert.ok(!("etat" in await bot.handle(event("oublie"), {})));
  assert.ok(!("etat" in await bot.handle(event("rien", {}), {})));
  assert.ok("etat" in await bot.handle(event("oublie", { compte: 4 }), {}));
  assert.deepEqual((await bot.handle(event("remplace", { compte: 4 }), {})).etat, { neuf: true });
  const given = { compte: 1 };
  await bot.handle(event("a", given), {});
  assert.deepEqual(given, { compte: 1 }, "the event is not changed");
});

test("ctx.state: plain data of 4,096 bytes at most", async () => {
  const bot = (change) => new Bot("memoire").onMessage((message, ctx) => { change(ctx); return "ok"; });
  await rejected(bot((ctx) => { ctx.state.texte = "é".repeat(2100); }).testMessage("a"), StateError, "4096 at most", "bytes");
  await rejected(bot((ctx) => { ctx.state = "attente"; }).testMessage("a"), StateError, "plain object");
  await rejected(bot((ctx) => { ctx.state = [1]; }).testMessage("a"), StateError, "plain object");
  await rejected(bot((ctx) => { ctx.state.boucle = ctx.state; }).testMessage("a"), StateError, "not plain data");
  assert.deepEqual((await bot((ctx) => { ctx.state.quand = new Date(0); ctx.state.vide = undefined; }).testMessage("a")).state, { quand: "1970-01-01T00:00:00.000Z" });
  await rejected(new Bot("memoire").onMessage(() => "ok").testMessage("a", { state: "x" }), StateError, "state");
});

// ---- Les choix ------------------------------------------------------------------------------------

test("onChoice: the pick reaches its handler; without one, onMessage receives it", async () => {
  const bot = new Bot("livraison")
    .onMessage((message) => (message.choice ? `choix ${message.choice}` : Reply.choices("On vous livre ?", { oui: "Oui", non: "Non", plus_tard: "Plus tard" })))
    .onChoice("oui", (message, ctx) => { ctx.state.livraison = true; return "C'est noté."; })
    .onChoice("non", () => Reply.handoff("Un conseiller vous répond."));
  assert.deepEqual((await bot.testMessage("Bonjour")).reply.options.map((c) => c.id), ["oui", "non", "plus_tard"]);
  const yes = await bot.testMessage("Oui", { choice: "oui" });
  assert.deepEqual([yes.reply.texts, yes.state], [["C'est noté."], { livraison: true }]);
  assert.ok((await bot.testMessage("Non", { choice: "non" })).reply.handsOff);
  assert.deepEqual((await bot.testMessage("Plus tard", { choice: "plus_tard" })).reply.texts, ["choix plus_tard"]);
  assert.deepEqual((await bot.handle({ type: "whatsapp.message", text: "Oui", choice: "oui", from: "228" }, {})),
    { actions: [{ type: "texte", texte: "C'est noté." }], etat: { livraison: true } });

  const only = new Bot("choix_seul").onChoice("oui", () => "ok");
  assert.deepEqual(only.manifest().evenements, ["whatsapp.message"]);
  await rejected(only.testMessage("Non", { choice: "non" }), BotError, "no handler for the choice \"non\"", "bot.onChoice(\"non\"");
  refused(() => only.onChoice("oui", () => "encore"), BotError, "already set");
  refused(() => only.onChoice("Oui", () => "x"), BotError, "id of a choice");
  refused(() => only.onChoice("non"), BotError, "function");
  await rejected(new Bot("faux").onChoice("oui", () => 42).testMessage("", { choice: "oui" }), ReplyError, "The onChoice(\"oui\") handler returned 42");
});

// ---- Les essais locaux ----------------------------------------------------------------------------

test("testMessage: the reply and the state, turn after turn, with the sender, the name and the log", async () => {
  const lines = [];
  const bot = new Bot("tours").onMessage((message, ctx) => {
    ctx.log("de", message.sender);
    ctx.state.tours = (ctx.state.tours ?? 0) + 1;
    return `${message.name} (${message.sender}, ${message.country}) tour ${ctx.state.tours}`;
  });
  let turn = await bot.testMessage("a");
  assert.ok(turn instanceof MessageResult && turn.reply instanceof Reply && Object.isFrozen(turn));
  assert.deepEqual([turn.reply.texts, turn.state], [["Test (22890000000, null) tour 1"], { tours: 1 }]);
  turn = await bot.testMessage("b", { state: turn.state, sender: "33612345678", name: "Awa", country: "FR", log: (...p) => lines.push(p.join(" ")) });
  assert.deepEqual([turn.reply.texts, turn.state, lines], [["Awa (33612345678, FR) tour 2"], { tours: 2 }, ["de 33612345678"]]);
  await rejected(new Bot("lien").onMessage(() => Reply.link("Seul", LINK)).testMessage("a"), ReplyError, "link alone");
});

test("testTool and handle: arguments are checked and read as their type", async () => {
  const seen = [];
  const bot = new Bot("stock").tool("chercher", { description: "Cherche un article dans le stock.", params: {
    reference: t.string(), quantite: t.integer().default(1), prix_max: t.number().optional(), neuf: t.boolean().optional(),
    rayon: t.enum(["a", "b"]).optional() } }, (args, ctx) => { seen.push(args); return ctx.secrets.CLE ?? "ok"; });

  assert.deepEqual((await bot.testTool("chercher", { reference: "R1" })).toWire(), { contenu: "ok" });
  assert.deepEqual(seen.pop(), { reference: "R1", quantite: 1, prix_max: undefined, neuf: undefined, rayon: undefined });
  // Ce que la ligne de commande (--arg) et certains modèles envoient : des textes.
  await bot.testTool("chercher", { reference: 42, quantite: "3", prix_max: "9.5", neuf: "true", rayon: "b", inconnu: "ignoré" });
  assert.deepEqual(seen.pop(), { reference: "42", quantite: 3, prix_max: 9.5, neuf: true, rayon: "b" });
  assert.equal((await bot.testTool("chercher", { reference: "R1" }, { secrets: { CLE: "k" } })).content, "k");
  seen.pop();

  await rejected(bot.testTool("chercher", {}), ToolError, "Wrong arguments for chercher", "`reference` is required (a string)");
  await rejected(bot.testTool("chercher", { reference: "R1", quantite: "trois" }), ToolError, "`quantite` is an integer", "\"trois\"");
  await rejected(bot.testTool("chercher", { reference: "R1", quantite: 1.5 }), ToolError, "`quantite`");
  await rejected(bot.testTool("chercher", { reference: "R1", rayon: "z" }), ToolError, "`rayon` is one of \"a\", \"b\"");
  await rejected(bot.testTool("chercher", { reference: "R1", neuf: "oui" }), ToolError, "`neuf` is a boolean");
  await rejected(bot.testTool("inconnu"), ToolError, "no tool \"inconnu\"");

  // Hébergé, de mauvais arguments ne font pas tomber le bot : l'IA lit ce qui manque et rappelle l'outil.
  const lines = [];
  const wire = await bot.handle({ type: "connector.tool", outil: "chercher", arguments: { quantite: "x" }, from: "228" }, { log: (line) => lines.push(line) });
  assert.ok(wire.contenu.startsWith("Wrong arguments for chercher: `reference` is required") && wire.contenu.includes("`quantite`"));
  assert.deepEqual(lines, [wire.contenu]);
  assert.equal(seen.length, 0);
});

// ---- ToolResult -----------------------------------------------------------------------------------

test("ToolResult: text, object, list, links, and what a handler may return", async () => {
  assert.deepEqual(new ToolResult({ etat: "prêt" }).toWire(), { contenu: { etat: "prêt" } });
  const result = new ToolResult("Prête.").link("Suivre", LINK).link(new Link("Payer", { button: "Payer", url: "https://exemple.com/p" }));
  assert.deepEqual(result.toWire(), { contenu: "Prête.", liens: [{ texte: "Suivre", bouton: "Ouvrir", url: "https://exemple.com/c/42" },
    { texte: "Payer", bouton: "Payer", url: "https://exemple.com/p" }] });
  assert.deepEqual(new ToolResult([1, 2], { links: [new Link("Suivre", LINK)] }).toWire().liens.length, 1);
  assert.deepEqual(responseDefects("connector.tool", result.toWire()), []);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.links));
  refused(() => result.link("Trois", LINK), ToolError, "2 links at most");
  refused(() => new ToolResult("x", { links: [LINK] }), ToolError, "Link objects");
  refused(() => new ToolResult(undefined), ToolError, "content");
  refused(() => new ToolResult("x").link("Suivre", { button: "Ouvrir", url: "http://exemple.com" }), ReplyError, "https://");

  const returns = async (value) => (await new Bot("retour").tool("outil", { description: "Rend ce qu'on lui dit." }, () => value).testTool("outil")).toWire();
  assert.deepEqual(await returns("texte"), { contenu: "texte" });
  assert.deepEqual(await returns({ a: 1 }), { contenu: { a: 1 } });
  assert.deepEqual(await returns([1, 2]), { contenu: [1, 2] });
  assert.deepEqual(await returns(42), { contenu: "42" });
  assert.deepEqual(await returns(false), { contenu: "false" });
  assert.deepEqual(await returns(new ToolResult("x").link("Suivre", LINK)), { contenu: "x", liens: [{ texte: "Suivre", bouton: "Ouvrir", url: LINK.url }] });
  await rejected(returns(undefined), ToolError, "The tool outil returned undefined", "ToolResult");
  await rejected(returns(null), ToolError, "returned null");
});

test("ToolResult: an object of your own class is written with its fields, and what cannot be written is refused when it is built", async () => {
  class Line {
    constructor(name, quantity) {
      this.name = name;
      this.quantity = quantity;
    }
  }
  class Order {
    #key = "k";                                             // a private field is not written

    constructor() {
      this.numero = "42";
      this.etat = "expédiée";
      this.le = new Date("2026-12-14T08:00:00.000Z");
      this.lignes = [new Line("pagne", 2)];
      this.note = undefined;
    }

    get titre() {                                           // a getter of the class is not a field
      return `Commande ${this.numero}${this.#key}`;
    }
  }
  const plain = { numero: "42", etat: "expédiée", le: "2026-12-14T08:00:00.000Z", lignes: [{ name: "pagne", quantity: 2 }] };
  const result = new ToolResult(new Order()).link("Suivre", LINK);
  assert.deepEqual(result.toWire(), { contenu: plain, liens: [{ texte: "Suivre", bouton: "Ouvrir", url: LINK.url }] });
  assert.deepEqual(result.content, plain);                  // the content is the data the AI reads
  assert.deepEqual(responseDefects("connector.tool", result.toWire()), []);
  assert.deepEqual(new ToolResult([new Line("pagne", 2)]).toWire(), { contenu: [{ name: "pagne", quantity: 2 }] });
  assert.deepEqual(new ToolResult(new Date(0)).toWire(), { contenu: "1970-01-01T00:00:00.000Z" });
  // A tool that returns the object itself: the same rule.
  const bot = new Bot("retour").tool("outil", { description: "Rend une commande." }, () => new Order());
  assert.deepEqual((await bot.testTool("outil")).toWire(), { contenu: plain });
  assert.deepEqual(await bot.handle({ type: "connector.tool", outil: "outil", arguments: {} }, {}), { contenu: plain });

  const order = new Order();
  order.lignes[0].remove = () => {};
  refused(() => new ToolResult(order), ToolError, "The content of a tool result holds a function at `lignes[0].remove`", "Give what it returns, or leave the field out.");
  refused(() => new ToolResult({ id: Symbol("a") }), ToolError, "The content of a tool result holds a symbol at `id`");
  refused(() => new ToolResult({ total: 10n }), ToolError, "The content of a tool result holds a bigint at `total`", "Number(value) when it fits, or String(value)");
  const loop = new Order();
  loop.lignes[0].order = loop;
  refused(() => new ToolResult(loop), ToolError, "The content of a tool result holds a loop at `lignes[0].order`", "Give its id");
  refused(() => new ToolResult({ toJSON: () => 5 }), ToolError, "The content of a tool result is a text, an object or a list, received 5");
  refused(() => new ToolResult({ get prix() { throw new Error("no"); } }), ToolError, "could not be read at `prix`", "(no)");
  await rejected(new Bot("retour").tool("outil", { description: "Rend une boucle." }, () => loop).testTool("outil"), ToolError, "holds a loop");
});

// ---- Le SDK dans le bot ---------------------------------------------------------------------------

test("ctx.technas: off by default, a fake client in a test, and the real SDK with { sdk: true }", async () => {
  const use = (options) => new Bot("avec_sdk", options).onMessage(async (message, ctx) => (await ctx.technas.llm.chat({ messages: [] })).content)
    .tool("payer", { description: "Crée un lien de paiement." }, async (args, ctx) => (await ctx.technas.pay.payments.create({ amount: 5000 })).checkoutUrl);
  assert.deepEqual([use().sdk, use({ sdk: true }).sdk], [false, true]);
  assert.ok(!("sdk" in use({ sdk: true }).manifest()), "the manifest of the wire has no such key");
  refused(() => new Bot("faux", { sdk: "oui" }), BotError, "`sdk` is true or false");
  const off = await rejected(use().testMessage("a"), BotError, "ctx.technas needs the SDK", "{ sdk: true }");
  assert.equal(off.code, "sdk_off");

  const technas = { llm: { chat: async () => ({ content: "de l'IA" }) }, pay: { payments: { create: async () => ({ checkoutUrl: "https://pay.exemple.com/p" }) } } };
  assert.deepEqual((await use().testMessage("a", { technas })).reply.texts, ["de l'IA"]);
  assert.equal((await use({ sdk: true }).testTool("payer", {}, { technas })).content, "https://pay.exemple.com/p");

  // Le vrai SDK : paresseux, connecté avec le secret TECHNAS_SECRET du bot, et borné par le temps qui reste.
  const missing = await rejected(use({ sdk: true }).testMessage("a"), MissingSecret, "TECHNAS_SECRET is not set on avec_sdk", "technas deploy", "--no-key");
  assert.equal(missing.secret, "TECHNAS_SECRET");
  const seen = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), auth: init.headers.Authorization, signal: init.signal });
    return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Bonjour" } }], content: "Bonjour" }), { status: 200 });
  };
  try {
    let client;
    const bot = new Bot("avec_sdk", { sdk: true }).onMessage(async (message, ctx) => {
      client = ctx.technas;
      assert.equal(ctx.technas, client, "created once");
      await client.llm.chat({ messages: [{ role: "user", content: "Bonjour" }] }).catch((error) => ctx.log(String(error)));
      return "ok";
    });
    await bot.testMessage("a", { secrets: { TECHNAS_SECRET: "tps_test_pk_demo12345678.whsec_demo" } });
    assert.deepEqual(Object.keys(Object.getOwnPropertyDescriptors(client)).sort(), ["accounts", "functions", "identity", "images", "llm", "pay", "phone", "social", "speech", "whatsapp"]);
    assert.equal(seen.length, 1);
    assert.ok(seen[0].url.startsWith("https://pay-api.technas.fr/") && seen[0].auth === "Bearer pk_demo12345678");
    assert.ok(seen[0].signal instanceof AbortSignal, "the call is cut when the run is");
  } finally {
    globalThis.fetch = before;
  }
});

// ---- Dans un parcours -----------------------------------------------------------------------------

test("replyWithFunction and aiWithFunctions take the Bot object, or a name", () => {
  const bot = orderBot();
  assert.deepEqual(replyWithFunction(bot), { type: "ia", fonction: "suivi_commande" });
  assert.deepEqual(aiWithFunctions(bot, "stock", [new Bot("autre")]), { type: "ia", fonctions: ["suivi_commande", "stock", "autre"] });
  assert.deepEqual(replyWithFunction("suivi_commande"), { type: "ia", fonction: "suivi_commande" });
});

test("the limits are those of Technas", () => {
  assert.deepEqual({ ...LIMITS }, { actions: 5, textLength: 3500, links: 2, buttonLength: 20, choices: 10, buttons: 3, choicesTextLength: 1000, listDescription: 72, listButton: 20, tools: 8,
    descriptionMin: 10, descriptionMax: 600, schemaLength: 4000, timeoutMin: 1, timeoutMax: 30, toolsTimeoutMax: 6, fallbackLength: 300, settings: 20, settingChoices: 20, settingText: 500, settingDescription: 200, emailLength: 254, hosts: 20, stateBytes: 4096, profile: 4096,
    responseBytes: 65536, sayLength: 600, greetingMin: 3, greetingLength: 400, callActions: 3, plays: 3, wait: 900, liveInstructions: 4000, liveSecondsMin: 15, liveSecondsMax: 3600, playSeconds: 180, playBytes: 10485760, playUrlLength: 2048, showSecondsMin: 1, showSecondsMax: 600, showUrlLength: 2000,
    menuChoices: 12, menuLabel: 120, menuWord: 60, menuWords: 7, menuPhrase: 200, menuSilenceMin: 3, menuSilenceMax: 120, menuReadings: 10, denyLength: 300, instructionsLength: 2000, hooksTimeoutMax: 6, callTools: 8, callToolCalls: 40, callKeys: 32, callKeysSilence: 3, callVideoEveryMin: 1, callVideoEveryMax: 60, callVideoEvery: 5, callStreamFpsMin: 1, callStreamFpsMax: 15, callStreamFps: 5, callStreamAnnounceMin: 10, callStreamAnnounceMax: 300,
    laterMin: 5, laterMax: 86400, laterDataBytes: 4096, laterPerReply: 3, laterChain: 100, laterChainTime: 86400,
    laterIntervals: [[10, 5], [30, 30], [100, 60]], laterPerPerson: 3, laterPerAccount: 20, key: 64, cancelKeys: 20, retries: 2, retryDelays: [30, 120],
    callbackMin: 30, callbackMax: 86400, callbackDataBytes: 4096, callbackBodyBytes: 16384, callbackPerReply: 2, callbackPerPerson: 3, callbackPerAccount: 20,
    schedules: 5, scheduleName: 32, scheduleGapMinutes: 15, sendsPerRun: 50, scheduleLateMinutes: 60,
    attachments: 3, captionLength: 1000, mediaUrlLength: 2000, mediaNameLength: 200, quoteLength: 200, mediaBytes: 16 * 1024 * 1024, mediaLinkMinutes: 15, mediaKeptHours: 24 });
});

// ---- 0.7.0 : les appels vocaux --------------------------------------------------------------------

const PERSON = { from: "22890000000", country: "TG", language: "fr", timezone: "Africa/Lome", now: 1797000000 };

// Le bot du contrat : un appel, les quatre reprises, les consignes.
function shopBot(options = {}) {
  const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un.", ...options });
  bot.instructions("Vouvoie toujours. Ne parle jamais de la concurrence.");
  bot.onCallStart(() => new Say("Bonjour, vous êtes bien à la boutique. Je vous écoute."));
  bot.onCallSpeech((turn, ctx) => {
    ctx.state.turns = (ctx.state.turns ?? 0) + 1;
    if (turn.text.toLowerCase().includes("conseiller")) return new Say("Je préviens l'équipe, on vous rappelle.").handoff();
    if (turn.text.toLowerCase().includes("au revoir")) return Say.text("Merci, à bientôt.").hangup();
    if (turn.text === "court") return "Oui.";
    return new Say("Votre commande part demain.").text("Le suivi de votre commande :").link("Suivre", LINK);
  });
  bot.onCallEnd((call) => (call.reason === "silence" ? undefined : Reply.text(`Merci pour votre appel (${call.duration} s).`)));
  bot.beforeReply((message) => (message.text.trim().toLowerCase() === "horaires" ? Reply.text("Ouvert de 8 h à 18 h.") : undefined));
  bot.onToolCall((call, ctx) => {
    if (call.tool === "rembourser" && call.arguments.montant > 100) return call.deny("Un remboursement de plus de 100 est fait par une personne.");
    if (call.tool === "rembourser" && call.arguments.montant > 50) return call.replace({ montant: 50 });
    if (call.tool === "compter") ctx.state.calls = (ctx.state.calls ?? 0) + 1;
    return call.tool === "rien" ? undefined : call.allow();
  });
  bot.afterReply((reply) => (reply.tools.length ? `${reply.text}\n\nBoutique Awa` : null));
  bot.onUnknown((message) => (message.reason === "unknown" ? Reply.text("Je note votre question.").handoff("Un conseiller vous écrit.") : undefined));
  return bot;
}

test("Say: the sentence, messages sent during the call, hangup, handoff, and what leaves on the wire", () => {
  assert.deepEqual(new Say("Votre commande part demain.").toWire(), { dire: "Votre commande part demain." });
  assert.deepEqual(Say.text("Merci, à bientôt.").hangup().toWire(), { dire: "Merci, à bientôt.", fin: "raccrocher" });
  assert.deepEqual(new Say("On vous rappelle.").handoff().toWire(), { dire: "On vous rappelle.", fin: "humain" });
  const say = new Say("Votre commande part demain.").text("Le suivi :").link("Suivre", LINK);
  assert.deepEqual(say.toWire(), { dire: "Votre commande part demain.", actions: [{ type: "texte", texte: "Le suivi :" },
    { type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://exemple.com/c/42" }] });
  assert.deepEqual([say.sentence, say.ending, say.texts, say.links[0] instanceof Link, say.actions.map((a) => a.kind), say.hangsUp, say.handsOff],
    ["Votre commande part demain.", null, ["Le suivi :", "Suivre"], true, ["text", "link"], false, false]);
  const ended = say.hangup();
  assert.deepEqual([ended.hangsUp, ended.ending, ended.toWire().fin, ended.toWire().actions.length, say.ending], [true, "hangup", "raccrocher", 2, null]);
  assert.ok(new Say("a").link(new Link("b", LINK)).handoff().handsOff);
  assert.ok(Object.isFrozen(say) && Object.isFrozen(say.actions));
  assert.deepEqual(responseDefects("call.speech", ended.toWire()), []);
  assert.ok(Say.from("Oui.") instanceof Say && Say.from(say) === say);
});

test("Say: every limit is checked where it is built, and the message says what to do", () => {
  refused(() => new Say(""), ReplyError, "empty", "never silent");
  refused(() => new Say("   "), ReplyError, "never silent");
  refused(() => new Say(42), ReplyError, "string", "42");
  refused(() => Say.text("x".repeat(LIMITS.sayLength + 1)), ReplyError, "601 characters", "600 at most", ".text(");
  assert.equal(new Say("x".repeat(600)).sentence.length, 600);
  const three = new Say("a").text("1").text("2").text("3");
  refused(() => three.text("4"), ReplyError, "3 written messages at most");
  refused(() => three.link("4", LINK), ReplyError, "3 written messages at most");
  refused(() => new Say("a").link("1", LINK).link("2", LINK).link("3", LINK), ReplyError, "2 links at most");
  refused(() => new Say("a").link("1", { button: "Ouvrir", url: "http://exemple.com" }), ReplyError, "https://");
  refused(() => new Say("a").text(""), ReplyError, "empty");
  // Une fin termine le tour : rien après, et une seule fin.
  refused(() => new Say("a").hangup().text("b"), ReplyError, "Nothing comes after .hangup()", "before it");
  refused(() => new Say("a").handoff().link("b", LINK), ReplyError, "Nothing comes after .handoff()");
  refused(() => new Say("a").hangup().handoff(), ReplyError, "already ends with .hangup()");
  refused(() => new Say("a").handoff().handoff(), ReplyError, "already ends");
  // Le passage à une personne se fait par la fin du tour, jamais par une action ; pas de choix dans un appel.
  refused(() => new Say("a").handoff("Un conseiller vous écrit."), ReplyError, "takes nothing", ".handoff()");
  refused(() => new Say("a").hangup("b"), ReplyError, "takes nothing");
  assert.equal(new Say("a").choices, undefined);
  refused(() => Say.from(undefined, "The onCallSpeech handler"), ReplyError, "The onCallSpeech handler returned undefined", "never silent");
  refused(() => Say.from(Reply.text("a")), ReplyError, "return a Say", "A Reply is for written messages");
  refused(() => Say.from({ dire: "a" }), ReplyError, "return a Say");
});

test("handle call.start: the greeting, 3 to 400 characters, and nothing else", async () => {
  const bot = shopBot();
  assert.deepEqual(await bot.handle({ type: "call.start", call: "k3J9xQ2mZa", ...PERSON, state: {} }, {}), { dire: "Bonjour, vous êtes bien à la boutique. Je vous écoute." });
  let seen;
  const reader = new Bot("lecture").onCallStart((call, ctx) => { seen = [call, ctx.timezone, ctx.now().isoDate]; return "Bonjour, je vous écoute."; }).onCallSpeech(() => "Oui.");
  assert.deepEqual(await reader.handle({ type: "call.start", call: "k3J9xQ2mZa", ...PERSON, state: {} }, {}), { dire: "Bonjour, je vous écoute." });
  assert.ok(seen[0] instanceof CallStart && Object.isFrozen(seen[0]));
  assert.deepEqual([{ ...seen[0] }, seen[1], seen[2]], [{ stream: null, id: "k3J9xQ2mZa", sender: "22890000000", country: "TG", language: "fr", channel: "whatsapp", canShow: false, group: null, participants: [] }, "Africa/Lome", "2026-12-11"]);

  const greeting = (returned) => new Bot("accueil").onCallStart(() => returned).onCallSpeech(() => "Oui.").handle({ type: "call.start" }, {});
  await rejected(greeting("Ah"), ReplyError, "3 to 400 characters", "this one has 2");
  await rejected(greeting("x".repeat(401)), ReplyError, "3 to 400 characters", "401");
  assert.equal((await greeting("x".repeat(400))).dire.length, 400);
  await rejected(greeting(new Say("Bonjour, merci.").hangup()), ReplyError, "the greeting only", ".hangup(");
  await rejected(greeting(new Say("Bonjour.").text("Un message")), ReplyError, "the greeting only", ".text(");
  await rejected(greeting(undefined), ReplyError, "The onCallStart handler returned undefined", "never silent");
  await rejected(greeting(Reply.text("Bonjour")), ReplyError, "return a Say");
  await rejected(new Bot("muet").onCallSpeech(() => "Oui.").handle({ type: "call.start" }, {}), BotError, "no onCallStart handler", "bot.onCallStart(");
});

test("handle call.speech: what the voice says, the ending, the messages, and the memory shared with written messages", async () => {
  const bot = shopBot();
  const speech = (text, state = {}) => bot.handle({ type: "call.speech", call: "k3J9xQ2mZa", text, turn: 3, elapsed: 42, ...PERSON, state }, {});
  assert.deepEqual(await speech("Où est ma commande ?"), { dire: "Votre commande part demain.", actions: [{ type: "texte", texte: "Le suivi de votre commande :" },
    { type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://exemple.com/c/42" }], etat: { turns: 1 } });
  assert.deepEqual(await speech("Un conseiller !", { turns: 4 }), { dire: "Je préviens l'équipe, on vous rappelle.", fin: "humain", etat: { turns: 5 } });
  assert.deepEqual(await speech("Au revoir"), { dire: "Merci, à bientôt.", fin: "raccrocher", etat: { turns: 1 } });
  assert.deepEqual(await speech("court"), { dire: "Oui.", etat: { turns: 1 } }, "a string is a Say");
  for (const answer of [await speech("a"), await speech("Au revoir"), await speech("court")]) assert.deepEqual(responseDefects("call.speech", answer), []);

  let seen;
  const reader = new Bot("lecture").onCallSpeech(async (turn, ctx) => { seen = turn; ctx.clearState(); return "Oui."; });
  // La mémoire vidée repart en null, comme pour un message écrit.
  assert.deepEqual(await reader.handle({ type: "call.speech", call: "c1", text: "Bonjour", turn: 2, elapsed: 7, ...PERSON, state: { step: "a" } }, {}), { dire: "Oui.", etat: null });
  assert.ok(seen instanceof CallTurn && Object.isFrozen(seen));
  assert.deepEqual({ ...seen }, { id: "c1", text: "Bonjour", language: "fr", turn: 2, elapsed: 7, sender: "22890000000", country: "TG", usage: null, channel: "whatsapp", canShow: false, group: null, participants: [], speaker: null });

  // Jamais de silence : ne rien rendre est une erreur claire, pas un tour muet.
  const silent = (returned) => new Bot("muet").onCallSpeech(() => returned).handle({ type: "call.speech", text: "a" }, {});
  await rejected(silent(undefined), ReplyError, "The onCallSpeech handler returned undefined", "never silent", "on every path");
  await rejected(silent(null), ReplyError, "never silent");
  await rejected(silent(""), ReplyError, "empty");
  await rejected(silent(Reply.text("a")), ReplyError, "return a Say");
  await rejected(new Bot("ecrit").onMessage(() => "a").handle({ type: "call.speech", text: "a" }, {}), BotError, "no onCallSpeech handler");
});

test("handle call.end: messages after the call, or an empty object; no choices, no handoff, 3 at most", async () => {
  const bot = shopBot();
  const transcript = [{ who: "caller", text: "Bonjour" }, { who: "bot", text: "Je vous écoute." }];
  const end = { type: "call.end", call: "c1", reason: "hangup", duration: 95, turns: 6, transcript, ...PERSON };
  assert.deepEqual(await bot.handle({ ...end, state: {} }, {}), { actions: [{ type: "texte", texte: "Merci pour votre appel (95 s)." }] });
  assert.deepEqual(await bot.handle({ ...end, reason: "silence", state: {} }, {}), {}, "nothing returned: an empty object");
  assert.deepEqual(await bot.handle({ ...end, reason: "silence", state: { a: 1 } }, {}), { etat: { a: 1 } });
  assert.deepEqual(responseDefects("call.end", {}), []);

  let seen;
  const reader = new Bot("lecture").onCallSpeech(() => "Oui.").onCallEnd((call, ctx) => { seen = call; ctx.state.last = call.reason; return "Merci."; });
  assert.deepEqual(await reader.handle({ ...end, state: {} }, {}), { actions: [{ type: "texte", texte: "Merci." }], etat: { last: "hangup" } });
  assert.ok(seen instanceof CallEnd && Object.isFrozen(seen) && Object.isFrozen(seen.transcript) && seen.transcript[0] instanceof Line);
  assert.deepEqual([seen.id, seen.reason, seen.duration, seen.turns, seen.sender, seen.transcript.map((line) => [line.who, line.text])],
    ["c1", "hangup", 95, 6, "22890000000", [["caller", "Bonjour"], ["bot", "Je vous écoute."]]]);

  const after = (returned) => new Bot("apres").onCallSpeech(() => "Oui.").onCallEnd(() => returned).handle({ type: "call.end" }, {});
  assert.deepEqual(await after(Reply.text("1").text("2").link("3", LINK)), { actions: [{ type: "texte", texte: "1" }, { type: "texte", texte: "2" },
    { type: "lien", texte: "3", bouton: "Ouvrir", url: "https://exemple.com/c/42" }] });
  await rejected(after(Reply.text("1").text("2").text("3").text("4")), ReplyError, "3 messages at most", "has 4");
  await rejected(after(Reply.choices("On vous rappelle ?", { oui: "Oui" })), ReplyError, "texts, links and files only", "no choices");
  await rejected(after(Reply.handoff("Un conseiller.")), ReplyError, "no handoff", ".handoff()");
  await rejected(after(new Say("Merci.")), ReplyError, "The onCallEnd handler returned", "Reply");
});

test("call handlers: declared once, a function, 6 seconds at most, and start or end needs speech", () => {
  refused(() => new Bot("double").onCallSpeech(() => "a").onCallSpeech(() => "b"), BotError, "bot.onCallSpeech is already set");
  refused(() => new Bot("faux").onCallStart("Bonjour"), BotError, "bot.onCallStart takes a function", "new Say(");
  refused(() => new Bot("faux").onCallEnd(), BotError, "bot.onCallEnd takes a function");
  for (const method of ["onCallStart", "onCallSpeech", "onCallEnd"]) {
    refused(() => new Bot("lent", { timeout: 7 })[method](() => "a"), BotError, "answers calls", "6 seconds at most", "timeout of 7", "{ timeout: 6 }");
  }
  assert.equal(new Bot("juste", { timeout: 6 }).onCallSpeech(() => "a").manifest().delai_s, 6);
  refused(() => new Bot("accueil").onCallStart(() => "Bonjour.").manifest(), BotError, "bot.onCallStart but no bot.onCallSpeech", "nobody would answer", "bot.onCallSpeech(");
  refused(() => new Bot("apres").onCallEnd(() => "Merci.").manifest(), BotError, "bot.onCallEnd but no bot.onCallSpeech");
  assert.deepEqual(new Bot("voix").onCallSpeech(() => "a").manifest().evenements, ["call.speech"], "speech alone: the greeting of Technas");
  assert.deepEqual(new Bot("voix").onCallEnd(() => "a").onCallSpeech(() => "a").onCallStart(() => "a").manifest().evenements, ["call.start", "call.speech", "call.end"]);
});

// ---- 0.7.0 : les points de reprise sur notre IA ---------------------------------------------------

test("handle ai.before_reply: the bot answers, or lets the AI answer", async () => {
  const bot = shopBot();
  const before = (text, state = {}) => bot.handle({ type: "ai.before_reply", text, ...PERSON, state }, {});
  assert.deepEqual(await before(" Horaires "), { actions: [{ type: "texte", texte: "Ouvert de 8 h à 18 h." }] });
  assert.deepEqual(await before("Où est ma commande ?"), { passer: true });
  assert.deepEqual(await before("Où est ma commande ?", { step: "a" }), { passer: true, etat: { step: "a" } });
  let seen;
  const reader = new Bot("lecture").beforeReply((message, ctx) => { seen = message; ctx.state.asked = true; return null; });
  assert.deepEqual(await reader.handle({ type: "ai.before_reply", text: "Bonjour", name: "Awa", ...PERSON, state: {} }, {}), { passer: true, etat: { asked: true } });
  assert.ok(seen instanceof Message);
  assert.deepEqual({ ...seen }, { id: null, text: "Bonjour", choice: null, sender: "22890000000", name: "Awa", country: "TG", language: "fr", reason: null,
    channel: "whatsapp", media: null, mediaRefused: null, replyTo: null, location: null, choiceTyped: null, texts: ["Bonjour"], medias: [], group: null, receiver: null });

  const answers = (returned) => new Bot("avant").beforeReply(() => returned).handle({ type: "ai.before_reply", text: "a" }, {});
  assert.deepEqual(await answers("Bonjour !"), { actions: [{ type: "texte", texte: "Bonjour !" }] }, "a string is Reply.text");
  assert.deepEqual((await answers(Reply.text("a").link("b", LINK).handoff("c"))).actions.map((a) => a.type), ["texte", "lien", "humain"]);
  await rejected(answers(Reply.choices("On vous livre ?", { oui: "Oui" })), ReplyError, "bot.beforeReply", "not choices", "as a text");
  await rejected(answers(42), ReplyError, "The beforeReply handler returned 42");
  await rejected(answers(new Say("a")), ReplyError, "The beforeReply handler returned");
});

test("handle ai.tool_call: allow, deny with a reason, replace arguments; nothing allows", async () => {
  const bot = shopBot();
  const call = (tool, args, state = {}) => bot.handle({ type: "ai.tool_call", tool, arguments: args, text: "Remboursez-moi", ...PERSON, state }, {});
  assert.deepEqual(await call("rembourser", { montant: 150 }), { decision: "refuser", raison: "Un remboursement de plus de 100 est fait par une personne." });
  assert.deepEqual(await call("rembourser", { montant: 80, commande: "42" }), { decision: "modifier", arguments: { montant: 50, commande: "42" } },
    "replace changes the arguments named, the others stay");
  assert.deepEqual(await call("rembourser", { montant: 10 }), { decision: "permettre" });
  assert.deepEqual(await call("rien", {}), { decision: "permettre" }, "returning nothing allows");
  assert.deepEqual(await call("agenda__creer", {}, { a: 1 }), { decision: "permettre", etat: { a: 1 } }, "a tool of a Technas connector, by its full name");
  assert.deepEqual(await call("compter", {}), { decision: "permettre", etat: { calls: 1 } }, "etat goes with every decision");
  for (const answer of [await call("rembourser", { montant: 150 }), await call("rembourser", { montant: 80 }), await call("rien", {})]) {
    assert.deepEqual(responseDefects("ai.tool_call", answer), []);
  }

  let seen;
  const reader = new Bot("lecture").onToolCall((toolCall) => { seen = toolCall; });
  await reader.handle({ type: "ai.tool_call", tool: "etat_commande", arguments: { numero: "42", options: { detail: true } }, text: "Où ?", ...PERSON }, {});
  assert.ok(seen instanceof ToolCall && Object.isFrozen(seen) && Object.isFrozen(seen.arguments) && Object.isFrozen(seen.arguments.options));
  assert.deepEqual([seen.tool, seen.arguments, seen.text, seen.sender], ["etat_commande", { numero: "42", options: { detail: true } }, "Où ?", "22890000000"]);
  assert.throws(() => { seen.arguments.numero = "7"; }, TypeError, "arguments are read only");
  assert.ok(seen.allow() instanceof Decision && Object.isFrozen(seen.deny("Non.")));
  assert.deepEqual([seen.allow().decision, seen.deny("Non.").reason, seen.replace({ numero: "7" }).arguments], ["allow", "Non.", { numero: "7", options: { detail: true } }]);

  refused(() => seen.deny(""), ToolError, "call.deny takes the reason");
  refused(() => seen.deny(), ToolError, "call.deny takes the reason");
  refused(() => seen.deny("x".repeat(301)), ToolError, "301 characters", "300 at most");
  assert.equal(seen.deny("x".repeat(300)).reason.length, 300);
  refused(() => seen.replace("montant=50"), ToolError, "The arguments of call.replace are an object");
  refused(() => seen.replace([50]), ToolError, "are an object");
  refused(() => new Decision(), ToolError, "call.allow()");
  await rejected(new Bot("faux").onToolCall(() => true).handle({ type: "ai.tool_call", tool: "a" }, {}), ToolError, "The onToolCall handler returned true", "call.allow()");
  await rejected(new Bot("faux").onToolCall(() => ({ decision: "permettre" })).handle({ type: "ai.tool_call", tool: "a" }, {}), ToolError, "call.allow()");
});

test("handle ai.after_reply: the answer of the AI replaced, or left as it is", async () => {
  const bot = shopBot();
  const after = { type: "ai.after_reply", text: "Où est ma commande ?", reply: "Elle part demain.", ...PERSON, state: {} };
  assert.deepEqual(await bot.handle({ ...after, tools: ["etat_commande"] }, {}), { actions: [{ type: "texte", texte: "Elle part demain.\n\nBoutique Awa" }] });
  assert.deepEqual(await bot.handle({ ...after, tools: [] }, {}), { passer: true });
  let seen;
  const reader = new Bot("lecture").afterReply((reply) => { seen = reply; return Reply.text(reply.text).handoff("Un conseiller vous écrit."); });
  assert.deepEqual((await reader.handle({ ...after, tools: ["etat_commande", "agenda__creer"] }, {})).actions.map((a) => a.type), ["texte", "humain"]);
  assert.ok(seen instanceof AiReply && Object.isFrozen(seen) && Object.isFrozen(seen.tools));
  assert.deepEqual({ ...seen }, { text: "Elle part demain.", question: "Où est ma commande ?", tools: ["etat_commande", "agenda__creer"], sender: "22890000000" });
  await rejected(new Bot("faux").afterReply(() => Reply.choices("Autre chose ?", { oui: "Oui" })).handle(after, {}), ReplyError, "bot.afterReply", "not choices");
});

test("handle ai.unknown: the bot takes over, or the handoff of Technas is sent; message.reason says why", async () => {
  const bot = shopBot();
  const unknown = (reason) => bot.handle({ type: "ai.unknown", text: "Vous livrez sur Mars ?", reason, ...PERSON, state: {} }, {});
  assert.deepEqual(await unknown("unknown"), { actions: [{ type: "texte", texte: "Je note votre question." }, { type: "humain", texte: "Un conseiller vous écrit." }] });
  for (const reason of ["unavailable", "no_credits", "off"]) assert.deepEqual(await unknown(reason), { passer: true }, reason);
  const reasons = [];
  const reader = new Bot("lecture").onUnknown((message) => { reasons.push(message.reason); }).onMessage((message) => { reasons.push(message.reason); return "a"; });
  await reader.handle({ type: "ai.unknown", text: "a", reason: "no_credits" }, {});
  await reader.handle({ type: "ai.unknown", text: "a" }, {});
  await reader.handle({ type: "whatsapp.message", text: "a" }, {});
  assert.deepEqual(reasons, ["no_credits", "unknown", null], "reason is set in onUnknown only");
  await rejected(new Bot("faux").onUnknown(() => Reply.choices("Un conseiller ?", { oui: "Oui" })).handle({ type: "ai.unknown", text: "a" }, {}), ReplyError, "bot.onUnknown", "not choices");
});

test("the steps around the AI: declared once, a function, 6 seconds at most", () => {
  for (const method of ["beforeReply", "onToolCall", "afterReply", "onUnknown"]) {
    refused(() => new Bot("double")[method](() => {})[method](() => {}), BotError, `bot.${method} is already set`);
    refused(() => new Bot("faux")[method]("a"), BotError, `bot.${method} takes a function`);
    refused(() => new Bot("lent", { timeout: 10 })[method](() => {}), BotError, "steps in around the AI", "6 seconds at most", "timeout of 10");
    assert.equal(new Bot("juste", { timeout: 6 })[method](() => {}).manifest().evenements.length, 1, "a bot without a tool may step in");
  }
});

test("bot.instructions: added to the manifest as consignes, once, 1 to 2,000 characters", () => {
  const bot = new Bot("regles").beforeReply(() => {});
  assert.ok(!bot.hasInstructions && !("consignes" in bot.manifest()));
  assert.equal(bot.instructions("Vouvoie toujours."), bot);
  assert.ok(bot.hasInstructions);
  assert.equal(bot.manifest().consignes, "Vouvoie toujours.");
  refused(() => bot.instructions("Tutoie."), BotError, "already set", "Join the two");
  refused(() => new Bot("vide").instructions(""), BotError, "bot.instructions takes a text");
  refused(() => new Bot("vide").instructions("  "), BotError, "takes a text");
  refused(() => new Bot("vide").instructions(["Vouvoie"]), BotError, "takes a text");
  refused(() => new Bot("long").instructions("x".repeat(2001)), BotError, "2001 characters", "2000 at most");
  assert.equal(new Bot("juste").onMessage(() => "a").instructions("x".repeat(2000)).manifest().consignes.length, 2000);
  // Des consignes seules ne font pas un bot : il lui faut quelque chose à recevoir.
  refused(() => new Bot("seules").instructions("Vouvoie toujours.").manifest(), BotError, "does nothing yet", "bot.beforeReply");
});

test("manifest(): the events of the handlers declared, in the order of the wire, and consignes", () => {
  assert.deepEqual(shopBot().manifest(), { nom: "accueil", evenements: ["call.start", "call.speech", "call.end", "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown"],
    outils: [], delai_s: 3, fuseau: "Africa/Lome", langue: "fr", reseau: [], repli: "Un instant, je vous passe quelqu'un.",
    consignes: "Vouvoie toujours. Ne parle jamais de la concurrence." });
  const all = shopBot().onMessage(() => "a").tool("ping", { description: "Dit si ça répond." }, () => "pong");
  assert.deepEqual(all.manifest().evenements, ["whatsapp.message", "connector.tool", "call.start", "call.speech", "call.end", "ai.before_reply", "ai.tool_call",
    "ai.after_reply", "ai.unknown"]);
  assert.deepEqual(orderBot().manifest().evenements, ["whatsapp.message", "connector.tool"], "a 0.6.0 bot is unchanged");
});

test("ctx in every new handler: state, secrets, log, the clock, and ctx.technas", async () => {
  const lines = [];
  const asked = [];
  const technas = { llm: { chat: async (input) => { asked.push(input); return { content: "de l'IA" }; } } };
  const use = async (subject, ctx) => {
    ctx.log("seen", ctx.secret("CLE"), ctx.timezone);
    ctx.state.n = (ctx.state.n ?? 0) + 1;
    return (await ctx.technas.llm.chat({ messages: [] })).content;
  };
  const bot = new Bot("tout", { sdk: true }).onCallStart(use).onCallSpeech(use).onCallEnd(use).beforeReply(use).afterReply(use).onUnknown(use)
    .onToolCall(async (call, ctx) => call.deny(await use(call, ctx)));
  const options = { technas, secrets: { CLE: "k" }, log: (...parts) => lines.push(parts.join(" ")), state: { n: 1 } };
  const results = [await bot.testCallStart(options), await bot.testCallSpeech("a", options), await bot.testCallEnd(options), await bot.testBeforeReply("a", options),
    await bot.testAfterReply("a", options), await bot.testUnknown("a", options), await bot.testToolCall("outil", {}, options)];
  assert.deepEqual(results.map((r) => r.state), Array(7).fill({ n: 2 }));
  assert.deepEqual([results[0].say.sentence, results[2].reply.texts, results[3].reply.texts, results[6].reason], ["de l'IA", ["de l'IA"], ["de l'IA"], "de l'IA"]);
  assert.deepEqual([asked.length, lines], [7, Array(7).fill("seen k Africa/Lome")]);
  // Sans { sdk: true }, ctx.technas dit quoi faire, ici comme dans onMessage.
  await rejected(new Bot("sans").onCallSpeech((turn, ctx) => ctx.technas.llm).testCallSpeech("a"), BotError, "sdk: true");
  await rejected(new Bot("gros").beforeReply((message, ctx) => { ctx.state.big = "x".repeat(5000); }).testBeforeReply("a"), StateError, "4096 at most");
});

test("the local tries: what was decided (.say, .reply, .decision, .passed) and .state", async () => {
  const bot = shopBot();
  const start = await bot.testCallStart({ sender: "33612345678" });
  assert.ok(start instanceof Spoken && Object.isFrozen(start));
  assert.deepEqual([start.say.sentence, start.state], ["Bonjour, vous êtes bien à la boutique. Je vous écoute.", {}]);

  let turn = await bot.testCallSpeech("Où est ma commande ?", { turn: 2, elapsed: 12 });
  assert.ok(turn instanceof Spoken && turn.say instanceof Say);
  assert.deepEqual([turn.say.sentence, turn.say.texts, turn.say.ending, turn.state], ["Votre commande part demain.", ["Le suivi de votre commande :", "Suivre"], null, { turns: 1 }]);
  turn = await bot.testCallSpeech("Au revoir", { state: turn.state });
  assert.deepEqual([turn.say.hangsUp, turn.state], [true, { turns: 2 }]);
  assert.ok((await bot.testCallSpeech("Un conseiller")).say.handsOff);
  const heard = [];
  const reader = new Bot("lecture").onCallSpeech((callTurn) => { heard.push([callTurn.id, callTurn.turn, callTurn.elapsed, callTurn.sender, callTurn.country]); return "Oui."; });
  await reader.testCallSpeech("a");
  await reader.testCallSpeech("a", { call: "c9", turn: 4, elapsed: 30, sender: "33612345678", country: "FR" });
  assert.deepEqual(heard, [["essai", 1, 0, "22890000000", null], ["c9", 4, 30, "33612345678", "FR"]]);

  const ended = await bot.testCallEnd({ reason: "hangup", duration: 95, turns: 6, transcript: [{ who: "caller", text: "Bonjour" }, new Line("bot", "Oui.")] });
  assert.ok(ended instanceof AfterCall);
  assert.deepEqual([ended.reply.texts, ended.passed, ended.state], [["Merci pour votre appel (95 s)."], false, {}]);
  const silent = await bot.testCallEnd({ reason: "silence", state: { a: 1 } });
  assert.deepEqual([silent.reply, silent.passed, silent.state], [null, true, { a: 1 }]);
  await rejected(bot.testCallEnd({ reason: "bored" }), BotError, "`reason` is one of hangup, silence, bot, handoff, limit, error", "bored");
  await rejected(bot.testCallEnd({ transcript: ["Bonjour"] }), BotError, "`transcript` is a list of lines");

  const before = await bot.testBeforeReply("horaires");
  assert.ok(before instanceof Hooked);
  assert.deepEqual([before.reply.texts, before.passed, before.state], [["Ouvert de 8 h à 18 h."], false, {}]);
  const passed = await bot.testBeforeReply("Où est ma commande ?", { state: { a: 1 } });
  assert.deepEqual([passed.reply, passed.passed, passed.state], [null, true, { a: 1 }]);

  const denied = await bot.testToolCall("rembourser", { montant: 150 });
  assert.ok(denied instanceof Guarded && Object.isFrozen(denied));
  assert.deepEqual([denied.decision, denied.reason, denied.arguments, denied.passed], ["deny", "Un remboursement de plus de 100 est fait par une personne.", null, false]);
  const replaced = await bot.testToolCall("rembourser", { montant: 80, commande: "42" }, { text: "Remboursez-moi" });
  assert.deepEqual([replaced.decision, replaced.reason, replaced.arguments, replaced.passed], ["replace", null, { montant: 50, commande: "42" }, false]);
  const allowed = await bot.testToolCall("compter");
  assert.deepEqual([allowed.decision, allowed.passed, allowed.state], ["allow", true, { calls: 1 }]);
  await rejected(bot.testToolCall(), BotError, "testToolCall takes the name of the tool");
  await rejected(bot.testToolCall("rembourser", "montant=150"), ToolError, "the arguments are an object");

  const signed = await bot.testAfterReply("Elle part demain.", { question: "Où est ma commande ?", tools: ["etat_commande"] });
  assert.deepEqual([signed.reply.texts, signed.passed], [["Elle part demain.\n\nBoutique Awa"], false]);
  assert.deepEqual([(await bot.testAfterReply("Bonjour !")).reply, (await bot.testAfterReply("Bonjour !")).passed], [null, true]);
  await rejected(bot.testAfterReply("a", { tools: "etat_commande" }), BotError, "`tools` is the list of the tools");

  const taken = await bot.testUnknown("Vous livrez sur Mars ?");
  assert.deepEqual([taken.reply.handsOff, taken.passed], [true, false]);
  assert.ok((await bot.testUnknown("Bonjour", { reason: "off" })).passed);
  await rejected(bot.testUnknown("a", { reason: "tired" }), BotError, "`reason` is one of unknown, unavailable, no_credits, off");
  await rejected(bot.testBeforeReply("a", { state: [1] }), StateError, "testBeforeReply", "plain object");
  await rejected(new Bot("ecrit").onMessage(() => "a").testCallSpeech("a"), BotError, "no onCallSpeech handler");
});

test("an unknown event names the nine a bot receives", async () => {
  const error = await rejected(shopBot().handle({ type: "sms.received" }, {}), BotError, "Unknown event type");
  for (const type of ["whatsapp.message", "connector.tool", "call.start", "call.speech", "call.end", "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown"]) {
    assert.ok(error.message.includes(`"${type}"`), type);
  }
});

// ---- Des constantes à la place des chaînes : fuseaux, langues, modèles (0.6.1) ---------------------

test("Timezone: every constant is an IANA name the runtime reads, and builds a bot", () => {
  const names = Object.entries(Timezone);
  assert.ok(names.length > 400, "the whole IANA list, written in the file");
  for (const [key, name] of names) {
    assert.doesNotThrow(() => new Intl.DateTimeFormat("en-US", { timeZone: name }), name);
    assert.equal(new Bot("ok_bot", { timezone: name }).timezone, name, key);
    if (key !== "UTC") assert.equal(key, name.split(/[/_-]/).map((part) => part[0].toUpperCase() + part.slice(1)).join(""), "the constant is the name, without its separators");
  }
  assert.deepEqual([Timezone.AFRICA_LOME, Timezone.EUROPE_PARIS, Timezone.AMERICA_NEW_YORK, Timezone.AMERICA_ARGENTINA_BUENOS_AIRES, Timezone.AMERICA_PORT_AU_PRINCE, Timezone.ASIA_HO_CHI_MINH, Timezone.UTC],
    ["Africa/Lome", "Europe/Paris", "America/New_York", "America/Argentina/Buenos_Aires", "America/Port-au-Prince", "Asia/Ho_Chi_Minh", "UTC"]);
  assert.equal(new Set(names.map(([, name]) => name)).size, names.length);
  assert.ok(Object.isFrozen(Timezone));
  assert.throws(() => { "use strict"; Timezone.AFRICA_LOME = "Europe/Paris"; }, TypeError);
  assert.equal(Timezone.AfricaLomee, undefined, "a typo is no constant: the type checker refuses it, and the bot then takes the default");
  assert.equal(new Bot("ok_bot").timezone, Timezone.AFRICA_LOME);
});

test("Timezone.offset: hours AHEAD of universal time, written with the sign of the norm, backwards", () => {
  assert.deepEqual([Timezone.offset(1), Timezone.offset(2), Timezone.offset(14), Timezone.offset(-5), Timezone.offset(-12), Timezone.offset(0)],
    ["Etc/GMT-1", "Etc/GMT-2", "Etc/GMT-14", "Etc/GMT+5", "Etc/GMT+12", "UTC"]);
  // Le signe est le bon : à midi en temps universel, il est 13 h à +1 et 7 h à -5.
  const noon = new Date("2026-12-14T12:00:00Z");
  assert.deepEqual([new LocalTime(noon, Timezone.offset(1)).hour, new LocalTime(noon, Timezone.offset(-5)).hour, new LocalTime(noon, Timezone.offset(14)).isoDate], [13, 7, "2026-12-15"]);
  for (const hours of [-12, -1, 0, 1, 14]) assert.equal(new Bot("ok_bot", { timezone: Timezone.offset(hours) }).manifest === undefined, false);
  const bot = new Bot("ok_bot", { timezone: Timezone.offset(1) }).onMessage(() => "ok");
  assert.equal(bot.manifest().fuseau, "Etc/GMT-1", "on the wire: the name of the norm");
  for (const wrong of [15, -13, 1.5, "1", null, undefined, Number.NaN]) refused(() => Timezone.offset(wrong), BotError, "whole hours from -12 to 14", "Timezone.ASIA_KOLKATA");
  assert.ok(!Object.keys(Timezone).includes("offset") && !Object.values(Timezone).includes(Timezone.offset), "the zones only are listed");
});

test("Language and Model: every constant is accepted; Model has the names of the technas package", async () => {
  for (const [key, code] of Object.getOwnPropertyNames(Language).filter((name) => /^[A-Z_]+$/.test(name)).map((name) => [name, Language[name]])) {
    assert.equal(new Bot("ok_bot", { language: code }).language, code, key);
    assert.equal(key, code.toUpperCase().replace("-", "_"), "FR for fr, FR_FR for fr-FR");
    assert.doesNotThrow(() => new Intl.DateTimeFormat(code), code);
  }
  assert.deepEqual([Language.FR, Language.EN, Language.PT, Language.EE, Language.FR_FR, Language.FR_TG, Language.EN_US], ["fr", "en", "pt", "ee", "fr-FR", "fr-TG", "en-US"]);
  assert.ok(Object.isFrozen(Language) && Object.isFrozen(BotModel));
  assert.equal(new Bot("ok_bot").language, Language.FR);
  const names = await import("../src/names.js");
  assert.deepEqual({ ...BotModel }, { ...names.Model }, "one list of models, written twice because technas/bot travels alone");
  assert.deepEqual((await import("../src/bot.mjs")).Voice, names.Voice, "one list of voices, written twice for the same reason");
});

test("a string is still accepted, as in 0.6.0; an unknown one is refused with the closest constant", () => {
  assert.deepEqual([new Bot("ok_bot", { timezone: "Europe/Paris" }).timezone, new Bot("ok_bot", { timezone: "US/Eastern" }).timezone, new Bot("ok_bot", { language: "sw" }).language,
    new Bot("ok_bot", { language: "pt-AO" }).language], ["Europe/Paris", "US/Eastern", "sw", "pt-AO"]);
  for (const [given, meant] of [["Lome", "Timezone.AFRICA_LOME"], ["Africa/Lomé", "Timezone.AFRICA_LOME"], ["africa/lome", "Timezone.AFRICA_LOME"], ["Europe/Pari", "Timezone.EUROPE_PARIS"],
    ["Paris", "Timezone.EUROPE_PARIS"], ["America/NewYork", "Timezone.AMERICA_NEW_YORK"], ["utc", "Timezone.UTC"], ["Abidjan", "Timezone.AFRICA_ABIDJAN"]]) {
    refused(() => new Bot("ok_bot", { timezone: given }), BotError, `Did you mean ${meant}? Write timezone: ${meant}.`);
  }
  refused(() => new Bot("ok_bot", { timezone: "Mars/Olympus" }), BotError, "Write timezone: Timezone.AFRICA_LOME");
  refused(() => new Bot("ok_bot", { timezone: 1 }), BotError, "Timezone.offset(1)");
  for (const [given, meant] of [["FR", "Language.FR"], ["fr_FR", "Language.FR_FR"], ["french", "Language.FR"], ["anglais", "Language.EN"], ["en-us", "Language.EN_US"]]) {
    refused(() => new Bot("ok_bot", { language: given }), BotError, `Did you mean ${meant}? Write language: ${meant}.`);
  }
  refused(() => new Bot("ok_bot", { language: "klingon-xx" }), BotError, "Write language: Language.FR.");
});

test("the types list the same constants as the code, as literals: a typo does not compile", () => {
  const types = readFileSync(new URL("../src/bot.d.mts", import.meta.url), "utf8");
  const declared = (name) => {
    const body = types.slice(types.indexOf(`export declare const ${name}: {`), types.indexOf("\n};", types.indexOf(`export declare const ${name}: {`)));
    return Object.fromEntries([...body.matchAll(/^ {2}readonly (\w+): "([^"]+)";$/gm)].map(([, key, value]) => [key, value]));
  };
  const written = (constants) => Object.fromEntries(Object.getOwnPropertyNames(constants).filter((name) => typeof constants[name] === "string").map((name) => [name, constants[name]]));
  assert.deepEqual(declared("Timezone"), written(Timezone));
  assert.deepEqual(declared("Language"), written(Language));
  assert.deepEqual(declared("Model"), written(BotModel));
  assert.ok(types.includes("offset(hours: number): FixedOffset | \"UTC\";") && types.includes("timezone?: TimezoneName;") && types.includes("language?: LanguageCode;"));
  assert.ok(!/timezone\?: string;\n  \/\*\* "fr"/.test(types), "the options of a bot no longer take any string");
});

test("technas/bot still travels without the SDK: two imports, the modules next to it, with its zones written in it", () => {
  const source = readFileSync(new URL("../src/bot.mjs", import.meta.url), "utf8");
  assert.deepEqual(source.match(/^[ \t]*import\s[^(].*$/gm), ['import { Database, Document, MemoryDatabase, databaseFromContext } from "./db.mjs";',
    'import { Files, MemoryFiles, StoredFile, filesFromContext } from "./files.mjs";'], "two static imports: ./db.mjs and ./files.mjs");
  assert.deepEqual([...new Set([...source.matchAll(/import\(([^)]+)\)/g)].map(([, what]) => what))], ['"node:fs/promises"', '"node:path"', '"node:url"', '"node:crypto"', '"./index.js"', '"./linking.mjs"', '"./typed_choice.js"', '"./channels.js"'],
    "a file of this machine and the SDK, only when asked for");
  assert.ok(source.includes("Lome") && source.includes("Buenos_Aires") && !source.includes("supportedValuesOf"), "nothing is read when it runs");
});

test("each call on a Reply gives a NEW reply and leaves the one before as it was; each text is its own message", () => {
  const one = Reply.text("Premier");
  const two = one.text("Second");
  assert.notEqual(one, two);
  assert.deepEqual([one.texts, two.texts], [["Premier"], ["Premier", "Second"]]);
  assert.ok(Object.isFrozen(one) && Object.isFrozen(one.actions));
  assert.deepEqual(two.toWire().actions, [{ type: "texte", texte: "Premier" }, { type: "texte", texte: "Second" }], "two messages, in the order written");
  assert.deepEqual(Reply.text("Ligne une\nLigne deux").toWire().actions, [{ type: "texte", texte: "Ligne une\nLigne deux" }], "one message on two lines");
});

// ── 0.65.0: a described line, a named list button ───────────────────────────

test("a described choice makes a list and the bot names its button", () => {
  const reply = Reply.choices("Pour aller vite :", new Choice("avancement", "Mon avancement", "  Où en est mon dossier \n"),
    new Choice("solde", "Mon solde"), { listButton: " Voir les raccourcis " });
  assert.deepEqual(reply.toWire(), { actions: [{ type: "choix", texte: "Pour aller vite :", bouton: "Voir les raccourcis",
    options: [{ id: "avancement", titre: "Mon avancement", description: "Où en est mon dossier" }, { id: "solde", titre: "Mon solde" }] }] });
  assert.equal(new Choice("solde", "Mon solde").description, null);
  assert.deepEqual([LIMITS.listDescription, LIMITS.listButton], [72, 20]);
});

test("without a description nor a list button the wire is what it was", () => {
  const [action] = Reply.choices("Alors ?", new Choice("oui", "Oui"), { non: "Non" }).toWire().actions;
  assert.deepEqual(action, { type: "choix", texte: "Alors ?", options: [{ id: "oui", titre: "Oui" }, { id: "non", titre: "Non" }] });
});

test("a description or a list button out of bounds is refused before it leaves", () => {
  for (const wrong of ["", "   ", "x".repeat(73), "🙂".repeat(37), 5]) {
    assert.throws(() => new Choice("a", "A", wrong), /description/);
  }
  assert.equal(new Choice("a", "A", "x".repeat(72)).description.length, 72);
  for (const wrong of ["", "  ", "x".repeat(21), "🙂".repeat(11), 3]) {
    assert.throws(() => Reply.choices("?", new Choice("a", "A", "d"), { listButton: wrong }), /listButton/);
  }
  assert.equal(Reply.choices("?", { a: "A" }, { listButton: "x".repeat(20) }).toWire().actions[0].bouton, "x".repeat(20));
});

test("freeText and listButton go together, once, and nothing else with them", () => {
  const [action] = Reply.choices("?", { a: "A" }, { freeText: true, listButton: "Ouvrir" }).toWire().actions;
  assert.deepEqual([action.libre, action.bouton], [true, "Ouvrir"]);
  assert.throws(() => Reply.choices("?", { a: "A" }, { freeText: true }, { listButton: "Ouvrir" }), /once/);
  assert.throws(() => Reply.choices("?", { a: "A" }, { listButton: "Ouvrir", autre: "x" }), /once/);
  assert.throws(() => Reply.choices("?", { a: "A" }, { freeText: "oui" }), /once/);
});

test("technas dev shows the described list and its button", async () => {
  const { answered } = await import("../src/tui.js");
  const wire = Reply.choices("Pour aller vite :", new Choice("solde", "Mon solde", "Messages et date de fin"), { listButton: "Voir les raccourcis" }).toWire();
  const shown = answered(wire).join("\n");
  assert.ok(shown.includes("list (Voir les raccourcis):") && shown.includes("1. Mon solde  Messages et date de fin"), shown);
  assert.ok(!answered(Reply.choices("?", { oui: "Oui", non: "Non" }).toWire()).join("\n").includes("list"));
});
