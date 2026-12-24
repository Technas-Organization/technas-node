// 0.10.0: a payment is written with objects. Money (an amount and its currency), Currency, Customer,
// Country and PaymentMethod; what each one refuses; the request that leaves for each form; and the
// form of before (a bare number, a plain object), which must send the very request of 0.9.0.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { pack } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { VERSION, createTechnas } from "../src/index.js";
import { Country, Currency, Customer, Money, PaymentMethod, TechnasPayError, createPay } from "../src/pay.js";
import { technas, unzip } from "./helpers.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const tmp = mkdtempSync(join(tmpdir(), "technas-pay-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const { NODE_TEST_CONTEXT, ...ENV } = process.env;
const read = (name) => readFileSync(join(REPO, name), "utf8");

const PAYMENT = { id: "9c1f0a10-2222-4333-8444-555566667777", status: "pending", reference: "order-42", amount: 5000, currency: "XOF", mode: "test",
  checkout_url: "https://pay.example.com/p/1" };

// A payment service that answers nothing but notes what it was asked: the path and the body, as text.
function service() {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ path: new URL(url).pathname, body: init.body });
    return new Response(JSON.stringify(PAYMENT), { status: 200 });
  };
  return { seen, fetch, pay: createPay({ secret: SECRET, fetch }) };
}
const body = async (input) => {
  const s = service();
  await s.pay.payments.create(input);
  assert.deepEqual(s.seen.map((r) => r.path), ["/v1/payments"]);
  return s.seen[0].body;
};
const refused = (make, code) => {
  let error;
  try {
    make();
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof TechnasPayError, `nothing was refused, or not with a TechnasPayError: ${error}`);
  assert.deepEqual([error.code, error.status], [code, 0]);
  return error.message;
};
const rejected = async (promise, code) => {
  const error = await promise.then(() => assert.fail("should have been refused"), (e) => e);
  assert.ok(error instanceof TechnasPayError, String(error?.stack ?? error));
  assert.equal(error.code, code);
  return error.message;
};

const AWA = { email: "awa@example.com", name: "Awa", phone: "+22890000000" };
const BASE = { reference: "order-42", returnUrl: "https://example.com/merci" };

// ---- The constants --------------------------------------------------------------------------------

test("Currency: the currencies the payment service knows, each with its decimals, and nothing else", () => {
  assert.deepEqual(Object.fromEntries(Object.values(Currency).map((c) => [c.code, c.decimals])), {
    XOF: 0, XAF: 0,
    GHS: 2, NGN: 2, KES: 2, GNF: 0, CDF: 2, RWF: 0, UGX: 0, TZS: 2, ZMW: 2, MWK: 2, MZN: 2, SLE: 2,
    BIF: 0, CLP: 0, DJF: 0, JPY: 0, KMF: 0, KRW: 0, MGA: 0, PYG: 0, VND: 0, VUV: 0, XPF: 0,
    BHD: 3, JOD: 3, KWD: 3, OMR: 3, TND: 3,
    EUR: 2, USD: 2,
  });
  for (const [name, currency] of Object.entries(Currency)) {
    assert.ok(currency instanceof Currency && Object.isFrozen(currency));
    assert.deepEqual([currency.code, String(currency), JSON.stringify(currency)], [name, name, `"${name}"`]);
  }
  assert.deepEqual([Currency.EUR.decimals, Currency.XOF.decimals, Currency.TND.decimals], [2, 0, 3]);
  // What a person reads after an amount: FCFA for the two CFA francs, the code for every other currency.
  assert.deepEqual([Currency.XOF.label, Currency.XAF.label, Currency.EUR.label], ["FCFA", "FCFA", "EUR"]);
  for (const currency of Object.values(Currency)) assert.equal(currency.label, ["XOF", "XAF"].includes(currency.code) ? "FCFA" : currency.code);
  assert.ok(Object.isFrozen(Currency));
  assert.equal(refused(() => new Currency("ABC", 2), "invalid_request"), "A currency is one of the Currency constants, e.g. Currency.XOF: it is not built with new.");
});

test("Country: the CFA franc zone gives its currency, the other countries give none", () => {
  assert.deepEqual(Object.fromEntries(Object.values(Country).map((c) => [c.code, c.currency?.code ?? null])), {
    BJ: "XOF", BF: "XOF", CI: "XOF", GW: "XOF", ML: "XOF", NE: "XOF", SN: "XOF", TG: "XOF",
    CM: "XAF", CF: "XAF", CG: "XAF", GA: "XAF", GQ: "XAF", TD: "XAF",
    GH: null, NG: null, KE: null, GN: null, CD: null, RW: null, UG: null, TZ: null, ZM: null, MW: null, MZ: null, SL: null,
  });
  assert.equal(Country.TG.currency, Currency.XOF);
  assert.equal(Country.CM.currency, Currency.XAF);
  assert.equal(Country.GH.currency, null);
  for (const [name, country] of Object.entries(Country)) assert.deepEqual([country.code, String(country), Object.isFrozen(country)], [name, name, true]);
  assert.ok(Object.isFrozen(Country));
  assert.equal(refused(() => new Country("FR", null), "invalid_request"), "A country is one of the Country constants, e.g. Country.TG: it is not built with new.");
});

