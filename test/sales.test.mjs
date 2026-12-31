// Take a payment in a bot: the same table, the same refusals and the same words as technas-python (tests/test_sales.py).
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Channel, Reply, ReplyError } from "../src/bot.mjs";
import { Credits, Pack } from "../src/credits.mjs";
import { createTechnasFunctions, pack, run, saleEvent } from "../src/functions.js";
import { Kind, Product, RefusalReason, SalesError, choose } from "../src/sales.mjs";

const PAGE = "https://pay-api.technas.fr/checkout/0b1c2d3e-aaaa";
const EXAM = new Product("exam", "Mock exam", { description: "Corrected.", stars: 77 });
const BOOK = new Product("book", "Workbook", { kind: Kind.OBJECT });
const CONTACT = { support: "help@example.com", terms: "https://example.com/terms" };
const ALL = [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER, Channel.TELEGRAM];

function shop(products = [EXAM, BOOK], contact = CONTACT) {
  const bot = new Bot("shop", { channels: ALL, language: "en" });
  bot.sell(products, contact);
  bot.onMessage((message, ctx) => {
    const asked = ctx.sales.request(message.text || "exam", { data: { level: "B1" }, payment: ctx.state.page });
    ctx.state.said = asked.reason ?? asked.method;
    return asked.reply;
  });
  bot.onPaid((sale, ctx) => {
    ctx.profile.seen = [...(ctx.profile.seen ?? []), sale.id];
    return Reply.text(`${sale.title}: ${sale.stars} Stars, ${sale.data.level}`);
  });
  bot.onRefunded((sale) => Reply.text(`${sale.title} refunded`));
  return bot;
}

test("the means of each channel", () => {
  for (const [kind, channel, stars, page, expected] of [
    ["digital", "telegram", "open", null, "telegram_stars"], ["digital", "telegram", "stars_off", null, "stars_off"],
    ["digital", "telegram", "shared_bot", null, "shared_bot"], ["digital", "whatsapp", "open", null, "digital_not_allowed"],
    ["digital", "instagram", "open", PAGE, "digital_not_allowed"], ["digital", "messenger", "open", null, "digital_not_allowed"],
    ["object", "telegram", "open", PAGE, "technas_pay"], ["object", "whatsapp", "stars_off", PAGE, "technas_pay"],
    ["appointment", "instagram", "stars_off", PAGE, "technas_pay"], ["object", "whatsapp", "open", null, "no_payment_page"],
    ["object", "whatsapp", "open", "https://elsewhere.example/pay", "no_payment_page"]]) {
    const { method, reason } = choose(new Product("p", "P", { kind, stars: kind === "digital" ? 5 : null }), channel, stars, page);
    assert.equal(method ?? reason, expected, `${kind} ${channel}`);
    assert.notEqual(method === null, reason === null);
  }
  assert.equal(choose(new Product("p", "P"), "telegram", "open").reason, RefusalReason.NO_STAR_PRICE);
  assert.equal(choose(null, "telegram", "open").reason, RefusalReason.UNKNOWN_PRODUCT);
});

test("a digital product on Telegram is an invoice", async () => {
  const turn = await shop().testMessage("exam", { channel: Channel.TELEGRAM });
  assert.deepEqual(turn.wire.actions, [{ type: "paiement", produit: "exam", donnees: { level: "B1" } }]);
  assert.equal(turn.reply.payment.product, "exam");
  assert.deepEqual(turn.reply.texts, []);
});

test("a digital product is refused elsewhere, without a price", async () => {
  for (const [channel, name] of [[Channel.WHATSAPP, "WhatsApp"], [Channel.INSTAGRAM, "Instagram"], [Channel.MESSENGER, "Messenger"]]) {
    const turn = await shop().testMessage("exam", { channel });
    assert.deepEqual([turn.reply.payment, turn.reply.texts, turn.state.said], [null, [`You can't pay here, on ${name}.`], "digital_not_allowed"]);
  }
});

test("an object is paid with Technas Pay everywhere", async () => {
  for (const channel of ALL) {
    const turn = await shop().testMessage("book", { channel, state: { page: PAGE } });
    assert.deepEqual([turn.wire.actions[0].url, turn.state.said], [PAGE, "technas_pay"]);
  }
});

