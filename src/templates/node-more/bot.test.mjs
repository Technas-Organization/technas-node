// The tests of the bot, on this machine: no network, no key, nothing sent.   node --test
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import { CallEndReason, Channel, KeysEnd, Language, MediaKind, MediaRefused, StatusKind, UnknownReason } from "technas/bot";

import { CHECK_TAKES, DOCUMENT_NAME, Detail, Files, Job, Kept, Key, LOOK_AGAIN, MOST_PARCELS, Pick, REPORT_TAKES, Secret, Step, Tool, Tracked, bot } from "./bot.mjs";
import { deliveryFees, isOpen } from "./boutique/livraison.mjs";

// The value a test gives to the secret of the bot: never a real one.
const SECRETS = { [Secret.OrdersApiKey]: "test" };
// The id a test gives to the message of the person: what the bot quotes when it answers that message.
const MESSAGE_ID = "wamid.test";

// The bot calls an API: the tests answer in its place.
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const api = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };

test("a greeting is answered with one text", async () => {
  const { reply } = await bot.testMessage("Bonjour", { name: "Awa" });
  assert.equal(reply.texts.length, 1);
  assert.ok(reply.texts[0].startsWith("Bonjour Awa"));
});

test("a conversation in two turns, then a button", async () => {
  let turn = await bot.testMessage("livraison");
  assert.deepEqual(turn.state, { step: Step.WaitingNumber });

  turn = await bot.testMessage("42", { state: turn.state });            // the memory of the first turn
  assert.deepEqual(turn.reply.options.map((choice) => choice.id), [Pick.Yes, Pick.No]);
  assert.deepEqual(turn.state, { step: Step.WaitingConfirmation, order: "42" });

  turn = await bot.testMessage("Oui, livrez-moi", { choice: Pick.Yes, state: turn.state });
  assert.equal(turn.reply.texts[0], "C'est noté : la commande 42 part en livraison.");
  assert.deepEqual(turn.state, {});                                     // forgotten
});

test("the opening hours follow the local time", async () => {
  const noon = await bot.testMessage("horaires", { now: new Date("2026-12-14T12:00:00Z") });   // a Monday, noon in Lomé
  assert.ok(noon.reply.texts[0].endsWith("La boutique est ouverte."));
  const night = await bot.testMessage("horaires", { now: new Date("2026-12-14T23:00:00Z") });
  assert.ok(night.reply.texts[0].endsWith("La boutique est fermée."));
  assert.equal(night.reply.texts.length, 2);
});

test("an order number is read at the API, and a link follows", async () => {
  api(200, { etat: "expédiée" });
  const { reply } = await bot.testMessage("42", { secrets: SECRETS });
  assert.equal(reply.texts[0], "Commande 42 : expédiée.");
  assert.equal(reply.links[0].url, "https://example.com/c/42");
});

test("when the API fails, or the secret is missing, the person is handed to the team", async () => {
  api(500, {});
  assert.ok((await bot.testMessage("42", { secrets: SECRETS })).reply.handsOff);
  assert.ok((await bot.testMessage("42")).reply.handsOff);              // no secret: MissingSecret, caught by the bot
});

test("the Technas SDK inside the bot: a payment link, and an answer of the AI", async () => {
  // A fake client stands for ctx.technas: nothing is called, nothing is charged.
  const asked = [];
  const technas = {
    pay: { payments: { create: async (input) => { asked.push(input); return { checkoutUrl: "https://pay.example.com/p/1" }; } } },
    llm: { chat: async ({ messages }) => ({ content: `Réponse à : ${messages.at(-1).content}` }) },
  };
  const paid = await bot.testMessage("payer", { technas, name: "Awa" });
  assert.equal(paid.reply.links[0].url, "https://pay.example.com/p/1");
  assert.equal(paid.reply.texts[0], "Votre commande : 5 000 FCFA.");  // the sentence and the payment read the same Money
  assert.deepEqual([String(asked[0].amount), asked[0].customer.name, asked[0].customer.phone], ["5 000 FCFA", "Awa", "+22890000000"]);

  const answered = await bot.testMessage("question Livrez-vous à Kpalimé ?", { technas });
  assert.deepEqual(answered.reply.texts, ["Réponse à : Livrez-vous à Kpalimé ?"]);
});

test("« conseiller » hands over", async () => {
  assert.ok((await bot.testMessage("conseiller")).reply.handsOff);
});

