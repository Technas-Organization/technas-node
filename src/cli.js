// The `technas` command: host the code of your WhatsApp bot from a terminal.
//
//   technas init my_bot --runtime node       # technas.json and an example bot (never replaces a file)
//   technas deploy my_bot                    # a new version in service
//   technas secrets set my_bot CLE_API       # the value is read on standard input, never an argument
//   technas invoke my_bot --message "42"     # run it once, as WhatsApp would
//   technas logs my_bot -n 20
//   technas rollback my_bot
//
// The secret comes from TECHNAS_SECRET, like the rest of the SDK. --json prints what the API returned,
// for a program. Exit code: 0 when it worked, 1 on an error, 2 on a wrong command line. Neither your
// Technas secret nor the value of a function secret is ever printed.
import { EVENTS, MANIFEST, RUNTIMES, VERSION, TechnasError, createTechnasFunctions, messageEvent } from "./functions.js";

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const FALLBACK = "Désolé, je n'arrive pas à répondre pour le moment. Réessayez dans un instant.";
const TOOL = {
  nom: "etat_commande",
  description: "Donne l'état d'une commande à partir de son numéro.",
  parametres: { type: "object", properties: { numero: { type: "string", description: "Le numéro de la commande" } },
    required: ["numero"] },
};

const BOT_NODE = `// The code of your WhatsApp bot, hosted by Technas. Put it in service: technas deploy
//
// Technas calls handle(event, ctx) for each event named in technas.json.
// ctx.secrets: what \`technas secrets set\` stored. ctx.log(...): what \`technas logs\` shows.

export async function handle(event, ctx) {
  if (event.type === "whatsapp.message") {
    // A person wrote to the bot: answer with 1 to 5 actions.
    const text = (event.text ?? "").trim();
    ctx.log("message", text);
    if (!/^[0-9]+$/.test(text)) {
      return { actions: [{ type: "texte", texte: "Bonjour ! Écrivez votre numéro de commande." }] };
    }
    return { actions: [{ type: "texte", texte: \`Commande \${text} : \${orderState(text)}.\` }] };
  }

  if (event.type === "connector.tool" && event.outil === "etat_commande") {
    // The AI of the flow calls one of the tools declared in technas.json.
    const number = String(event.arguments?.numero ?? "");
    return { contenu: { numero: number, etat: orderState(number) } };
  }

  return { actions: [{ type: "humain", texte: "Je préviens l'équipe." }] };
}

function orderState(number) {
  // Replace with your own logic: a call to your API (declare its host in \`reseau\`), a computation…
  return "en préparation";
}
`;

const BOT_PYTHON = `"""The code of your WhatsApp bot, hosted by Technas. Put it in service: technas deploy

Technas calls handle(event, ctx) for each event named in technas.json.
ctx.secrets: what \`technas secrets set\` stored. ctx.log(...): what \`technas logs\` shows.
"""


def handle(event, ctx):
    if event["type"] == "whatsapp.message":
        # A person wrote to the bot: answer with 1 to 5 actions.
        text = (event.get("text") or "").strip()
        ctx.log("message", text)
        if not text.isdigit():
            return {"actions": [{"type": "texte", "texte": "Bonjour ! Écrivez votre numéro de commande."}]}
        return {"actions": [{"type": "texte", "texte": f"Commande {text} : {order_state(text)}."}]}

    if event["type"] == "connector.tool" and event["outil"] == "etat_commande":
        # The AI of the flow calls one of the tools declared in technas.json.
        number = str(event["arguments"].get("numero", ""))
        return {"contenu": {"numero": number, "etat": order_state(number)}}

    return {"actions": [{"type": "humain", "texte": "Je préviens l'équipe."}]}


def order_state(number):
    # Replace with your own logic: a call to your API (declare its host in \`reseau\`), a computation…
    return "en préparation"
`;

const ENTRIES = { node: ["bot.mjs", BOT_NODE], python: ["bot.py", BOT_PYTHON] };

const HELP = `usage: technas [--json] <command>

Host the code of your WhatsApp bot at Technas. The secret is read from TECHNAS_SECRET.
Pilot: access opens on request.

commands:
  init [directory] [--runtime node|python] [--name NAME]
                                  create technas.json and an example bot (never replaces a file)
  deploy [directory]              put the code of a folder in service, as a new version
  list                            your functions
  versions <name>                 the versions kept for a function
  rollback <name> [version]       put an earlier version back in service (default: the previous one)
  secrets set <name> <KEY>        set a secret: the value is read on standard input, never an argument
  secrets unset <name> <KEY>      remove a secret
  secrets list <name>             the names of the secrets (never their values)
  logs <name> [-n 20]             the last runs of a function
  invoke <name> '<json>'          run a function once with an event, and print its answer
  invoke <name> --message "42"    the same, with a whatsapp.message event
  remove <name>                   delete a function, its versions and its secrets

options:
  --json       print what the API returned, as JSON
  --version    print the version
  -h, --help   print this help
`;

class Usage extends Error {}

