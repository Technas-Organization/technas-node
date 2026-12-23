// `ctx.media` (`technas/files`): a file the bot makes, kept by Technas, and its https link.
//
// Technas puts in the envelope of each run an address and a token for THIS turn (`ctx.fichiers`); `ctx.media.put` sends
// the bytes there, the token in a header. On this machine, `bot.testFiles` keeps them in memory with the same refusals.
// No test reaches a real network: the hosted path talks to a server on 127.0.0.1. The same cases as the Python package
// (tests/test_files.py).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import { Bot, Context, Reply, Say } from "../src/bot.mjs";
import {
  DEFAULT_TTL_DAYS, FileError, FileQuotaExceeded, FileTooLarge, FileType, Files, FilesNotAvailable, FilesUnavailable, MAX_FILE_BYTES, MAX_TTL_DAYS, MemoryFiles,
  NoCreditsForFile, StoredFile, UnsupportedFileType, filesFromContext,
} from "../src/files.mjs";
import { pack } from "../src/functions.js";
import { unzip } from "./helpers.mjs";

const REPO = new URL("../", import.meta.url);
const file = (head, size) => Uint8Array.from([...head, ...new Array(size).fill(0)]);
const MP3 = file([0x49, 0x44, 0x33, 4, 0], 100);
const OGG = file([0x4f, 0x67, 0x67, 0x53], 100);
const PNG = file([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 20);
const JPEG = file([0xff, 0xd8, 0xff, 0xe0], 20);
const big = (size) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x49, 0x44, 0x33]);
  return bytes;
};
const refused = (Kind, code) => (error) => error.constructor === Kind && error instanceof FileError && (code === undefined || error.code === code);

test("put gives a link that is the address", async () => {
  const files = new MemoryFiles({ now: 1_800_000_000 });
  const link = await files.put(MP3, { contentType: FileType.MP3 });
  assert.ok(link instanceof StoredFile && link.startsWith("https://") && link.url === String(link) && typeof link.url === "string");
  assert.deepEqual([link.size, link.contentType, link.creditsCharged], [MP3.length, "audio/mpeg", 2]);
  assert.equal(link.expiresAt.getTime(), (1_800_000_000 + DEFAULT_TTL_DAYS * 86_400) * 1000);
  assert.ok(files.stored.length === 1 && files.stored[0] === link);
  assert.deepEqual(files.dataOf(link), MP3);
  assert.deepEqual(files.dataOf(link.url), MP3);
  assert.throws(() => files.dataOf("https://files.example.com/9"), refused(FileError, "not_found"));
  assert.ok(!inspect(link).includes("https://") && !inspect({ link }).includes("https://"), "the link never shows in a log");
  assert.equal(JSON.stringify({ url: link }), JSON.stringify({ url: link.url }));
});

test("the link goes wherever an address goes, and leaves as a plain string", async () => {
  const link = await new MemoryFiles().put(MP3, { contentType: FileType.MP3, ttlDays: 7 });
  const image = await new MemoryFiles().put(PNG, { contentType: "image/png" });
  for (const [built, url] of [[Reply.audio(link), link], [Reply.text("Écoute.").audio(link), link], [new Say("Voici l'écoute.").audio(link), link],
    [Reply.image(image, { caption: "Le dessin" }), image], [Reply.text("Le fichier :").link("Ici :", { button: "Ouvrir", url: link }), link]]) {
    const { actions } = built.toWire();
    assert.strictEqual(actions[actions.length - 1].url, url.url);
  }
  assert.equal(Reply.image(image).toWire().actions[0].genre, "image");
  assert.strictEqual(Say.play(link).plays[0].url, link.url);
});

test("the types taken", async () => {
  const mpeg = Uint8Array.from(new Array(10).fill([0xff, 0xfb, 0x90, 0]).flat());
  for (const [data, contentType] of [[MP3, FileType.MP3], [mpeg, "audio/mpeg"], [OGG, FileType.OGG], [OGG, "audio/ogg; codecs=opus"], [PNG, FileType.PNG],
    [JPEG, FileType.JPEG], [Buffer.from(MP3), FileType.MP3], [MP3.slice().buffer, FileType.MP3], [new DataView(MP3.slice().buffer), FileType.MP3]]) {
    assert.equal((await new MemoryFiles().put(data, { contentType })).size, data.byteLength);
  }
  // A view on a larger buffer: only its own bytes; and what the code changes afterwards changes nothing.
  const room = new Uint8Array(200);
  room.set(MP3, 50);
  const view = room.subarray(50, 50 + MP3.length);
  const files = new MemoryFiles();
  const link = await files.put(view, { contentType: FileType.MP3 });
  room.fill(7);
  assert.deepEqual(files.dataOf(link), MP3);
});

