// `technas/credits` (0.74.0): one balance for the channels a person linked (`AccountBalance`).
//
// 24 hours after it joined an account, a channel pours its balance into the account and reads the account's; before,
// each keeps its own. A channel that leaves the account starts again from zero. A silent database: nothing is lost.
// The same cases, with the same numbers, as the Python package (tests/test_credits_account.py). There every method of
// `ctx.credits` reaches the database by itself; here the database is awaited, so the bot awaits `sync()` before a
// handler and `flush()` after it: `lu` and `joue` below are that turn. No network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AccountChange, AccountChangeKind, Bot, Channel, Reply } from "../src/bot.mjs";
import {
  ACCOUNT_COLLECTION, AccountBalance, Credits, CreditsError, CreditsView, PROFILE_KEY, Pack, SHARE_AFTER_SECONDS,
} from "../src/credits.mjs";
import { MemoryDatabase } from "../src/db.mjs";

const MAINTENANT = 1797422400;
const HEURE = 3600;
const COMPTE = `acc_${"1".repeat(24)}`;
const AUTRE = `acc_${"2".repeat(24)}`;
const DECLARE = new Credits({ prices: { lecon: 5 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })] });
const MARQUE = AccountBalance.MARK;
const lien = (id = COMPTE, available = true) => ({ id, available });

// The profile of a turn, as `ctx.profile` is: plain data, and `get(key, fallback)`.
function profilDe(valeurs) {
  const profil = JSON.parse(JSON.stringify(valeurs ?? {}));
  Object.defineProperty(profil, "get", { value: (cle, sinon = undefined) => (Object.hasOwn(profil, cle) ? profil[cle] : sinon), enumerable: false });
  return profil;
}

/** One turn of one channel: its own profile, the database of the bot shared. */
class Tour {
  constructor(base, profil = null, { quand = MAINTENANT, compte = lien(), declare = DECLARE, qui = "22890000000" } = {}) {
    this.db = base;
    this.profile = profilDe(profil);
    this.quand = quand;
    this.declare = declare;
    this.user = { phone: qui, country: null };
    this.account = compte;
    this.settings = new Map();
    this.lignes = [];
    this.credits = new CreditsView(this, declare);
  }

  now() {
    return { date: new Date(this.quand * 1000) };
  }

  log(ligne) {
    this.lignes.push(ligne);
  }
}

const baseMuette = () => ({ collection() { throw new Error("base muette"); } });

function baseQuiNEcritPas(vraie) {
  const refuse = async () => { throw new Error("écriture refusée"); };
  return { vraie, collection: (nom) => ({ find: (...a) => vraie.collection(nom).find(...a), insert: refuse, update: refuse }) };
}

const avec = (solde, achat = null) => ({ [PROFILE_KEY]: { s: solde, ...(achat ? { x: achat } : {}) } });

async function duCompte(base, compte = COMPTE) {
  return (await base.collection(ACCOUNT_COLLECTION).find()).filter((d) => d.get("account") === compte).reduce((somme, d) => somme + d.get("s"), 0);
}

const documents = (base, nom = ACCOUNT_COLLECTION) => base.collection(nom).find();

function apres(tour, secondes, { base = null, compte = null } = {}) {
  const suivante = base ?? tour.db;
  const vraie = suivante.vraie ?? suivante;
  if (vraie instanceof MemoryDatabase) vraie.now = tour.quand + secondes;      // the clock of the database follows: a pour lock expires
  return new Tour(suivante, tour.profile, { quand: tour.quand + secondes, compte: compte ?? tour.account, declare: tour.declare, qui: tour.user.phone });
}

const garde = (tour) => tour.profile[PROFILE_KEY].s;

// A turn as the bot plays it: the account is read before the handler, and written after it.
async function joue(tour, travail = () => undefined) {
  await tour.credits.sync();
  const rendu = travail(tour.credits);
  await tour.credits.flush();
  return rendu;
}

const lu = (tour) => joue(tour, (credits) => credits.balance);
const lecon = (tour) => joue(tour, (credits) => credits.charge("lecon").ok);

test("sans compte, rien ne change", async () => {
  const base = new MemoryDatabase();
  const t = new Tour(base, avec(40), { compte: lien(null) });
  assert.equal(await lu(t), 40);
  assert.equal(await joue(t, (c) => c.grant(10, "cadeau", "r1")), true);
  assert.equal(garde(t), 50);
  assert.ok(!(MARQUE in t.profile[PROFILE_KEY]));
  assert.equal(t.credits.shared, false);
  assert.equal(t.credits.sharedFrom, null);
  assert.deepEqual(await documents(base), []);
});

