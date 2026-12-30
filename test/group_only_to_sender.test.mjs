// 0.79.0: in a group of Technas Chat, a message shown to the person who wrote and to nobody else (`reply.onlyToSender`,
// `Audience.SENDER`, `message.group.canShowToSender`). Where Technas cannot show it, it leaves in private: never to the
// group. No test here reaches a network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Audience, Bot, Channel, GroupChat, Handle, Reply, Update } from "../src/bot.mjs";

const GROUP_ID = "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c";
const NOTICE = "Awa, ta note t'attend en privé.";
const mark = () => Reply.text("14 sur 20.").onlyToSender({ notice: NOTICE }).text("Question suivante !");

async function turnOf(canShowToSender) {
  const bot = new Bot("examen", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  bot.groupChats();
  bot.onMessage(mark);
  return bot.testMessage("@examen", { channel: Channel.TECHNAS_CHAT, group: new GroupChat({ id: GROUP_ID, name: "Classe B1", size: 12, canShowToSender }) });
}

test("what was written before it is for the person, the rest for the group", async () => {
  const turn = await turnOf(true);
  assert.deepEqual(turn.wire.actions, [{ type: "texte", texte: "14 sur 20.", audience: "auteur" }, { type: "texte", texte: "Question suivante !" }]);
  assert.equal(turn.wire.avis_prive, NOTICE);
  assert.deepEqual(turn.reply.audiences, [Audience.SENDER, Audience.GROUP]);
  assert.deepEqual([turn.reply.toSender.actions.length, turn.reply.group.actions.length, turn.reply.private.actions.length], [1, 1, 0]);
  assert.equal(turn.reply.toSender.actions[0].text, "14 sur 20.");
});

test("Technas says it cannot, and decides itself", async () => {
  assert.equal((await turnOf(false)).wire.actions[0].audience, "auteur");
});

test("a Technas that does not know it receives a private part, never one for the group", async () => {
  const turn = await turnOf(null);
  assert.equal(turn.wire.actions[0].audience, "prive");
  assert.equal(turn.wire.avis_prive, NOTICE);
});

test("outside a group the same code answers as before", async () => {
  const bot = new Bot("examen", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  bot.onMessage(mark);
  for (const channel of [Channel.WHATSAPP, Channel.TECHNAS_CHAT]) {
    const { wire } = await bot.testMessage("note", { channel });
    assert.ok(wire.actions.every((action) => !("audience" in action)));
    assert.ok(!("avis_prive" in wire));
  }
});

test("a part already private stays private", () => {
  const reply = Reply.text("Attestation").privately().text("Bravo Awa").onlyToSender().text("Suivant");
  assert.deepEqual(reply.audiences, [Audience.PRIVATE, Audience.SENDER, Audience.GROUP]);
});

test("the group says whether it can be shown", () => {
  for (const [said, read] of [[true, true], [false, false], [undefined, null], ["yes", null]]) {
    const group = GroupChat.fromEvent({ id: GROUP_ID, name: "Classe B1", size: 12, addressed: "mention", can_show_to_sender: said });
    assert.equal(group.canShowToSender, read);
    assert.equal(GroupChat.fromEvent(group.toWire()).canShowToSender, read);
  }
});

test("what is refused says what to write", () => {
  assert.throws(() => Reply.handoff("Un conseiller arrive.").onlyToSender(), /hand-off/);
  assert.throws(() => Reply.text("x").keep(new Handle("a")).onlyToSender(), /cannot be replaced/);
  assert.throws(() => Reply.text("x").onlyToSender().keep(new Handle("a")), /cannot be replaced/);
  assert.throws(() => Reply.text("x").onlyToSender({ to: "tc-1" }), /Nobody else can be named/);
  assert.throws(() => Reply.text("x").onlyToSender({ notice: " " }), /1 to 200/);
  assert.throws(() => new Update(new Handle("a"), Reply.text("x").onlyToSender()), /ONE text or ONE question/);
  assert.throws(() => new GroupChat({ canShowToSender: "yes" }), /true or false/);
});
