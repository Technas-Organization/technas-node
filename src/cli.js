// The `technas` command: host the code of your WhatsApp bot from a terminal.
//
//   technas guide                            # everything, offline: steps, classes, commands, limits, errors
//   technas init my_bot                      # technas.json and a bot written with objects (never replaces a file)
//   technas run my_bot --message "42"        # play it on this machine: no key, nothing sent
//   technas run my_bot --call-speech "Où est ma commande ?"       # one turn of a voice call
//   technas run my_bot --tool-call rembourser --arg montant=150   # the AI is about to call a tool
//   technas check my_bot                     # everything deploy checks, nothing sent
//   technas deploy my_bot                    # a new version in service
//   technas secrets set my_bot CLE_API       # the value is read on standard input, never an argument
//   technas invoke my_bot --message "42"     # run the hosted version once, as WhatsApp would
//   technas logs my_bot -n 20
//   technas rollback my_bot
//
// The secret comes from TECHNAS_SECRET, like the rest of the SDK. --json prints data, for a program.
// Exit code: 0 when it worked, 1 on an error, 2 on a wrong command line. Neither your Technas secret
// nor the value of a function secret is ever printed.
import { MANIFEST, RUNTIMES, VERSION, TechnasError, afterReplyEvent, beforeReplyEvent, callEndEvent, callSpeechEvent, callStartEvent, check,
  createTechnasFunctions, messageEvent, run, toolCallEvent, toolEvent, unknownEvent } from "./functions.js";
import { GUIDE, commandHelp, guideText, remedy } from "./guide.js";
import { installSpec, notice, upgrade } from "./update.js";

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const ENTRIES = { node: "bot.mjs", python: "bot.py" };
// What `init` writes, by runtime and by model: [template, file created].
const TEMPLATES = {
  node: [["node/bot.mjs", "bot.mjs"]],
  python: [["python/bot.py", "bot.py"]],
  "node more": [["node-more/bot.mjs", "bot.mjs"], ["node-more/bot.test.mjs", "bot.test.mjs"]],
};

const HELP = `usage: technas [--json] <command>

New here? Run: technas guide   (everything, offline; \`technas guide --json\` for a program or a coding agent)

Host the code of your WhatsApp bot at Technas. The secret is read from TECHNAS_SECRET.
Pilot: access opens on request.

on this machine (no secret, nothing sent):
  guide                           the whole guide: steps, classes, commands, limits, errors
  init [directory] [--runtime node|python] [--name NAME] [--more]
                                  create technas.json and a bot (never replaces a file); --more: every case, commented
  run [directory] --message "42"  play the bot once here (also --choice ID, --tool NAME --arg KEY=VALUE)
                                  a voice call: --call-start, --call-speech "TEXT", --call-end [--reason silence]
                                  around the AI: --before-reply "TEXT", --tool-call NAME --arg KEY=VALUE,
                                  --after-reply "ANSWER" [--message "QUESTION"], --unknown "TEXT" [--reason off]
  check [directory]               everything deploy checks, without sending
  upgrade [--check]               install the latest version of technas (--check: only say whether one exists)

at Technas:
  deploy [directory]              put the code of a folder in service, as a new version
  list                            your functions
  versions <name>                 the versions kept for a function
  rollback <name> [version]       put an earlier version back in service (default: the previous one)
  secrets set <name> <KEY>        set a secret: the value is read on standard input, never an argument
  secrets unset <name> <KEY>      remove a secret
  secrets list <name>             the names of the secrets (never their values)
  logs <name> [-n 20]             the last runs of a function
  invoke <name> --message "42"    run the hosted function once (also --choice ID, --tool NAME --arg KEY=VALUE, or '<json>',
                                  and the same --call-* and AI options as run)
  remove <name>                   delete a function, its versions and its secrets

options:
  --json       print data as JSON (errors too)
  --version    print the version
  -h, --help   print this help; after a command, its options and examples: technas run --help
`;

class Usage extends Error {}

