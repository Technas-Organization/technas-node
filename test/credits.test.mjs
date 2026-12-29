// `ctx.credits` (`technas/credits`): the credits a bot sells to its users.
//
// The balance lives in the person's profile (key "_cr"), in the shape technas-python writes: a bot in one language reads
// what a bot in the other stored. `PYTHON` below was written by the Python package, to the letter. No test reaches a
// network: Technas Pay is an object of the test. The same cases as the Python package (tests/test_credits.py).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Context, Reply, Setting } from "../src/bot.mjs";
import {
  BUY_CHOICE, Credits, CreditsError, CreditsView, Free, MENU_CHOICE, MESSAGE_PRICES, PRICE_SETTING, PROFILE_KEY, Pack, Period, Reason,
} from "../src/credits.mjs";
import { check, pack } from "../src/functions.js";
import { Currency, Customer, createPay } from "../src/pay.js";
import { unzip } from "./helpers.mjs";

const REPO = new URL("../", import.meta.url);
const DAY = new Date("2026-12-20T10:00:00Z");
const later = (days) => new Date(DAY.getTime() + days * 86_400_000);
const PACKS = [new Pack(50, { cfa: 250 }), new Pack(100, { cfa: 500, eur: 0.99 }), new Pack(1000, { cfa: 3500, eur: 6.99 })];
const NUMBERS = { TG: "22890000000", FR: "33612345678", CM: "237690000000" };
const CUSTOMER = new Customer({ email: "awa@example.com", name: "Awa" });

// One turn of a bot that declares these credits: `work(ctx.credits, ctx)` runs in the handler. Gives what it returned, and the profile.
async function turn(options, work, { profile, country = "TG", now = DAY, settings } = {}) {
  const bot = new Bot("essai_credits");
  bot.credits(new Credits({ prices: { lesson: 5, exam: 60 }, packs: PACKS, ...options }));
  let said;
  bot.onMessage(async (message, ctx) => {
    said = await work(ctx.credits, ctx);
    return said instanceof Reply ? said : Reply.text("ok");
  });
  const played = await bot.testMessage("x", { profile, sender: NUMBERS[country], now, ...(settings ? { settings } : {}) });
  return { said, profile: played.profile, kept: played.profile[PROFILE_KEY], reply: played.reply, wire: played.wire };
}

const refused = (word) => (error) => error instanceof CreditsError && error instanceof BotError && error.code === "invalid_credits" && error.message.includes(word);
const charged = (charge) => `${charge.reason} ${charge.price} ${charge.balance}`;

// ── spending ─────────────────────────────────────────────────────────────────

test("not enough credits: nothing is taken and the answer is ready", async () => {
  const { said, kept, wire } = await turn({ names: { exam: "Un examen" } }, (credits) => {
    const charge = credits.charge("exam");
    assert.deepEqual([charge.ok, charge.price, charge.reason, charge.balance, charge.refund()], [false, 60, Reason.INSUFFICIENT, 0, false]);
    return charge.reply;
  });
  assert.equal(said.texts[0], "Un examen coûte *60 crédits*, et ton solde est de *0 crédit*.");
  assert.ok(JSON.stringify(wire).includes(BUY_CHOICE) && JSON.stringify(wire).includes(MENU_CHOICE));
  assert.equal(kept, undefined);
});

test("no pack in the country: no button to buy", async () => {
  const { wire } = await turn({ packs: [PACKS[0]] }, (credits) => credits.charge("exam", { language: "en" }).reply, { country: "FR" });
  assert.ok(!JSON.stringify(wire).includes(BUY_CHOICE) && JSON.stringify(wire).includes("your balance is *0 credit*"));
});

test("pay, then give back once only", async () => {
  const { said, profile } = await turn({}, (credits) => {
    credits.grant(100, "essai", "g1");
    const charge = credits.charge("exam");
    return [charged(charge), charge.refund(), charge.refund(), credits.balance];
  });
  assert.deepEqual(said, ["paid 60 40", true, false, 100]);
  // Another turn, a minute later: the same.
  const next = await turn({}, (credits) => charged(credits.charge("exam")), { profile, now: new Date(DAY.getTime() + 60_000) });
  assert.equal(next.said, "paid 60 40");
  assert.equal(next.kept.j.filter((move) => move[2] === "refund").length, 1);
});

