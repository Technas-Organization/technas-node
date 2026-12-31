// 0.64.0: the camera of a video call. `bot.onCallVideo` receives an image of the camera of the caller at a regular
// interval (`call.video`), `bot.onCallCamera` is told when the caller turns the camera off or back on (`call.camera`).
// The manifest, the answers accepted and refused, the local tries, run, invoke and check, the MCP tools, the guide,
// the types and the docs. No test here places a call, opens a camera or reaches a network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, BotError, CallCamera, CallVideo, Calls, LIMITS, Menu, MenuChoice, Reply, ReplyError, Say, Watched, t } from "../src/bot.mjs";
import { EVENTS, EventType, TechnasError, callCameraEvent, callVideoEvent, readManifest, responseDefects } from "../src/functions.js";
import { GUIDE, guideText } from "../src/guide.js";
import { TOOLS } from "../src/mcp.js";
import { asked, answered } from "../src/tui.js";
import { technas } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "technas-camera-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

// A JPEG of 640 × 480, reduced to what says its size: the start, a frame header, the end.
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0xe0, 2, 0x80, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const BASE64 = Buffer.from(JPEG).toString("base64");
const FACE = join(tmp, "face.jpg");
writeFileSync(FACE, JPEG);

let count = 0;
function folder(files, name = `bot_${++count}`) {
  const root = join(tmp, name);
  for (const [relative, content] of Object.entries({ "technas.json": JSON.stringify({ runtime: "node", entree: "bot.mjs" }), ...files })) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), content);
  }
  return root;
}

function refused(build, Kind, ...words) {
  let error = null;
  try {
    build();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Kind, `should have thrown ${Kind.name}: ${error}`);
  for (const word of words) assert.ok(error.message.includes(word), `${word} | ${error.message}`);
  return error;
}

const listen = () => new Bot("surveillant", { timeout: 5 }).onCallSpeech(() => new Say("Je vous écoute."));
const look = (image, ctx) => {
  ctx.state.images = (ctx.state.images ?? 0) + 1;
  if (image.at >= 60) return new Say("Le test est terminé.").hangup();
  return image.at >= 30 ? "Regardez l'écran, s'il vous plaît." : undefined;
};
const follow = (camera, ctx) => {
  ctx.state.camera = camera.on;
  return camera.on ? undefined : new Say("Merci de rallumer votre caméra.");
};

