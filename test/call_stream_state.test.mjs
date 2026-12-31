// Who receives the live stream of a call: one client, its resume after a cut, the stop by a person or by the bot, and
// `bot.onCallStream` (`call.stream_state`). The reader talks to `replay`, on this machine: no call is placed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { inspect } from "node:util";

import { Bot, BotError, CallStream, CallStreamChange, CallStreamEnd, CallStreamLink, CallStreamState, Calls, ReplyError, Say } from "../src/bot.mjs";
import { EVENTS, EventType, TechnasError, callSpeechEvent, callStreamEvent, readManifest, responseDefects, run } from "../src/functions.js";
import { TOOLS } from "../src/mcp.js";
import { CLOSED_BY_BOT_CLOSE, STOPPED_CLOSE, StreamError, StreamRefused, StreamStopped, StreamTaken, _RESUME, _RESUME_MAX, _resumeKey, connect, parseFormat, replay } from "../src/stream.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-stream-state-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
let made = 0;

const SOURCE = `import { Bot, CallStreamState, Say } from "technas/bot";
const bot = new Bot("accueil", { language: "fr" });
bot.callStream();
bot.onCallStart(() => new Say("Bonjour, je vous écoute."));
bot.onCallSpeech((turn) => {
  if (turn.text.includes("coupe")) turn.stream.close();
  return new Say("Oui.");
});
bot.onCallStream((change) => {
  if (change.state === CallStreamState.REFUSED) change.stream.close();
  return change.state === CallStreamState.STOPPED ? new Say("D'accord.") : null;
});
export const handle = bot.handle;
`;

function folder(source) {
  const root = join(tmp, `bot-${made += 1}`);
  mkdirSync(root);
  writeFileSync(join(root, "technas.json"), JSON.stringify({ runtime: "node", entree: "bot.mjs" }));
  writeFileSync(join(root, "bot.mjs"), source);
  return root;
}

function listens() {
  const bot = new Bot("accueil", { language: "fr" });
  bot.callStream();
  bot.onCallStart(() => new Say("Bonjour, je vous écoute."));
  bot.onCallSpeech((turn) => {
    if (turn.text.includes("coupe")) turn.stream.close();
    return new Say("Oui.");
  });
  return bot;
}

async function refused(act, type, ...said) {
  let error = null;
  try { await act(); } catch (caught) { error = caught; }
  assert.ok(error instanceof type, `${type.name} expected, got ${error}`);
  for (const part of said) assert.ok(error.message.includes(part), `${part} | ${error.message}`);
  return error;
}

async function withReplay(options, essay) {
  const played = await replay(options);
  try { await essay(played); } finally { await played.close(); }
}

/** A stream being read, one frame at a time. */
function reading(played, options) {
  const stream = connect(played.url, played.secret, options);
  const frames = stream[Symbol.asyncIterator]();
  return { stream, next: () => frames.next(), rest: async () => { while (!(await frames.next()).done); } };
}

// ── The reader ──────────────────────────────────────────────────────────────────────────────────────────────────

test("attack: a second client with the secret is refused, and the first goes on", async () => {
  await withReplay({ seconds: 5 }, async (played) => {
    const first = reading(played);
    await first.next();
    _RESUME.clear();                                                      // another process: it holds the secret only
    const error = await refused(() => connect(played.url, played.secret).open(), StreamTaken, "keeps the place", "resume: stream.resumeToken");
    assert.deepEqual([error.code, error.name, error instanceof StreamRefused], ["taken", "StreamTaken", true]);
    assert.ok(!inspect(error).includes(played.secret));
    assert.equal((await first.next()).value.type, "audio");
    await first.stream.close();
    await refused(() => connect(played.url, played.secret).open(), StreamTaken);        // the first left: the secret opens nothing more
    assert.deepEqual([played.connections, played.refused], [1, 2]);
  });
});

test("after a cut, the same process comes back by calling connect again", async () => {
  await withReplay({ seconds: 5 }, async (played) => {
    const one = reading(played);
    await one.next();
    played._current.close(1012, "restart");
    const cut = await refused(() => one.rest(), StreamError, "Connect again");
    assert.deepEqual([cut.code, cut.closeCode, one.stream.stopped, one.stream.stoppedBy, one.stream.ended], ["closed", 1012, false, null, false]);
    const two = reading(played);
    assert.equal((await two.next()).value.type, "audio");
    await two.stream.close();
    assert.deepEqual([played.connections, played.refused], [2, 0]);
  });
});

