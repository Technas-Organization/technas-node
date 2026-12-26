// 0.13.0: a reminder (ctx.later) or a return address (ctx.callback) asked during a voice call. While the person
// is still on the line, Technas plays it on the call channel (`due.onCall`): the voice says the texts returned,
// the links and files leave by message. Otherwise the same answer is written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, CallbackResult, Channel, Due, ReplyError, Reply, Say } from "../src/bot.mjs";
import { callbackEvent, dueEvent, responseDefects } from "../src/functions.js";
import { answered, askedLater } from "../src/tui.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-call-later-"));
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

async function refused(build, Kind, ...words) {
  let error = null;
  try {
    await build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
  return error;
}

// The keys of an order: the voice asks to stay on the line, the reminder says the result.
function orderBot() {
  const bot = new Bot("commandes");
  bot.onMessage(() => "Bonjour");
  bot.onCallSpeech(() => new Say("Donnez votre numéro."));
  bot.onCallKeys((turn, ctx) => {
    ctx.later({ after: 5, data: { commande: turn.digits } });
    return new Say("Je regarde votre commande, restez en ligne.");
  });
  bot.onDue((due) => Reply.text(`Votre commande ${due.data.commande} est expédiée.`).link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" }));
  return bot;
}

const ORDER_BOT = `import { Bot, Reply, Say } from "technas/bot";
const bot = new Bot("commandes");
bot.onMessage(() => "Bonjour");
bot.onCallSpeech(() => new Say("Donnez votre numéro."));
bot.onCallKeys((turn, ctx) => {
  ctx.later({ after: 5, data: { commande: turn.digits } });
  return new Say("Je regarde votre commande, restez en ligne.");
});
bot.onDue((due) => Reply.text(\`Votre commande \${due.data.commande} est expédiée.\`).link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" }));
export const handle = bot.handle;
`;

test("Channel.CALL, due.onCall and due.callId; a written reminder has no call", () => {
  assert.equal(Channel.CALL, "call");
  const onCall = new Due({ channel: Channel.CALL, callId: "abc" });
  assert.ok(onCall.onCall && onCall.callId === "abc" && onCall.channel === "call");
  const written = new Due({ callId: "abc" });
  assert.ok(!written.onCall && written.callId === null && written.channel === Channel.WHATSAPP);
  const result = new CallbackResult({ channel: Channel.CALL, callId: "abc" });
  assert.ok(result.onCall && result.callId === "abc");
});

test("a turn of a call asks a reminder: plus_tard on the wire, Spoken.later in a test", async () => {
  const bot = orderBot();
  const spoken = await bot.testCallKeys("42");
  assert.equal(spoken.say.sentence, "Je regarde votre commande, restez en ligne.");
  assert.deepEqual(spoken.later.map((one) => [one.after, one.data]), [[5, { commande: "42" }]]);
  const wire = await bot.handle({ type: "call.keys", keys: "42#", end: "terminator", call: "c1", from: "1" }, {});
  assert.deepEqual(wire.plus_tard, [{ dans_s: 5, data: { commande: "42" } }]);
  assert.equal(wire.dire, "Je regarde votre commande, restez en ligne.");
});

test("a turn of a call without bot.onDue: ctx.later says what is missing", async () => {
  const bot = new Bot("sans_rappel");
  bot.onMessage(() => "ok");
  bot.onCallSpeech((turn, ctx) => {
    ctx.later({ after: 5 });
    return new Say("x");
  });
  await refused(() => bot.testCallSpeech("x"), BotError, "has none: add bot.onDue");
});

test("played on the call: the voice says the texts, the link leaves by message; the same Reply is written after the call", async () => {
  const bot = orderBot();
  const said = await bot.testDue({ commande: "42" }, { channel: Channel.CALL });
  assert.equal(said.say.sentence, "Votre commande 42 est expédiée.");
  assert.deepEqual(said.reply.links.map((one) => one.url), ["https://example.com/c/42"]);
  assert.ok(said.sent);
  const written = await bot.testDue({ commande: "42" });
  assert.ok(written.say === null && written.reply.texts[0] === "Votre commande 42 est expédiée.");
  const wire = await bot.handle({ type: "task.due", channel: "call", call: "c1", data: { commande: "42" }, from: "1" }, {});
  assert.deepEqual(wire, { dire: "Votre commande 42 est expédiée.", actions: [{ type: "lien", texte: "Suivre", bouton: "Ouvrir", url: "https://example.com/c/42" }] });
  assert.deepEqual(responseDefects("task.due", wire), []);
});

test("on the call: a Say with its messages, a hand-off, a hang-up, a string, nothing", async () => {
  const bot = new Bot("voix");
  bot.onMessage(() => "ok");
  bot.onDue((due) => {
    if (due.data === "say") return new Say("C'est prêt.").document("https://example.com/a.pdf", { name: "a.pdf" }).hangup();
    if (due.data === "handoff") return Reply.text("Je ne trouve pas.").handoff("Je vous passe un conseiller.");
    if (due.data === "string") return "Rien de neuf.";
    return undefined;
  });
  const call = { channel: Channel.CALL };
  const say = await bot.testDue("say", call);
  assert.ok(say.say.hangsUp && say.reply.attachments[0].name === "a.pdf");
  const handed = await bot.testDue("handoff", call);
  assert.ok(handed.say.handsOff && handed.say.sentence === "Je ne trouve pas. Je vous passe un conseiller." && handed.reply === null);
  assert.equal((await bot.testDue("string", call)).say.sentence, "Rien de neuf.");
  const nothing = await bot.testDue(null, call);
  assert.ok(nothing.say === null && nothing.reply === null && !nothing.sent);
  assert.deepEqual(await bot.handle({ type: "task.due", channel: "call", call: "c1", data: null, from: "1" }, {}), { actions: [] });
  const wire = await bot.handle({ type: "task.due", channel: "call", call: "c1", data: "handoff", from: "1" }, {});
  assert.deepEqual(wire, { dire: "Je ne trouve pas. Je vous passe un conseiller.", fin: "humain" });
});

test("the wrong type for the channel is a clear error", async () => {
  const bot = new Bot("erreurs");
  bot.onMessage(() => "ok");
  bot.onDue((due) => (due.data === "long" ? Reply.text("x".repeat(400)).text("y".repeat(400)) : new Say("Seulement à la voix.")));
  await refused(() => bot.testDue("say"), ReplyError, "returned a Say", "due.onCall is false", "Return a Reply");
  await refused(() => bot.testDue("long", { channel: Channel.CALL }), ReplyError, "the voice says them, 600 characters at most");
  const other = new Bot("autre");
  other.onMessage(() => "ok");
  other.onDue(() => 42);
  await refused(() => other.testDue(null, { channel: Channel.CALL }), ReplyError, "still on the call", "new Say");
  await refused(() => other.testDue(null, { channel: "sms" }), BotError, "Channel.WHATSAPP", "Channel.CALL");
});

test("a return address asked during a call, played on the call", async () => {
  const bot = new Bot("document");
  bot.onMessage(() => "ok");
  bot.onCallSpeech((turn, ctx) => {
    ctx.callback({ expires: 60, data: { doc: "a1" } });
    return new Say("Je le demande, restez en ligne.");
  });
  bot.onCallback((result) => Reply.text(result.onCall ? "Votre document arrive par message." : "Votre document.")
    .document("https://example.com/d.pdf", { name: "d.pdf" }));
  const spoken = await bot.testCallSpeech("le document");
  assert.equal(spoken.callbacks.length, 1);
  const wire = await bot.handle({ type: "call.speech", text: "x", call: "c1", from: "1",
    callbacks: [{ id: "a".repeat(32), url: `https://bot.technas.fr/fonctions/retours/${"a".repeat(32)}`, token: "t".repeat(43) }] }, {});
  assert.deepEqual(wire.retours, [{ id: "a".repeat(32), expire_s: 60, data: { doc: "a1" } }]);
  const said = await bot.testCallback({ ok: true }, { data: { doc: "a1" }, channel: Channel.CALL });
  assert.ok(said.say.sentence === "Votre document arrive par message." && said.reply.attachments[0].url === "https://example.com/d.pdf");
  assert.equal((await bot.testCallback({ ok: true }, { data: { doc: "a1" } })).reply.texts[0], "Votre document.");
});

test("the events of a try: dueEvent and callbackEvent on the call; a wrong channel is refused", () => {
  assert.deepEqual([dueEvent(null, { channel: "call" }).channel, dueEvent(null, { channel: "call" }).call], ["call", "essai"]);
  assert.ok(!("channel" in dueEvent(null)));
  assert.equal(callbackEvent(null, { channel: "call" }).channel, "call");
  assert.throws(() => dueEvent(null, { channel: "sms" }), /"telegram", "technas_chat" or "call"/);
  assert.deepEqual(responseDefects("task.due", { dire: "", actions: [] }), ["`dire` is what the voice says during the call, 1 to 600 characters"]);
  assert.deepEqual(responseDefects("task.due", { dire: "x", fin: "plus tard" }), ["`fin` is \"raccrocher\" or \"humain\""]);
});

test("the terminal: the reminder asked on the call is played with --channel call, and said by the voice", async () => {
  const root = folder({ "bot.mjs": ORDER_BOT });
  let r = await technas(["run", root, "--call-keys", "42", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`--due '{"commande":"42"}' --channel call)`), r.out);
  r = await technas(["run", root, "--due", "{\"commande\": \"42\"}", "--channel", "call", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("on the call") && r.out.includes("(voice) › Votre commande 42 est expédiée."), r.out);
  r = await technas(["run", root, "--message", "x", "--channel", "call"]);
  assert.ok(r.code === 2 && r.err.includes("--channel call goes with --due or --callback"), r.err);
  r = await technas(["invoke", "commandes", "--due", "{}", "--channel", "call"]);
  assert.ok(r.code === 2 && r.err.includes("--channel call is played on this machine only"), r.err);
  assert.deepEqual(askedLater({ plus_tard: [{ dans_s: 5, data: { a: 1 } }] }, undefined, "technas run .", 1, true),
    ["reminder in 5 s · {\"a\":1} (play it: technas run . --due '{\"a\":1}' --channel call)"]);
  assert.ok(answered({ dire: "Bonjour", fin: "raccrocher" }, undefined, { type: "task.due" }).some((line) => line.includes("hangs up")));
});