test("several charges at once in one turn never spend the same credits", async () => {
  const { said, kept } = await turn({}, async (credits, ctx) => {
    credits.grant(12, "essai", "g1");
    return Promise.all([1, 2, 3, 4].map(async () => { await null; return ctx.credits.charge("lesson").ok; }));
  });
  assert.deepEqual([said, kept.s], [[true, true, false, false], 2]);
});

test("a gift is given once per reference", async () => {
  const first = await turn({}, (credits) => [credits.grant(30, "essai", "g"), credits.grant(30, "essai", "g")]);
  assert.deepEqual([first.said, first.kept.s], [[true, false], 30]);
  const second = await turn({}, (credits) => credits.grant(30, "essai", "g"), { profile: first.profile });
  assert.deepEqual([second.said, second.kept.s], [false, 30]);
  await turn({}, (credits) => {
    for (const n of [0, -1, 1.5, "3", true, null]) assert.throws(() => credits.grant(n, "x", "r"), refused("whole number"));
    for (const reference of [undefined, "", 3]) assert.throws(() => credits.grant(1, "x", reference), refused("reference"));
  });
});

test("an offered activity, and a price of 0, take nothing", async () => {
  const { said, kept } = await turn({ prices: { lesson: 0, exam: 60 } }, (credits) => {
    const [offered, zero] = [credits.charge("exam", { offered: true }), credits.charge("lesson")];
    return [charged(offered), charged(zero), offered.refund(), zero.refund()];
  });
  assert.deepEqual([said, kept], [["offered 0 0", "zero 0 0", false, false], undefined]);
});

// ── free uses ────────────────────────────────────────────────────────────────

test("free of the day, once, and per key", async () => {
  const free = [Free.daily("lesson"), Free.once("exam", { per: "language" })];
  const first = await turn({ free }, (credits) => [credits.charge("lesson").reason, credits.charge("lesson").reason,
    ...["fr", "fr", "en"].map((key) => credits.charge("exam", { key }).reason)]);
  assert.deepEqual(first.said, ["free", "insufficient", "free", "insufficient", "free"]);
  assert.deepEqual(first.kept.f, { "lesson:day": "2026-12-20", "exam:ever:fr": "1", "exam:ever:en": "1" });
  const next = await turn({ free }, (credits) => [credits.charge("lesson").reason, credits.charge("exam", { key: "fr" }).reason], { profile: first.profile, now: later(1) });
  assert.deepEqual(next.said, ["free", "insufficient"]);
});

test("the first uses are free, then the price applies, for good", async () => {
  const free = [Free.first("lesson", 3)];
  const first = await turn({ free }, (credits) => {
    credits.grant(20, "essai", "g");
    return [1, 2, 3, 4, 5].map(() => `${charged(credits.charge("lesson"))} ${credits.freeLeft("lesson")}`);
  });
  assert.deepEqual(first.said, ["free 0 20 2", "free 0 20 1", "free 0 20 0", "paid 5 15 0", "paid 5 10 0"]);
  assert.equal((await turn({ free }, (credits) => credits.charge("lesson").reason, { profile: first.profile, now: later(300) })).said, "paid");
});

test("a free use given back is free again, once", async () => {
  const { said, kept } = await turn({ free: [Free.first("lesson", 3)] }, (credits) => {
    const before = credits.freeLeft("lesson");
    credits.charge("lesson");
    const charge = credits.charge("lesson");
    return [before, credits.freeLeft("lesson"), charge.refund(), charge.refund(), credits.freeLeft("lesson")];
  });
  assert.deepEqual(said, [3, 1, true, false, 2]);
  assert.deepEqual([kept.f, kept.s, kept.m], [{ "lesson:ever": "1" }, 0, { k: "2026-12", u: {} }]);
  const alone = await turn({ free: [Free.once("lesson")] }, (credits) => credits.charge("lesson").refund());
  assert.deepEqual([alone.said, "f" in alone.kept], [true, false]);
});

