// The menu of a call (`Menu`), and a menu with sub-menus declared once (`technas/menus`). No network.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { Bot, CallKeys, Calls, Channel, KeysEnd, LIMITS, Menu, MenuChoice, MenuPhrases, Reply, Say } from "../src/bot.mjs";
import { main } from "../src/cli.js";
import { pack } from "../src/functions.js";
import { CallSettings, MenuTree, Option, Recordings } from "../src/menus.mjs";
import { faithful, record as recordAll } from "../src/menus_record.js";

const seen = [];
const LAST = (pick) => { seen.push(pick); return "Elle part demain."; };
const ORDERS = new MenuTree("Laquelle ?", [new Option("La dernière", LAST, { value: 42, afterSilence: 5 }), new Option("La précédente", () => null)]);
const TREE = new MenuTree("Que voulez-vous faire ?", [
  new Option("Nos horaires", () => "De 8 h à 18 h.", { said: "nos horaires d'ouverture", words: ["ouvert"] }),
  new Option("Mes commandes", ORDERS),
  new Option("Parler", (pick) => (pick.onCall ? new Say("C'est parti.").live("Tu aides.") : Reply.text("Écrivez-moi."))),
], { welcome: "Bienvenue." });

const shop = (options = { calls: true }, tree = TREE) => new Bot("boutique").menu(tree, options);
const press = (bot, keys, state, more = {}) => bot.testCallKeys(keys, { end: KeysEnd.MAX, state, ...more });
const choicesOf = (turn) => turn.reply.actions.at(-1).choices;
const titles = (turn) => choicesOf(turn).map((choice) => choice.title);
const tap = (bot, turn, title) => {
  const { id } = choicesOf(turn).find((choice) => choice.title === title);
  return bot.testMessage(title, { choice: id, state: turn.state });
};

test("a Menu writes what Technas reads, silence included", () => {
  const menu = new Menu("Bienvenue.", [new MenuChoice("1", "le test", { words: ["essai"] }), new MenuChoice("2", "la révision")],
    { repeat: "*", silence: 4, default: "1", maxReadings: 3 });
  assert.equal(menu.sentence, "Bienvenue. Pour le test, faites le 1. Pour la révision, faites le 2. Pour réécouter, faites l'étoile.");
  assert.deepEqual(menu.say("Bravo.").toWire(), { dire: `Bravo. ${menu.sentence}`, menu: {
    choix: [{ touche: "1", annonce: "Choix 1 : le test.", mots: ["le test", "essai"] }, { touche: "2", annonce: "Choix 2 : la révision.", mots: ["la révision"] }],
    attente: "Un instant.", inconnu: "Je n'ai pas compris votre choix.", langue: "fr", relire: "*", silence_s: 4, defaut: "1", lectures_max: 3,
    au_revoir: "Je n'ai pas eu de réponse. À bientôt." } });
  assert.equal(menu.choice(new CallKeys({ keys: "2" })).label, "la révision");
  assert.equal(menu.choice("7"), null);
  const recorded = new Menu("", [new MenuChoice("1", "le test")], { audio: "https://example.com/m.mp3" }).say().toWire();
  assert.deepEqual(recorded.jouer, [{ url: "https://example.com/m.mp3" }]);
  assert.equal(recorded.dire, "");
  assert.ok(!("silence_s" in recorded.menu) && !("au_revoir" in recorded.menu));
  assert.equal(menu.say().text("Le plan.").toWire().menu.defaut, "1");               // what is added keeps the menu
});

test("a Menu refuses what a caller could not use", () => {
  const one = [new MenuChoice("1", "le test")];
  for (const [options, said] of [[{ silence: 2 }, /3 to 120/], [{ default: "1" }, /after how long/], [{ silence: 5, default: "2" }, /one of its choices/],
    [{ maxReadings: 11 }, /1 to 10/], [{ repeat: "1" }, /already the key/], [{ language: "ee" }, /exist in fr, en, de and es/], [{ silences: 4 }, /does not know/]]) {
    assert.throws(() => new Menu("", one, options), said);
  }
  assert.throws(() => new Menu("", [...one, ...one]), /one key, one choice/);
  assert.throws(() => new MenuChoice("#", "fin"), /never a choice/);
  assert.throws(() => new MenuPhrases({ option: "Tape {key}." }), /\{label\}/);
  for (const end of [(say) => say.hangup(), (say) => say.handoff(), (say) => say.live("Tu aides.")]) assert.throws(() => end(new Menu("", one).say()), /waits for a choice/);
});