test("avant 24 heures, chaque messagerie garde son solde", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  let tg = new Tour(base, avec(7), { qui: "telegram-1" });
  assert.deepEqual([await lu(wa), await lu(tg)], [40, 7]);
  assert.deepEqual(wa.profile[PROFILE_KEY][MARQUE], [COMPTE, MAINTENANT]);
  [wa, tg] = [apres(wa, SHARE_AFTER_SECONDS - 1), apres(tg, SHARE_AFTER_SECONDS - 1)];
  assert.deepEqual([await lu(wa), await lu(tg)], [40, 7]);
  assert.equal(wa.credits.shared, false);
  assert.equal(wa.credits.sharedFrom.getTime() / 1000, MAINTENANT + SHARE_AFTER_SECONDS);
  assert.deepEqual(await documents(base), []);
  assert.ok(wa.credits.balanceText().includes("24 heures"));
});

test("après 24 heures, un seul solde sur les deux", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  let tg = new Tour(base, avec(7), { qui: "telegram-1" });
  await lu(wa);
  await lu(tg);
  wa = apres(wa, SHARE_AFTER_SECONDS);
  assert.equal(await lu(wa), 40);                       // the other one has not poured yet
  tg = apres(tg, SHARE_AFTER_SECONDS);
  assert.equal(await lu(tg), 47);
  assert.equal(tg.credits.shared, true);
  assert.equal(tg.credits.sharedFrom, null);
  assert.equal(await lu(apres(wa, 60)), 47);
  assert.deepEqual([garde(wa), garde(tg)], [0, 0]);     // poured: nothing left in the profiles
  assert.equal(await duCompte(base), 47);
  assert.equal((await documents(base)).length, 1);
  assert.ok(tg.credits.balanceText().includes("toutes tes messageries reliées"));
  assert.ok(tg.credits.balanceText({ language: "en" }).includes("all your linked channels"));
});

test("relire ne verse pas deux fois", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  await lu(wa);
  for (let n = 0; n < 3; n += 1) {
    wa = apres(wa, SHARE_AFTER_SECONDS + n);
    assert.equal(await lu(wa), 40);
    assert.equal(await lu(wa), 40);
  }
  assert.equal(await duCompte(base), 40);
});

test("payer ici se voit là-bas, et un don aussi", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  let tg = new Tour(base, avec(0), { qui: "telegram-1" });
  await lu(wa);
  await lu(tg);
  [wa, tg] = [apres(wa, SHARE_AFTER_SECONDS), apres(tg, SHARE_AFTER_SECONDS)];
  assert.equal(await joue(wa, (c) => { c.charge("lecon"); c.charge("lecon"); return c.balance; }), 30);
  tg = apres(tg, 60);
  assert.equal(await lu(tg), 30);
  assert.equal(await joue(tg, (c) => c.grant(100, "cadeau", "p1")), true);
  assert.equal(await lu(apres(wa, 120)), 130);
  assert.equal(await duCompte(base), 130);
});

test("deux tours en même temps ne s'effacent pas", async () => {
  // Each read 40; one spends 5, the other 5: 30 are left, not 35.
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  let tg = new Tour(base, avec(0), { qui: "telegram-1" });
  await lu(wa);
  await lu(tg);
  [wa, tg] = [apres(wa, SHARE_AFTER_SECONDS), apres(tg, SHARE_AFTER_SECONDS)];
  assert.equal(await lu(wa), 40);
  await tg.credits.sync();
  await wa.credits.sync();
  assert.deepEqual([wa.credits.balance, tg.credits.balance], [40, 40]);
  assert.ok(wa.credits.charge("lecon").ok && tg.credits.charge("lecon").ok);
  await Promise.all([wa.credits.flush(), tg.credits.flush()]);
  assert.equal(await duCompte(base), 30);
});