test("several free uses a day and a month; a profile written before `uses` counts one", async () => {
  const free = [Free.daily("lesson", { uses: 2 }), Free.monthly("lesson")];
  const first = await turn({ free }, (credits) => [credits.freeLeft("lesson"), ...[1, 2, 3, 4].map(() => credits.charge("lesson").reason)]);
  assert.deepEqual(first.said, [3, "free", "free", "free", "insufficient"]);
  assert.deepEqual(first.kept.f, { "lesson:day": "2026-12-20#2", "lesson:month": "2026-12" });
  assert.equal((await turn({ free }, (credits) => credits.freeLeft("lesson"), { profile: first.profile, now: later(1) })).said, 2);
  assert.equal((await turn({ free }, (credits) => credits.freeLeft("lesson"), { profile: first.profile, now: later(12) })).said, 3);
  const old = await turn({ free: [Free.first("lesson", 2)] }, (credits) => [credits.charge("lesson").reason, credits.charge("lesson").reason],
    { profile: { [PROFILE_KEY]: { s: 0, f: { "lesson:ever": "1" } } } });
  assert.deepEqual([old.said, old.kept.f], [["free", "insufficient"], { "lesson:ever": "1#2" }]);
  assert.deepEqual([Free.once("x").uses, Free.daily("x").uses, Free.monthly("x", { uses: 4 }).uses, Free.first("x", 3).period], [1, 1, 4, Period.EVER]);
});

// ── prices ───────────────────────────────────────────────────────────────────

test("the price is raised per country, and the setting changes it", async () => {
  const price = async (country, setting, more = {}) => (await turn({ messages: { exam: 84 }, ...more }, (credits) => credits.price("exam"),
    { country, ...(setting ? { settings: { [PRICE_SETTING]: setting } } : {}) })).said;
  assert.deepEqual([await price("TG"), await price("FR")], [105, 600]);        // the figures of technas-python
  assert.equal(await price("TG", null, { roundTo: 1 }), 104, "rounded UP to roundTo: never at a loss");
  assert.equal(await price("FR", "exam=60 pays=non"), 60);
  assert.equal(await price("FR", "exam=0"), 0);
  assert.equal(await price("TG", " EXAM=700;other=1 lesson=x"), 700);
  assert.equal(await price("TG", "exam=9999999 pays=non"), 60, "a bad number is ignored");
  assert.equal(await price("FR", null, { packs: [] }), 60);
  assert.deepEqual([Object.keys(MESSAGE_PRICES).length, MESSAGE_PRICES.TG, MESSAGE_PRICES.FR], [145, 0.006602, 0.049602]);
  await turn({}, (credits) => {
    for (const activity of ["other", "constructor", undefined]) {
      assert.throws(() => credits.price(activity), refused("not an activity"));
      assert.throws(() => credits.charge(activity), refused("not an activity"));
      assert.throws(() => credits.freeLeft(activity), refused("not an activity"));
    }
    assert.throws(() => credits.charge("exam", { offerd: true }), refused("offerd"));
    assert.throws(() => credits.charge("exam", "fr"), refused("in an object"));
  });
});

test("the packs of each country, and how their price is written", async () => {
  const packs = async (country) => (await turn({}, (credits) => credits.packs().map((p) => [p.pack.credits, p.amount, p.currency]), { country })).said;
  assert.deepEqual(await packs("FR"), [[100, 0.99, "EUR"], [1000, 6.99, "EUR"]]);
  assert.deepEqual(await packs("CM"), [[50, 250, "XAF"], [100, 500, "XAF"], [1000, 3500, "XAF"]]);
  assert.deepEqual((await packs("TG"))[0], [50, 250, "XOF"]);
  const listed = await turn({}, (credits) => {
    assert.equal(credits.packOf("credits_pack_100"), PACKS[1]);
    assert.deepEqual([credits.packOf("credits_pack_7"), credits.packOf(null)], [null, null]);
    return credits.packsReply();
  });
  assert.equal(listed.said.texts[0], "💳 *Acheter des crédits*\n\n💳 Ton solde : *0 crédit*.\n\nLes paquets :\n• *50 crédits* : 250 FCFA\n• *100 crédits* : 500 FCFA\n• *1000 crédits* : 3 500 FCFA");
  const cents = async (eur) => (await turn({ packs: [new Pack(9, { eur })] }, (credits) => credits.packsReply({ language: "en" }), { country: "FR" })).said.texts[0];
  assert.ok((await cents(0.99)).endsWith(": 0,99 €") && (await cents(6)).endsWith(": 6,00 €"));
  assert.ok((await cents(0.125)).endsWith(": 0,12 €") && (await cents(0.375)).endsWith(": 0,38 €"), "an exact tie goes to the even cent, as in python");
  const none = await turn({ packs: [PACKS[0]] }, (credits) => [credits.packOf("credits_pack_50"), credits.packsReply({ language: "de" }).texts[0]], { country: "FR" });
  assert.deepEqual(none.said, [null, "In deinem Land wird gerade kein Paket angeboten."]);
});

