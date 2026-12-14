// The guide of hosted bots, as data: `technas guide` prints it, `technas guide --json` gives it to a
// program or a coding agent, and each `technas <command> --help` is cut from it. Offline: no call.
// The data has the same shape as the guide of the python command (`technas guide --json` there).
import { LIMITS } from "./bot.mjs";
import { MAX_ARCHIVE_BYTES, MAX_FILES, MAX_UNPACKED_BYTES, VERSION } from "./functions.js";

const MB = 1024 * 1024;
const n = (value) => value.toLocaleString("en-US");
const JSON_OPTION = { flags: ["--json"], help: "print the result as JSON, for a program (never coloured, byte for byte the same on every machine)", takes_value: false, repeatable: false };
const COLOR_OPTION = { flags: ["--no-color"], help: "no colour. Colours are written on a terminal only; also off with NO_COLOR, TERM=dumb or CI, "
  + "forced with FORCE_COLOR=1; TECHNAS_PLAIN=1: no colour, no animation, no closing line", takes_value: false, repeatable: false };
const option = (flag, help, { value = false, repeatable = false, choices } = {}) =>
  ({ flags: [flag], help, takes_value: value !== false, repeatable, ...(choices ? { choices } : {}), ...(value ? { value } : {}) });
const NAME = { name: "name", help: "the name of the bot", required: true };
const DIRECTORY = (help) => ({ name: "directory", help, required: false });
const RAW_OPTION = option("--raw", "print only what the bot answered, as it travels to Technas (JSON), instead of the conversation");
const EVENT_OPTIONS = (local) => [
  option("--message", "a person writes this text", { value: "TEXT" }),
  option("--choice", "a person picks this choice (the id given to Reply.choices)", { value: "ID" }),
  option("--state", local ? "the memory of the conversation to start from, as JSON. Without it, the memory of the last run is reused "
    + "(kept in .technas/state.json, per sender); --state '{}' starts over"
    : "the memory of the conversation to start from, as JSON (default: the one the server keeps for the sender)", { value: "JSON" }),
  option("--tool", "the AI calls this tool", { value: "NAME" }),
  option("--arg", "one argument of the tool (repeat it); the bot reads the text as the declared type", { value: "KEY=VALUE", repeatable: true }),
  option("--sender", "the number of the person, digits only (default 22890000000)", { value: "NUMBER" }),
  option("--sender-name", "their first name (default Test)", { value: "NAME" }),
];

function command(name, summary, { args = [], options = [], examples, secret = true }) {
  const all = [JSON_OPTION, COLOR_OPTION, ...options];
  const usage = ["technas", name, "[-h]", ...all.map((o) => `[${o.flags[0]}${o.value ? ` ${o.value}` : ""}]`),
    ...args.map((a) => (a.required ? a.name : `[${a.name}]`))].join(" ");
  return { name, summary, usage, arguments: args, options: all.map(({ value, ...rest }) => rest), examples, needs_secret: secret };
}