test("a Menu needs onCallKeys, and the sounds are chosen at the start", async () => {
  const bot = new Bot("boutique").onCallStart(() => new Menu("", [new MenuChoice("1", "le test")]).say()).onCallSpeech(() => new Say("Oui.").withoutSounds());
  await assert.rejects(bot.testCallStart(), /needs bot.onCallKeys/);
  await assert.rejects(bot.testCallSpeech("a"), /when the call starts/);
});

test("in writing, the menu opens, goes down, comes back", async () => {
  const bot = shop({});
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message"]);
  const open = await bot.testMessage("bonjour");
  assert.equal(open.reply.actions[0].text, "Bienvenue.\n\nQue voulez-vous faire ?");
  assert.deepEqual(titles(open), ["Nos horaires", "Mes commandes", "Parler"]);
  const sub = await tap(bot, open, "Mes commandes");
  assert.deepEqual(titles(sub), ["La dernière", "La précédente", "Menu précédent"]);
  assert.equal((await tap(bot, sub, "Menu précédent")).reply.actions[0].text, "Que voulez-vous faire ?");
  const answered = await tap(bot, sub, "La dernière");
  assert.equal(answered.reply.actions[0].text, "Elle part demain.");
  assert.deepEqual(titles(answered), ["Menu précédent"]);
  assert.deepEqual([seen.at(-1).option.value, seen.at(-1).onCall, seen.at(-1).path.map((o) => o.id)], [42, false, ["mes_commandes", "la_derniere"]]);
  assert.deepEqual(titles(await tap(bot, answered, "Menu précédent")), titles(sub));
  assert.deepEqual(titles(await tap(bot, sub, "La précédente")), titles(sub));          // nothing returned: the same menu
  assert.deepEqual((await tap(bot, open, "Parler")).reply.texts, ["Écrivez-moi."]);
});

test("the ids of the buttons are those of the python SDK: a bot may change language", async () => {
  assert.equal(choicesOf(await shop({}).testMessage("x"))[0].id, "menu_4e342fb66b41");
});

test("the menu shares the bot with your handlers", async () => {
  const bot = shop({}).onMessage((message) => (message.text === "fin" ? TREE.after("Test fini.") : "Libre.")).onChoice("oui", () => "Oui !");
  assert.deepEqual((await bot.testMessage("bonjour")).reply.texts, ["Libre."]);
  assert.equal(titles(await bot.testMessage("  MENU ")).length, 3);
  const after = await bot.testMessage("fin");
  assert.deepEqual([after.reply.actions[0].text, after.reply.actions[1].text], ["Test fini.", "Que voulez-vous faire ?"]);
  assert.deepEqual((await bot.testMessage("oui", { choice: "oui" })).reply.texts, ["Oui !"]);
  assert.deepEqual((await shop({}).onChoice("oui", () => "Oui !").testMessage("oui", { choice: "oui" })).reply.texts, ["Oui !"]);
  const instagram = new Bot("boutique", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM] }).menu(TREE);
  assert.equal(titles(await instagram.testMessage("a", { channel: Channel.INSTAGRAM })).length, 3);
});

