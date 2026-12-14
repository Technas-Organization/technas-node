// The guide of hosted bots, as data: `technas guide` prints it, `technas guide --json` gives it to a
// program or a coding agent, and each `technas <command> --help` is cut from it. Offline: no call.
import { VERSION } from "./functions.js";

const NAME = "a lowercase letter, then 1 to 31 lowercase letters, digits or underscores";

export const GUIDE = Object.freeze({
  package: "technas (node)",
  version: VERSION,
  summary: "Host the code of your WhatsApp bot at Technas: you write a Bot object, Technas runs it on each message. "
    + "No server to keep up, no webhook to receive. Pilot: access opens on request.",

  steps: [
    { title: "Create the folder", commands: ["technas init my_bot", "technas init my_bot --more"],
      text: "Writes technas.json ({ \"runtime\": \"node\", \"entree\": \"bot.mjs\" }) and bot.mjs. Never replaces a file. "
        + "--more writes a complete, commented bot that shows every case, and its tests (bot.test.mjs)." },
    { title: "Write the bot", commands: [],
      text: "In bot.mjs: `import { Bot, Reply, t } from \"technas/bot\"`, then bot.onMessage(...), bot.onChoice(...), bot.tool(...). "
        + "The file ends with `export const handle = bot.handle;`. Name, tools, timeout, time zone: all read from the Bot object, none written by hand." },
    { title: "Try it on this machine", commands: ["technas run my_bot --message \"42\"", "technas run my_bot --tool etat_commande --arg numero=42", "technas check my_bot"],
      text: "No key, no deploy, nothing sent. `run` keeps the memory of the conversation between two runs in .technas/state.json. "
        + "`check` does everything `deploy` does except sending." },
    { title: "Put it in service", commands: ["export TECHNAS_SECRET=tps_test_...", "technas deploy my_bot"],
      text: "Reads the manifest from the Bot object, installs the dependencies of package.json in the archive, checks the limits, sends. A new version each time." },
    { title: "Set the secrets the code reads", commands: ["technas secrets set my_bot CLE_API < key.txt"],
      text: "The value is read on standard input, or asked without echo on a terminal. Never an argument. The code reads it with ctx.secret(\"CLE_API\")." },
    { title: "Try the hosted version", commands: ["technas invoke my_bot --message \"42\"", "technas invoke my_bot --tool etat_commande --arg numero=42"],
      text: "Runs it once at Technas, as WhatsApp would, and prints its answer and its journal. Sends nothing to anyone." },
    { title: "Put it in a flow", commands: [],
      text: "In a step that waits for free text: `replyWithFunction(bot)` (your code answers, no model, no AI credit) or "
        + "`aiWithFunctions(bot)` (the AI answers and calls your tools), from \"technas/whatsapp\". Then flows.validate and flows.put." },
    { title: "Watch it, and go back", commands: ["technas logs my_bot -n 20", "technas versions my_bot", "technas rollback my_bot"],
      text: "`logs` shows each run: outcome, duration, what ctx.log wrote. `rollback` puts the previous version back in service." },
  ],

  commands: [
    { name: "guide", usage: "technas guide [--json]", network: false,
      summary: "Print this guide, offline: every step, class, command, limit and error. --json gives it as data.",
      options: [{ flag: "--json", description: "the guide as JSON, for a program or a coding agent" }],
      examples: ["technas guide", "technas guide --json"] },
    { name: "init", usage: "technas init [directory] [--runtime node|python] [--name NAME] [--more]", network: false,
      summary: "Create technas.json and a bot that answers a message and offers one tool. Never replaces a file.",
      options: [
        { flag: "--runtime node|python", description: "the language of the bot (default: node)" },
        { flag: "--name NAME", description: `the name of the bot (default: the folder's): ${NAME}` },
        { flag: "--more", description: "a complete commented bot instead: several messages, link, choices, memory, hand-over, typed tools, secret, outbound call, caught error, local time, and its tests" },
      ],
      examples: ["technas init suivi_commande", "technas init suivi_commande --more", "technas init . --name suivi_commande --runtime python"] },
    { name: "run", usage: "technas run [directory] (--message TEXT | --choice ID | --tool NAME [--arg KEY=VALUE]...) [--secret KEY=VALUE]... [--state JSON] [--from NUMBER]",
      network: false,
      summary: "Play the bot of a folder once on this machine: no key, no deploy, nothing sent. Uses the packages of this machine.",
      options: [
        { flag: "--message TEXT", description: "what the person writes" },
        { flag: "--choice ID", description: "the choice the person picks (the id given to Reply.choices); with or without --message" },
        { flag: "--tool NAME", description: "call this tool as the AI would" },
        { flag: "--arg KEY=VALUE", description: "one argument of the tool; repeat it. A number or true/false is read as the parameter's type" },
        { flag: "--secret KEY=VALUE", description: "a secret for this run only; repeat it. Its value is never printed" },
        { flag: "--state JSON", description: "start from this memory instead of the one kept in .technas/state.json ('{}' forgets it)" },
        { flag: "--from NUMBER", description: "the number of the person (default 22890000000): each number has its own memory" },
      ],
      examples: ["technas run my_bot --message \"42\"", "technas run my_bot --choice oui", "technas run my_bot --tool etat_commande --arg numero=42",
        "technas run my_bot --message \"42\" --secret CLE_API=test --json"] },
    { name: "check", usage: "technas check [directory] [--no-cache]", network: false,
      summary: "Load the bot, build the archive and check every limit, as deploy does. Sends nothing. Exit 0 when deploy would accept it, 1 otherwise.",
      options: [{ flag: "--no-cache", description: "install the dependencies of package.json again instead of reusing .technas/deps" }],
      examples: ["technas check my_bot", "technas check my_bot --json"] },
    { name: "deploy", usage: "technas deploy [directory] [--no-cache]", network: true,
      summary: "Put the code of a folder in service, as a new version. Checks everything first: a wrong folder sends nothing. "
        + "For a bot built with { sdk: true }, also stores TECHNAS_SECRET as a secret of the bot, so that ctx.technas works; its value is never printed.",
      options: [{ flag: "--no-cache", description: "install the dependencies of package.json again instead of reusing .technas/deps" },
        { flag: "--no-key", description: "do not store TECHNAS_SECRET as a secret of the bot (set it yourself: technas secrets set <name> TECHNAS_SECRET)" }],
      examples: ["technas deploy my_bot", "technas deploy my_bot --json"] },
    { name: "list", usage: "technas list", network: true, summary: "Your functions (5 at most per account).", options: [], examples: ["technas list"] },
    { name: "versions", usage: "technas versions <name>", network: true, summary: "The versions kept for a function (10 at most), and the one in service.",
      options: [], examples: ["technas versions my_bot"] },
    { name: "rollback", usage: "technas rollback <name> [version]", network: true,
      summary: "Put an earlier version back in service. Without a version: the previous one.", options: [],
      examples: ["technas rollback my_bot", "technas rollback my_bot 2"] },
    { name: "secrets set", usage: "technas secrets set <name> <KEY>", network: true,
      summary: "Set a secret. The value is read on standard input, or asked without echo on a terminal. Never an argument.", options: [],
      examples: ["technas secrets set my_bot CLE_API < key.txt", "printf %s \"$CLE_API\" | technas secrets set my_bot CLE_API"] },
    { name: "secrets unset", usage: "technas secrets unset <name> <KEY>", network: true, summary: "Remove a secret.", options: [],
      examples: ["technas secrets unset my_bot CLE_API"] },
    { name: "secrets list", usage: "technas secrets list <name>", network: true, summary: "The names of the secrets set. Values never come back.", options: [],
      examples: ["technas secrets list my_bot"] },
    { name: "logs", usage: "technas logs <name> [-n 20]", network: true, summary: "The last runs: outcome, duration, what ctx.log wrote.",
      options: [{ flag: "-n COUNT", description: "how many runs (default 20)" }], examples: ["technas logs my_bot", "technas logs my_bot -n 5 --json"] },
    { name: "invoke", usage: "technas invoke <name> (--message TEXT | --choice ID | --tool NAME [--arg KEY=VALUE]... | '<json>') [--state JSON] [--from NUMBER]",
      network: true,
      summary: "Run the hosted function once with this event, and print its answer and its journal. Sends nothing to anyone. Exit 1 when the code failed.",
      options: [
        { flag: "--message TEXT", description: "a message from a person" },
        { flag: "--choice ID", description: "the choice the person picks; with or without --message" },
        { flag: "--tool NAME", description: "call this tool as the AI would" },
        { flag: "--arg KEY=VALUE", description: "one argument of the tool; repeat it" },
        { flag: "--state JSON", description: "the memory of the conversation for this try" },
        { flag: "--from NUMBER", description: "the number of the person (default 22890000000)" },
        { flag: "'<json>'", description: "the raw event, for a case the options do not cover" },
      ],
      examples: ["technas invoke my_bot --message \"42\"", "technas invoke my_bot --choice oui", "technas invoke my_bot --tool etat_commande --arg numero=42"] },
    { name: "remove", usage: "technas remove <name>", network: true, summary: "Delete a function, its versions and its secrets. A flow that still names it sends its fallback.",
      options: [], examples: ["technas remove my_bot"] },
  ],

  globalOptions: [
    { flag: "--json", description: "print data as JSON, errors included: { \"error\": { \"code\", \"message\", \"defects\" } }" },
    { flag: "-h, --help", description: "the help of the command, with examples" },
    { flag: "--version", description: "the version of the package" },
  ],
  exitCodes: [{ code: 0, meaning: "it worked" }, { code: 1, meaning: "an error: read `error: <code>: <message>`, then one defect per line" },
    { code: 2, meaning: "a wrong command line" }],

  classes: [
    { name: "Bot", import: "technas/bot", summary: "The bot. Everything deploy needs is read from it.",
      members: [
        { signature: "new Bot(name, { fallback, timeout = 3, timezone = \"Africa/Lome\", language = \"fr\", network = [], sdk = false })",
          description: `name: ${NAME}. fallback: what the person receives when the code crashes or is too slow (300 characters at most). `
            + "timeout: seconds, 1 to 30, and 6 at most when the bot has tools. timezone: IANA, read by ctx.now(). language: \"fr\" or \"fr-FR\". network: the hosts the code calls. "
            + "sdk: true makes the whole Technas SDK travel with the code, for ctx.technas." },
        { signature: "bot.onMessage((message, ctx) => Reply | string)", description: "What the bot does when a person writes. One per bot. May be async." },
        { signature: "bot.onChoice(id, (message, ctx) => Reply | string)", description: "What the bot does when the person picks this choice. Without it, onMessage receives the message with message.choice." },
        { signature: "bot.tool(name, { description, params }, (args, ctx) => result)",
          description: "A tool the AI of a flow may call. description: 10 to 600 characters. params: { key: t.string(\"...\") }. The handler returns a text, an object, a list or a ToolResult. 8 tools at most." },
        { signature: "bot.handle", description: "The function Technas calls. Already bound: `export const handle = bot.handle;`." },
        { signature: "bot.manifest()", description: "What deploy sends with the code. You never write it." },
        { signature: "await bot.testMessage(text, { state, choice, sender, name, secrets, now, technas })",
          description: "Plays a message on this machine. Gives { reply, state }: pass state back to play the next turn. technas: a fake client for ctx.technas, so that nothing is called." },
        { signature: "await bot.testTool(name, args, { secrets, technas })", description: "Calls a tool on this machine. Gives a ToolResult; wrong arguments throw ToolError." },
      ] },
    { name: "Message", import: "technas/bot", summary: "What the person wrote. Read only.",
      members: [
        { signature: "message.text", description: "What the person wrote." },
        { signature: "message.choice", description: "The id of the choice picked, or null." },
        { signature: "message.sender / message.name", description: "The person's number (digits only) and first name." },
        { signature: "message.country / message.language / message.id", description: "The country of the number (\"TG\") or null, the language of the bot, the id of the message or null." },
      ] },
    { name: "Reply", import: "technas/bot", summary: "What the bot answers: 1 to 5 actions. Each call returns a new reply and checks the limits at once.",
      members: [
        { signature: "Reply.text(text) / .text(text)", description: "A message, 3,500 characters at most. Chain .text for several messages." },
        { signature: ".link(text, { button, url })", description: "A link sent as a button: button of 20 characters at most, url in https. 2 links at most." },
        { signature: "Reply.choices(text, { id: \"Title\" }) / .choices(text, new Choice(id, title), ...)",
          description: "A question (1,000 characters at most) and 1 to 3 buttons (title of 20 characters at most). Ends the reply." },
        { signature: "Reply.handoff(text) / .handoff(text)", description: "Hands the conversation to a person of your team. Ends the reply." },
        { signature: "reply.texts / reply.links / reply.options / reply.handsOff / reply.actions", description: "What the reply holds, to check in your tests." },
        { signature: "reply.toWire()", description: "The reply as Technas receives it. You never need it." },
      ] },
    { name: "Context", import: "technas/bot", summary: "The second argument of every handler.",
      members: [
        { signature: "ctx.secret(name)", description: "The value of a secret. Throws MissingSecret, which names the command to run, when it is not set." },
        { signature: "ctx.technas", description: "The Technas SDK, already connected, the same client as createTechnas(): ctx.technas.pay.payments.create(...), ctx.technas.llm.chat(...), ctx.technas.whatsapp, ctx.technas.speech... "
          + "Needs new Bot(name, { sdk: true }). Connects with the secret TECHNAS_SECRET of the bot, which `technas deploy` stores by itself. Its calls stop when the run does." },
        { signature: "ctx.state", description: "The memory of the conversation: a plain object. What it holds when the handler returns is kept for the next message (one day, 4,096 bytes). ctx.clearState() forgets it." },
        { signature: "ctx.now()", description: "The current moment in the time zone of the conversation: .hour, .minute, .weekday (1 Monday to 7 Sunday), .isoDate, .format(options), .date, .timezone." },
        { signature: "ctx.log(...values)", description: "A line in the journal of the run: `technas logs` shows it." },
        { signature: "ctx.remaining()", description: "Seconds left before the run is cut. ctx.deadline is the same in milliseconds since 1970." },
        { signature: "ctx.timezone / ctx.language / ctx.function / ctx.version / ctx.secrets", description: "The time zone, the language, the name of the bot, the version in service, every secret (read only)." },
      ] },
    { name: "t", import: "technas/bot", summary: "The parameters of a tool, typed.",
      members: [
        { signature: "t.string(description) / t.number(description) / t.integer(description) / t.boolean(description)", description: "One parameter. The description is what the AI reads to fill it." },
        { signature: "t.enum([\"a\", \"b\"], description)", description: "One text among these." },
        { signature: ".optional() / .default(value)", description: "The AI may leave it out: the handler receives undefined, or the default." },
      ] },
    { name: "ToolResult", import: "technas/bot", summary: "What a tool gives back when it needs more than data.",
      members: [{ signature: "new ToolResult(content).link(text, { button, url })", description: "The content the AI reads, and up to 2 links sent to the person as buttons." }] },
    { name: "Choice / Link", import: "technas/bot", summary: "One button of a question / one link, as objects.",
      members: [{ signature: "new Choice(id, title) / new Link(text, { button, url })", description: "The long form of Reply.choices and of .link, checked the same way." }] },
    { name: "Errors", import: "technas/bot", summary: "All extend BotError (`code`, `message`). Thrown when you build the object, so a mistake never leaves your machine.",
      members: [
        { signature: "ReplyError", description: "A reply Technas would refuse. The message says the limit and what to change." },
        { signature: "ToolError", description: "A tool declared wrong, called with wrong arguments, or returning nothing." },
        { signature: "StateError", description: "ctx.state is not plain data, or weighs more than 4,096 bytes." },
        { signature: "MissingSecret", description: "ctx.secret(name) found nothing: `secret` is the name, `command` what to run." },
      ] },
  ],

  runtime: [
    "Hosted code runs on Node 22 (python bots: Python 3.13), on Linux x86_64, with 128 MB of memory.",
    "Standard library only on the server: nothing is installed there. What your code imports leaves in the archive.",
    "package.json with `dependencies`: deploy and check install them in the archive for Linux x64 (npm install --omit=dev --ignore-scripts --os=linux --cpu=x64), "
      + "outside your folder, cached in .technas/deps. Your folder is never changed. A pure module copied in the folder works too.",
    "A local run (`technas run`) uses the packages of this machine: run `npm install` in the folder first when it has dependencies.",
    "The module technas/bot travels with your code: deploy copies it into the archive. Nothing to install on the server.",
    "The whole SDK inside the bot: new Bot(name, { sdk: true }) packs the complete technas package, and ctx.technas is its client. "
      + "Each call to Technas from the bot counts as a call of your account (same quotas, same credits), and the bot still has its timeout: 30 seconds at most, 6 seconds when it has tools.",
    "`technas run` connects ctx.technas with the TECHNAS_SECRET of this machine: use a tps_test_ secret. In your tests, pass a fake client: bot.testMessage(text, { technas: fake }).",
    "The clock of the server is universal time: use ctx.now() for the local hour.",
    "Outbound network is open: declare the hosts your code calls in `network`. 10 MB sent per run at most.",
    "If the code crashes, is too slow or answers wrong, the person receives the fallback: the bot never stays silent.",
    "Python bots are written with the python package (pip install technas), which also has `technas mcp`, a server for coding agents. Not in the node command in 0.6.0.",
  ],

  limits: [
    { name: "archive", value: "10 MB zipped, 50 MB unpacked, 5,000 files" },
    { name: "functions per account", value: "5" },
    { name: "versions kept per function", value: "10" },
    { name: "timeout of a run", value: "1 to 30 seconds (default 3); 6 at most for a bot that has tools" },
    { name: "memory", value: "128 MB, fixed" },
    { name: "answer", value: "64 KB" },
    { name: "reply", value: "5 actions; 3,500 characters per text; 2 links; button of 20 characters; https only" },
    { name: "choices", value: "1 to 3 per question; id of 1 to 40 lowercase letters, digits or underscores; title of 20 characters; question of 1,000 characters; last action of the reply" },
    { name: "conversation state", value: "4,096 bytes as JSON, kept one day after the last message" },
    { name: "tools", value: "8 per bot; description of 10 to 600 characters; parameters of 4,000 characters as JSON Schema" },
    { name: "fallback", value: "300 characters" },
    { name: "network hosts declared", value: "20" },
    { name: "secrets", value: "20 per function, 4 KB each" },
    { name: "calls", value: "2 at the same time, 60 per minute, 2,000 per day, per account" },
    { name: "network sent per run", value: "10 MB" },
  ],

  errors: [
    { code: "invalid_function", where: "deploy, check, run", meaning: "The folder, the manifest, the archive or the code is refused. Raised before any call when the folder itself is wrong.",
      remedy: "Fix each line of `defects`, then run the command again. `technas check` shows them without sending." },
    { code: "runtime_missing", where: "deploy, check, run", meaning: "The runtime of the bot (or npm, for dependencies) is not on this machine.",
      remedy: "Install what the message names, or run the command on a machine that has it." },
    { code: "not_found", where: "every call with a name", meaning: "Malformed name, or no such function for this account and this mode (test or live).",
      remedy: "`technas list` shows your functions. Check that TECHNAS_SECRET is the secret of the right mode." },
    { code: "unavailable", where: "every call", meaning: "Your account is not in the pilot yet. Without an HTTP status: Technas could not be reached.",
      remedy: "Ask Technas for access. Network failure: run the same command again." },
    { code: "invalid_secret", where: "every call", meaning: "TECHNAS_SECRET is missing or malformed.", remedy: "export TECHNAS_SECRET=tps_test_... (console: Developers, Keys)." },
    { code: "invalid_request", where: "every call", meaning: "A wrong value.", remedy: "Fix the field the message names." },
    { code: "rate_limited", where: "every call", meaning: "Too many calls.", remedy: "Slow down, then try again." },
    { code: "usage", where: "the command line", meaning: "A wrong command line (exit code 2).", remedy: "`technas <command> --help` shows the options and examples." },
    { code: "invalid_reply", where: "your code (ReplyError)", meaning: "A reply over a limit: too long, too many actions or links, a link that is not https, something after a handoff or choices.",
      remedy: "The message says the limit and what to change. Caught by `technas run` and your tests before any deploy." },
    { code: "invalid_tool", where: "your code (ToolError)", meaning: "A tool declared wrong, wrong arguments, or a handler that returns nothing.",
      remedy: "Follow the message: description of 10 to 600 characters, params built with t.*, return a text, an object or a ToolResult." },
    { code: "invalid_state", where: "your code (StateError)", meaning: "ctx.state is not plain data or weighs more than 4,096 bytes.", remedy: "Keep ids and steps, not whole documents." },
    { code: "missing_secret", where: "your code (MissingSecret)", meaning: "ctx.secret(name) found nothing, or ctx.technas has no TECHNAS_SECRET to connect with.",
      remedy: "technas secrets set <name> <KEY> (local run: --secret KEY=value). For TECHNAS_SECRET: technas deploy stores it, unless --no-key." },
    { code: "sdk_off", where: "your code (BotError)", meaning: "ctx.technas was read on a bot built without the SDK.", remedy: "new Bot(name, { sdk: true }), then deploy again." },
    { code: "outcome crash", where: "logs, invoke, run", meaning: "The code threw. The person received the fallback.", remedy: "Read the journal of the run, fix, deploy. `technas rollback <name>` in the meantime." },
    { code: "outcome timeout", where: "logs, invoke, run", meaning: "The run took longer than the timeout.", remedy: "Bound your network calls with ctx.remaining(), or raise `timeout` (6 at most)." },
    { code: "outcome invalid_response", where: "logs, invoke, run", meaning: "handle returned something Technas cannot send.", remedy: "Return a Reply from handlers; with a bare handle, follow the wire format." },
    { code: "outcome memory", where: "logs, invoke", meaning: "The run used more than 128 MB.", remedy: "Load less in memory." },
  ],

  wire: {
    note: "What travels between Technas and your code. The Bot object reads and writes it for you: you only need this with a bare `handle(event, ctx)` and a complete technas.json (as in 0.5.0, still accepted).",
    manifest: "{ \"nom\", \"runtime\": \"python\"|\"node\", \"entree\", \"evenements\"?, \"outils\"?: [{ \"nom\", \"description\", \"parametres\" }], \"delai_s\"?, \"fuseau\"?, \"langue\"?, \"reseau\"?, \"repli\"? }",
    events: [
      { event: "{ \"type\": \"whatsapp.message\", \"id\", \"text\", \"choice\", \"from\", \"name\", \"country\", \"language\", \"timezone\", \"now\", \"state\" }",
        answer: "{ \"actions\": [1 to 5 among { \"type\": \"texte\", \"texte\" }, { \"type\": \"lien\", \"texte\", \"bouton\", \"url\" }, { \"type\": \"humain\", \"texte\" }, { \"type\": \"choix\", \"texte\", \"options\": [{ \"id\", \"titre\" }] }], \"etat\"?: object | null }" },
      { event: "{ \"type\": \"connector.tool\", \"outil\", \"arguments\", \"from\" }", answer: "{ \"contenu\": text | object | list, \"liens\"?: [{ \"texte\", \"bouton\", \"url\" }] }" },
    ],
    context: "ctx.function, ctx.version, ctx.secrets, ctx.deadline (milliseconds since 1970), ctx.log(...)",
  },
});