test("PaymentMethod: the two values of the method option", () => {
  assert.deepEqual({ ...PaymentMethod }, { MobileMoney: "mobile_money", Card: "card" });
  assert.ok(Object.isFrozen(PaymentMethod));
});

// ---- Money ----------------------------------------------------------------------------------------

test("Money: an amount in the main unit and its currency, frozen, written as a person reads it", () => {
  const price = new Money(5000, Currency.XOF);
  assert.deepEqual([price.amount, price.currency, String(price), `${price}`, price.toString()], [5000, Currency.XOF, "5 000 FCFA", "5 000 FCFA", "5 000 FCFA"]);
  assert.ok(Object.isFrozen(price));
  assert.throws(() => { "use strict"; price.amount = 1; }, TypeError);
  assert.equal(String(new Money(12.5, Currency.EUR)), "12.50 EUR");
  assert.equal(String(new Money("12.50", Currency.EUR)), "12.50 EUR");
  assert.equal(new Money("12.50", Currency.EUR).amount, 12.5);
  assert.equal(String(new Money(1234567, Currency.XAF)), "1 234 567 FCFA");
  assert.equal(String(new Money(999, Currency.XOF)), "999 FCFA");
  // The ISO code stays in the object, in its JSON and in the request.
  assert.deepEqual([price.currency.code, JSON.stringify(price)], ["XOF", '{"amount":5000,"currency":"XOF"}']);
  assert.equal(String(new Money(1234.5, Currency.USD)), "1 234.50 USD");
  assert.equal(String(new Money("1.234", Currency.TND)), "1.234 TND");
  // What falls exactly on the decimals is accepted, however it is written.
  assert.equal(new Money("5000.0", Currency.XOF).amount, 5000);
  assert.equal(new Money("12.500", Currency.EUR).amount, 12.5);
  assert.equal(new Money(0.3, Currency.EUR).amount, 0.3);
  assert.equal(new Money(19.99, Currency.EUR).amount, 19.99);
  // Never multiplied by 100.
  assert.equal(new Money(12.5, Currency.EUR).amount, 12.5);
});

test("Money.cfa: CFA francs without a currency of their own, a whole number", () => {
  const price = Money.cfa(5000);
  assert.ok(price instanceof Money && Object.isFrozen(price));
  assert.deepEqual([price.amount, price.currency, String(price)], [5000, null, "5 000 FCFA"]);
  assert.equal(Money.cfa("5000").amount, 5000);
  assert.equal(refused(() => Money.cfa(5000.5), "invalid_amount"),
    "An amount in CFA francs is a whole number, received 5000.5. Amounts are in the main unit, never multiplied by 100: 5000 is 5 000 CFA francs.");
  assert.equal(refused(() => Money.cfa(0), "invalid_amount"), "The amount is greater than zero, e.g. Money.cfa(5000), received 0.");
  assert.equal(refused(() => Money.cfa(true), "invalid_amount"), "The amount is a number or a decimal string, e.g. Money.cfa(5000), received true.");
});