test("the names: two events, two classes, the limits of the interval", () => {
  assert.deepEqual([EventType.CALL_VIDEO, EventType.CALL_CAMERA], ["call.video", "call.camera"]);
  assert.deepEqual(EVENTS.slice(EVENTS.indexOf("call.keys"), EVENTS.indexOf("call.end") + 1), ["call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "call.stream_state", "call.end"]);
  assert.deepEqual([LIMITS.callVideoEveryMin, LIMITS.callVideoEveryMax, LIMITS.callVideoEvery], [1, 60, 5]);
});

test("CallVideo: the image of the event, read only, and never shown", () => {
  const image = CallVideo.fromEvent({ type: "call.video", call: "k3", image: { data: BASE64, mime: "image/jpeg", width: 640, height: 480 }, at: 12.4, turn: 4,
    elapsed: 12, from: "22890000000", country: "TG", language: "fr" });
  assert.deepEqual([[...image.data], image.mime, image.width, image.height, image.at, image.id, image.turn, image.elapsed, image.sender, image.country, image.language, image.usage],
    [[...JPEG], "image/jpeg", 640, 480, 12.4, "k3", 4, 12, "22890000000", "TG", "fr", null]);
  assert.ok(image.data instanceof Uint8Array && Object.isFrozen(image));
  assert.deepEqual(image.toEvent(), { data: BASE64, mime: "image/jpeg", width: 640, height: 480 });
  for (const shown of [String(image), JSON.stringify(image), inspect(image), `${inspect({ image })}`]) {
    assert.ok(!shown.includes(BASE64) && !shown.includes("255, 216") && !shown.includes("255,216"), shown);
    assert.ok(shown.includes("640") && shown.includes("12.4"), shown);
  }
  // What Technas could not send: an empty image, never a crash.
  const none = CallVideo.fromEvent({ type: "call.video", image: null });
  assert.deepEqual([none.data.length, none.mime, none.width, none.height, none.at, none.turn], [0, "image/jpeg", 0, 0, 0, 1]);
  assert.equal(CallVideo.fromEvent({ image: { data: "pas du base64 !" } }).width, 0);
});

test("CallCamera: on only when the event says true; at; read only", () => {
  const camera = CallCamera.fromEvent({ type: "call.camera", call: "k3", camera: { on: false }, at: 12.4, turn: 4, elapsed: 12, from: "22890000000", country: "TG", language: "fr" });
  assert.deepEqual([camera.on, camera.at, camera.id, camera.turn, camera.elapsed, camera.sender, camera.country, camera.language, camera.usage],
    [false, 12.4, "k3", 4, 12, "22890000000", "TG", "fr", null]);
  assert.ok(Object.isFrozen(camera));
  assert.equal(CallCamera.fromEvent({ camera: { on: true } }).on, true);
  for (const loose of [{ on: 1 }, { on: "true" }, { on: "on" }, {}, null, "on"]) assert.equal(CallCamera.fromEvent({ camera: loose }).on, false, JSON.stringify(loose));
  assert.deepEqual([camera.toEvent(), CallCamera.fromEvent({ camera: { on: true } }).toEvent()], [{ on: false }, { on: true }]);
  assert.deepEqual([new CallCamera().on, new CallCamera().at, new CallCamera().turn], [false, 0, 1]);
});

test("the manifest: call.video and call.camera in the order of the wire; camera only when `every` is set", () => {
  const both = listen().onCallVideo({ every: 10 }, look).onCallCamera(follow);
  assert.deepEqual([both.manifest().evenements, both.manifest().camera], [["call.speech", "call.video", "call.camera"], { intervalle_s: 10 }]);
  const plain = listen().onCallVideo(look);
  assert.deepEqual([plain.manifest().evenements, "camera" in plain.manifest()], [["call.speech", "call.video"], false]);
  assert.equal("camera" in listen().onCallVideo({}, look).manifest(), false);
  // The camera turned off or back on goes without the images.
  const alone = listen().onCallCamera(follow);
  assert.deepEqual([alone.manifest().evenements, "camera" in alone.manifest()], [["call.speech", "call.camera"], false]);
  const full = listen().onCallStart(() => "Bonjour.").onCallKeys(() => "Oui.").onCallCamera(follow).onCallVideo(look).onCallEnd(() => undefined);
  assert.deepEqual(full.manifest().evenements, ["call.start", "call.speech", "call.keys", "call.video", "call.camera", "call.end"]);
  for (const every of [1, 60]) assert.deepEqual(listen().onCallVideo({ every }, look).manifest().camera, { intervalle_s: every });
  for (const every of [0, 61, 2.5, "5", null, -1, NaN]) {
    refused(() => listen().onCallVideo({ every }, look), BotError, "bot.onCallVideo({ every }): every is a whole number of seconds between two images, from 1 to 60 (5 when you set nothing)");
  }
});

test("the manifest refuses the camera without a voice, a second handler, a slow bot and what is not a function", () => {
  refused(() => new Bot("surveillant", { timeout: 5 }).onCallVideo(look).manifest(), BotError, "has bot.onCallVideo but no bot.onCallSpeech");
  refused(() => new Bot("surveillant", { timeout: 5 }).onCallCamera(follow).manifest(), BotError, "has bot.onCallCamera but no bot.onCallSpeech");
  refused(() => listen().onCallVideo(look).onCallVideo(look), BotError, "bot.onCallVideo is already set");
  refused(() => listen().onCallCamera(follow).onCallCamera(follow), BotError, "bot.onCallCamera is already set");
  refused(() => new Bot("surveillant", { timeout: 9 }).onCallCamera(follow), BotError, "A bot that answers calls has 6 seconds at most");
  refused(() => new Bot("surveillant", { timeout: 9 }).onCallVideo(look), BotError, "A bot that answers calls has 6 seconds at most");
  refused(() => listen().onCallCamera("off"), BotError, "bot.onCallCamera takes a function");
  refused(() => listen().onCallVideo({ every: 5 }), BotError, "bot.onCallVideo");
  refused(() => listen().onCallVideo(5, look), BotError, "bot.onCallVideo");
  // With our AI on the phone, the camera stays with your code.
  const ai = new Bot("surveillant", { calls: Calls.AI, timeout: 5 }).instructions("Vouvoie toujours.").onCallVideo({ every: 3 }, look).onCallCamera(follow);
  assert.deepEqual([ai.manifest().evenements, ai.manifest().appels, ai.manifest().camera], [["call.video", "call.camera"], { mode: "ia" }, { intervalle_s: 3 }]);
});

test("a handler that returns nothing says nothing: {} on the wire, and the memory still kept", async () => {
  const bot = listen().onCallVideo(look).onCallCamera(follow);
  const seen = await bot.testCallVideo(JPEG, { at: 2.5 });
  assert.ok(seen instanceof Watched);
  assert.deepEqual([seen.say, seen.state, seen.wire], [null, { images: 1 }, { etat: { images: 1 } }]);
  const back = await bot.testCallCamera(true, { at: 40 });
  assert.deepEqual([back.say, back.state, back.wire], [null, { camera: true }, { etat: { camera: true } }]);
  const quiet = listen().onCallVideo(() => null).onCallCamera(() => undefined);
  assert.deepEqual([(await quiet.testCallVideo(JPEG)).wire, (await quiet.testCallCamera(false)).wire], [{}, {}]);
  assert.deepEqual(await quiet.handle(callCameraEvent(false)), {});
  assert.deepEqual(await quiet.handle(callVideoEvent(JPEG)), {});
});

test("a sentence is said by the voice; .hangup() ends the call; a string is a sentence", async () => {
  const bot = listen().onCallVideo(look).onCallCamera(follow);
  const said = await bot.testCallVideo(JPEG, { at: 31, state: { images: 4 } });
  assert.deepEqual([said.say.sentence, said.say.hangsUp, said.wire], ["Regardez l'écran, s'il vous plaît.", false, { dire: "Regardez l'écran, s'il vous plaît.", etat: { images: 5 } }]);
  const over = await bot.testCallVideo(JPEG, { at: 61 });
  assert.deepEqual([over.say.hangsUp, over.wire], [true, { dire: "Le test est terminé.", fin: "raccrocher", etat: { images: 1 } }]);
  const off = await bot.testCallCamera(false, { at: 12.5 });
  assert.deepEqual([off.say.sentence, off.state, off.wire], ["Merci de rallumer votre caméra.", { camera: false }, { dire: "Merci de rallumer votre caméra.", etat: { camera: false } }]);
  const leaves = listen().onCallCamera((camera) => (camera.on ? null : new Say("Sans caméra, le test s'arrête.").hangup()));
  assert.deepEqual(await leaves.handle(callCameraEvent(false, { at: 3 })), { dire: "Sans caméra, le test s'arrête.", fin: "raccrocher" });
  assert.deepEqual(await leaves.handle(callCameraEvent(true, { at: 3 })), {});
});

test("the handler receives what the event says: on, at, the turn, the call, the person, the language of the bot", async () => {
  const got = [];
  const bot = new Bot("surveillant", { timeout: 5, language: "fr" }).onCallSpeech(() => "Oui.")
    .onCallCamera((camera, ctx) => { got.push([camera.on, camera.at, camera.turn, camera.elapsed, camera.id, camera.sender, camera.language]); })
    .onCallVideo((image, ctx) => { got.push([image.data.length, image.width, image.height, image.at, image.turn, image.elapsed, image.id, image.sender]); });
  await bot.testCallCamera(false, { at: 12.5, turn: 3, sender: "33612345678", call: "k9" });
  await bot.testCallCamera(true, { at: 20, elapsed: 21 });
  await bot.testCallVideo(JPEG, { at: 7.5, turn: 2, sender: "33612345678", call: "k9" });
  await bot.testCallVideo(FACE, { width: 320, height: 240 });
  await bot.handle({ type: "call.camera", call: "k1", camera: { on: true }, at: 4, turn: 2, elapsed: 4, from: "22890000000" });
  assert.deepEqual(got, [[false, 12.5, 3, 12, "k9", "33612345678", "fr"], [true, 20, 1, 21, "essai", "22890000000", "fr"],
    [JPEG.length, 640, 480, 7.5, 2, 7, "k9", "33612345678"], [JPEG.length, 320, 240, 0, 1, 0, "essai", "22890000000"],
    [true, 4, 2, 4, "k1", "22890000000", "fr"]]);
});

test("what makes no sense after an image or a change of camera is refused, by name", async () => {
  const menu = new Menu("Bienvenue.", [new MenuChoice("1", "les horaires", "Ouvert de 8 h à 18 h.")]);
  const wrongs = [[() => new Say("Je vous passe quelqu'un.").handoff(), ".handoff()"], [() => new Say("À vous.").live("Parle du test."), ".live(…) or .endLive()"],
    [() => Say.silence(), "Say.silence()"], [() => new Say("Écoutez.").play("https://example.com/son.mp3"), ".play(…)"],
    [() => new Say("Noté.").text("Suivi envoyé."), "a written message or a file"]];
  for (const [returned, named] of wrongs) {
    for (const [bot, play, after] of [[listen().onCallCamera(returned), (b) => b.testCallCamera(false), "the camera goes off or back on"],
      [listen().onCallVideo(returned), (b) => b.testCallVideo(JPEG), "an image"]]) {
      await assert.rejects(play(bot), (error) => {
        assert.ok(error instanceof ReplyError, String(error));
        assert.ok(error.message.includes(`returned ${named}: after ${after}, the voice says a sentence`), error.message);
        return true;
      }, named);
    }
  }
  await assert.rejects(listen().onCallCamera(() => menu).testCallCamera(false), ReplyError);
  await assert.rejects(listen().onCallVideo(() => menu).testCallVideo(JPEG), ReplyError);
  await assert.rejects(listen().onCallCamera(() => Reply.text("Bonjour")).testCallCamera(false), ReplyError);
  await assert.rejects(listen().onCallCamera(() => 42).testCallCamera(false), ReplyError);
  await assert.rejects(listen().onCallVideo(() => ({ dire: "Oui." })).testCallVideo(JPEG), ReplyError);
});

test("the local tries refuse what is not an image or a change of camera, and a bot without the handler says what to add", async () => {
  const bot = listen().onCallVideo(look).onCallCamera(follow);
  for (const wrong of ["off", 0, 1, null, undefined]) {
    await assert.rejects(bot.testCallCamera(wrong), /testCallCamera: on is true when the caller turns the camera back on, false when they turn it off, e\.g\. bot\.testCallCamera\(false\)/);
  }
  for (const at of [-1, "12", NaN, Infinity]) {
    await assert.rejects(bot.testCallCamera(false, { at }), /testCallCamera: at is the seconds since the call started when the camera changed, 0 or more/);
    await assert.rejects(bot.testCallVideo(JPEG, { at }), /testCallVideo: at is the seconds since the call started when the image was taken, 0 or more/);
  }
  await assert.rejects(bot.testCallCamera(false, "12"), /testCallCamera: the options are an object/);
  for (const wrong of [Uint8Array.from([0x89, 0x50, 0x4e, 0x47]), new Uint8Array(0), 12, null]) {
    await assert.rejects(bot.testCallVideo(wrong), /testCallVideo: An image of the camera is a JPEG/);
  }
  await assert.rejects(bot.testCallVideo(join(tmp, "absent.jpg")), /is not a file of this machine/);
  await assert.rejects(bot.testCallVideo(JPEG, { width: 0 }), /width is the width of the image in pixels/);
  await assert.rejects(listen().testCallCamera(false), /onCallCamera/);
  await assert.rejects(listen().testCallVideo(JPEG), /onCallVideo/);
});

test("callVideoEvent and callCameraEvent: the event of the wire, and what is wrong refused before any call", () => {
  assert.deepEqual(callCameraEvent(false), { type: "call.camera", camera: { on: false }, at: 0, turn: 1, elapsed: 0, from: "22890000000" });
  assert.deepEqual(callCameraEvent(true, { at: 12.5, turn: 3, from: "33612345678", state: { vu: 1 } }),
    { type: "call.camera", camera: { on: true }, at: 12.5, turn: 3, elapsed: 12, from: "33612345678", state: { vu: 1 } });
  assert.deepEqual(callVideoEvent(JPEG, { at: 3.2 }),
    { type: "call.video", image: { data: BASE64, mime: "image/jpeg", width: 640, height: 480 }, at: 3.2, turn: 1, elapsed: 3, from: "22890000000" });
  assert.deepEqual(callVideoEvent(FACE).image, { data: BASE64, mime: "image/jpeg", width: 640, height: 480 });
  for (const wrong of ["off", 1, null]) {
    assert.throws(() => callCameraEvent(wrong), (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("on is true when"));
  }
  assert.throws(() => callCameraEvent(false, { at: -2 }), (error) => error instanceof TechnasError && error.message.includes("at is the seconds since the call started"));
  assert.throws(() => callVideoEvent(Uint8Array.from([1, 2, 3])), (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes("is a JPEG"));
  assert.throws(() => callVideoEvent(join(tmp, "absent.jpg")), (error) => error instanceof TechnasError && error.code === "invalid_request");
});

test("a manifest written by hand: the two events need call.speech unless our AI leads; camera is { intervalle_s } and needs call.video", async () => {
  const bare = "export const handle = async () => ({});\n";
  const base = { runtime: "node", entree: "bot.mjs", nom: "surveillant", delai_s: 5 };
  const defectsOf = async (changes) => readManifest(folder({ "bot.mjs": bare, "technas.json": JSON.stringify({ ...base, ...changes }) }))
    .then(() => [], (error) => { assert.ok(error instanceof TechnasError && error.code === "invalid_function", String(error)); return error.defects; });
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.video", "call.camera"], camera: { intervalle_s: 10 } }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.camera"] }), []);
  assert.deepEqual(await defectsOf({ evenements: ["call.camera"] }),
    ["`evenements`: \"call.camera\" needs \"call.speech\", the event that answers the caller. Without it nobody would speak"]);
  assert.deepEqual(await defectsOf({ evenements: ["call.video"] }),
    ["`evenements`: \"call.video\" needs \"call.speech\", the event that answers the caller. Without it nobody would speak"]);
  assert.deepEqual(await defectsOf({ evenements: ["connector.tool", "call.video", "call.camera"], outils: [{ nom: "etat_commande", description: "L'état d'une commande, par son numéro." }],
    appels: { mode: "ia" } }), []);
  for (const camera of [{ intervalle_s: 0 }, { intervalle_s: 61 }, { intervalle_s: 2.5 }, { intervalle_s: "5" }, { intervalle_s: 5, autre: 1 }, {}, 5]) {
    const defects = await defectsOf({ evenements: ["call.speech", "call.video"], camera });
    assert.ok(defects.length === 1 && defects[0].startsWith("`camera` is { \"intervalle_s\": n }, the whole seconds between two images of the camera, from 1 to 60"), JSON.stringify([camera, defects]));
  }
  assert.deepEqual(await defectsOf({ evenements: ["call.speech", "call.camera"], camera: { intervalle_s: 5 } }),
    ["`camera` goes with \"call.video\" in `evenements`: add bot.onCallVideo((image, ctx) => { ... })"]);
});