test("what is refused before the network", async () => {
  const files = new MemoryFiles();
  const other = Uint8Array.from(new Array(10).fill([0x4d, 0x5a, 0x90, 0]).flat());
  for (const [data, contentType, Kind] of [[MP3, "application/pdf", UnsupportedFileType], [MP3, "video/mp4", UnsupportedFileType], [MP3, null, UnsupportedFileType],
    [MP3, undefined, UnsupportedFileType], [MP3, "constructor", UnsupportedFileType], [other, FileType.MP3, UnsupportedFileType], [PNG, FileType.JPEG, UnsupportedFileType],
    [new Uint8Array(), FileType.MP3, FileError], ["texte", FileType.MP3, FileError], [null, FileType.MP3, FileError], [[1, 2], FileType.MP3, FileError],
    [big(MAX_FILE_BYTES + 1), FileType.MP3, FileTooLarge]]) {
    await assert.rejects(files.put(data, { contentType }), refused(Kind), `${contentType}`);
  }
  await assert.rejects(files.put(MP3), refused(UnsupportedFileType));
  await assert.rejects(files.put(MP3, { contentType: FileType.MP3, ttl_days: 3 }), refused(FileError, "invalid_request"));
  for (const ttlDays of [0, MAX_TTL_DAYS + 1, -1, 1.5, "3", true, null]) {
    await assert.rejects(files.put(MP3, { contentType: FileType.MP3, ttlDays }), refused(FileError, "invalid_request"), `${ttlDays}`);
  }
  assert.deepEqual(files.stored, []);
});

test("the closed list and the bounds", async () => {
  assert.deepEqual(Object.values(FileType), ["audio/mpeg", "audio/ogg", "image/png", "image/jpeg"]);
  assert.deepEqual([MAX_FILE_BYTES, MAX_TTL_DAYS, DEFAULT_TTL_DAYS], [5 * 1024 * 1024, 7, 3]);
  assert.equal((await new MemoryFiles().put(big(1024 * 1024 + 3), { contentType: FileType.MP3 })).creditsCharged, 4, "two credits a started megabyte");
  assert.equal((await new MemoryFiles().put(big(MAX_FILE_BYTES), { contentType: FileType.MP3 })).creditsCharged, 10);
});

test("outside a hosted turn, ctx.media says so", async () => {
  const { media } = new Context();
  assert.ok(media instanceof Files);
  await assert.rejects(media.put(MP3, { contentType: FileType.MP3 }), (error) => refused(FilesNotAvailable, "not_available")(error) && error.message.includes("bot.testFiles"));
  for (const access of [null, undefined, "x", {}, { url: "https://x" }, { url: "https://x", jeton: 3 }]) {
    await assert.rejects(filesFromContext(access).put(MP3, { contentType: FileType.MP3 }), refused(FilesNotAvailable));
  }
});

test("the turns played here share the files", async () => {
  const bot = new Bot("ecoute");
  bot.onMessage(async (message, ctx) => {
    const link = await ctx.media.put(MP3, { contentType: FileType.MP3, ttlDays: 2 });
    ctx.log("kept", link.size, link.creditsCharged);         // never the link itself: it opens the file
    return Reply.audio(link);
  });
  const [first, second] = [await bot.testMessage("a"), await bot.testMessage("b")];
  assert.deepEqual([first, second].map((turn) => turn.wire.actions[0].url), bot.testFiles.stored.map(String));
  assert.equal(new Set(bot.testFiles.stored.map(String)).size, 2);
  assert.deepEqual(bot.testFiles.dataOf(bot.testFiles.stored[1]), MP3);
  bot.testFiles.clear();
  assert.deepEqual(bot.testFiles.stored, []);
});

const KEPT = { url: "https://media.technas.fr/x/y?sig=1", expires: "2026-12-20T10:00:00+00:00", bytes: 105, content_type: "audio/mpeg", credits_charged: 2 };

