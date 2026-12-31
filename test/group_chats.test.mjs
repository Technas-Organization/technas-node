// 0.73.0: a hosted bot answers in the GROUPS of Technas Chat. `bot.groupChats()` declares it (off by default),
// Technas then hands over only what is written TO the bot in a group, and `message.group` (a `GroupChat`) says where
// and how (`Addressed`). No test here reaches a network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Addressed, Bot, BotError, Channel, GroupChat, MAX_GROUP_NAME, MIN_GROUP_SIZE, Message, Reply } from "../src/bot.mjs";
import { EventType, GROUPS_EVENT, VERSION } from "../src/functions.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-groups-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
let count = 0;
function folder(events) {
  const root = join(tmp, `bot_${++count}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "bot.mjs"), "export const handle = () => ({ actions: [] });\n");
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "defi", runtime: "node", entree: "bot.mjs", evenements: events }));
  return root;
}
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const GROUP_ID = "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c";
const PERSON = "tc-00000000-0000-4000-8000-017840000000";

function build({ groups = true, channels = [Channel.WHATSAPP, Channel.TECHNAS_CHAT] } = {}) {
  const bot = new Bot("defi", { channels });
  if (groups) bot.groupChats();
  bot.onMessage((message, ctx) => {
    const group = message.group;
    if (group === null) return Reply.text("prive");
    ctx.state.tours = (ctx.state.tours ?? 0) + 1;
    return Reply.text(`${group.id}|${group.name}|${group.size}|${group.addressed}|${message.sender}|${ctx.state.tours}`);
  });
  return bot;
}

async function refused(play, ...words) {
  let error = null;
  try {
    await play();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof BotError, `nothing was refused (${words[0]})`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} missing in: ${error.message}`);
}

const texts = (turn) => turn.reply.toWire().actions.filter((a) => a.type === "texte").map((a) => a.texte);

// ── The declaration ──────────────────────────────────────────────────────────────────────────────

test("a bot says nothing about groups unless it asks for them", () => {
  assert.ok(!build({ groups: false }).manifest().evenements.includes(EventType.TECHNAS_CHAT_GROUPS));
});

test("groupChats is listed in the events next to the messages of Technas Chat", () => {
  const events = build().manifest().evenements;
  assert.ok(events.includes(EventType.TECHNAS_CHAT_GROUPS) && events.includes(EventType.TECHNAS_CHAT_MESSAGE));
  assert.equal(EventType.TECHNAS_CHAT_GROUPS, GROUPS_EVENT);
  assert.equal(GROUPS_EVENT, "technas_chat.groups");
});

