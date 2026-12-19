// The referral programme of a bot: declared in objects, the link, the milestone, the two rewards.
import { test } from "node:test";
import assert from "node:assert/strict";

import { Bot, Jalon, Milestone, ParMois, Parrainage, PerMonth, Referral, ReferralError, ReferralRole, Reply } from "../src/bot.mjs";

const TEST_DONE = new Milestone("test_done");
const LINK = { code: "K7F2", link: "https://wa.me/22872096926?text=Dodokpo%20K7F2" };

function makeBot() {
  const bot = new Bot("english_level");
  bot.referral(new Referral({ reward: "one free lesson", when: TEST_DONE, cap: new PerMonth(5) }));
  bot.onMessage((message, ctx) => {
    if (message.text === "done") {
      ctx.referral.reach(TEST_DONE);
      return Reply.text(`Invite a friend: ${ctx.referral.link()}`);
    }
    return Reply.text(`Your code: ${ctx.referral.code}`);
  });
  bot.onReferralReward((reward, ctx) => {
    ctx.profile.lessons = (ctx.profile.lessons ?? 0) + 1;
    return Reply.text(`${reward.role === ReferralRole.REFERRER ? "your friend finished" : "welcome"}: ${reward.reward}`);
  });
  return bot;
}

const message = (text) => ({ type: "whatsapp.message", text, from: "22890000002", referral: LINK, profile: {} });

test("the manifest declares the programme and task.due", () => {
  const manifest = makeBot().manifest();
  assert.deepEqual(manifest.parrainage, { jalon: "test_done", plafond: { par_mois: 5 } });
  assert.ok(manifest.evenements.includes("task.due"));
});

test("the link, and the milestone reached in a turn", async () => {
  const bot = makeBot();
  const plain = await bot.handle(message("hello"));
  assert.equal(plain.actions[0].texte, "Your code: K7F2");
  assert.equal(plain.jalon, undefined);
  const done = await bot.handle(message("done"));
  assert.equal(done.jalon, "test_done");
  assert.ok(done.actions[0].texte.endsWith("?text=Dodokpo%20K7F2"));
});

for (const [role, text] of [["referred", "welcome: one free lesson"], ["referrer", "your friend finished: one free lesson"]]) {
  test(`the ${role} is rewarded in onReferralReward, with their profile`, async () => {
    const wire = await makeBot().handle({ type: "task.due", task: "r1", data: null, attempt: 1, can_reply: true, from: "22890000001",
      profile: { lessons: 2 }, referral_reward: { role, milestone: "test_done", capped: false } });
    assert.equal(wire.actions[0].texte, text);
    assert.equal(wire.profil.lessons, 3);
  });
}

test("the objects refuse what Technas would", () => {
  assert.throws(() => new Milestone("Test done"), ReferralError);
  assert.throws(() => new PerMonth(0), ReferralError);
  assert.throws(() => new Referral({ reward: "x", when: "test_done" }), ReferralError);
  const bot = makeBot();
  assert.throws(() => bot.referral(new Referral({ reward: "x", when: TEST_DONE })), ReferralError);
  const half = new Bot("half");
  half.referral(new Referral({ reward: "x", when: TEST_DONE }));
  half.onMessage(() => "hi");
  assert.throws(() => half.manifest());
  assert.equal(Parrainage, Referral); assert.equal(Jalon, Milestone); assert.equal(ParMois, PerMonth);
});
