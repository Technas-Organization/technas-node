// Is there a newer `technas`? The notice after a command, and `technas upgrade`.
//
// The latest version is the greatest `vX.Y.Z` tag of the public repository. Reading it sends nothing
// about you: one GET with a generic User-Agent, no identifier. The notice is checked at most once a
// day (kept in `~/.technas/update-node.json`), AFTER the command has run, and any failure is silent.
import { VERSION } from "./functions.js";

export const REPOSITORY = "Technas-Organization/technas-node";
export const TAGS_URL = `https://api.github.com/repos/${REPOSITORY}/tags`;
/** Milliseconds the notice may wait for the network. It runs after the command, and never holds it longer. */
export const NOTICE_TIMEOUT_MS = 1500;
export const UPGRADE_TIMEOUT_MS = 10_000;
export const CHECK_EVERY_MS = 24 * 3600 * 1000;
/** Set to 1 to never look for a newer version. `CI` does the same. */
export const OFF_ENV = "TECHNAS_NO_UPDATE_CHECK";
/** The commands that never print the notice: their output is the guide itself, or the answer to the same question. */
const QUIET = new Set(["guide", "upgrade", "mcp"]);
const TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** `"v0.6.1"` or `"0.6.1"` as numbers; anything else (a pre-release, another tag) is null. */
export function parseVersion(text) {
  const match = typeof text === "string" ? TAG.exec(text) : null;
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

const show = (version) => version.join(".");
const newer = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** The greatest released version as "X.Y.Z", or null when it cannot be read. Never throws. */
export async function latestVersion({ fetch: doFetch = globalThis.fetch, timeoutMs = UPGRADE_TIMEOUT_MS } = {}) {
  try {
    const response = await doFetch(TAGS_URL, { headers: { "User-Agent": "technas-cli", Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return null;
    const tags = await response.json();
    const versions = (Array.isArray(tags) ? tags : []).map((tag) => (typeof tag?.name === "string" && tag.name.startsWith("v") ? parseVersion(tag.name) : null)).filter(Boolean);
    return versions.length ? show(versions.sort(newer).at(-1)) : null;
  } catch {   // no network, a proxy page, a rate limit: never the developer's problem
    return null;
  }
}

/** What `npm install` takes for this version. */
export const installSpec = (version) => `github:${REPOSITORY}#v${version}`;

async function cachePath(env) {
  const os = await import("node:os");
  const path = await import("node:path");
  return path.join(env.HOME || env.USERPROFILE || os.homedir(), ".technas", "update-node.json");
}

/**
 * After a command: two lines on stderr when a newer version exists. Silent in every other case.
 *
 * @param {string | undefined} command
 * @param {{ json?: boolean, stderr: any, env: Record<string, string | undefined>, fetch?: typeof fetch, now?: number }} io
 */
export async function notice(command, { json = false, stderr, env, fetch: doFetch, now = Date.now() }) {
  try {
    if (json || command === undefined || QUIET.has(command)) return;
    if (env[OFF_ENV] || env.CI) return;
    if (!stderr?.isTTY) return;
    const fs = await import("node:fs");
    const path = await import("node:path");
    const file = await cachePath(env);
    let checked = 0;
    try {
      checked = Number(JSON.parse(fs.readFileSync(file, "utf8")).checked_at) * 1000 || 0;
    } catch { /* never looked yet */ }
    if (now - checked >= 0 && now - checked < CHECK_EVERY_MS) return;
    const found = await latestVersion({ fetch: doFetch, timeoutMs: NOTICE_TIMEOUT_MS });
    // Written even when nothing was read: an unreachable network is not asked again for a day.
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ checked_at: Math.floor(now / 1000), latest: found })}\n`);
    if (found && newer(parseVersion(found), parseVersion(VERSION)) > 0) {
      stderr.write(`\ntechnas ${found} is available (you have ${VERSION}).\nUpdate: technas upgrade\n`);
    }
  } catch { /* the notice never breaks a command that worked */ }
}

/**
 * Where this package is installed: in the project of the current folder (its node_modules), or for the
 * whole machine (`npm install -g`).
 */
export async function installedGlobally(cwd = process.cwd()) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  const home = real(fileURLToPath(new URL("../", import.meta.url)));
  for (let at = path.resolve(cwd); ; at = path.dirname(at)) {
    if (real(path.join(at, "node_modules", "technas")) === home || real(at) === home) return false;
    if (path.dirname(at) === at) return true;
  }
}

/**
 * `technas upgrade`: reads the latest version, and installs it with npm when it is newer.
 *
 * @returns {Promise<{ current: string, latest: string | null, update_available: boolean, upgraded: boolean,
 *   global?: boolean, command?: string, failure?: string }>}
 * `onStep(name, "start" | "done" | "fail", details)` is told of the two steps, "latest" and "install", to show progress.
 */
export async function upgrade({ check = false, fetch: doFetch, env = process.env, cwd = process.cwd(), global: isGlobal, onStep } = {}) {
  onStep?.("latest", "start", {});
  const latest = await latestVersion({ fetch: doFetch, timeoutMs: UPGRADE_TIMEOUT_MS });
  onStep?.("latest", latest === null ? "fail" : "done", { latest });
  const result = { current: VERSION, latest, update_available: false, upgraded: false };
  if (latest === null) return result;
  result.update_available = newer(parseVersion(latest), parseVersion(VERSION)) > 0;
  if (!result.update_available || check) return result;
  const { spawn } = await import("node:child_process");
  result.global = isGlobal ?? await installedGlobally(cwd);
  const args = ["install", ...(result.global ? ["-g"] : []), installSpec(latest)];
  result.command = `npm ${args.join(" ")}`;
  onStep?.("install", "start", { latest, command: result.command });
  const npm = env.TECHNAS_NPM || (process.platform === "win32" ? "npm.cmd" : "npm");
  const done = await new Promise((resolve) => {
    let text = "";
    let child;
    try {
      child = spawn(npm, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" && !env.TECHNAS_NPM });
    } catch (error) {
      return resolve({ code: 1, text: String(error?.message ?? error) });
    }
    child.stdout.on("data", (chunk) => { text += chunk; });
    child.stderr.on("data", (chunk) => { text += chunk; });
    child.on("error", (error) => resolve({ code: 1, text: error.code === "ENOENT" ? "npm was not found on this machine" : String(error.message) }));
    child.on("close", (code) => resolve({ code, text }));
    return undefined;
  });
  onStep?.("install", done.code === 0 ? "done" : "fail", { latest });
  if (done.code === 0) result.upgraded = true;
  else result.failure = done.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? "no reason given";
  return result;
}
