// `technas/functions`: host the code of your WhatsApp bot at Technas. Same secret as the rest.
// No dependency: the platform's fetch, and Node's own fs and zlib to read and zip the folder.
//
//   import { createTechnasFunctions } from "technas/functions";
//   const functions = createTechnasFunctions();              // reads TECHNAS_SECRET
//   const fn = await functions.deploy("./suivi_commande");   // reads technas.json, zips the folder, puts it in service
//   await functions.secrets.put(fn.name, { CLE_API: process.env.CLE_API });
//   const run = await functions.invoke(fn.name, messageEvent("42"));
//   await functions.logs(fn.name);                           // the last runs
//   await functions.rollback(fn.name);                       // back to the previous version
//
// A function is a folder: technas.json (the manifest, keys in French like the flows) and your code,
// which exports handle(event, ctx). The same from a terminal: the `technas` command.
//
// Hosted functions are a PILOT: access opens on request. `unavailable` means your account is not in it yet.
import { resolveSecret } from "./secret.js";
import { TechnasError } from "./whatsapp.js";

export { TechnasError };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.5.0";
/** The manifest file, at the root of the folder you deploy. */
export const MANIFEST = "technas.json";
/** The limits of the archive, checked before any call. */
export const MAX_ARCHIVE_BYTES = 1024 * 1024;
export const MAX_FILES = 200;
export const RUNTIMES = ["python", "node"];
export const EVENTS = ["whatsapp.message", "connector.tool"];
/** Putting a version in service can take a while: the deploy call waits this long (milliseconds). */
export const DEPLOY_TIMEOUT_MS = 60_000;

const MAX_TIMEOUT_S = 6;
const MAX_MEMORY_MB = 128;
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
// Never in the archive. node_modules is NOT here: your dependencies leave with your code.
const EXCLUDED_DIRS = new Set([".git", "__pycache__", ".venv", "venv"]);
const excludedFile = (name) => name.startsWith(".env") || name.endsWith(".pyc") || name === ".DS_Store";
const excludedDir = (name) => EXCLUDED_DIRS.has(name) || name.startsWith(".env");

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Never quote the value received: it would end up in logs.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2] };
}

function nameOf(name) {
  // Refused before any call, as the server would (404): the value never reaches a URL.
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    throw new TechnasError("not_found", "a function name is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores");
  }
  return name;
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const stringList = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
const invalid = (defects) => new TechnasError("invalid_function", `Function refused before any call: ${defects[0]}`, 0, [], defects);

function hostedFunction(d) {
  return {
    name: String(d.name), runtime: d.runtime ?? null, version: d.version ?? null, events: stringList(d.events),
    tools: stringList(d.tools), timeoutS: d.timeout_s ?? null, memoryMb: d.memory_mb ?? null, fallback: d.fallback ?? null,
    updatedAt: d.updated_at ?? null,
    versions: (Array.isArray(d.versions) ? d.versions : []).map((v) => ({ version: v.version, digest: v.digest ?? null,
      createdAt: v.created_at ?? null, active: Boolean(v.active) })),
    secrets: stringList(d.secrets),
  };
}

// ---- The folder you deploy: its manifest, its archive ---------------------------------------------