test("another process comes back with the token, which nothing shows", async () => {
  await withReplay({ seconds: 5 }, async (played) => {
    const one = connect(played.url, played.secret);
    assert.equal(one.resumeToken, null, "unknown before the stream is open");
    await one.open();
    const token = one.resumeToken;
    assert.ok(typeof token === "string" && token && token !== played.secret);
    for (const shown of [inspect(one), String(one), JSON.stringify(one), inspect(one.format), JSON.stringify(one.format), inspect(played), JSON.stringify(played)]) {
      assert.ok(!shown.includes(token), shown);
    }
    await one.close();
    _RESUME.clear();
    const two = reading(played, { resume: token });
    assert.equal(two.stream.resumeToken, token);
    assert.equal((await two.next()).value.type, "audio");
    await two.stream.close();
    assert.equal(played.connections, 2);
    for (const resume of ["", "a b", 12]) assert.equal((await refused(() => connect(played.url, played.secret, { resume }), StreamError, "resume")).code, "invalid_request");
    assert.ok(!(await refused(() => connect(`${played.url}${token}`, played.secret, { resume: token }), StreamError)).message.includes(token));
  });
});

test("a header without a token, from an older Technas, still opens", () => {
  assert.equal(parseFormat('{"v": 1, "audio": {}}').resume, null);
  assert.equal(parseFormat('{"v": 1, "audio": {}, "resume": 5}').resume, null);
  assert.equal(parseFormat('{"v": 1, "audio": {}, "resume": "jeton"}').resume, "jeton");
});

for (const [byBot, who, code] of [[false, "person", STOPPED_CLOSE], [true, "bot", CLOSED_BY_BOT_CLOSE]]) {
  test(`a stop by the ${who} ends the loop without an error, and nobody comes back`, async () => {
    await withReplay({ seconds: 5, sendAudio: true }, async (played) => {
      const { stream, next, rest } = reading(played);
      await next();
      await played.stop({ byBot });
      await rest();
      assert.deepEqual([stream.stopped, stream.stoppedBy, stream.ended, stream.closeCode], [true, who, false, code]);
      assert.equal((await refused(() => stream.sendAudio(Buffer.alloc(640)), StreamError)).code, "closed");
      const again = connect(played.url, played.secret);
      assert.equal((await refused(() => again.open(), StreamStopped, "Do not connect again")).code, "stopped");
      assert.deepEqual([again.stopped, again.stoppedBy, played.stopped], [true, null, true], "by whom is not said on a refusal");
    });
  });
}

test("the end of the call is not a stop", async () => {
  await withReplay({ seconds: 0.1 }, async (played) => {
    const { stream, rest } = reading(played);
    await rest();
    assert.deepEqual([stream.ended, stream.stopped, stream.stoppedBy], [true, false, null]);
  });
});

test("the tokens kept are bounded", async () => {
  _RESUME.clear();
  for (let i = 0; i < _RESUME_MAX; i += 1) _RESUME.set(_resumeKey(`wss://x/${i}`, "s"), "t");
  await withReplay({ seconds: 1 }, async (played) => {
    const stream = await connect(played.url, played.secret).open();
    await stream.close();
    assert.deepEqual([_RESUME_MAX, _RESUME.size, _RESUME.has(_resumeKey(played.url, played.secret)), _RESUME.has(_resumeKey("wss://x/0", "s"))], [1000, 1000, true, false]);
  });
  _RESUME.clear();
});

// ── The bot ─────────────────────────────────────────────────────────────────────────────────────────────────────

test("the handler receives typed states, and may say a sentence or end the stream", async () => {
  const bot = listens();
  const seen = [];
  bot.onCallStream((change) => {
    seen.push(change);
    if (change.state === CallStreamState.STOPPED) return new Say("D'accord.");
    if (change.state === CallStreamState.REFUSED) change.stream.close();
    return null;
  });
  const stopped = await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 });
  assert.deepEqual([stopped.say.sentence, stopped.closesStream, stopped.wire], ["D'accord.", false, { dire: "D'accord." }]);
  assert.ok(seen[0] instanceof CallStreamChange && seen[0].stream instanceof CallStreamLink && Object.isFrozen(seen[0]));
  assert.deepEqual([seen[0].state, seen[0].reason, seen[0].duration, seen[0].resumed], ["stopped", CallStreamEnd.STOPPED, 12, false]);
  const closed = await bot.testCallStream("refused");
  assert.deepEqual([closed.say, closed.closesStream, closed.wire], [null, true, { flux: "fermer" }]);
  assert.deepEqual((await bot.testCallStream("connected", { resumed: true })).wire, {});
  assert.equal(seen.at(-1).resumed, true);
  await bot.testCallStream("disconnected");
  assert.deepEqual([seen.at(-1).reason, seen.at(-1).duration], [CallStreamEnd.CLOSED, 0]);
  assert.deepEqual(bot.manifest().evenements, ["call.start", "call.speech", "call.stream_state", "call.stream"]);
  assert.ok(EVENTS.indexOf("call.interrupted") + 1 === EVENTS.indexOf("call.stream_state") && EVENTS.indexOf("call.stream_state") + 1 === EVENTS.indexOf("call.end"));
  assert.equal(EventType.CALL_STREAM_STATE, "call.stream_state");
  assert.ok(Object.isFrozen(CallStreamState) && Object.isFrozen(CallStreamEnd));
});

