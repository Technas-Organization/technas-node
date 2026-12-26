// 0.36.0: Instagram and Messenger. The bot declares its channels, its code does not change, and what a channel does
// not have is replaced and said, never dropped in silence. The same cases as technas-python (tests/test_channels.py).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Channel, Choice, MediaKind, MessageResult, Reply, StatusKind, t } from "../src/bot.mjs";
import { MAX_BUTTON_BODY, MAX_INSTAGRAM_BYTES, MAX_MESSENGER_TEXT, SHEETS, fallbacks } from "../src/channels.js";
import { EVENTS, MESSAGE_EVENTS, TechnasError, callbackEvent, check, dueEvent, messageEvent, readManifest, responseDefects, run } from "../src/functions.js";
import { EventType } from "../src/functions.js";
import { Country, channelOfPerson } from "../src/bot.mjs";
import { Kind, Product, RefusalReason, SalesView, choose } from "../src/sales.mjs";
import { technas } from "./helpers.mjs";

const ALL = [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER];
const NEW = [Channel.INSTAGRAM, Channel.MESSENGER];
const NAMES = { instagram: "Instagram", messenger: "Messenger" };

const tmp = mkdtempSync(join(tmpdir(), "technas-channels-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

let count = 0;
function folder(files, manifest = { runtime: "node", entree: "bot.mjs" }) {
  const root = join(tmp, `bot_${++count}`);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify(manifest), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

function botOf(channels = ALL, answer = () => Reply.text("ok"), options = {}) {
  const bot = new Bot("accueil", { channels, ...options });
  bot.onMessage(answer);
  return bot;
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

const five = () => Reply.choices("Quoi ?", ...[0, 1, 2, 3, 4].map((i) => new Choice(`c${i}`, `Choix ${i}`)));

test("without channels nothing changes", async () => {
  const bot = new Bot("accueil");
  bot.onMessage(() => "ok");
  assert.deepEqual(bot.channels, [Channel.WHATSAPP]);
  assert.ok(Object.isFrozen(bot.channels));
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message"]);
  const result = await bot.testMessage("a");
  assert.deepEqual([result.channel, result.fallbacks], [Channel.WHATSAPP, []]);
  // A list on WhatsApp is a list: nothing is replaced there, whatever the reply.
  const menu = new Bot("accueil");
  menu.onMessage(() => five());
  assert.deepEqual((await menu.testMessage("menu")).fallbacks, []);
  assert.deepEqual(new MessageResult(Reply.text("ok"), {}).fallbacks, []);
});

test("the constants of the channels, and the limits of each", () => {
  assert.deepEqual([Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER, Channel.CALL], ["whatsapp", "instagram", "messenger", "call"]);
  assert.deepEqual(MESSAGE_EVENTS, ["whatsapp.message", "instagram.message", "messenger.message", "telegram.message", "technas_chat.message"]);
  assert.deepEqual(EVENTS.slice(0, 6), [...MESSAGE_EVENTS, "connector.tool"]);
  assert.deepEqual([MAX_BUTTON_BODY, MAX_INSTAGRAM_BYTES, MAX_MESSENGER_TEXT], [640, 1000, 2000]);
});

test("the manifest lists one event per channel and is accepted", async () => {
  const manifest = botOf().manifest();
  assert.deepEqual(manifest.evenements, ["whatsapp.message", "instagram.message", "messenger.message"]);
  assert.deepEqual(botOf([Channel.MESSENGER, "whatsapp"]).manifest().evenements, ["whatsapp.message", "messenger.message"]);
  assert.deepEqual(botOf([Channel.INSTAGRAM]).manifest().evenements, ["instagram.message"]);
  assert.deepEqual(botOf([Channel.INSTAGRAM]).channels, [Channel.INSTAGRAM]);
  assert.ok(manifest.evenements.every((event) => EVENTS.includes(event)));
  const root = folder({ "bot.mjs": CODE.replace("[Channel.WHATSAPP, Channel.INSTAGRAM]", "[Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER]") });
  assert.deepEqual((await check(root)).manifest.evenements, ["whatsapp.message", "instagram.message", "messenger.message"]);
});

for (const [channels, said] of [[[], "at least one"], [Channel.INSTAGRAM, "a list"], ["instagram", "a list"], [["signal"], "\"signal\""],
  [[Channel.CALL], "onCallSpeech"], [[Channel.INSTAGRAM, "instagram"], "each once"], [null, "a list"]]) {
  test(`wrong channels are refused with what to write: ${JSON.stringify(channels)}`, () => {
    refused(() => new Bot("accueil", { channels }), BotError, said, "channels");
  });
}

test("an unknown channel names the ones a person writes on", () => {
  const error = refused(() => new Bot("accueil", { channels: ["signal"] }), BotError, "Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER, Channel.TELEGRAM, Channel.TECHNAS_CHAT.");
  assert.ok(!error.message.includes("onCallSpeech"), error.message);
});

test("channels without a message handler, or a status without WhatsApp", () => {
  const alone = new Bot("accueil", { channels: [Channel.INSTAGRAM] });
  alone.tool("etat", { description: "Etat d'une commande.", params: { numero: t.string("Le numéro") } }, ({ numero }) => numero);
  refused(() => alone.manifest(), BotError, "onMessage", "channels");
  const bot = botOf([Channel.INSTAGRAM]);
  bot.onStatus([StatusKind.READ], () => {});
  refused(() => bot.manifest(), BotError, "no status", "Channel.WHATSAPP");
  // With WhatsApp among the channels, a status is fine.
  const both = botOf();
  both.onStatus([StatusKind.READ], () => {});
  assert.ok(both.manifest().evenements.includes("whatsapp.status"));
});

test("a reminder goes with a bot of Instagram alone", async () => {
  const bot = botOf([Channel.INSTAGRAM]);
  bot.onDue((due) => Reply.text(due.channel));
  assert.deepEqual(bot.manifest().evenements, ["instagram.message", "task.due"]);
  assert.deepEqual((await bot.testDue(null, { channel: Channel.INSTAGRAM })).reply.texts, ["instagram"]);
  assert.deepEqual((await bot.testDue(null, { channel: Channel.MESSENGER })).reply.texts, ["messenger"]);
  await assert.rejects(() => bot.testDue(null, { channel: "signal" }), (error) => error instanceof BotError
    && error.message.includes("Channel.INSTAGRAM, Channel.MESSENGER, Channel.TELEGRAM, Channel.TECHNAS_CHAT or Channel.CALL"));
  // As the manifest is read from a folder: a reminder, or a return address, needs a written channel, whichever.
  const plain = { "bot.mjs": "export const handle = async () => ({ actions: [] });\n" };
  const written = (evenements) => ({ nom: "accueil", runtime: "node", entree: "bot.mjs", evenements });
  for (const event of ["task.due", "task.callback"]) {
    for (const message of MESSAGE_EVENTS) assert.deepEqual((await readManifest(folder(plain, written([message, event])))).evenements, [message, event]);
    await assert.rejects(() => readManifest(folder(plain, written([event]))), (error) => error instanceof TechnasError && error.message.includes(`"${event}" needs`));
  }
  assert.deepEqual((await readManifest(folder(plain, written(["messenger.message", "limit.reached"])))).evenements, ["messenger.message", "limit.reached"]);
  await assert.rejects(() => readManifest(folder(plain, written(["limit.reached"]))), TechnasError);
  // A status follows a message sent on WhatsApp: Instagram alone does not carry it.
  await assert.rejects(() => readManifest(folder(plain, written(["instagram.message", "whatsapp.status"]))), (error) => error.message.includes("\"whatsapp.status\" needs"));
});

for (const channel of NEW) {
  test(`the same code receives the message: ${channel}`, async () => {
    const seen = [];
    const bot = botOf(ALL, (message) => {
      seen.push(message);
      return Reply.text("Commande 42 : prête.");
    });
    const answer = await bot.handle({ type: `${channel}.message`, channel, text: "42", name: "Awa", from: `${channel}-178`, country: null, id: "m-1" });
    assert.deepEqual(answer.actions, [{ type: "texte", texte: "Commande 42 : prête." }]);
    assert.deepEqual([seen[0].channel, seen[0].sender, seen[0].country], [channel, `${channel}-178`, null]);
    // The type alone says the channel, when the event carries none.
    await bot.handle({ type: `${channel}.message`, text: "42", name: "Awa", from: `${channel}-178`, id: "m-2" });
    assert.equal(seen[1].channel, channel);
    const result = await bot.testMessage("42", { channel });
    assert.deepEqual([result.channel, result.fallbacks], [channel, []]);
    assert.equal(seen[2].sender, `${channel}-17840000000000`);
    assert.equal(seen[2].country, null);
    // A sender you give is kept as it is.
    await bot.testMessage("42", { channel, sender: `${channel}-9` });
    assert.equal(seen[3].sender, `${channel}-9`);
    assert.deepEqual(responseDefects(`${channel}.message`, answer), []);
    assert.deepEqual(responseDefects(`${channel}.message`, { actions: [] }), responseDefects("whatsapp.message", { actions: [] }));
    assert.notDeepEqual(responseDefects(`${channel}.message`, { actions: [] }), []);
  });

  test(`a test on a channel the bot does not declare says what to add: ${channel}`, async () => {
    await assert.rejects(() => botOf([Channel.WHATSAPP]).testMessage("42", { channel }), (error) => error instanceof BotError
      && error.message.includes(`Channel.${channel.toUpperCase()}`) && error.message.includes(`does not answer on ${NAMES[channel]}`));
  });
}

test("on WhatsApp the person keeps a phone number", async () => {
  const seen = [];
  const bot = botOf(ALL, (message) => {
    seen.push(message.sender);
    return "ok";
  });
  await bot.testMessage("42");
  assert.deepEqual(seen, ["22890000000"]);
});

async function said(reply, channel) {
  const bot = botOf(ALL, () => reply);
  bot.onStatus([StatusKind.READ], () => {});
  return (await bot.testMessage("menu", { channel })).fallbacks.join(" ");
}

const REPLACED = [
  ["bold", () => Reply.text("C'est *prêt*."), "no bold"],
  ["a long text", () => Reply.text("é".repeat(2100)), "several messages"],
  ["five choices", five, "the 5 choices are quick replies"],
  ["a long question above a button", () => Reply.choices("x".repeat(700), new Choice("a", "Oui")), "quick replies"],
  ["a long text above a link", () => Reply.text("Voici.").link("x".repeat(700), { button: "Ouvrir", url: "https://a.example.com/" }), "leaves before"],
  ["a caption", () => Reply.image("https://a.example.com/a.jpg", { caption: "La coupe" }), "no caption"],
  ["a tracked reply", () => Reply.text("Lu ?").track("q1"), "no status"],
];

for (const channel of NEW) {
  for (const [what, reply, sentence] of REPLACED) {
    test(`each replacement is said and never on WhatsApp: ${what}, ${channel}`, async () => {
      const told = await said(reply(), channel);
      assert.ok(told.includes(sentence), told);
      assert.ok(told.startsWith(NAMES[channel]), told);
      assert.equal(await said(reply(), Channel.WHATSAPP), "");
    });
  }

  for (const [what, reply] of [
    ["signs that are not marks", () => Reply.text("2 * 3 * 4, mon_fichier_a_moi, https://a.example.com/a_b_c?d=_e_")],
    ["three choices", () => Reply.choices("Quoi ?", new Choice("a", "Oui"), new Choice("b", "Non"), new Choice("c", "Plus tard"))],
    ["a short link", () => Reply.text("Voici.").link("Voir", { button: "Ouvrir", url: "https://a.example.com/" })],
    ["a PDF", () => Reply.document("https://a.example.com/a.pdf?s=1", { name: "a.pdf" })],
  ]) {
    test(`what leaves as written says nothing: ${what}, ${channel}`, async () => {
      assert.equal(await said(reply(), channel), "");
    });
  }
}

test("the exact sentences, one per replacement, each said once", () => {
  const wire = { actions: [{ type: "texte", texte: "C'est *prêt*." }, { type: "texte", texte: "Et _ici_ aussi." },
    { type: "media", genre: "image", url: "https://a.example.com/a.jpg", legende: "La coupe" },
    { type: "choix", texte: "Quoi ?", options: [1, 2, 3, 4].map((i) => ({ id: `c${i}`, titre: `Choix ${i}` })) }], citer: "m-1", suivre: "q1" };
  assert.deepEqual(fallbacks(wire, Channel.INSTAGRAM), [
    "Instagram has no bold or italic: the marks *, _ and ~ are removed.",
    "Instagram has no caption: it is a message of its own, right after the file.",
    "Instagram has no list: the 4 choices are quick replies, also written in the text (Instagram on a computer does not show quick replies).",
    "Instagram sends no status: bot.onStatus is not called for this reply.",
  ]);
  assert.deepEqual(fallbacks(wire, Channel.MESSENGER), [
    "Messenger has no bold or italic: the marks *, _ and ~ are removed.",
    "Messenger has no caption: it is a message of its own, right after the file.",
    "Messenger has no list: the 4 choices are quick replies.",
    "Messenger cannot quote a message: the reply leaves without the quote.",
    "Messenger sends no status: bot.onStatus is not called for this reply.",
  ]);
  assert.deepEqual(fallbacks({ actions: [{ type: "texte", texte: "é".repeat(501) }] }, "instagram"),
    ["Instagram takes 1,000 bytes a message: the text leaves in several messages, cut between paragraphs."]);
  assert.deepEqual(fallbacks({ actions: [{ type: "texte", texte: "x".repeat(2001) }] }, "messenger"),
    ["Messenger takes 2,000 characters a message: the text leaves in several messages, cut between paragraphs."]);
  assert.deepEqual(fallbacks({ actions: [{ type: "choix", texte: "x".repeat(641), options: [{ id: "a", titre: "Oui" }] }] }, "messenger"),
    ["Messenger takes 640 characters above buttons: the choices are quick replies."]);
  assert.deepEqual(fallbacks({ actions: [{ type: "lien", texte: "x".repeat(641), bouton: "Ouvrir", url: "https://a.example.com/" }] }, "instagram"),
    ["Instagram takes 640 characters above a link button: the start of the text leaves before, in a message of its own."]);
  assert.deepEqual(fallbacks({ actions: [{ type: "media", genre: "document", url: "https://a.example.com/a.xlsx" }] }, "instagram"),
    ["Instagram only takes PDF documents: the address of the file is written in a text."]);
  for (const channel of [Channel.WHATSAPP, Channel.CALL, "signal", "toString", undefined]) assert.deepEqual(fallbacks(wire, channel), []);
  for (const nothing of [{}, { actions: null }, null, { actions: ["texte", null] }]) assert.deepEqual(fallbacks(nothing, "instagram"), []);
  assert.ok(Object.isFrozen(fallbacks(wire, "instagram")));
});

test("the limits, to the unit: bytes on Instagram, characters on Messenger, three buttons, 640 above them", () => {
  const text = (texte) => ({ actions: [{ type: "texte", texte }] });
  // 500 accented letters are 1,000 bytes: the last size that leaves in one message on Instagram.
  assert.deepEqual(fallbacks(text("é".repeat(500)), "instagram"), []);
  assert.equal(fallbacks(text("é".repeat(500) + "a"), "instagram").length, 1);
  assert.deepEqual(fallbacks(text("a".repeat(1000)), "instagram"), []);
  assert.equal(fallbacks(text("a".repeat(1001)), "instagram").length, 1);
  // Messenger counts characters: 2,000 accented letters still fit, and an emoji is one character.
  assert.deepEqual(fallbacks(text("é".repeat(2000)), "messenger"), []);
  assert.equal(fallbacks(text("é".repeat(2001)), "messenger").length, 1);
  assert.deepEqual(fallbacks(text("😀".repeat(2000)), "messenger"), []);
  // A caption is counted as a text is.
  assert.ok(fallbacks({ actions: [{ type: "media", genre: "image", url: "https://a.example.com/a.jpg", legende: "é".repeat(501) }] }, "instagram").join(" ").includes("1,000 bytes"));
  const choices = (count, texte = "Quoi ?") => ({ actions: [{ type: "choix", texte, options: Array.from({ length: count }, (_, i) => ({ id: `c${i}`, titre: `Choix ${i}` })) }] });
  assert.deepEqual(fallbacks(choices(3), "instagram"), []);
  assert.deepEqual(fallbacks(choices(4), "messenger"), ["Messenger has no list: the 4 choices are quick replies."]);
  assert.deepEqual(fallbacks(choices(3, "x".repeat(640)), "messenger"), []);
  assert.equal(fallbacks(choices(3, "x".repeat(641)), "messenger").length, 1);
  const link = (texte) => ({ actions: [{ type: "lien", texte, bouton: "Ouvrir", url: "https://a.example.com/" }] });
  assert.deepEqual(fallbacks(link("x".repeat(640)), "instagram"), []);
  assert.equal(fallbacks(link("x".repeat(641)), "instagram").length, 1);
});

test("a mark is a mark only around words: bold, italic, struck, never a sign inside a word or an address", () => {
  const marked = (texte) => fallbacks({ actions: [{ type: "texte", texte }] }, "messenger").length === 1;
  for (const texte of ["*gras*", "_italique_", "~barré~", "C'est *très bien* ici.", "(*prêt*)"]) assert.ok(marked(texte), texte);
  for (const texte of ["2 * 3 * 4", "mon_fichier_a_moi", "été_comme_hiver", "https://a.example.com/a_b_c?d=_e_", "*\npas sur deux lignes*", "a*b*c", "é*b*é"]) assert.ok(!marked(texte), texte);
});

test("what only one of the two does", async () => {
  const sheet = () => Reply.document("https://a.example.com/a.xlsx", { name: "a.xlsx" });
  const quote = () => Reply.text("Oui").quote("m-1");
  assert.ok((await said(sheet(), Channel.INSTAGRAM)).includes("PDF"));
  assert.equal(await said(sheet(), Channel.MESSENGER), "");
  assert.equal(await said(quote(), Channel.INSTAGRAM), "");
  assert.ok((await said(quote(), Channel.MESSENGER)).includes("cannot quote"));
  assert.ok((await said(five(), Channel.INSTAGRAM)).includes("computer"));
  assert.ok(!(await said(five(), Channel.MESSENGER)).includes("computer"));
  // 600 accented letters: 1,200 bytes for Instagram, 600 characters for Messenger.
  assert.ok((await said(Reply.text("é".repeat(600)), Channel.INSTAGRAM)).includes("bytes"));
  assert.equal(await said(Reply.text("é".repeat(600)), Channel.MESSENGER), "");
  // A PDF in capitals, with a query, is still a PDF; an image is not a document.
  assert.deepEqual(fallbacks({ actions: [{ type: "media", genre: "document", url: "https://a.example.com/A.PDF?s=1" }] }, "instagram"), []);
  assert.deepEqual(fallbacks({ actions: [{ type: "media", genre: "image", url: "https://a.example.com/a.png" }] }, "instagram"), []);
});

test("a card has its caption after", () => {
  const wire = { actions: [{ type: "carte", legende: "Bravo" }] };
  assert.ok(fallbacks(wire, "instagram").join(" ").includes("no caption"));
  assert.deepEqual(fallbacks(wire, "whatsapp"), []);
});

const CODE = `import { Bot, Channel, Choice, Reply } from "technas/bot";

const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM] });

bot.onMessage((message) => Reply.choices(\`\${message.channel} \${message.sender}\`, ...[0, 1, 2, 3, 4].map((i) => new Choice(\`c\${i}\`, \`Choix \${i}\`))));

export const handle = bot.handle;
`;

test("run plays it on Instagram and says what changes", async () => {
  const root = folder({ "bot.mjs": CODE });
  const env = { NO_COLOR: "1" };
  let r = await technas(["run", root, "--message", "menu", "--channel", "instagram", "--state", "{}"], { env });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("instagram instagram-1784") && r.out.includes("on instagram: Instagram has no list"), r.out);
  r = await technas(["run", root, "--message", "menu", "--state", "{}"], { env });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("whatsapp 22890000000") && !r.out.includes("has no list"), r.out);
  r = await technas(["run", root, "--message", "menu", "--channel", "messenger", "--state", "{}"], { env });
  assert.equal(r.code, 1, r.out + r.err);
  assert.ok((r.out + r.err).includes("Channel.MESSENGER") && (r.out + r.err).includes("does not receive messenger.message"), r.out + r.err);
  r = await technas(["run", root, "--message", "menu", "--channel", "call"]);
  assert.ok(r.code === 2 && r.err.includes("--channel call goes with --due or --callback"), r.err);
  r = await technas(["run", root, "--message", "menu", "--channel", "signal"]);
  assert.ok(r.code === 2 && r.err.includes("--channel is whatsapp (written, the default), instagram, messenger, telegram, technas_chat or call"), r.err);
  r = await technas(["run", root, "--tool", "etat", "--channel", "instagram"]);
  assert.ok(r.code === 2 && r.err.includes("--channel goes with --message, --due or --callback"), r.err);
  // --json stays what travels: the answer, with nothing added.
  r = await technas(["run", root, "--message", "menu", "--channel", "instagram", "--state", "{}", "--json"], { env });
  assert.ok(r.code === 0 && !r.out.includes("has no list"), r.out);
});

test("invoke plays the version in service on the channel asked, and says what changes too", async () => {
  const seen = [];
  const reply = (req) => {
    seen.push(req);
    return { status: 200, body: { ok: true, outcome: "ok", ms: 12, version: 3, logs: "", response: five().toWire() } };
  };
  const r = await technas(["invoke", "accueil", "--message", "menu", "--channel", "instagram"], { reply, env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  const sent = seen.find((req) => req.body?.event)?.body.event;
  assert.deepEqual([sent.type, sent.from], ["instagram.message", "instagram-17840000000000"]);
  assert.ok(r.out.includes("on instagram: Instagram has no list"), r.out);
});

test("the events to play by hand", async () => {
  const root = folder({ "bot.mjs": CODE });
  const event = messageEvent("menu", { channel: Channel.INSTAGRAM });
  assert.deepEqual([event.type, event.from], ["instagram.message", "instagram-17840000000000"]);
  assert.deepEqual(messageEvent("menu", { channel: "messenger", from: "messenger-9" }).from, "messenger-9");
  assert.deepEqual(messageEvent("menu"), { type: "whatsapp.message", text: "menu", from: "22890000000", name: "Test" });
  const played = await run(root, event, { remember: false });
  assert.ok(played.ok, JSON.stringify(played));
  assert.ok(played.response.actions[0].texte.startsWith("instagram instagram-1784"), played.response.actions[0].texte);
  await assert.rejects(() => run(root, messageEvent("menu", { channel: "messenger" }), { remember: false }),
    (error) => error instanceof TechnasError && error.message.includes("Channel.MESSENGER") && error.message.includes("Channel.MESSENGER"));
  assert.equal(dueEvent(null, { channel: "messenger" }).channel, "messenger");
  assert.equal(callbackEvent(null, { channel: "messenger" }).channel, "messenger");
  assert.equal(dueEvent(null, { channel: "instagram" }).channel, "instagram");
  assert.ok(!("call" in dueEvent(null, { channel: "instagram" })));
  assert.ok(!("channel" in dueEvent(null)) && !("channel" in dueEvent(null, { channel: "whatsapp" })));
  assert.throws(() => messageEvent("menu", { channel: "signal" }), (error) => error instanceof TechnasError && error.message === "channel is one of whatsapp, instagram, messenger, telegram, technas_chat");
  assert.throws(() => messageEvent("menu", { channel: "call" }), /channel is one of/);
  assert.throws(() => dueEvent(null, { channel: "signal" }), /"whatsapp", "instagram", "messenger", "telegram", "technas_chat" or "call"/);
});

test("a photo of Instagram reaches onMedia", async () => {
  const photo = join(tmp, "a.jpg");
  writeFileSync(photo, "jpeg");
  const bot = botOf();
  bot.onMedia((message) => Reply.text(`${message.media.kind} ${message.channel} ${message.sender}`));
  assert.deepEqual((await bot.testMedia(photo, { channel: Channel.INSTAGRAM })).reply.texts, [`${MediaKind.IMAGE} instagram instagram-17840000000000`]);
});

test("a person without a phone number is listed as they are among the hand-offs", async () => {
  const at = 1797000000;
  const handoffs = [{ number: "instagram-178", at, by: "bot", said: "Un humain svp", silent_s: 600, since: [] },
    { number: "22890000001", at, by: "bot", said: "Aide", silent_s: 600, since: [] }];
  const r = await technas(["handoffs"], { reply: () => ({ status: 200, body: { handoffs, team: true } }), env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("instagram-178") && !r.out.includes("+instagram-178") && r.out.includes("+22890000001"), r.out);
  assert.ok(r.out.includes("technas handback +22890000001") && !r.out.includes("handback +instagram"), r.out);
});

// ── 0.41.0: one sheet per channel, and Telegram ──────────────────────────────

test("the channel sheets are the file Technas reads", async () => {
  const { createHash } = await import("node:crypto");
  const { readFile } = await import("node:fs/promises");
  const raw = await readFile(new URL("../src/channel_sheets.json", import.meta.url));
  // The same bytes as technas-python (src/technas/channel_sheets.json): changing one is changing the three.
  assert.equal(createHash("sha256").update(raw).digest("hex"), "4d582544ca4917704892a5487244ca0340b7531de4a34c4760b751afcecea88c");
  assert.deepEqual(Object.keys(SHEETS), ["whatsapp", "instagram", "messenger", "telegram", "technas_chat"]);
  assert.ok(Object.isFrozen(SHEETS) && Object.isFrozen(SHEETS.telegram.texte));
});

test("a bot declares Telegram like the others", async () => {
  const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
  bot.onMessage((message) => Reply.text(`${message.channel} ${message.text}`));
  const result = await bot.testMessage("menu", { channel: Channel.TELEGRAM });
  assert.deepEqual([result.reply.texts, result.fallbacks], [["telegram menu"], []]);
  const other = new Bot("accueil");
  other.onMessage(() => Reply.text("ok"));
  await assert.rejects(() => other.testMessage("menu", { channel: Channel.TELEGRAM }), (error) => error.message.includes("Channel.TELEGRAM"));
  assert.ok(messageEvent("menu", { channel: "telegram" }).from.startsWith("telegram-"));
});

for (const [actions, plus, said] of [
  [[{ type: "texte", texte: "*gras* et _italique_" }], {}, []],
  [[{ type: "choix", texte: "Choisis", options: [1, 2, 3, 4, 5].map((n) => ({ id: `${n}`, titre: `${n}` })) }], {},
    ["Telegram has no list: the 5 choices are buttons under the message, one a line."]],
  [[{ type: "choix", texte: "x".repeat(700), options: [{ id: "a", titre: "A" }] }], {}, []],
  [[{ type: "texte", texte: "😀".repeat(2100) }], {},
    ["Telegram takes 4,096 characters a message: the text leaves in several messages, cut between paragraphs."]],
  [[{ type: "media", genre: "document", url: "https://x.example.com/a.docx", legende: "Le devis" }], {}, []],
  [[{ type: "media", genre: "image", url: "https://x.example.com/a.jpg", legende: "L".repeat(1100) }], {},
    ["Telegram takes 1,024 characters in a caption: a longer one is a message of its own, right after the file."]],
  [[{ type: "texte", texte: "ok" }], { citer: "m-1" }, []],
  [[{ type: "texte", texte: "ok" }], { suivre: "k" }, ["Telegram sends no status: bot.onStatus is not called for this reply."]]]) {
  test(`what Telegram replaces: ${actions[0].type} ${said.length}`, () => {
    assert.deepEqual(fallbacks({ actions, ...plus }, Channel.TELEGRAM), said);
  });
}

// ── 0.50.0: nothing is sold on Telegram ──────────────────────────────────────

const PAY_PAGE = "https://pay-api.technas.fr/checkout/0b1c-2d3e?lang=fr";
const seller = (reply) => {
  const bot = new Bot("seller", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
  bot.onMessage(() => reply);
  return bot;
};

for (const reply of [Reply.text(`Paie ici : ${PAY_PAGE}`), Reply.text("100 crédits").link("Régler", { button: "Payer", url: PAY_PAGE }),
  Reply.text("https://buy.stripe.com/x"), Reply.image("https://x.example.com/a.jpg", { caption: "paypal.me/awa" })]) {
  test(`a payment link is refused on Telegram only: ${JSON.stringify(reply.toWire().actions).slice(0, 60)}`, async () => {
    await assert.rejects(() => seller(reply).testMessage("acheter", { channel: Channel.TELEGRAM }),
      (error) => error instanceof BotError && error.message.includes("Telegram only allows its own Stars"));
    assert.ok((await seller(reply).testMessage("acheter")).reply);
  });
}

test("another link, and a price in a lesson, leave on Telegram", async () => {
  const reply = Reply.text("This shirt costs $20.").link("La leçon", { button: "Ouvrir", url: "https://technas.fr/lecon" });
  assert.equal((await seller(reply).testMessage("x", { channel: Channel.TELEGRAM })).reply.links.length, 1);
});

// ── 0.61.0: Technas Chat ─────────────────────────────────────────────────────

const CHAT_PERSON = "tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
const CHAT_ID = /^tc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function chatBot(seen = []) {
  const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  bot.onMessage((message) => { seen.push(message); return Reply.text(`${message.channel} ${message.text}`); });
  return bot;
}

test("a bot declares Technas Chat like the others", async () => {
  assert.deepEqual([Channel.TECHNAS_CHAT, EventType.TECHNAS_CHAT_MESSAGE], ["technas_chat", "technas_chat.message"]);
  const bot = chatBot();
  assert.deepEqual(bot.channels, [Channel.WHATSAPP, Channel.TECHNAS_CHAT]);
  assert.deepEqual(bot.manifest().evenements.slice(0, 2), ["whatsapp.message", "technas_chat.message"]);
  assert.ok(EVENTS.includes("technas_chat.message"));
  const result = await bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT });
  assert.deepEqual([result.reply.texts, result.fallbacks], [["technas_chat menu"], []]);
  const other = new Bot("accueil");
  other.onMessage(() => Reply.text("ok"));
  await assert.rejects(() => other.testMessage("menu", { channel: Channel.TECHNAS_CHAT }),
    (error) => error instanceof BotError && error.message.includes("does not answer on Technas Chat: declare it") && error.message.includes("Channel.TECHNAS_CHAT"));
});

test("a person of Technas Chat is their account, never a number", async () => {
  const event = messageEvent("menu", { channel: Channel.TECHNAS_CHAT });
  assert.ok(event.type === "technas_chat.message" && CHAT_ID.test(event.from), event.from);
  const seen = [];
  const bot = chatBot(seen);
  await bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT });
  await bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT, sender: CHAT_PERSON });
  assert.ok(CHAT_ID.test(seen[0].sender) && seen[1].sender === CHAT_PERSON, seen[0].sender);
  assert.deepEqual(seen.map((m) => [m.channel, m.country]), [["technas_chat", null], ["technas_chat", null]]);
  assert.deepEqual([Country.fromPhone(CHAT_PERSON), Country.fromPhone("tc-22890000-0000-4000-8000-000000000001")], [null, null]);
  assert.deepEqual([channelOfPerson(CHAT_PERSON), channelOfPerson("22890000000"), channelOfPerson("telegram-5550001234"), channelOfPerson("technas_chat-5550001234")],
    ["technas_chat", "whatsapp", "telegram", "whatsapp"]);
});

