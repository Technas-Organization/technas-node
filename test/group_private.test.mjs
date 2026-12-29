// 0.75.0: what a bot does in a group of Technas Chat beyond answering there. A part of a reply sent in private to the
// person who wrote (`reply.privately`), the group closed and opened (`Reply.closeGroup`, `Reply.openGroup`), a silent
// button (`{ silent: true }`), a message replaced (`Handle`, `reply.keep`, `ctx.update`, `ctx.canUpdate`), who wrote
// (`message.group.senderIsAdmin`, `.canReachPrivately`) and the limit of a group. The wire is the contract of the hub:
// each key is compared exactly. No test here reaches a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Audience, Bot, BotError, Channel, GroupChat, Handle, MAX_HANDLE, MAX_NOTICE, MAX_UPDATES, Message, Reply, ReplyError, Schedule, TimeOfDay, Timezone,
  Update } from "../src/bot.mjs";
import { VERSION, createTechnasFunctions } from "../src/functions.js";
import { Limit } from "../src/limits.js";
import { technas } from "./helpers.mjs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const GROUP_ID = "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c";
const PERSON = "tc-00000000-0000-4000-8000-017840000000";
const QUESTION = new Handle("question-3");
const IMAGE = "https://exemple.com/attestation.png";

/** @param {(message: Message, ctx: import("../src/bot.mjs").Context) => unknown} answer */
function build(answer, { channels = [Channel.WHATSAPP, Channel.TELEGRAM, Channel.TECHNAS_CHAT] } = {}) {
  const bot = new Bot("defi", { channels });
  bot.groupChats();
  bot.onMessage(answer);
  return bot;
}
const group = (fields = {}) => new GroupChat({ id: GROUP_ID, name: "Classe B1", size: 12, ...fields });
const inGroup = (bot, fields = {}, text = "@defi") => bot.testMessage(text, { channel: Channel.TECHNAS_CHAT, sender: PERSON, group: group(fields) });

async function refused(play, kind, ...words) {
  let error = null;
  try {
    await play();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof kind, `nothing was refused (${words[0]}): ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} missing in: ${error.message}`);
  return error;
}

// ── Who wrote ────────────────────────────────────────────────────────────────────────────────────

test("the group says whether the author is an admin and can be reached in private, false when Technas says nothing", () => {
  const said = GroupChat.fromEvent({ id: GROUP_ID, name: "B1", size: 3, addressed: "choice", sender_is_admin: true, can_reach_privately: true });
  assert.deepEqual([said.senderIsAdmin, said.canReachPrivately], [true, true]);
  for (const raw of [{}, { sender_is_admin: "true", can_reach_privately: 1 }, { sender_is_admin: null, can_reach_privately: "yes" }]) {
    const older = GroupChat.fromEvent({ id: GROUP_ID, size: 3, ...raw });
    assert.deepEqual([older.senderIsAdmin, older.canReachPrivately], [false, false], JSON.stringify(raw));
  }
});

test("a GroupChat of a try carries them on the wire, and refuses what is not true or false", async () => {
  assert.deepEqual(group({ senderIsAdmin: true, canReachPrivately: true }).toWire(),
    { id: GROUP_ID, name: "Classe B1", size: 12, addressed: "mention", sender_is_admin: true, can_reach_privately: true });
  assert.deepEqual([new GroupChat().senderIsAdmin, new GroupChat().canReachPrivately], [false, false]);
  await refused(() => group({ senderIsAdmin: "oui" }), BotError, "senderIsAdmin", "true or false");
  await refused(() => group({ canReachPrivately: 1 }), BotError, "canReachPrivately", "true or false");
  const bot = build((message) => Reply.text(`${message.group.senderIsAdmin}|${message.group.canReachPrivately}`));
  assert.deepEqual((await inGroup(bot, { senderIsAdmin: true })).reply.texts, ["true|false"]);
});

// ── In private, to the person who wrote ──────────────────────────────────────────────────────────

