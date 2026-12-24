// Account linking: what the bot declares, reads and asks, and the whole journey played here.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

import { AccountLink, Bot, BotError, Channel, LinkingError, Reply } from "../src/bot.mjs";
import { LinkAnswer } from "../src/linking.mjs";

const RAW = readFileSync(new URL("./linking_cases.json", import.meta.url));
const { cases: CASES } = JSON.parse(RAW);
// The same value is written in technas-python (tests/test_linking.py): change the file there too, then both values.
const CONTRACT_SHA256 = "e4a6cece2fbd4af0267b073c481dd49c2b1d501aeaa3fb636356d12dee695ec1";
const LINKED = { id: "acc_0123456789abcdef01234567", linked: true, channels: ["whatsapp", "telegram"] };
const OPEN = { id: null, linked: false, channels: [] };

function makeBot({ declare = true } = {}) {
  const bot = new Bot("english_level", { channels: [Channel.WhatsApp, Channel.Instagram, Channel.Telegram] });
  if (declare) bot.linkAccounts();
  bot.onMessage((message, ctx) => {
    ctx.profile.messages = (ctx.profile.messages ?? 0) + 1;
    if (message.text === "link") return Reply.text(ctx.account.proposeLink() ? "Here is how:" : "Not yet.");
    if (message.text === "unlink") return Reply.text(String(ctx.account.unlink()));
    return Reply.text(`${ctx.account.available} ${ctx.account.linked} ${ctx.account.id}`);
  });
  return bot;
}

const event = (text, more = {}) => ({ type: "telegram.message", text, from: "telegram-5550001234", profile: {}, ...more });
const said = (wire) => wire.actions[0].texte;

test("the cases are those of technas-python", () => {
  assert.equal(createHash("sha256").update(RAW).digest("hex"), CONTRACT_SHA256);
});

for (const { name, steps } of CASES) {
  test(`the journey: ${name}`, async () => {
    const [play, codes, ids] = [await makeBot().testLinking(), {}, {}];
    for (const [index, one] of steps.entries()) {
      const who = { on: one.on, person: one.person ?? "me" };
      const where = `step ${index + 1}: ${JSON.stringify(one)}`;
      if (one.do === "wait") { play.wait(one.seconds); continue; }
      if (one.do === "account") {
        const seen = play.account(who);
        assert.equal(seen.available, true, where);
        assert.equal(seen.linked, one.linked, where);
        assert.deepEqual([...seen.channels], one.channels, where);
        if ("id" in one) assert.equal(seen.id, one.id, where);
        if (one.same_as) { assert.ok(seen.id, where); assert.equal(ids[one.same_as] ??= seen.id, seen.id, where); }
        continue;
      }
      let got;
      if (one.do === "write") {
        got = await play.write(one.text, who);
        assert.ok(got.turn, where);
        assert.equal(got.answer, null, where);
        continue;
      }
      if (one.do === "propose" || one.do === "unlink") {
        got = await play.write(one.do === "propose" ? "link" : "unlink", who);
        assert.ok(got.turn, where);
      } else if (one.do === "code") {
        const text = one.text ?? codes[one.code];
        const written = { nodash: text.replace("-", ""), lower: text.toLowerCase(), bold: ` *${text}* ` }[one.written] ?? text;
        got = await play.write(written, who);
        assert.equal(got.turn, null, where);                 // the bot never sees a code
      } else {
        got = { confirm: () => play.confirm(who), refuse: () => play.refuse(who), not_me: () => play.notMe(who) }[one.do]();
      }
      assert.ok(Object.values(LinkAnswer).includes(one.expect), where);
      assert.equal(got.answer, one.expect, where);
      if (one.keep) codes[one.keep] = got.code;
    }
  });
}

test("nothing is merged: each channel keeps its profile", async () => {
  const play = await makeBot().testLinking();
  await play.write("hi", { on: Channel.WhatsApp });
  const { code } = await play.write("link", { on: Channel.WhatsApp });
  await play.write(code, { on: Channel.Telegram });
  play.confirm({ on: Channel.Telegram });
  assert.deepEqual((await play.write("hi", { on: Channel.Telegram })).turn.profile, { messages: 1 });
  assert.deepEqual((await play.write("hi", { on: Channel.WhatsApp })).turn.profile, { messages: 3 });
});

