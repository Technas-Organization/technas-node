// Connect this machine to your Technas app with one line copied from the Console.
//
//   technas login 4821-7391-0264          # the line shown in the Console: Developers › Keys
//   technas deploy my_bot                  # no TECHNAS_SECRET to export
//   technas logout                         # revoke the key of this machine and forget it
//
// The Console shows a code that changes every 30 seconds. It is never your secret: it works once, for
// less than a minute. `login` exchanges it for a NEW key, named after this machine, and keeps it in
// ~/.technas/credentials.json, which only you can read (mode 600). The Python command reads and writes
// the same file: one login serves both.
//
// Every client of the SDK and every command reads the secret in this order:
//   1. the `secret` you pass in your code;
//   2. TECHNAS_SECRET (then TECHNAS_PAY_SECRET): the way of a CI or a server, and it always wins;
//   3. the key kept by `technas login`.
//
//   import { Session } from "technas/login";
//   const session = await Session.open("4821-7391-0264");   // exchange the code, keep the key
//   session.app; session.testMode; session.device;
//   Session.current();                                       // the session kept on this machine, or null
//   await Session.close();                                   // what `technas logout` does
//
// Neither the code nor the key is ever printed, logged or put in an address. Node only (it reads a file).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const SECRET_ENVS = Object.freeze(["TECHNAS_SECRET", "TECHNAS_PAY_SECRET"]);
/** Where `credentials.json` lives when it is not ~/.technas (a container, a test). */
export const CONFIG_DIR_ENV = "TECHNAS_CONFIG_DIR";
/** Twelve digits, shown as 4821-7391-0264. Dashes and spaces are accepted, as pasted. */
export const CODE_DIGITS = 12;
/** Where the secret in use comes from. */
export const SecretSource = Object.freeze({ ENVIRONMENT: "environment", LOGIN: "login", NONE: "none" });

const FILE_NAME = "credentials.json";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const TIMEOUT_MS = 20_000;
const kSecret = Symbol("secret");

/** `technas login` or `technas logout` did not work. `code` says why; the message never holds the code you typed. */
export class LoginError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = "LoginError";
    this.code = code;
    this.status = status;
  }
}

/** The file that keeps the key of this machine: ~/.technas/credentials.json. */
export function credentialsPath(env = process.env) {
  // An environment built by hand (a test, a sandbox) names its own home, or has no login at all:
  // the home of the machine is only read for the real environment.
  const home = env.HOME || env.USERPROFILE || (env === process.env ? os.homedir() : "");
  const folder = env[CONFIG_DIR_ENV] || (home ? path.join(home, ".technas") : "");
  if (!folder) throw new LoginError("no_home", "This environment has no home folder: set TECHNAS_CONFIG_DIR.");
  return path.join(folder, FILE_NAME);
}

/** The twelve digits of what was pasted. Throws LoginError("invalid_code") on anything else. */
export function cleanCode(typed) {
  const digits = String(typed ?? "").replace(/[\s-]/g, "");
  if (!/^[0-9]{12}$/.test(digits)) throw new LoginError("invalid_code", `A login code is ${CODE_DIGITS} digits, like 4821-7391-0264.`);
  return digits;
}

/** The name this machine will carry in the Console. */
export function deviceName() {
  return (os.hostname() || "").split(".")[0].slice(0, 40) || "terminal";
}

/** The connection of this machine to one app, in one mode. The secret never shows when the session is printed. */
export class Session {
  constructor({ app = "", account = "", device = "", keyId = "", openedAt = 0, secret }) {
    const match = SECRET_RE.exec(typeof secret === "string" ? secret : "");
    if (!match) throw new LoginError("invalid_secret", "This is not a Technas key.");
    this.app = String(app);
    this.account = String(account);
    this.device = String(device);
    this.keyId = String(keyId);
    this.openedAt = Number(openedAt) || 0;
    this.testMode = match[1] === "test";
    // Not enumerable: JSON.stringify, console.log and util.inspect never show it.
    Object.defineProperty(this, kSecret, { value: secret, enumerable: false });
    Object.freeze(this);
  }

  /** "test" or "live". */
  get mode() { return this.testMode ? "test" : "live"; }

  /** The key of this machine (tps_test_… or tps_live_…). Never print it. */
  get secret() { return this[kSecret]; }