test("Money: every refusal, with its sentence", () => {
  const cases = [
    [() => new Money(0, Currency.XOF), "The amount is greater than zero, e.g. new Money(5000, Currency.XOF), received 0."],
    [() => new Money(-5, Currency.XOF), "The amount is greater than zero, e.g. new Money(5000, Currency.XOF), received -5."],
    [() => new Money("-12.50", Currency.EUR), 'The amount is greater than zero, e.g. new Money("12.50", Currency.EUR), received "-12.50".'],
    [() => new Money(true, Currency.XOF), "The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received true."],
    [() => new Money(null, Currency.XOF), "The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received null."],
    [() => new Money(undefined, Currency.XOF), "The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received undefined."],
    [() => new Money(NaN, Currency.XOF), "The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received NaN."],
    [() => new Money(Infinity, Currency.EUR), 'The amount is a number or a decimal string, e.g. new Money("12.50", Currency.EUR), received Infinity.'],
    [() => new Money("5 000", Currency.XOF), 'The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received "5 000".'],
    [() => new Money("12,50", Currency.EUR), 'The amount is a number or a decimal string, e.g. new Money("12.50", Currency.EUR), received "12,50".'],
    [() => new Money("", Currency.XOF), 'The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received "".'],
    [() => new Money(5000n, Currency.XOF), "The amount is a number or a decimal string, e.g. new Money(5000, Currency.XOF), received 5000n."],
    [() => new Money(5000.5, Currency.XOF),
      "An amount in XOF is a whole number, received 5000.5. Amounts are in the main unit, never multiplied by 100: 5000 is 5 000 XOF."],
    [() => new Money("5000.5", Currency.XAF),
      'An amount in XAF is a whole number, received "5000.5". Amounts are in the main unit, never multiplied by 100: 5000 is 5 000 XAF.'],
    [() => new Money(12.505, Currency.EUR), 'An amount in EUR has 2 decimals at most, received 12.505. Round it yourself, or give it as a string, e.g. "12.50".'],
    [() => new Money("12.505", Currency.EUR), 'An amount in EUR has 2 decimals at most, received "12.505". Round it yourself, or give it as a string, e.g. "12.50".'],
    [() => new Money(0.1 + 0.2, Currency.EUR),
      'An amount in EUR has 2 decimals at most, received 0.30000000000000004. Round it yourself, or give it as a string, e.g. "12.50".'],
    [() => new Money(1.2345, Currency.TND), 'An amount in TND has 3 decimals at most, received 1.2345. Round it yourself, or give it as a string, e.g. "12.50".'],
    [() => new Money(5000, "XOF"), 'The currency of a Money is a Currency constant, e.g. new Money(5000, Currency.XOF), received "XOF". '
      + "For CFA francs whose currency follows the country of the customer: Money.cfa(5000)."],
    [() => new Money(5000), "The currency of a Money is a Currency constant, e.g. new Money(5000, Currency.XOF), received undefined. "
      + "For CFA francs whose currency follows the country of the customer: Money.cfa(5000)."],
    [() => new Money(5000, Country.TG), 'The currency of a Money is a Currency constant, e.g. new Money(5000, Currency.XOF), received "TG". '
      + "For CFA francs whose currency follows the country of the customer: Money.cfa(5000)."],
  ];
  for (const [make, sentence] of cases) assert.equal(refused(make, "invalid_amount"), sentence);
});

// ---- Customer -------------------------------------------------------------------------------------

test("Customer: the person who pays, frozen, as the payment service reads it", () => {
  const awa = new Customer({ email: " awa@example.com ", name: " Awa ", phone: "+22890000000", country: Country.TG });
  assert.deepEqual([awa.email, awa.name, awa.phone, awa.country], ["awa@example.com", "Awa", "+22890000000", Country.TG]);
  assert.ok(Object.isFrozen(awa));
  assert.deepEqual(awa.toJSON(), { email: "awa@example.com", name: "Awa", phone: "+22890000000", country: "TG" });
  const bare = new Customer({ email: "awa@example.com", name: "Awa", phone: null, country: undefined });
  assert.deepEqual([bare.phone, bare.country, JSON.stringify(bare)], [null, null, '{"email":"awa@example.com","name":"Awa"}']);
  assert.equal(new Customer({ email: "awa@example.com", name: "x".repeat(120) }).name.length, 120);
  assert.equal(new Customer({ email: "awa@example.com", name: "Awa", phone: "+1234567" }).phone, "+1234567");
  assert.equal(new Customer({ email: "awa@example.com", name: "Awa", phone: "+123456789012345" }).phone, "+123456789012345");
  // A country that has no constant here: its two letters. The two letters of a constant give the constant.
  const paris = new Customer({ email: "awa@example.com", name: "Awa", country: " fr " });
  assert.deepEqual([paris.country, paris.toJSON().country], ["FR", "FR"]);
  assert.equal(new Customer({ email: "awa@example.com", name: "Awa", country: "tg" }).country, Country.TG);
});