test("in a group a private reply carries audience: prive on each action and the notice at the root", async () => {
  const bot = build(() => Reply.image(IMAGE, { caption: "Ton attestation B1." }).text("Bravo.").privately({ notice: "  Awa, je te l'ai envoyée en privé. " }));
  const turn = await inGroup(bot);
  assert.deepEqual(turn.wire, { actions: [{ type: "media", genre: "image", url: IMAGE, legende: "Ton attestation B1.", audience: "prive" },
    { type: "texte", texte: "Bravo.", audience: "prive" }], avis_prive: "Awa, je te l'ai envoyée en privé." });
  assert.deepEqual([Audience.GROUP, Audience.PRIVATE], ["groupe", "prive"]);
});

test("without a notice none is written: Technas writes its own", async () => {
  const turn = await inGroup(build(() => Reply.text("Ton score : 14.").privately()));
  assert.deepEqual(turn.wire, { actions: [{ type: "texte", texte: "Ton score : 14.", audience: "prive" }] });
  assert.equal(turn.reply.notice, null);
});

test("privately() outside a group changes nothing: no audience, no notice, on any channel", async () => {
  const bot = build(() => Reply.text("Ton score : 14.").privately({ notice: "En privé." }).choices("Encore ?", { oui: "Oui" }, { silent: true }));
  const plain = { actions: [{ type: "texte", texte: "Ton score : 14." }, { type: "choix", texte: "Encore ?", options: [{ id: "oui", titre: "Oui" }] }] };
  for (const channel of [Channel.WHATSAPP, Channel.TELEGRAM, Channel.TECHNAS_CHAT]) {
    const turn = await bot.testMessage("score", { channel });
    assert.deepEqual(turn.wire, plain, channel);
    assert.ok(!JSON.stringify(turn.wire).includes("audience") && !JSON.stringify(turn.wire).includes("avis_prive"), channel);
  }
  // In service too, whatever the event: a group is what Technas says, never what the reply says.
  assert.deepEqual(await bot.handle({ type: "whatsapp.message", text: "score", from: "22890000000" }, {}), plain);
  assert.deepEqual(Reply.text("x").privately({ notice: "n" }).toWire(), { actions: [{ type: "texte", texte: "x" }] });
});

test("one turn says one thing to the group and another in private, and a try gives them apart", async () => {
  const bot = build(() => Reply.text("Tes erreurs : 3, 7.").privately({ notice: "Chacun a reçu son détail." }).text("Le podium : Awa, Kofi."));
  const turn = await inGroup(bot);
  assert.deepEqual(turn.wire.actions, [{ type: "texte", texte: "Tes erreurs : 3, 7.", audience: "prive" }, { type: "texte", texte: "Le podium : Awa, Kofi." }]);
  assert.deepEqual([turn.reply.private.texts, turn.reply.group.texts], [["Tes erreurs : 3, 7."], ["Le podium : Awa, Kofi."]]);
  assert.deepEqual(turn.reply.actions.map((action) => action.audience), [Audience.PRIVATE, Audience.GROUP]);
  assert.deepEqual(turn.reply.audiences, [Audience.PRIVATE, Audience.GROUP]);
  assert.deepEqual(Reply.text("a").image(IMAGE).audiences, [Audience.GROUP, Audience.GROUP]);
  assert.ok(turn.reply.private instanceof Reply && turn.reply.group instanceof Reply);
  assert.deepEqual([Reply.text("a").private.texts, Reply.text("a").group.texts, Reply.text("a").privately().group.texts], [[], ["a"], []]);
});

test("no method names who receives a private reply: only where, never who", async () => {
  const base = Reply.text("Ton score.");
  for (const wrong of [{ to: PERSON }, { notice: "n", to: PERSON }, { person: PERSON }, { sender: "22890000000" }, { group: GROUP_ID }, { audience: Audience.PRIVATE }, PERSON, [PERSON], 12]) {
    await refused(() => base.privately(wrong), ReplyError, "Nobody else can be named");
  }
  await refused(() => base.privately({ notice: "n" }, PERSON), ReplyError, "Nobody else can be named");
  // Nothing on a Reply takes a person: what it says of a recipient is where (the group or private), and no more.
  for (const name of ["to", "sendTo", "privatelyTo", "recipient", "for"]) assert.equal(name in base, false, name);
  const turn = await inGroup(build(() => base.privately({ notice: "En privé." })));
  const wire = JSON.stringify(turn.wire);
  for (const never of [PERSON, GROUP_ID, "personne", "destinataire", '"a":', "from", "sender"]) assert.ok(!wire.includes(never), never);
  assert.deepEqual(Object.keys(turn.wire).sort(), ["actions", "avis_prive"]);
  assert.deepEqual([...new Set(turn.wire.actions.flatMap((action) => Object.keys(action)))].sort(), ["audience", "texte", "type"]);
});