async function withTechnas([status, said], work) {
  const seen = [];
  const server = createServer((request, response) => {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => {
      seen.push({ method: request.method, path: request.url, headers: request.headers, body: Buffer.concat(parts) });
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(typeof said === "string" ? said : JSON.stringify(said));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await work(`http://127.0.0.1:${server.address().port}/fonctions/fichiers`, seen);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("hosted: the token is a header and the body is the file, through a field the launcher does not enumerate", async () => {
  const bot = new Bot("ecoute");
  let link;
  bot.onMessage(async (message, ctx) => {
    link = await ctx.media.put(MP3, { contentType: FileType.MP3, ttlDays: 5 });
    return Reply.audio(link);
  });
  await withTechnas([200, KEPT], async (url, seen) => {
    const ctx = Object.defineProperty({ function: "ecoute", version: 1, secrets: {}, log: () => {} }, "fichiers", { value: { url, jeton: "le.jeton" }, enumerable: false });
    const wire = await bot.handle({ type: "whatsapp.message", text: "x", from: "22890000001", state: {} }, ctx);
    assert.equal(wire.actions[0].url, KEPT.url);
    assert.equal(seen.length, 1);
    const [{ method, path, headers, body }] = seen;
    assert.deepEqual([method, path], ["POST", "/fonctions/fichiers"]);
    assert.deepEqual([headers.authorization, headers["content-type"], headers["x-ttl-days"], headers["user-agent"]], ["Bearer le.jeton", "audio/mpeg", "5", "technas-node"]);
    assert.ok(body.equals(Buffer.from(MP3)));
    assert.deepEqual([link.url, link.creditsCharged, link.size, link.expiresAt.toISOString()], [KEPT.url, 2, 105, "2026-12-20T10:00:00.000Z"]);
  });
});

test("hosted: each refusal of Technas is its own error", async () => {
  for (const [status, code, Kind] of [[402, "no_credits", NoCreditsForFile], [413, "file_too_large", FileTooLarge], [415, "unsupported_type", UnsupportedFileType],
    [429, "quota_exceeded", FileQuotaExceeded], [503, "unavailable", FilesUnavailable], [504, "timeout", FilesUnavailable], [401, "unauthorized", FilesNotAvailable],
    [404, "not_found", FilesNotAvailable], [500, "", FilesUnavailable], [422, "invalid_request", FileError]]) {
    await withTechnas([status, { error: code, message: "why" }], async (url) => {
      await assert.rejects(filesFromContext({ url, jeton: "j" }).put(MP3, { contentType: FileType.MP3 }),
        (error) => refused(Kind, code || "unavailable")(error) && error.message === "why", `${status} ${code}`);
    });
  }
});

test("hosted: an answer without a link, not JSON, or no Technas at all", async () => {
  for (const answer of [[200, { url: "http://pas-https" }], [200, "null"], [200, "<html>"], [502, "<html>"]]) {
    await withTechnas(answer, async (url) => {
      await assert.rejects(filesFromContext({ url, jeton: "j" }).put(MP3, { contentType: FileType.MP3 }), refused(FilesUnavailable));
    });
  }
  await assert.rejects(filesFromContext({ url: "http://127.0.0.1:9/x", jeton: "j" }).put(MP3, { contentType: FileType.MP3 }), refused(FilesUnavailable));
});

test("the module travels with the bot and imports nothing", async () => {
  const root = mkdtempSync(join(tmpdir(), "technas-files-"));
  writeFileSync(join(root, "bot.mjs"), 'import { Bot } from "technas/bot";\nconst bot = new Bot("essai");\nbot.onMessage(() => "ok");\nexport const handle = bot.handle;\n');
  writeFileSync(join(root, "technas.json"), JSON.stringify({ nom: "essai", runtime: "node", entree: "bot.mjs" }));
  const files = unzip(await pack(root, { cache: false }));
  const source = readFileSync(new URL("src/files.mjs", REPO), "utf8");
  assert.equal(files["node_modules/technas/files.mjs"].toString("utf8"), source);
  assert.equal(JSON.parse(files["node_modules/technas/package.json"]).exports["./files"], "./files.mjs");
  assert.ok(!/^\s*import\s[^(]/m.test(source) && !/\bimport\(|\brequire\(|\bBuffer\b|\bprocess\b/.test(source.replace(/^\s*(\/\/|\*).*$/gm, "")));
  assert.deepEqual(JSON.parse(readFileSync(new URL("package.json", REPO), "utf8")).exports["./files"], { types: "./src/files.d.mts", default: "./src/files.mjs" });
});

test("the types name what the module exports", async () => {
  const types = readFileSync(new URL("src/files.d.mts", REPO), "utf8");
  const untyped = Object.keys(await import("../src/files.mjs")).filter((name) => !new RegExp(`export declare (class|const|function) ${name}\\b`).test(types));
  assert.deepEqual(untyped, []);
  const bot = readFileSync(new URL("src/bot.d.mts", REPO), "utf8");
  assert.ok(bot.includes("get media(): Files;") && bot.includes("readonly testFiles: MemoryFiles;") && bot.includes("audio(url: string | StoredFile): Reply;"));
});
