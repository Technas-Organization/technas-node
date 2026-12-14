// Ce que plusieurs fichiers d'essais partagent : lire un zip, capter une sortie, jouer la commande.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { inflateRawSync } from "node:zlib";

import { main } from "../src/cli.js";
import { createTechnasFunctions } from "../src/functions.js";

export const SECRET = "tps_test_pk_demo12345678.whsec_demo";

// Lit une archive zip : le répertoire central, puis chaque fichier décompressé (en octets).
export function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50);
    const packed = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    files[name] = inflateRawSync(buffer.subarray(start, start + packed));
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}

export function sink() {
  let text = "";
  return { isTTY: false, write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

// Un terminal où l'essai tape : chaque morceau arrive à son tour, une fois le clavier écouté. `raw` dit si le mode brut est posé.
export function typist(chunks) {
  const stdin = new EventEmitter();
  const left = [...chunks];
  let feeding = false;
  const feed = () => {
    if (!left.length) {
      feeding = false;
      stdin.emit("end");
      return;
    }
    stdin.emit("data", left.shift());
    setImmediate(feed);
  };
  Object.assign(stdin, { isTTY: true, raw: false, setEncoding() {}, pause() {},
    setRawMode(on) { stdin.raw = on; return stdin; },
    resume() { if (!feeding && left.length) { feeding = true; setImmediate(feed); } } });
  return stdin;
}

// Une sortie qui se dit terminal : la commande y dessine (couleurs, lignes redessinées).
export function screen() {
  return Object.assign(sink(), { isTTY: true, columns: 100 });
}

// Joue la commande contre un faux serveur : aucun appel réseau. `stdin` : le texte reçu sur l'entrée standard.
// `io`: what else the command receives (a fake `fetch` for the tags of the repository, `cwd`, `global`, a terminal for stderr).
// `outTty`: stdout is a terminal (the command draws there); `keys`: what is typed on the keyboard of a terminal.
export async function technas(argv, { reply = () => ({ status: 200, body: {} }), stdin = "", tty = false, ask, env = {}, io = {}, errTty = false, outTty = false, keys } = {}) {
  const seen = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const req = { path: u.pathname, query: u.search, method: init.method, body: init.body === undefined ? undefined : JSON.parse(init.body) };
    seen.push(req);
    const { status, body } = reply(req);
    return new Response(JSON.stringify(body), { status });
  };
  const input = Readable.from(stdin ? [stdin] : []);
  input.isTTY = tty;
  const stdout = outTty ? screen() : sink();
  const stderr = sink();
  if (errTty) stderr.isTTY = true;
  if (keys) io = { stdin: typist(keys), ...io };
  // Never the real network: a test that does not give the tags of the repository gets none.
  const offline = async () => { throw new Error("no network in tests"); };
  const code = await main(argv, { stdin: input, stdout, stderr, env, ask, fetch: offline, functions: createTechnasFunctions({ secret: SECRET, fetch }), ...io });
  return { code, out: stdout.text, err: stderr.text, seen };
}
