// 0.8.0 : les fichiers reçus et envoyés, la réponse à un message précis, le canal et la position. Les objets,
// ce qui voyage, ce que montre la commande (`run`, `invoke`, `chat`, `check`). Aucun réseau, aucun terminal réel.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { Bot, BotError, Channel, LIMITS, Location, MEDIA_USER_AGENT, Media, MediaError, MediaKind, MediaRefused, Message, Reply, ReplyError, Quoted, Say, Attachment } from "../src/bot.mjs";
import { LOCAL_MESSAGE_ID, TechnasError, mediaFromFile, mediaFromUrl, messageEvent, readManifest, responseDefects, run } from "../src/functions.js";
import { answered, asked } from "../src/tui.js";
import { technas } from "./helpers.mjs";

const ESC = "\u001b";
const tmp = mkdtempSync(join(tmpdir(), "technas-media-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}
// Un fichier d'un poids connu : 123 290 octets font « 120.4 KB ».
const PHOTO = join(tmp, "photo.jpg");
writeFileSync(PHOTO, Buffer.alloc(123290, 7));
const NOTE = join(tmp, "note vocale.ogg");
writeFileSync(NOTE, Buffer.alloc(2048, 1));

const refused = (run_, type, word) => assert.throws(run_, (error) => error instanceof type && error.message.includes(word), word);
const rejected = async (promise, type, word) => {
  const error = await promise.then(() => assert.fail("should have thrown"), (e) => e);
  assert.ok(error instanceof type && error.message.includes(word), `${word}: ${error}`);
  return error;
};

const BOT = `import { Bot, MediaKind, Reply } from "technas/bot";
const bot = new Bot("accueil", { fallback: "Un instant." });
bot.onMedia(async (message, ctx) => {
  const media = message.media;
  if (media.kind === MediaKind.AUDIO) return "Je ne sais pas encore écouter.";
  const data = await media.download();
  ctx.log("file", media.kind, media.mime, media.name, data.length, message.channel);
  return Reply.text(message.text ? "Bien reçu : " + message.text + "." : "Bien reçu.").quote(message);
});
bot.onMessage((message, ctx) => {
  if (message.mediaRefused) return "Refusé : " + message.mediaRefused + ".";
  if (message.location) return "Noté : " + message.location.latitude + ", " + message.location.longitude + ".";
  if (message.text === "menu") {
    return Reply.quote(message).image("https://exemple.com/menu.jpg", { caption: "Le menu du jour\\nServi à midi" })
      .document("https://exemple.com/facture.pdf", { name: "facture.pdf" }).text("Bon appétit.");
  }
  return message.replyTo ? "Vous répondez à " + message.replyTo.id + "." : "Écrivez « menu ».";
});
export const handle = bot.handle;
`;
const PLAIN = `import { Bot } from "technas/bot";
const bot = new Bot("sans_fichier", { fallback: "Un instant." });
bot.onMessage((message) => "Vous dites : " + message.text);
export const handle = bot.handle;
`;

// ---- Les objets -----------------------------------------------------------------------------------

test("the constants: a channel, the kinds of file, why a file did not come, and their limits", () => {
  assert.deepEqual({ ...Channel }, { WhatsApp: "whatsapp", Instagram: "instagram", Messenger: "messenger", Telegram: "telegram", TechnasChat: "technas_chat", Phone: "phone", Call: "call" });
  assert.deepEqual({ ...MediaKind }, { Image: "image", Audio: "audio", Video: "video", Document: "document", Sticker: "sticker" });
  assert.deepEqual({ ...MediaRefused }, { TooLarge: "too_large", Unavailable: "unavailable" });
  for (const constant of [Channel, MediaKind, MediaRefused]) assert.ok(Object.isFrozen(constant));
  assert.deepEqual([LIMITS.attachments, LIMITS.captionLength, LIMITS.mediaUrlLength, LIMITS.quoteLength, LIMITS.mediaBytes, LIMITS.mediaLinkMinutes, LIMITS.mediaKeptHours, LIMITS.mediaNameLength],
    [3, 1000, 2000, 200, 16 * 1024 * 1024, 15, 24, 200]);
});

test("a reply sends files: image, document, audio, video, started or chained, and travels as media actions", () => {
  const reply = Reply.image("https://exemple.com/menu.jpg", { caption: "Le menu" }).document("https://exemple.com/f.pdf", { name: "facture.pdf", caption: "Votre facture" })
    .audio("https://exemple.com/a.ogg");
  assert.deepEqual(reply.toWire(), { actions: [{ type: "media", genre: "image", url: "https://exemple.com/menu.jpg", legende: "Le menu" },
    { type: "media", genre: "document", url: "https://exemple.com/f.pdf", legende: "Votre facture", nom: "facture.pdf" },
    { type: "media", genre: "audio", url: "https://exemple.com/a.ogg" }] });
  assert.deepEqual(responseDefects("whatsapp.message", reply.toWire()), []);
  assert.deepEqual(reply.attachments.map((file) => [file instanceof Attachment, file.kind, file.url, file.caption, file.name]),
    [[true, "image", "https://exemple.com/menu.jpg", "Le menu", null], [true, "document", "https://exemple.com/f.pdf", "Votre facture", "facture.pdf"],
      [true, "audio", "https://exemple.com/a.ogg", null, null]]);
  assert.deepEqual(reply.texts, ["Le menu", "Votre facture"], "the captions are what the person reads");
  assert.deepEqual(Reply.video("https://exemple.com/v.mp4").toWire(), { actions: [{ type: "media", genre: "video", url: "https://exemple.com/v.mp4" }] }, "a file alone is a reply");
  assert.deepEqual(Reply.document("https://exemple.com/f.pdf").toWire().actions[0], { type: "media", genre: "document", url: "https://exemple.com/f.pdf" });
  assert.deepEqual(Reply.audio("https://exemple.com/a.ogg").text("À écouter.").toWire().actions.map((a) => a.type), ["media", "texte"]);
  // Un Reply ne change jamais : chaque appel en rend un nouveau.
  const first = Reply.text("Voici.");
  assert.notEqual(first.image("https://exemple.com/a.png"), first);
  assert.equal(first.attachments.length, 0);
  // Les fichiers comptent dans les 5 actions, et passent avant un choix ou un passage à un humain.
  assert.deepEqual(Reply.image("https://a.b/1.png").choices("On continue ?", { oui: "Oui" }).toWire().actions.map((a) => a.type), ["media", "choix"]);
  assert.deepEqual(Reply.image("https://a.b/1.png").handoff("Je vous passe quelqu'un.").toWire().actions.map((a) => a.type), ["media", "humain"]);
});

test("a file refused when the reply is built: each message says what to write", () => {
  refused(() => Reply.image("http://exemple.com/a.png"), ReplyError, "https://");
  refused(() => Reply.image(""), ReplyError, "https://");
  refused(() => Reply.image(42), ReplyError, "https://");
  refused(() => Reply.image(`https://exemple.com/${"a".repeat(2000)}`), ReplyError, "2000 at most");
  refused(() => Reply.image("https://a.b/1.png", { caption: "x".repeat(1001) }), ReplyError, "1000");
  refused(() => Reply.image("https://a.b/1.png", "Le menu"), ReplyError, "{ caption:");
  refused(() => Reply.image("https://a.b/1.png", { legende: "Le menu" }), ReplyError, "caption");
  refused(() => Reply.image("https://a.b/1.png", { name: "menu.png" }), ReplyError, "document");
  refused(() => Reply.audio("https://a.b/1.ogg", { caption: "Écoutez" }), ReplyError, "no caption");
  refused(() => Reply.document("https://a.b/1.pdf", { name: "" }), ReplyError, "name");
  const three = Reply.image("https://a.b/1.png").image("https://a.b/2.png").image("https://a.b/3.png");
  refused(() => three.image("https://a.b/4.png"), ReplyError, "3 files at most");
  refused(() => Reply.text("a").text("b").text("c").image("https://a.b/1.png").image("https://a.b/2.png").image("https://a.b/3.png"), ReplyError, "5");
  refused(() => Reply.handoff("Je vous passe quelqu'un.").image("https://a.b/1.png"), ReplyError, "handoff");
  refused(() => new Attachment({}, {}), ReplyError, "Reply.image(");
  refused(() => Reply.sticker("https://a.b/1.gif?v=2"), ReplyError, "A sticker is a WebP file");
  refused(() => Reply.sticker("https://a.b/1.webp", { caption: "Bravo" }), ReplyError, "A sticker has no caption");
  refused(() => Reply.sticker("bravo.webp"), ReplyError, "https://");
});

test("a reply quotes one message: the message itself, what it answers, or an id; once, and the first message carries it", () => {
  const message = new Message({ id: "wamid.7", text: "Ma facture" });
  assert.deepEqual(Reply.text("Reçu.").quote(message).toWire(), { actions: [{ type: "texte", texte: "Reçu." }], citer: "wamid.7" });
  assert.deepEqual(Reply.quote(message).text("Reçu.").toWire(), { actions: [{ type: "texte", texte: "Reçu." }], citer: "wamid.7" });
  assert.deepEqual(Reply.quote("wamid.3").image("https://a.b/1.png").toWire(), { actions: [{ type: "media", genre: "image", url: "https://a.b/1.png" }], citer: "wamid.3" });
  assert.equal(Reply.text("a").quote(new Quoted("wamid.2")).quoted, "wamid.2");
  assert.equal(Reply.text("a").quoted, null);
  assert.equal("citer" in Reply.text("a").toWire(), false);
  assert.deepEqual(responseDefects("whatsapp.message", Reply.text("Reçu.").quote(message).toWire()), []);
  // Un message sans identifiant (un essai sans `id`) ne cite rien, sans erreur : le même code tourne partout.
  assert.equal(Reply.text("a").quote(new Message({ text: "a" })).quoted, null);
  refused(() => Reply.text("a").quote(message).quote(message), ReplyError, "one message");
  refused(() => Reply.text("a").quote(""), ReplyError, "message");
  refused(() => Reply.text("a").quote(42), ReplyError, "message");
  refused(() => Reply.text("a").quote("x".repeat(201)), ReplyError, "200 at most");
  refused(() => Reply.quote(message).toWire(), ReplyError, "");
});

test("during a call and around the AI: files where texts go, a quote where a message is answered", async () => {
  const say = new Say("Je vous envoie le menu.").image("https://a.b/menu.png", { caption: "Le menu" }).document("https://a.b/f.pdf", { name: "f.pdf" });
  assert.deepEqual(say.toWire(), { dire: "Je vous envoie le menu.", actions: [{ type: "media", genre: "image", url: "https://a.b/menu.png", legende: "Le menu" },
    { type: "media", genre: "document", url: "https://a.b/f.pdf", nom: "f.pdf" }] });
  assert.deepEqual(responseDefects("call.speech", say.toWire()), []);
  assert.deepEqual(say.attachments.map((file) => file.kind), ["image", "document"]);
  refused(() => say.video("https://a.b/1.mp4").audio("https://a.b/1.ogg"), ReplyError, "3");
  assert.equal(Say.image, undefined, "a turn starts with what the voice says");

  const bot = new Bot("accueil", { fallback: "Un instant." });
  bot.onCallSpeech(() => "Oui.");
  bot.onCallEnd(() => Reply.image("https://a.b/recu.png", { caption: "Votre reçu" }));
  bot.beforeReply((message) => Reply.document("https://a.b/tarifs.pdf", { name: "tarifs.pdf" }).quote(message));
  assert.deepEqual((await bot.testCallEnd()).reply.toWire(), { actions: [{ type: "media", genre: "image", url: "https://a.b/recu.png", legende: "Votre reçu" }] });
  assert.deepEqual(await bot.handle({ type: "ai.before_reply", id: "wamid.9", text: "tarifs", from: "22890000000", state: {} }, {}),
    { actions: [{ type: "media", genre: "document", url: "https://a.b/tarifs.pdf", nom: "tarifs.pdf" }], citer: "wamid.9" });
  // Après un appel il n'y a aucun message à citer.
  const quoting = new Bot("accueil", { fallback: "Un instant." });
  quoting.onCallSpeech(() => "Oui.");
  quoting.onCallEnd(() => Reply.text("Merci.").quote("wamid.1"));
  await rejected(quoting.testCallEnd(), ReplyError, "quote");
});

// ---- Ce que le bot reçoit -------------------------------------------------------------------------

test("a bot receives files only when it asks: onMedia, or { media: true }; the manifest says so", () => {
  const plain = new Bot("accueil", { fallback: "Un instant." });
  plain.onMessage(() => "a");
  assert.deepEqual([plain.media, plain.receivesMedia, "medias" in plain.manifest()], [false, false, false]);
  const asking = new Bot("accueil", { fallback: "Un instant.", media: true });
  asking.onMessage(() => "a");
  assert.deepEqual([asking.media, asking.receivesMedia, asking.manifest().medias], [true, true, true]);
  const handler = new Bot("accueil", { fallback: "Un instant." });
  assert.equal(handler.onMedia(() => "a"), handler, "chainable, like onMessage");
  assert.deepEqual([handler.media, handler.receivesMedia, handler.manifest().medias, handler.manifest().evenements], [false, true, true, ["whatsapp.message"]]);
  refused(() => new Bot("accueil", { media: "oui" }), BotError, "media: true");
  refused(() => handler.onMedia(() => "b"), BotError, "onMedia");
  refused(() => handler.onMedia("a"), BotError, "function");
});

test("a message carries its channel, a file, what it answers and a place; a file goes to onMedia, the rest to onMessage", async () => {
  const seen = [];
  const bot = new Bot("accueil", { fallback: "Un instant." });
  bot.onMedia((message) => { seen.push(["media", message]); return "fichier"; });
  bot.onMessage((message) => { seen.push(["message", message]); return "texte"; });
  bot.onChoice("oui", (message) => { seen.push(["choice", message]); return "choix"; });
  const event = { type: "whatsapp.message", channel: "whatsapp", id: "wamid.1", text: "Ma facture", choice: null, from: "22890000000", name: "Awa", state: {},
    media: { kind: "image", mime: "image/jpeg", size: 123456, name: null, url: "https://media.technas.fr/a", expires: 1797000900 },
    reply_to: { id: "wamid.0" }, location: { latitude: 6.13, longitude: 1.22 } };
  assert.deepEqual(await bot.handle(event, {}), { actions: [{ type: "texte", texte: "fichier" }] });
  const [where, message] = seen.pop();
  assert.equal(where, "media");
  assert.ok(message.media instanceof Media && message.replyTo instanceof Quoted && message.location instanceof Location && Object.isFrozen(message.media));
  assert.deepEqual([message.channel, message.text, message.id, message.mediaRefused, message.replyTo.id, message.location.latitude, message.location.longitude],
    [Channel.WHATSAPP, "Ma facture", "wamid.1", null, "wamid.0", 6.13, 1.22]);
  assert.deepEqual([message.media.kind, message.media.mime, message.media.size, message.media.name, message.media.url, message.media.expiresAt.getTime()],
    [MediaKind.IMAGE, "image/jpeg", 123456, null, "https://media.technas.fr/a", 1797000900000]);
  // Sans fichier : onMessage, et tout ce qui manque vaut null.
  await bot.handle({ type: "whatsapp.message", text: "Bonjour", from: "22890000000", state: {} }, {});
  const plain = seen.pop();
  assert.deepEqual([plain[0], plain[1].channel, plain[1].media, plain[1].mediaRefused, plain[1].replyTo, plain[1].location], ["message", "whatsapp", null, null, null, null]);
  // Un fichier refusé est un message sans fichier : il arrive dans onMessage, avec sa raison.
  await bot.handle({ type: "whatsapp.message", text: "", from: "22890000000", state: {}, media: null, media_refused: "too_large" }, {});
  const tooLarge = seen.pop();
  assert.deepEqual([tooLarge[0], tooLarge[1].media, tooLarge[1].mediaRefused], ["message", null, MediaRefused.TOO_LARGE]);
  // Un choix garde sa fonction.
  await bot.handle({ type: "whatsapp.message", text: "Oui", choice: "oui", from: "22890000000", state: {} }, {});
  assert.equal(seen.pop()[0], "choice");
  // Sans onMedia, le fichier arrive dans onMessage.
  const one = new Bot("accueil", { fallback: "Un instant.", media: true });
  one.onMessage((received) => `${received.media.kind} ${received.text}`);
  assert.deepEqual(await one.handle(event, {}), { actions: [{ type: "texte", texte: "image Ma facture" }] });
});

test("every type that ends with .message is a message: the same bot answers another channel", async () => {
  const bot = new Bot("accueil", { fallback: "Un instant." });
  bot.onMessage((message) => `${message.channel} : ${message.text}`);
  assert.deepEqual(await bot.handle({ type: "telegram.message", text: "Bonjour", from: "42", state: {} }, {}), { actions: [{ type: "texte", texte: "telegram : Bonjour" }] });
  assert.deepEqual(await bot.handle({ type: "telegram.message", channel: "tg", text: "Bonjour", from: "42", state: {} }, {}), { actions: [{ type: "texte", texte: "tg : Bonjour" }] });
  await rejected(bot.handle({ type: "telegram.reaction", from: "42" }, {}), BotError, "telegram.reaction");
});

test("media.download: the file of this machine, a link by fetch, and an expired link said clearly, never the address", async () => {
  const local = await Media.fromFile(PHOTO);
  assert.deepEqual([local.expired, new Media({ expires: 1 }).expired, new Media({}).expired], [false, true, false]);
  assert.deepEqual([local.kind, local.mime, local.size, local.name, local.url, local.expiresAt > new Date()], ["image", "image/jpeg", 123290, "photo.jpg", pathToFileURL(PHOTO).href, true]);
  const bytes = await local.download();
  assert.ok(bytes instanceof Uint8Array && bytes.length === 123290 && bytes[0] === 7);
  assert.deepEqual([(await Media.fromFile(NOTE)).kind, (await Media.fromFile(NOTE)).mime, (await Media.fromFile(NOTE, { kind: MediaKind.STICKER, name: "a.webp" })).kind], ["audio", "audio/ogg", "sticker"]);
  assert.deepEqual([Media.typeOf("Photo.JPG"), Media.typeOf("facture.pdf"), Media.typeOf("film.mp4"), Media.typeOf("sans_fin"), Media.typeOf(null)],
    [{ kind: "image", mime: "image/jpeg" }, { kind: "document", mime: "application/pdf" }, { kind: "video", mime: "video/mp4" },
      { kind: "document", mime: "application/octet-stream" }, { kind: "document", mime: "application/octet-stream" }]);
  await rejected(Media.fromFile(join(tmp, "absent.jpg")), BotError, "There is no file at");
  await rejected(Media.fromFile(PHOTO, { kind: "photo" }), BotError, "MediaKind.IMAGE");
  await rejected(new Media({ url: pathToFileURL(join(tmp, "absent.jpg")).href }).download(), MediaError, "can no longer be read");

  const SIGNED = "https://media.technas.fr/a?signature=tres_secret";
  const real = globalThis.fetch;
  const asked_ = [];
  try {
    globalThis.fetch = async (url, init) => { asked_.push(url, init.headers["User-Agent"]); return new Response(new Uint8Array([1, 2, 3]), { status: 200 }); };
    assert.deepEqual([...await new Media({ url: SIGNED, expires: Math.floor(Date.now() / 1000) + 60 }).download()], [1, 2, 3]);
    // Le lecteur se nomme : l'hébergeur des fichiers refuse (403) un client sans nom.
    assert.deepEqual([asked_, MEDIA_USER_AGENT], [[SIGNED, "technas-bot"], "technas-bot"]);
    // Passé l'heure : aucune lecture n'est tentée.
    const late = await rejected(new Media({ url: SIGNED, expires: Math.floor(Date.now() / 1000) - 1 }).download(), MediaError, "15 minutes");
    assert.deepEqual([late.code, asked_.length, late.message.includes("signature")], ["media_expired", 2, false]);
    for (const status of [401, 403, 404, 410]) {
      globalThis.fetch = async () => new Response("", { status });
      assert.equal((await rejected(new Media({ url: SIGNED }).download(), MediaError, "expired")).code, "media_expired", String(status));
    }
    globalThis.fetch = async () => new Response("", { status: 500 });
    const down = await rejected(new Media({ url: SIGNED }).download(), MediaError, "HTTP 500");
    globalThis.fetch = async () => { throw new TypeError(`fetch failed ${SIGNED}`); };
    const cut = await rejected(new Media({ url: SIGNED }).download(), MediaError, "could not be reached");
    assert.deepEqual([down.code, cut.code, down.message.includes("signature"), cut.message.includes("signature")], ["media_unavailable", "media_unavailable", false, false]);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal((await rejected(new Media({ url: "ftp://a.b/c" }).download(), MediaError, "no address")).code, "media_unavailable");
  assert.ok(new MediaError("media_expired", "a") instanceof BotError);
});

test("the test helpers: a file of this machine, a quote, a place, a file that did not come", async () => {
  const bot = new Bot("accueil", { fallback: "Un instant." });
  bot.onMedia(async (message) => Reply.text(`${message.media.kind} ${message.media.name} ${(await message.media.download()).length} ${message.text}`).quote(message));
  bot.onMessage((message, ctx) => {
    if (message.mediaRefused) return `refusé ${message.mediaRefused}`;
    ctx.state.seen = true;
    return message.location ? `ici ${message.location.latitude} ${message.location.longitude}` : `répond à ${message.replyTo?.id ?? "rien"} sur ${message.channel}`;
  });
  let played = await bot.testMedia(PHOTO, { caption: "Ma facture", id: "wamid.5" });
  assert.deepEqual([played.reply.texts, played.reply.quoted], [["image photo.jpg 123290 Ma facture"], "wamid.5"]);
  played = await bot.testMedia(NOTE, { kind: MediaKind.DOCUMENT, fileName: "note.bin" });
  assert.deepEqual([played.reply.texts, played.reply.quoted], [["document note.bin 2048 "], null], "without an id, nothing is quoted");
  assert.deepEqual((await bot.testMessage("", { mediaRefused: MediaRefused.TOO_LARGE })).reply.texts, ["refusé too_large"]);
  assert.deepEqual((await bot.testMessage("Oui", { replyTo: "wamid.1" })).reply.texts, ["répond à wamid.1 sur whatsapp"]);
  assert.deepEqual((await bot.testMessage("Oui")).reply.texts, ["répond à rien sur whatsapp"]);
  const placed = await bot.testMessage("", { location: { latitude: 6.13, longitude: 1.22 } });
  assert.deepEqual([placed.reply.texts, placed.state], [["ici 6.13 1.22"], { seen: true }]);
  await rejected(bot.testMedia(join(tmp, "absent.jpg")), BotError, "There is no file at");
  await rejected(bot.testMedia(PHOTO, { caption: 42 }), BotError, "caption");
  await rejected(bot.testMessage("a", { replyTo: 42 }), BotError, 'replyTo: "wamid.1"');
  await rejected(bot.testMessage("a", { location: "Lomé" }), BotError, "latitude: 6.13");
  await rejected(bot.testMessage("a", { location: { latitude: 96, longitude: 1 } }), BotError, "latitude: 6.13");
  await rejected(bot.testMessage("a", { media: "./photo.jpg" }), BotError, 'bot.testMedia("./photo.jpg")');
  await rejected(bot.testMessage("a", { mediaRefused: "trop gros" }), BotError, "MediaRefused.TOO_LARGE");
});

// ---- Ce que Technas refuserait --------------------------------------------------------------------

test("responseDefects: a media action and a quote, as the hub checks them", () => {
  const text = { type: "texte", texte: "a" };
  const image = { type: "media", genre: "image", url: "https://a.b/1.png" };
  const fine = (response, type = "whatsapp.message") => assert.deepEqual(responseDefects(type, response), [], type);
  const wrong = (response, word, type = "whatsapp.message") => assert.ok(responseDefects(type, response).join(" | ").includes(word), `${word}: ${responseDefects(type, response)}`);
  fine({ actions: [image] });
  fine({ actions: [text, { ...image, legende: "Le menu" }, { type: "media", genre: "document", url: "https://a.b/f.pdf", nom: "f.pdf", legende: "a" }], citer: "wamid.1" });
  fine({ actions: [{ type: "media", genre: "audio", url: "https://a.b/1.ogg" }, { type: "media", genre: "video", url: "https://a.b/1.mp4" }] });
  for (const type of ["ai.before_reply", "ai.after_reply", "ai.unknown"]) fine({ actions: [image], citer: "wamid.1" }, type);
  fine({ dire: "Voici.", actions: [image] }, "call.speech");
  fine({ actions: [image] }, "call.end");
  wrong({ actions: [{ type: "media", genre: "dessin", url: "https://a.b/1.webp" }] }, "genre among image, audio, video, document, sticker");
  wrong({ actions: [{ type: "media", genre: "sticker", url: "https://a.b/1.webp", legende: "Bravo" }] }, "not for audio nor sticker");
  wrong({ actions: [{ type: "media", genre: "image", url: "http://a.b/1.png" }] }, "https");
  wrong({ actions: [{ type: "media", genre: "image", url: `https://a.b/${"a".repeat(2000)}` }] }, "2000");
  wrong({ actions: [{ ...image, legende: "x".repeat(1001) }] }, "1000");
  wrong({ actions: [{ type: "media", genre: "audio", url: "https://a.b/1.ogg", legende: "a" }] }, "not for audio");
  wrong({ actions: [{ ...image, nom: "a.png" }] }, "document only");
  wrong({ actions: [image, image, image, image] }, "3 media");
  wrong({ actions: [text], citer: "" }, "citer");
  wrong({ actions: [text], citer: 42 }, "citer");
  wrong({ actions: [text], citer: "x".repeat(201) }, "200");
  wrong({ actions: [image, image, image, image] }, "3", "call.end");
  wrong({ actions: [text], citer: "wamid.1" }, "citer", "call.end");
  wrong({ dire: "a", citer: "wamid.1" }, "citer", "call.speech");
  wrong({ decision: "permettre", citer: "wamid.1" }, "citer", "ai.tool_call");
});

test("the events built by code: a file of this machine for run, an address for invoke, a quote, a place", async () => {
  const media = await mediaFromFile(PHOTO);
  assert.deepEqual({ ...media, expires: 0 }, { kind: "image", mime: "image/jpeg", size: 123290, name: "photo.jpg", url: pathToFileURL(PHOTO).href, expires: 0 });
  assert.deepEqual(messageEvent("Ma facture", { media, replyTo: "wamid.1", location: { latitude: 6.13, longitude: 1.22 }, id: "wamid.2" }),
    { type: "whatsapp.message", text: "Ma facture", from: "22890000000", name: "Test", id: "wamid.2", media, reply_to: { id: "wamid.1" }, location: { latitude: 6.13, longitude: 1.22 } });
  assert.deepEqual(messageEvent("42"), { type: "whatsapp.message", text: "42", from: "22890000000", name: "Test" }, "nothing more than before for a plain message");
  const hosted = mediaFromUrl("https://exemple.com/dossier/facture.pdf?v=2");
  assert.deepEqual({ ...hosted, expires: 0 }, { kind: "document", mime: "application/pdf", size: 0, name: "facture.pdf", url: "https://exemple.com/dossier/facture.pdf?v=2", expires: 0 });
  for (const wrong of ["http://exemple.com/a.png", "exemple.com/a.png", "", 42, "https://exemple.com/a b.png"]) {
    assert.throws(() => mediaFromUrl(wrong), (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("https://"), String(wrong));
  }
  await assert.rejects(mediaFromFile(join(tmp, "absent.jpg")), (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("no file"));
  assert.throws(() => messageEvent("a", { media: "./photo.jpg" }), (error) => error instanceof TechnasError && error.message.includes("mediaFromFile"));
  assert.throws(() => messageEvent("a", { replyTo: 42 }), (error) => error instanceof TechnasError && error.message.includes("replyTo"));
  assert.throws(() => messageEvent("a", { location: { latitude: "6" } }), (error) => error instanceof TechnasError && error.message.includes("latitude"));
});

// ---- Sur le poste : run, check, chat --------------------------------------------------------------

test("run on this machine: the bot receives the file as Technas gives it, reads it, and quotes the message played", async () => {
  const root = folder({ "bot.mjs": BOT });
  assert.equal((await readManifest(root)).medias, true);
  let result = await run(root, messageEvent("Ma facture", { media: await mediaFromFile(PHOTO) }));
  assert.deepEqual([result.ok, result.response, result.logs.trim()],
    [true, { actions: [{ type: "texte", texte: "Bien reçu : Ma facture." }], citer: LOCAL_MESSAGE_ID }, "file image image/jpeg photo.jpg 123290 whatsapp"]);
  assert.equal(LOCAL_MESSAGE_ID, "local");
  result = await run(root, messageEvent("", { media: await mediaFromFile(NOTE), id: "wamid.8" }));
  assert.deepEqual(result.response, { actions: [{ type: "texte", texte: "Je ne sais pas encore écouter." }] });
  // Plus de 16 Mo : le fichier ne vient pas, la raison oui, comme chez Technas.
  result = await run(root, messageEvent("", { media: { ...await mediaFromFile(PHOTO), size: LIMITS.mediaBytes + 1 } }));
  assert.deepEqual(result.response, { actions: [{ type: "texte", texte: "Refusé : too_large." }] });
  result = await run(root, { ...messageEvent(""), media: null, media_refused: "unavailable" });
  assert.deepEqual(result.response, { actions: [{ type: "texte", texte: "Refusé : unavailable." }] });
  result = await run(root, messageEvent("Oui", { replyTo: "wamid.1" }));
  assert.deepEqual(result.response, { actions: [{ type: "texte", texte: "Vous répondez à wamid.1." }] });
  result = await run(root, messageEvent("", { location: { latitude: 6.13, longitude: 1.22 } }));
  assert.deepEqual(result.response, { actions: [{ type: "texte", texte: "Noté : 6.13, 1.22." }] });
  // Un bot qui ne lit pas les fichiers n'en reçoit pas : le dire, avec quoi écrire.
  const plain = folder({ "bot.mjs": PLAIN });
  assert.equal("medias" in await readManifest(plain), false);
  await assert.rejects(run(plain, messageEvent("a", { media: await mediaFromFile(PHOTO) })),
    (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("bot.onMedia(") && error.message.includes("{ media: true }"));
});

test("technas run --media, --reply-to, --location: the conversation as the person lives it", async () => {
  const root = folder({ "bot.mjs": BOT });
  const shown = async (...argv) => {
    const r = await technas(["run", root, ...argv]);
    assert.deepEqual([r.code, r.err], [0, ""], argv.join(" "));
    return r.out.replace(/\d+ ms/, "N ms");
  };
  assert.equal(await shown("--media", PHOTO, "--message", "Ma facture"),
    "Test › [image photo.jpg · 120.4 KB] Ma facture\nBot › Bien reçu : Ma facture.\n      replying to local\nok · local · N ms\nlogs:\n  file image image/jpeg photo.jpg 123290 whatsapp\n");
  assert.equal(await shown("--media", PHOTO), "Test › [image photo.jpg · 120.4 KB]\nBot › Bien reçu.\n      replying to local\nok · local · N ms\nlogs:\n  file image image/jpeg photo.jpg 123290 whatsapp\n");
  assert.equal(await shown("--media", NOTE), "Test › [audio note vocale.ogg · 2.0 KB]\nBot › Je ne sais pas encore écouter.\nok · local · N ms\n");
  assert.equal(await shown("--message", "Oui", "--reply-to", "wamid.1"), "Test › Oui\n       replying to wamid.1\nBot › Vous répondez à wamid.1.\nok · local · N ms\n");
  assert.equal(await shown("--location", "6.13,1.22"), "Test › [location 6.13, 1.22]\nBot › Noté : 6.13, 1.22.\nok · local · N ms\n");
  assert.equal(await shown("--location", "-6.0, 1.50", "--sender-name", "Awa"), "Awa › [location -6, 1.5]\nBot › Noté : -6, 1.5.\nok · local · N ms\n");
  // Une image avec sa légende sur deux lignes, un document, un texte, et la citation sous le premier message.
  assert.equal(await shown("--message", "menu"), "Test › menu\nBot › [image] https://exemple.com/menu.jpg\n      Le menu du jour\n      Servi à midi\n      replying to local\n"
    + "Bot › [document facture.pdf] https://exemple.com/facture.pdf\nBot › Bon appétit.\nok · local · N ms\n");
  // --raw et --json : ce qui voyage, intact.
  const wire = { actions: [{ type: "media", genre: "image", url: "https://exemple.com/menu.jpg", legende: "Le menu du jour\nServi à midi" },
    { type: "media", genre: "document", url: "https://exemple.com/facture.pdf", nom: "facture.pdf" }, { type: "texte", texte: "Bon appétit." }], citer: "local" };
  let r = await technas(["run", root, "--message", "menu", "--raw"]);
  assert.deepEqual([r.code, JSON.parse(r.out)], [0, wire]);
  r = await technas(["run", root, "--message", "menu", "--json"]);
  assert.deepEqual([r.code, JSON.parse(r.out).response, r.out.includes(ESC)], [0, wire, false]);
  r = await technas(["run", root, "--media", PHOTO, "--json"]);
  assert.deepEqual([JSON.parse(r.out).ok, JSON.parse(r.out).response.citer], [true, "local"]);
  // Sur un terminal : les mêmes mots, en couleurs.
  r = await technas(["run", root, "--media", PHOTO, "--message", "Ma facture"], { outTty: true });
  assert.ok(r.out.includes(ESC) && r.out.includes("[image photo.jpg · 120.4 KB]") && r.out.includes("replying to local"));
});

test("technas run: what is wrong on the command line is said with what to write, and nothing runs", async () => {
  const root = folder({ "bot.mjs": BOT });
  const usage = async (argv, word) => {
    const r = await technas(["run", root, ...argv]);
    assert.deepEqual([r.code, r.out, r.err.includes(word)], [2, "", true], `${argv.join(" ")}: ${r.err}`);
  };
  await usage(["--media", join(tmp, "absent.jpg")], "there is no file at");
  await usage(["--media", "https://exemple.com/a.png"], "--media ./photo.jpg");
  await usage(["--location", "Lomé"], "--location 6.13,1.22");
  await usage(["--location", "96,1"], "--location 6.13,1.22");
  await usage(["--location", "6.13"], "--location 6.13,1.22");
  await usage(["--reply-to", "wamid.1"], "--message");
  await usage(["--message", "a", "--reply-to", "x".repeat(201)], "200");
  await usage(["--media", PHOTO, "--tool", "etat"], "--media");
  await usage(["--call-start", "--location", "6,1"], "--location");
  // Un bot qui ne lit pas les fichiers : une erreur, pas un fichier perdu en silence.
  const r = await technas(["run", folder({ "bot.mjs": PLAIN }), "--media", PHOTO]);
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.ok(r.err.includes("this bot does not receive files") && r.err.includes("bot.onMedia("), r.err);
});

test("technas invoke --media: an https address the hosted bot reads; the answer is shown the same way", async () => {
  const body = { ok: true, outcome: "ok", version: 3, ms: 41, logs: "",
    response: { actions: [{ type: "media", genre: "image", url: "https://exemple.com/menu.jpg", legende: "Le menu" }], citer: "wamid.1" } };
  let r = await technas(["invoke", "accueil", "--media", "https://exemple.com/photos/photo.jpg", "--message", "Ma facture", "--reply-to", "wamid.1", "--location", "6.13,1.22"],
    { reply: () => ({ status: 200, body }) });
  const sent = r.seen[0].body.event;
  assert.deepEqual({ ...sent, media: { ...sent.media, expires: 0 } }, { type: "whatsapp.message", text: "Ma facture", from: "22890000000", name: "Test",
    media: { kind: "image", mime: "image/jpeg", size: 0, name: "photo.jpg", url: "https://exemple.com/photos/photo.jpg", expires: 0 },
    reply_to: { id: "wamid.1" }, location: { latitude: 6.13, longitude: 1.22 } });
  assert.deepEqual([r.code, r.out], [0, "Test › [image photo.jpg] [location 6.13, 1.22] Ma facture\n       replying to wamid.1\nBot › [image] https://exemple.com/menu.jpg\n      Le menu\n"
    + "      replying to wamid.1\nok · v3 · 41 ms\n"]);
  r = await technas(["invoke", "accueil", "--media", "./photo.jpg"], { reply: () => ({ status: 200, body }) });
  assert.deepEqual([r.code, r.seen.length, r.err.includes("https://")], [2, 0, true]);
});

test("technas check: the media line, only for a bot that reads files", async () => {
  let r = await technas(["check", folder({ "bot.mjs": BOT })]);
  assert.equal(r.code, 0, r.err);
  const rows = r.out.split("\n");
  const at = rows.findIndex((row) => row.startsWith("  media "));
  assert.equal(rows[at], "  media     received (kept 24 h, link valid 15 min)");
  assert.ok(rows[at + 1].startsWith("  team ") && rows[at + 2].startsWith("  sdk "), "after what the bot does, then who is told, before what travels");
  r = await technas(["check", folder({ "bot.mjs": BOT }), "--json"]);
  assert.equal(JSON.parse(r.out).manifest.medias, true);
  r = await technas(["check", folder({ "bot.mjs": PLAIN })]);
  assert.deepEqual([r.code, r.out.includes("\n  media ")], [0, false]);
  // Un manifeste écrit à la main : `medias` est vrai ou faux.
  const bare = folder({ "technas.json": JSON.stringify({ nom: "nu", runtime: "node", entree: "bot.mjs", medias: "oui" }), "bot.mjs": "export async function handle() { return { actions: [] }; }\n" });
  r = await technas(["check", bare]);
  assert.ok(r.code === 1 && r.err.includes("medias"), r.err);
});

test("chat: /media sends a file of this machine, with its caption; a missing file and a bot that reads none are said", async () => {
  const root = folder({ "bot.mjs": BOT });
  let r = await technas(["chat", root], { outTty: true, keys: [`/media ${PHOTO} Ma facture\r`, `/media ${NOTE}\r`, "/media\r", `/media ${join(tmp, "absent.jpg")}\r`, "\u0003"], env: { NO_COLOR: "1" } });
  assert.deepEqual([r.code, r.err], [0, ""]);
  const shown = r.out.split("\n").map((line) => line.split("\r").at(-1).replace(`${ESC}[2K`, "").replace(/\d+ ms/, "N ms"));
  assert.deepEqual(shown.slice(0, 2), ["Technas chat · accueil · on this machine, nothing is sent", "Write a message and press enter. /media FILE sends a file, /reset forgets the memory, Ctrl-C leaves."]);
  for (const line of ["Test › [image photo.jpg · 120.4 KB] Ma facture", "Bot › Bien reçu : Ma facture.", "      replying to local", "  │ log · file image image/jpeg photo.jpg 123290 whatsapp",
    "Test › [audio note vocale.ogg · 2.0 KB]", "Bot › Je ne sais pas encore écouter.", "  │ ! name a file of this machine: /media ./photo.jpg (a caption may follow)",
    `  │ ! there is no file at ${join(tmp, "absent.jpg")}: /media ./photo.jpg (a caption may follow)`]) assert.ok(shown.includes(line), `${line}\n${shown.join("\n")}`);
  assert.ok(shown.at(-2).startsWith("Conversation over · 2 messages"), shown.at(-2));
  r = await technas(["chat", folder({ "bot.mjs": PLAIN })], { outTty: true, keys: [`/media ${PHOTO}\r`, "\u0003"], env: { NO_COLOR: "1" } });
  assert.ok(r.code === 0 && r.out.includes("this bot does not receive files") && r.out.includes("Conversation over · 0 messages"), r.out);
});

// ---- Le rendu, mot pour mot -----------------------------------------------------------------------

test("the conversation: what a person sends and what the bot sends, in the forms the python command shares", () => {
  const person = (event) => asked({ type: "whatsapp.message", from: "22890000000", name: "Test", ...event });
  assert.deepEqual(person({ text: "légende", media: { kind: "image", name: "photo.jpg", size: 123290 } }), ["Test › [image photo.jpg · 120.4 KB] légende"]);
  assert.deepEqual(person({ text: "", media: { kind: "document", name: "gros.pdf", size: 2411725 } }), ["Test › [document gros.pdf · 2.3 MB]"]);
  assert.deepEqual(person({ text: "", media: { kind: "sticker", name: null, size: 0 } }), ["Test › [sticker]"]);
  assert.deepEqual(person({ text: "", media: null, media_refused: "too_large" }), ["Test › [file refused · too_large]"]);
  assert.deepEqual(person({ text: "", location: { latitude: 6.13, longitude: 1.22 } }), ["Test › [location 6.13, 1.22]"]);
  assert.deepEqual(person({ text: "", location: { latitude: 6.1300004, longitude: -1 } }), ["Test › [location 6.13, -1]"]);
  assert.deepEqual(person({ text: "Oui", name: "Awa", reply_to: { id: "wamid.1" } }), ["Awa › Oui", "      replying to wamid.1"]);
  const bot = (response) => answered(response);
  assert.deepEqual(bot({ actions: [{ type: "media", genre: "image", url: "https://exemple.com/menu.jpg", legende: "Le menu" }] }), ["Bot › [image] https://exemple.com/menu.jpg", "      Le menu"]);
  assert.deepEqual(bot({ actions: [{ type: "media", genre: "document", url: "https://exemple.com/f.pdf", nom: "facture.pdf" }] }), ["Bot › [document facture.pdf] https://exemple.com/f.pdf"]);
  assert.deepEqual(bot({ actions: [{ type: "texte", texte: "Reçu." }, { type: "texte", texte: "Merci." }], citer: "wamid.1" }), ["Bot › Reçu.", "      replying to wamid.1", "Bot › Merci."]);
  assert.deepEqual(bot({ actions: [{ type: "media", genre: "audio", url: "https://exemple.com/a.ogg" }], citer: "wamid.1" }), ["Bot › [audio] https://exemple.com/a.ogg", "      replying to wamid.1"]);
});

test("a sticker leaves by its address, and as an image where the channel has none", async () => {
  const { fallbacks } = await import("../src/channels.js");
  const wire = Reply.text("Bravo !").sticker("https://a.b/1.webp").toWire();
  assert.deepEqual(wire.actions[1], { type: "media", genre: "sticker", url: "https://a.b/1.webp" });
  assert.equal(Reply.sticker("https://a.b/s/42?size=512").attachments[0].kind, MediaKind.STICKER);
  for (const [channel, name] of [["instagram", "Instagram"], ["messenger", "Messenger"]]) {
    assert.deepEqual([...fallbacks(wire, channel)],
      [`${name} has no sticker of your own: the file leaves as an image, or as its address when ${name} does not take it.`]);
  }
  assert.deepEqual([...fallbacks(wire, "telegram"), ...fallbacks(wire, "whatsapp")], []);
});