test("the event as Technas sends it, and a word of a newer Technas", async () => {
  const bot = listens();
  const seen = [];
  bot.onCallStream((change) => { seen.push(change); });
  await bot.handle({ type: "call.stream_state", call: "k3", from: "22890000000", turn: 2, elapsed: 31, stream: { state: "disconnected", reason: "lost", duration: 9 } });
  assert.deepEqual([seen[0].state, seen[0].reason, seen[0].duration, seen[0].id, seen[0].turn, seen[0].elapsed, seen[0].sender], ["disconnected", "lost", 9, "k3", 2, 31, "22890000000"]);
  assert.deepEqual(seen[0].toEvent(), { state: "disconnected", reason: "lost", duration: 9 });
  await bot.handle({ type: "call.stream_state", stream: { state: "paused", duration: true } });
  assert.deepEqual([seen[1].state, seen[1].duration, seen[1].reason], ["paused", null, null], "never an error");
});

test("any turn of a call may end the stream, and a bot without one has none", async () => {
  const bot = listens();
  for (const [text, closes] of [["coupe", true], ["bonjour", false]]) assert.equal((await bot.testCallSpeech(text)).closesStream, closes, text);
  assert.deepEqual(await bot.handle({ type: "call.speech", call: "k1", text: "coupe", from: "22890000000" }), { dire: "Oui.", flux: "fermer" });
  const all = listens();
  const close = (event) => { event.stream.close(); };
  all.onCallKeys((entry) => { close(entry); return new Say("Bien."); }).onCallCamera(close).onCallMicrophone(close).onCallInterrupted(close).onCallVideo(close);
  for (const played of [all.testCallKeys("1"), all.testCallCamera(false), all.testCallMicrophone(false), all.testCallInterrupted(), all.testCallVideo(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))]) {
    assert.equal((await played).closesStream, true);
  }
  const none = new Bot("sans", { language: "fr" });
  const seen = [];
  none.onCallSpeech((turn) => { seen.push(turn.stream); return new Say("Oui."); });
  assert.equal((await none.testCallSpeech("bonjour")).closesStream, false);
  assert.deepEqual(seen, [null]);
});

test("the start of a call may refuse the stream, and nothing closes it outside a handler", async () => {
  const bot = new Bot("accueil", { language: "fr" });
  bot.callStream();
  bot.onCallSpeech(() => new Say("Oui."));
  bot.onCallStart((call) => { call.stream.close(); return new Say("Bonjour, je vous écoute."); });
  assert.equal((await bot.testCallStart()).closesStream, true);
  await refused(() => new CallStream({ url: "wss://example.com/x", secret: "s" }).close(), BotError, "works in a handler of the bot");
});

test("what does not belong there is refused", async () => {
  for (const answer of [new Say("Je passe la main.").handoff(), Say.silence()]) {
    const bot = listens();
    bot.onCallStream(() => answer);
    await refused(() => bot.testCallStream("connected"), ReplyError, "onCallStream", "a change of the live stream");
  }
});

test("it needs a stream", async () => {
  const bot = new Bot("accueil", { language: "fr" });
  bot.onCallSpeech(() => new Say("Oui."));
  bot.onCallStream(() => null);
  assert.equal((await refused(() => bot.manifest(), BotError, "bot.onCallStream", "bot.callStream(")).code, "invalid_bot");
  const ai = new Bot("ia", { calls: Calls.AI, language: "fr" });
  ai.instructions("Vouvoie toujours.");
  ai.callStream().onCallStart(() => new Say("Bonjour, je vous écoute.")).onCallStream(() => null);
  assert.ok(ai.manifest().evenements.includes("call.stream_state"));
  const root = join(tmp, "manifest");
  mkdirSync(root);
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "accueil", runtime: "node", entree: "bot.mjs", repli: "Un instant.", evenements: ["call.speech", "call.stream_state"] }));
  writeFileSync(join(root, "bot.mjs"), "export const handle = () => ({});\n");
  const error = await refused(() => readManifest(root), TechnasError);
  assert.ok(JSON.stringify([error.message, error.defects]).includes("there is no live stream to follow"), error.message);
});

test("a wrong try says what to write", async () => {
  const bot = listens();
  bot.onCallStream(() => null);
  for (const [state, options, said] of [["gone", {}, "CallStreamState.CONNECTED"], ["connected", { duration: 3 }, "go with disconnected and stopped"], ["refused", { reason: "lost" }, "not with refused"],
    ["stopped", { duration: -1 }, "0 or more"], ["stopped", { reason: "tired" }, "CallStreamEnd.LOST"]]) {
    await refused(() => bot.testCallStream(state, options), BotError, said, "testCallStream");
    assert.equal((await refused(() => callStreamEvent(state, options), TechnasError, said)).code, "invalid_request");
  }
});