// ── buying ───────────────────────────────────────────────────────────────────

test("a purchase is credited once, at the amount asked", async () => {
  const pending = { [PROFILE_KEY]: { s: 0, a: { "cr-1": [100, 0, "500", "XOF"] } } };
  const first = await turn({}, (credits) => {
    const wrong = [["cr-1", "completed", 400, "XOF"], ["cr-1", "pending", 500, "XOF"], ["cr-1", "completed", 500, "EUR"], ["cr-2", "completed", 500, "XOF"],
      ["constructor", "completed", 500, "XOF"], ["cr-1", "completed", null, "XOF"], ["cr-1", "completed", undefined, "XOF"], ["cr-1", "completed", "", "XOF"],
      ["cr-1", "completed", "0x1f4", "XOF"], ["cr-1", undefined, 500, "XOF"]];
    for (const given of wrong) assert.equal(credits.settle(...given), null, String(given));
    assert.equal(credits.balance, 0);
    return [credits.settle("cr-1", "completed", 500, "XOF"), credits.settle("cr-1", "completed", 500, "XOF"), credits.balance, credits.expiresAt, credits.pending()];
  }, { profile: pending });
  assert.deepEqual(first.said, [100, null, 100, later(365), {}]);
  assert.deepEqual(first.kept, { s: 100, j: [[1797760800, 100, "purchase", "cr-1"]], d: ["cr-1"], m: { k: "2026-12", a: 100 }, x: 1797760800 });
  // The notice comes again in another turn: nothing.
  const again = await turn({}, (credits) => [credits.settle("cr-1", "completed", 500, "XOF"), credits.balance], { profile: first.profile });
  assert.deepEqual(again.said, [null, 100]);
  for (const [amount, currency] of [["500.00", null], [500, Currency.XOF], [500, undefined]]) {
    assert.equal((await turn({}, (credits) => credits.settle("cr-1", "completed", amount, currency), { profile: pending })).said, 100);
  }
});

test("checkout asks Technas Pay, notes the payment and gives the link; the oldest of four goes", async () => {
  const asked = [];
  const pay = { payments: { create: async (input) => { asked.push(input); return { checkoutUrl: "https://pay.example.com/x" }; } } };
  let reference;
  const { said, kept, wire } = await turn({}, async (credits) => {
    const reply = await credits.checkout(PACKS[1], { pay, customer: CUSTOMER, returnUrl: "https://example.com/merci", amount: 1 });
    [reference] = Object.keys(credits.pending());
    assert.match(reference, /^cr-1797760800-100-[a-z0-9]{8}$/);
    assert.deepEqual(credits.pending(), { [reference]: { credits: 100, when: DAY, amount: 500, currency: "XOF" } });
    assert.equal(credits.balance, 0, "credited by settle only");
    return reply;
  });
  assert.deepEqual(asked, [{ returnUrl: "https://example.com/merci", amount: 500, currency: "XOF", reference, customer: CUSTOMER, method: "mobile_money" }]);
  assert.deepEqual(kept, { s: 0, a: { [reference]: [100, 1797760800, "500", "XOF"] } });
  assert.ok(wire.actions[0].texte === said.texts[0] && said.texts[0] === "Voici ton lien de paiement pour *100 crédits* (500 FCFA) :\nhttps://pay.example.com/x");
  const card = await turn({ packs: [PACKS[1], new Pack(900, { eur: 6 })] }, async (credits, ctx) => {
    ctx.profile[PROFILE_KEY] = { s: 0, a: { old: [1, 10, "1", "EUR"], older: [1, 5, "1", "EUR"] } };
    await credits.checkout(PACKS[1], { pay, customer: CUSTOMER, reference: "r1" });
    await credits.checkout(credits.packOf("credits_pack_900"), { pay, customer: CUSTOMER, reference: "r2" });
  }, { country: "FR" });
  assert.deepEqual([asked.at(-1).method, asked.at(-1).currency], ["card", "EUR"]);
  assert.deepEqual(card.kept.a, { old: [1, 10, "1", "EUR"], r1: [100, 1797760800, "0.99", "EUR"], r2: [900, 1797760800, "6.0", "EUR"] });
});