const COMMANDS = [
  command("guide", "print the whole guide, offline: classes, commands, limits, errors and what to do",
    { examples: ["technas guide", "technas guide --json"], secret: false }),
  command("init", "create a bot to start from: technas.json and its code (never replaces a file). Without any argument, on a terminal, it asks: "
    + "the name, node or python, the simple or the complete model", {
    args: [DIRECTORY("the folder to create or fill (default: here; with --more and no name: mon_bot_exhaustif)")],
    options: [option("--runtime", "node (default) or python", { value: "RUNTIME", choices: ["node", "python"] }),
      option("--name", "the name of the bot (default: the name of the folder)", { value: "NAME" }),
      option("--more", "the complete, commented model: several messages, link, choices, memory of the conversation, hand-off, typed tools, "
        + "secret, logs, outbound call, error caught, the SDK inside the bot, a second file imported, and its tests")],
    examples: ["technas init my_bot", "technas init --more", "technas init my_bot --more", "technas init . --name suivi_commande", "technas init my_bot --runtime python"],
    secret: false }),
  command("run", "play the bot of a folder on THIS machine: no key, no deploy", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [...EVENT_OPTIONS(true),
      option("--secret", "a secret for this run only (repeat it). A test value: the real one goes through `technas secrets set`", { value: "KEY=VALUE", repeatable: true }),
      RAW_OPTION],
    examples: ["technas run my_bot --message \"42\"", "technas run my_bot --choice oui", "technas run my_bot --tool etat_commande --arg numero=42",
      "technas run my_bot --message \"Bonjour\" --state '{}'", "technas run my_bot --message \"42\" --raw"],
    secret: false }),
  command("chat", "talk to the bot of a folder on THIS machine, live: write, pick a button with the arrows, see the memory and the journal after each answer, until Ctrl-C. "
    + "Needs a terminal; `/reset` forgets the memory", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--sender", "the number of the person, digits only (default 22890000000)", { value: "NUMBER" }),
      option("--sender-name", "their first name (default Test)", { value: "NAME" }),
      option("--secret", "a secret for this conversation only (repeat it). A test value", { value: "KEY=VALUE", repeatable: true })],
    examples: ["technas chat my_bot", "technas chat my_bot --secret CLE_API=test"],
    secret: false }),
  command("check", "verify everything deploy verifies (the bot loads, manifest, limits, packages, archive) and send nothing", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--no-cache", "install the dependencies of package.json again")],
    examples: ["technas check my_bot", "technas check my_bot --json"], secret: false }),
  command("deploy", "put the bot of a folder in service, as a new version", {
    args: [DIRECTORY("the folder of the bot (default: here)")],
    options: [option("--no-cache", "install the dependencies of package.json again"),
      option("--no-key", "for a bot with sdk: true: do not store TECHNAS_SECRET as a secret of the bot")],
    examples: ["technas deploy my_bot", "technas deploy my_bot --json"] }),
  command("list", "your bots in service", { examples: ["technas list"] }),
  command("versions", "the versions kept for a bot, and the one in service", { args: [NAME], examples: ["technas versions my_bot"] }),
  command("rollback", "put an earlier version back in service (default: the previous one)", {
    args: [NAME, { name: "version", help: "the version to put back, as listed by `technas versions`", required: false }],
    examples: ["technas rollback my_bot", "technas rollback my_bot 2"] }),
  command("secrets set", "set a secret: the value is read on standard input, never an argument", {
    args: [NAME, { name: "key", help: "the name of the secret: capital letters, digits and underscores", required: true }],
    examples: ["technas secrets set my_bot CLE_API < key.txt", "printf %s \"$CLE_API\" | technas secrets set my_bot CLE_API"] }),
  command("secrets unset", "remove a secret", { args: [NAME, { name: "key", help: "the name of the secret", required: true }],
    examples: ["technas secrets unset my_bot CLE_API"] }),
  command("secrets list", "the names of the secrets (never their values)", { args: [NAME], examples: ["technas secrets list my_bot"] }),
  command("logs", "the last runs of a bot: outcome, duration, what ctx.log wrote", {
    args: [NAME], options: [option("-n", "how many runs (default 20)", { value: "N" }),
      option("--follow", "keep watching: read again every 2 seconds and print the new runs, until Ctrl-C")],
    examples: ["technas logs my_bot", "technas logs my_bot -n 5 --json", "technas logs my_bot --follow"] }),
  command("invoke", "run the version in service once, as WhatsApp would, and print its answer (sends nothing to anyone)", {
    args: [NAME, { name: "event", help: "the raw event as JSON, for a case the options do not cover", required: false }],
    options: [...EVENT_OPTIONS(false), RAW_OPTION],
    examples: ["technas invoke my_bot --message \"42\"", "technas invoke my_bot --choice oui", "technas invoke my_bot --tool etat_commande --arg numero=42"] }),
  command("remove", "delete a bot, its versions and its secrets", { args: [NAME], examples: ["technas remove my_bot"] }),
  command("upgrade", "install the latest version of the technas package with npm (in this project, or with -g where the command is installed globally)", {
    options: [option("--check", "only say whether a newer version exists")],
    examples: ["technas upgrade", "technas upgrade --check"], secret: false }),
];

const member = (name, kind, signature, summary = "") => ({ name, kind, signature, summary });
const attribute = (name, summary = "", type) => member(name, "attribute", type ? `${name}: ${type}` : name, summary);
const method = (name, signature, summary = "") => member(name, "method", signature, summary);