test("on a call, the same tree: keys, way back, silence, goodbye", async () => {
  const bot = shop();
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message", "call.start", "call.speech", "call.keys"]);
  const start = await bot.testCallStart();
  assert.equal(start.say.sentence, "Bienvenue. Que voulez-vous faire ? Pour nos horaires d'ouverture, faites le 1. Pour Mes commandes, faites le 2. "
    + "Pour Parler, faites le 3. Pour réécouter, faites l'étoile.");
  const { menu } = start.say.toWire();
  assert.deepEqual([menu.silence_s, menu.lectures_max, menu.relire, menu.voix, menu.defaut], [20, 3, "*", false, undefined]);
  const sub = await press(bot, "2", start.state);
  assert.ok(sub.say.sentence.includes("Pour le menu précédent, faites le 0."));
  assert.deepEqual([sub.say.toWire().menu.silence_s, sub.say.toWire().menu.defaut], [5, "1"]);
  assert.equal((await press(bot, "0", sub.state)).say.sentence, start.say.sentence.replace("Bienvenue. ", ""));
  const said = await press(bot, "1", sub.state, { silent: true });
  assert.ok(said.say.sentence.startsWith("Elle part demain. Pour le menu précédent, faites le 0."));
  assert.deepEqual([seen.at(-1).silent, seen.at(-1).onCall, seen.at(-1).spoken], [true, true, false]);
  assert.equal((await press(bot, "0", said.state)).say.sentence, sub.say.sentence);
  assert.equal((await press(bot, "2", sub.state)).say.sentence, sub.say.sentence);        // nothing returned: the same menu
  const live = await press(bot, "3", start.state);
  assert.ok(live.say.direct && !live.say.menu && !("_menu" in live.state));
});

test("Technas says who made the choice", async () => {
  const bot = shop();
  const { state } = await press(bot, "2", (await bot.testCallStart()).state);
  await bot.handle({ type: "call.keys", keys: "1", end: "max", from: "22890000000", silent: true, state });
  assert.ok(seen.at(-1).silent && seen.at(-1).sender === "22890000000");
  await bot.handle({ type: "call.keys", keys: "1", end: "max", from: "22890000000", spoken: true, state });
  assert.ok(!seen.at(-1).silent && seen.at(-1).spoken);
});

test("what is no choice reads the menu again, then the call ends politely", async () => {
  const bot = shop();
  let turn = await bot.testCallStart();
  turn = await bot.testCallSpeech("euh", { state: turn.state });
  assert.ok(turn.say.sentence.startsWith("Je n'ai pas compris votre choix. Que voulez-vous"));
  turn = await bot.testCallSpeech("euh", { state: turn.state });
  turn = await bot.testCallSpeech("euh", { state: turn.state });
  assert.ok(turn.say.hangsUp && !("_menu" in turn.state));
});

test("every rule is a setting", async () => {
  const bot = shop({ written: false, calls: new CallSettings({ spoken: true, secondListen: true, silence: null, readings: null, repeat: null, back: "*", sounds: false,
    voiceLine: false, phrases: new MenuPhrases({ option: "Pour {label}, tape {key}.", back: "revenir" }) }) });
  assert.deepEqual(bot.manifest().evenements, ["call.start", "call.speech", "call.keys"]);
  const start = await bot.testCallStart();
  const wire = start.say.toWire();
  assert.deepEqual([wire.sans_sons, wire.sans_ligne, wire.menu.seconde_ecoute], [true, true, true]);
  for (const key of ["silence_s", "lectures_max", "relire", "voix", "au_revoir"]) assert.ok(!(key in wire.menu), key);
  assert.deepEqual(wire.menu.choix[0].mots, ["nos horaires d'ouverture", "Nos horaires", "ouvert"]);
  assert.ok(start.say.sentence.includes("tape 1."));
  assert.ok((await press(bot, "2", start.state)).say.sentence.includes("Pour revenir, tape étoile."));
  for (const [given, said] of [[{ secondListen: true }, /add spoken/], [{ repeat: "0" }, /two different/], [{ back: "9" }, /1 to 9/], [{ silences: 2 }, /does not know/]]) {
    assert.throws(() => new CallSettings(given), said);
  }
});

test("your call handlers lead when no menu is read", async () => {
  const bot = shop().onCallStart(() => TREE.after("Bonjour Ama.")).onCallKeys((entry) => new Say(`Code ${entry.keys}.`)).onCallSpeech(() => new Say("Oui ?"));
  const start = await bot.testCallStart();
  assert.ok(start.say.sentence.startsWith("Bonjour Ama. Que voulez-vous"));
  assert.ok((await press(bot, "2", start.state)).say.menu);
  const code = await press(bot, "777", start.state);
  assert.equal(code.say.sentence, "Code 777.");
  assert.equal((await press(bot, "1", code.state)).say.sentence, "Code 1.");            // the menu let go
});