test("the hub gives the channel and no country on Technas Chat", async () => {
  // As Technas sends it: under technas_chat.message for a bot that declares the channel, under whatsapp.message otherwise.
  const seen = [];
  const bot = chatBot(seen);
  for (const type of ["technas_chat.message", "whatsapp.message"]) {
    const out = await bot.handle({ type, text: "menu", from: CHAT_PERSON, name: "Awa", channel: "technas_chat", country: null, state: {} });
    assert.equal(out.actions[0].texte, "technas_chat menu");
  }
  assert.deepEqual(seen.map((m) => [m.channel, m.sender, m.country]), [["technas_chat", CHAT_PERSON, null], ["technas_chat", CHAT_PERSON, null]]);
});

for (const [actions, plus, said] of [
  [[{ type: "texte", texte: "*gras* et _italique_" }], {}, []],
  [[{ type: "choix", texte: "Choisis", options: Array.from({ length: 12 }, (_, i) => ({ id: String(i), titre: String(i) })) }], {}, []],
  [[{ type: "texte", texte: "x".repeat(4100) }], {},
    ["Technas Chat takes 4,000 characters a message: the text leaves in several messages, cut between paragraphs."]],
  [[{ type: "media", genre: "document", url: "https://x.fr/a.docx", legende: "Le devis" }], {}, []],
  [[{ type: "media", genre: "image", url: "https://x.fr/a.jpg", legende: "L".repeat(1100) }], {},
    ["Technas Chat takes 1,000 characters in a caption: a longer one is a message of its own, right after the file."]],
  [[{ type: "media", genre: "sticker", url: "https://x.fr/bravo.webp" }], {},
    ["Technas Chat has no sticker of your own: the file leaves as an image, or as its address when Technas Chat does not take it."]],
  [[{ type: "texte", texte: "ok" }], { citer: "m-1" }, []],
  [[{ type: "texte", texte: "ok" }], { suivre: "k" }, ["Technas Chat sends no status: bot.onStatus is not called for this reply."]]]) {
  test(`what Technas Chat replaces: ${actions[0].type} ${actions[0].genre ?? ""} ${JSON.stringify(plus)} ${said.length}`, () => {
    assert.deepEqual(fallbacks({ actions, ...plus }, Channel.TECHNAS_CHAT), said);
  });
}