test("privately is refused twice, on nothing, on a hand-off, and with a notice that is not a short sentence", async () => {
  await refused(() => Reply.text("a").privately().text("b").privately(), ReplyError, "once");
  await refused(() => Reply.closeGroup().privately(), ReplyError, "nothing to send in private");
  await refused(() => Reply.handoff("Un conseiller arrive.").privately(), ReplyError, "never private");
  for (const wrong of ["", "   ", "x".repeat(MAX_NOTICE + 1), 12, ["n"]]) await refused(() => Reply.text("a").privately({ notice: wrong }), ReplyError, "notice");
  assert.equal(Reply.text("a").privately({ notice: "x".repeat(MAX_NOTICE) }).notice.length, 200);
});

// ── The group closed and opened ──────────────────────────────────────────────────────────────────

test("closing the group is one action of the wire, before what is posted; opening it, after", async () => {
  const closing = await inGroup(build(() => Reply.text("L'examen commence.").closeGroup()), { senderIsAdmin: true });
  assert.deepEqual(closing.wire, { actions: [{ type: "groupe", ecriture: "fermee" }, { type: "texte", texte: "L'examen commence." }] });
  const opening = await inGroup(build(() => Reply.openGroup().text("C'est fini.").choices("Encore ?", { oui: "Oui" })), { senderIsAdmin: true });
  assert.deepEqual(opening.wire, { actions: [{ type: "texte", texte: "C'est fini." }, { type: "choix", texte: "Encore ?", options: [{ id: "oui", titre: "Oui" }] },
    { type: "groupe", ecriture: "ouverte" }] });
  assert.deepEqual((await inGroup(build(() => Reply.closeGroup()), { senderIsAdmin: true })).wire, { actions: [{ type: "groupe", ecriture: "fermee" }] });
  assert.deepEqual([closing.reply.closesGroup, closing.reply.opensGroup, opening.reply.closesGroup, opening.reply.opensGroup], [true, false, false, true]);
  assert.deepEqual(Reply.openGroup().text("x").closesGroup, false);
});

test("outside a group, and in a turn whose author is not an admin, closing it is ignored and the reply leaves as written", async () => {
  const bot = build(() => Reply.closeGroup().text("L'examen commence."));
  const plain = { actions: [{ type: "texte", texte: "L'examen commence." }] };
  for (const channel of [Channel.WHATSAPP, Channel.TELEGRAM, Channel.TECHNAS_CHAT]) assert.deepEqual((await bot.testMessage("go", { channel })).wire, plain, channel);
  assert.deepEqual((await inGroup(bot, { senderIsAdmin: false })).wire, plain);
  // Alone, where it may not: no message is sent, and nothing fails.
  const alone = build(() => Reply.openGroup());
  assert.deepEqual((await alone.testMessage("go")).wire, { actions: [] });
  assert.deepEqual((await inGroup(alone)).wire, { actions: [] });
  assert.deepEqual(Reply.closeGroup().toWire(), { actions: [] });
});

test("a reply closes or opens once, takes nothing, and counts as an action", async () => {
  await refused(() => Reply.closeGroup().text("a").openGroup(), ReplyError, "once");
  await refused(() => Reply.closeGroup(true), ReplyError, "takes nothing");
  await refused(() => Reply.text("a").openGroup(GROUP_ID), ReplyError, "takes nothing");
  await refused(() => Reply.closeGroup().link("Le site", { button: "Ouvrir", url: "https://exemple.com" }).toWire(), ReplyError, "at least one text");
  const four = Reply.closeGroup().text("1").text("2").text("3").text("4");
  await refused(() => four.text("5"), ReplyError, "closing or opening the group is one of them");
  await refused(() => Reply.text("1").text("2").text("3").text("4").text("5").closeGroup(), ReplyError, "closing or opening the group is one of them");
});