test("Customer: every refusal, with its sentence", () => {
  const example = 'new Customer({ email: "awa@example.com", name: "Awa" })';
  const ok = { email: "awa@example.com", name: "Awa" };
  const cases = [
    [() => new Customer(), `A customer is built with an object: ${example}, received undefined.`],
    [() => new Customer("awa@example.com"), `A customer is built with an object: ${example}, received "awa@example.com".`],
    [() => new Customer({ ...ok, mail: "x" }), `Unknown field \`mail\`: a customer takes email, name, phone and country, e.g. ${example}.`],
    [() => new Customer({ name: "Awa" }), '`email` is the e-mail address of the customer, e.g. "awa@example.com", received undefined.'],
    [() => new Customer({ ...ok, email: "awa" }), '`email` is the e-mail address of the customer, e.g. "awa@example.com", received "awa".'],
    [() => new Customer({ ...ok, email: "awa @example.com" }), '`email` is the e-mail address of the customer, e.g. "awa@example.com", received "awa @example.com".'],
    [() => new Customer({ email: ok.email }), "`name` is the name of the customer, 1 to 120 characters, received undefined."],
    [() => new Customer({ ...ok, name: "  " }), '`name` is the name of the customer, 1 to 120 characters, received "  ".'],
    [() => new Customer({ ...ok, name: "x".repeat(121) }), `\`name\` is the name of the customer, 1 to 120 characters, received "${"x".repeat(60)}…".`],
    [() => new Customer({ ...ok, phone: "22890000000" }), '`phone` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received "22890000000".'],
    [() => new Customer({ ...ok, phone: "+228 90 00 00 00" }),
      '`phone` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received "+228 90 00 00 00".'],
    [() => new Customer({ ...ok, phone: "+123456" }), '`phone` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received "+123456".'],
    [() => new Customer({ ...ok, phone: "+1234567890123456" }),
      '`phone` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received "+1234567890123456".'],
    [() => new Customer({ ...ok, phone: "+0123456789" }), '`phone` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received "+0123456789".'],
    [() => new Customer({ ...ok, phone: 22890000000 }), '`phone` is a number in international form, "+" then 7 to 15 digits, e.g. "+22890000000", received 22890000000.'],
    [() => new Customer({ ...ok, country: "Togo" }), '`country` is a Country constant, e.g. Country.TG, or the two letters of a country that has no constant here, received "Togo".'],
    [() => new Customer({ ...ok, country: Currency.XOF }), '`country` is a Country constant, e.g. Country.TG, or the two letters of a country that has no constant here, received "XOF".'],
  ];
  for (const [make, sentence] of cases) assert.equal(refused(make, "invalid_request"), sentence);
});

// ---- The request that leaves ----------------------------------------------------------------------

test("the form of before sends the very request of 0.9.0: a bare number, a plain object, strings", async () => {
  // Each body below was read from the 0.9.0 package, byte for byte.
  assert.equal(await body({ ...BASE, amount: 5000, customer: AWA }),
    '{"amount":5000,"reference":"order-42","customer":{"email":"awa@example.com","name":"Awa","phone":"+22890000000"},"return_url":"https://example.com/merci","metadata":{}}');
  assert.equal(await body({ ...BASE, amount: 5000, customer: { email: "awa@example.com", name: "Awa", country: "tg" }, description: "d", metadata: { a: 1 } }),
    '{"amount":5000,"currency":"XOF","reference":"order-42","customer":{"email":"awa@example.com","name":"Awa","country":"tg"},"return_url":"https://example.com/merci","description":"d","metadata":{"a":1}}');
  assert.equal(await body({ ...BASE, amount: 12.5, currency: "eur", method: "card", customer: { email: "awa@example.com", name: "Awa" }, askCountry: true, allowedCountries: ["TG"] }),
    '{"amount":12.5,"method":"card","currency":"EUR","reference":"order-42","customer":{"email":"awa@example.com","name":"Awa"},"return_url":"https://example.com/merci","metadata":{},"allowed_countries":["TG"],"ask_country":true}');
  // Untouched: the thin client receives the very object.
  const s = service();
  let received;
  s.pay.client.askForPayment = async (input) => { received = input; return PAYMENT; };
  const input = { ...BASE, amount: 5000, customer: AWA };
  await s.pay.payments.create(input);
  assert.equal(received, input);
  // The refusals of before are the refusals of now, with nothing sent.
  const fresh = service();
  await rejected(fresh.pay.payments.create({ ...BASE, amount: 12.5, customer: AWA }), "invalid_amount");
  await rejected(fresh.pay.payments.create({ ...BASE, amount: 5000, method: "card", customer: AWA }), "currency_required");
  assert.deepEqual([s.seen, fresh.seen], [[], []]);
});

test("new Money(5000, Currency.XOF): the currency is sent as it is written", async () => {
  const awa = new Customer({ ...AWA, country: Country.TG });
  assert.equal(await body({ ...BASE, amount: new Money(5000, Currency.XOF), customer: awa }),
    '{"amount":5000,"currency":"XOF","reference":"order-42","customer":{"email":"awa@example.com","name":"Awa","phone":"+22890000000","country":"TG"},"return_url":"https://example.com/merci","metadata":{}}');
  // The written currency wins over the country: XAF for a customer in Togo is sent as XAF.
  assert.equal(JSON.parse(await body({ ...BASE, amount: new Money(5000, Currency.XAF), customer: awa })).currency, "XAF");
  // A Money with a plain object, and a plain object that holds a Country.
  assert.equal(await body({ ...BASE, amount: new Money(5000, Currency.XOF), customer: AWA }),
    '{"amount":5000,"currency":"XOF","reference":"order-42","customer":{"email":"awa@example.com","name":"Awa","phone":"+22890000000"},"return_url":"https://example.com/merci","metadata":{}}');
  assert.deepEqual(JSON.parse(await body({ ...BASE, amount: 5000, customer: { ...AWA, country: Country.CM } })).customer, { ...AWA, country: "CM" });
  // The same request as the bare number with currency: "XOF".
  assert.equal(await body({ ...BASE, amount: new Money(5000, Currency.XOF), customer: AWA }), await body({ ...BASE, amount: 5000, currency: "XOF", customer: AWA }));
});