test("Technas Chat has no window, no status and no calls", () => {
  const sheet = SHEETS.technas_chat;
  assert.deepEqual([sheet.fenetre_h, sheet.accuses, sheet.appels, sheet.personne], [null, false, false, "compte"]);
  const bot = new Bot("suivi", { channels: [Channel.TECHNAS_CHAT] });
  bot.onMessage(() => Reply.text("ok"));
  bot.onStatus(() => {});
  assert.throws(() => bot.manifest(), /Messenger, Telegram and Technas Chat send no status/);
});

test("nothing is sold in Stars on Technas Chat, and a reminder is played there", () => {
  assert.deepEqual(choose(new Product("exam", "Exam", { kind: Kind.DIGITAL, stars: 77 }), "technas_chat", "open"),
    { method: null, reason: RefusalReason.DIGITAL_NOT_ALLOWED });
  assert.equal(new SalesView({ user: { phone: CHAT_PERSON } }, null, null).channel, "technas_chat");
  assert.equal(dueEvent(null, { channel: Channel.TECHNAS_CHAT }).channel, "technas_chat");
  assert.equal(callbackEvent(null, { channel: Channel.TECHNAS_CHAT }).channel, "technas_chat");
});

test("the command line plays a message on Technas Chat", async () => {
  const root = folder({ "bot.mjs": `import { Bot, Channel, Reply } from "technas/bot";
const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
bot.onMessage((message) => Reply.text(\`\${message.channel} \${message.sender.slice(0, 3)} \${message.country}\`));
export const handle = bot.handle;
` });
  const r = await technas(["run", root, "--message", "menu", "--channel", "technas_chat", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("technas_chat tc- null"), r.out);
});
