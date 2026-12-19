// 0.22.0 : l'enveloppe par pays (Jonas, 19/12/2026). Seuils, recharge automatique, texte de limite : des objets typés,
// les mêmes qu'en Python. Aucun réseau.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Bot, BotError, Reply } from "../src/bot.mjs";
import { createTechnasFunctions } from "../src/functions.js";
import { AutoTopUp, LimitMessage, MessageDeLimite, RechargeAuto, Seuil, Threshold, TopUpMethod } from "../src/limits.js";
import { SECRET } from "./helpers.mjs";

const ENV = {
  day: { used: 9, cap: 20, remaining: 11, set_by_you: false, default_cap: 20 },
  month: { used: 9, included: 20, included_remaining: 11, paid: 0, spent_eur: 0, remaining: 161 },
  credits: { balance: 1, full: 1, reference_price_eur: 0.006602 },
  alerts: [{ percent: 20 }], auto_top_up: null, recent_alerts: [],
  own_number: { monthly_eur: 5, per_1000_messages_eur: 0.5 },
};

function client(reply = () => ENV) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    seen.push({ method: init.method, path: u.pathname, query: u.search, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(reply(seen.at(-1))), { status: 200 });
  };
  return { functions: createTechnasFunctions({ secret: SECRET, fetch }), seen };
}

test("l'enveloppe se lit, ses seuils et sa recharge se règlent par des objets", async () => {
  const { functions, seen } = client();
  const left = await functions.envelope();
  assert.equal(left.included, 20);
  assert.equal(left.remaining, 161);
  assert.ok(left.alerts[0].equals(Threshold.percent(20)));
  assert.equal(left.ownNumber.per1000MessagesEur, 0.5);
  await functions.setAlerts(Seuil.pourcentage(20), Threshold.messages(100));
  assert.deepEqual(seen.at(-1).body, { alerts: [{ percent: 20 }, { messages: 100 }] });
  await functions.setAutoTopUp(new RechargeAuto({ seuil: Seuil.pourcentage(30), montant: 20, plafondParMois: 60 }));
  assert.deepEqual(seen.at(-1).body, { auto_top_up: { threshold: { percent: 30 }, amount_eur: 20, monthly_cap_eur: 60, method: "card" } });
  await functions.setAutoTopUp(null);
  assert.deepEqual(seen.at(-1).body, { auto_top_up: null });
  await assert.rejects(functions.setAlerts(20), TypeError);
  await assert.rejects(functions.setAlerts({ percent: 20 }), TypeError);
  assert.throws(() => new AutoTopUp({ threshold: Threshold.percent(30), amountEur: 20 }), TypeError);
  assert.throws(() => new AutoTopUp({ threshold: Threshold.percent(30), amountEur: 20, monthlyCapEur: 10 }), RangeError);
  assert.throws(() => Threshold.percent(0), RangeError);
  assert.equal(new AutoTopUp({ threshold: Threshold.percent(5), amountEur: 5, monthlyCapEur: 5, method: TopUpMethod.MOBILE_MONEY }).toApi().method, "mobile_money");
});

test("le prix d'un message par pays", async () => {
  const { functions, seen } = client(({ query }) => (query.includes("country")
    ? { country: "TG", name: "Togo", market: "Rest of Africa", category: "service", price_eur: { service: 0.006602 }, price_eur_per_message: 0.006602 }
    : { rate_card: "2026-10-01", multiplier: 2, countries: [{ country: "DE", price_eur: { service: 0.091202 } }], own_number: {} }));
  const togo = await functions.messagePrice({ country: "TG" });
  assert.equal(togo.priceEur, 0.006602);
  assert.equal(seen.at(-1).query, "?category=service&country=TG");
  const card = await functions.messagePrices();
  assert.equal(card.countries[0].byCategory.service, 0.091202);
  await assert.rejects(functions.messagePrice({}), TypeError);
});

test("bot.onEnvelope et le texte de limite vont dans le manifeste", async () => {
  const bot = new Bot("coach");
  bot.onMessage(() => Reply.text("hi"));
  const seen = [];
  bot.onEnvelope(Threshold.percent(20), Threshold.messages(100), (alert) => { seen.push(alert); });
  bot.limits({ message: new MessageDeLimite("À demain !", { fois: 2 }) });
  const manifest = bot.manifest();
  assert.ok(manifest.evenements.includes("envelope.threshold"));
  assert.deepEqual(manifest.enveloppe, { seuils: [{ pourcentage: 20 }, { messages: 100 }] });
  assert.deepEqual(manifest.mot_de_limite, { texte: "À demain !", fois: 2 });
  const answer = await bot.handle({ type: "envelope.threshold", threshold: { percent: 20 }, remaining: 4, total: 20, credits: 0 });
  assert.deepEqual(answer, { actions: [] });
  assert.deepEqual([seen[0].threshold.value, seen[0].remaining], [20, 4]);
  assert.throws(() => new Bot("deux").onEnvelope(20, () => {}), BotError);
  assert.throws(() => new Bot("trois").limits({ message: "À demain" }), BotError);
  assert.throws(() => new LimitMessage("x", { times: 9 }), RangeError);
});