const wrap = (text, indent, width = 96) => {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      lines.push(indent + line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(indent + line);
  return lines.join("\n");
};

/** The help of one command: usage, options, examples. */
export function commandHelp(name) {
  const command = GUIDE.commands.find((c) => c.name === name);
  if (!command) return null;
  const width = Math.max(0, ...command.options.map((o) => o.flag.length));
  return [`usage: ${command.usage}`, "", wrap(command.summary, ""),
    ...(command.options.length ? ["", "options:", ...command.options.map((o) => wrap(o.description, " ".repeat(width + 4)).replace(/^ +/, `  ${o.flag.padEnd(width)}  `))] : []),
    "", "examples:", ...command.examples.map((e) => `  ${e}`), "",
    command.network ? "Reads the secret from TECHNAS_SECRET. --json prints data." : "Works offline, without a secret. --json prints data.", ""].join("\n");
}

/** The whole guide, as text. */
export function guideText() {
  const out = [`technas ${GUIDE.version}: hosted bots, from an empty folder to a rollback`, "", wrap(GUIDE.summary, ""), "", "STEPS", ""];
  GUIDE.steps.forEach((step, i) => {
    out.push(`${i + 1}. ${step.title}`, ...step.commands.map((c) => `     ${c}`), wrap(step.text, "   "), "");
  });
  out.push("CLASSES (import them from \"technas/bot\")", "");
  for (const cls of GUIDE.classes) {
    out.push(`${cls.name}: ${cls.summary}`);
    for (const member of cls.members) out.push(`  ${member.signature}`, wrap(member.description, "      "));
    out.push("");
  }
  out.push("COMMANDS (each has `--help` with examples)", "");
  for (const command of GUIDE.commands) out.push(`  ${command.usage}`, wrap(command.summary, "      "));
  out.push("", ...GUIDE.globalOptions.map((o) => `  ${o.flag.padEnd(12)} ${o.description}`),
    `  exit codes   ${GUIDE.exitCodes.map((e) => `${e.code}: ${e.meaning}`).join("; ")}`, "", "WHERE THE CODE RUNS", "");
  for (const line of GUIDE.runtime) out.push(wrap(line, "    ").replace(/^ {4}/, "  - "));
  out.push("", "LIMITS", "");
  for (const limit of GUIDE.limits) out.push(wrap(`${limit.name}: ${limit.value}`, "    ").replace(/^ {4}/, "  - "));
  out.push("", "ERRORS: what it means, then what to do", "");
  for (const error of GUIDE.errors) out.push(`  ${error.code} (${error.where})`, wrap(error.meaning, "      "), wrap(`Do: ${error.remedy}`, "      "));
  out.push("", "WIRE FORMAT", "", wrap(GUIDE.wire.note, "  "), "", `  technas.json: ${GUIDE.wire.manifest}`);
  for (const pair of GUIDE.wire.events) out.push(`  receives ${pair.event}`, `  returns  ${pair.answer}`);
  out.push(`  context: ${GUIDE.wire.context}`, "");
  return out.join("\n");
}