test("deux tours ensemble au moment de verser : un seul verse", async () => {
  // A tap and a message played together both read 40 on the channel: the account receives 40, not 80.
  const base = new MemoryDatabase();
  const wa = new Tour(base, avec(40));
  await lu(wa);
  const a = apres(wa, SHARE_AFTER_SECONDS);
  const b = apres(wa, SHARE_AFTER_SECONDS);
  assert.equal(await lu(a), 40);
  assert.equal(await duCompte(base), 40);
  assert.equal(await lecon(b), true);
  assert.equal(await duCompte(base), 35);                // its spend alone goes to the account
  assert.deepEqual([garde(a), garde(b)], [0, 40]);       // b took nothing off the channel: Technas adds up 40 - 40 + 0
  for (const cle of [AccountBalance.READ, AccountBalance.OWED, AccountBalance.HELD]) assert.ok(!(cle in b.profile[PROFILE_KEY]));
  const suite = new Tour(base, { [PROFILE_KEY]: { ...b.profile[PROFILE_KEY], s: 0 } }, { quand: b.quand + 5 });
  assert.equal(await lu(suite), 35);
});

test("deux tours lancés au même instant : un seul verse, même sans attendre l'autre", async () => {
  const base = new MemoryDatabase();
  const wa = new Tour(base, avec(40));
  await lu(wa);
  const a = apres(wa, SHARE_AFTER_SECONDS);
  const b = apres(wa, SHARE_AFTER_SECONDS);
  await Promise.all([a.credits.sync(), b.credits.sync()]);
  await Promise.all([a.credits.flush(), b.credits.flush()]);
  assert.equal(await duCompte(base), 40);
  assert.deepEqual([garde(a), garde(b)].sort((x, y) => x - y), [0, 40]);
});

test("un achat ailleurs prolonge la validité", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40, MAINTENANT - 300 * 86400));
  const tg = new Tour(base, avec(5, MAINTENANT), { qui: "telegram-1" });
  await lu(wa);
  await lu(tg);
  await lu(apres(tg, SHARE_AFTER_SECONDS));
  wa = apres(wa, SHARE_AFTER_SECONDS + 100 * 86400);     // 400 days after ITS purchase, 100 after the other one's
  await wa.credits.sync();
  assert.equal(wa.credits.balance, 45);
  assert.equal(wa.credits.expiresAt.getTime() / 1000, MAINTENANT + 365 * 86400);
  await wa.credits.flush();
});

test("base muette : rien n'est perdu", async () => {
  const base = new MemoryDatabase();
  const wa = new Tour(base, avec(40));
  await lu(wa);
  const muette = apres(wa, SHARE_AFTER_SECONDS, { base: baseMuette() });
  assert.equal(await lu(muette), 40);
  assert.equal(garde(muette), 40);                       // not poured: still its own
  assert.equal(await lecon(muette), true);
  assert.equal(garde(muette), 35);
  assert.ok(muette.lignes.some((ligne) => ligne.includes("could not be read")));
  const revenue = apres(muette, 60, { base });
  assert.equal(await lu(revenue), 35);
  assert.equal(await duCompte(base), 35);
  assert.equal(garde(revenue), 0);
});

test("écriture refusée : l'écart attend dans le profil", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  await lu(wa);
  wa = apres(wa, SHARE_AFTER_SECONDS);
  await lu(wa);
  const panne = apres(wa, 60, { base: baseQuiNEcritPas(base) });
  assert.equal(await joue(panne, (c) => c.grant(100, "cadeau", "p1")), true);
  assert.equal(panne.credits.balance, 140);
  assert.equal(await duCompte(base), 40);
  assert.equal(garde(panne), 100);                       // the gift is not lost: it waits
  assert.ok(!(AccountBalance.READ in panne.profile[PROFILE_KEY]) && !(AccountBalance.OWED in panne.profile[PROFILE_KEY]));
  assert.equal(await panne.credits.flush(), false);      // still waiting, and asking again changes nothing
  assert.equal(garde(panne), 100);
  const ensuite = apres(panne, 61, { base });            // the lock of the first pour has gone
  assert.equal(await lu(ensuite), 140);
  assert.equal(await duCompte(base), 140);
  assert.equal(garde(ensuite), 0);
});

test("le tour s'arrête avant d'écrire au compte : l'écart est déjà dans le profil", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  await lu(wa);
  wa = apres(wa, SHARE_AFTER_SECONDS);
  await lu(wa);
  const coupe = apres(wa, 60);
  await coupe.credits.sync();
  assert.ok(coupe.credits.charge("lecon").ok);           // no flush: the turn stopped there
  assert.equal(garde(coupe), -5);
  assert.equal(await duCompte(base), 40);
  assert.equal(await lu(apres(coupe, 61)), 35);
  assert.equal(await duCompte(base), 35);
});