const CLASSES = [
  { name: "Bot", summary: "The code of a WhatsApp bot, hosted by Technas.",
    constructor: "new Bot(name, { fallback, timeout = 3, timezone = Timezone.AfricaLome, language = Language.Fr, network, sdk })",
    members: [
      attribute("name", "The identifier of the bot on your account: the name of `technas deploy/invoke/logs/remove <name>` and the one a flow names "
        + "(\"fonction\": \"<name>\", \"fonctions\": [...]). Never shown to the people who write. Changing it then deploying creates ANOTHER bot: "
        + "the old one stays in service, with its secrets and its memory (a bot, its secrets and its memory are kept by account and by name)."),
      attribute("fallback", "The sentence the person receives when the code fails or answers too late."),
      attribute("timeout", `How long one answer may take, in seconds: you choose, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax}. Past it, the person gets the fallback. `
        + `If this bot has at least one tool called by our AI (bot.tool), the most you can choose is ${LIMITS.toolsTimeoutMax}, for the whole bot (messages included): `
        + "the AI is waiting for the tool during a live conversation."),
      attribute("timezone", "The time zone ctx.now() reads in: a Timezone constant. Prefer a city (Timezone.EuropeParis): it follows daylight saving time; "
        + "a fixed offset (Timezone.offset(1)) does not."),
      attribute("language", "The language of the bot: a Language constant (Language.Fr, Language.FrFR)."),
      attribute("network", "The hosts your code calls, names only."),
      attribute("sdk", "True when the whole SDK travels with the code (`ctx.technas`)."),
      attribute("tools", "The names of the tools declared with `bot.tool`, in order."),
      method("onMessage", "onMessage((message, ctx) => Reply | string)", "This function answers what a person writes. It returns a `Reply` (or a string). May be async."),
      method("onChoice", "onChoice(id, (message, ctx) => Reply | string)", "This function answers when the person picks this choice. Without it, onMessage receives the message, with `message.choice`."),
      method("tool", "tool(name, { description, params }, (args, ctx) => result)",
        "The AI of a flow may call this function. `params` is built with `t`; the function returns a string, an object, a list or a `ToolResult`."),
      method("manifest", "manifest()", "What `technas deploy` sends for this bot, in the format Technas reads. Nothing to write by hand."),
      method("handle", "handle(event, ctx)", "What Technas calls for each event. Already bound: `export const handle = bot.handle;`."),
      method("testMessage", "await testMessage(text, { choice, state, sender, name, country, secrets, now, log, technas })",
        "Play one message as WhatsApp would, here. Returns a `MessageResult`: `.reply`, `.state`."),
      method("testTool", "await testTool(name, args, { secrets, sender, log, technas })", "Call one tool as the AI would, here: `bot.testTool(\"etat_commande\", { numero: \"42\" })`."),
    ] },
  { name: "Timezone", summary: "The time zones, as constants: the editor completes them and a typo is refused. Each one is the IANA name of the zone. "
      + "A string is still read (as in 0.6.0); an unknown one is refused by `technas check`, with the closest constant.",
    constructor: "Timezone.AfricaLome, Timezone.EuropeParis, Timezone.AmericaNewYork, Timezone.UTC…",
    members: [attribute("AfricaLome", "\"Africa/Lome\". One constant per city of the IANA list: the name without its separators (Timezone.AmericaArgentinaBuenosAires)."),
      attribute("UTC", "Universal time."),
      method("offset", "Timezone.offset(hours)", "A fixed offset, in whole hours from -12 to 14: Timezone.offset(1) is one hour AHEAD of universal time. On the wire it is "
        + "\"Etc/GMT-1\": the norm writes the sign backwards, and the constant hides it. It does not follow daylight saving time: prefer a city.")] },
  { name: "Language", summary: "The languages, as constants: Language.Fr is \"fr\", Language.FrFR is \"fr-FR\" (the country, when dates and numbers differ).",
    constructor: "Language.Fr, Language.En, Language.Pt, Language.Ee, Language.FrFR, Language.EnUS…",
    members: [attribute("Fr", "\"fr\"."), attribute("FrFR", "\"fr-FR\".")] },
  { name: "Message", summary: "What a person sent to the bot.", constructor: "(given to your handlers)",
    members: [attribute("text", "", "string"), attribute("sender", "", "string"), attribute("name", "", "string"), attribute("choice", "", "string | null"),
      attribute("id", "", "string | null"), attribute("country", "", "string | null"), attribute("language", "", "string | null")] },
  { name: "Context", summary: "What Technas gives to each run: secrets, memory of the conversation, clock, logs.", constructor: "(given to your handlers as ctx)",
    members: [
      attribute("state", "The memory of this conversation: change it in place (ctx.state.step = \"address\"); what it holds when the handler returns is kept "
        + "for the next message of the same person. ctx.clearState() forgets everything.", "object"),
      method("clearState", "clearState()", "Forget the memory of this conversation."),
      attribute("function", "The name of the function that runs."), attribute("version", "The version in service."),
      attribute("secrets", "Every secret set with `technas secrets set`, read-only. Prefer `secret(name)`."),
      method("secret", "secret(name)", "The value of one secret. Not set: `MissingSecret`, with the command that sets it."),
      attribute("technas", "The Technas SDK, already connected: `ctx.technas.pay`, `ctx.technas.llm`, `ctx.technas.whatsapp`…"),
      method("log", "log(...parts)", "Write a line that `technas logs` shows. Never log a secret or a full message."),
      attribute("deadline", "When the run is cut, in milliseconds since 1970."),
      method("remaining", "remaining()", "Seconds left before the run is cut. Give it to the timeout of an outbound call."),
      attribute("timezone", "The time zone of the conversation: the one of the bot, else the one of the number, else `UTC`."),
      attribute("language", "The language of the bot."),
      method("now", "now()", "The time it is for the person, as a `LocalTime`: .hour, .minute, .weekday (1 Monday to 7 Sunday), .isoDate, .format(options), .date. Everything else on the server is UTC."),
    ] },
  { name: "Reply", summary: "What the person receives. Start with `Reply.text(…)`, then chain: each call returns a NEW reply and leaves the one before as it was "
      + "(a reply never changes once built). Each `.text(…)` is a SEPARATE WhatsApp message, and they are sent in the order written. "
      + "For one message on several lines, write ONE `Reply.text` with a line break in it: Reply.text(\"Line one\\nLine two\").", constructor: "Reply.text(text)",
    members: [
      attribute("actions"),
      method("text", "Reply.text(text) or reply.text(text)", "Add one WhatsApp message. `Reply.text(\"…\")` starts a reply; each `.text(\"…\")` after it is another message, "
        + "sent after the one before. One message on two lines: a single text with \\n."),
      method("handoff", "Reply.handoff(text) or reply.handoff(text)", "Hand the conversation over to a person of your team, with this sentence. Ends the reply."),
      method("choices", "Reply.choices(text, { id: \"Title\" }, ...) or reply.choices(text, new Choice(id, title), ...)", "Ask a question with 1 to 3 buttons. Ends the reply."),
      method("link", "link(text, { button, url })", "Add a button that opens a page (`https://` only). 2 links at most, after at least one text."),
      method("from", "Reply.from(value)", "What a handler may return: a `Reply`, or a string (the same as `Reply.text(string)`)."),
      attribute("texts", "Every sentence the person reads, in order (texts, question, hand-off sentence)."), attribute("links"),
      attribute("options", "The choices offered, when the reply ends with a question."),
      attribute("handsOff", "True when the reply hands the conversation over to a person."),
      method("toWire", "toWire()", "The answer in the format Technas reads: `{\"actions\": […]}`."),
    ] },
  { name: "Choice", summary: "One button of a question: `new Choice(\"oui\", \"Oui\")`. The person's pick comes back as `message.choice`.", constructor: "new Choice(id, title)",
    members: [attribute("id", "", "string"), attribute("title", "", "string"), method("toWire", "toWire()")] },
  { name: "Link", summary: "A button that opens a page: `new Link(\"Suivre ma commande\", { button: \"Ouvrir\", url: \"https://…\" })`.", constructor: "new Link(text, { button, url })",
    members: [attribute("text", "", "string"), attribute("button", "", "string"), attribute("url", "", "string"), method("toWire", "toWire()")] },
  { name: "ToolResult", summary: "What a tool gives back to the AI, with links to send as buttons.", constructor: "new ToolResult(content, { links })",
    members: [attribute("content"), attribute("links"), method("link", "link(text, { button, url })", "Add a link sent to the person as a button. 2 at most."),
      method("from", "ToolResult.from(value)"), method("toWire", "toWire()", "The answer in the format Technas reads: `{\"contenu\": …, \"liens\": […]}`.")] },
  { name: "MessageResult", summary: "What `bot.testMessage` returns: one exchange, as the person would live it.", constructor: "(returned by bot.testMessage)",
    members: [attribute("reply", "", "Reply"), attribute("state", "", "object")] },
  { name: "Param", summary: "One parameter of a tool, built with `t`.", constructor: "t.string(description) | t.number() | t.integer() | t.boolean() | t.enum([…], description)",
    members: [method("optional", "optional()", "The AI may leave it out: the function receives undefined."),
      method("default", "default(value)", "The AI may leave it out: the function receives this value."),
      attribute("required"), attribute("description"), method("toSchema", "toSchema()", "The parameter as JSON Schema, as the AI receives it.")] },
  { name: "LocalTime", summary: "What `ctx.now()` returns: a moment, read in the time zone of the conversation.", constructor: "(returned by ctx.now())",
    members: [attribute("hour"), attribute("minute"), attribute("weekday", "1 Monday to 7 Sunday."), attribute("isoDate", "\"2026-12-14\"."), attribute("date", "The moment, as a Date."),
      attribute("timezone"), method("format", "format(options)", "The moment as text in the language of the bot; `options` are those of Intl.DateTimeFormat.")] },
];