test("the language is the one of the person, and the options may be theirs", async () => {
  const tree = new MenuTree({ fr: "Quoi ?", en: "What?" }, [new Option({ fr: "Horaires", en: "Hours" }, () => "8"),
    new Option({ fr: "Thèmes", en: "Topics" }, new MenuTree({ fr: "Lequel ?", en: "Which one?" }, async (ctx) => (ctx.state.themes ?? ["Voyage"]).map((t) => new Option(t, (pick) => pick.option.id))))]);
  const bot = shop({ calls: true }, tree);
  const start = await bot.testCallStart({ profile: { langue: "en" } });
  assert.ok(start.say.sentence.startsWith("What? For Hours, press 1."));
  const topics = await press(bot, "2", { ...start.state, themes: ["Sport", "Cuisine"] });
  assert.ok(topics.say.sentence.includes("Pour Cuisine, faites le 2."));
  assert.ok((await press(bot, "2", topics.state)).say.sentence.startsWith("cuisine Pour"));
  const open = await bot.testMessage("a", { state: { themes: ["Sport"] } });
  const written = await tap(bot, open, "Thèmes");
  assert.equal((await tap(bot, written, "Sport")).reply.actions[0].text, "sport");
  assert.deepEqual((await bot.testMessage("x", { choice: "menu_000000000000" })).reply.actions[0].text, "Quoi ?");   // an old button: the menu
});

test("a mistake in the tree is told when the file loads", () => {
  const leaf = (title = "A", more) => new Option(title, () => "a", more);
  assert.throws(() => new Option("A", "texte"), /leads to a function/);
  assert.throws(() => new MenuTree("?", []), /at least one option/);
  assert.throws(() => new MenuTree("?", [leaf(), leaf()]), /give each its own/);
  assert.throws(() => new MenuTree("?", [leaf("A", { afterSilence: 4 }), leaf("B", { afterSilence: 4 })]), /One option at most/);
  assert.throws(() => leaf("A", { afterSilence: 2 }), /3 to 120/);
  assert.throws(() => shop({}, new MenuTree("?", [leaf("Un titre bien trop long pour un bouton")])), /20/);
  assert.throws(() => shop({ calls: true }, new MenuTree("a".repeat(400), [leaf()])), /greeting of the call/);
  assert.throws(() => shop({}, new MenuTree("?", [new Option("B", new MenuTree("?", [leaf()], { welcome: "Salut" }))])), /first menu only/);
  assert.throws(() => shop({ written: false }), /needs calls: true/);
  assert.throws(() => shop().menu(TREE), /called once/);
  assert.throws(() => new Bot("boutique").menu({}), /takes a MenuTree/);
  assert.throws(() => new Bot("boutique", { calls: Calls.AI }).menu(TREE, { calls: true }), /our AI answers/);
  assert.equal(LIMITS.menuReadings, 10);
});

// ---- The recordings ----

const MENU = "Bonjour. Pour nos horaires, faites le 1. Pour réécouter, faites l'étoile.";
const SOURCE = `import { Bot } from "technas/bot";
import { CallSettings, MenuTree, Option, Recordings } from "technas/menus";
const bot = new Bot("boutique");
bot.menu(new MenuTree("Bonjour.", [new Option("Horaires", () => "8 h.", { said: "nos horaires" })]),
  { calls: new CallSettings({ recordings: Recordings.load(new URL("./menus.json", import.meta.url)) }) });
export const handle = bot.handle;
`;

function folder() {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), "menus-")), "shop");
  mkdirSync(root);
  writeFileSync(path.join(root, "bot.mjs"), SOURCE);
  writeFileSync(path.join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  return root;
}