test("groupChats needs Technas Chat among the channels, a handler of messages, and takes nothing", async () => {
  await refused(() => build({ channels: [Channel.WHATSAPP] }).manifest(), "Channel.TECHNAS_CHAT");
  const mute = new Bot("muet", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  mute.groupChats();
  await refused(() => mute.manifest(), "onMessage");
  await refused(() => build().groupChats(true), "takes nothing");
});

test("a manifest written by hand is checked too", async () => {
  let r = await technas(["check", folder(["technas_chat.message", GROUPS_EVENT])]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  r = await technas(["check", folder(["whatsapp.message", GROUPS_EVENT])]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("lists \"technas_chat.groups\" without \"technas_chat.message\""), r.err);
});

// ── What the bot reads ───────────────────────────────────────────────────────────────────────────

test("what is not a group of Technas is no group, and a private message has none", () => {
  for (const wrong of [undefined, null, {}, { id: `tc-${GROUP_ID.slice(4)}` }, { id: "tcg-" }, { id: 12 }, "tcg-x", [GROUP_ID]]) {
    assert.equal(GroupChat.fromEvent(wrong), null, JSON.stringify(wrong));
  }
  assert.equal(new Message({ text: "x" }).group, null);
  assert.equal(new Message({ text: "x", group: { id: GROUP_ID } }).group, null);      // an object is not a GroupChat
});

test("the group of a message is read from what Technas wrote", () => {
  const group = GroupChat.fromEvent({ id: GROUP_ID, name: "Classe B1", size: 12, addressed: "reply" });
  assert.deepEqual({ ...group }, { id: GROUP_ID, name: "Classe B1", size: 12, addressed: Addressed.REPLY, senderIsAdmin: false, canReachPrivately: false, canShowToSender: null });
  assert.ok(Object.isFrozen(group) && group instanceof GroupChat);
  assert.deepEqual([Addressed.MENTION, Addressed.REPLY, Addressed.CHOICE], ["mention", "reply", "choice"]);
  assert.equal(GroupChat.fromEvent({ id: GROUP_ID, size: 3, addressed: "command" }).addressed, "command");
  for (const size of [undefined, true, 0, "12", 2.5]) assert.equal(GroupChat.fromEvent({ id: GROUP_ID, size }).size, MIN_GROUP_SIZE);
});

test("a GroupChat refuses what Technas would never send", async () => {
  for (const wrong of [{ id: "3f2a9c1e" }, { id: PERSON }, { name: "x".repeat(MAX_GROUP_NAME + 1) }, { size: 1 }, { size: true },
    { size: "12" }, { addressed: "command" }]) {
    await refused(() => new GroupChat(wrong), "GroupChat");
  }
  await refused(() => new GroupChat("tcg-x"), "an object of fields");
  assert.deepEqual(new GroupChat({ id: GROUP_ID, name: "Amis", size: 4 }).toWire(), { id: GROUP_ID, name: "Amis", size: 4, addressed: "mention",
    sender_is_admin: false, can_reach_privately: false });
});

// ── The local try ────────────────────────────────────────────────────────────────────────────────

test("a message of a group is played here with its group and the person who wrote", async () => {
  const turn = await build().testMessage("@defi go", { channel: Channel.TECHNAS_CHAT, sender: PERSON,
    group: new GroupChat({ id: GROUP_ID, name: "Classe B1", size: 12, addressed: Addressed.CHOICE }) });
  assert.deepEqual(texts(turn), [`${GROUP_ID}|Classe B1|12|choice|${PERSON}|1`]);
});

test("the state of a group follows from one member to the next", async () => {
  const bot = build();
  const group = new GroupChat({ id: GROUP_ID, name: "Amis", size: 3 });
  const first = await bot.testMessage("@defi", { channel: Channel.TECHNAS_CHAT, sender: PERSON, group });
  const other = "tc-00000000-0000-4000-8000-017840000001";
  const second = await bot.testMessage("@defi", { channel: Channel.TECHNAS_CHAT, sender: other, group, state: first.state });
  assert.ok(texts(second)[0].endsWith(`|${other}|2`), texts(second)[0]);
});

test("without a group the same bot answers in private", async () => {
  assert.deepEqual(texts(await build().testMessage("bonjour", { channel: Channel.TECHNAS_CHAT })), ["prive"]);
});

test("a try in a group is refused without the declaration, off Technas Chat, or with a bare object", async () => {
  await refused(() => build({ groups: false }).testMessage("x", { channel: Channel.TECHNAS_CHAT, group: new GroupChat() }), "groupChats");
  await refused(() => build().testMessage("x", { group: new GroupChat() }), "Technas Chat only");
  await refused(() => build().testMessage("x", { channel: Channel.TECHNAS_CHAT, group: { id: GROUP_ID } }), "GroupChat");
});

// ── The version and what is written about it ─────────────────────────────────────────────────────

test("the version, the changelog and the documents tell the groups", () => {
  assert.deepEqual([VERSION, JSON.parse(read("package.json")).version], ["0.82.0", "0.82.0"]);
  assert.ok(read("CHANGELOG.md").includes("\n## 0.73.0\n"));
  const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.73.0\n"));
  for (const said of ["bot.groupChats()", "technas_chat.groups", "GroupChat", "Addressed.MENTION", "Addressed.REPLY", "Addressed.CHOICE",
    "message.group", "tcg-", "group: new GroupChat("]) assert.ok(top.includes(said), said);
  assert.ok(!top.includes("—"));
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    for (const said of ["bot.groupChats()", "GroupChat", "Addressed.MENTION", "Addressed.REPLY", "Addressed.CHOICE", "message.group", "(0.73.0)"]) {
      assert.ok(read(name).includes(said), `${name}: ${said}`);
    }
  }
});
