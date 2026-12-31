// 0.72.0: a hosted bot shows an image in the video of a call, without a server. `bot.callShow()` declares it
// (`call.show` in the manifest), `new Say("…").show(url, { seconds })` shows it, `.show(null)` takes it away, and each
// event of a call says `canShow`. What is built and refused, the wire (`montrer`), the manifest, the local tries, run
// and check, the MCP tools, the terminal (never the query of a signed link), the guide, the types and the docs.
// No test here places a call or reaches a network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Bot, BotError, CallCamera, CallInterrupted, CallKeys, CallMicrophone, CallStart, CallTurn, CallVideo, CallbackResult, Calls, Channel, Due, LIMITS, ReplyError, Say, Show }
  from "../src/bot.mjs";
import { EVENTS, EventType, SHOW_EVENT, TechnasError, callCameraEvent, callEndEvent, callInterruptedEvent, callKeysEvent, callMicrophoneEvent, callSpeechEvent, callStartEvent,
  responseDefects } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { TOOLS } from "../src/mcp.js";
import { answered } from "../src/tui.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-show-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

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

const URL_1 = "https://example.com/quiz/question-3.png";
const URL_2 = "https://example.com/quiz/question-4.png";
// The shape of a link ctx.media.put returns: a signed address, whose query is a key.
const SIGNED = "https://media.technas.fr/technas-bot-fabriques/q3.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=0123abcd";

const quiz = () => {
  const bot = new Bot("quiz", { timeout: 5 });
  bot.callShow();
  bot.onCallStart((call) => (call.canShow ? new Say("Bonjour, voici le programme.").show(URL_1, { seconds: 20 }) : new Say("Bonjour, je vous écoute.")));
  bot.onCallSpeech((turn) => (turn.canShow ? new Say("Voici la question 3.").show(URL_1) : new Say("Question 3 : quelle est la capitale du Togo ?")));
  return bot;
};

// ── What a Say carries ──────────────────────────────────────────────────────────────────────────────

test("the names: the constant, the event of the manifest that is never received, the limits", () => {
  assert.deepEqual([SHOW_EVENT, EventType.CALL_SHOW], ["call.show", "call.show"]);
  assert.ok(!EVENTS.includes("call.show"), "never received as an event");
  assert.deepEqual([LIMITS.showSecondsMin, LIMITS.showSecondsMax, LIMITS.showUrlLength], [1, 600, 2000]);
});

test("show adds the image to what the voice says, with or without a time", () => {
  const say = new Say("Voici la question 3.").show(URL_1);
  assert.ok(say.shown instanceof Show && Object.isFrozen(say.shown));
  assert.deepEqual([say.shown.url, say.shown.seconds, say.sentence, say.silent], [URL_1, null, "Voici la question 3.", false]);
  assert.deepEqual(say.toWire(), { dire: "Voici la question 3.", montrer: { url: URL_1 } });
  const timed = new Say("Regardez.").show(URL_1, { seconds: 20 });
  assert.deepEqual([timed.shown.seconds, timed.toWire()], [20, { dire: "Regardez.", montrer: { url: URL_1, secondes: 20 } }]);
  assert.deepEqual(new Say("Regardez.").show(URL_1, { seconds: null }).toWire(), { dire: "Regardez.", montrer: { url: URL_1 } });
  assert.deepEqual([new Say("Regardez.").shown, "montrer" in new Say("Regardez.").toWire()], [null, false]);
});

test("show(null) takes the image away: false on the wire, not left out", () => {
  const say = new Say("Merci.").show(null);
  assert.deepEqual([say.shown, say.toWire()], [false, { dire: "Merci.", montrer: false }]);
});

test("a new show replaces the one before, and each call returns a new Say", () => {
  const first = new Say("Regardez.").show(URL_1, { seconds: 20 });
  const second = first.show(URL_2);
  assert.deepEqual([first.shown.url, first.shown.seconds, second.shown.url, second.shown.seconds], [URL_1, 20, URL_2, null]);
  assert.equal(first.show(null).shown, false);
  assert.equal(first.shown.url, URL_1);
});

