// The listing of a hosted bot (`technas/listing`): what a store shows of it.
//
// Built as objects (`Listing`, `Texts`, `Price`, `Publisher`), checked when built with the rules of Technas, sent by
// `technas deploy` under `fiche`, written without deploying by `t.functions.listing`, and shown by `technas list` with
// the link and the QR code of the bot. The rules are held equal to the server and to the Python SDK by
// `test/listing_cases.json`, the same file in the three repositories. No test reaches a real network.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, Country, Reply } from "../src/bot.mjs";
import { ListingStatus, TechnasError, check, createTechnasFunctions, pack, qrText, readManifest } from "../src/functions.js";
import * as rules from "../src/listing.mjs";
import { Categorie, Category, Editeur, Fiche, Listing, ListingError, Price, PriceUnit, Prix, Publisher, Textes, Texts, Unite } from "../src/listing.mjs";
import { SECRET, technas, unzip } from "./helpers.mjs";

const RAW = readFileSync(new URL("./listing_cases.json", import.meta.url));
const CASES = JSON.parse(RAW.toString("utf8"));
const GOOD = CASES.bonne;
// The same file in technas-bot (the server), here and in technas-python. Changing a rule changes the three, and this.
const CONTRACT_SHA256 = "c8304b3c9b77087b607e6b84e201645a45561eaae5a74dec7dd0c29be7f5cf41";
const LINK = "https://wa.me/22872096926?text=Ouvrir%20Exemple";
const QR = ["0000", "0110", "0101", "0000"];