test("a link written by hand is still refused on Telegram", async () => {
  const bot = new Bot("shop", { channels: ALL });
  bot.onMessage(() => Reply.text(`Pay: ${PAGE}`));
  await assert.rejects(bot.testMessage("x", { channel: Channel.TELEGRAM }), ReplyError);
});

test("in production the Stars are off unless Technas says open", async () => {
  const event = { type: "telegram.message", text: "exam", from: "telegram-7", channel: "telegram" };
  const kind = async (sales) => (await shop().handle({ ...event, ...(sales ? { sales: { stars: sales } } : {}) }, {})).actions[0].type;
  assert.deepEqual([await kind(null), await kind("shared_bot"), await kind("open")], ["texte", "texte", "paiement"]);
});

test("a payment and a refund without money", async () => {
  const bot = shop();
  const asked = await bot.testMessage("exam", { channel: Channel.TELEGRAM });
  const paid = await bot.testPaid(asked.reply.payment);
  assert.deepEqual([paid.reply.texts, paid.profile.seen], [["Mock exam: 77 Stars, B1"], ["sale-test"]]);
  assert.deepEqual((await bot.testRefunded("exam", { profile: paid.profile })).reply.texts, ["Mock exam refunded"]);
  await assert.rejects(bot.testPaid("book"), BotError);
});

test("the event of Technas", async () => {
  const answer = await shop().handle(saleEvent("exam", { title: "Mock exam", stars: 77, data: { level: "C1" } }), {});
  assert.deepEqual(answer.actions, [{ type: "texte", texte: "Mock exam: 77 Stars, C1" }]);
});

test("the manifest says it all", () => {
  const manifest = shop().manifest();
  assert.deepEqual(manifest.ventes, {
    produits: [{ id: "exam", titre: "Mock exam", description: "Corrected.", nature: "numerique", etoiles: 77 },
      { id: "book", titre: "Workbook", description: "Workbook", nature: "objet" }],
    aide: "help@example.com", conditions: "https://example.com/terms" });
  assert.ok(["sale.paid", "sale.refunded"].every((event) => manifest.evenements.includes(event)));
});

test("what is refused before the deploy", () => {
  for (const wrong of [() => new Product("Exam", "x"), () => new Product("e", "x".repeat(33)), () => new Product("e", "x", { stars: 0 }),
    () => new Product("e", "x", { kind: Kind.OBJECT, stars: 5 }), () => new Product("e", "x", { photo: "http://x" }),
    () => shop([EXAM], { support: "help@example.com" }), () => shop([EXAM, EXAM])]) assert.throws(wrong, SalesError);
  const bot = new Bot("shop");
  bot.onMessage(() => "x");
  bot.sell([EXAM], CONTACT);
  assert.throws(() => bot.manifest(), /onPaid/);
});

// ── credits in Stars ──

function tutor() {
  const bot = new Bot("tutor", { channels: ALL, language: "en" });
  bot.credits(new Credits({ prices: { exam: 60 }, packs: [new Pack(100, { cfa: 500, eur: 0.99, stars: 77 }), new Pack(50, { cfa: 250 })], language: "en" }));
  bot.sell([], CONTACT);
  bot.onMessage(async (message, ctx) => {
    const wanted = ctx.credits.packOf(message.choice);
    return wanted ? ctx.credits.checkout(wanted) : ctx.credits.packsReply();
  });
  return bot;
}

test("a pack in Stars is credited once and taken back once", async () => {
  const bot = tutor();
  const listed = await bot.testMessage("buy", { channel: Channel.TELEGRAM });
  assert.match(listed.reply.texts[0], /77 Stars/);
  assert.deepEqual(listed.reply.options.map((one) => one.id), ["credits_pack_100"]);
  const asked = await bot.testMessage("x", { choice: "credits_pack_100", channel: Channel.TELEGRAM });
  const paid = await bot.testPaid(asked.reply.payment);
  assert.equal(paid.profile._cr.s, 100);
  const again = await bot.testPaid(asked.reply.payment, { profile: paid.profile });
  assert.equal(again.profile._cr.s, 100);
  const back = await bot.testRefunded(asked.reply.payment, { profile: again.profile });
  assert.equal(back.profile._cr.s, 0);
  assert.equal((await bot.testRefunded(asked.reply.payment, { profile: back.profile })).profile._cr.s, 0);
});