test("Money.cfa(5000): no currency of its own, exactly what the bare number does", async () => {
  // Without a country: no currency leaves, the payer chooses on the payment page.
  const without = await body({ ...BASE, amount: Money.cfa(5000), customer: new Customer(AWA) });
  assert.equal(without, '{"amount":5000,"reference":"order-42","customer":{"email":"awa@example.com","name":"Awa","phone":"+22890000000"},"return_url":"https://example.com/merci","metadata":{}}');
  assert.equal(without, await body({ ...BASE, amount: 5000, customer: AWA }));
  // With a country of the CFA franc zone: its currency.
  const togo = await body({ ...BASE, amount: Money.cfa(5000), customer: new Customer({ ...AWA, country: Country.TG }) });
  assert.equal(togo, '{"amount":5000,"currency":"XOF","reference":"order-42","customer":{"email":"awa@example.com","name":"Awa","phone":"+22890000000","country":"TG"},"return_url":"https://example.com/merci","metadata":{}}');
  assert.equal(togo, await body({ ...BASE, amount: 5000, customer: { ...AWA, country: "TG" } }));
  assert.equal(JSON.parse(await body({ ...BASE, amount: Money.cfa(5000), customer: new Customer({ ...AWA, country: Country.CM }) })).currency, "XAF");
  // With a country outside the zone: no currency leaves, the payment service decides.
  assert.equal("currency" in JSON.parse(await body({ ...BASE, amount: Money.cfa(5000), customer: new Customer({ ...AWA, country: Country.GH }) })), false);
});

test("new Money(12.5, Currency.EUR) by card: decimals, never multiplied by 100", async () => {
  const awa = new Customer({ email: "awa@example.com", name: "Awa" });
  const expected = '{"amount":12.5,"method":"card","currency":"EUR","reference":"order-42","customer":{"email":"awa@example.com","name":"Awa"},"return_url":"https://example.com/merci","metadata":{}}';
  assert.equal(await body({ ...BASE, amount: new Money(12.5, Currency.EUR), method: PaymentMethod.CARD, customer: awa }), expected);
  assert.equal(await body({ ...BASE, amount: new Money("12.50", Currency.EUR), method: "card", customer: awa }), expected);
  assert.equal(JSON.parse(await body({ ...BASE, amount: new Money(5000, Currency.XOF), method: PaymentMethod.MOBILE_MONEY, customer: awa })).method, undefined, "the default is not sent");
  // By card the currency is always written: Money.cfa and the bare number are refused as before, nothing is sent.
  const s = service();
  await rejected(s.pay.payments.create({ ...BASE, amount: Money.cfa(5000), method: PaymentMethod.CARD, customer: awa }), "currency_required");
  await rejected(s.pay.payments.create({ ...BASE, amount: 5000, method: PaymentMethod.CARD, customer: awa }), "currency_required");
  // By mobile money an amount is a whole number, whatever the currency.
  assert.equal(await rejected(s.pay.payments.create({ ...BASE, amount: new Money(12.5, Currency.EUR), customer: awa }), "invalid_amount"),
    "payments.create: by mobile money an amount is a whole number, received 12.50 EUR. Decimals are for a card payment: method: PaymentMethod.CARD.");
  assert.equal(await rejected(s.pay.balance.topUp({ amount: new Money(12.5, Currency.EUR) }), "invalid_amount"),
    "balance.topUp: by mobile money an amount is a whole number, received 12.50 EUR. Decimals are for a card payment: method: PaymentMethod.CARD.");
  assert.deepEqual(s.seen, []);
});

test("a currency written twice must be the same: refused before any call", async () => {
  const s = service();
  const price = new Money(5000, Currency.XOF);
  assert.equal(await rejected(s.pay.payments.create({ ...BASE, amount: price, currency: "XAF", customer: AWA }), "invalid_request"),
    "payments.create: the amount is in XOF and `currency` says XAF. Write the currency once, in the Money, and leave `currency` out.");
  assert.equal(await rejected(s.pay.payments.create({ ...BASE, amount: price, currency: Currency.EUR, customer: AWA }), "invalid_request"),
    "payments.create: the amount is in XOF and `currency` says EUR. Write the currency once, in the Money, and leave `currency` out.");
  assert.deepEqual(s.seen, []);
  // The same currency twice is one currency.
  for (const currency of ["XOF", " xof ", Currency.XOF]) assert.equal(JSON.parse(await body({ ...BASE, amount: price, currency, customer: AWA })).currency, "XOF");
  // The option alone, as a constant, with a bare number or Money.cfa.
  assert.equal(JSON.parse(await body({ ...BASE, amount: 5000, currency: Currency.XAF, customer: AWA })).currency, "XAF");
  assert.equal(JSON.parse(await body({ ...BASE, amount: Money.cfa(5000), currency: Currency.XAF, customer: AWA })).currency, "XAF");
});