test("compte illisible : la marque fait foi", async () => {
  // An event without `account` (a call, a reminder): the poured balance does not vanish.
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  await lu(wa);
  wa = apres(wa, SHARE_AFTER_SECONDS);
  await lu(wa);
  const sans = apres(wa, 60, { compte: lien(COMPTE, false) });
  assert.equal(await lu(sans), 40);
  assert.equal(await lecon(sans), true);
  assert.equal(await duCompte(base), 35);
});

test("quitter le compte : on repart de zéro, et le compte garde tout", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  let tg = new Tour(base, avec(7), { qui: "telegram-1" });
  await lu(wa);
  await lu(tg);
  [wa, tg] = [apres(wa, SHARE_AFTER_SECONDS), apres(tg, SHARE_AFTER_SECONDS)];
  await lu(wa);
  await lu(tg);
  const partie = apres(tg, 60, { compte: lien(null) });
  assert.equal(await lu(partie), 0);
  assert.ok(!(MARQUE in partie.profile[PROFILE_KEY]));
  assert.equal(await lu(apres(wa, 120)), 47);
});

test("« ce n'est pas moi » avant 24 heures : rien n'a bougé", async () => {
  const base = new MemoryDatabase();
  const wa = new Tour(base, avec(40));
  const tg = new Tour(base, avec(7), { qui: "telegram-1" });
  await lu(wa);
  await lu(tg);
  for (const t of [wa, tg]) {
    const annule = apres(t, HEURE, { compte: lien(COMPTE, false) });
    await joue(annule, (c) => c.accountChanged(new AccountChange({ kind: AccountChangeKind.CANCELLED, channel: Channel.WHATSAPP, accountId: COMPTE, sender: "x" })));
    t.profile = annule.profile;
    t.account = lien(null);
  }
  assert.equal(await lu(apres(wa, 2 * SHARE_AFTER_SECONDS)), 40);
  assert.equal(await lu(apres(tg, 2 * SHARE_AFTER_SECONDS)), 7);
  assert.deepEqual(await documents(base), []);
});

test("changer de compte : les 24 heures repartent", async () => {
  const base = new MemoryDatabase();
  const wa = new Tour(base, avec(40));
  await lu(wa);
  const ailleurs = apres(wa, SHARE_AFTER_SECONDS - 60, { compte: lien(AUTRE) });
  assert.equal(await lu(ailleurs), 40);
  assert.equal(await lu(apres(ailleurs, 120)), 40);
  assert.deepEqual(await documents(base), []);
  assert.equal(await lu(apres(ailleurs, SHARE_AFTER_SECONDS)), 40);
  assert.equal(await duCompte(base, AUTRE), 40);
});

test("l'avis pose l'heure, et se rejoue sans la bouger", async () => {
  const base = new MemoryDatabase();
  const wa = new Tour(base, avec(40), { compte: lien(COMPTE, false) });
  const entre = new AccountChange({ kind: AccountChangeKind.LINKED, channel: Channel.WHATSAPP, accountId: COMPTE, sender: "x" });
  await joue(wa, (c) => c.accountChanged(entre));
  const plusTard = apres(wa, HEURE);
  await joue(plusTard, (c) => c.accountChanged(entre));
  assert.deepEqual(plusTard.profile[PROFILE_KEY][MARQUE], [COMPTE, MAINTENANT]);
  assert.equal(await lu(apres(plusTard, SHARE_AFTER_SECONDS - HEURE)), 40);
  assert.equal(await duCompte(base), 40);
});

test("deux documents pour un compte s'ajoutent", async () => {
  const base = new MemoryDatabase();
  const col = base.collection(ACCOUNT_COLLECTION);
  await col.insert({ account: COMPTE, s: 30 });
  await col.insert({ account: COMPTE, s: 12 });
  const wa = new Tour(base, { [PROFILE_KEY]: { s: 0, [MARQUE]: [COMPTE, MAINTENANT - SHARE_AFTER_SECONDS] } });
  assert.deepEqual(await joue(wa, (c) => [c.balance, c.charge("lecon").ok]), [42, true]);
  assert.equal(await duCompte(base), 37);
});