const voiceOf = (...heard) => {
  const said = [];
  return { said, synthesize: async (given) => { said.push(given); return { audio: new TextEncoder().encode(`ID3${given.text}`), creditsCharged: 5 }; },
    transcribe: async ({ audio }) => ({ text: heard.shift() ?? new TextDecoder().decode(audio).slice(3), creditsCharged: 1 }) };
};

async function record(root, speech, ...more) {
  const out = { text: "", write(text) { this.text += text; } };
  const err = { text: "", write(text) { this.text += text; } };
  const code = await main(["menus", "record", root, "--out", path.join(root, "..", "audio"), ...more], { stdout: out, stderr: err, env: {}, speech });
  return { code, out: out.text, err: err.text };
}
const URL_OF = ["--base-url", "https://media.example.com/m"];

test("a recording must say the menu", () => {
  assert.ok(faithful(MENU, MENU, "fr"));
  assert.ok(faithful(MENU, "Bonjour, pour nos horaires faites le un. Pour réécouter, faites *", "fr"));
  for (const heard of [MENU.replace("le 1", "le 2"), `D'accord, je lis. ${MENU}`, "Bonjour. Pour nos horaires, faites le 1."]) assert.ok(!faithful(MENU, heard, "fr"), heard);
});

test("the end of a long menu must be said too", () => {
  const long = `${"Pour écouter la leçon du jour, faites le 1. Pour revoir vos mots, faites le 2. ".repeat(4)}Au revoir.`;
  assert.ok(faithful(long, long, "fr"));
  assert.ok(!faithful(long, long.replace("Au revoir.", "Merci bien."), "fr"));
});

test("only the missing menu is recorded", async () => {
  const root = folder();
  const out = path.join(root, "..", "audio");
  const speech = voiceOf();
  const options = { registry: path.join(root, "menus.json"), out, baseUrl: "https://media.example.com/m", voice: "marin", maxCredits: 50, tell: () => {} };
  await recordAll([["fr", "Le premier."]], speech, options);
  const done = await recordAll([["fr", "Le premier."], ["fr", "Le second."]], speech, options);
  assert.deepEqual([speech.said.map((one) => one.text), done.recorded.length, done.files], [["Le premier.", "Le second."], 1, 2]);
});

test("a menu is recorded once, then played", async () => {
  const root = folder();
  const speech = voiceOf();
  const dry = await record(root, speech, "--dry-run");
  assert.equal(dry.code, 0, dry.err);
  assert.ok(dry.out.includes(MENU) && !speech.said.length && !existsSync(path.join(root, "menus.json")));
  const done = await record(root, speech, ...URL_OF);
  assert.equal(done.code, 0, done.err);
  assert.ok(done.out.includes("6 AI credits"));
  assert.deepEqual([speech.said[0].text, speech.said[0].voice, speech.said[0].language], [MENU, "marin", "fr"]);
  const recordings = Recordings.load(path.join(root, "menus.json"));
  assert.match(recordings.url(MENU), /^https:\/\/media\.example\.com\/m\/menu-fr-[0-9a-f]{20}-marin\.mp3$/);
  assert.equal(recordings.url(`${MENU} Autre.`), null);
  assert.equal((await record(root, speech, ...URL_OF)).code, 0);
  assert.equal(speech.said.length, 1);                                                     // nothing left to do
  const start = await shop({ calls: new CallSettings({ recordings }) }, new MenuTree("Bonjour.", [new Option("Horaires", () => "8", { said: "nos horaires" })])).testCallStart();
  assert.equal(start.say.plays[0].url, recordings.url(MENU));
  assert.equal(start.say.sentence, "");
});

test("a wrong reading is made again, then everything stops; the spending is capped", async () => {
  const root = folder();
  const once = voiceOf(MENU.replace("le 1", "le 2"));
  assert.equal((await record(root, once, ...URL_OF)).code, 0);
  assert.equal(once.said.length, 2);
  const other = folder();
  const never = voiceOf("autre chose", "autre chose", "autre chose");
  const stopped = await record(other, never, ...URL_OF);
  assert.ok(stopped.code === 1 && never.said.length === 3 && stopped.err.includes("faithfully"), stopped.err);
  assert.deepEqual(JSON.parse(readFileSync(path.join(other, "menus.json"), "utf8")).files, {});
  const capped = voiceOf("autre chose", "autre chose");
  assert.ok((await record(other, capped, "--max-credits", "6", ...URL_OF)).err.includes("--max-credits 6"));
  assert.equal(capped.said.length, 1);
  assert.equal((await record(other, capped)).code, 2);
});