test("Say.show alone says nothing: a silence that shows", () => {
  const say = Say.show(URL_1, { seconds: 5 });
  assert.deepEqual([say.silent, say.sentence, say.shown.url, say.shown.seconds], [true, "", URL_1, 5]);
  assert.deepEqual(say.toWire(), { dire: "", silence: true, montrer: { url: URL_1, secondes: 5 } });
  assert.deepEqual(Say.show(null).toWire(), { dire: "", silence: true, montrer: false });
  assert.deepEqual(Say.silence().show(URL_1).toWire(), { dire: "", silence: true, montrer: { url: URL_1 } });
});

test("show goes with the rest of a Say, and is kept by what follows it", () => {
  const say = new Say("Voici le plan.").show(URL_1).text("Le plan par écrit.").hangup();
  assert.deepEqual(say.toWire(), { dire: "Voici le plan.", fin: "raccrocher", actions: [{ type: "texte", texte: "Le plan par écrit." }], montrer: { url: URL_1 } });
  assert.equal(new Say("Voici.").show(URL_1).play("https://example.com/a.mp3").shown.url, URL_1);
  assert.equal(new Say("Voici.").show(URL_1).withoutSounds().shown.url, URL_1);
  assert.equal(new Say("Voici.").show(new Show(URL_1, { seconds: 9 })).shown.seconds, 9);
});

test("an address that cannot be shown is refused with what to write", async () => {
  for (const [url, said] of [[42, "the url is a string"], [undefined, "the url is a string"], ["http://example.com/a.png", "https:// address without spaces"],
    ["https://example.com/a b.png", "https:// address without spaces"], ["example.com/a.png", "https:// address without spaces"],
    [`https://example.com/${"a".repeat(2000)}`, "2000 at most"]]) {
    await refused(() => new Say("Voici.").show(url), ReplyError, "say.show(url)", said);
    await refused(() => Say.show(url), ReplyError, said);
  }
  assert.equal(new Say("Voici.").show(`https://example.com/${"a".repeat(1980)}`).shown.url.length, 2000);
  await refused(() => new Say("Au revoir.").hangup().show(URL_1), ReplyError, "Nothing comes after .hangup()", "Put .show(...) before it");
});

test("seconds out of bounds, and what is not an option, are refused", async () => {
  for (const seconds of [0, -1, 601, 1.5, "20", true, NaN]) {
    await refused(() => new Say("Voici.").show(URL_1, { seconds }), ReplyError, "a whole number of seconds, from 1 to 600", ".show(url, { seconds: 20 })");
  }
  assert.deepEqual([new Say("Voici.").show(URL_1, { seconds: 1 }).shown.seconds, new Say("Voici.").show(URL_1, { seconds: 600 }).shown.seconds], [1, 600]);
  await refused(() => new Say("Voici.").show(URL_1, 20), ReplyError, "the only option is seconds");
  await refused(() => new Say("Voici.").show(URL_1, { second: 20 }), ReplyError, "the only option is seconds");
  await refused(() => new Say("Voici.").show(null, { seconds: 20 }), ReplyError, "say.show(null) takes the image away now");
});

// ── The declaration ─────────────────────────────────────────────────────────────────────────────────

test("callShow is declared in the manifest, after the events of the bot, and returns the bot", () => {
  const bot = new Bot("quiz", { timeout: 5 });
  assert.equal(bot.callShow(), bot);
  bot.onCallSpeech(() => new Say("Oui."));
  assert.deepEqual(bot.manifest().evenements, ["call.speech", "call.show"]);
  const without = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui."));
  assert.deepEqual(without.manifest().evenements, ["call.speech"]);
  assert.ok(!JSON.stringify(without.manifest()).includes("show"));
});