test("what the turn does while Technas Pay answers is kept", async () => {
  const { kept } = await turn({}, async (credits) => {
    const pay = { payments: { create: async () => { await null; credits.grant(30, "essai", "g"); credits.charge("lesson"); return { checkoutUrl: "https://x" }; } } };
    await Promise.all(["a", "b"].map((reference) => credits.checkout(PACKS[0], { pay, customer: CUSTOMER, reference })));
  });
  assert.deepEqual([kept.s, Object.keys(kept.a), kept.d], [20, ["a", "b"], ["g"]]);
});

test("checkout goes through the real client of Technas Pay: euros by card, francs by mobile money", async () => {
  for (const [sender, amount, currency, method] of [["33600000000", "0.99", "EUR", "card"], ["22890000000", "500", "XOF", "mobile_money"]]) {
    const seen = [];
    const pay = createPay({ secret: "tps_test_pk_demo12345678.whsec_demo", fetch: async (url, init) => {
      seen.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "p1", reference: "r1", status: "pending", checkout_url: "https://pay.example.com/p1" }),
        { status: 200, headers: { "content-type": "application/json" } });
    } });
    const bot = new Bot("vend");
    bot.credits(new Credits({ prices: { lesson: 5 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })] }));
    bot.onMessage((message, ctx) => ctx.credits.checkout(ctx.credits.packOf("credits_pack_100"), { pay, customer: CUSTOMER, reference: "r1" }));
    const { reply } = await bot.testMessage("acheter", { sender });
    assert.equal(seen.length, 1);
    assert.deepEqual([String(seen[0].amount), seen[0].currency, seen[0].method, seen[0].reference], [amount, currency, method === "card" ? "card" : undefined, "r1"], JSON.stringify(seen[0]));
    assert.ok(JSON.stringify(reply.toWire()).includes("https://pay.example.com/p1"));
  }
});

test("two people who buy the same pack in the same second never share a payment", async () => {
  const asked = [];
  const pay = { payments: { create: async (input) => { asked.push(input.reference); return { checkoutUrl: "https://x" }; } } };
  for (let i = 0; i < 2; i += 1) await turn({}, (credits) => credits.checkout(PACKS[1], { pay, customer: CUSTOMER }));
  assert.equal(new Set(asked).size, 2, asked.join(" "));
});

test("a checkout refused leaves nothing pending", async () => {
  let calls = 0;
  const pay = { payments: { create: async () => { calls += 1; throw new Error("down"); } } };
  const { kept } = await turn({}, async (credits) => {
    await assert.rejects(credits.checkout(PACKS[0], { pay, customer: CUSTOMER }), refused("not sold in this country"));
    await assert.rejects(credits.checkout(new Pack(5, { eur: 0.125 }), { pay, customer: CUSTOMER }), refused("2 decimals"));
    await assert.rejects(credits.checkout(PACKS[1], { pay }), refused("customer"));
    await assert.rejects(credits.checkout(PACKS[1]), refused("pay: ctx.technas.pay"));
    await assert.rejects(credits.checkout(null, { pay, customer: CUSTOMER }), refused("a Pack"));
    assert.equal(calls, 0);
    await assert.rejects(credits.checkout(PACKS[1], { pay, customer: CUSTOMER }), /down/);
  }, { country: "FR" });
  assert.deepEqual([calls, kept], [1, undefined]);
});

// ── the balance over time ────────────────────────────────────────────────────