// How many arguments each command takes: [least, most].
const ARITY = { upgrade: [0, 0], guide: [0, 0], init: [0, 1], run: [0, 1], check: [0, 1], deploy: [0, 1], list: [0, 0], versions: [1, 1], rollback: [1, 2],
  logs: [1, 1], invoke: [1, 2], remove: [1, 1], "secrets set": [2, 2], "secrets unset": [2, 2], "secrets list": [1, 1] };
// Commands that work on this machine, without a secret.
const LOCAL = new Set(["guide", "init", "run", "check", "upgrade"]);
const VALUED = { "--runtime": "runtime", "--name": "name", "--message": "message", "-n": "n", "--tool": "tool", "--choice": "choice",
  "--state": "state", "--sender": "from", "--from": "from", "--sender-name": "senderName", "--call-speech": "callSpeech", "--reason": "reason",
  "--before-reply": "beforeReply", "--tool-call": "toolCall", "--after-reply": "afterReply", "--unknown": "unknown" };
const REPEATED = { "--arg": "args", "--secret": "secrets" };
const SWITCHES = { "--json": "json", "--help": "help", "-h": "help", "--version": "version", "--more": "more", "--no-cache": "noCache", "--no-key": "noKey", "--check": "check",
  "--call-start": "callStart", "--call-end": "callEnd" };

function parse(argv) {
  const flags = { args: [], secrets: [] };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg in SWITCHES) flags[SWITCHES[arg]] = true;
    else if (arg in VALUED || arg in REPEATED) {
      if (i + 1 >= argv.length) throw new Usage(`${arg} needs a value`);
      if (arg in VALUED) flags[VALUED[arg]] = argv[++i];
      else flags[REPEATED[arg]].push(argv[++i]);
    } else if (/^--?[a-z]/i.test(arg)) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("unknown option. Try: technas --help");
    } else rest.push(arg);
  }
  let command = rest.shift();
  if (command === "secrets") command = rest.length ? `secrets ${rest.shift()}` : "secrets";
  return { flags, command, args: rest };
}

// KEY=VALUE pairs, as an object. The value is everything after the first "=".
function pairs(list, option) {
  const found = {};
  for (const item of list) {
    const at = item.indexOf("=");
    // Not echoed: with --secret, the item holds a value.
    if (at < 1) throw new Usage(`${option} is written key=value, e.g. ${option} ${option === "--secret" ? "CLE_API=test" : "numero=42"}`);
    found[item.slice(0, at)] = item.slice(at + 1);
  }
  return found;
}

const CALL_REASONS = ["hangup", "silence", "bot", "handoff", "limit", "error"];
const UNKNOWN_REASONS = ["unknown", "unavailable", "no_credits", "off"];
// An argument of --tool-call, as the AI would send it: a number, true, false or null is read as such, the rest is text.
const typed = (value) => (/^(-?(0|[1-9]\d*)(\.\d+)?|true|false|null)$/.test(value) ? JSON.parse(value) : value);

