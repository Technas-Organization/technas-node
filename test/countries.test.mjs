import test from "node:test";
import assert from "node:assert/strict";
import { Bot } from "../src/bot.mjs";
import { Allowed, Blocked, Country, Interdits, LimitMessage, MaxPricePerMessage, Pays } from "../src/functions.js";

const bot = () => new Bot("shop").onMessage(() => null);

test("the countries go in the manifest as typed objects", () => {
  const b = bot().countries(new Allowed(Country.TG, Country.BJ), new MaxPricePerMessage({ eur: 0.01 }),
    { message: new LimitMessage("Not here yet {reprise}.") });
  assert.deepEqual(b.manifest().pays, { autorises: ["BJ", "TG"], prix_max_ueur: 10000, mot: { texte: "Not here yet {reprise}.", fois: 1 } });
  assert.deepEqual(bot().pays(new Interdits(Pays.FR)).manifest().pays, { interdits: ["FR"] });
});

test("a bare text or two lists are refused", () => {
  assert.throws(() => bot().countries("TG"));
  assert.throws(() => bot().countries(new Allowed(Country.TG), new Blocked(Country.FR)));
  assert.throws(() => new Allowed("XX"));
});

test("the anti-abuse text is once a day", () => {
  assert.deepEqual(bot().limits({ abuseMessage: new LimitMessage("Back {reprise}.") }).manifest().mot_anti_abus, { texte: "Back {reprise}.", fois: 1 });
  assert.throws(() => bot().limits({ abuseMessage: new LimitMessage("x", { times: 2 }) }));
});