test("the balance ends after its validity, counted from the last purchase", async () => {
  const bought = (days) => ({ [PROFILE_KEY]: { s: 80, x: Math.floor(later(-days).getTime() / 1000) } });
  const read = (credits) => [credits.balance, credits.balanceText({ language: "en" })];
  const over = await turn({ validityDays: 30 }, read, { profile: bought(31) });
  assert.deepEqual(over.said, [0, "💳 Your balance: *0 credit*."]);
  assert.deepEqual([over.kept.j, over.kept.m], [[[1797760800, -80, "expired", ""]], { k: "2026-12", e: 80 }]);
  assert.deepEqual((await turn({ validityDays: 30 }, read, { profile: bought(30) })).said, [80, "💳 Your balance: *80 credits*. Valid until 20/12/2026."]);
  assert.deepEqual((await turn({ validityDays: 0 }, read, { profile: bought(4000) })).said, [80, "💳 Your balance: *80 credits*."]);
});

test("the counters of the month, for the Console", async () => {
  const first = await turn({}, (credits) => {
    credits.grant(200, "essai", "g");
    credits.charge("exam").refund();
    credits.charge("exam");
    credits.charge("lesson");
  });
  assert.deepEqual(first.kept.m, { k: "2026-12", o: 200, u: { exam: 60, lesson: 5 } });
  const next = await turn({}, (credits) => credits.charge("lesson"), { profile: first.profile, now: later(40) });
  assert.deepEqual(next.kept.m, { k: "2027-01", u: { lesson: 5 } });
});

test("the profile keeps 15 movements and 10 references", async () => {
  const { said, kept } = await turn({}, (credits) => {
    for (let i = 0; i < 20; i += 1) credits.grant(1, "un motif bien trop long 😀", `${"é😀".repeat(21)}${i}`);
    return credits.ledger();
  });
  assert.deepEqual([kept.s, kept.j.length, kept.d.length, said.length], [20, 15, 10, 15]);
  assert.deepEqual(said[0], { when: DAY, credits: 1, what: "un motif bien tr", reference: "é😀".repeat(20) });
});

// ── the same store as python ─────────────────────────────────────────────────

const PYTHON = '{"_cr": {"s": 70, "a": {"cr-1798000000-1000": [1000, 1798000000, "6.0", "EUR"]}, "j": [[1798000000, 100, "purchase", "r1"], '
  + '[1798000000, 30, "welcome", "gift-1"], [1798000000, -60, "exam", "exam-1798000000"], [1798000000, 60, "refund", "exam-1798000000"], '
  + '[1798000000, -60, "exam", "exam-1798000000"]], "d": ["r1", "gift-1"], "m": {"k": "2026-12", "a": 100, "o": 30, "u": {"exam": 60}}, '
  + '"x": 1798000000, "f": {"lesson:ever": "1#2"}}}';

test("the same turn leaves the profile the Python package wrote, and goes on from it", async () => {
  const packs = [new Pack(100, { cfa: 500, eur: 0.99 }), new Pack(1000, { cfa: 3500, eur: 6 })];
  const options = { packs, free: [Free.first("lesson", 3)] };
  const at = { country: "FR", now: new Date(1_798_000_000_000) };
  const pay = { payments: { create: async () => ({ checkoutUrl: "https://pay.example.com/x" }) } };
  const { profile } = await turn(options, async (credits) => {
    await credits.checkout(packs[0], { pay, customer: CUSTOMER, reference: "r1" });
    await credits.checkout(packs[1], { pay, customer: CUSTOMER, reference: "cr-1798000000-1000" });
    credits.settle("r1", "completed", 0.99, "EUR");
    credits.grant(30, "welcome", "gift-1");
    credits.charge("lesson");
    credits.charge("lesson");
    credits.charge("exam").refund();
    credits.charge("exam");
  }, at);
  assert.deepEqual(profile, JSON.parse(PYTHON));
  const next = await turn(options, (credits) => [credits.balance, credits.freeLeft("lesson"), credits.settle("r1", "completed", 0.99, "EUR"),
    credits.settle("cr-1798000000-1000", "completed", 6, "EUR"), credits.balance, credits.paidText(1000)], { ...at, profile: JSON.parse(PYTHON) });
  assert.deepEqual(next.said, [70, 1, null, 1000, 1070, "✅ Paiement reçu : *+1000 crédits*. Ton solde : *1070 crédits*."]);
});