// The event the options describe: a message, a choice, a tool call, a call, a step around the AI, or the raw JSON.
function eventOf(flags, json, command) {
  // With --after-reply and --tool-call, --message is the question of the person, not an event of its own.
  const question = flags.afterReply !== undefined || flags.toolCall !== undefined;
  const kinds = { message: !question && (flags.message !== undefined || flags.choice !== undefined), tool: flags.tool !== undefined, json: json !== undefined,
    callStart: Boolean(flags.callStart), callSpeech: flags.callSpeech !== undefined, callEnd: Boolean(flags.callEnd), beforeReply: flags.beforeReply !== undefined,
    toolCall: flags.toolCall !== undefined, afterReply: flags.afterReply !== undefined, unknown: flags.unknown !== undefined };
  const given = Object.keys(kinds).filter((kind) => kinds[kind]);
  if (given.length !== 1) {
    throw new Usage(`give one event: --message "text", --choice ID, --tool NAME [--arg KEY=VALUE], --call-start, --call-speech "text", --call-end, `
      + `--before-reply "text", --tool-call NAME [--arg KEY=VALUE], --after-reply "answer", --unknown "text"${command === "invoke" ? ", or the event as JSON" : ""}. `
      + `Try: technas ${command} --help`);
  }
  const [kind] = given;
  if (question && flags.choice !== undefined) throw new Usage("--choice goes with --message: a choice is a written message");
  if (flags.args.length && kind !== "tool" && kind !== "toolCall") throw new Usage("--arg goes with --tool NAME or --tool-call NAME");
  if (flags.reason !== undefined) {
    const reasons = kind === "callEnd" ? CALL_REASONS : kind === "unknown" ? UNKNOWN_REASONS : null;
    if (!reasons) throw new Usage("--reason goes with --call-end (why the call ended) or --unknown (why the AI did not answer)");
    if (!reasons.includes(flags.reason)) throw new Usage(`--reason is one of ${reasons.join(", ")} with ${kind === "callEnd" ? "--call-end" : "--unknown"}`);
  }
  let state;
  if (flags.state !== undefined) {
    if (kind === "tool") throw new Usage("--state does not go with --tool: a tool has no conversation memory");
    try {
      state = JSON.parse(flags.state);
    } catch { /* said below */ }
    if (state === null || typeof state !== "object" || Array.isArray(state)) throw new Usage("--state is a JSON object, e.g. --state '{\"step\": \"waiting_number\"}' ('{}' forgets the memory)");
  }
  const from = flags.from === undefined ? {} : { from: flags.from };
  if (flags.from !== undefined && !/^[0-9]{6,15}$/.test(flags.from)) throw new Usage("--sender is a number with its country code, digits only, e.g. 22890000000");
  const who = { ...from, state };
  if (kind === "tool") return toolEvent(flags.tool, pairs(flags.args, "--arg"), from);
  if (kind === "message") {
    return messageEvent(flags.message ?? "", { ...from, ...(flags.senderName === undefined ? {} : { name: flags.senderName }), choice: flags.choice, state });
  }
  if (kind === "callStart") return callStartEvent(who);
  if (kind === "callSpeech") return callSpeechEvent(flags.callSpeech, who);
  if (kind === "callEnd") return callEndEvent({ ...who, reason: flags.reason });
  if (kind === "beforeReply") return beforeReplyEvent(flags.beforeReply, who);
  if (kind === "toolCall") {
    const args = pairs(flags.args, "--arg");
    return toolCallEvent(flags.toolCall, Object.fromEntries(Object.entries(args).map(([key, value]) => [key, typed(value)])), { ...who, text: flags.message });
  }
  if (kind === "afterReply") return afterReplyEvent(flags.afterReply, { ...who, question: flags.message });
  if (kind === "unknown") return unknownEvent(flags.unknown, { ...who, reason: flags.reason });
  let event;
  try {
    event = JSON.parse(json);
  } catch {
    throw new Usage("the event is not valid JSON. Simpler: --message \"42\", or --tool NAME --arg KEY=VALUE");
  }
  if (event === null || typeof event !== "object" || Array.isArray(event)) throw new Usage("the event is a JSON object");
  return event;
}

function output(io, asJson) {
  const hidden = [];
  const clean = (text) => hidden.reduce((t, value) => t.split(value).join("***"), text);
  return {
    asJson,
    /** A value given here never leaves, whatever the server answers. */
    hide(value) {
      // Shorter than 4 characters, it is no secret, and hiding it would eat the output.
      if (typeof value === "string" && value.length >= 4) hidden.push(value);
      hidden.sort((a, b) => b.length - a.length);
    },
    /** Human lines, or the data as JSON with --json. */
    say(text, data) {
      io.stdout.write(`${clean(asJson ? JSON.stringify(data, null, 2) : text)}\n`);
    },
    /** What is wrong (the code, the message, one defect per line), then what to do. */
    fail(code, message, defects = [], fix = null) {
      const text = asJson ? JSON.stringify({ error: { code, message, defects, fix } }, null, 2)
        : [`error: ${code}: ${message}`, ...defects.map((d) => `- ${d}`), ...(fix ? [`fix: ${fix}`] : [])].join("\n");
      io.stderr.write(`${clean(text)}\n`);
      return 1;
    },
  };
}