  /** The session kept by `technas login`, or null (no file, or a file that cannot be read). */
  static current(env = process.env) {
    try {
      const file = credentialsPath(env);
      if (process.platform !== "win32" && (fs.statSync(file).mode & 0o077)) fs.chmodSync(file, 0o600);   // readable by others: close it first
      const written = JSON.parse(fs.readFileSync(file, "utf8"));
      return new Session({ app: written.app, account: written.account, device: written.device, keyId: written.key_id,
        openedAt: written.opened_at, secret: written.secret });
    } catch {
      return null;
    }
  }

  /** Write the file, readable by you alone (600, in a folder at 700), in one move. Returns its path. */
  save(env = process.env) {
    const file = credentialsPath(env);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") { try { fs.chmodSync(path.dirname(file), 0o700); } catch { /* not ours to change */ } }
    const body = `${JSON.stringify({ secret: this.secret, mode: this.mode, app: this.app, account: this.account, device: this.device,
      key_id: this.keyId, opened_at: this.openedAt }, null, 2)}\n`;
    // Created at 600 and moved into place: the key is never on disk under wider rights, even for an instant.
    const temporary = path.join(path.dirname(file), `.credentials-${process.pid}-${Date.now()}.tmp`);
    try {
      fs.writeFileSync(temporary, body, { mode: 0o600, flag: "wx" });
      fs.renameSync(temporary, file);
    } catch (error) {
      try { fs.unlinkSync(temporary); } catch { /* nothing was written */ }
      throw error;
    }
    return file;
  }

  /** Remove the file of this machine. True when there was one. */
  static forget(env = process.env) {
    try {
      fs.unlinkSync(credentialsPath(env));
      return true;
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "no_home") return false;
      throw error;
    }
  }

  /**
   * Exchange the code of the Console for a key of this machine, and keep it (`keep: false`: only return it).
   * The code travels in the body of one POST, never in an address. It works once.
   */
  static async open(code, { device, baseUrl = DEFAULT_BASE_URL, fetch: send, env = process.env, keep = true } = {}) {
    const digits = cleanCode(code);
    const name = String(device || deviceName()).slice(0, 40);
    const answer = await post(baseUrl, "/v1/cli/login", { code: digits, machine: name }, null, send);
    if (typeof answer.secret !== "string" || !SECRET_RE.test(answer.secret)) {
      throw new LoginError("unavailable", "Technas answered without a key. Run the same command with a new code.");
    }
    const session = new Session({ app: answer.app?.name, account: answer.account, device: answer.device || name, keyId: answer.key_id,
      openedAt: Math.floor(Date.now() / 1000), secret: answer.secret });
    if (keep) session.save(env);
    return session;
  }

  /**
   * Revoke the key of this machine at Technas, then forget it here. Null when nobody was logged in.
   * The file is removed even when Technas cannot be reached; the LoginError thrown then says so.
   */
  static async close({ baseUrl = DEFAULT_BASE_URL, fetch: send, env = process.env } = {}) {
    const session = Session.current(env);
    if (!session) return null;
    try {
      await post(baseUrl, "/v1/cli/logout", {}, session.secret, send);
    } catch (error) {
      Session.forget(env);
      if (error instanceof LoginError && error.code === "key_not_found") return session;   // already revoked in the Console
      throw error;
    }
    Session.forget(env);
    return session;
  }
}

async function post(baseUrl, route, body, secret, send = globalThis.fetch) {
  const headers = { "Content-Type": "application/json", "User-Agent": "technas-cli" };
  if (secret) headers.Authorization = `Bearer ${SECRET_RE.exec(secret)?.[2] ?? secret}`;
  let response;
  try {
    response = await send(baseUrl.replace(/\/+$/, "") + route, { method: "POST", headers, body: JSON.stringify(body), redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    // Never the error itself: its text can quote the request.
    throw new LoginError("unreachable", "Technas could not be reached.");
  }
  let answer = {};
  try { answer = await response.json(); } catch { /* not JSON: an error page */ }
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) answer = {};
  if (response.status >= 400) {
    throw new LoginError(typeof answer.code === "string" ? answer.code : "unavailable",
      typeof answer.message === "string" ? answer.message : "Technas refused the request.", response.status);
  }
  return answer;
}

/** SecretSource.ENVIRONMENT, LOGIN or NONE: where the secret would come from. */
export function secretSource(env = process.env) {
  if (SECRET_ENVS.some((name) => env[name])) return SecretSource.ENVIRONMENT;
  return Session.current(env) ? SecretSource.LOGIN : SecretSource.NONE;
}

/** The secret of this process: TECHNAS_SECRET first (a CI, a server), else the key kept by `technas login`. */
export function resolveSecret(env = process.env) {
  for (const name of SECRET_ENVS) if (env[name]) return env[name];
  return Session.current(env)?.secret;
}