// ── A silent button ──────────────────────────────────────────────────────────────────────────────

test("a silent question says silencieux in a group, and is an ordinary question anywhere else", async () => {
  const bot = build(() => Reply.choices("Question 1 ?", { a: "A", b: "B" }, { silent: true }));
  const choix = { type: "choix", texte: "Question 1 ?", options: [{ id: "a", titre: "A" }, { id: "b", titre: "B" }] };
  const turn = await inGroup(bot);
  assert.deepEqual(turn.wire, { actions: [{ ...choix, silencieux: true }] });
  assert.equal(turn.reply.silent, true);
  assert.deepEqual((await bot.testMessage("go")).wire, { actions: [choix] });
  assert.deepEqual((await bot.testMessage("go", { channel: Channel.TECHNAS_CHAT })).wire, { actions: [choix] });
  assert.equal(Reply.choices("Q ?", { a: "A" }).silent, false);
  assert.ok(!JSON.stringify((await inGroup(build(() => Reply.choices("Q ?", { a: "A" }, { silent: false })))).wire).includes("silencieux"));
});

test("silent is a flag of the question: true or false, never with freeText, and a choice may still be called silent", async () => {
  await refused(() => Reply.choices("Q ?", { a: "A" }, { silent: true, freeText: true }), ReplyError, "do not go together");
  await refused(() => Reply.choices("Q ?", { a: "A" }, { silent: true }, { silent: true }), ReplyError, "given once");
  await refused(() => Reply.choices("Q ?", { a: "A" }, { freeText: true, silent: "oui" }), ReplyError, "given once");
  const named = Reply.choices("Le mode ?", { silent: "Silencieux", loud: "Sonore" });
  assert.deepEqual([named.options.map((choice) => choice.id), named.silent], [["silent", "loud"], false]);
});

// ── A message replaced ───────────────────────────────────────────────────────────────────────────

test("a handle is a short name in lowercase, and nothing else", async () => {
  for (const fine of ["q", "question-3", "3", "a_b-c", "x".repeat(MAX_HANDLE)]) assert.equal(new Handle(fine).name, fine);
  assert.equal(MAX_HANDLE, 40);
  for (const wrong of ["", "Question-3", "-q", "_q", "q 3", "q.3", "é", "x".repeat(MAX_HANDLE + 1), 3, null, undefined, { name: "q" }, "$wamid.1", "question-3\n"]) {
    await refused(() => new Handle(wrong), BotError, "new Handle");
  }
  assert.ok(Object.isFrozen(QUESTION));
  assert.equal(String(QUESTION), "question-3");
});

test("keep writes the handle at the root where a message can be replaced, and nothing where it cannot", async () => {
  const bot = build(() => Reply.choices("Question 3 ?", { a: "A" }, { silent: true }).keep(QUESTION));
  const turn = await inGroup(bot);
  assert.deepEqual(turn.wire, { actions: [{ type: "choix", texte: "Question 3 ?", options: [{ id: "a", titre: "A" }], silencieux: true }], poignee: "question-3" });
  assert.equal(turn.reply.kept, QUESTION);
  assert.equal((await bot.testMessage("go", { channel: Channel.TECHNAS_CHAT })).wire.poignee, "question-3");      // a private conversation of Technas Chat
  for (const channel of [Channel.WHATSAPP, Channel.TELEGRAM]) assert.ok(!("poignee" in (await bot.testMessage("go", { channel })).wire), channel);
  // In service: only when Technas says it can.
  const event = { type: "technas_chat.message", channel: "technas_chat", text: "go", from: PERSON };
  assert.ok(!("poignee" in await bot.handle(event, {})));
  assert.equal((await bot.handle({ ...event, can_update: true }, {})).poignee, "question-3");
  assert.ok(!("poignee" in await bot.handle({ ...event, can_update: "true" }, {})));
});

test("keep takes a Handle, once", async () => {
  for (const wrong of ["question-3", undefined, null, { name: "question-3" }]) await refused(() => Reply.text("a").keep(wrong), ReplyError, "takes a Handle");
  await refused(() => Reply.text("a").keep(QUESTION).keep(new Handle("other")), ReplyError, "ONE handle");
  assert.equal(Reply.text("a").kept, null);
});