const LIMIT_LIST = [
  { name: "archive", value: MAX_ARCHIVE_BYTES / MB, unit: "MB",
    text: `The archive: ${MAX_ARCHIVE_BYTES / MB} MB zipped, ${MAX_UNPACKED_BYTES / MB} MB unzipped and ${n(MAX_FILES)} files at most, packages included. `
      + "Left out: .git, __pycache__, .venv, venv, .technas, .env*, .npmrc, *.pyc, .DS_Store and links." },
  { name: "archive_unzipped", value: MAX_UNPACKED_BYTES / MB, unit: "MB", text: "The archive once unzipped." },
  { name: "archive_files", value: MAX_FILES, unit: "files", text: "Files in the archive." },
  { name: "functions", value: 5, unit: "per account", text: "5 hosted bots per account." },
  { name: "versions", value: 10, unit: "kept", text: "10 versions kept per bot, for rollback." },
  { name: "timeout", value: [LIMITS.timeoutMin, LIMITS.timeoutMax], unit: "seconds",
    text: `timeout: how long one answer may take, in seconds: you choose, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax} (new Bot(name, { timeout }), 3 by default). `
      + `Past it, the person gets the fallback. With at least one tool called by our AI (bot.tool), ${LIMITS.toolsTimeoutMax} at most, for the whole bot (messages included): `
      + "the timeout is ONE value per bot, and technas check refuses more with the value to write." },
  { name: "timeout_with_tools", value: LIMITS.toolsTimeoutMax, unit: "seconds", text: "The longest timeout of a bot that has tools." },
  { name: "memory", value: 128, unit: "MB", text: "Memory: 128 MB, fixed." },
  { name: "answer", value: LIMITS.responseBytes / 1024, unit: "KB", text: `One answer: ${LIMITS.responseBytes / 1024} KB of JSON at most.` },
  { name: "actions", value: LIMITS.actions, unit: "per reply",
    text: `A reply: ${LIMITS.actions} actions at most (texts, links, choices and hand-off together), with at least one text, question or hand-off.` },
  { name: "text", value: LIMITS.textLength, unit: "characters", text: `One text: ${n(LIMITS.textLength)} characters at most.` },
  { name: "links", value: LIMITS.links, unit: "per reply",
    text: `Links: ${LIMITS.links} per reply or tool result, a button of ${LIMITS.buttonLength} characters at most, https:// only.` },
  { name: "button", value: LIMITS.buttonLength, unit: "characters", text: "The button of a link." },
  { name: "choices", value: LIMITS.choices, unit: "per question",
    text: `Choices: 1 to ${LIMITS.choices} buttons, a title of 20 characters at most, a question of ${n(LIMITS.choicesTextLength)} characters at most, `
      + "an id of 1 to 40 lowercase letters, digits or underscores, each id once. Choices end the reply." },
  { name: "state", value: LIMITS.stateBytes, unit: "bytes", text: `ctx.state: ${n(LIMITS.stateBytes)} bytes of JSON at most, kept one day after the last message.` },
  { name: "tools", value: LIMITS.tools, unit: "per bot",
    text: `Tools: ${LIMITS.tools} per bot, a description of ${LIMITS.descriptionMin} to ${LIMITS.descriptionMax} characters, parameters of ${n(LIMITS.schemaLength)} characters of JSON at most.` },
  { name: "fallback", value: LIMITS.fallbackLength, unit: "characters", text: `The fallback sentence: ${LIMITS.fallbackLength} characters at most.` },
  { name: "network", value: LIMITS.hosts, unit: "hosts",
    text: `Outbound network is open: name each host your code calls in new Bot(name, { network: […] }), ${LIMITS.hosts} at most. 10 MB sent on the network per run at most.` },
  { name: "network_sent", value: 10, unit: "MB per run", text: "Bytes sent on the network in one run." },
  { name: "secrets", value: 20, unit: "per bot", text: "Secrets: 20 per bot, 4 KB each; a name is capital letters, digits and underscores." },
  { name: "calls", value: { at_once: 2, per_minute: 60, per_day: 2000 }, unit: "per account",
    text: "Calls: 2 at the same time, 60 a minute, 2,000 a day per account. Beyond: the fallback is sent." },
  { name: "not_from_code", value: null, unit: null, text: "From code: text, link, choices and hand-off. Media and payment stay in the flow." },
];

