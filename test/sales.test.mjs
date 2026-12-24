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
const ALL = [Channel.WhatsApp, Channel.Instagram, Channel.Messenger, Channel.Telegram];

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
  const turn = await shop().testMessage("exam", { channel: Channel.Telegram });
  assert.deepEqual(turn.wire.actions, [{ type: "paiement", produit: "exam", donnees: { level: "B1" } }]);
  assert.equal(turn.reply.payment.product, "exam");
  assert.deepEqual(turn.reply.texts, []);
});

test("a digital product is refused elsewhere, without a price", async () => {
  for (const [channel, name] of [[Channel.WhatsApp, "WhatsApp"], [Channel.Instagram, "Instagram"], [Channel.Messenger, "Messenger"]]) {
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
  await assert.rejects(bot.testMessage("x", { channel: Channel.Telegram }), ReplyError);
});

test("in production the Stars are off unless Technas says open", async () => {
  const event = { type: "telegram.message", text: "exam", from: "telegram-7", channel: "telegram" };
  const kind = async (sales) => (await shop().handle({ ...event, ...(sales ? { sales: { stars: sales } } : {}) }, {})).actions[0].type;
  assert.deepEqual([await kind(null), await kind("shared_bot"), await kind("open")], ["texte", "texte", "paiement"]);
});

test("a payment and a refund without money", async () => {
  const bot = shop();
  const asked = await bot.testMessage("exam", { channel: Channel.Telegram });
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
  const listed = await bot.testMessage("buy", { channel: Channel.Telegram });
  assert.match(listed.reply.texts[0], /77 Stars/);
  assert.deepEqual(listed.reply.options.map((one) => one.id), ["credits_pack_100"]);
  const asked = await bot.testMessage("x", { choice: "credits_pack_100", channel: Channel.Telegram });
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
const bot = new Bot("shop", { channels: [Channel.WhatsApp, Channel.Telegram] });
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