test("ctx.update replaces a kept message: modifier at the root, alone when the handler returns nothing", async () => {
  const bot = build((message, ctx) => {
    assert.equal(ctx.canUpdate, true);
    ctx.state.answered = (ctx.state.answered ?? 0) + 1;
    ctx.update(QUESTION, Reply.choices(`Question 3 (${ctx.state.answered} sur 8)`, { a: "A" }, { silent: true }));
    ctx.update(new Handle("ranking"), "Awa mène.");
    if (message.text === "dis") return Reply.text("Noté.");
    return undefined;
  });
  const silentTap = await inGroup(bot);
  assert.deepEqual(silentTap.wire, { actions: [], modifier: [
    { poignee: "question-3", actions: [{ type: "choix", texte: "Question 3 (1 sur 8)", options: [{ id: "a", titre: "A" }], silencieux: true }] },
    { poignee: "ranking", actions: [{ type: "texte", texte: "Awa mène." }] }] });
  assert.deepEqual([silentTap.reply.texts, silentTap.state], [[], { answered: 1 }]);
  assert.ok(silentTap.updates.every((one) => one instanceof Update) && Object.isFrozen(silentTap.updates));
  assert.deepEqual(silentTap.updates.map((one) => [one.handle.name, one.reply.texts[0]]), [["question-3", "Question 3 (1 sur 8)"], ["ranking", "Awa mène."]]);
  assert.deepEqual(new Update(QUESTION, "Figée.").toWire(), { poignee: "question-3", actions: [{ type: "texte", texte: "Figée." }] });
  const said = await inGroup(bot, {}, "dis");
  assert.deepEqual([said.wire.actions, said.wire.modifier.length], [[{ type: "texte", texte: "Noté." }], 2]);
  // In a private conversation of Technas Chat a message is replaced too, and no button is silent there.
  const alone = await bot.testMessage("x", { channel: Channel.TECHNAS_CHAT });
  assert.deepEqual(alone.wire.modifier[0].actions, [{ type: "choix", texte: "Question 3 (1 sur 8)", options: [{ id: "a", titre: "A" }] }]);
});

test("ctx.update is refused in a try on a channel that cannot replace a message, with a sentence that says what to do", async () => {
  const bot = build((message, ctx) => {
    ctx.update(QUESTION, "6 sur 8 ont répondu.");
    return Reply.text("ok");
  });
  for (const [channel, name] of [[Channel.WHATSAPP, "WhatsApp"], [Channel.TELEGRAM, "Telegram"]]) {
    const error = await refused(() => bot.testMessage("x", { channel }), BotError, `on ${name}`, "ctx.canUpdate is false", "if (ctx.canUpdate) ctx.update(handle, reply)");
    assert.equal(error.code, "invalid_update");
  }
});

test("in service ctx.update on such a channel sends nothing, says so once in the journal, and the turn goes on", async () => {
  const lines = [];
  const bot = build((message, ctx) => {
    assert.equal(ctx.canUpdate, false);
    ctx.update(QUESTION, "6 sur 8 ont répondu.");
    ctx.update(new Handle("ranking"), "Awa mène.");
    return Reply.text("6 sur 8 ont répondu.");
  });
  for (const event of [{ type: "whatsapp.message", text: "x", from: "22890000000" }, { type: "telegram.message", channel: "telegram", text: "x", from: "telegram-1784000000" },
    { type: "technas_chat.message", channel: "technas_chat", text: "x", from: PERSON }, { type: "whatsapp.message", text: "x", from: "22890000000", can_update: 1 }]) {
    lines.length = 0;
    assert.deepEqual(await bot.handle(event, { log: (...said) => lines.push(said.join(" ")) }), { actions: [{ type: "texte", texte: "6 sur 8 ont répondu." }] }, event.type);
    assert.deepEqual([lines.length, lines[0].includes("modification_impossible")], [1, true], event.type);
  }
});