export const GUIDE = Object.freeze({
  version: VERSION,
  summary: "Host the code of your WhatsApp bot at Technas: write it with objects (technas/bot), try it on your machine, deploy it with one command. "
    + "Pilot: access opens on request.",
  steps: [
    { do: "Create the bot (never replaces a file). `technas init --more` writes the complete model, every case commented, with its tests, in mon_bot_exhaustif; "
      + "`technas init` alone, on a terminal, asks", command: "technas init suivi_commande" },
    { do: "Write your logic in bot.mjs with Bot, Reply, bot.onMessage, bot.tool. The bot may be split over several files and folders: the whole folder travels. "
      + "Import your own files with a relative path and their extension: import { deliveryFees } from \"./boutique/livraison.mjs\"", command: null },
    { do: "Play it on your machine: no key, no deploy. One message with run (shown as a conversation), or a live conversation with `technas chat suivi_commande`",
      command: "technas run suivi_commande --message \"42\"" },
    { do: "Verify everything deploy verifies, without sending anything", command: "technas check suivi_commande" },
    { do: "Set your Technas secret (tps_test_… for the sandbox)", command: "export TECHNAS_SECRET=tps_test_…" },
    { do: "Put it in service, as a new version", command: "technas deploy suivi_commande" },
    { do: "Set the secrets the code reads with ctx.secret (the value on standard input, never an argument)", command: "technas secrets set suivi_commande CLE_API < cle.txt" },
    { do: "Run the version in service once, as WhatsApp would", command: "technas invoke suivi_commande --message \"42\"" },
    { do: "Put the bot in a WhatsApp flow, in a step that waits for free text: replyWithFunction(\"suivi_commande\") (your code answers) "
      + "or aiWithFunctions(\"suivi_commande\") (the AI calls your tools)", command: null },
    { do: "Watch the last runs (--follow keeps watching)", command: "technas logs suivi_commande -n 20" },
    { do: "Go back when a version misbehaves", command: "technas rollback suivi_commande" },
  ],
  example: `import { Bot, Choice, Language, Reply, Timezone, t } from "technas/bot";

const Pick = Object.freeze({ Yes: "oui", No: "non" });      // a name used twice gets a constant
const Tool = Object.freeze({ OrderState: "etat_commande" });

// "suivi_commande" is the name of the bot on your account (technas deploy, a flow): people never see it.
const bot = new Bot("suivi_commande", {
  fallback: "Un conseiller vous répond dans un instant.",   // what the person receives if this code fails
  timeout: 3,                                               // seconds for one answer: 1 to 30 (6 with a tool)
  timezone: Timezone.AfricaLome,                            // a city: it follows daylight saving time
  language: Language.Fr,
});

bot.onMessage((message, ctx) => {
  if (!/^\\d+$/.test(message.text)) return Reply.text("Bonjour ! Écrivez votre numéro de commande.");
  ctx.state.order = message.text;                           // remembered for the next message
  return Reply.text(\`Commande \${message.text} : en préparation.\`)
    .text("Elle part demain.")                              // a SECOND WhatsApp message, sent after the first
    .link("Suivre ma commande", { button: "Ouvrir", url: \`https://example.com/c/\${message.text}\` })
    .choices("On vous la livre ?", new Choice(Pick.Yes, "Oui"), new Choice(Pick.No, "Non"));
});

bot.onChoice(Pick.Yes, (message, ctx) => Reply.text(\`C'est noté pour la commande \${ctx.state.order}.\`));

bot.tool(Tool.OrderState, {
  description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro de la commande") },
}, ({ numero }, ctx) => ({ numero, etat: "en préparation" }));

export const handle = bot.handle;      // Technas calls handle(event, ctx): keep this line
`,
  commands: COMMANDS,
  exit_codes: { 0: "it worked", 1: "an error (error: <code>: <message>, one defect per line, then what to do)", 2: "a wrong command line" },
  classes: CLASSES,
  exceptions: [
    { name: "BotError", summary: "The bot is written wrong, or received something it cannot answer." },
    { name: "ReplyError", summary: "A reply breaks a limit of WhatsApp or of Technas. Thrown where the reply is built." },
    { name: "ToolError", summary: "A tool is declared wrong (thrown when the file loads), or called with wrong arguments." },
    { name: "StateError", summary: "`ctx.state` cannot be kept: not plain data, or more than 4,096 bytes." },
    { name: "MissingSecret", summary: "The code read a secret that is not set. `command` is what to run to set it." },
  ],
  tool_parameters: {
    types: { "t.string()": "string", "t.integer()": "integer", "t.number()": "number", "t.boolean()": "boolean", ".optional() / .default(v)": "not required",
      "t.enum([…])": "one of these values" },
    rule: "The first argument of bot.tool is the name of the tool; `description` is what the AI reads to choose it; each key of `params` is a parameter, "
      + "built with t and described by its text; .optional() or .default(value) makes it optional; the function receives (args, ctx).",
  },
  flow: [
    { want: "Your code answers the message", node: "replyWithFunction(bot)  // or the name", action: { type: "ia", fonction: "suivi_commande" },
      note: "No model is called, no AI credit is spent." },
    { want: "The AI answers and calls your tools", node: "aiWithFunctions(bot)  // or names", action: { type: "ia", fonctions: ["suivi_commande"] },
      note: "The model sees each tool as fn__<tool>, e.g. fn__etat_commande." },
  ],
  server: {
    python: "3.13", node: "22", architecture: "Linux x86_64", memory_mb: 128,
    clock: "UTC everywhere, except ctx.now() which is the time of the person",
    packages: "The server installs nothing. `technas deploy` installs the `dependencies` of package.json INTO the archive, for Linux x64 "
      + "(npm install --omit=dev --ignore-scripts --os=linux --cpu=x64, in a temporary copy: your folder is never changed; kept in .technas/deps until "
      + "package.json changes; --no-cache installs again). Without dependencies in package.json, a node_modules folder leaves with the code as it is. "
      + "`technas run` uses the packages of your own machine.",
    module: "The whole folder is packed: a bot may be split over several files and folders, imported with a relative path and their extension "
      + "(import { deliveryFees } from \"./boutique/livraison.mjs\"; `technas init --more` shows it). "
      + "The hosted function has no SDK installed: `technas deploy` copies technas/bot (one file, nothing but the standard library) into the archive. "
      + "With new Bot(name, { sdk: true }) the whole technas package and what it needs go in instead.",
    sdk: "new Bot(name, { sdk: true }) gives ctx.technas: the Technas SDK already connected (ctx.technas.pay, ctx.technas.llm, ctx.technas.whatsapp…), "
      + "the same client as on your machine, created the first time you read it. It connects with the secret TECHNAS_SECRET of the bot, which "
      + "`technas deploy` stores by itself (--no-key leaves it to you; the value is never shown). Each call to a Technas service from the bot counts as "
      + "a call of your account: same quotas, same credits. Its network timeout is what is left of the run, and a run has 30 seconds at most (6 with tools). "
      + "On your machine, `technas run` gives ctx.technas the TECHNAS_SECRET of your terminal (use a tps_test_… key), and a test gives a stand-in: "
      + "bot.testMessage(…, { technas: fake }).",
  },
  limits: LIMIT_LIST,
  errors: [
    { code: "usage", where: "command", meaning: "The command line is wrong (exit code 2).", fix: "Read the examples: technas <command> --help" },
    { code: "invalid_secret", where: "command, SDK", meaning: "TECHNAS_SECRET is missing or malformed.",
      fix: "Set it: export TECHNAS_SECRET=tps_test_… (the secret of your app, from your Technas space)" },
    { code: "invalid_function", where: "command, SDK, server",
      meaning: "The folder cannot be deployed: read each defect (bot that does not load, manifest, limits, packages).", fix: "Fix each line listed, then run: technas check" },
    { code: "runtime_missing", where: "command", meaning: "What the command needs to run the bot (npm, or Python for a python bot) is not installed on this machine.",
      fix: "Install what the message names, then run the same command again" },
    { code: "not_found", where: "server", meaning: "No bot of that name on this account and in this mode (test or live), or a malformed name.", fix: "See the names: technas list" },
    { code: "unavailable", where: "server", meaning: "Hosted bots are a pilot and this account is not in it yet; with status 0, Technas could not be reached.",
      fix: "Ask Technas for access to the pilot; if the network failed, run the same command again" },
    { code: "invalid_request", where: "server, SDK", meaning: "An argument is wrong.", fix: "Fix the field named in the message" },
    { code: "rate_limited", where: "server", meaning: "Too many calls.", fix: "Wait a minute, then run the same command again" },
    { code: "io", where: "command", meaning: "A file or a folder could not be read or written.", fix: "Check the path and its permissions" },
    { code: "upgrade_failed", where: "command", meaning: "npm could not install the newer version.", fix: "Run the npm command the message gives, to see everything" },
  ],
  outcomes: [
    { outcome: "ok", meaning: "The code answered.", fix: null },
    { outcome: "crash", meaning: "The code threw. The person received the fallback.",
      fix: "Read the lines: technas logs <name>. Reproduce here: technas run <folder> --message \"…\"" },
    { outcome: "timeout", meaning: "The run took longer than the timeout of the bot. The person received the fallback.",
      fix: "Give outbound calls a timeout of ctx.remaining(), or raise timeout (30 at most, 6 with tools)" },
    { outcome: "memory", meaning: "The run needed more than 128 MB.", fix: "Load less at once" },
    { outcome: "invalid_response", meaning: "The code returned something Technas cannot send.",
      fix: "Return a Reply (messages) or an object, a list, a string or a ToolResult (tools): they are checked when built" },
    { outcome: "suspended", meaning: "Three failures in a row: the bot rests 30 seconds, the fallback is sent meanwhile.",
      fix: "Fix the failure shown by technas logs, or go back: technas rollback <name>" },
    { outcome: "unavailable", meaning: "A call limit of the account was reached, or the host did not answer.", fix: "Nothing to change in the code; the fallback was sent" },
  ],
  wire: {
    note: "What travels between Technas and your code. The objects of technas/bot write and read it for you; you only need it for a bare handle(event, ctx).",
    "technas.json": { runtime: "python | node", entree: "bot.py | bot.mjs" },
    manifest: { nom: "suivi_commande", runtime: "node", entree: "bot.mjs", evenements: ["whatsapp.message", "connector.tool"],
      outils: [{ nom: "etat_commande", description: "…", parametres: { type: "object", properties: {} } }],
      delai_s: 3, reseau: ["api.example.com"], repli: "…", fuseau: "Africa/Lome", langue: "fr" },
    events: [
      { event: { type: "whatsapp.message", id: null, text: "42", choice: null, from: "22890000000", name: "Awa", country: "TG", language: "fr",
        timezone: "Africa/Lome", now: 1797000000, state: {} },
      answer: { actions: [{ type: "texte", texte: "…" }, { type: "lien", texte: "…", bouton: "Ouvrir", url: "https://…" },
        { type: "choix", texte: "…", options: [{ id: "oui", titre: "Oui" }] }, { type: "humain", texte: "…" }], etat: { order: "42" } },
      rules: "1 to 5 actions; 2 links at most; choix and humain are last; etat: an object replaces the memory, null erases it, absent leaves it." },
      { event: { type: "connector.tool", outil: "etat_commande", arguments: { numero: "42" }, from: "22890000000" },
        answer: { contenu: { numero: "42", etat: "…" }, liens: [{ texte: "…", bouton: "Ouvrir", url: "https://…" }] },
        rules: "contenu: a text, an object or a list the AI reads; liens: optional, 2 at most." },
    ],
    ctx: ["secrets", "log(...)", "deadline", "function", "version"],
  },
  mcp: {
    command: "technas mcp",
    config: { mcpServers: { technas: { command: "technas", args: ["mcp"], env: { TECHNAS_SECRET: "tps_test_…" } } } },
    note: "The MCP server is in the python command only for now (pip install technas, then technas mcp): this configuration is for that command. "
      + "From the node command, `technas guide --json` gives an agent the same reference as data. No MCP tool sets a secret: its value never passes "
      + "through an agent. The agent gives the person the command to run: technas secrets set <name> <KEY>.",
  },
  update: {
    notice: "After a command, at most once a day, the command reads the tags of the public repository and says on stderr when a newer version exists. "
      + "Nothing about you is sent. Never with --json, never when stderr is not a terminal, never for guide. Off: TECHNAS_NO_UPDATE_CHECK=1, or CI.",
    command: "technas upgrade",
  },
});