test("the packs elsewhere do not change", async () => {
  const { reply } = await tutor().testMessage("buy", { country: "TG" });
  assert.match(reply.texts[0], /500 FCFA/);
  assert.doesNotMatch(reply.texts[0], /Stars/);
  assert.equal(tutor().manifest().ventes.produits[0].titre, "100 credits");
});

// ── the archive, and outside the bot ──

const CODE = `import { Bot, Channel, Reply } from "technas/bot";
import { Product } from "technas/sales";
const bot = new Bot("shop", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
bot.sell([new Product("exam", "Mock exam", { stars: 77 })], { support: "help@example.com", terms: "https://example.com/terms" });
bot.onMessage((message, ctx) => ctx.sales.request("exam").reply);
bot.onPaid((sale) => Reply.text("Paid " + sale.stars));
export const handle = bot.handle;
`;

test("the bot travels with technas/sales and is played on this machine", async () => {
  const folder = mkdtempSync(join(tmpdir(), "sales-"));
  writeFileSync(join(folder, "bot.mjs"), CODE);
  writeFileSync(join(folder, "package.json"), '{"type":"module"}');
  writeFileSync(join(folder, "technas.json"), '{"nom":"shop","runtime":"node","entree":"bot.mjs"}');
  assert.ok((await pack(folder)).length > 0);
  const asked = await run(folder, { type: "telegram.message", text: "exam", from: "telegram-7" });
  assert.deepEqual(asked.response?.actions, [{ type: "paiement", produit: "exam" }], asked.logs);
  const paid = await run(folder, saleEvent("exam", { stars: 77 }));
  assert.deepEqual(paid.response?.actions, [{ type: "texte", texte: "Paid 77" }], paid.logs);
});

test("the switch, the refund, the history and the receipt", async () => {
  const calls = [];
  const client = (body, status = 200) => createTechnasFunctions({ secret: "tps_test_pk_x.whsec_y", baseUrl: "https://api.test", fetch: async (url, init) => {
    calls.push([init.method, url.pathname + url.search, init.body ? JSON.parse(init.body) : null]);
    return new Response(body instanceof Uint8Array ? body : JSON.stringify(body), { status });
  } });
  const shopSales = client({ stars: true, can_enable: true, products: [{ id: "exam" }], support: "h@x.co", terms: null });
  assert.equal((await shopSales.sales.open("shop")).stars, true);
  await shopSales.sales.close("shop");
  assert.equal((await shopSales.sales.get("shop")).products[0].id, "exam");
  const sale = "a".repeat(32);
  assert.equal((await client({ id: sale, amount: 77, status: "refunded" }).sales.refund("shop", sale)).status, "refunded");
  await assert.rejects(client({}).sales.refund("shop", "../x"), { code: "sale_not_found" });
  const page = await client({ items: [{ id: "x", amount: 7 }], next_cursor: "n" }).sales.history({ bot: "shop", limit: 1 });
  assert.deepEqual([page.items[0].amount, page.nextCursor], [7, "n"]);
  const pdf = await client(new TextEncoder().encode("%PDF-1.7")).sales.receipt("0b5e2f7c-1a2b-4c3d-8e9f-0123456789ab");
  assert.equal(new TextDecoder().decode(pdf), "%PDF-1.7");
  assert.deepEqual(calls.map((one) => one.slice(0, 2).join(" ")), ["PUT /v1/functions/shop/sales", "PUT /v1/functions/shop/sales", "GET /v1/functions/shop/sales",
    `POST /v1/functions/shop/sales/${sale}/refund`, "GET /v1/star-sales?bot=shop&limit=1", "GET /v1/star-sales/0b5e2f7c-1a2b-4c3d-8e9f-0123456789ab/receipt.pdf?lang=fr"]);
  await assert.rejects(client({ code: "stars_not_available", message: "Not open yet" }, 409).sales.open("shop"), { code: "stars_not_available" });
});

// ── Technas Chat: the packs in francs and euros ──

const ME = "tc-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c";

function chatTutor(channels = [Channel.WHATSAPP, Channel.TECHNAS_CHAT]) {
  const bot = new Bot("tutor", { channels, language: "en" });
  bot.credits(new Credits({ prices: { exam: 60 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 }), new Pack(50, { cfa: 250 }), new Pack(9, { eur: 0.999 })], language: "en" }));
  bot.onMessage(async (message, ctx) => {
    const pack = ctx.credits.packOf(message.choice);
    return pack ? await ctx.credits.checkout(pack) : ctx.credits.packsReply();
  });
  return bot;
}