function manifestDefects(m) {
  if (!isObject(m)) return [`${MANIFEST} is a JSON object: { "nom": …, "runtime": …, "entree": … }`];
  const defects = [];
  const number = (v) => typeof v === "number" && Number.isFinite(v);
  if (typeof m.nom !== "string" || !NAME_RE.test(m.nom)) {
    defects.push("`nom` is required: a lowercase letter, then 1 to 31 lowercase letters, digits or underscores");
  }
  if (!RUNTIMES.includes(m.runtime)) defects.push("`runtime` is required: \"python\" or \"node\"");
  if (typeof m.entree !== "string" || !m.entree.trim()) {
    defects.push("`entree` is required: the file that exports handle(event, ctx), e.g. \"bot.py\" or \"bot.mjs\"");
  } else if (/^[\\/]/.test(m.entree) || m.entree.split(/[\\/]/).includes("..")) {
    defects.push("`entree` is a path inside the folder");
  }
  if ("evenements" in m && (!Array.isArray(m.evenements) || !m.evenements.length || m.evenements.some((e) => !EVENTS.includes(e)))) {
    defects.push("`evenements` is a list among \"whatsapp.message\" and \"connector.tool\"");
  }
  if ("outils" in m) {
    if (!Array.isArray(m.outils)) defects.push("`outils` is a list of { \"nom\", \"description\", \"parametres\" }");
    else {
      m.outils.forEach((tool, i) => {
        if (!isObject(tool) || typeof tool.nom !== "string" || !NAME_RE.test(tool.nom)) {
          defects.push(`\`outils[${i}].nom\` is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores`);
          return;
        }
        if (typeof tool.description !== "string" || !tool.description.trim()) {
          defects.push(`\`outils[${i}].description\` is required: the AI reads it to know when to call the tool`);
        }
        if ("parametres" in tool && !isObject(tool.parametres)) defects.push(`\`outils[${i}].parametres\` is a JSON Schema object`);
      });
    }
  }
  if ("delai_s" in m && !(number(m.delai_s) && m.delai_s > 0 && m.delai_s <= MAX_TIMEOUT_S)) {
    defects.push(`\`delai_s\` is a number of seconds, ${MAX_TIMEOUT_S} at most`);
  }
  if ("memoire_mo" in m && !(Number.isInteger(m.memoire_mo) && m.memoire_mo > 0 && m.memoire_mo <= MAX_MEMORY_MB)) {
    defects.push(`\`memoire_mo\` is a whole number, ${MAX_MEMORY_MB} at most`);
  }
  if ("reseau" in m && (!Array.isArray(m.reseau) || m.reseau.some((h) => typeof h !== "string" || !h.trim() || h.includes("/")))) {
    defects.push("`reseau` is a list of host names, e.g. [\"api.example.com\"]");
  }
  if ("repli" in m && typeof m.repli !== "string") defects.push("`repli` is a sentence: what the person receives when the code fails");
  return defects;
}

function isExcluded(relative) {
  const parts = relative.split("/");
  return parts.slice(0, -1).some(excludedDir) || excludedFile(parts[parts.length - 1]);
}

/**
 * Reads and checks technas.json in this folder. No network call. A missing or wrong manifest throws
 * TechnasError `invalid_function` with its `defects`.
 */
export async function readManifest(directory = ".") {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = String(directory);
  const isFile = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
  if (!(fs.statSync(root, { throwIfNoEntry: false })?.isDirectory())) throw invalid([`${root} is not a folder`]);
  const file = path.join(root, MANIFEST);
  if (!isFile(file)) throw invalid([`${MANIFEST} is missing in ${root}: run \`technas init\` to create it`]);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw invalid([`${MANIFEST} is not valid JSON`]);
  }
  const defects = manifestDefects(manifest);
  if (!defects.length && !isFile(path.join(root, manifest.entree))) defects.push(`\`entree\`: ${manifest.entree} is not in the folder`);
  if (!defects.length && isExcluded(manifest.entree.replace(/\\/g, "/"))) {
    defects.push(`\`entree\`: ${manifest.entree} is in a place the archive leaves out`);
  }
  if (defects.length) throw invalid(defects);
  return manifest;
}

let crcTable;
function crc32(bytes) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// A plain zip (deflate, UTF-8 names, a fixed date): the same folder always gives the same bytes.
function zip(files, deflateRawSync) {
  const DOS_DATE = 0x0021; // 1980-01-01
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10);
    head.writeUInt16LE(DOS_DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBytes.length, 26);
    local.push(head, nameBytes, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += head.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

/**
 * The zip archive `deploy` sends: the folder without .git, __pycache__, .venv, venv, .env*, *.pyc and
 * .DS_Store. node_modules is kept: dependencies leave with the code. Links are left out. More than
 * 200 files or more than 1 MB throws TechnasError `invalid_function` before any call.
 *
 * @returns {Promise<Buffer>}
 */
export async function pack(directory = ".") {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { deflateRawSync } = await import("node:zlib");
  const root = String(directory);
  const found = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (entry.isDirectory()) {
        if (!excludedDir(entry.name)) walk(path.join(dir, entry.name), `${relative}/`);
      } else if (entry.isFile() && !excludedFile(entry.name)) {
        found.push(relative);
      }
    }
  };
  walk(root, "");
  found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (found.length > MAX_FILES) throw invalid([`the folder has ${found.length} files, ${MAX_FILES} at most (node_modules included)`]);
  const archive = zip(found.map((name) => ({ name, data: fs.readFileSync(path.join(root, name)) })), deflateRawSync);
  if (archive.length > MAX_ARCHIVE_BYTES) {
    throw invalid([`the archive weighs ${archive.length} bytes, ${MAX_ARCHIVE_BYTES} at most (1 MB): remove what the code does not need`]);
  }
  return archive;
}