test("callShow needs something that answers a call, and takes nothing", async () => {
  const bot = new Bot("quiz").onMessage(() => "Bonjour");
  bot.callShow();
  await refused(() => bot.manifest(), BotError, "bot.callShow() and nothing that answers a call", "bot.onCallSpeech");
  await refused(() => new Bot("quiz").callShow({ seconds: 3 }), BotError, "bot.callShow() takes nothing");
});

test("callShow goes with the stream, and with our AI that leads the call", () => {
  const streamed = new Bot("quiz", { timeout: 5 });
  streamed.callShow().callStream({ audio: false, sendVideo: true });
  streamed.onCallStart(() => new Say("Bonjour, je vous écoute.")).onCallSpeech(() => new Say("Oui."));
  assert.deepEqual(streamed.manifest().evenements, ["call.start", "call.speech", "call.stream", "call.show"]);
  const led = new Bot("quiz", { calls: Calls.AI, timeout: 5 }).instructions("Tu animes un quiz de géographie.");
  led.callShow().onCallStart((call) => (call.canShow ? new Say("Bonjour, voici le programme.").show(URL_1) : new Say("Bonjour, je vous écoute.")));
  assert.deepEqual(led.manifest().evenements, ["call.start", "call.show"]);
});

test("a manifest written by hand is checked too", async () => {
  const source = "export const handle = () => ({ dire: \"Oui.\" });\n";
  let r = await technas(["check", folder({ "bot.mjs": source, "technas.json": JSON.stringify({ nom: "quiz", runtime: "node", entree: "bot.mjs", evenements: ["call.speech", "call.show"] }) })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(r.out.includes("your code may show an image in a video call on Technas Chat (callShow)"), r.out);
  r = await technas(["check", folder({ "bot.mjs": source, "technas.json": JSON.stringify({ nom: "quiz", runtime: "node", entree: "bot.mjs", evenements: ["whatsapp.message", "call.show"] }) })]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("lists \"call.show\" and no event of a call"), r.err);
});

// ── canShow, in each event ──────────────────────────────────────────────────────────────────────────

test("each event of a call says whether it can show; an older Technas says nothing: false", () => {
  for (const Kind of [CallStart, CallTurn, CallKeys, CallVideo, CallCamera, CallMicrophone, CallInterrupted, Due, CallbackResult]) {
    assert.equal(new Kind().canShow, false, Kind.name);
    assert.equal(new Kind({ canShow: true }).canShow, true, Kind.name);
    assert.equal(new Kind({ canShow: "yes" }).canShow, false, Kind.name);
    assert.ok(Object.isFrozen(new Kind({ canShow: true })), Kind.name);
  }
  for (const Kind of [CallCamera, CallMicrophone, CallInterrupted, CallVideo]) {
    assert.deepEqual([Kind.fromEvent({ can_show: true }).canShow, Kind.fromEvent({}).canShow, Kind.fromEvent({ can_show: 1 }).canShow], [true, false, false], Kind.name);
  }
});

test("the handler reads canShow and shows only there", async () => {
  const bot = quiz();
  const answer = (event) => bot.handle({ from: "22890000000", ...event }, {});
  assert.deepEqual(await answer({ type: "call.start", can_show: true }), { dire: "Bonjour, voici le programme.", montrer: { url: URL_1, secondes: 20 } });
  assert.deepEqual(await answer({ type: "call.start" }), { dire: "Bonjour, je vous écoute." });
  assert.deepEqual(await answer({ type: "call.start", can_show: false }), { dire: "Bonjour, je vous écoute." });
  assert.deepEqual(await answer({ type: "call.speech", text: "la question", can_show: true }), { dire: "Voici la question 3.", montrer: { url: URL_1 } });
  assert.deepEqual(await answer({ type: "call.speech", text: "la question" }), { dire: "Question 3 : quelle est la capitale du Togo ?" });
  const keys = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui.")).onCallKeys((entry) => (entry.canShow ? Say.show(null) : new Say("Non.")));
  keys.callShow();
  assert.deepEqual(await keys.handle({ type: "call.keys", keys: "1", from: "1", can_show: true }, {}), { dire: "", silence: true, montrer: false });
});

test("show without callShow is refused, and says what to write", async () => {
  const bot = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Voici.").show(URL_1));
  await refused(() => bot.testCallSpeech("la question", { canShow: true }), ReplyError, "returned .show(...)", "write bot.callShow() once");
  const watching = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui.")).onCallMicrophone(() => Say.show(null));
  await refused(() => watching.testCallMicrophone(false), ReplyError, "write bot.callShow() once");
  const reminding = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui.")).onDue(() => new Say("Voici.").show(URL_1));
  await refused(() => reminding.testDue(null, { channel: Channel.CALL }), ReplyError, "write bot.callShow() once");
});

// ── The local tries ─────────────────────────────────────────────────────────────────────────────────

test("the tries return what was shown, and refuse a canShow that is not true or false", async () => {
  const bot = quiz();
  let spoken = await bot.testCallSpeech("la question", { canShow: true });
  assert.deepEqual([spoken.say.shown.url, spoken.say.shown.seconds, spoken.say.sentence], [URL_1, null, "Voici la question 3."]);
  spoken = await bot.testCallSpeech("la question");
  assert.deepEqual([spoken.say.shown, spoken.say.sentence], [null, "Question 3 : quelle est la capitale du Togo ?"]);
  spoken = await bot.testCallSpeech("la question", { canShow: false });
  assert.equal(spoken.say.shown, null);
  spoken = await bot.testCallStart({ canShow: true });
  assert.deepEqual([spoken.say.shown.url, spoken.say.shown.seconds], [URL_1, 20]);
  await refused(() => bot.testCallSpeech("la question", { canShow: "yes" }), BotError, "testCallSpeech({ canShow })", "true for a call that can show an image");
});

test("an image, the camera, the microphone and an interruption may show too, with or without a sentence", async () => {
  const bot = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui."));
  bot.callShow();
  bot.onCallVideo((image) => (image.canShow ? Say.show(URL_1, { seconds: 10 }) : undefined));
  bot.onCallCamera((camera) => (camera.canShow ? new Say("Je vous vois.").show(null) : new Say("Je ne vous vois plus.")));
  bot.onCallMicrophone((microphone) => (microphone.canShow ? Say.show(null) : undefined));
  bot.onCallInterrupted((cut) => (cut.canShow ? new Say("Pardon.").show(URL_2).hangup() : undefined));
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
  let watched = await bot.testCallVideo(jpeg, { canShow: true });
  assert.deepEqual([watched.wire, watched.say.shown.seconds, watched.say.silent], [{ montrer: { url: URL_1, secondes: 10 } }, 10, true]);
  assert.deepEqual((await bot.testCallVideo(jpeg)).wire, {});
  watched = await bot.testCallCamera(true, { canShow: true });
  assert.deepEqual(watched.wire, { dire: "Je vous vois.", montrer: false });
  assert.deepEqual((await bot.testCallCamera(true)).wire, { dire: "Je ne vous vois plus." });
  assert.deepEqual((await bot.testCallMicrophone(false, { canShow: true })).wire, { montrer: false });
  assert.deepEqual((await bot.testCallMicrophone(false)).wire, {});
  assert.deepEqual((await bot.testCallInterrupted({ canShow: true })).wire, { dire: "Pardon.", fin: "raccrocher", montrer: { url: URL_2 } });
  // A silence that shows nothing is still refused there.
  const silent = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui.")).onCallMicrophone(() => Say.silence());
  await refused(() => silent.testCallMicrophone(false), ReplyError, "returned Say.silence()");
});

test("a reminder and a return address played in the call may show", async () => {
  const bot = new Bot("quiz", { timeout: 5 }).onCallSpeech(() => new Say("Oui."));
  bot.callShow();
  bot.onDue((due) => (due.canShow ? new Say("Le temps est écoulé.").show(null) : new Say("Le temps est écoulé.")));
  bot.onCallback((result) => (result.canShow ? Say.show(URL_1, { seconds: 30 }) : new Say("C'est prêt.")));
  let turn = await bot.testDue(null, { channel: Channel.CALL, canShow: true });
  assert.deepEqual([turn.say.shown, turn.say.sentence], [false, "Le temps est écoulé."]);
  turn = await bot.testDue(null, { channel: Channel.CALL });
  assert.equal(turn.say.shown, null);
  const wire = (event) => bot.handle({ from: "22890000000", channel: "call", call: "c1", task: "t1", attempt: 1, can_reply: true, callbacks: { id: "x", url: "https://x.test/y", secret: "s" }, ...event }, {});
  assert.deepEqual(await wire({ type: "task.due", data: null, can_show: true }), { dire: "Le temps est écoulé.", montrer: false });
  assert.deepEqual(await wire({ type: "task.due", data: null }), { dire: "Le temps est écoulé." });
  turn = await bot.testCallback({ ok: true }, { channel: Channel.CALL, canShow: true });
  assert.deepEqual([turn.say.shown.url, turn.say.shown.seconds, turn.say.silent], [URL_1, 30, true]);
  assert.deepEqual(await wire({ type: "task.callback", data: null, body: { ok: true }, can_show: true }), { montrer: { url: URL_1, secondes: 30 } });
  await refused(() => bot.testDue(null, { channel: Channel.CALL, canShow: 1 }), BotError, "testDue({ canShow })");
});

test("the events to give to invoke carry can_show only when true, and only in a turn of a call", async () => {
  assert.deepEqual(callSpeechEvent("la question", { canShow: true }), { type: "call.speech", text: "la question", channel: "whatsapp", can_show: true, from: "22890000000" });
  assert.ok(!("can_show" in callSpeechEvent("la question", { canShow: false })) && !("can_show" in callSpeechEvent("la question")));
  for (const event of [callStartEvent({ canShow: true }), callKeysEvent("1", { canShow: true }), callCameraEvent(false, { canShow: true }), callMicrophoneEvent(false, { canShow: true }),
    callInterruptedEvent({ canShow: true })]) {
    assert.equal(event.can_show, true, event.type);
  }
  await refused(() => callSpeechEvent("la question", { canShow: "yes" }), TechnasError, "canShow is true for a call that can show an image");
  await refused(() => callEndEvent({ canShow: true }), TechnasError, "canShow goes with a turn of a call");
});

// ── The answer, checked ─────────────────────────────────────────────────────────────────────────────

test("responseDefects: montrer is an image or false, on every answer of a call but the last", () => {
  const fine = [{ url: URL_1 }, { url: URL_1, secondes: 1 }, { url: URL_1, secondes: 600 }, false];
  const wrong = [true, null, "https://example.com/a.png", {}, { url: "http://example.com/a.png" }, { url: URL_1, secondes: 0 }, { url: URL_1, secondes: 601 }, { url: URL_1, secondes: 1.5 },
    { url: URL_1, seconds: 20 }, { url: `https://example.com/${"a".repeat(2000)}` }];
  for (const montrer of fine) {
    assert.deepEqual(responseDefects("call.speech", { dire: "Voici.", montrer }), []);
    assert.deepEqual(responseDefects("call.start", { dire: "Bonjour, voici.", montrer }), []);
    assert.deepEqual(responseDefects("call.speech", { dire: "", silence: true, montrer }), []);
    for (const type of ["call.video", "call.camera", "call.microphone", "call.interrupted"]) {
      assert.deepEqual(responseDefects(type, { montrer }), [], type);
      assert.deepEqual(responseDefects(type, { dire: "Voici.", montrer }), [], type);
    }
    assert.deepEqual(responseDefects("task.due", { dire: "Voici.", montrer }), []);
    assert.deepEqual(responseDefects("task.callback", { montrer }), []);
  }
  for (const montrer of wrong) {
    for (const type of ["call.start", "call.speech", "call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "task.due", "task.callback"]) {
      const defects = responseDefects(type, { dire: "Bonjour, voici.", montrer });
      assert.ok(defects.length === 1 && defects[0].startsWith("`montrer` is { url: \"https://…\", secondes?: 1 to 600 }"), `${type} ${JSON.stringify(montrer)}: ${defects}`);
    }
  }
});

// ── The terminal, run, check, the MCP tools ─────────────────────────────────────────────────────────

const PLAIN = new Proxy({}, { get: () => (s) => s });

test("the terminal says what is shown, for how long, and never the query of a signed link", () => {
  const lines = (response, type = "call.speech") => answered(response, PLAIN, { type }).map((line) => line.trim());
  assert.deepEqual(lines({ dire: "Voici.", montrer: { url: SIGNED, secondes: 20 } }), ["Bot (voice) › Voici.", "shows https://media.technas.fr/technas-bot-fabriques/q3.png for 20 s"]);
  assert.deepEqual(lines({ dire: "Voici.", montrer: { url: URL_1 } }), ["Bot (voice) › Voici.", `shows ${URL_1}`]);
  assert.deepEqual(lines({ dire: "Merci.", montrer: false }), ["Bot (voice) › Merci.", "takes the image away"]);
  assert.deepEqual(lines({ dire: "", silence: true, montrer: false }), ["takes the image away"]);
  assert.deepEqual(lines({ montrer: { url: SIGNED } }, "call.microphone"), ["nothing said: the call goes on", "shows https://media.technas.fr/technas-bot-fabriques/q3.png"]);
  assert.deepEqual(lines({ dire: "Pardon.", montrer: false, fin: "raccrocher" }, "call.interrupted"), ["Bot (voice) › Pardon.", "takes the image away", "hangs up"]);
  assert.deepEqual(lines({ dire: "Fini.", montrer: false }, "task.due"), ["Bot (voice) › Fini.", "takes the image away"]);
  assert.deepEqual(lines({ montrer: { url: URL_1, secondes: 30 } }, "task.callback"), ["nothing sent", `shows ${URL_1} for 30 s`]);
  const long = `https://example.com/${"a".repeat(80)}.png`;
  assert.ok(lines({ dire: "Voici.", montrer: { url: long } })[1].endsWith("…") && lines({ dire: "Voici.", montrer: { url: long } })[1].length === "shows ".length + 61);
  for (const response of [{ dire: "Voici.", montrer: { url: SIGNED } }, { montrer: { url: SIGNED } }]) {
    for (const type of ["call.speech", "call.microphone"]) assert.ok(!answered(response, PLAIN, { type }).join("\n").includes("X-Amz") || type !== (("dire" in response) ? "call.speech" : "call.microphone"));
  }
});

const SOURCE = `import { Bot, Say } from "technas/bot";
const bot = new Bot("quiz", { timeout: 5 });
bot.callShow();
bot.onCallSpeech((turn) => (turn.canShow
  ? new Say("Voici la question 3.").show(${JSON.stringify(SIGNED)}, { seconds: 20 })
  : new Say("Question 3 : quelle est la capitale du Togo ?")));
bot.onCallInterrupted((cut) => (cut.canShow ? Say.show(null) : undefined));
export const handle = bot.handle;
`;

test("run --can-show: the turn of a call that can show, what the bot shows, and never the signature of the link", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  let r = await technas(["run", root, "--call-speech", "la question", "--can-show"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("Bot (voice) › Voici la question 3.\n") && r.out.includes("shows https://media.technas.fr/technas-bot-fabriques/q3.png for 20 s"), r.out);
  assert.ok(!`${r.out}${r.err}`.includes("X-Amz") && !`${r.out}${r.err}`.includes("0123abcd"), r.out);
  r = await technas(["run", root, "--call-speech", "la question"], { env: { NO_COLOR: "1" } });
  assert.ok(r.code === 0 && r.out.includes("Question 3 : quelle est la capitale du Togo ?") && !r.out.includes("shows "), r.out);
  r = await technas(["run", root, "--call-interrupted", "--can-show"], { env: { NO_COLOR: "1" } });
  assert.ok(r.code === 0 && r.out.includes("nothing said: the call goes on") && r.out.includes("takes the image away"), r.out);
  r = await technas(["run", root, "--call-speech", "la question", "--can-show", "--json"]);
  assert.deepEqual([JSON.parse(r.out).ok, JSON.parse(r.out).response], [true, { dire: "Voici la question 3.", montrer: { url: SIGNED, secondes: 20 } }]);
});

test("run refuses --can-show where no call turns", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  for (const argv of [["--message", "Bonjour", "--can-show"], ["--call-end", "--can-show"], ["--due", "null", "--can-show"]]) {
    const r = await technas(["run", root, ...argv]);
    assert.equal(r.code, 2, `${argv.join(" ")}: ${r.out}${r.err}`);
    assert.ok(r.err.includes("--can-show goes with a turn of a call"), r.err);
  }
  const r = await technas(["run", root, "--web", "--can-show"]);
  assert.ok(r.code === 2 && r.err.includes("--web serves the app"), r.err);
});

test("check: the row `calls` says that the code may show an image, only for a bot that asked for it", async () => {
  const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line));
  let r = await technas(["check", folder({ "bot.mjs": SOURCE })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.ok(rowOf(r.out)[0].endsWith("; your code may show an image in a video call on Technas Chat (callShow)"), r.out);
  assert.ok(r.out.includes("call.show"), r.out);
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace("bot.callShow();\n", "") })]);
  assert.ok(r.code === 0 && rowOf(r.out).length === 1 && !rowOf(r.out)[0].includes("show") && !r.out.includes("call.show"), r.out);
});