// ── The try on this machine ─────────────────────────────────────────────────────────────────────────────────────

test("the event builder, and the answers run takes", async () => {
  assert.deepEqual(callStreamEvent(), { type: "call.stream_state", stream: { state: "connected", resumed: false }, turn: 1, elapsed: 0, from: "22890000000" });
  assert.deepEqual(callStreamEvent("stopped", { from: "33612345678", duration: 12, turn: 3, elapsed: 40, state: { vu: 1 } }),
    { type: "call.stream_state", stream: { state: "stopped", reason: "stopped", duration: 12 }, turn: 3, elapsed: 40, from: "33612345678", state: { vu: 1 } });
  const root = folder(SOURCE);
  let result = await run(root, callStreamEvent("refused"));
  assert.deepEqual([result.ok, result.response], [true, { flux: "fermer" }], result.message);
  result = await run(root, callSpeechEvent("coupe"));
  assert.deepEqual([result.ok, result.response], [true, { dire: "Oui.", flux: "fermer" }], result.message);
  for (const event of ["call.start", "call.speech", "call.keys"]) assert.deepEqual(responseDefects(event, { dire: "Bonjour, je vous écoute.", flux: "fermer" }), [], event);
  for (const event of ["call.video", "call.camera", "call.microphone", "call.interrupted", "call.stream_state"]) {
    assert.deepEqual([responseDefects(event, {}), responseDefects(event, { flux: "fermer" }), responseDefects(event, { dire: "Bien.", fin: "raccrocher" })], [[], [], []], event);
    assert.ok(responseDefects(event, { flux: "ouvrir" })[0].includes("\"fermer\""), event);
  }
  assert.ok(responseDefects("call.end", { flux: "fermer" })[0].includes("the call is over"));
  assert.ok(responseDefects("call.stream_state", { dire: "Bien.", fin: "humain" })[0].includes("raccrocher"));
});

test("run --call-stream-state plays it, check names it, and the MCP tools take it", async () => {
  const root = folder(SOURCE);
  let r = await technas(["run", root, "--call-stream-state", "stopped"]);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes("Live stream") && r.out.includes("stopped") && r.out.includes("D'accord."), r.out);
  r = await technas(["run", root, "--call-stream-state", "refused"]);
  assert.ok(r.code === 0 && r.out.includes("nothing said: the call goes on") && r.out.includes("ends the live stream"), r.out + r.err);
  r = await technas(["run", root, "--call-speech", "coupe"]);
  assert.ok(r.out.includes("ends the live stream"), r.out);
  r = await technas(["run", root, "--call-stream-state", "gone"]);
  assert.ok(r.code === 2 && r.err.includes("--call-stream-state: ") && r.err.includes("connected, disconnected, refused, stopped"), r.err);
  for (const argv of [["--call-stream-state", "stopped", "--call-end"], ["--web", "--call-stream-state", "stopped"]]) assert.equal((await technas(["run", root, ...argv])).code, 2, argv.join(" "));
  r = await technas(["check", root]);
  assert.ok(r.code === 0 && r.out.replace(/\s+/g, " ").includes("(onCallStream)"), r.out + r.err);
  for (const [name, args, argv] of [["technas_run", { directory: "x" }, ["run", "x"]], ["technas_invoke", { name: "accueil" }, ["invoke", "accueil"]]]) {
    const tool = TOOLS.find((one) => one.name === name);
    assert.deepEqual(tool.argv({ ...args, call_stream_state: "stopped" }), [...argv, "--call-stream-state", "stopped"]);
    assert.deepEqual(tool.describe().inputSchema.properties.call_stream_state.enum, ["connected", "disconnected", "refused", "stopped"]);
  }
});

test("the docs and the changelog tell the one client, its resume, the stop, and to update the server", () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt"]) {
    for (const word of ["bot.onCallStream(", "CallStreamChange", "stream.close()", "StreamTaken", "StreamStopped", "stream.resumeToken", "stream.stoppedBy", "--call-stream-state stopped", "(0.83.0)"]) {
      assert.ok(read(name).includes(word), `${name}: ${word}`);
    }
  }
  const entry = read("CHANGELOG.md").split("\n## ").find((part) => part.startsWith("0.83.0\n"));
  for (const word of ["bot.onCallStream", "CallStreamState", "CallStreamEnd", "close()", "StreamTaken", "resume", "StreamStopped", "can no longer come back with the original secret",
    "announce", "technas-python 0.101.0"]) assert.ok(entry.replace(/\s+/g, " ").includes(word), word);
  assert.ok(!entry.includes("\u2014"));
});