/** A `whatsapp.message` event to give to `invoke`, as your code receives it from a real person. */
export function messageEvent(text, { from = "22890000000", name = "Test" } = {}) {
  return { type: "whatsapp.message", text, from, name };
}

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasFunctions(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // The secret is read at the first call: importing without environment variables breaks nothing.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, { body, timeoutMs } = {}) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        ...(timeoutMs === undefined ? {} : { signal: AbortSignal.timeout(timeoutMs) }),
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new TechnasError(data?.code ?? (response.status >= 500 ? "unavailable" : "request_refused"),
        data?.message ?? `HTTP ${response.status}`, response.status, data?.errors ?? [], stringList(data?.defects));
    }
    return data;
  }

  const pathOf = (name, suffix = "") => `/v1/functions/${nameOf(name)}${suffix}`;

  return {
    /** True with a tps_test_ secret. */
    get testMode() {
      return secret().mode === "test";
    },

    /**
     * Puts the code of this folder in service, as a new version of the function named in technas.json.
     * The manifest and the limits (1 MB, 200 files) are checked first: a wrong folder throws
     * TechnasError `invalid_function` with `defects` and nothing is sent. Can take up to a minute.
     */
    async deploy(directory = ".") {
      const manifest = await readManifest(directory);
      const archive = (await pack(directory)).toString("base64");
      return hostedFunction(await call("PUT", pathOf(manifest.nom), { body: { manifest, archive }, timeoutMs: DEPLOY_TIMEOUT_MS }));
    },

    /** Your functions (5 at most per account). */
    async list() {
      const d = await call("GET", "/v1/functions");
      return (d.functions ?? []).map(hostedFunction);
    },

    /** One function: the version in service, the versions kept, the names of its secrets. */
    async get(name) {
      return hostedFunction(await call("GET", pathOf(name)));
    },

    /** Puts an earlier version back in service. Without `version`: the previous one. */
    async rollback(name, version) {
      const path = pathOf(name, "/rollback");
      const body = {};
      if (version != null) {
        if (!Number.isInteger(version) || version < 1) {
          throw new TechnasError("invalid_request", "version is a whole number, as listed in the function's versions");
        }
        body.version = version;
      }
      return hostedFunction(await call("POST", path, { body }));
    },

    /** Deletes the function, its versions and its secrets. A flow that still names it sends its fallback. */
    async remove(name) {
      const d = await call("DELETE", pathOf(name));
      return { removed: Boolean(d?.removed) };
    },

    secrets: {
      /**
       * Sets secrets (`{ CLE_API: "…" }`) or removes them (`{ ANCIENNE: null }`): what your code reads in
       * `ctx.secrets`. Returns the NAMES now set: values go in, never out. 20 secrets of 4 KB at most.
       */
      async put(name, values) {
        const path = pathOf(name, "/secrets");
        if (!isObject(values) || !Object.keys(values).length) {
          throw new TechnasError("invalid_request", "values is an object, e.g. { CLE_API: \"…\" } (null removes one)");
        }
        for (const [key, value] of Object.entries(values)) {
          // Never quote a value: it would end up in logs.
          if (!key.trim()) throw new TechnasError("invalid_request", "a secret name is a string, e.g. CLE_API");
          if (value !== null && typeof value !== "string") {
            throw new TechnasError("invalid_request", `the value of ${key} is a string, or null to remove it`);
          }
        }
        const d = await call("PUT", path, { body: { values } });
        return stringList(d.secrets);
      },
    },

    /** The last runs, most recent first: outcome, duration, and what the code logged. */
    async logs(name, { limit = 20 } = {}) {
      const path = pathOf(name, "/logs");
      if (!Number.isInteger(limit) || limit < 1) throw new TechnasError("invalid_request", "limit is a whole number, 1 or more");
      const d = await call("GET", `${path}?limit=${limit}`);
      return (d.logs ?? []).map((l) => ({ at: l.at ?? null, version: l.version ?? null, event: l.event ?? null,
        outcome: l.outcome ?? null, ms: l.ms ?? null, lines: String(l.lines ?? "") }));
    },

    /**
     * Runs the function once with this event, as WhatsApp would, and returns its answer. Sends nothing
     * to anyone. A code that crashes does not throw: read `ok` and `outcome`.
     */
    async invoke(name, event) {
      const path = pathOf(name, "/invoke");
      if (!isObject(event) || typeof event.type !== "string") {
        throw new TechnasError("invalid_request", "event is an object with a `type`, e.g. { type: \"whatsapp.message\", text: \"42\" }");
      }
      const d = await call("POST", path, { body: { event } });
      return { ok: Boolean(d.ok), outcome: d.outcome ?? null, version: d.version ?? null, ms: d.ms ?? null,
        response: d.response ?? null, logs: String(d.logs ?? "") };
    },
  };
}