// How many arguments each command takes: [least, most].
const ARITY = { init: [0, 1], deploy: [0, 1], list: [0, 0], versions: [1, 1], rollback: [1, 2], logs: [1, 1],
  invoke: [1, 2], remove: [1, 1], "secrets set": [2, 2], "secrets unset": [2, 2], "secrets list": [1, 1] };
const VALUED = { "--runtime": "runtime", "--name": "name", "--message": "message", "-n": "n" };

function parse(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") flags.json = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg === "--version") flags.version = true;
    else if (arg in VALUED) {
      if (i + 1 >= argv.length) throw new Usage(`${arg} needs a value`);
      flags[VALUED[arg]] = argv[++i];
    } else if (/^--?[a-z]/i.test(arg)) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("unknown option. Try: technas --help");
    } else rest.push(arg);
  }
  let command = rest.shift();
  if (command === "secrets") command = rest.length ? `secrets ${rest.shift()}` : "secrets";
  return { flags, command, args: rest };
}

function output(io, asJson) {
  const hidden = [];
  const clean = (text) => hidden.reduce((t, value) => t.split(value).join("***"), text);
  return {
    asJson,
    /** A value given here never leaves, whatever the server answers. */
    hide(value) {
      if (value) hidden.push(value);
      hidden.sort((a, b) => b.length - a.length);
    },
    /** Human lines, or the data as JSON with --json. */
    say(text, data) {
      io.stdout.write(`${clean(asJson ? JSON.stringify(data, null, 2) : text)}\n`);
    },
    fail(code, message, defects = []) {
      const text = asJson ? JSON.stringify({ error: { code, message, defects } }, null, 2)
        : [`error: ${code}: ${message}`, ...defects.map((d) => `- ${d}`)].join("\n");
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
  let name = flags.name ?? path.basename(path.resolve(directory)).toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!NAME_RE.test(name)) {
    if (flags.name !== undefined) throw new Usage("--name is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores");
    name = "my_bot";
  }
  const [entry, code] = ENTRIES[runtime];
  const manifest = { nom: name, runtime, entree: entry, evenements: [...EVENTS], outils: [TOOL], delai_s: 3, memoire_mo: 128,
    reseau: [], repli: FALLBACK };
  fs.mkdirSync(directory, { recursive: true });
  const created = [];
  const kept = [];
  for (const [file, content] of [[MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`], [entry, code]]) {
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
  if (created.length) lines.push(`Next: technas deploy ${directory}`);
  out.say(lines.join("\n"), { directory, name, created, kept });
  return 0;
}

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
    const fn = await functions.deploy(directory);
    out.say(`Deployed ${summary(fn)}\nTry it: technas invoke ${fn.name} --message "42"`, fn);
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
    if ((json === undefined) === (flags.message === undefined)) throw new Usage("give the event as JSON, or --message \"text\" (one of the two)");
    let event;
    if (flags.message !== undefined) event = messageEvent(flags.message);
    else {
      try {
        event = JSON.parse(json);
      } catch {
        throw new Usage("the event is not valid JSON, e.g. '{\"type\": \"whatsapp.message\", \"text\": \"42\"}'");
      }
      if (event === null || typeof event !== "object" || Array.isArray(event)) throw new Usage("the event is a JSON object");
    }
    const run = await functions.invoke(name, event);
    const lines = [`${run.outcome ?? (run.ok ? "ok" : "failed")}  v${run.version}  ${run.ms ?? "-"} ms`, JSON.stringify(run.response, null, 2)];
    if (run.logs) lines.push("logs:", ...run.logs.split(/\r?\n/).filter(Boolean).map((line) => `  ${line}`));
    out.say(lines.join("\n"), run);
    return run.ok ? 0 : 1;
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
      io.stdout.write(HELP);
      return 0;
    }
    if (command === undefined || command === "secrets") throw new Usage("a command is missing. Try: technas --help");
    if (!(command in ARITY)) throw new Usage("unknown command. Try: technas --help");
    const [least, most] = ARITY[command];
    if (args.length < least) throw new Usage(`\`technas ${command}\` needs ${least === 2 ? "a name and a key" : "a name"}. Try: technas --help`);
    if (args.length > most) {
      // Not echoed: it may be the value of a secret typed as an argument by mistake.
      throw new Usage("too many arguments (the value of a secret is never an argument: it is read on standard input)");
    }
    if (command === "init") return await init(flags, args, out);
    const functions = io.functions ?? createTechnasFunctions({ secret: io.env.TECHNAS_SECRET || io.env.TECHNAS_PAY_SECRET || "" });
    return await COMMANDS[command](functions, flags, args, out, io);
  } catch (error) {
    if (error instanceof Usage) {
      out.fail("usage", error.message);
      return 2;
    }
    if (error instanceof TechnasError) {
      let { message } = error;
      if (error.code === "unavailable" && error.status) {
        message = `${message ? `${message} ` : ""}(hosted functions are a pilot: this account may not be in it yet. Ask Technas for access.)`;
      }
      return out.fail(error.code, message, error.defects);
    }
    if (error?.code && typeof error.code === "string" && error.syscall) {
      return out.fail("io", `the file or folder could not be read or written (${error.code})`);
    }
    throw error;
  }
}