test("ctx.update takes a Handle and ONE text or question, five messages at most", async () => {
  const play = (use) => inGroup(build((message, ctx) => { use(ctx); return Reply.text("ok"); }));
  for (const wrong of ["question-3", null, undefined, { name: "question-3" }]) await refused(() => play((ctx) => ctx.update(wrong, "x")), BotError, "the Handle given to reply.keep");
  await refused(() => play((ctx) => ctx.update(QUESTION, "x", PERSON)), BotError, "nothing else");
  for (const wrong of [Reply.text("a").text("b"), Reply.image(IMAGE), Reply.handoff("x"), Reply.text("a").privately(), Reply.closeGroup().text("a"),
    Reply.text("a").keep(QUESTION), Reply.text("a").quote("wamid.1"), 12, null, undefined, { text: "a" }]) {
    await refused(() => play((ctx) => ctx.update(QUESTION, wrong)), ReplyError, "ONE text or ONE question");
  }
  const many = (count) => play((ctx) => { for (let i = 0; i < count; i += 1) ctx.update(new Handle(`q-${i}`), "x"); });
  assert.equal((await many(MAX_UPDATES)).wire.modifier.length, 5);
  await refused(() => many(MAX_UPDATES + 1), BotError, "5 messages at most");
});

test("a reminder replaces a message too (the question freezes when its time is over), where Technas says it can", async () => {
  const bot = new Bot("rappel", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  bot.onMessage(() => Reply.text("ok"));
  bot.onDue((due, ctx) => {
    if (ctx.canUpdate) ctx.update(QUESTION, "Question 3 : terminée.");
  });
  const due = { type: "task.due", data: null, from: PERSON };
  assert.deepEqual(await bot.handle({ ...due, channel: "technas_chat", can_update: true }, {}),
    { actions: [], modifier: [{ poignee: "question-3", actions: [{ type: "texte", texte: "Question 3 : terminée." }] }] });
  assert.deepEqual(await bot.handle({ ...due, channel: "whatsapp" }, {}), { actions: [] });
  assert.equal((await bot.testDue(null, { channel: Channel.TECHNAS_CHAT })).reply, null);
});

test("ctx.update where nobody is answered: false, refused in a try, ignored in service", async () => {
  const lines = [];
  const bot = new Bot("matin", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  bot.onMessage(() => Reply.text("ok"));
  bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: "morning" }, (run, ctx) => {
    assert.equal(ctx.canUpdate, false);
    ctx.update(QUESTION, "x");
  });
  await refused(() => bot.testSchedule("morning"), BotError, "not here");
  await bot.handle({ type: "schedule.run", schedule: "morning", run: "morning-1797310800", scheduled: 1797310800, cron: "0 8 * * *" }, { log: (...said) => lines.push(said.join(" ")) });
  assert.ok(lines.length === 1 && lines[0].includes("not here"), lines.join("|"));
});

test("a handler that returns nothing without replacing anything is still refused", async () => {
  await refused(() => inGroup(build(() => undefined)), ReplyError, "return a Reply");
});

// ── What Technas checks on this machine before a deploy ──────────────────────────────────────────

test("the limit of a group has its constant", () => {
  assert.equal(Limit.GROUP_TURNS_PER_HOUR, "group_turns_per_hour");
});