const when = (epoch) => (typeof epoch === "number" ? `${new Date(epoch * 1000).toISOString().slice(0, 19).replace("T", " ")}Z` : "-");

function summary(fn) {
  const parts = [fn.version == null ? "no version" : `v${fn.version}`, fn.runtime ?? "-"];
  if (fn.events.length) parts.push(`events: ${fn.events.join(", ")}`);
  if (fn.tools.length) parts.push(`tools: ${fn.tools.join(", ")}`);
  return `${fn.name}  ${parts.join("  ")}`;
}

async function init(flags, [directory = "."], out) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const runtime = flags.runtime ?? "node";
  if (!RUNTIMES.includes(runtime)) throw new Usage("--runtime is node or python");
  if (flags.more && runtime !== "node") {
    throw new Usage("--more with --runtime python is written by the python command: pip install \"technas>=0.6.0\", then technas init --more");
  }
  let name = flags.name ?? path.basename(path.resolve(directory)).toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!NAME_RE.test(name)) {
    if (flags.name !== undefined) throw new Usage("--name is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores");
    name = "my_bot";
  }
  const read = (template) => fs.readFileSync(new URL(`./templates/${template}`, import.meta.url), "utf8").replaceAll("__NAME__", name);
  // The manifest holds only what the code cannot say: everything else is read from the Bot object.
  const files = [[MANIFEST, `${JSON.stringify({ runtime, entree: ENTRIES[runtime] }, null, 2)}\n`],
    ...TEMPLATES[flags.more ? `${runtime} more` : runtime].map(([template, file]) => [file, read(template)])];
  // Where the packages of the bot are listed: deploy installs its `dependencies` in the archive.
  if (flags.more) files.push(["package.json", `${JSON.stringify({ name, private: true, type: "module", scripts: { test: "node --test" }, dependencies: {} }, null, 2)}\n`]);
  fs.mkdirSync(directory, { recursive: true });
  const created = [];
  const kept = [];
  for (const [file, content] of files) {
    try {
      // "wx": the file is created only if it does not exist. An existing file is never replaced.
      fs.writeFileSync(path.join(directory, file), content, { flag: "wx" });
      created.push(file);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      kept.push(file);
    }
  }
  const lines = [...created.map((f) => `created ${path.join(directory, f)}`),
    ...kept.map((f) => `kept ${path.join(directory, f)} (already there)`)];
  if (created.length) {
    if (runtime === "python") lines.push("First: pip install technas   (the python package: the bot imports technas.bot)");
    lines.push(`Try it here: technas run ${directory} --message "42"`, `Check it:    technas check ${directory}`,
      `Deploy it:   technas deploy ${directory}`, ...(flags.more ? ["Its tests:   node --test   (in the folder, with technas installed in the project)"] : []),
      "Everything:  technas guide");
  }
  out.say(lines.join("\n"), { directory, name, runtime, entry: ENTRIES[runtime], created, kept });
  return 0;
}

function showRun(result, where, out, more = []) {
  const lines = [`${result.outcome ?? (result.ok ? "ok" : "failed")}  ${where}  ${result.ms ?? "-"} ms`];
  if (result.response != null) lines.push(JSON.stringify(result.response, null, 2));
  if (result.logs) lines.push("logs:", ...result.logs.split(/\r?\n/).filter(Boolean).map((line) => `  ${line}`));
  out.say([...lines, ...more].join("\n"), result);
  return result.ok ? 0 : 1;
}