test("responseDefects: {} or a sentence, then maybe raccrocher; nothing else", () => {
  for (const event of ["call.video", "call.camera"]) {
    assert.deepEqual(responseDefects(event, {}), []);
    assert.deepEqual(responseDefects(event, { etat: { vu: 1 } }), []);
    assert.deepEqual(responseDefects(event, { dire: "Regardez l'écran." }), []);
    assert.deepEqual(responseDefects(event, { dire: "Au revoir.", fin: "raccrocher" }), []);
    assert.deepEqual(responseDefects(event, { dire: "Un instant.", fin: "humain" }), [`\`fin\` is "raccrocher" after ${event}: no hand-off there`]);
    assert.deepEqual(responseDefects(event, { fin: "raccrocher" }), ["`fin` goes with `dire`: the voice says a sentence, then hangs up"]);
    assert.deepEqual(responseDefects(event, { dire: "" }), ["`dire` is what the voice says, 1 to 600 characters"]);
    assert.deepEqual(responseDefects(event, { dire: "x".repeat(601) }), ["`dire` is what the voice says, 1 to 600 characters"]);
    assert.deepEqual(responseDefects(event, { dire: "Oui.", actions: [] }), [`${event} answers {} or { dire, fin, montrer }: \`actions\` does not go there`]);
    assert.deepEqual(responseDefects(event, { dire: "Oui.", jouer: [] }), [`${event} answers {} or { dire, fin, montrer }: \`jouer\` does not go there`]);
  }
});