test("a balance that cannot be read stops the turn: it is never written over", async () => {
  await turn({}, (credits, ctx) => {
    ctx.profile[PROFILE_KEY] = { s: "beaucoup" };
    assert.throws(() => credits.charge("exam"), refused("cannot be read"));
    assert.throws(() => credits.grant(1, "x", "r"), refused("cannot be read"));
    assert.deepEqual(ctx.profile[PROFILE_KEY], { s: "beaucoup" });
    delete ctx.profile[PROFILE_KEY];
  });
});

// ── declaring ────────────────────────────────────────────────────────────────

test("a wrong declaration is said on this machine", () => {
  const prices = { lesson: 5 };
  for (const [options, word] of [[{ prices: {} }, "at least one activity"], [undefined, "at least one activity"], [{ prices: { "Leçon": 5 } }, "lower-case"], [{ prices: { lesson: -1 } }, "whole number"],
    [{ prices: { lesson: 1.5 } }, "whole number"], [{ prices, free: [Free.daily("other")] }, "names an activity"], [{ prices, free: ["lesson"] }, "names an activity"],
    [{ prices, messages: { other: 1 } }, "bubbles"], [{ prices, messages: { lesson: -1 } }, "bubbles"], [{ prices, packs: [100] }, "Pack objects"],
    [{ prices, packs: [new Pack(1, { cfa: 1 }), new Pack(1, { cfa: 2 })] }, "one pack per size"], [{ prices, validityDays: -1 }, "validityDays"],
    [{ prices, language: "it" }, "de, en, es, fr"], [{ prices, roundTo: 0 }, "roundTo"], [{ prices, validity_days: 3 }, "validity_days"]]) {
    assert.throws(() => new Credits(options), refused(word), word);
  }
  for (const [given, word] of [[[10], "needs a price"], [[0, { cfa: 5 }], "whole number of credits"], [[10, { cfa: 5.5 }], "CFA francs"], [[10, { eur: 0 }], "euros above 0"], [[10, { usd: 1 }], "usd"]]) {
    assert.throws(() => new Pack(...given), refused(word), word);
  }
  for (const uses of [0, -1, 10_001, true, 2.5, "3", null, undefined]) assert.throws(() => Free.first("lesson", uses), refused("Free.first"), `${uses}`);
});

test("bot.credits: once per bot, a Credits, and its setting; ctx.credits needs it", () => {
  const bot = new Bot("essai_credits");
  const declared = new Credits({ prices: { lesson: 5, exam: 60 } });
  assert.equal(bot.credits(declared), declared);
  bot.onMessage(() => "ok");
  assert.deepEqual(bot.manifest().reglages, [{ nom: "credits_prix", type: "texte", defaut: "lesson=5 exam=60", description: "Prix en crédits, « activité=prix » (pays=non : pas de plancher par pays)" }]);
  assert.throws(() => bot.credits(declared), (error) => error.code === "invalid_credits" && error.message.includes("once per bot"));
  assert.throws(() => new Bot("essai").credits({ prices: { lesson: 5 } }), (error) => error.code === "invalid_credits" && error.message.includes("takes a Credits"));
  assert.throws(() => new Context().credits, (error) => error.code === "invalid_credits" && error.message.includes("bot.credits(new Credits("));
  // A setting of yours with that name is kept; a full bot says so.
  const own = new Bot("essai", { settings: [new Setting("prix", { default: "lesson=7" })] });
  own.credits(new Credits({ prices: { lesson: 5 }, priceSetting: "prix" }));
  own.onMessage(() => "ok");
  assert.deepEqual(own.manifest().reglages.map((setting) => setting.defaut), ["lesson=7"]);
  const full = new Bot("essai", { settings: Array.from({ length: 20 }, (_, i) => new Setting(`s${i}`, { default: 1 })) });
  assert.throws(() => full.credits(declared), (error) => error.code === "invalid_credits" && error.message.includes("20 settings"));
});

// ── the archive ──────────────────────────────────────────────────────────────