test("the archive carries the module only when the bot imports it", async () => {
  const root = folder();
  const names = async () => Buffer.from(await pack(root)).toString("latin1");
  assert.ok((await names()).includes("node_modules/technas/menus.mjs"));
  writeFileSync(path.join(root, "bot.mjs"), 'import { Bot } from "technas/bot";\nconst bot = new Bot("boutique");\nbot.onMessage(() => "x");\nexport const handle = bot.handle;\n');
  assert.ok(!(await names()).includes("technas/menus.mjs"));
});

for (const name of ["AGENTS.md", "README.md", "README.fr.md"]) {
  test(`${name}: the example of the menu is a whole bot`, async () => {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
    const code = [...text.matchAll(/```js\n([\s\S]*?)```/g)].map((found) => found[1]).find((block) => block.includes("bot.menu("));
    const local = code.replace('"technas/bot"', JSON.stringify(new URL("../src/bot.mjs", import.meta.url).href))
      .replace('"technas/menus"', JSON.stringify(new URL("../src/menus.mjs", import.meta.url).href));
    const { handle } = await import(`data:text/javascript,${encodeURIComponent(local)}`);
    const from = "22890000000";
    const start = await handle({ type: "call.start", from });
    const sub = await handle({ type: "call.keys", keys: "2", end: "max", from, state: start.etat });
    assert.equal(sub.menu.defaut, "1");
    assert.ok((await handle({ type: "call.keys", keys: "2", end: "max", from, state: sub.etat })).dire.startsWith("Elle est livrée."));
  });
}

test("a menu invites the caller to say the name of a choice only when told, and the wire does not change", () => {
  const choices = [new MenuChoice("1", "le test"), new MenuChoice("2", "le bilan")];
  const off = new Menu("Bienvenue.", choices, { repeat: "9" });
  const on = new Menu("Bienvenue.", choices, { repeat: "9", sayLabels: true });
  assert.equal(off.sentence, "Bienvenue. Pour le test, faites le 1. Pour le bilan, faites le 2. Pour réécouter, faites le 9.");
  assert.equal(on.sentence, "Bienvenue. Dites « le test », ou faites le 1. Dites « le bilan », ou faites le 2. Pour réécouter, faites le 9.");
  assert.deepEqual(on.toWire(), off.toWire());
  for (const [language, said] of [["en", "Say \"the test\", or press 1."], ["de", "Sagen Sie „the test“ oder drücken Sie die 1."], ["es", "Diga «the test» o pulse 1."]]) {
    assert.equal(new Menu("", [new MenuChoice("1", "the test")], { language, sayLabels: true }).sentence, said);
  }
  const phrases = new MenuPhrases({ sayOption: "Dis « {label} », ou tape {key}." });
  assert.equal(new Menu("", [new MenuChoice("*", "le test")], { phrases, sayLabels: true }).sentence, "Dis « le test », ou tape étoile.");
  assert.throws(() => new MenuPhrases({ sayOption: "Dis « {label} »." }), /sayOption/);
  assert.throws(() => new Menu("", choices, { sayLabels: "yes" }), /sayLabels/);
  assert.throws(() => new Menu("", choices, { sayLabels: true, voice: false }), /sayLabels/);
});

test("a tree invites too, and only with spoken", async () => {
  const said = await shop({ calls: new CallSettings({ spoken: true, sayLabels: true }) }).testCallStart().then((r) => r.say.sentence);
  assert.match(said, /Dites « nos horaires d'ouverture », ou faites le 1\./);
  assert.doesNotMatch(await shop({ calls: new CallSettings({ spoken: true }) }).testCallStart().then((r) => r.say.sentence), /Dites «/);
  assert.throws(() => new CallSettings({ sayLabels: true }), /add spoken/);
});