test("the MCP tools take can_show, a switch", () => {
  const argv = (name, args) => TOOLS.find((tool) => tool.name === name).argv(args);
  for (const name of ["technas_run", "technas_invoke"]) {
    const tool = TOOLS.find((one) => one.name === name);
    assert.equal(tool.describe().inputSchema.properties.can_show.type, "boolean", name);
    assert.ok(tool.description.includes("each with `can_show` for a call that can show an image"), name);
  }
  assert.deepEqual(argv("technas_run", { directory: "x", call_speech: "la question", can_show: true }), ["run", "x", "--call-speech", "la question", "--can-show"]);
  assert.deepEqual(argv("technas_invoke", { name: "quiz", call_speech: "la question", can_show: false }), ["invoke", "quiz", "--call-speech", "la question"]);
  assert.throws(() => argv("technas_run", { directory: "x", call_start: true, can_show: "yes" }), (error) => error.message === "`can_show` is true or false.");
});

// ── The guide, the types, the docs ──────────────────────────────────────────────────────────────────

test("the guide tells how to show an image: the declaration, the method, the class, the option, the wire", () => {
  const told = JSON.stringify(GUIDE);
  for (const word of ["callShow()", "say.show(url, { seconds }) or Say.show(url, { seconds })", "\"name\":\"Show\"", "\"name\":\"canShow\"", "--can-show", "\"call.show\"",
    "STAYS until another .show(url)", "There is no pile", "The link ctx.media.put returns works", "The address is never written in a log", "no redirect is followed",
    "montrer: { url:", "montrer: false", "Where canShow is false, .show(…) is ignored, without an error"]) {
    assert.ok(told.includes(word), word);
  }
  assert.deepEqual(GUIDE.calls.show.manifest, { evenements: ["call.speech", "call.show"] });
  assert.deepEqual(Object.keys(GUIDE.calls).slice(Object.keys(GUIDE.calls).indexOf("show")).slice(0, 2), ["show", "stream"]);
  for (const name of ["run", "invoke"]) {
    const command = GUIDE.commands.find((one) => one.name === name);
    assert.equal(command.options.find((option) => option.flags[0] === "--can-show").takes_value, false, name);
    assert.ok(command.examples.some((example) => example.includes("--can-show")), name);
  }
  for (const name of ["CallStart", "CallTurn", "CallKeys", "CallVideo", "CallCamera", "CallMicrophone", "CallInterrupted"]) {
    assert.ok(GUIDE.classes.find((one) => one.name === name).members.some((member) => member.name === "canShow"), name);
  }
  const text = guideText();
  for (const word of ["An image in the video of a call, shown by the bot itself", "bot.callShow();", ".show(QUESTION, { seconds: 60 })", "--can-show"]) assert.ok(text.includes(word), word);
});