test("balance.topUp takes a Money, and always names its currency", async () => {
  const s = service();
  await s.pay.balance.topUp({ amount: 5000, currency: "XOF", returnUrl: "https://example.com/merci" });
  await s.pay.balance.topUp({ amount: new Money(5000, Currency.XOF), returnUrl: "https://example.com/merci" });
  await s.pay.balance.topUp({ amount: Money.cfa(5000), currency: Currency.XAF });
  assert.deepEqual(s.seen.map((r) => r.path), Array(3).fill("/v1/balance/top-ups"));
  // The first body is the one of 0.9.0.
  assert.equal(s.seen[0].body, '{"amount":5000,"currency":"XOF","return_url":"https://example.com/merci"}');
  assert.equal(s.seen[1].body, s.seen[0].body);
  assert.equal(s.seen[2].body, '{"amount":5000,"currency":"XAF"}');
  assert.equal(await rejected(s.pay.balance.topUp({ amount: Money.cfa(5000) }), "invalid_request"),
    "balance.topUp: a top-up names its currency, e.g. new Money(5000, Currency.XOF). Money.cfa(…) has none: it follows the country of a customer, and a top-up has no customer.");
  assert.equal(await rejected(s.pay.balance.topUp({ amount: new Money(5000, Currency.XOF), currency: "XAF" }), "invalid_request"),
    "balance.topUp: the amount is in XOF and `currency` says XAF. Write the currency once, in the Money, and leave `currency` out.");
  assert.equal(s.seen.length, 3);
});

test("the full client pays with the same objects", async () => {
  const s = service();
  const t = createTechnas({ secret: SECRET, fetch: s.fetch });
  const payment = await t.pay.payments.create({ ...BASE, amount: new Money(5000, Currency.XOF), customer: new Customer(AWA) });
  // What create returns has not changed.
  assert.deepEqual([payment.checkoutUrl, payment.amount, payment.currency], ["https://pay.example.com/p/1", 5000, "XOF"]);
  assert.equal(JSON.parse(s.seen[0].body).currency, "XOF");
});

// ---- The complete model: init --more --------------------------------------------------------------

const PAY_LINE = "ANSWER ";
// The hosted launcher, in a folder where nothing is installed: the archive is all there is. The payment
// service is a stand-in that prints what it was asked.
const LAUNCHER = `
import { pathToFileURL } from "node:url";
const [entry, event] = process.argv.slice(2);
globalThis.fetch = async (url, init) => {
  console.log("ASKED " + new URL(url).pathname + " " + init.body);
  return new Response(JSON.stringify(${JSON.stringify(PAYMENT)}), { status: 200 });
};
const ctx = { function: "boutique", version: 1, secrets: { TECHNAS_SECRET: ${JSON.stringify(SECRET)} }, deadline: Date.now() + 5000, log: (...parts) => console.log("LOG " + parts.join(" ")) };
Object.defineProperty(ctx, "secrets", { enumerable: false });
const loaded = await import(pathToFileURL(entry).href);
console.log("${PAY_LINE}" + JSON.stringify(await loaded.handle(JSON.parse(event), ctx)));
`;