const tmp = mkdtempSync(join(tmpdir(), "technas-listing-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

function play(moves) {
  const raw = structuredClone(GOOD);
  for (const move of moves) {
    const path = move.poser ?? move.retirer;
    let target = raw;
    for (const key of path.slice(0, -1)) target = target[key];
    const last = path[path.length - 1];
    if ("poser" in move) target[last] = move.valeur;
    else if (Array.isArray(target)) target.splice(last, 1);
    else delete target[last];
  }
  return raw;
}

const listing = (changes = {}) => new Listing({
  slug: "exemple-bot", name: "Exemple", icon: GOOD.icone, screenshots: GOOD.captures, tagline: new Texts(GOOD.accroche),
  description: new Texts(GOOD.description), category: Category.EDUCATION,
  prices: [new Price(500, "XOF", { per: PriceUnit.MONTH, countries: [Country.TG, Country.BJ], label: Texts.same("Pack") }), new Price(1.99, "EUR")],
  countries: [Country.TG, Country.BJ, Country.FR],
  publisher: new Publisher("Technas OÜ", { website: "https://technas.fr", email: "hello@technas.fr" }), ...changes });

function refused(build, Kind = ListingError) {
  let error = null;
  try {
    build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  return error;
}

// ---- The contract shared with the server and the Python SDK ------------------------------------------

test("the contract file is the one of the server and of python", () => {
  assert.equal(createHash("sha256").update(RAW).digest("hex"), CONTRACT_SHA256);
});

test("the constants are the ones of the contract", () => {
  const c = CASES.constantes;
  assert.deepEqual([c.langues, c.categories, c.unites, c.reserves], [[...rules.LANGUAGES], [...rules.CATEGORIES], [...rules.UNITS], [...rules.RESERVED].sort()]);
  const L = rules.LIMITS;
  assert.deepEqual(c.limites, { nom: [...L.name], accroche: [...L.tagline], description: [...L.description], libelle: [...L.label], captures: L.screenshots,
    prix: L.prices, pays: L.countries, adresse: L.url, montant: L.amount, editeur_nom: [...L.publisherName] });
});

test(`every valid case is accepted and kept as the server keeps it (${CASES.valides.length})`, () => {
  const wrong = [];
  for (const one of CASES.valides) {
    try {
      const wire = Listing.fromWire(play(one.gestes)).toWire();
      for (const [key, expected] of Object.entries(one.propre ?? {})) assert.deepEqual(wire[key] ?? null, expected, key);
      assert.deepEqual(Listing.fromWire(wire).toWire(), wire);
    } catch (error) {
      wrong.push(`${one.nom}: ${error.message}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test(`every refused case is refused on its field (${CASES.refus.length})`, () => {
  const wrong = [];
  for (const one of CASES.refus) {
    let error = null;
    try {
      Listing.fromWire(play(one.gestes));
    } catch (caught) {
      error = caught;
    }
    if (!(error instanceof ListingError)) wrong.push(`${one.nom}: accepted (${error})`);
    else if (error.field !== one.champ) wrong.push(`${one.nom}: ${error.field} instead of ${one.champ}`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(CASES.refus.length >= 60 && CASES.valides.length >= 12);
});

// ---- Objects, never raw JSON --------------------------------------------------------------------------

test("a listing built from objects is the one of the contract", () => {
  const built = listing();
  assert.deepEqual(built.toWire(), GOOD);
  assert.equal(built.category, Category.EDUCATION);
  assert.equal(built.prices[0].per, PriceUnit.MONTH);
  assert.deepEqual([[...built.prices[0].countries], [...built.countries]], [["TG", "BJ"], ["TG", "BJ", "FR"]]);
  assert.deepEqual([built.tagline.de, built.publisher.email], [GOOD.accroche.de, "hello@technas.fr"]);
  assert.deepEqual([built.free, listing({ prices: undefined }).free, listing({ countries: undefined }).countries], [false, true, null]);
});

test("the French names are the same classes", () => {
  assert.deepEqual([Fiche, Textes, Prix, Unite, Categorie, Editeur], [Listing, Texts, Price, PriceUnit, Category, Publisher]);
});

test("a mistake throws when the object is built and says what to write", () => {
  for (const [changes, field, words] of [
    [{ slug: "Exemple" }, "identifiant", 'slug: "Exemple"'],
    [{ slug: "technas" }, "identifiant", "reserved"],
    [{ name: "X" }, "nom", "2 to 30"],
    [{ icon: "http://media.technas.fr/i.png" }, "icone", "https"],
    [{ screenshots: "https://media.technas.fr/1.png" }, "captures", "list"],
    [{ tagline: "Your level" }, "accroche", "new Texts({"],
    [{ description: { fr: "x" } }, "description", "new Texts({"],
    [{ category: "jeux" }, "categorie", "Category.EDUCATION"],
    [{ prices: [{ montant: 5 }] }, "prix", "new Price("],
    [{ countries: ["tg"] }, "pays", "Country.TG"],
    [{ publisher: "Technas" }, "editeur", "new Publisher("],
    [{ publisher: new Publisher("T") }, "editeur.nom", "2 to 60"],
    [{ publisher: new Publisher("Technas", { website: "technas.fr" }) }, "editeur.site", "https://example.com"],
    [{ publisher: new Publisher("Technas", { email: "hello" }) }, "editeur.email", "hello@example.com"],
  ]) {
    const error = refused(() => listing(changes));
    assert.equal(error.field, field);
    assert.ok(error.message.includes(words), `${words} | ${error.message}`);
  }
});

test("a price is checked when it is built", () => {
  for (const build of [() => new Price(0, "XOF"), () => new Price(5, "xof"), () => new Price(1.999, "EUR"), () => new Price("5", "EUR"),
    () => new Price(5, "EUR", { per: "trimestre" }), () => new Price(5, "EUR", { countries: ["Togo"] }), () => new Price(5, "EUR", { countries: "TG" }),
    () => new Price(5, "EUR", { label: Texts.same("x".repeat(61)) })]) {
    assert.equal(refused(build).field, "prix");
  }
});

test("Texts holds the six languages and nothing else", () => {
  assert.deepEqual(Texts.same("Pack").toWire(), Object.fromEntries(rules.LANGUAGES.map((language) => [language, "Pack"])));
  assert.ok(refused(() => new Texts({ fr: "a", en: "b" }), TypeError).message.includes("missing: pt, es, de, it"));
  assert.ok(refused(() => new Texts({ ...GOOD.accroche, nl: "x" }), TypeError).message.includes("unknown: nl"));
});

test("a status is never declared", () => {
  const error = refused(() => listing({ status: "public" }));
  assert.equal(error.field, "status");
  assert.ok(error.message.includes("never declared"));
  const wire = refused(() => Listing.fromWire({ ...GOOD, statut: "public" }));
  assert.deepEqual([wire.field, wire.message.includes("never declared")], ["statut", true]);
});

// ---- The bot declares it, technas deploy sends it ------------------------------------------------------

const bot = () => new Bot("anglais").onMessage(() => Reply.text("ok"));

test("the manifest carries the listing under fiche, and nothing without one", () => {
  assert.equal("fiche" in bot().manifest(), false);
  const declared = bot();
  assert.deepEqual(declared.listing(listing()).toWire(), GOOD);
  assert.deepEqual(declared.manifest().fiche, GOOD);
  assert.ok(refused(() => declared.listing(listing()), BotError).message.includes("once per bot"));
  assert.ok(refused(() => bot().listing(GOOD), BotError).message.includes("takes a Listing"));       // never raw JSON
  assert.deepEqual(bot().fiche(listing()).toWire(), GOOD);
});

const SOURCE = (withListing) => `import { Bot, Reply } from "technas/bot";
${withListing ? 'import { Category, Listing, Publisher, Texts } from "technas/listing";' : ""}
const bot = new Bot("essai", { fallback: "Un instant." }).onMessage(() => Reply.text("ok"));
${withListing ? `bot.listing(new Listing({ slug: "essai-bot", name: "Essai", icon: "https://example.com/i.png", tagline: Texts.same("Une accroche assez longue"),
  description: Texts.same("x".repeat(50)), category: Category.OTHER, publisher: new Publisher("Essai") }));` : ""}
export const handle = bot.handle;
export default bot;
`;

function folder(name, withListing) {
  const root = join(tmp, name);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), SOURCE(withListing));
  return root;
}

test("listing.mjs travels only when the bot imports it, and the bot loads from the archive layout", async () => {
  const without = unzip(await pack(folder("sans", false)));
  assert.equal("node_modules/technas/listing.mjs" in without, false);
  assert.equal("./listing" in JSON.parse(without["node_modules/technas/package.json"].toString("utf8")).exports, false);
  const root = folder("avec", true);
  const files = unzip(await pack(root));
  assert.ok("node_modules/technas/listing.mjs" in files);
  assert.equal(JSON.parse(files["node_modules/technas/package.json"].toString("utf8")).exports["./listing"], "./listing.mjs");
  assert.equal((await readManifest(root)).fiche.identifiant, "essai-bot");
  assert.equal((await check(root)).manifest.fiche.identifiant, "essai-bot");
});

test("listing.mjs imports nothing", () => {
  const source = readFileSync(new URL("../src/listing.mjs", import.meta.url), "utf8");
  assert.deepEqual(source.split("\n").filter((line) => /^\s*import\s|\brequire\(|\bimport\(/.test(line)), []);
});

// ---- Written without deploying: t.functions.listing ----------------------------------------------------

const STATE = { listing: GOOD, status: "draft", source: "sdk", updated_at: 1766300000, link: LINK, qr: QR, page: null, languages: [...rules.LANGUAGES] };

function client(reply = (req) => ({ status: 200, body: req.method === "DELETE" ? { removed: true } : STATE })) {
  const seen = [];
  const fetch = async (url, init) => {
    const req = { path: new URL(url).pathname, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body } = reply(req);
    return new Response(JSON.stringify(body), { status });
  };
  return { seen, functions: createTechnasFunctions({ secret: SECRET, fetch }) };
}

test("the client reads, writes and removes by the public route", async () => {
  const { seen, functions } = client();
  const state = await functions.listing.get("anglais");
  assert.ok(state.listing instanceof Listing);
  assert.deepEqual(state.listing.toWire(), GOOD);
  assert.deepEqual([state.status, state.source, state.updatedAt, state.link, state.qr, state.page], [ListingStatus.DRAFT, "sdk", 1766300000, LINK, QR, null]);
  assert.equal((await functions.listing.put("anglais", listing())).listing.slug, "exemple-bot");
  assert.equal(await functions.listing.remove("anglais"), true);
  assert.deepEqual(seen.map((r) => [r.method, r.path]), [["GET", "/v1/functions/anglais/listing"], ["PUT", "/v1/functions/anglais/listing"], ["DELETE", "/v1/functions/anglais/listing"]]);
  assert.deepEqual(seen[1].body, { listing: GOOD });                 // the listing, and no status
});

test("the client takes a Listing, never raw JSON, and says what Technas refuses", async () => {
  const { seen, functions } = client();
  await assert.rejects(() => functions.listing.put("anglais", GOOD), (error) => error instanceof TechnasError && error.message.includes("listing is a Listing"));
  assert.deepEqual(seen, []);
  const refusing = client(() => ({ status: 422, body: { code: "invalid_function", message: "The function has defects", defects: ["fiche.identifiant : « exemple-bot » est déjà pris par un autre bot"] } }));
  await assert.rejects(() => refusing.functions.listing.put("anglais", listing()), (error) => error.code === "invalid_function" && JSON.stringify(error.defects).includes("déjà pris"));
});

test("a bot without a listing reads null", async () => {
  const { functions } = client(() => ({ status: 200, body: { listing: null, status: null, link: null, qr: [] } }));
  const state = await functions.listing.get("anglais");
  assert.deepEqual([state.listing, state.status, state.qr], [null, null, []]);
});

// ---- technas list: the link and the QR code of each bot ------------------------------------------------

const FUNCTION = { name: "anglais", runtime: "node", version: 3, events: ["whatsapp.message"], tools: [],
  listing: { slug: "exemple-bot", name: "Exemple", status: "preview", link: LINK, qr: QR, page: "https://bot.technas.fr/b/exemple-bot" } };
const list = async (functions, argv = ["list"]) => {
  const played = await technas(argv, { reply: () => ({ status: 200, body: { functions } }) });
  assert.equal(played.code, 0, played.err);
  return played.out;
};

test("technas list shows the link, the page and the QR code of a bot", async () => {
  const shown = await list([FUNCTION]);
  for (const said of ["listing: Exemple (exemple-bot), preview", `link:    ${LINK}`, "page:    https://bot.technas.fr/b/exemple-bot", qrText(QR).split("\n")[0]]) {
    assert.ok(shown.includes(said), `${said} | ${shown}`);
  }
  assert.equal(qrText(QR).split("\n").length, 2);
});

test("technas list says so when a bot has no link, and nothing without a listing", async () => {
  const shown = await list([{ ...FUNCTION, listing: { slug: "exemple-bot", name: "Exemple", status: "draft", link: null, qr: [], page: null } }]);
  assert.ok(shown.includes("draft") && shown.includes("none yet") && !shown.includes("page:") && !shown.includes("\u2588"), shown);
  const { listing: _, ...bare } = FUNCTION;
  const plain = await list([bare]);
  assert.ok(!plain.includes("listing") && !plain.includes("link"), plain);
  assert.equal("listing" in JSON.parse(await list([bare], ["list", "--json"]))[0], false);
});

test("technas list --json carries the listing", async () => {
  const data = JSON.parse(await list([FUNCTION], ["list", "--json"]));
  assert.deepEqual([data[0].listing.slug, data[0].listing.link, data[0].listing.qr, data[0].listing.status], ["exemple-bot", LINK, QR, "preview"]);
});

test("the QR code is drawn two rows per line, dark on light", () => {
  assert.equal(qrText([]), "");
  assert.equal(qrText(["10", "01"]), "\u2584\u2580");                          // without colours: blocks are the light squares
  assert.equal(qrText(["10", "01"], { color: true }), "\u001b[30;47m\u2580\u2584\u001b[0m");
  assert.equal(qrText(["1", "0", "1"]).split("\n").length, 2);                 // an odd number of rows gets a light one
});