const PLAIN = { bold: (s) => s, dim: (s) => s, yellow: (s) => s, green: (s) => s, red: (s) => s, cyan: (s) => s };
test("the terminal: the camera on or off and when, the size of an image and never the image, then the voice or nothing", () => {
  const paint = new Proxy(PLAIN, { get: (target, name) => target[name] ?? ((s) => s) });
  assert.deepEqual(asked(callCameraEvent(false, { at: 12.5 }), paint), ["Caller › camera off at 12.5 s"]);
  assert.deepEqual(asked(callCameraEvent(true), paint), ["Caller › camera on at 0 s"]);
  const drawn = asked(callVideoEvent(JPEG, { at: 3 }), paint);
  assert.deepEqual(drawn, ["Caller › camera image 640×480 at 3 s"]);
  assert.ok(!drawn.join("\n").includes(BASE64));
  for (const event of [callCameraEvent(false), callVideoEvent(JPEG)]) {
    assert.deepEqual(answered({}, paint, event).map((line) => line.trim()), ["nothing said: the call goes on"]);
    assert.deepEqual(answered({ dire: "Rallumez." }, paint, event), ["Bot (voice) › Rallumez."]);
    assert.deepEqual(answered({ dire: "Au revoir.", fin: "raccrocher" }, paint, event).map((line) => line.trim()), ["Bot (voice) › Au revoir.", "hangs up"]);
    assert.ok(answered({ dire: "Oui.", fin: "humain" }, paint, event).join("\n").includes("\"fin\": \"humain\""), "an answer Technas does not know is shown as it is");
  }
});

