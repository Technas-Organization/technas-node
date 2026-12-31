// 0.77.0: the call of a group on Technas Chat (`bot.groupCalls()`): who is there, who spoke, who the bot listens to.
//
// `test/group_call_cases.json` is the same file, byte for byte, in technas-python (`tests/group_call_cases.json`).
// No test here reaches a network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, CallGroup, Calls, Channel, MAX_GROUP_NAME, MIN_GROUP_SIZE, Participant, Reply, ReplyError, Say } from "../src/bot.mjs";
import { EventType, GROUP_CALLS_EVENT, VERSION } from "../src/functions.js";
import { technas } from "./helpers.mjs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const CASES = JSON.parse(read("test/group_call_cases.json"));
const AWA = new Participant({ id: "tc-b2", name: "Awa" });

const tmp = mkdtempSync(join(tmpdir(), "technas-group-calls-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
let count = 0;
function folder(events) {
  const root = join(tmp, `bot_${++count}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "bot.mjs"), "export const handle = () => ({ actions: [] });\n");
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "dodokpo", runtime: "node", entree: "bot.mjs", evenements: events }));
  return root;
}

function build({ groupChats = true, groupCalls = true, speech = true, calls } = {}) {
  const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT], ...(calls ? { calls } : {}) });
  if (groupChats) bot.groupChats();
  if (groupCalls) bot.groupCalls();
  if (calls) bot.instructions("Tu aides le groupe.");
  bot.onMessage(() => Reply.text("Bonjour"));
  if (speech) bot.onCallSpeech((turn) => new Say("Merci.").listenTo(turn.nextParticipant()));
  return bot;
}

// What each handler of a call receives, for this event as Technas writes it, and what the bot answers.
async function received(event) {
  const seen = [];
  const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
  bot.onCallStart((call) => { seen.push(call); return new Say("Bonjour."); });
  const answer = (turn) => { seen.push(turn); return new Say("Merci.").listenTo(turn.nextParticipant()); };
  bot.onCallSpeech(answer);
  bot.onCallKeys(answer);
  bot.onCallEnd((call) => { seen.push(call); });
  const wire = await bot.handle(event, {});
  assert.equal(seen.length, 1, event.type);
  return { got: seen[0], wire };
}

function refused(play, kind, ...words) {
  assert.throws(play, (error) => {
    assert.ok(error instanceof kind, String(error));
    for (const word of words) assert.ok(error.message.includes(word), `${word} missing in: ${error.message}`);
    return true;
  }, `nothing was refused (${words[0]})`);
}

// ── What the bot reads ───────────────────────────────────────────────────────────────────────────

for (const one of CASES.events) {
  test(`an event of a call: ${one.name}`, async () => {
    const { got: turn, wire } = await received(one.event);
    assert.deepEqual(turn.group, one.group === null ? null : new CallGroup(one.group));
    assert.deepEqual(turn.participants.map((person) => person.id), one.participants);
    assert.deepEqual(turn.participants.map((person) => person.camera), one.cameras);
    assert.equal(turn.speaker?.id ?? null, one.speaker);
    assert.equal(turn.nextParticipant()?.id ?? null, one.next);
    assert.ok(Object.isFrozen(turn.participants) && turn.participants.every((person) => person instanceof Participant && Object.isFrozen(person)));
    assert.equal(wire.ecouter, one.next ?? undefined);
    assert.equal("ecouter" in wire, one.next !== null);
    const { got: start } = await received({ ...one.event, type: "call.start" });
    assert.deepEqual([start.group, start.participants], [turn.group, turn.participants]);
    assert.ok(Object.isFrozen(start.participants));
  });
}

test("the end says the turns of each person", async () => {
  const { got: end } = await received(CASES.end.event);
  assert.deepEqual(Object.fromEntries(end.participants.map((person) => [person.id, person.turns])), CASES.end.turns);
  assert.ok(end.group instanceof CallGroup);
  assert.equal(end.turns, 3);
  const alone = await received({ ...CASES.end.event, call_group: undefined });
  assert.deepEqual([alone.got.group, alone.got.participants], [null, []]);
});

test("a speaker who just left gives the turn to the first who stays, and nobody said to the first of two", async () => {
  const [event] = CASES.events.map((one) => one.event);
  const { got: left } = await received({ ...event, speaker: { id: "tc-parti", name: "Koffi" } });
  assert.deepEqual([left.speaker.id, left.nextParticipant().id], ["tc-parti", "tc-a1"]);
  const { got: unsaid } = await received({ ...event, speaker: undefined });
  assert.deepEqual([unsaid.speaker, unsaid.nextParticipant().id], [null, "tc-a1"]);
  const { got: single } = await received({ ...event, speaker: undefined, participants: event.participants.slice(0, 1) });
  assert.equal(single.nextParticipant(), null);
});

test("only what Technas wrote is read", () => {
  for (const wrong of [undefined, null, "tc-b2", ["tc-b2"], {}, { id: 12 }, { id: "tc-" }, { id: "22890000000" }, { id: "tcg-g1" }]) {
    assert.equal(Participant.fromEvent(wrong), null, JSON.stringify(wrong));
  }
  for (const wrong of [undefined, null, "tcg-g1", {}, { id: "tcg-" }, { id: "tc-b2" }]) assert.equal(CallGroup.fromEvent(wrong), null, JSON.stringify(wrong));
  assert.deepEqual({ ...Participant.fromEvent({ id: "tc-b2", name: null, camera: 1, turns: -1 }) }, { id: "tc-b2", name: "", camera: false, turns: 0 });
  for (const turns of [true, "3", 1.5]) assert.equal(Participant.fromEvent({ id: "tc-b2", turns }).turns, 0);
  assert.deepEqual({ ...CallGroup.fromEvent({ id: "tcg-g1", name: "x".repeat(MAX_GROUP_NAME + 1), size: 1 }) },
    { id: "tcg-g1", name: "x".repeat(MAX_GROUP_NAME), size: MIN_GROUP_SIZE });
});

// ── Who the bot listens to ───────────────────────────────────────────────────────────────────────

for (const one of CASES.says) {
  test(`a Say gives the turn: ${one.name}`, () => {
    const say = new Say("À toi.");
    const given = one.listen === null ? say : one.listen === "" ? say.listenToNobody() : say.listenTo(new Participant({ id: one.listen, name: "Awa" }));
    assert.deepEqual(given.toWire(), one.wire);
    assert.equal(given.listeningTo, one.listen);
  });
}

test("listening to nobody else changes nothing, and anything but a Participant is refused", () => {
  for (const nobody of [null, undefined]) {
    assert.deepEqual(new Say("Merci.").listenTo(nobody).toWire(), { dire: "Merci." });
    assert.deepEqual(new Say("Merci.").listenToNobody().listenTo(nobody).toWire(), { dire: "Merci.", ecouter: "" });
  }
  for (const wrong of [{ id: "tc-b2" }, "tc-b2", "", 0, false]) refused(() => new Say("Merci.").listenTo(wrong), ReplyError, "a Participant of this call");
  refused(() => new Say("Merci.").listenToNobody(AWA), ReplyError, "takes nothing");
});

test("the person stays along the chain, and the Say before it is left alone", () => {
  const say = new Say("Merci.");
  assert.deepEqual(say.listenTo(AWA).text("Bien noté.").hangup().toWire(),
    { dire: "Merci.", ecouter: "tc-b2", fin: "raccrocher", actions: [{ type: "texte", texte: "Bien noté." }] });
  assert.equal(say.listenTo(AWA).listenToNobody().toWire().ecouter, "");
  assert.equal(say.listeningTo, null);
});

test("a Participant and a CallGroup are typed", () => {
  for (const wrong of [{ id: "22890000000" }, { id: "tc-" }, { id: "tc-a", camera: 1 }, { id: "tc-a", name: 3 }, { id: "tc-a", turns: -1 }, { id: "tc-a", turns: true }, { id: "tc-a", turns: 1.5 }]) {
    refused(() => new Participant(wrong), BotError, "new Participant({");
  }
  refused(() => new Participant("tc-a"), BotError, "an object of fields");
  for (const wrong of [{ id: "tc-a" }, { id: "tcg-" }, { name: 3 }, { name: "x".repeat(MAX_GROUP_NAME + 1) }, { size: 1 }, { size: true }]) {
    refused(() => new CallGroup(wrong), BotError, "new CallGroup({");
  }
  refused(() => new CallGroup("tcg-a"), BotError, "an object of fields");
});

// ── The declaration ──────────────────────────────────────────────────────────────────────────────

test("the manifest asks for group calls only when the bot says so", () => {
  assert.deepEqual([GROUP_CALLS_EVENT, EventType.TECHNAS_CHAT_GROUP_CALLS], ["technas_chat.group_calls", "technas_chat.group_calls"]);
  assert.ok(build().manifest().evenements.includes(GROUP_CALLS_EVENT));
  assert.ok(!build({ groupCalls: false }).manifest().evenements.includes(GROUP_CALLS_EVENT));
});

test("group calls need the groups and a code that leads the call, and take nothing", () => {
  refused(() => build({ groupChats: false }).manifest(), BotError, "without bot.groupChats()");
  refused(() => build({ speech: false }).manifest(), BotError, "nothing that answers a call");
  refused(() => build({ speech: false, calls: Calls.AI }).manifest(), BotError, "nothing that answers a call");
  refused(() => build().groupCalls(true), BotError, "takes nothing");
});

test("a manifest written by hand is checked too", async () => {
  const whole = ["technas_chat.message", "call.speech", "technas_chat.groups", GROUP_CALLS_EVENT];
  const fine = await technas(["check", folder(whole)]);
  assert.deepEqual([fine.code, fine.err], [0, ""]);
  for (const left of ["call.speech", "technas_chat.groups"]) {
    const wrong = await technas(["check", folder(whole.filter((event) => event !== left))]);
    assert.equal(wrong.code, 1, left);
    assert.ok(wrong.err.includes("lists \"technas_chat.group_calls\" without \"technas_chat.groups\" and \"call.speech\""), wrong.err);
  }
});

test("the types say the call of a group", () => {
  const types = read("src/bot.d.mts");
  for (const [said, times] of [["export declare class Participant {", 1], ["export declare class CallGroup {", 1], ["  readonly group: CallGroup | null;\n", 4],
    ["  readonly participants: readonly Participant[];\n", 4], ["  readonly speaker: Participant | null;\n", 2], ["  nextParticipant(): Participant | null;\n", 2],
    ["  listenTo(participant: Participant | null | undefined): Say;", 1], ["  listenToNobody(): Say;", 1], ["  readonly listeningTo: string | null;", 1],
    ["  groupCalls(): this;", 1], ["  ecouter?: string;", 1]]) assert.equal(types.split(said).length - 1, times, said);
  assert.ok(read("src/functions.d.ts").includes('export declare const GROUP_CALLS_EVENT: "technas_chat.group_calls";'));
});

// ── The version and what is written about it ─────────────────────────────────────────────────────

test("the version, the changelog and the documents tell the call of a group", () => {
  assert.deepEqual([VERSION, JSON.parse(read("package.json")).version], ["0.81.0", "0.81.0"]);
  const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.77.0\n"));
  const names = ["bot.groupCalls()", "CallGroup", "Participant", "speaker", "nextParticipant()", "listenTo(", "listenToNobody()"];
  for (const said of [...names, "EventType.TECHNAS_CHAT_GROUP_CALLS", "technas-python 0.95.0"]) assert.ok(top.includes(said), said);
  assert.ok(!top.includes("—"));
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    for (const said of [...names, "technas_chat.group_calls", "(0.77.0)"]) assert.ok(read(name).includes(said), `${name}: ${said}`);
  }
});