const size = (bytes) => (bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

// The commands that need neither a secret nor Technas.
const LOCAL_COMMANDS = {
  async guide(flags, args, out) {
    out.say(guideText(), GUIDE);
    return 0;
  },
  init,
  async run(flags, [directory = "."], out, io) {
    const event = eventOf(flags, undefined, "run");
    const secrets = pairs(flags.secrets, "--secret");
    for (const value of Object.values(secrets)) out.hide(value);
    // A bot built with { sdk: true } connects ctx.technas with the secret of this machine.
    const result = await run(directory, event, { secrets, key: io.env.TECHNAS_SECRET || io.env.TECHNAS_PAY_SECRET || undefined });
    const more = [];
    if (result.ok && event.type !== "connector.tool" && result.response && "etat" in result.response) {
      const path = await import("node:path");
      more.push(result.response.etat && Object.keys(result.response.etat).length
        ? `memory kept in ${path.join(directory, ".technas", "state.json")} for the next run (start over: --state '{}')` : "memory of the conversation: forgotten");
    }
    if (!result.ok && !out.asJson) more.push("fix: read the last line above, correct the code, run the same command again.");
    return showRun(result, "local", out, more);
  },
  async upgrade(flags, args, out, io) {
    const result = await upgrade({ check: Boolean(flags.check), fetch: io.fetch, env: io.env, cwd: io.cwd, global: io.global });
    if (result.latest === null) {
      return out.fail("unavailable", "The latest version could not be read from GitHub.", [],
        "Check your connection and run the same command again. By hand: npm install github:Technas-Organization/technas-node#vX.Y.Z.");
    }
    if (!result.update_available) {
      out.say(`technas ${VERSION} is up to date.`, result);
      return 0;
    }
    if (flags.check) {
      out.say(`technas ${result.latest} is available (you have ${VERSION}).\nUpdate: technas upgrade`, result);
      return 0;
    }
    if (!result.upgraded) {
      return out.fail("upgrade_failed", `npm could not install technas ${result.latest}: ${result.failure}`, [],
        `Run it yourself to see everything: npm install ${result.global ? "-g " : ""}${installSpec(result.latest)}`);
    }
    out.say(`technas ${result.latest} is installed (you had ${VERSION}), ${result.global ? "for the whole machine (npm -g)" : "in this project"}.`, result);
    return 0;
  },
  async check(flags, [directory = "."], out) {
    const found = await check(directory, { cache: !flags.noCache });
    const { manifest } = found;
    const tools = (manifest.outils ?? []).map((tool) => `${tool.nom}(${Object.keys(tool.parametres?.properties ?? {}).join(", ")})`);
    const calls = (manifest.evenements ?? []).filter((e) => e.startsWith("call."));
    const hooks = (manifest.evenements ?? []).filter((e) => e.startsWith("ai."));
    const rows = [["runtime", `${manifest.runtime} (${manifest.entree})${found.bot ? "" : ", a bare handle(event, ctx)"}`],
      ["events", (manifest.evenements ?? ["whatsapp.message"]).join(", ")],
      ["tools", tools.join(", ") || "none"],
      ["timeout", `${manifest.delai_s ?? 3} s`],
      ["network", (manifest.reseau ?? []).join(", ") || "no host named"],
      ["clock", `${manifest.fuseau ?? "the time zone of each number"}, language ${manifest.langue ?? "not set"}`],
      ["fallback", manifest.repli ?? "the default sentence of Technas"],
      ...(calls.length ? [["calls", `${calls.includes("call.start") ? "your greeting" : "the greeting of Technas"}, then your code answers each turn `
        + "(voice calls are opened account by account by Technas)"]] : []),
      ...(hooks.length ? [["ai", `your code steps in: ${hooks.map((e) => e.slice(3)).join(", ")}`]] : []),
      ...(manifest.consignes ? [["ai rules", `${manifest.consignes.length} characters of instructions, added after those of Technas`]] : []),
      ["sdk", found.sdk ? "the whole SDK is packed; deploy stores TECHNAS_SECRET for ctx.technas" : "technas/bot only (new Bot(name, { sdk: true }) adds ctx.technas)"],
      ["archive", `${found.files.length} files, ${size(found.bytes)} of ${size(10 * 1024 * 1024)}`]];
    out.say([`${manifest.nom} is ready to deploy. Nothing was sent.`, ...rows.map(([name, value]) => `  ${name.padEnd(9)} ${value}`),
      `Next: technas deploy ${directory}`].join("\n"),
    { ok: true, manifest, archive: { bytes: found.bytes, files: found.files.length }, bot: found.bot, sdk: found.sdk, files: found.files,
      bytes: found.bytes, unpackedBytes: found.unpackedBytes, warnings: [] });
    return 0;
  },
};

async function readAll(stdin) {
  let text = "";
  stdin.setEncoding?.("utf8");
  for await (const chunk of stdin) text += chunk;
  // One trailing line break is the terminal's, not the secret's.
  return text.replace(/\r?\n$/, "");
}

/** Asks on the terminal without showing what is typed. */
function askHidden(prompt, io) {
  return new Promise((resolve, reject) => {
    const { stdin } = io;
    let value = "";
    const done = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      io.stderr.write("\n");
    };
    function onData(chunk) {
      for (const ch of String(chunk)) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          done();
          return resolve(value);
        }
        if (ch === "\u0003") {
          done();
          return reject(new Usage("cancelled"));
        }
        value = ch === "\u007f" || ch === "\b" ? value.slice(0, -1) : value + ch;
      }
      return undefined;
    }
    io.stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

const COMMANDS = {
  async deploy(functions, flags, [directory = "."], out) {
    const fn = await functions.deploy(directory, { cache: !flags.noCache, key: !flags.noKey });
    out.say([`Deployed ${summary(fn)}`,
      ...(fn.keyStored ? ["TECHNAS_SECRET stored as a secret of this bot, so ctx.technas works"] : []),
      ...(fn.keyStored === false && !fn.secrets.includes("TECHNAS_SECRET")
        ? [`TECHNAS_SECRET is not a secret of this bot yet, and ctx.technas needs it: technas secrets set ${fn.name} TECHNAS_SECRET`] : []),
      `Try it: technas invoke ${fn.name} --message "42"`].join("\n"), fn);
    return 0;
  },
  async list(functions, flags, args, out) {
    const found = await functions.list();
    out.say(found.map(summary).join("\n") || "No function yet. Start with: technas init", found);
    return 0;
  },
  async versions(functions, flags, [name], out) {
    const fn = await functions.get(name);
    const lines = fn.versions.map((v) => `v${v.version}  ${when(v.createdAt)}  ${(v.digest ?? "-").slice(0, 12)}${v.active ? "  in service" : ""}`);
    out.say(lines.join("\n") || `${fn.name} has no version`, fn.versions);
    return 0;
  },
  async rollback(functions, flags, [name, version], out) {
    if (version !== undefined && !/^[0-9]+$/.test(version)) throw new Usage("version is a whole number, as listed by `technas versions`");
    const fn = await functions.rollback(name, version === undefined ? undefined : Number(version));
    out.say(`${fn.name} is back on v${fn.version}`, fn);
    return 0;
  },
  async remove(functions, flags, [name], out) {
    const done = await functions.remove(name);
    out.say(`Removed ${name}`, done);
    return 0;
  },
  async "secrets list"(functions, flags, [name], out) {
    const { secrets } = await functions.get(name);
    out.say(secrets.join("\n") || `${name} has no secret`, { secrets });
    return 0;
  },
  async "secrets set"(functions, flags, [name, key], out, io) {
    const value = io.stdin.isTTY ? await (io.ask ?? askHidden)(`Value of ${key} (hidden): `, io) : await readAll(io.stdin);
    if (!value) throw new Usage("no value received: pipe it on standard input, e.g. `technas secrets set NAME KEY < key.txt`");
    out.hide(value);
    const secrets = await functions.secrets.put(name, { [key]: value });
    out.say(`${key} set on ${name}. Secrets: ${secrets.join(", ") || "none"}`, { secrets });
    return 0;
  },
  async "secrets unset"(functions, flags, [name, key], out) {
    const secrets = await functions.secrets.put(name, { [key]: null });
    out.say(`${key} unset on ${name}. Secrets: ${secrets.join(", ") || "none"}`, { secrets });
    return 0;
  },
  async logs(functions, flags, [name], out) {
    if (flags.n !== undefined && !/^[0-9]+$/.test(flags.n)) throw new Usage("-n is a whole number");
    const logs = await functions.logs(name, { limit: flags.n === undefined ? 20 : Number(flags.n) });
    const blocks = logs.map((l) => [`${when(l.at)}  v${l.version}  ${l.event ?? "-"}  ${l.outcome ?? "-"}  ${l.ms ?? "-"} ms`,
      ...l.lines.split(/\r?\n/).filter(Boolean).map((line) => `  ${line}`)].join("\n"));
    out.say(blocks.join("\n") || `${name} has not run yet`, logs);
    return 0;
  },
  async invoke(functions, flags, [name, json], out) {
    const result = await functions.invoke(name, eventOf(flags, json, "invoke"));
    return showRun(result, `v${result.version}`, out);
  },
};

/**
 * Runs the command and returns its exit code.
 *
 * @param {string[]} argv
 * @param {{ stdin?: any, stdout?: any, stderr?: any, env?: Record<string, string | undefined>, functions?: any, ask?: Function }} [io] for tests
 */
export async function main(argv, io = {}) {
  io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env: process.env, ...io };
  const code = await command(argv, io);
  // After the command, never before: say when a newer version exists (at most one look a day).
  const named = argv.filter((a) => !a.startsWith("-"));
  await notice(named[0] === "secrets" ? "secrets" : named[0], { json: argv.includes("--json"), stderr: io.stderr, env: io.env, fetch: io.fetch });
  return code;
}

