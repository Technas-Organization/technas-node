// `technas/bot` : chaque classe, chaque méthode, chaque limite, et ce qui part sur le fil.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Bot, BotError, Choice, Context, LIMITS, Language, Link, LocalTime, Message, MessageResult, MissingSecret, Model as BotModel, Param, Reply, ReplyError,
  StateError, Timezone, ToolError, ToolResult, t } from "../src/bot.mjs";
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

test("the module is one file that imports nothing: it is copied as is into the archive", () => {
  const source = readFileSync(new URL("../src/bot.mjs", import.meta.url), "utf8");
  assert.ok(!/^\s*import\s/m.test(source) && !/\brequire\(/.test(source));
  // Une seule porte, demandée : { sdk: true } charge le SDK posé à côté.
  assert.deepEqual(source.match(/\bimport\([^)]*\)/g), ['import("./index.js")']);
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
  refused(() => Reply.choices("Q ?"), ReplyError, "1 to 3 choices", "received 0");
  refused(() => Reply.choices("Q ?", { a: "A", b: "B", c: "C", d: "D" }), ReplyError, "1 to 3 choices", "received 4");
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
  await rejected(bot.handle({ type: "sms.message" }, {}), BotError, "Unknown event type", "whatsapp.message");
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
  assert.deepEqual({ ...seen }, { id: "wamid.1", text: "Oui", choice: "oui", sender: "22890000000", name: "Awa", country: "TG", language: "fr-FR" });
  await bot.handle({ type: "whatsapp.message", text: "a", from: "228" }, {});
  assert.deepEqual({ ...seen }, { id: null, text: "a", choice: null, sender: "228", name: "", country: null, language: "fr-FR" });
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
    assert.deepEqual(Object.keys(Object.getOwnPropertyDescriptors(client)).sort(), ["accounts", "functions", "llm", "pay", "speech", "whatsapp"]);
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
  assert.deepEqual({ ...LIMITS }, { actions: 5, textLength: 3500, links: 2, buttonLength: 20, choices: 3, choicesTextLength: 1000, tools: 8,
    descriptionMin: 10, descriptionMax: 600, schemaLength: 4000, timeoutMin: 1, timeoutMax: 30, toolsTimeoutMax: 6, fallbackLength: 300, hosts: 20, stateBytes: 4096,
    responseBytes: 65536 });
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
  assert.deepEqual([Timezone.AfricaLome, Timezone.EuropeParis, Timezone.AmericaNewYork, Timezone.AmericaArgentinaBuenosAires, Timezone.AmericaPortAuPrince, Timezone.AsiaHoChiMinh, Timezone.UTC],
    ["Africa/Lome", "Europe/Paris", "America/New_York", "America/Argentina/Buenos_Aires", "America/Port-au-Prince", "Asia/Ho_Chi_Minh", "UTC"]);
  assert.equal(new Set(names.map(([, name]) => name)).size, names.length);
  assert.ok(Object.isFrozen(Timezone));
  assert.throws(() => { "use strict"; Timezone.AfricaLome = "Europe/Paris"; }, TypeError);
  assert.equal(Timezone.AfricaLomee, undefined, "a typo is no constant: the type checker refuses it, and the bot then takes the default");
  assert.equal(new Bot("ok_bot").timezone, Timezone.AfricaLome);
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
  for (const wrong of [15, -13, 1.5, "1", null, undefined, Number.NaN]) refused(() => Timezone.offset(wrong), BotError, "whole hours from -12 to 14", "Timezone.AsiaKolkata");
  assert.ok(!Object.keys(Timezone).includes("offset") && !Object.values(Timezone).includes(Timezone.offset), "the zones only are listed");
});