test("the tools", async () => {
  api(200, { etat: "expédiée" });
  const state = await bot.testTool(Tool.OrderState, { numero: "42" }, { secrets: SECRETS });
  assert.deepEqual(state.content, { numero: "42", etat: "expédiée" });
  assert.equal(state.links.length, 1);

  const fees = await bot.testTool(Tool.DeliveryFees, { ville: "Lomé", express: true, colis: 2 });
  assert.deepEqual(fees.content, { ville: "Lomé", frais: 4000, devise: "XOF" });
  await assert.rejects(bot.testTool(Tool.DeliveryFees, {}), /`ville` is required/);
});

test("a person sends a file: the bot reads it, and answers that very message", async () => {
  // A file of this machine stands for the photo: nothing is downloaded, nothing is sent.
  const folder = await mkdtemp(join(tmpdir(), "bot-"));
  try {
    const photo = join(folder, "photo.jpg");
    await writeFile(photo, new Uint8Array(2048));
    const { reply } = await bot.testMedia(photo, { caption: "Ma facture", id: MESSAGE_ID });
    assert.deepEqual(reply.texts, ["Bien reçu : photo.jpg, 2 Ko (« Ma facture »)."]);
    assert.equal(reply.quoted, MESSAGE_ID);                              // shown as a reply to the photo

  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a photo of a receipt is kept at your API, then acknowledged under that photo", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bot-"));
  try {
    const photo = join(folder, "recu.jpg");
    await writeFile(photo, new Uint8Array(2048));
    const sent = [];
    globalThis.fetch = async (url, init) => { sent.push({ url, init }); return new Response(JSON.stringify({ id: "R-7" }), { status: 201 }); };
    const { reply, state } = await bot.testMedia(photo, { caption: "Mon reçu", id: MESSAGE_ID, secrets: SECRETS });
    assert.deepEqual(reply.texts, ["Reçu enregistré (n° R-7). Merci, nous le vérifions."]);
    assert.equal(reply.quoted, MESSAGE_ID);
    assert.deepEqual(state, { receipt: "R-7" });
    assert.deepEqual([sent[0].url, sent[0].init.method, sent[0].init.body.length], ["https://api.example.com/receipts", "POST", 2048]);   // the bytes of the photo

    api(500, {});
    assert.ok((await bot.testMedia(photo, { caption: "Mon reçu", secrets: SECRETS })).reply.texts[0].includes("à nouveau"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a voice note is written down by our AI, then answered", async () => {
  const folder = await mkdtemp(join(tmpdir(), "bot-"));
  try {
    const voice = join(folder, "note.ogg");
    await writeFile(voice, new Uint8Array(10));
    // A fake client stands for ctx.technas: nothing is sent, no AI credit is spent.
    const heard = (text) => ({ speech: { transcribe: async ({ audio }) => ({ text, language: Language.FR, durationSeconds: audio.length ? 3 : 0, creditsCharged: 1 }) } });
    assert.deepEqual((await bot.testMedia(voice, { technas: heard("Quels sont vos horaires ?") })).reply.texts,
      ["Nous ouvrons du lundi au samedi, de 8 h à 18 h."]);
    assert.ok((await bot.testMedia(voice, { technas: heard("Je cherche un cadeau") })).reply.texts[0].startsWith("J'ai bien entendu : « Je cherche un cadeau »."));
    const failing = { speech: { transcribe: async () => { throw new Error("no AI credit left"); } } };
    assert.ok((await bot.testMedia(voice, { technas: failing })).reply.texts[0].includes("pas pu écouter"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a file that could not come is said, with the reason", async () => {
  const heavy = await bot.testMessage("", { mediaRefused: MediaRefused.TOO_LARGE });
  assert.ok(heavy.reply.texts[0].includes("trop lourd"));
  const unread = await bot.testMessage("", { mediaRefused: MediaRefused.UNAVAILABLE });
  assert.ok(unread.reply.texts[0].includes("à nouveau"));
});

test("« catalogue » sends an image, then a document with its name", async () => {
  const { reply } = await bot.testMessage("catalogue");
  assert.deepEqual(reply.attachments.map((file) => [file.kind, file.url]), [[MediaKind.IMAGE, Files.Catalogue], [MediaKind.DOCUMENT, Files.Prices]]);
  assert.equal(reply.attachments[1].name, Files.PricesName);
  assert.equal(reply.quoted, null);
  const answered = await bot.testMessage("catalogue", { replyTo: MESSAGE_ID });   // the person answers one message: the reply quotes it
  assert.equal(answered.reply.quoted, MESSAGE_ID);
});

test("the bot hears what became of the catalogue, without waiting for read", async () => {
  assert.equal((await bot.testMessage("catalogue")).reply.tracked, Tracked.Catalogue);
  assert.equal((await bot.testStatus(StatusKind.DELIVERED, { key: Tracked.Catalogue })).state[Kept.Catalogue], StatusKind.DELIVERED);
  assert.equal((await bot.testStatus(StatusKind.READ, { key: Tracked.Catalogue })).state[Kept.Catalogue], StatusKind.READ);
  const lost = await bot.testStatus(StatusKind.FAILED, { key: Tracked.Catalogue, errorCode: 131047 });
  assert.ok(lost.state[Kept.Catalogue] === StatusKind.FAILED && lost.logs.join(" ").includes("131047"));
  assert.deepEqual((await bot.testStatus(StatusKind.READ, { key: "autre" })).state, {});   // another key: nothing kept
});

test("a place the person shares, and an answer to one message in particular", async () => {
  const place = await bot.testMessage("", { location: { latitude: 6.13, longitude: 1.22 } });
  assert.ok(place.reply.texts[0].startsWith("Merci"));
  const lines = [];
  await bot.testMessage("Bonjour", { replyTo: MESSAGE_ID, log: (...parts) => lines.push(parts.join(" ")) });
  assert.ok(lines.includes(`answers the message ${MESSAGE_ID}`));
});

test("the second file of the bot is plain code, tested alone", () => {
  assert.equal(deliveryFees("Kpalimé").frais, 1000);
  assert.ok(isOpen({ weekday: 1, hour: 9 }) && !isOpen({ weekday: 7, hour: 9 }));
});

test("a voice call: the greeting, a turn with a link sent on WhatsApp, a handoff, a hangup", async () => {
  const start = await bot.testCallStart();
  assert.ok(start.say.sentence.startsWith("Bonjour"));

  const turn = await bot.testCallSpeech("Où est la commande 42 ?", { state: start.state });
  assert.ok(turn.say.sentence.includes("La commande 42"));
  assert.equal(turn.say.ending, null);                                  // the call goes on
  assert.equal(turn.say.links[0].url, "https://example.com/c/42");      // sent on WhatsApp during the call
  assert.deepEqual(turn.state, { order: "42" });                        // the same memory as written messages

  assert.ok((await bot.testCallSpeech("Je veux un conseiller")).say.handsOff);
  assert.ok((await bot.testCallSpeech("Merci, au revoir")).say.hangsUp);
  assert.equal((await bot.testCallSpeech("euh")).say.actions.length, 0);    // never silent: a sentence all the same
});

test("keys pressed during a call: the menu, an order number, anything else", async () => {
  assert.ok((await bot.testCallKeys(Key.Order)).say.sentence.includes("puis dièse"));
  const order = await bot.testCallKeys("42", { end: KeysEnd.TERMINATOR });
  assert.equal(order.say.sentence, "Je regarde votre commande, restez en ligne.");   // the person waits on the line
  assert.deepEqual(order.later[0].data, { [Kept.Checking]: "42" });
  assert.equal(order.later[0].after, CHECK_TAKES);
  assert.ok((await bot.testCallKeys("42", { end: KeysEnd.TIMEOUT })).say.sentence.startsWith("Pour une commande"));
});

test("an order checked during a call is said if the person is still there, written otherwise", async () => {
  api(200, { etat: "expédiée" });
  const [asked] = (await bot.testCallKeys("42")).later;
  const said = await bot.testDue(asked.data, { channel: Channel.CALL, secrets: SECRETS });   // still on the call
  assert.equal(said.say.sentence, "Votre commande 42 est expédiée. Je vous envoie le suivi par message.");
  assert.equal(said.reply.links[0].url, "https://example.com/c/42");   // the link leaves by message
  const written = await bot.testDue(asked.data, { secrets: SECRETS });   // the call is over: both are written
  assert.ok(written.say === null && written.reply.texts[0].startsWith("Votre commande 42 est expédiée"));
  assert.deepEqual(written.state, { order: "42" });
  api(500, {});                                                         // the API is down: handed to the team
  assert.ok((await bot.testDue(asked.data, { channel: Channel.CALL, secrets: SECRETS })).say.handsOff);
});

test("after the call: a message, a word about the silence, or nothing", async () => {
  const ended = await bot.testCallEnd({ reason: CallEndReason.HANGUP, duration: 95, turns: 6, state: { order: "42" } });
  assert.deepEqual(ended.reply.texts, ["Merci pour votre appel (95 s). Votre commande 42 est suivie ici."]);
  const silent = await bot.testCallEnd({ reason: CallEndReason.SILENCE, duration: 30 });
  assert.ok(silent.reply.texts[0].startsWith("Nous ne vous avons pas entendu"));
  const handed = await bot.testCallEnd({ reason: CallEndReason.HANDOFF, turns: 2 });
  assert.ok(handed.passed && handed.reply === null);                            // nothing is sent
});

test("before our AI answers: the bot answers the hours itself, and leaves the rest to the AI", async () => {
  const before = await bot.testBeforeReply("Horaires");
  assert.deepEqual(before.reply.texts, ["Nous ouvrons du lundi au samedi, de 8 h à 18 h."]);
  assert.ok((await bot.testBeforeReply("Où est ma commande ?")).passed);        // the AI answers
});

test("our AI calls a function: allowed, refused with a reason, or called with something else", async () => {
  const allowed = await bot.testToolCall(Tool.DeliveryFees, { ville: "Lomé", colis: MOST_PARCELS });
  assert.ok(allowed.passed);
  const denied = await bot.testToolCall(Tool.DeliveryFees, { ville: "Lomé", colis: MOST_PARCELS + 2 });
  assert.deepEqual([denied.decision, denied.reason], ["deny", `Au-delà de ${MOST_PARCELS} colis, un conseiller établit le devis.`]);
  // call.replace lays what the bot gives over what the AI chose: `numero` stays, `detail` changes.
  const replaced = await bot.testToolCall(Tool.OrderState, { numero: "42", detail: Detail.Full });
  assert.deepEqual([replaced.decision, replaced.arguments], ["replace", { numero: "42", detail: Detail.Short }]);
});

test("our AI wrote its answer: one line is added when it is about an order, sent as it is otherwise", async () => {
  const looked = await bot.testAfterReply("Elle part demain.", { tools: [Tool.OrderState] });     // the AI read the order
  assert.ok(looked.reply.texts[0].startsWith("Elle part demain.") && looked.reply.texts[0].includes("conseiller"));
  const asked = await bot.testAfterReply("Elle part demain.", { question: "Où est ma commande ?" });   // the person spoke of one
  assert.deepEqual(asked.reply.texts, looked.reply.texts);
  assert.ok((await bot.testAfterReply("Bonjour !")).passed);                    // unchanged
});

test("our AI has no answer: the bot hands over itself, or lets Technas do it", async () => {
  assert.ok((await bot.testUnknown("Vous livrez sur Mars ?")).reply.handsOff);
  assert.ok((await bot.testUnknown("Vous livrez sur Mars ?", { reason: UnknownReason.UNKNOWN })).reply.handsOff);
  for (const reason of [UnknownReason.UNAVAILABLE, UnknownReason.NO_CREDITS, UnknownReason.OFF]) {
    assert.ok((await bot.testUnknown("Bonjour", { reason })).passed, reason);   // the handoff of Technas is sent
  }
});

// A Monday at noon, as seconds and as a Date: the clock of the pretend server of « bilan ».
const MONDAY_NOON = Date.parse("2026-12-14T12:00:00Z") / 1000;
const at = (seconds) => new Date(seconds * 1000);

test("a long job is answered at once, then the bot comes back until it is ready", async () => {
  const started = await bot.testMessage("bilan", { now: at(MONDAY_NOON) });
  assert.ok(started.reply.texts[0].startsWith("Je m'en occupe"));
  const [asked] = started.later;                                        // what ctx.later asked: after, data, key
  assert.deepEqual([asked.after, asked.data.readyAt, asked.key], [LOOK_AGAIN, MONDAY_NOON + REPORT_TAKES, Job.Report]);
  const early = await bot.testDue(asked.data, { key: asked.key, now: at(MONDAY_NOON + 15) });   // not ready: nothing sent, it looks again
  assert.ok(early.reply === null && !early.sent);
  assert.deepEqual([early.later[0].data, early.later[0].key], [asked.data, Job.Report]);   // the same key: « annuler » still cancels it
  const ready = await bot.testDue(asked.data, { attempt: 3, now: at(MONDAY_NOON + 45) });
  assert.ok(ready.sent && ready.reply.texts[0].startsWith("Votre bilan est prêt"));
  const stuck = { ...asked.data, readyAt: MONDAY_NOON + 3600 };          // a server that takes one hour
  const slow = await bot.testDue(stuck, { attempt: 41, now: at(MONDAY_NOON + 600) });   // GIVE_UP reached: no other look
  assert.ok(slow.reply.handsOff && slow.later.length === 0);           // the bot stops looking and hands over
});

test("the person cancels the long job", async () => {
  const cancelled = await bot.testMessage("annuler");
  assert.equal(cancelled.reply.texts[0], "C'est annulé.");
  assert.deepEqual(cancelled.cancelled, [Job.Report]);                  // what ctx.cancel named: Technas forgets it
});

test("a result that cannot be sent is kept for the next message", async () => {
  const { data } = (await bot.testMessage("bilan", { now: at(MONDAY_NOON) })).later[0];
  const late = await bot.testDue(data, { attempt: 3, canReply: false, now: at(MONDAY_NOON + 45) });   // 24 hours over: nothing sent
  assert.ok(!late.sent && late.state[Kept.Report].startsWith("12 commandes"));
  const back = await bot.testMessage("Bonjour", { state: late.state });   // the person writes again
  assert.ok(back.reply.texts[0].startsWith("Votre bilan est arrivé") && !(Kept.Report in back.state));
});

test("a partner calls back with the document, or never does", async () => {
  const sent = [];
  globalThis.fetch = async (url, options) => {                          // the partner, answered here
    sent.push({ url, body: JSON.parse(options.body) });
    return new Response("{}", { status: 202 });
  };
  const started = await bot.testMessage("document", { secrets: SECRETS });
  assert.ok(started.reply.texts[0].startsWith("Je m'en occupe"));
  const [job] = started.callbacks;                                      // what ctx.callback gave: url, data, key
  assert.ok(job.url.startsWith("https://") && !JSON.stringify(job).includes(job.url));   // JSON.stringify hides the address
  assert.ok(job.key === Job.Document && job.secret === null);           // not signed: the address alone is enough
  assert.deepEqual(sent[0].body, { modele: "attestation", callback_url: job.url });   // in the body, never in the address
  const done = await bot.testCallback({ lien: "https://example.com/d.pdf" }, { data: job.data });   // the partner calls job.url
  assert.ok(done.sent && done.reply.texts[0] === "Votre document est prêt.");
  assert.equal(done.reply.attachments[0].url, "https://example.com/d.pdf");
  const onCall = await bot.testCallback({ lien: "https://example.com/d.pdf" }, { data: job.data, channel: Channel.CALL });
  assert.equal(onCall.say.sentence, "Votre document est prêt, je vous l'envoie par message.");   // said
  assert.equal(onCall.reply.attachments[0].name, DOCUMENT_NAME);       // and the document leaves by message
  const late = await bot.testCallback(null, { data: job.data, expired: true });   // nobody called back in time
  assert.ok(late.reply.texts[0].startsWith("Cela n'a pas abouti"));
  const kept = await bot.testCallback({ lien: "https://example.com/d.pdf" }, { data: job.data, canReply: false });
  assert.ok(!kept.sent && kept.state[Kept.Document] === "https://example.com/d.pdf");   // given at the next message
  assert.ok((await bot.testMessage("document")).reply.handsOff);       // no secret: the partner is not asked
});

test("what Technas receives: the events of the handlers, and the instructions", () => {
  const manifest = bot.manifest();
  for (const event of ["call.start", "call.speech", "call.keys", "call.end", "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown", "task.due", "task.callback", "whatsapp.status"]) {
    assert.ok(manifest.evenements.includes(event), event);
  }
  assert.deepEqual(manifest.statuts, [StatusKind.DELIVERED, StatusKind.READ, StatusKind.FAILED]);   // "sent" is not asked: fewer calls
  assert.ok(bot.hasInstructions);
  assert.ok(bot.receivesMedia && manifest.medias);                              // the bot has onMedia: Technas hands it the files
  assert.ok(manifest.delai_s <= 6);                                             // the most for a bot that answers calls
  assert.equal(manifest.equipe.email, bot.team.email);                          // who is told at each hand-off
});