async function command(argv, io) {
  const out = output(io, argv.includes("--json"));
  out.hide(io.env.TECHNAS_SECRET);
  out.hide(io.env.TECHNAS_PAY_SECRET);
  try {
    const { flags, command, args } = parse(argv);
    if (flags.version) {
      io.stdout.write(`technas ${VERSION}\n`);
      return 0;
    }
    if (flags.help) {
      io.stdout.write(commandHelp(command) ?? HELP);
      return 0;
    }
    if (command === "mcp") {
      return out.fail("not_in_node", "`technas mcp` (a server for coding agents) is in the python command: pip install \"technas>=0.6.0\", "
        + "then `technas mcp`. Here, `technas guide --json` gives an agent the same knowledge as data.");
    }
    if (command === undefined || command === "secrets") throw new Usage("a command is missing. Try: technas --help (or: technas guide)");
    if (!(command in ARITY)) throw new Usage("unknown command. Try: technas --help");
    const [least, most] = ARITY[command];
    if (args.length < least) throw new Usage(`\`technas ${command}\` needs ${least === 2 ? "a name and a key" : "a name"}. Try: technas ${command} --help`);
    if (args.length > most) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("too many arguments (the value of a secret is never an argument: it is read on standard input)");
    }
    if (LOCAL.has(command)) return await LOCAL_COMMANDS[command](flags, args, out, io);
    const functions = io.functions ?? createTechnasFunctions({ secret: io.env.TECHNAS_SECRET || io.env.TECHNAS_PAY_SECRET || "" });
    return await COMMANDS[command](functions, flags, args, out, io);
  } catch (error) {
    if (error instanceof Usage) {
      const named = argv.find((a) => !a.startsWith("-"));
      const known = GUIDE.commands.some((c) => c.name === named || c.name.startsWith(`${named} `)) ? named : null;
      out.fail("usage", error.message, [], known ? `See the examples: technas ${known} --help.` : "See: technas --help, or technas guide.");
      return 2;
    }
    if (error instanceof TechnasError) return out.fail(error.code, error.message, error.defects, remedy(error.code, error.status));
    if (error?.code && typeof error.code === "string" && error.syscall) {
      return out.fail("io", `the file or folder could not be read or written (${error.code})`, [], remedy("io"));
    }
    throw error;
  }
}