test("the example of the guide runs: it shows where it can, and says it in words elsewhere", async () => {
  const root = folder({ "bot.mjs": GUIDE.calls.show.example });
  let r = await technas(["run", root, "--call-speech", "la question", "--can-show", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response, { dire: "Regardez la question 3.", montrer: { url: "https://example.com/quiz/question-3.png", secondes: 60 } });
  r = await technas(["run", root, "--call-speech", "Lomé", "--can-show", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response, { dire: "Bravo, c'est Lomé.", montrer: false });
  r = await technas(["run", root, "--call-speech", "la question", "--json"]);
  assert.deepEqual(JSON.parse(r.out).response, { dire: "Question 3 : quelle est la capitale du Togo ?" });
});

test("the types: the declaration, the method, the class, canShow on each event and each try, the wire", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["callShow(): this;", "show(url: string | StoredFile | Show | Canvas | ExamQuestion | ExamPanel | null, options?: { seconds?: number | null }): Say;",
    "static show(url: string | StoredFile | Show | Canvas | ExamQuestion | ExamPanel | null, options?: { seconds?: number | null }): Say;", "readonly shown: Show | false | null;", "export declare class Show {",
    "showSecondsMin: number;", "showSecondsMax: number;", "showUrlLength: number;"]) {
    assert.ok(types.includes(word), word);
  }
  assert.equal(types.split("  readonly canShow: boolean;\n").length - 1, 10);
  assert.equal(types.split("; canShow?: boolean });").length - 1, 10);
  assert.equal(types.split("\n  canShow?: boolean;\n").length - 1, 4);
  const functions = read("src/functions.d.ts");
  for (const word of ["export declare const SHOW_EVENT: \"call.show\";", "readonly CALL_SHOW: \"call.show\";", "canShow?: boolean;", "can_show?: boolean;",
    "export type ShowKey = { montrer?: { url: string; secondes?: number } | { canevas: {"]) {
    assert.ok(functions.includes(word), word);
  }
});