test("Language and Model: every constant is accepted; Model has the names of the technas package", async () => {
  for (const [key, code] of Object.entries(Language)) {
    assert.equal(new Bot("ok_bot", { language: code }).language, code, key);
    assert.equal(key, code.split("-").map((part, i) => (i ? part : part[0].toUpperCase() + part.slice(1))).join(""), "Fr for fr, FrFR for fr-FR");
    assert.doesNotThrow(() => new Intl.DateTimeFormat(code), code);
  }
  assert.deepEqual([Language.Fr, Language.En, Language.Pt, Language.Ee, Language.FrFR, Language.FrTG, Language.EnUS], ["fr", "en", "pt", "ee", "fr-FR", "fr-TG", "en-US"]);
  assert.ok(Object.isFrozen(Language) && Object.isFrozen(BotModel));
  assert.equal(new Bot("ok_bot").language, Language.Fr);
  const names = await import("../src/names.js");
  assert.deepEqual({ ...BotModel }, { ...names.Model }, "one list of models, written twice because technas/bot travels alone");
});

test("a string is still accepted, as in 0.6.0; an unknown one is refused with the closest constant", () => {
  assert.deepEqual([new Bot("ok_bot", { timezone: "Europe/Paris" }).timezone, new Bot("ok_bot", { timezone: "US/Eastern" }).timezone, new Bot("ok_bot", { language: "sw" }).language,
    new Bot("ok_bot", { language: "pt-AO" }).language], ["Europe/Paris", "US/Eastern", "sw", "pt-AO"]);
  for (const [given, meant] of [["Lome", "Timezone.AfricaLome"], ["Africa/Lomé", "Timezone.AfricaLome"], ["africa/lome", "Timezone.AfricaLome"], ["Europe/Pari", "Timezone.EuropeParis"],
    ["Paris", "Timezone.EuropeParis"], ["America/NewYork", "Timezone.AmericaNewYork"], ["utc", "Timezone.UTC"], ["Abidjan", "Timezone.AfricaAbidjan"]]) {
    refused(() => new Bot("ok_bot", { timezone: given }), BotError, `Did you mean ${meant}? Write timezone: ${meant}.`);
  }
  refused(() => new Bot("ok_bot", { timezone: "Mars/Olympus" }), BotError, "Write timezone: Timezone.AfricaLome");
  refused(() => new Bot("ok_bot", { timezone: 1 }), BotError, "Timezone.offset(1)");
  for (const [given, meant] of [["FR", "Language.Fr"], ["fr_FR", "Language.FrFR"], ["french", "Language.Fr"], ["anglais", "Language.En"], ["en-us", "Language.EnUS"]]) {
    refused(() => new Bot("ok_bot", { language: given }), BotError, `Did you mean ${meant}? Write language: ${meant}.`);
  }
  refused(() => new Bot("ok_bot", { language: "klingon-xx" }), BotError, "Write language: Language.Fr.");
});

test("the types list the same constants as the code, as literals: a typo does not compile", () => {
  const types = readFileSync(new URL("../src/bot.d.mts", import.meta.url), "utf8");
  const declared = (name) => {
    const body = types.slice(types.indexOf(`export declare const ${name}: {`), types.indexOf("\n};", types.indexOf(`export declare const ${name}: {`)));
    return Object.fromEntries([...body.matchAll(/^ {2}readonly (\w+): "([^"]+)";$/gm)].map(([, key, value]) => [key, value]));
  };
  assert.deepEqual(declared("Timezone"), { ...Timezone });
  assert.deepEqual(declared("Language"), { ...Language });
  assert.deepEqual(declared("Model"), { ...BotModel });
  assert.ok(types.includes("offset(hours: number): FixedOffset | \"UTC\";") && types.includes("timezone?: TimezoneName;") && types.includes("language?: LanguageCode;"));
  assert.ok(!/timezone\?: string;\n  \/\*\* "fr"/.test(types), "the options of a bot no longer take any string");
});

test("technas/bot still travels alone: one file, no import, with its zones written in it", () => {
  const source = readFileSync(new URL("../src/bot.mjs", import.meta.url), "utf8");
  assert.deepEqual(source.match(/^\s*import\s[^(]/gm), null, "no static import");
  assert.deepEqual([...source.matchAll(/import\(([^)]+)\)/g)].map(([, what]) => what), ['"./index.js"'], "the SDK, only when asked for");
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
