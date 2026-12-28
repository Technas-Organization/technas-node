// One secret for every product: the `secret` given in the code, then TECHNAS_SECRET (and the older
// TECHNAS_PAY_SECRET), then the key kept on this machine by `technas login` (~/.technas/credentials.json).
// The file is read on Node only, and only when no variable is set: a server or a CI never touches it.
export function resolveSecret(secret) {
  if (secret !== undefined) return secret;
  const env = typeof process !== "undefined" && process.env ? process.env : {};
  return env.TECHNAS_SECRET || env.TECHNAS_PAY_SECRET || stored(env);
}

const SECRET_RE = /^tps_(live|test)_[^.\s]+\.[^.\s]+$/;

// Without a static import of node:fs, so that a bundle for a browser or an edge runtime still builds:
// process.getBuiltinModule exists from Node 20.16 / 22.3. On an older Node, the command still reads the
// key (src/login.js), and a script passes it: createTechnas({ secret: Session.current()?.secret }).
function stored(env) {
  try {
    const load = typeof process !== "undefined" && typeof process.getBuiltinModule === "function" ? process.getBuiltinModule : null;
    if (!load) return undefined;
    const fs = load("node:fs"), os = load("node:os"), path = load("node:path");
    const folder = env.TECHNAS_CONFIG_DIR || path.join(env.HOME || env.USERPROFILE || os.homedir(), ".technas");
    const written = JSON.parse(fs.readFileSync(path.join(folder, "credentials.json"), "utf8"));
    return typeof written.secret === "string" && SECRET_RE.test(written.secret) ? written.secret : undefined;
  } catch {
    return undefined;
  }
}