test("the manifest says it only when declared", () => {
  assert.equal(makeBot().manifest().liaison, true);
  assert.equal("liaison" in makeBot({ declare: false }).manifest(), false);
  const alone = new Bot("alone").linkAccounts();
  alone.onMessage(() => "hi");
  assert.throws(() => alone.manifest(), /one channel/);
  assert.throws(() => new Bot("deaf", { channels: [Channel.WhatsApp, Channel.Telegram] }).linkAccounts().manifest(), BotError);
});

test("what the bot reads and asks on the wire", async () => {
  const bot = makeBot();
  assert.equal(said(await bot.handle(event("hi", { account: LINKED }))), `true true ${LINKED.id}`);
  assert.equal(said(await bot.handle(event("hi", { account: OPEN }))), "true false null");
  assert.equal((await bot.handle(event("link", { account: OPEN }))).liaison, "proposer");
  assert.equal((await bot.handle(event("unlink", { account: LINKED }))).liaison, "delier");
  assert.equal("liaison" in await bot.handle(event("hi", { account: LINKED })), false);
});

test("not open is not the same as not linked", async () => {
  const bot = makeBot();
  const closed = await bot.handle(event("link"));            // no `account`: closed, or Technas could not read it
  assert.equal(said(closed), "Not yet.");
  assert.equal("liaison" in closed, false);
  assert.equal(said(await bot.handle(event("hi"))), "false false null");
  assert.equal(said(await bot.handle(event("hi", { account: { id: "x" } }))), "false false null");
});

test("it says how to write it", async () => {
  const without = makeBot({ declare: false });
  await assert.rejects(() => without.handle(event("link", { account: OPEN })), /linkAccounts/);
  await assert.rejects(() => without.testLinking(), /linkAccounts/);
  await assert.rejects(() => without.testMessage("hi", { account: true }), /linkAccounts/);
  const play = await makeBot().testLinking();
  await assert.rejects(() => play.write("hi", { on: Channel.Messenger }), LinkingError);
  const bot = makeBot();
  let read = null;
  bot.onDue((due, ctx) => {
    read = ctx.account.id;                                   // readable everywhere
    ctx.account.proposeLink();
    return Reply.text("never");
  });
  await assert.rejects(() => bot.handle({ type: "task.due", task: "r1", data: null, attempt: 1, can_reply: true, from: "22890000001", profile: {}, account: LINKED }),
    /written message/);
  assert.equal(read, LINKED.id);
});

test("the Instagram account just connected is something else", async () => {
  const [bot, seen] = [makeBot(), []];
  bot.onChannelConnected((connected, ctx) => { seen.push([connected.accountId, ctx.account.available]); });
  await bot.handle({ type: "channel.connected", channel: "instagram", account: { id: "178414", name: "salon.awa" } });
  assert.deepEqual(seen, [["178414", false]]);
});

test("one turn in a test, and a file answered with a proposal", async () => {
  const bot = makeBot();
  bot.onMedia((message, ctx) => Reply.text(String(ctx.account.proposeLink())));
  assert.deepEqual([...(await bot.testMessage("link")).reply.texts], ["Not yet."]);
  assert.equal((await bot.testMessage("link", { account: true })).wire.liaison, "proposer");
  assert.match((await bot.testMessage("hi", { account: [Channel.Telegram, Channel.WhatsApp] })).reply.texts[0], /^true true acc_/);
  await assert.rejects(() => bot.testMessage("hi", { account: [Channel.WhatsApp] }), BotError);
  const wire = await bot.handle(event("", { account: OPEN, media: { kind: "image", mime: "image/jpeg", url: "https://example.com/a.jpg" } }));
  assert.equal(wire.liaison, "proposer");
});

test("a link never shows the other side", async () => {
  assert.deepEqual(Object.keys(new AccountLink(LINKED, true)), []);
  assert.equal(new AccountLink({ ...LINKED, phone: "22890000001" }, true).phone, undefined);
});