const SOURCE = `import { Bot, Say } from "technas/bot";
const bot = new Bot("surveillant", { timeout: 5 });
bot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));
bot.onCallVideo({ every: 10 }, (image, ctx) => {
  ctx.state.images = (ctx.state.images ?? 0) + 1;
  if (image.at >= 30) return new Say(\`Image \${image.width} par \${image.height}.\`);
});
bot.onCallCamera((camera, ctx) => {
  ctx.state.camera = camera.on;
  if (!camera.on) return camera.at >= 60 ? new Say("Le test s'arrête.").hangup() : new Say("Merci de rallumer votre caméra.");
});
export const handle = bot.handle;
`;
const CAMERA_ONLY = `import { Bot, Say } from "technas/bot";
const bot = new Bot("surveillant", { timeout: 5 });
bot.onCallSpeech((turn, ctx) => new Say("Je vous écoute."));
bot.onCallCamera((camera, ctx) => (camera.on ? undefined : "Merci de rallumer votre caméra."));
export const handle = bot.handle;
`;
const rowOf = (out) => out.split("\n").filter((line) => /^ {2}calls\b/.test(line));

test("run --call-camera and --call-video: the change and the image as the caller sends them, then the voice; --json; the memory", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  let r = await technas(["run", root, "--call-camera", "off", "--camera-at", "12.5", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › camera off at 12.5 s\nBot (voice) › Merci de rallumer votre caméra.\nmemory · camera=false\n"), r.out);
  r = await technas(["run", root, "--call-camera", "on", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › camera on at 0 s\n") && r.out.includes("nothing said: the call goes on") && r.out.includes("memory · camera=true"), r.out);
  r = await technas(["run", root, "--call-camera", "off", "--camera-at", "61", "--state", "{}", "--json"]);
  assert.deepEqual([JSON.parse(r.out).ok, JSON.parse(r.out).response], [true, { dire: "Le test s'arrête.", fin: "raccrocher", etat: { camera: false } }]);
  r = await technas(["run", root, "--call-video", FACE, "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.startsWith("Caller › camera image 640×480 at 0 s\n") && r.out.includes("nothing said: the call goes on") && r.out.includes("memory · images=1"), r.out);
  assert.ok(!r.out.includes(BASE64), "the image is never printed");
  r = await technas(["run", root, "--call-video", FACE, "--video-at", "31", "--state", "{}"], { env: { NO_COLOR: "1" } });
  assert.ok(r.out.startsWith("Caller › camera image 640×480 at 31 s\nBot (voice) › Image 640 par 480.\n"), r.out);
});

test("run refuses a wrong change of camera or a wrong image before anything runs", async () => {
  const root = folder({ "bot.mjs": SOURCE });
  const notJpeg = join(tmp, "note.txt");
  writeFileSync(notJpeg, "bonjour");
  for (const [argv, said] of [[["--call-camera", "maybe"], "--call-camera is on (the caller turns the camera back on) or off (they turn it off)"],
    [["--call-camera", "off", "--camera-at", "-3"], "--camera-at is the seconds since the call started, 0 or more"],
    [["--call-camera", "off", "--camera-at", "soon"], "--camera-at is the seconds since the call started, 0 or more"],
    [["--message", "Bonjour", "--camera-at", "3"], "--camera-at goes with --call-camera"],
    [["--call-camera", "off", "--video-at", "3"], "--video-at goes with --call-video"],
    [["--call-video", FACE, "--video-at", "soon"], "--video-at is the seconds since the call started, 0 or more"],
    [["--call-video", notJpeg], "--call-video: An image of the camera is a JPEG"],
    [["--call-video", join(tmp, "absent.jpg")], "--call-video"],
    [["--call-camera", "off", "--call-video", FACE], "one event"]]) {
    const r = await technas(["run", root, ...argv]);
    assert.equal(r.code, 2, `${argv.join(" ")}: ${r.out}${r.err}`);
    assert.ok(r.err.includes(said), `${said} | ${r.err}`);
  }
});

test("check: the row `calls` says how often the code sees the camera, and that it follows it turned off or back on", async () => {
  let r = await technas(["check", folder({ "bot.mjs": SOURCE })]);
  assert.deepEqual([r.code, r.err], [0, ""]);
  assert.deepEqual(rowOf(r.out).map((row) => row.replace(/^ {2}calls +/, "")), ["your code answers each turn (onCallSpeech); in a video call your code sees an image of the camera every 10 s (onCallVideo); "
    + "your code is told when the caller turns the camera off or back on (onCallCamera)"]);
  assert.ok(r.out.includes("call.speech, call.video, call.camera"), r.out);
  r = await technas(["check", folder({ "bot.mjs": CAMERA_ONLY })]);
  assert.deepEqual(rowOf(r.out).map((row) => row.replace(/^ {2}calls +/, "")),
    ["your code answers each turn (onCallSpeech); your code is told when the caller turns the camera off or back on (onCallCamera)"]);
  r = await technas(["check", folder({ "bot.mjs": SOURCE.replace("{ every: 10 }, ", "") })]);
  assert.ok(rowOf(r.out)[0].includes("every 5 s (onCallVideo)"), r.out);
  r = await technas(["check", folder({ "bot.mjs": CAMERA_ONLY.replace("bot.onCallSpeech((turn, ctx) => new Say(\"Je vous écoute.\"));\n", "") })]);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes("has bot.onCallCamera but no bot.onCallSpeech"), r.err);
});

test("the MCP tools take call_video, video_at, call_camera and camera_at, and refuse a time that is not a number", () => {
  const argv = (name, args) => TOOLS.find((tool) => tool.name === name).argv(args);
  for (const name of ["technas_run", "technas_invoke"]) {
    const properties = TOOLS.find((tool) => tool.name === name).describe().inputSchema.properties;
    assert.deepEqual([properties.call_camera.enum, properties.camera_at.type, properties.call_video.type, properties.video_at.type], [["on", "off"], "number", "string", "number"], name);
    assert.ok(TOOLS.find((tool) => tool.name === name).description.includes("`call_camera` (with `camera_at`)"), name);
  }
  assert.deepEqual(argv("technas_run", { directory: "x", call_camera: "off", camera_at: 12.5 }), ["run", "x", "--call-camera", "off", "--camera-at", "12.5"]);
  assert.deepEqual(argv("technas_run", { directory: "x", call_video: "face.jpg", video_at: 3 }), ["run", "x", "--call-video", "face.jpg", "--video-at", "3"]);
  assert.deepEqual(argv("technas_invoke", { name: "surveillant", call_camera: "on" }), ["invoke", "surveillant", "--call-camera", "on"]);
  for (const key of ["camera_at", "video_at"]) {
    assert.throws(() => argv("technas_run", { directory: "x", call_camera: "off", [key]: "12" }), (error) => error.message === `\`${key}\` is a number of seconds.`);
  }
});

test("the guide: the two handlers, the two tries, the classes, the options, the limit, the wire, and the rules with our AI", () => {
  const told = JSON.stringify(GUIDE);
  for (const word of ["onCallVideo({ every }, (image, ctx) => Say | string | nothing)", "onCallCamera((camera, ctx) => Say | string | nothing)", "await testCallVideo(image,",
    "await testCallCamera(on,", "\"name\":\"CallVideo\"", "\"name\":\"CallCamera\"", "\"name\":\"Watched\"", "\"name\":\"call_video_every\"", "--call-video", "--video-at",
    "--call-camera", "--camera-at", "\"type\":\"call.camera\"", "\"camera\":{\"on\":false}", "\"type\":\"call.video\"",
    "bot.onCallCamera too: your code is told when the caller turns the camera off or back on."]) {
    assert.ok(told.includes(word), word);
  }
  assert.deepEqual(GUIDE.limits.find((limit) => limit.name === "call_video_every").value, [1, 60]);
  const handlers = GUIDE.calls.handlers.map((handler) => handler.method);
  assert.deepEqual(handlers.slice(handlers.indexOf("onCallKeys"), handlers.indexOf("onCallEnd") + 1), ["onCallKeys", "onCallVideo", "onCallCamera", "onCallMicrophone", "onCallInterrupted", "onCallStream", "onCallEnd"]);
  assert.deepEqual(GUIDE.calls.handlers.find((handler) => handler.method === "onCallCamera").try, "technas run . --call-camera off --camera-at 12.5");
  const text = guideText();
  for (const word of ["onCallCamera", "onCallVideo", "--call-camera"]) assert.ok(text.includes(word), word);
});

test("the types: the classes, the handlers, the tries, the events, the limits", () => {
  const types = read("src/bot.d.mts");
  for (const word of ["export declare class CallVideo {", "readonly data: Uint8Array;", "export declare class CallCamera {", "readonly on: boolean;", "export declare class Watched {",
    "readonly say: Say | null;", "export type CallVideoHandler = (image: CallVideo, ctx: Context) => MaybePromise<Say | string | void | null>;",
    "export type CallCameraHandler = (camera: CallCamera, ctx: Context) => MaybePromise<Say | string | void | null>;", "onCallVideo(handler: CallVideoHandler): this;",
    "onCallVideo(options: { every?: number }, handler: CallVideoHandler): this;", "onCallCamera(handler: CallCameraHandler): this;",
    "testCallVideo(image: Uint8Array | string, options?: TestCallVideoOptions): Promise<Watched>;", "testCallCamera(on: boolean, options?: TestCallCameraOptions): Promise<Watched>;",
    "callVideoEveryMin: number;", "callVideoEveryMax: number;", "callVideoEvery: number;"]) {
    assert.ok(types.includes(word), word);
  }
  const wire = read("src/functions.d.ts");
  for (const word of ["export interface CallVideoEvent extends EventCommon {", 'type: "call.video";', "export interface CallCameraEvent extends EventCommon {", 'type: "call.camera";',
    "camera: { on: boolean };", 'readonly CALL_CAMERA: "call.camera";', "| CallVideoEvent | CallCameraEvent |",
    "export declare function callVideoEvent(image: Uint8Array | string,", "export declare function callCameraEvent(on: boolean,"]) {
    assert.ok(wire.includes(word), word);
  }
  assert.ok(!wire.includes("is not in this SDK yet"), "the event is no longer a name only");
});

test("the docs tell the camera of a video call: the two handlers, their tries, and that the image is never kept", () => {
  for (const name of ["README.md", "README.fr.md", "AGENTS.md", "llms.txt", "CHANGELOG.md"]) {
    const text = read(name);
    for (const word of ["bot.onCallVideo({ every: 5 }, (image, ctx) => …)", "bot.onCallCamera((camera, ctx) => …)", "camera.on", "camera.at", "image.data",
      "bot.testCallCamera(false, { at: 12.5 })", "--call-camera off", "--call-video face.jpg", "0.64.0"]) {
      assert.ok(text.includes(word), `${name}: ${word}`);
    }
  }
  assert.ok(read("CHANGELOG.md").includes("\n## 0.64.0\n"));
  for (const name of ["README.md", "README.fr.md", "AGENTS.md"]) assert.ok(/onCallVideo`, `onCallCamera`, `onCallMicrophone`, `onCallInterrupted`, `onCallStream` (or|ou) `onCallEnd`/.test(read(name)), name);
});

test("a bot written with t and tools still has no camera unless it asks for it", () => {
  const bot = new Bot("accueil", { timeout: 5 }).tool("etat", { description: "L'état d'une commande, par son numéro.", params: { numero: t.string("Le numéro") } }, () => ({}))
    .onCallSpeech(() => "Oui.");
  assert.deepEqual([bot.manifest().evenements.includes("call.video"), bot.manifest().evenements.includes("call.camera"), "camera" in bot.manifest()], [false, false, false]);
});