test("technas run accepts what a group reads, and says what is wrong in it", async () => {
  const { createHash } = await import("node:crypto");
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const tmp = mkdtempSync(join(tmpdir(), "technas-lot2-"));
  test.after(() => rmSync(tmp, { recursive: true, force: true }));
  const play = async (answer) => {
    const root = join(tmp, createHash("sha1").update(JSON.stringify(answer)).digest("hex").slice(0, 12));
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "bot.mjs"), `export const handle = () => (${JSON.stringify(answer)});\n`);
    writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "defi", runtime: "node", entree: "bot.mjs", evenements: ["technas_chat.message", "technas_chat.groups"] }));
    return technas(["run", root, "--message", "go", "--channel", "technas_chat", "--json"]);
  };
  const texte = { type: "texte", texte: "ok" };
  for (const fine of [
    { actions: [{ type: "groupe", ecriture: "fermee" }, { ...texte, audience: "prive" }, { type: "choix", texte: "Q ?", options: [{ id: "a", titre: "A" }], silencieux: true }], avis_prive: "En privé.", poignee: "question-3" },
    { actions: [{ type: "choix", texte: "Q ?", options: [{ id: "a", titre: "A" }] }, { type: "groupe", ecriture: "ouverte" }] },
    { actions: [{ type: "groupe", ecriture: "fermee" }] },
    { actions: [], modifier: [{ poignee: "question-3", actions: [texte] }] }]) {
    const ran = await play(fine);
    assert.deepEqual([ran.code, ran.err], [0, ""], JSON.stringify(fine));
  }
  for (const [wrong, said] of [
    [{ actions: [{ ...texte, audience: "groupe" }] }, "audience"],
    [{ actions: [{ ...texte, audience: PERSON }] }, "audience"],
    [{ actions: [texte, { type: "groupe", ecriture: "close" }] }, "ecriture"],
    [{ actions: [texte], avis_prive: "x".repeat(201) }, "avis_prive"],
    [{ actions: [texte], poignee: "Question 3" }, "poignee"],
    [{ actions: [] }, "actions"],
    [{ actions: [], modifier: [] }, "actions"],
    [{ actions: [texte], modifier: [{ poignee: "q", actions: [texte, texte] }] }, "modifier"],
    [{ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "a", titre: "A" }] }, texte] }, "choix"],
    [{ actions: [texte], modifier: [{ poignee: "q", actions: [{ type: "media", genre: "image", url: IMAGE }] }] }, "modifier"],
    [{ actions: [texte], modifier: [{ poignee: "q", salle: "!room", actions: [texte] }] }, "modifier"],
    [{ actions: [{ type: "choix", texte: "Q ?", options: [{ id: "a", titre: "A" }], silencieux: "oui" }] }, "silencieux"]]) {
    const ran = await play(wrong);
    assert.ok(ran.code !== 0 && (ran.err + ran.out).includes(said), `${JSON.stringify(wrong)}: ${ran.code} ${ran.err} ${ran.out}`);
  }
});

// ── A tester of Technas Chat ─────────────────────────────────────────────────────────────────────

test("a person of Technas Chat joins the internal test by their account, as a phone number does", async () => {
  const seen = [];
  const functions = createTechnasFunctions({ secret: "tps_test_pk_x.whsec_y", fetch: async (url, init) => {
    seen.push([new URL(url).pathname, JSON.parse(init.body)]);
    return new Response(JSON.stringify({ internal: {}, external: {} }), { status: 200, headers: { "content-type": "application/json" } });
  } });
  await functions.addTesters("defi", [PERSON, "+228 90 00 00 01"]);
  await functions.addTesters("defi", PERSON);
  assert.deepEqual(seen, [["/v1/functions/defi/tracks/internal/testers", { numbers: [PERSON, "+228 90 00 00 01"] }], ["/v1/functions/defi/tracks/internal/testers", { numbers: [PERSON] }]]);
  for (const wrong of ["tc-123", `${PERSON}0`, PERSON.toUpperCase(), GROUP_ID, `x${PERSON}`, "instagram-17841400000000000"]) {
    let error = null;
    try { await functions.addTesters("defi", [wrong]); } catch (caught) { error = caught; }
    assert.ok(error && error.code === "invalid_request" && !error.message.includes(wrong) && error.message.includes("tc- then a UUID"), wrong);
  }
  assert.equal(seen.length, 2);
});

// ── The version and what is written about it ─────────────────────────────────────────────────────

test("the version, the changelog and the documents tell what a bot does in a group", () => {
  assert.deepEqual([VERSION, JSON.parse(read("package.json")).version], ["0.75.0", "0.75.0"]);
  const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.75.0\n"));
  assert.ok(top, "## 0.75.0 is missing");
  const names = ["senderIsAdmin", "canReachPrivately", "privately({ notice", "Audience.GROUP", "Audience.PRIVATE", "turn.reply.private", "turn.reply.group",
    "Reply.closeGroup()", "Reply.openGroup()", "{ silent: true }", "new Handle(", ".keep(", "ctx.update(", "ctx.canUpdate", "Limit.GROUP_TURNS_PER_HOUR"];
  for (const said of [...names, "tc-"]) assert.ok(top.includes(said), said);
  assert.ok(!top.includes("—"));
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    for (const said of [...names, "(0.75.0)"]) assert.ok(read(name).includes(said), `${name}: ${said}`);
  }
});