test("init --more: the payment line is a Money and a Customer, played here and as the hosted bot", async () => {
  // A folder where `technas` is NOT installed: the command finds `technas/bot` and `technas/pay` by itself.
  const root = join(tmp, "boutique");
  let r = await technas(["init", root, "--more"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  const source = readFileSync(join(root, "bot.mjs"), "utf8");
  for (const word of ['import { Currency, Customer, Money } from "technas/pay";', "new Money(5000, Currency.XOF)", "amount: price,", "new Customer({ email:", "never multiplied", "written HERE",
    "a whole number", "`Votre commande : ${price}.`"]) assert.ok(source.includes(word), `${word} is not shown`);
  assert.ok(!source.includes("amount: 5000") && !source.includes('Reply.text("Votre commande'), "the amount is written once, with its currency");
  assert.equal(source, read("src/templates/node-more/bot.mjs").replaceAll("__NAME__", "boutique"));

  r = await technas(["check", root, "--json"]);
  assert.deepEqual([r.code, r.err, JSON.parse(r.out).sdk], [0, "", true]);

  // `technas run . --message payer`, without a secret on this machine: the code is loaded, the objects are
  // built, and the bot says which secret is missing. Nothing is called.
  r = await technas(["run", root, "--message", "payer", "--json"]);
  const played = JSON.parse(r.out);
  assert.deepEqual([r.code, played.ok, played.response.actions.at(-1).type], [0, true, "humain"]);
  assert.ok(played.logs.includes("a secret is missing") && played.logs.includes("TECHNAS_SECRET"), played.logs);

  // The same message as the hosted bot plays it: the archive alone, the whole SDK packed, and what it asks of the payment service.
  const home = mkdtempSync(join(tmp, "hosted-"));
  for (const [name, data] of Object.entries(unzip(await pack(root)))) {
    mkdirSync(dirname(join(home, "code", name)), { recursive: true });
    writeFileSync(join(home, "code", name), data);
  }
  writeFileSync(join(home, "launcher.mjs"), LAUNCHER);
  const event = { type: "whatsapp.message", id: "wamid.1", text: "payer", choice: null, from: "22890000000", name: "Awa", language: "fr", timezone: "Africa/Lome", now: 1797000000, state: {} };
  const done = spawnSync(process.execPath, [join(home, "launcher.mjs"), join(home, "code", "bot.mjs"), JSON.stringify(event)], { cwd: home, env: ENV, encoding: "utf8" });
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const lines = done.stdout.split("\n");
  const asked = lines.filter((line) => line.startsWith("ASKED "));
  assert.equal(asked.length, 1, done.stdout);
  const reference = JSON.parse(asked[0].slice(asked[0].indexOf("{"))).reference;
  assert.ok(/^commande-22890000000-\d{4}-\d{2}-\d{2}$/.test(reference), reference);
  assert.equal(asked[0], `ASKED /v1/payments {"amount":5000,"currency":"XOF","reference":"${reference}",`
    + '"customer":{"email":"client@example.com","name":"Awa","phone":"+22890000000"},"return_url":"https://example.com/merci","metadata":{}}');
  const answer = JSON.parse(lines.find((line) => line.startsWith(PAY_LINE)).slice(PAY_LINE.length));
  assert.deepEqual(answer.actions, [{ type: "texte", texte: "Votre commande : 5 000 FCFA." },
    { type: "lien", texte: "Régler en ligne", bouton: "Payer", url: "https://pay.example.com/p/1" }]);
});

test("init --more: its own test of the payment passes where technas is installed", async () => {
  const project = join(tmp, "projet");
  mkdirSync(join(project, "node_modules"), { recursive: true });
  symlinkSync(REPO, join(project, "node_modules/technas"));
  const root = join(project, "boutique");
  assert.equal((await technas(["init", root, "--more"])).code, 0);
  // The bot of the model, with a real client and a stand-in payment service: the request it sends.
  const { bot } = await import(pathToFileURL(join(root, "bot.mjs")).href);
  const s = service();
  const paid = await bot.testMessage("payer", { technas: createTechnas({ secret: SECRET, fetch: s.fetch }), name: "Awa" });
  assert.deepEqual([paid.reply.texts[0], paid.reply.links[0].url], ["Votre commande : 5 000 FCFA.", "https://pay.example.com/p/1"]);
  assert.deepEqual([JSON.parse(s.seen[0].body).amount, JSON.parse(s.seen[0].body).currency, JSON.parse(s.seen[0].body).customer],
    [5000, "XOF", { email: "client@example.com", name: "Awa", phone: "+22890000000" }]);
  const tests = spawnSync(process.execPath, ["--test", "--test-name-pattern", "payment link"], { cwd: root, env: ENV, encoding: "utf8" });
  assert.ok(tests.status === 0 && /pass 1\b/.test(tests.stdout) && /fail 0\b/.test(tests.stdout), tests.stdout + tests.stderr);
});

test("a bot that imports technas/pay is built with the whole SDK: check says so", async () => {
  const code = (options) => `import { Bot } from "technas/bot";
import { Currency, Money } from "technas/pay";
const bot = new Bot("caisse", { fallback: "Un instant.", ${options} });
bot.onMessage(() => String(new Money(5000, Currency.XOF)));
export const handle = bot.handle;
`;
  const folder = (name, source) => {
    const root = join(tmp, name);
    mkdirSync(root);
    writeFileSync(join(root, "technas.json"), '{ "runtime": "node", "entree": "bot.mjs" }\n');
    writeFileSync(join(root, "bot.mjs"), source);
    return root;
  };
  let r = await technas(["check", folder("sans-sdk", code("timeout: 3")), "--json"]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("the code imports `technas/pay`, which travels with the whole Technas SDK only: build the bot with it, new Bot(name, { sdk: true })"), r.err);
  const root = folder("avec-sdk", code("sdk: true"));
  r = await technas(["check", root, "--json"]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  r = await technas(["run", root, "--message", "prix", "--json", "--secret", `TECHNAS_SECRET=${SECRET}`]);
  assert.equal(JSON.parse(r.out).response.actions[0].texte, "5 000 FCFA");
});

// ---- The docs -------------------------------------------------------------------------------------

test("0.13.0 everywhere the version is written", () => {
  assert.deepEqual([VERSION, JSON.parse(read("package.json")).version, GUIDE.version], ["0.59.0", "0.59.0", "0.59.0"]);
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) assert.ok(read(name).includes("technas-node#v0.59.0"), name);
});

const NAMES = ["Money", "Currency", "Customer", "Country", "PaymentMethod"];
const SHOWN = ["new Money(5000, Currency.XOF)", "Money.cfa(5000)", "new Customer({ email", "Country.TG", "PaymentMethod.CARD", "PaymentMethod.MOBILE_MONEY", "Currency.EUR",
  "currency_required", "currency_conversion_unavailable", "12.505", "5000.5", "5 000 FCFA", "12.50 EUR", ".label", '"technas/pay"', ...Object.keys(Currency), ...Object.keys(Country)];

for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
  test(`${name}: the objects of a payment, every currency and country, and which currency applies`, () => {
    const text = read(name);
    assert.deepEqual(SHOWN.filter((word) => !text.includes(word)), []);
    const title = name === "README.md" ? "### Which currency applies" : name === "llms.txt" ? "Quelle devise s'applique" : "### Quelle devise s'applique";
    const start = text.indexOf(title);
    assert.ok(start > 0, title);
    const rules = text.slice(start, start + 2500);
    // In this order: the written currency, the country, the payer, the card, the unit, XOF and XAF.
    const order = name === "README.md" ? ["The currency you write", "the country of the customer", "the payer chooses", "By card", "The unit", "XOF and XAF"]
      : name === "llms.txt" ? ["la devise écrite", "le pays du client", "le payeur choisit", "par carte", "l'unité", "XOF et XAF"]
        : ["La devise que vous écrivez", "le pays du client", "le payeur choisit", "Par carte", "L'unité", "XOF et XAF"];
    const places = order.map((word) => rules.indexOf(word));
    assert.ok(places.every((at) => at >= 0), `${order.filter((w, i) => places[i] < 0)} is missing`);
    assert.deepEqual(places, [...places].sort((a, b) => a - b));
    assert.ok(/never multiplied by 100|jamais multipliée? par 100|jamais × 100/i.test(text));
    assert.deepEqual(["AWS", "Lambda", "Amazon", "\u2014"].filter((word) => text.includes(word)), []);
  });
}

test("the types name every object, and every currency and country as a constant", () => {
  const types = read("src/pay.d.ts");
  for (const name of ["Money", "Currency", "Customer", "Country"]) assert.ok(types.includes(`export declare class ${name}`), name);
  assert.ok(types.includes("export declare const PaymentMethod") && types.includes('readonly MobileMoney: "mobile_money"') && types.includes('readonly Card: "card"'));
  for (const [code, currency] of Object.entries(Currency)) assert.ok(types.includes(`static readonly ${code}: Currency<"${code}", ${currency.decimals}>;`), code);
  assert.ok(types.includes('readonly label: Code extends "XOF" | "XAF" ? "FCFA" : Code;'));
  for (const [code, country] of Object.entries(Country)) {
    assert.ok(types.includes(`static readonly ${code}: Country<"${code}", ${country.currency ? `Currency<"${country.currency.code}", 0>` : "null"}>;`), code);
  }
  assert.ok(types.includes("static cfa(amount: number | string): Money;") && types.includes("never multiplied by 100"));
});

test("guide: one paragraph about payments, where the python guide has it, in the same order", () => {
  const paragraph = GUIDE.server.payment;
  const order = ["Which currency applies, in this order", "the one written", "otherwise the country of the customer", "otherwise the payer chooses", "By card",
    "never multiplied by 100", "XOF and XAF"];
  const places = order.map((word) => paragraph.indexOf(word));
  assert.ok(places.every((at) => at >= 0), `${order.filter((w, i) => places[i] < 0)} is missing`);
  assert.deepEqual(places, [...places].sort((a, b) => a - b));
  assert.deepEqual([...NAMES, "new Money(5000, Currency.XOF)", "Money.cfa(5000)", "Country.TG", "PaymentMethod.CARD", "5 000 FCFA", "{ sdk: true }"].filter((word) => !paragraph.includes(word)), []);
  assert.ok(guideText().includes("A payment from the bot: import { Country, Currency, Customer, Money, PaymentMethod } from"));
});