test("shared: false, un solde par messagerie comme avant", async () => {
  const base = new MemoryDatabase();
  const seul = new Credits({ prices: { lecon: 5 }, shared: false });
  let wa = new Tour(base, avec(40), { declare: seul });
  await lu(wa);
  wa = apres(wa, 2 * SHARE_AFTER_SECONDS);
  assert.equal(await lu(wa), 40);
  assert.equal(garde(wa), 40);
  assert.equal(wa.credits.shared, false);
  assert.ok(!(MARQUE in wa.profile[PROFILE_KEY]));
  assert.deepEqual(await documents(base), []);
  assert.throws(() => new Credits({ prices: { lecon: 5 }, shared: "oui" }), CreditsError);
  assert.equal(new Credits({ prices: { lecon: 5 } }).shared, true);
});

test("rien de partagé : aucun appel à la base", async () => {
  const appels = [];
  const espion = { collection: (nom) => { appels.push(nom); throw new Error("ne doit pas être appelée"); }, get cache() { appels.push("cache"); throw new Error("ne doit pas être appelé"); } };
  const pasReliee = new Tour(espion, avec(40), { compte: lien(null) });
  assert.equal(await pasReliee.credits.sync(), false);
  assert.equal(await lecon(pasReliee), true);
  const jeune = apres(new Tour(espion, avec(40)), SHARE_AFTER_SECONDS - 1);
  await lu(jeune);
  assert.equal(await lecon(apres(jeune, SHARE_AFTER_SECONDS - 2)), true);
  assert.deepEqual(appels, []);
  assert.deepEqual([...pasReliee.lignes, ...jeune.lignes], []);
});

test("sync et flush se rejouent dans un tour sans rien refaire", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40));
  await lu(wa);
  wa = apres(wa, SHARE_AFTER_SECONDS);
  assert.deepEqual([await wa.credits.sync(), await wa.credits.sync()], [true, true]);
  assert.ok(wa.credits.charge("lecon").ok);
  assert.deepEqual([await wa.credits.flush(), await wa.credits.flush()], [true, true]);
  assert.equal(await wa.credits.sync(), true);
  assert.equal(wa.credits.balance, 35);
  assert.equal(await duCompte(base), 35);
  assert.equal(garde(wa), 0);
});

test("un bot qui tient son propre solde", async () => {
  // `AccountBalance` alone, on an object of the bot: its collection, its delay.
  const base = new MemoryDatabase();
  const partage = new AccountBalance("mes_soldes", { after: 60 });
  const t = new Tour(base);
  const c = { s: 12 };
  assert.equal(AccountBalance.follow(t, c, MAINTENANT), true);
  assert.equal(await partage.gather(t, c, MAINTENANT), false);
  assert.equal(partage.sharedFrom(c, MAINTENANT), MAINTENANT + 60);
  assert.equal(partage.accountOf(c, MAINTENANT), null);
  assert.equal(await partage.gather(t, c, MAINTENANT + 60), true);
  assert.equal(c.s, 12);
  c.s -= 2;
  assert.equal(await partage.settle(t, c), 0);
  assert.deepEqual(AccountBalance.stored(c), { s: 10, [MARQUE]: [COMPTE, MAINTENANT] });
  assert.deepEqual((await documents(base, "mes_soldes")).map((d) => d.get("s")), [10]);
  assert.throws(() => new AccountBalance(""), CreditsError);
  assert.throws(() => new AccountBalance("soldes", { after: -1 }), CreditsError);
});

test("le profil écrit est celui de technas (Python), à la lettre", async () => {
  const base = new MemoryDatabase();
  let wa = new Tour(base, avec(40, MAINTENANT - 10));
  await lu(wa);
  assert.equal(JSON.stringify(wa.profile[PROFILE_KEY]), JSON.stringify({ s: 40, x: MAINTENANT - 10, k: [COMPTE, MAINTENANT] }));
  wa = apres(wa, SHARE_AFTER_SECONDS);
  await lu(wa);
  assert.equal(JSON.stringify(wa.profile[PROFILE_KEY]), JSON.stringify({ s: 0, x: MAINTENANT - 10, k: [COMPTE, MAINTENANT] }));
  assert.deepEqual((await documents(base)).map((d) => ({ account: d.get("account"), s: d.get("s"), x: d.get("x") })), [{ account: COMPTE, s: 40, x: MAINTENANT - 10 }]);
});


// ── By a whole bot ───────────────────────────────────────────────────────────