test("the docs tell how to show an image, in both languages, and the changelog tells the version", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    const text = read(name);
    for (const word of ["bot.callShow()", ".show(url)", ".show(null)", "seconds: 20", "canShow", "(0.72.0)"]) assert.ok(text.includes(word), `${name}: ${word}`);
  }
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) {
    for (const word of ["ctx.media.put", "--can-show"]) assert.ok(read(name).includes(word), `${name}: ${word}`);
  }
  assert.ok(read("CHANGELOG.md").includes("\n## 0.72.0\n"));
  const top = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.72.0\n"));
  for (const word of ["bot.callShow()", ".show(null)", "{ seconds: 20 }", "Say.show(url)", "canShow", "ctx.media.put", "montrer: false", "--can-show", "technas-python 0.90.0"]) {
    assert.ok(top.includes(word), word);
  }
});

test("a bot that does not ask for it is told nothing of it: no event, no key on the wire", async () => {
  const bot = new Bot("accueil", { timeout: 5 }).onCallSpeech(() => new Say("Je vous écoute."));
  assert.ok(!JSON.stringify(bot.manifest()).includes("show"));
  assert.deepEqual(await bot.handle({ type: "call.speech", text: "Bonjour", from: "22890000000", can_show: true }, {}), { dire: "Je vous écoute." });
});