function folder(files) {
  const root = mkdtempSync(join(tmpdir(), "technas-credits-"));
  for (const [name, content] of Object.entries({ "technas.json": JSON.stringify({ nom: "essai", runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

test("credits.mjs travels only when the bot imports it, whatever the file, and runs from the archive", async () => {
  const entry = (more) => `import { Bot, Reply } from "technas/bot";\n${more}export const handle = bot.handle;\n`;
  const without = unzip(await pack(folder({ "bot.mjs": entry('const bot = new Bot("essai");\nbot.onMessage(() => "ok");\n') }), { cache: false }));
  assert.ok(!("node_modules/technas/credits.mjs" in without) && !("./credits" in JSON.parse(without["node_modules/technas/package.json"]).exports));
  const root = folder({ "lib/credits.mjs": 'import { Credits } from "technas/credits";\nexport const credits = new Credits({ prices: { lesson: 5 } });\n',
    "bot.mjs": entry('import { credits } from "./lib/credits.mjs";\nconst bot = new Bot("essai");\nbot.credits(credits);\nbot.onMessage((message, ctx) => ctx.credits.charge("lesson").reply);\n') });
  const files = unzip(await pack(root, { cache: false }));
  const source = readFileSync(new URL("src/credits.mjs", REPO), "utf8");
  assert.equal(files["node_modules/technas/credits.mjs"].toString("utf8"), source);
  assert.equal(JSON.parse(files["node_modules/technas/package.json"]).exports["./credits"], "./credits.mjs");
  assert.deepEqual(source.match(/^import .*$/gm), ['import { BotError, Choice, Reply, Setting } from "./bot.mjs";',
    'import { Asc, Inc, Set as SetFields, Where } from "./db.mjs";', 'import { Product } from "./sales.mjs";']);
  assert.ok("node_modules/technas/db.mjs" in files);
  assert.ok(!/\bimport\(|\brequire\(|\bBuffer\b|\bprocess\b/.test(source));
  assert.equal((await check(root)).manifest.reglages[0].nom, "credits_prix");
  // Where no SDK is installed, as the hosted launcher does.
  const home = folder(files);
  const { handle } = await import(new URL(`file://${join(home, "bot.mjs")}`).href);
  const wire = await handle({ type: "whatsapp.message", text: "x", from: "22890000001", state: {}, profile: {}, settings: { credits_prix: "lesson=8" } }, { function: "essai", version: 1, secrets: {}, log: () => {} });
  assert.ok(wire.actions[0].texte.includes("*8 crédits*"), JSON.stringify(wire));
  const whole = unzip(await pack(root, { cache: false, sdk: true }));
  assert.ok("node_modules/technas/src/credits.mjs" in whole);
});

test("the types name what the module exports", async () => {
  const types = readFileSync(new URL("src/credits.d.mts", REPO), "utf8");
  const untyped = Object.keys(await import("../src/credits.mjs")).filter((name) => !new RegExp(`export declare (class|const|function) ${name}\\b`).test(types));
  assert.deepEqual(untyped, []);
  const members = Object.getOwnPropertyNames(CreditsView.prototype).filter((name) => name !== "constructor" && !new RegExp(`\\b${name}\\(`).test(types));
  assert.deepEqual(members, []);
  const bot = readFileSync(new URL("src/bot.d.mts", REPO), "utf8");
  assert.ok(bot.includes('get credits(): import("./credits.mjs").CreditsView;') && bot.includes('credits(declared: import("./credits.mjs").Credits)'));
});

test("nothing is sold on Telegram: no pack, no button to buy, no payment created", async () => {
  const { Channel } = await import("../src/bot.mjs");
  const bot = new Bot("essai_telegram", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
  bot.credits(new Credits({ prices: { exam: 60 }, packs: PACKS }));
  let created = 0;
  const pay = { payments: { create: async () => { created += 1; return {}; } } };
  let seen;
  bot.onMessage(async (message, ctx) => {
    if (message.channel === Channel.TELEGRAM) {
      seen = [ctx.credits.packs(), ctx.credits.packOf(PACKS[1].id), ctx.credits.packsReply().options.length];
      await assert.rejects(() => ctx.credits.checkout(PACKS[1], { pay, customer: CUSTOMER }), refused("Nothing can be sold on Telegram"));
    }
    return ctx.credits.charge("exam").reply;
  });
  for (const country of ["TG", "FR", null]) {
    const { reply } = await bot.testMessage("x", { channel: Channel.TELEGRAM, country });
    assert.deepEqual([reply.options.map((c) => c.id), seen, created], [[MENU_CHOICE], [[], null, 0], 0]);
  }
  assert.ok((await bot.testMessage("x", { sender: NUMBERS.TG })).reply.options.some((c) => c.id === BUY_CHOICE));
});