function botRelie() {
  const bot = new Bot("essai_solde_commun", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
  bot.linkAccounts();
  bot.credits(DECLARE);
  bot.onMessage((message, ctx) => {
    if (message.text === "lecon") ctx.credits.charge("lecon");
    return Reply.text(ctx.credits.balanceText());
  });
  bot.onAccountChange((change, ctx) => {
    ctx.credits.accountChanged(change);
  });
  bot.onDue((due, ctx) => {
    ctx.credits.charge("lecon");
    return Reply.text(ctx.credits.balanceText());
  });
  return bot;
}

const quand = (secondes) => new Date(secondes * 1000);

test("un bot relié : son solde passe d'une messagerie à l'autre", async () => {
  const bot = botRelie();
  const lie = { id: COMPTE, linked: true, channels: ["whatsapp", "telegram"] };
  const entre = await bot.testAccountChange(AccountChangeKind.LINKED, { channel: Channel.WHATSAPP, accountId: COMPTE, account: lie, profile: avec(40), now: quand(MAINTENANT) });
  assert.deepEqual(entre.profile[PROFILE_KEY][MARQUE], [COMPTE, MAINTENANT]);
  const tot = await bot.testMessage("solde", { profile: entre.profile, now: quand(MAINTENANT + HEURE), account: lie });
  assert.ok(tot.reply.texts[0].includes("40 crédits") && tot.reply.texts[0].includes("24 heures"));
  bot.testDb.now = MAINTENANT + SHARE_AFTER_SECONDS;
  const wa = await bot.testMessage("lecon", { profile: tot.profile, now: quand(MAINTENANT + SHARE_AFTER_SECONDS), account: lie });
  assert.ok(wa.reply.texts[0].includes("35 crédits") && wa.reply.texts[0].includes("messageries reliées"));
  assert.equal(wa.profile[PROFILE_KEY].s, 0);            // written to the account after the handler, before the profile leaves
  assert.deepEqual((await documents(bot.testDb)).map((d) => d.get("s")), [35]);
  const tg = await bot.testMessage("solde", { profile: { [PROFILE_KEY]: { s: 0, [MARQUE]: [COMPTE, MAINTENANT] } },
    now: quand(MAINTENANT + SHARE_AFTER_SECONDS), sender: "telegram-17841400000001", channel: Channel.TELEGRAM, account: lie });
  assert.ok(tg.reply.texts[0].includes("35 crédits"));
  // A turn that is not a message (a reminder): the same account, read before the handler and written after it.
  const rappel = await bot.testDue(null, { profile: tg.profile, now: quand(MAINTENANT + SHARE_AFTER_SECONDS + 60), sender: "telegram-17841400000001", channel: Channel.TELEGRAM });
  assert.ok(rappel.reply.texts[0].includes("30 crédits"));
  assert.deepEqual((await documents(bot.testDb)).map((d) => d.get("s")), [30]);
});

test("un bot relié, base en panne : le tour répond quand même, et rien n'est perdu", async () => {
  const bot = botRelie();
  const lie = { id: COMPTE, linked: true, channels: ["whatsapp", "telegram"] };
  const profil = { [PROFILE_KEY]: { s: 40, [MARQUE]: [COMPTE, MAINTENANT - SHARE_AFTER_SECONDS] } };
  bot.testDb._for = () => null;                          // this run has no database: every call of ctx.db is refused
  const lignes = [];
  const joue1 = await bot.testMessage("lecon", { profile: profil, now: quand(MAINTENANT), account: lie, log: (...dit) => lignes.push(dit.join(" ")) });
  assert.ok(joue1.reply.texts[0].includes("35 crédits"));
  assert.equal(joue1.profile[PROFILE_KEY].s, 35);
  assert.ok(lignes.some((ligne) => ligne.includes("credits: the balance of the account could not be read")));
});

test("la version et le journal le disent", () => {
  const racine = new URL("../", import.meta.url);
  const lire = (nom) => readFileSync(new URL(nom, racine), "utf8");
  const haut = lire("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.74.0\n"));
  assert.equal(JSON.parse(lire("package.json")).version, "0.75.0");
  assert.ok(haut, "## 0.74.0");
  for (const dit of ["bot.linkAccounts()", "ctx.credits.shared", "sharedFrom", "accountChanged", "shared: false", "AccountBalance", "credits_accounts",
    "24 hours", "sync()", "flush()", "0.92.0"]) assert.ok(haut.includes(dit), dit);
  assert.ok(lire("AGENTS.md").includes("Un seul solde pour les messageries reliées"));
  assert.ok(!haut.includes("—"));
});