/** What to do about an error code, in one sentence. */
export function remedy(code, status = 0) {
  if (code === "unavailable") {
    return status ? "Hosted bots are a pilot: this account may not be in it yet. Ask Technas for access." : "Check your connection, then run the same command again.";
  }
  const found = GUIDE.errors.find((error) => error.code === code);
  return found ? `${found.fix}.` : null;
}

const wrap = (text, indent, width = 100) => {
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
const label = (o) => `${o.flags.join(", ")}`;

const NO_STYLE = { bold: (text) => text, dim: (text) => text };

/** The help of one command: usage, arguments, options, examples. `paint`: the styles of a terminal (titles in bold, examples dim). */
export function commandHelp(name, paint = NO_STYLE) {
  const found = GUIDE.commands.find((c) => c.name === name);
  if (!found) return null;
  const rows = [...found.arguments.map((a) => [a.name, a.help]), ...found.options.map((o) => [label(o), o.help])];
  const width = Math.max(0, ...rows.map(([left]) => left.length));
  return [`${paint.bold("usage:")} ${found.usage}`, "", wrap(found.summary, ""),
    "", paint.bold("arguments and options:"), ...rows.map(([left, help]) => wrap(help, " ".repeat(width + 4)).replace(/^ +/, `  ${left.padEnd(width)}  `)),
    "", paint.bold("examples:"), ...found.examples.map((e) => paint.dim(`  ${e}`)), "",
    found.needs_secret ? "Reads the secret from TECHNAS_SECRET." : "Works without a secret.", ""].join("\n");
}

/** The whole guide, as text. `paint`: the styles of a terminal (titles in bold, code dim). */
export function guideText(paint = NO_STYLE) {
  const g = GUIDE;
  const code = (line) => (line.trim() ? paint.dim(line) : line);
  const out = [paint.bold(`TECHNAS HOSTED BOTS, THE GUIDE (technas ${g.version}, node)`), "", wrap(g.summary, ""), ""];
  const title = (name) => out.push("", paint.bold(name.toUpperCase()), paint.bold("=".repeat(name.length)));

  title("1. From the empty folder to the rollback");
  g.steps.forEach((step, i) => {
    out.push(wrap(step.do, "    ").replace(/^ {4}/, `${String(i + 1).padStart(2)}. `));
    if (step.command) out.push(code(`      ${step.command}`));
  });

  title("2. The bot you write");
  out.push("", ...g.example.split("\n").map((line) => (line ? code(`    ${line}`) : "")), wrap(g.tool_parameters.rule, ""),
    wrap(`Types: ${Object.entries(g.tool_parameters.types).map(([js, schema]) => `${js} (${schema})`).join(", ")}.`, ""));
  for (const cls of g.classes) {
    out.push("", `${paint.bold(cls.name)}: ${cls.constructor}`, wrap(cls.summary, "    "));
    for (const m of cls.members) out.push(`  .${m.signature}`, ...(m.summary ? [wrap(m.summary, "        ")] : []));
  }
  out.push("", "Errors of technas/bot (each message says what is wrong and what to do):", ...g.exceptions.map((e) => wrap(`${e.name}: ${e.summary}`, "  ")));

  title("3. The commands");
  out.push(wrap("Every command takes --json (the result as data) and exits with 0 (worked), 1 (error) or 2 (wrong command line). "
    + "`technas <command> --help` shows one command.", ""),
  wrap(`On a terminal the command draws: colours, steps that tick as they finish, a run shown as a conversation. --no-color: ${COLOR_OPTION.help.slice("no colour. ".length)}. `
    + "In a pipe, a file or CI the same lines are written without any control character.", ""));
  for (const c of g.commands) {
    out.push("", paint.bold(wrap(c.usage.replace(" [-h] [--json] [--no-color]", ""), "        ").replace(/^ {8}/, "")), wrap(c.summary, "    "));
    for (const o of c.options) if (!["--json", "--no-color"].includes(o.flags[0])) out.push(wrap(`${label(o)}: ${o.help}`, "      ").replace(/^ {6}/, "    "));
    out.push(...c.examples.map((e) => code(`    $ ${e}`)));
  }

  title("4. In a WhatsApp flow");
  out.push("import { replyWithFunction, aiWithFunctions } from \"technas/whatsapp\";   (in a step that waits for free text)");
  for (const way of g.flow) out.push(wrap(`${way.want}: ${way.node}. ${way.note}`, "    ").replace(/^ {4}/, "  "));

  title("5. On the server");
  const s = g.server;
  out.push(`Node ${s.node} or Python ${s.python}, ${s.architecture}, ${s.memory_mb} MB.`, `The clock: ${s.clock}.`, wrap(s.packages, ""), wrap(s.module, ""), wrap(s.sdk, ""),
    wrap("When the code crashes, is too slow or answers wrong, the person receives the fallback of the bot: never silence.", ""));

  title("6. The limits");
  out.push(...g.limits.filter((l) => l.text.split(" ").length > 5).map((l) => wrap(l.text, "  ").replace(/^ {2}/, "- ")));

  title("7. Errors and what to do");
  out.push(...g.errors.map((e) => wrap(`${e.code} (${e.where}): ${e.meaning} Do: ${e.fix}.`, "  ").replace(/^ {2}/, "- ")),
    "", "The outcome of a run (technas logs, technas invoke):",
    ...g.outcomes.map((o) => wrap(`${o.outcome}: ${o.meaning}${o.fix ? ` Do: ${o.fix}.` : ""}`, "  ").replace(/^ {2}/, "- ")));

  title("8. From an agent (MCP), and staying up to date");
  out.push(wrap(g.mcp.note, ""), code(`    ${JSON.stringify(g.mcp.config)}`), wrap(g.update.notice, ""), code(`    ${g.update.command}`));

  title("9. The wire format");
  out.push(wrap(g.wire.note, ""), `technas.json: ${JSON.stringify(g.wire["technas.json"])}`, `The manifest sent (written by the Bot): ${JSON.stringify(g.wire.manifest)}`);
  for (const exchange of g.wire.events) out.push(`Receives: ${JSON.stringify(exchange.event)}`, `Answers:  ${JSON.stringify(exchange.answer)}`, wrap(exchange.rules, "          "));
  out.push(`A bare handle receives ctx with: ${g.wire.ctx.join(", ")}.`, "");
  return out.join("\n");
}
