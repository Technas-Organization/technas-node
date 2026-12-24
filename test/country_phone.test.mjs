// The country of a person, read on the calling code, and the apology sent to a refused country.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bot, Country, CountryMessage, Language, MessageDePays, Pays, Reply, Timezone, User } from "../src/bot.mjs";
import { Allowed, Autorises } from "../src/limits.js";

test("Country.fromPhone reads the calling code, as the hub does", () => {
  const cases = [["+228 90 00 00 00", Country.TG], ["22890000000", Country.TG], ["+12025550123", Country.US],
    ["+14165550123", Country.CA], ["+18095550123", Country.DO], ["+77011234567", Country.KZ], ["+78121234567", Country.RU],
    ["+5511987654321", Country.BR], ["+999", null], ["", null],
    ["telegram-22890123456", null], ["instagram-178412345", null], ["messenger-33612345678", null]];
  for (const [number, country] of cases) {
    assert.equal(Country.fromPhone(number), country, number);
    assert.equal(Pays.depuisLeNumero(number), country);
  }
  assert.throws(() => Country.fromPhone(22890000000));
  assert.throws(() => new Country.TG.constructor("TG"));
});

test("a country has its names, its time zones and its calling code", () => {
  assert.equal(Country.BR.nameIn(Language.FR), "Brésil");
  assert.equal(Country.DE.nameIn(Language.DE), "Deutschland");
  assert.equal(Country.US.nameIn(Language.FR), "États-Unis");
  assert.equal(Country.BR.nameIn(Language.JA), "Brazil");
  assert.equal(Pays.TG.nomEn(Language.FR), "Togo");
  assert.deepEqual([...Country.TG.timezones], [Timezone.AFRICA_LOME]);
  assert.ok(Country.US.timezones.includes(Timezone.AMERICA_NEW_YORK));
  assert.equal(Country.TG.callingCode, "228");
  assert.equal(Pays.TG.indicatif, "228");
  assert.equal(`${Country.TG}`, "TG");
  assert.equal(JSON.stringify({ c: Country.TG }), '{"c":"TG"}');
  assert.throws(() => Country.BR.nameIn("french"));
});

test("ctx.user carries the country of the person", async () => {
  const bot = new Bot("pays");
  const seen = [];
  bot.onMessage((message, ctx) => { seen.push(ctx.user); return Reply.text("ok"); });
  await bot.testMessage("salut", { sender: "22890000000" });
  await bot.testMessage("hi", { sender: "12025550123" });
  assert.ok(seen[0] instanceof User);
  assert.equal(seen[0].country, Country.TG);
  assert.equal(seen[0].phone, "22890000000");
  assert.equal(seen[1].pays, Country.US);
  assert.equal(User.fromEvent({}), null);
});

test("a person of another channel has no invented country", () => {
  const user = User.fromEvent({ from: "telegram-22890123456", country: null });
  assert.deepEqual([user.phone, user.country], ["telegram-22890123456", null]);
  assert.equal(User.fromEvent({ from: "telegram-22890123456", country: "FR" }).country, Country.FR);
});

test("the refusal message goes to the manifest", () => {
  const bot = new Bot("pays");
  bot.onMessage(() => Reply.text("ok"));
  bot.countries(new Allowed(Country.TG), { refusalMessage: new CountryMessage("Not yet in {country}.", { times: 2 }) });
  assert.deepEqual(bot.manifest().pays, { autorises: ["TG"], mot: { texte: "Not yet in {country}.", fois: 2 } });
  const muet = new Bot("muet");
  muet.onMessage(() => Reply.text("ok"));
  muet.pays(new Autorises(Pays.TG), { messageDeRefus: MessageDePays.silence() });
  assert.deepEqual(muet.manifest().pays, { autorises: ["TG"], mot: { silence: true } });
  assert.throws(() => new Bot("x").countries(new Allowed(Country.TG), { refusalMessage: "Désolé" }));
  assert.throws(() => new CountryMessage(""));
  assert.throws(() => new Allowed("TG"));
});