test("the packs of a bot of Technas Chat are products in money", () => {
  const manifest = chatTutor().manifest();
  assert.deepEqual(manifest.ventes, { produits: [
    { id: "credits_pack_100", titre: "100 credits", description: "100 credits", nature: "numerique", prix: { cfa: 500, eur: "0.99" } },
    { id: "credits_pack_50", titre: "50 credits", description: "50 credits", nature: "numerique", prix: { cfa: 250 } }] });
  assert.ok(manifest.evenements.includes("sale.paid") && manifest.evenements.includes("sale.refunded"));
  assert.equal(chatTutor([Channel.WHATSAPP]).manifest().ventes, undefined);
});

test("in Technas Chat the packs are listed, then paid with the button", async () => {
  const listed = await chatTutor().testMessage("buy", { channel: Channel.TECHNAS_CHAT });
  assert.match(listed.reply.texts[0], /500 FCFA \/ 0,99 €/);
  const asked = await chatTutor().testMessage("", { choice: "credits_pack_50", channel: Channel.TECHNAS_CHAT });
  assert.equal(asked.reply.payment.product, "credits_pack_50");
  assert.equal(asked.reply.payment.url ?? null, null);
});

test("until Technas Chat sells, nothing changes there", async () => {
  const event = { type: "technas_chat.message", from: ME, text: "buy", channel: "technas_chat" };
  const closed = JSON.stringify(await chatTutor().handle(event, {}));
  const open = JSON.stringify(await chatTutor().handle({ ...event, sales: { stars: "stars_off", technas_chat: "open" } }, {}));
  assert.ok(!closed.includes("FCFA") && closed.includes("0,99"), closed);
  assert.ok(open.includes("500 FCFA / 0,99"), open);
});

test("the bot knows that a sale in Technas Chat is a test", async () => {
  const seen = [];
  const bot = new Bot("tutor", { channels: [Channel.TECHNAS_CHAT] });
  bot.sell([new Product("exam", "Exam", { cfa: 500 })], CONTACT);
  bot.onPaid(() => Reply.text("ok"));
  bot.onMessage((message, ctx) => {
    seen.push(ctx.sales.test);
    return Reply.text("ok");
  });
  const event = { type: "technas_chat.message", from: ME, text: "buy", channel: "technas_chat" };
  for (const sales of [{ technas_chat: "open", technas_chat_test: true }, { technas_chat: "open" }, { technas_chat: "open", technas_chat_test: "yes" }]) {
    await bot.handle({ ...event, sales: { stars: "stars_off", ...sales } }, {});
  }
  assert.deepEqual(seen, [true, false, false]);
  await bot.testMessage("buy", { channel: Channel.TECHNAS_CHAT });
  assert.equal(seen.at(-1), true);
});

test("a pack paid in money is credited once and taken back once", async () => {
  const bot = chatTutor();
  const paid = await bot.testPaid("credits_pack_100", { sender: ME });
  const again = await bot.testPaid("credits_pack_100", { sender: ME, profile: paid.profile });
  assert.deepEqual([paid.profile._cr.s, again.profile._cr.s], [100, 100]);
  assert.equal((await bot.testRefunded("credits_pack_100", { sender: ME, profile: again.profile })).profile._cr.s, 0);
});

test("the sale in money says its amount and no Star", async () => {
  const seen = [];
  const bot = chatTutor();
  bot.onPaid((sale) => { seen.push([sale.amount, sale.currency, sale.stars, sale.sender]); return Reply.text("ok"); });
  await bot.handle(saleEvent("credits_pack_100", { amount: "0.99", currency: "EUR", sender: ME }), {});
  await bot.handle(saleEvent("credits_pack_100", { stars: 77 }), {});
  assert.deepEqual(seen.map((one) => one.slice(0, 3)), [["0.99", "EUR", 0], ["77", "XTR", 77]]);
  assert.equal(seen[0][3], ME);
});

test("a price in money refused before the deploy", () => {
  for (const wrong of [{ cfa: 0 }, { cfa: 1_000_001 }, { cfa: 1.5 }, { eur: 0.999 }, { eur: 0 }, { cfa: 5, kind: Kind.OBJECT }]) {
    assert.throws(() => new Product("e", "x", wrong), SalesError);
  }
});
