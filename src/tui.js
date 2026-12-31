// What the `technas` command draws on a terminal: colours, steps, conversations, tables, questions.
// No dependency: ANSI sequences written by hand, the keyboard read from stdin in raw mode.
//
// THE CONVENTIONS (the python command draws the same; change one here, change it there):
//
//   check          ✓            a step or a thing that worked (green)
//   cross          ✗            a step that failed (red)
//   warning        !            something to look at (yellow)
//   separator      " · "        between the parts of a state:  ok · v1 · 470 ms
//   a person       Test › text  the name, " › ", what was written; the bot answers as  Bot › text
//   a link         [Button] https://…
//   choices        [ Title ]  [ Title ]
//   a file sent    Test › [image photo.jpg · 120.4 KB] caption      by the person: kind, name, weight
//                  Bot › [image] https://…                           by the bot: kind (and the name of a document),
//                        caption                                     its address, the caption under it
//   a card         Bot › caption                                     drawn by Technas; under it, dim:
//                        card kente-vertical · niveau · B2 · Awa     its model, family, big text and name (a report: its style)
//   a place        Test › [location 6.13, 1.22]
//   a quote              replying to <id>                            six spaces, under the message that quotes
//   a hand-off           handed over to a person of your team        yellow, under the sentence of the hand-off; then, dim,
//                        handed to your team · in production …       what happens next in production (see `handedOver`)
//   a duration           1 h 30, 2 h, 45 min                         how long the bot stays silent (see `span`)
//   spinner        ⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏   one frame every 80 ms, on a terminal only
//   bar            ████░░░░     8 cells
//   ANSI codes     green 32, red 31, yellow 33, dim 2, bold 1, reset 0. Nothing else.
//
//   green = it worked, red = "error:", yellow = a warning or a fallback, dim = hints ("Next: …",
//   durations, paths), bold = names (a bot, a tool, a command to run). No emoji, no heavy frame.
//
// WHEN COLOURS ARE WRITTEN (`colorEnabled`), first rule that matches:
//   1. --json                      never (the output is data, byte for byte)
//   2. TECHNAS_PLAIN=1             never: no colour, no animation, no closing line of a deploy
//   3. NO_COLOR set, or --no-color never
//   4. FORCE_COLOR=1               always
//   5. TERM=dumb, or CI set        never
//   6. the output is not a terminal (a pipe, a file, a program): never
//   7. Windows without a terminal that reads ANSI: never
//   else: yes.
// An animation (spinner, question with arrows) needs a real terminal as well: never in a pipe, in CI,
// with TERM=dumb or with TECHNAS_PLAIN=1. Without colour the same lines are written, without any
// control character.

import { LIMITS } from "./bot.mjs";

export const CHECK = "✓";
export const CROSS = "✗";
export const WARNING = "!";
export const SEPARATOR = " · ";
export const SAYS = "›";
export const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
export const FULL = "█";
export const EMPTY = "░";
export const BAR_CELLS = 8;
export const FRAME_MS = 80;
export const ANSI = Object.freeze({ green: 32, red: 31, yellow: 33, dim: 2, bold: 1, reset: 0 });
/** What the bot is called in a conversation. */
export const BOT = "Bot";
/** The bot when it speaks in a voice call, the one who calls, and the Technas AI. */
export const VOICE = "Bot (voice)";
export const CALLER = "Caller";
export const AI = "AI";
/** What is shown when a conversation or a call goes to a person of the team. */
export const HANDED_OVER = "handed over to a person of your team";
/** What is shown under a hand-off played on this machine, before what happens next in production. */
export const HANDED_TO_TEAM = "handed to your team";
/** The state of a conversation the team has: in `technas handoffs`, and in the margin of `technas chat`. */
export const WITH_TEAM = "with your team";
/** Said under a hand-off for a bot whose team declares `silence: Duration.ZERO`. */
export const NEVER_SILENT = "in production your team is told, and the bot never goes silent for this person";
/** Said, in yellow, when the bot hands a conversation over and declares no team. */
export const NO_TEAM = "no team declared: the account owner is told by e-mail";
/** What is shown under a message that answers one message in particular, before the id of that message. */
export const REPLYING_TO = "replying to";
/** What is shown in place of a file that did not reach the bot, before the reason. */
export const MEDIA_REFUSED = "file refused";
/** What is shown before the coordinates of a place. */
export const LOCATION = "location";
/** How far the lines under a message of the bot are pushed: the width of `Bot › `. */
export const UNDER = " ".repeat(BOT.length + 3);

const ESC = "\u001b";
const ERASE_LINE = `\r${ESC}[2K`;
const given = (value) => value !== undefined && value !== "" && value !== "0";

/** True when the terminal of this Windows machine reads ANSI sequences. Elsewhere: always true. */
const readsAnsi = (env, platform) => platform !== "win32" || Boolean(env.WT_SESSION || env.TERM || env.TERM_PROGRAM || env.ANSICON || env.ConEmuANSI);

/**
 * Are colours written on this stream? See the rules at the top of this file.
 *
 * @param {{ stream?: { isTTY?: boolean }, env?: Record<string, string | undefined>, json?: boolean, noColor?: boolean, platform?: string }} [where]
 */
export function colorEnabled({ stream, env = {}, json = false, noColor = false, platform = process.platform } = {}) {
  if (json || given(env.TECHNAS_PLAIN)) return false;
  if (noColor || (env.NO_COLOR !== undefined && env.NO_COLOR !== "")) return false;
  if (given(env.FORCE_COLOR)) return true;
  if (env.TERM === "dumb" || given(env.CI)) return false;
  return Boolean(stream?.isTTY) && readsAnsi(env, platform);
}

/** May this stream be animated (spinner, line redrawn, question with arrows)? Only a real terminal. */
export function animationEnabled({ stream, env = {}, json = false, platform = process.platform } = {}) {
  if (json || given(env.TECHNAS_PLAIN) || env.TERM === "dumb" || given(env.CI)) return false;
  return Boolean(stream?.isTTY) && readsAnsi(env, platform);
}

/** The closing line of a deploy: never as data, and off with TECHNAS_PLAIN=1. */
export const humorEnabled = ({ env = {}, json = false } = {}) => !json && !given(env.TECHNAS_PLAIN);

/**
 * The five styles. With `on` false each one returns its text unchanged: the plain output is the
 * coloured one minus the sequences.
 *
 * @param {boolean} on
 */
export function painter(on) {
  const style = (code) => (on ? (text) => (text === "" ? "" : `${ESC}[${code}m${text}${ESC}[${ANSI.reset}m`) : (text) => text);
  return Object.freeze({ on, green: style(ANSI.green), red: style(ANSI.red), yellow: style(ANSI.yellow), dim: style(ANSI.dim), bold: style(ANSI.bold) });
}

/** The painter that writes nothing: what a function draws with when no terminal is given. */
export const PLAIN = painter(false);

/** A text without its ANSI sequences. */
// eslint-disable-next-line no-control-regex
export const strip = (text) => String(text).replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");

/** How many columns a text takes once its colours are removed. */
export const width = (text) => [...strip(text)].length;

const pad = (text, columns) => text + " ".repeat(Math.max(0, columns - width(text)));

/** "470 ms" under a second, "3.2 s" above. */
export const duration = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** "120.4 KB" under a megabyte, "1.3 MB" above. */
export const weight = (bytes) => (bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

/** How long, for a person: "1 h 30", "2 h", "45 min". Seconds in; anything above nothing shows one minute. */
export function span(seconds) {
  const minutes = Math.max(1, Math.ceil((Number(seconds) || 0) / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${minutes} min`;
  return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
}

/** A delay of ctx.later, as a person reads it: "30 s" under a minute, else "5 min", "1 h 30". */
export const spanSeconds = (seconds) => (Number(seconds) < 60 ? `${Number(seconds) || 0} s` : span(seconds));

/** The parts of a state, joined: `ok · v1 · 470 ms`. Empty parts are left out. */
export const state = (...parts) => parts.filter((part) => part !== null && part !== undefined && part !== "").join(SEPARATOR);

/** `████░░░░`: how much of `most` is used. Anything above nothing shows one cell. */
export function bar(value, most, cells = BAR_CELLS) {
  const share = most > 0 ? Math.min(1, Math.max(0, value / most)) : 0;
  const full = share === 0 ? 0 : Math.max(1, Math.round(share * cells));
  return FULL.repeat(full) + EMPTY.repeat(cells - full);
}

/** The colour of the outcome of a run: ok green, crash and timeout red, everything else yellow. */
export function outcome(name, paint = PLAIN) {
  const text = String(name ?? "-");
  if (text === "ok") return paint.green(text);
  return ["crash", "timeout", "failed"].includes(text) ? paint.red(text) : paint.yellow(text);
}

/**
 * Rows of [label, value], aligned: dim labels, plain values.
 *
 * @param {Array<[string, string]>} rows
 * @returns {string[]}
 */
export function table(rows, paint = PLAIN, { indent = 2, least = 9 } = {}) {
  const columns = Math.max(least, ...rows.map(([label]) => width(label)));
  return rows.map(([label, value]) => `${" ".repeat(indent)}${paint.dim(pad(label, columns))} ${value}`);
}

/**
 * The files of a folder as a tree. `entries`: [{ path: "boutique/livraison.mjs", note?: "kept (already there)" }].
 *
 * @returns {string[]}
 */
export function tree(root, entries, paint = PLAIN) {
  const top = { children: new Map() };
  for (const { path, note } of entries) {
    let at = top;
    const parts = path.split("/");
    parts.forEach((part, i) => {
      if (!at.children.has(part)) at.children.set(part, { children: new Map(), folder: i < parts.length - 1 });
      at = at.children.get(part);
    });
    at.note = note;
  }
  const lines = [paint.bold(`${root.replace(/[\\/]+$/, "")}/`)];
  const draw = (node, prefix) => {
    const names = [...node.children.keys()];
    names.forEach((name, i) => {
      const child = node.children.get(name);
      const last = i === names.length - 1;
      lines.push(`${paint.dim(prefix + (last ? "└─ " : "├─ "))}${child.folder ? `${name}/` : name}${child.note ? `   ${paint.dim(child.note)}` : ""}`);
      draw(child, prefix + (last ? "   " : "│  "));
    });
  };
  draw(top, "");
  return lines;
}

/** A light frame: a title, then each line behind a thin rule. No box around. */
export const box = (title, lines, paint = PLAIN) => [paint.bold(title), ...lines.map((line) => `${paint.dim("│")} ${line}`)];

// ---- A conversation ------------------------------------------------------------------------------

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const short = (value, most = 120) => {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
};

/** What a person wrote, on one line of a list: line breaks become spaces, 120 characters at most, `-` when empty. */
export const oneLine = (text) => short(String(text ?? "").split(/\s+/).filter(Boolean).join(" ")) || "-";

/** One sentence of one speaker: `Test › text`. The next lines of the same text are aligned under it. */
export function says(who, text, paint = PLAIN) {
  const [first = "", ...rest] = String(text).split(/\r?\n/);
  const under = " ".repeat(width(who) + 3);
  return [`${paint.bold(who)} ${paint.dim(SAYS)} ${first}`, ...rest.map((line) => under + line)];
}

/** A link, as the button the person sees: `[Ouvrir] https://…`. */
export const link = (button, url, paint = PLAIN) => `${paint.bold(`[${button}]`)} ${url}`;

/** A file a person sent: `[image photo.jpg · 120.4 KB]`. A file without a name or a weight shows what is known. */
export const file = (kind, name, bytes, paint = PLAIN) => paint.bold(`[${state([kind, name].filter(Boolean).join(" "), bytes > 0 ? weight(bytes) : "")}]`);

/** A file the bot sends: `[image] https://…`, or `[document facture.pdf] https://…`. */
export const sent = (kind, name, url, paint = PLAIN) => `${paint.bold(`[${[kind, name].filter(Boolean).join(" ")}]`)} ${url}`;

// A latitude or a longitude, without the zeros at its end: `6.13`.
const degrees = (value) => (typeof value === "number" && Number.isFinite(value) ? value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : "?");

/** A place: `[location 6.13, 1.22]`. */
export const place = (latitude, longitude, paint = PLAIN) => paint.bold(`[${LOCATION} ${degrees(latitude)}, ${degrees(longitude)}]`);

/** Under a message that answers one message in particular: `      replying to <id>`. */
export const replying = (id, paint = PLAIN, under = UNDER) => under + paint.dim(`${REPLYING_TO} ${id}`);

/**
 * Under a hand-off played on this machine: what happens next in production, dim, then, in yellow, that the account
 * owner is told when the bot declares no team.
 *
 * @param {{ number?: string | null, pause: string, team?: boolean | null, never?: boolean }} handoff number: the person, digits only;
 *   pause: how long the bot stays silent, as words ("2 hours"); team: false when the bot declares no team; never: true when
 *   the team declares silence: Duration.ZERO
 * @returns {string[]}
 */
export function handedOver({ number = null, pause, team = null, never = false }, paint = PLAIN, under = UNDER) {
  const whom = number ? `+${String(number).replace(/^\++/, "")}` : "<number>";
  return [under + paint.dim(state(HANDED_TO_TEAM, never ? NEVER_SILENT
    : `in production the bot then stays silent for this person for ${pause}, or until: technas handback ${whom}`)),
    ...(team === false ? [under + paint.yellow(NO_TEAM)] : [])];
}

/** Choices, as the buttons the person sees: `[ Oui ]  [ Non ]`. `picked`: the index drawn as selected. */
export const choices = (titles, paint = PLAIN, picked = -1) =>
  titles.map((title, i) => (i === picked ? paint.bold(`[▸${title} ]`) : picked < 0 ? paint.bold(`[ ${title} ]`) : paint.dim(`[ ${title} ]`))).join("  ");

/** The memory of a conversation in one line: `memory · step=waiting_number, order=42`, or `memory · forgotten`. */
export function memory(kept, paint = PLAIN) {
  const fields = isObject(kept) ? Object.entries(kept) : [];
  return paint.dim(state("memory", fields.length ? short(fields.map(([key, value]) => `${key}=${short(value, 40)}`).join(", ")) : "forgotten"));
}

/** `numero=42, detail=court`: the arguments of a tool, in one line. */
const argumentsOf = (given) => (isObject(given) ? Object.entries(given).map(([key, value]) => `${key}=${short(value, 40)}`).join(", ") : "");

/**
 * The keys a caller pressed, as `run`, `invoke` and `chat` show them: `[keys] 1234 #` when the caller ended with #,
 * then nothing more; otherwise how they ended (3 seconds without a key, or the most keys).
 */
function pressed(event, paint) {
  const keys = String(event.keys ?? "");
  if (event.end === "timeout") return `${paint.bold("[keys]")} ${keys || "none"} ${paint.dim("· then 3 s without a key")}`;
  if (event.end === "max") return `${paint.bold("[keys]")} ${keys} ${paint.dim("· the most keys")}`;
  return `${paint.bold("[keys]")} ${keys ? `${keys} #` : "#"}`;
}

/**
 * `Reminder · attempt 2 · {"job":"a1"}`: a reminder asked with ctx.later, now played. Says when nothing it
 * returns can leave (WhatsApp's 24 hours over, or the team has the conversation).
 */
export function due(event, paint = PLAIN) {
  const blocked = event.blocked ?? null;
  const canReply = event.can_reply !== false && !blocked;
  return state(paint.bold("Reminder"), `attempt ${event.attempt || 1}`, short(JSON.stringify(event.data ?? null), 60),
    event.channel === "call" ? "on the call" : "", canReply ? "" : paint.yellow(`nothing is sent (${blocked ?? "window_closed"})`));
}

/**
 * `Callback · {"link":"…"} · data {"job":"a1"}`: a return address asked with ctx.callback, called by a server, or
 * `Callback · expired: nobody called`. Says when nothing it returns can leave.
 */
export function returned(event, paint = PLAIN) {
  const blocked = event.blocked ?? null;
  const canReply = event.can_reply !== false && !blocked;
  const written = (value) => short(JSON.stringify(value ?? null), 60);
  return state(paint.bold("Callback"), event.expired === true ? paint.yellow("expired: nobody called") : written(event.body), `data ${written(event.data)}`,
    (event.attempt || 1) > 1 ? `attempt ${event.attempt}` : "", event.channel === "call" ? "on the call" : "", canReply ? "" : paint.yellow(`nothing is sent (${blocked ?? "window_closed"})`));
}

/** The return addresses an answer claims (`retours`): [seconds before they expire, data, key], in order. */
export const callbacks = (response) => (isObject(response) && Array.isArray(response.retours)
  ? response.retours.filter(isObject).map((one) => [Number(one.expire_s) || 0, one.data ?? null, typeof one.cle === "string" ? one.cle : null]) : []);

/**
 * One dim line per return address an answer claims: `callback waits 1 h · {"job":"a1"}`, and how to play its call
 * here (and its expiry). `onCall`: asked during a call, played with `--channel call`.
 */
export function askedCallbacks(response, paint = PLAIN, command = null, attempt = 1, onCall = false) {
  return callbacks(response).map(([seconds, data]) => {
    const written = JSON.stringify(data);
    const again = `${attempt > 1 ? ` --attempt ${attempt}` : ""}${onCall ? " --channel call" : ""}`;
    const play = command ? ` (play it: ${command} --callback '{"ok":true}' --data '${written}'${again}, or --callback --expired --data '${written}'${again})` : "";
    return paint.dim(`${state(`callback waits ${spanSeconds(seconds)}`, short(written, 60))}${play}`);
  });
}

/** The reminders an answer asks (`plus_tard`): [seconds, data, key], in order. Empty when it asks none. */
export const later = (response) => (isObject(response) && Array.isArray(response.plus_tard)
  ? response.plus_tard.filter(isObject).map((one) => [Number(one.dans_s) || 0, one.data ?? null, typeof one.cle === "string" ? one.cle : null]) : []);

/**
 * One dim line per reminder an answer asks: `reminder in 30 s · {"job":"a1"}`, and how to play it here.
 * `attempt`: the place in the chain of the reminder asked (2 when a reminder asks one). `onCall`: asked during a
 * call, played with `--channel call` (the person still on the line).
 */
export function askedLater(response, paint = PLAIN, command = null, attempt = 1, onCall = false) {
  return later(response).map(([seconds, data]) => {
    const written = JSON.stringify(data);
    const play = command ? ` (play it: ${command} --due '${written}'${attempt > 1 ? ` --attempt ${attempt}` : ""}${onCall ? " --channel call" : ""})` : "";
    return paint.dim(`${state(`reminder in ${spanSeconds(seconds)}`, short(written, 60))}${play}`);
  });
}

/**
 * What the event shows of the one who speaks: a person writing or picking a button, a caller, the AI
 * calling a tool or writing its answer. A call that starts shows nothing: the bot speaks first.
 */
export function asked(event, paint = PLAIN) {
  if (!isObject(event)) return [];
  const text = String(event.text ?? "");
  if (event.type === "connector.tool") return says(AI, `${event.outil ?? "?"}(${argumentsOf(event.arguments)})`, paint);
  if (event.type === "call.start") return [];
  if (event.type === "call.speech") return says(CALLER, text, paint);
  if (event.type === "call.keys") return says(CALLER, pressed(event, paint), paint);
  // Never the image: its size and when it was taken, nothing of what it shows.
  if (event.type === "call.video") {
    const image = isObject(event.image) ? event.image : {};
    return says(CALLER, `camera image ${image.width || 0}×${image.height || 0} at ${Number(event.at) || 0} s`, paint);
  }
  if (event.type === "call.camera") return says(CALLER, `camera ${isObject(event.camera) && event.camera.on === true ? "on" : "off"} at ${Number(event.at) || 0} s`, paint);
  if (event.type === "call.microphone") return says(CALLER, `microphone ${isObject(event.microphone) && event.microphone.on === true ? "on" : "off"} at ${Number(event.at) || 0} s`, paint);
  if (event.type === "call.interrupted") return says(CALLER, `cuts the assistant off at ${Number(event.at) || 0} s`, paint);
  // Your server on the live stream of the call: connected, gone, another client refused, stopped by a person.
  if (event.type === "call.stream_state") {
    const change = isObject(event.stream) ? event.stream : {};
    return [state(paint.bold("Live stream"), String(change.state ?? "?"), change.resumed === true ? "resumed" : "", change.reason ? String(change.reason) : "",
      Number.isInteger(change.duration) ? `${change.duration} s` : "")];
  }
  if (event.type === "call.end") {
    return [state(paint.bold("Call ended"), event.reason ?? "hangup", `${event.duration ?? 0} s`, `${event.turns ?? 0} turns`)];
  }
  if (event.type === "ai.tool_call") return says(AI, `${event.tool ?? "?"}(${argumentsOf(event.arguments)})`, paint);
  if (event.type === "ai.after_reply") return says(AI, String(event.reply ?? ""), paint);
  if (event.type === "ai.unknown") return [...says(event.name || "Test", text, paint), ...says(AI, `does not know (${event.reason ?? "unknown"})`, paint)];
  if (event.type === "task.due") return [due(event, paint)];
  if (event.type === "task.callback") return [returned(event, paint)];
  // A scheduled task of bot.onSchedule: its name, and the try when Technas plays it again.
  if (event.type === "schedule.run") {
    return [state(paint.bold("Scheduled task"), event.schedule ? String(event.schedule) : "the only task of the bot", event.retry ? `retry ${event.retry}` : "")];
  }
  // Meta says what became of a message sent with .track(key): its kind, its key, why it failed.
  if (event.type === "whatsapp.status") {
    const error = isObject(event.error) ? [event.error.code, event.error.title].filter((part) => part != null && part !== "").join(" ") : "";
    return [state(paint.bold("Status"), String(event.status ?? "?"), event.key ? `key ${event.key}` : "", error ? paint.yellow(error) : "")];
  }
  // What the person sent besides words: a file (or the reason it did not come), a place. The caption follows.
  const media = isObject(event.media) ? file(event.media.kind ?? "file", event.media.name, Number(event.media.size) || 0, paint)
    : typeof event.media_refused === "string" ? paint.bold(`[${state(MEDIA_REFUSED, event.media_refused)}]`) : "";
  const where = isObject(event.location) ? place(event.location.latitude, event.location.longitude, paint) : "";
  const written = [media, where, text].filter(Boolean).join(" ");
  const picked = event.choice == null ? "" : `[ ${event.choice} ]`;
  return [...says(event.name || "Test", written && picked ? `${written}  ${picked}` : written || picked, paint),
    ...(isObject(event.reply_to) && typeof event.reply_to.id === "string" ? [replying(event.reply_to.id, paint, " ".repeat((event.name || "Test").length + 3))] : [])];
}

// What is shown when the code of the bot leaves the hand to Technas, by event.
const LEFT = { "ai.before_reply": "left to the Technas AI", "ai.after_reply": "sent as it is", "ai.unknown": "the Technas handover is sent" };

/**
 * The answer of a bot as the person lives it: each message on its line, a link as `[Button] url`,
 * choices as buttons, a hand-off said, the memory in one dim line; the result of a tool as `key: value`.
 * A file the bot sends is `[image] url`, its caption under it; an answer to one message in particular
 * says `replying to <id>` under its first message.
 * In a call, what the voice says is `Bot (voice) › …`, then the written messages it asked for, then
 * how the call goes on. Around the AI: what the bot sends, or what Technas does when it sends nothing;
 * for a tool call, the decision. An answer in a shape Technas does not know is shown as JSON.
 *
 * @param {unknown} response the answer on the wire: { actions, etat }, { contenu, liens }, { dire, fin }, { passer }, { decision }
 * @param {unknown} [event] the event it answers: it tells a call and a step around the AI from a written message
 * @param {{ number?: string | null, pause: string, team?: boolean | null, never?: boolean } | null} [handoff] what to say under a hand-off
 *   (see `handedOver`); null: nothing more
 * @returns {string[]}
 */
export function answered(response, paint = PLAIN, event = null, handoff = null) {
  if (response === null || response === undefined) return [];
  const under = UNDER;
  const raw = () => JSON.stringify(response, null, 2).split("\n");
  if (!isObject(response)) return raw();
  const type = isObject(event) ? event.type : undefined;
  const lines = [];
  const next = () => (isObject(handoff) ? handedOver(handoff, paint, under) : []);
  const links = (list) => {
    for (const one of Array.isArray(list) ? list : []) {
      if (!isObject(one)) continue;
      lines.push(...says(BOT, one.texte ?? "", paint), under + link(one.bouton ?? "", one.url ?? "", paint));
    }
  };
  // The written messages of an answer, one after the other. False: a shape Technas does not know.
  // `quoted`: the id of the message the FIRST of them answers in particular.
  const messages = (actions, quoted = null) => {
    for (const [i, action] of actions.entries()) {
      if (i === 1 && quoted) lines.push(replying(quoted, paint));
      if (!isObject(action)) return false;
      if (action.type === "lien") links([action]);
      // Technas sends it: an invoice in Stars, or a button that opens the page of Technas Pay.
      else if (action.type === "paiement") lines.push(...says(BOT, action.texte ?? "", paint), under + paint.dim(`payment ${action.produit} · ${action.url ? "Technas Pay" : "Telegram Stars"}`));
      else if (action.type === "media") {
        lines.push(...says(BOT, sent(action.genre ?? "file", action.nom, action.url ?? "", paint), paint),
          ...(typeof action.legende === "string" && action.legende ? action.legende.split(/\r?\n/).map((line) => under + line) : []));
      }
      // Drawn by Technas once the code answered: here, what it will say.
      else if (action.type === "carte" || action.type === "rapport") {
        lines.push(...says(BOT, action.legende ?? "", paint), under + paint.dim([action.type === "carte" ? `card ${action.modele}` : `report ${action.style}`,
          ...(action.famille ? [action.famille] : []), action.grand, action.nom].join(" · ")));
      }
      else if (action.type === "choix") {
        const titles = (Array.isArray(action.options) ? action.options : []).map((option) => String(option?.titre ?? option?.id ?? ""));
        // Beyond LIMITS.buttons WhatsApp shows a list: a button that opens one line per choice.
        const notes = (Array.isArray(action.options) ? action.options : []).map((option) => String(option?.description ?? ""));
        lines.push(...says(BOT, action.texte ?? "", paint), ...(titles.length > LIMITS.buttons || notes.some(Boolean)
          ? [under + paint.dim(action.bouton ? `list (${action.bouton}):` : "list:"),
            ...titles.map((title, n) => `${under}  ${n + 1}. ${title}${notes[n] ? paint.dim(`  ${notes[n]}`) : ""}`)]
          : [under + choices(titles, paint)]));
      } else if (action.type === "humain") {
        lines.push(...says(BOT, action.texte ?? "", paint), under + paint.yellow(HANDED_OVER), ...next());
      } else if (action.type === "texte") lines.push(...says(BOT, action.texte ?? "", paint));
      else return false;
    }
    if (actions.length === 1 && quoted) lines.push(replying(quoted, paint));
    return true;
  };
  const quoted = typeof response.citer === "string" && response.citer ? response.citer : null;
  const kept = () => {
    if ("etat" in response) lines.push(memory(response.etat, paint));
    return lines;
  };
  // stream.close(), then new Say(…).show(url): the image shown in the video of the call. Never the whole address: a signed link is a key.
  const shown = () => {
    if (response.flux === "fermer") lines.push(under + paint.yellow("ends the live stream"));
    const image = response.montrer;
    if (image === false) lines.push(under + paint.yellow("takes the image away"));
    else if (isObject(image) && isObject(image.canevas)) {
      // A canvas (technas/canvas): its size and what it holds, never its texts nor its addresses.
      const items = (Array.isArray(image.canevas.elements) ? image.canevas.elements : []).filter(isObject);
      const moving = items.filter((item) => item.type === "horloge" || item.type === "barre").length;
      lines.push(under + paint.yellow("shows ") + `a canvas ${image.canevas.largeur} × ${image.canevas.hauteur}, ${items.length} object${items.length === 1 ? "" : "s"}`
        + (moving ? `, ${moving} moving` : "") + (image.secondes ? ` for ${image.secondes} s` : ""));
    } else if (isObject(image)) {
      const address = String(image.url ?? "").split("?", 1)[0];
      lines.push(under + paint.yellow("shows ") + address.slice(0, 60) + (address.length > 60 ? "…" : "") + (image.secondes ? ` for ${image.secondes} s` : ""));
    }
  };
  if (type === "call.start" || type === "call.speech" || type === "call.keys") {
    if (typeof response.dire !== "string") return raw();
    // Say.silence() and Say.play(url) say no sentence.
    if (response.dire) lines.push(...says(VOICE, response.dire, paint));
    for (const play of Array.isArray(response.jouer) ? response.jouer : []) {
      if (!isObject(play)) continue;
      const url = String(play.url ?? "");
      lines.push(under + paint.yellow("plays ") + url.slice(0, 60) + (url.length > 60 ? "…" : ""), ...(play.apres ? says(VOICE, play.apres, paint) : []));
    }
    shown();
    if (Array.isArray(response.actions) && !messages(response.actions)) return raw();
    if (response.fin === "raccrocher") lines.push(under + paint.yellow("hangs up"));
    else if (response.fin === "humain") lines.push(under + paint.yellow(HANDED_OVER), ...next());
    return kept();
  }
  if (type === "call.video" || type === "call.camera" || type === "call.microphone" || type === "call.interrupted" || type === "call.stream_state") {
    if (!("dire" in response)) {
      if (Object.keys(response).some((key) => key !== "etat" && key !== "profil" && key !== "montrer" && key !== "flux")) return raw();
      lines.push(under + paint.dim("nothing said: the call goes on"));
      shown();
      return kept();
    }
    if (typeof response.dire !== "string" || ![undefined, "raccrocher"].includes(response.fin)) return raw();
    lines.push(...says(VOICE, response.dire, paint));
    shown();
    if (response.fin === "raccrocher") lines.push(under + paint.yellow("hangs up"));
    return kept();
  }
  if (type === "call.end") {
    const actions = response.actions ?? [];
    if (!Array.isArray(actions) || !messages(actions)) return raw();
    if (!actions.length) lines.push(under + paint.dim("nothing sent"));
    return kept();
  }
  if (type === "ai.tool_call") {
    if (response.decision === "permettre") lines.push(`${paint.green(CHECK)} allowed`);
    else if (response.decision === "refuser") lines.push(`${paint.red(CROSS)} ${state("denied", response.raison)}`);
    else if (response.decision === "modifier") lines.push(`${paint.yellow(WARNING)} ${state("replaced", argumentsOf(response.arguments))}`);
    else return raw();
    return kept();
  }
  if ((type === "task.due" || type === "task.callback") && typeof response.dire === "string") {
    // Played during the call: the voice says the sentence, the other messages leave by message.
    lines.push(...says(VOICE, response.dire, paint));
    shown();
    if (Array.isArray(response.actions) && !messages(response.actions)) return raw();
    if (response.fin === "raccrocher") lines.push(under + paint.yellow("hangs up"));
    else if (response.fin === "humain") lines.push(under + paint.yellow(HANDED_OVER), ...next());
    return kept();
  }
  if (type === "task.due" || type === "task.callback") {
    const actions = response.actions ?? [];
    if (!Array.isArray(actions) || !messages(actions, quoted)) return raw();
    if (!actions.length) lines.push(under + paint.dim("nothing sent"));
    else if (event.can_reply === false || event.blocked) lines.push(under + paint.yellow("not sent: the bot cannot write to this person now (the memory is kept)"));
    shown();
    return kept();
  }
  if (type === "schedule.run") {
    // Nobody wrote: the messages the task asks to send, each to its number. They leave only where WhatsApp's 24 hours are open.
    const sends = response.envois ?? [];
    if (Object.keys(response).some((key) => key !== "envois") || !Array.isArray(sends)) return raw();
    if (!sends.length) lines.push(under + paint.dim("nothing sent"));
    for (const send of sends) {
      if (!isObject(send) || !Array.isArray(send.actions)) return raw();
      lines.push(paint.dim(`to +${send.a}`));
      if (!messages(send.actions)) return raw();
    }
    if (sends.length) lines.push(under + paint.dim("in production, each leaves only if that person wrote to this account less than 24 hours ago"));
    return lines;
  }
  if (type === "whatsapp.status") {
    // A status sends nothing: only the memory may change.
    if (Object.keys(response).some((key) => key !== "etat")) return raw();
    lines.push(under + paint.dim("nothing sent"));
    return kept();
  }
  if (type in LEFT && response.passer === true) {
    lines.push(under + paint.dim(LEFT[type]));
    return kept();
  }
  if (Array.isArray(response.actions)) return messages(response.actions, quoted) ? kept() : raw();
  if ("contenu" in response) {
    const content = response.contenu;
    if (typeof content === "string") lines.push(...content.split(/\r?\n/).map((line) => `  ${line}`));
    else if (Array.isArray(content)) lines.push(...content.map((item) => `  - ${short(item)}`));
    else if (isObject(content)) lines.push(...Object.entries(content).map(([key, value]) => `  ${paint.dim(`${key}:`)} ${short(value)}`));
    else return raw();
    links(response.liens);
    return lines;
  }
  return raw();
}

// ---- Steps, live -----------------------------------------------------------------------------------

/**
 * Steps shown one per line. On a terminal (`live`) a spinner turns while the step runs, then the line
 * becomes `✓ label · detail · 212 ms`, or `✗ label` in red when it failed. Elsewhere nothing can be
 * redrawn: the finished lines are held, and `flush()` writes them once the command has worked. A
 * command that fails there writes its error and nothing else, as a program expects.
 *
 * @param {{ stream: { write: Function }, live?: boolean, paint?: ReturnType<typeof painter>, quiet?: boolean, now?: () => number }} options
 *   quiet: write nothing at all (--json)
 */
export function progress({ stream, live = false, paint = PLAIN, quiet = false, now = () => performance.now() }) {
  let running = null;
  const held = [];
  return {
    live: live && !quiet,
    /** Writes the lines held while nothing could be redrawn. */
    flush() {
      for (const text of held.splice(0)) stream.write(text);
    },
    /** Stops the spinner of the step that runs, and erases its line. */
    stop() {
      running?.clear();
    },
    start(label) {
      const began = now();
      let note = "";
      let frame = 0;
      let timer = null;
      const draw = () => stream.write(`${ERASE_LINE}${FRAMES[frame++ % FRAMES.length]} ${label}${note ? SEPARATOR + paint.dim(note) : ""}`);
      if (live && !quiet) {
        draw();
        timer = setInterval(draw, FRAME_MS);
        timer.unref?.();
      }
      const clear = () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
          stream.write(ERASE_LINE);
        }
        if (running === step) running = null;
      };
      const end = (mark, detail, timed) => {
        clear();
        if (quiet) return;
        const text = `${state(`${mark} ${label}`, detail, timed ? paint.dim(duration(now() - began)) : "")}\n`;
        if (live) stream.write(text);
        else held.push(text);
      };
      const step = {
        /** What the spinner says next to the label, while the step runs. */
        note(text) {
          note = String(text ?? "");
        },
        clear,
        done(detail = "", { timed = true } = {}) {
          end(paint.green(CHECK), detail, timed);
        },
        warn(detail = "") {
          end(paint.yellow(WARNING), detail, false);
        },
        fail(detail = "") {
          if (live && !quiet) end(paint.red(CROSS), paint.red(detail), true);
          else clear();
        },
      };
      running = step;
      return step;
    },
  };
}

// ---- The keyboard ----------------------------------------------------------------------------------

const KEYS = { "\r": "enter", "\n": "enter", "\u007f": "backspace", "\b": "backspace", "\u0003": "ctrl-c", "\u0004": "ctrl-d", "\t": "tab" };
const ARROWS = { A: "up", B: "down", C: "right", D: "left" };

/** What a chunk read from a raw terminal holds, key by key: { name } for a named key, { text } for a character. */
export function readKeys(chunk) {
  const keys = [];
  const text = String(chunk);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ESC) {
      if ((text[i + 1] === "[" || text[i + 1] === "O") && text[i + 2] in ARROWS) keys.push({ name: ARROWS[text[i + 2]] });
      // Any other sequence (a function key, a mouse report) is skipped whole.
      const rest = /^(\[[0-9;?]*[ -/]*[@-~]|O.|.)?/.exec(text.slice(i + 1))[0];
      i += rest.length;
    } else if (ch in KEYS) keys.push({ name: KEYS[ch] });
    else if (ch >= " ") {
      const point = String.fromCodePoint(text.codePointAt(i));
      keys.push({ text: point });
      i += point.length - 1;
    }
  }
  return keys;
}

/**
 * The keys typed on a terminal, one at a time. Raw mode is set only when stdin is a terminal; `close`
 * gives the terminal back as it was. Keys typed while nobody waits are kept.
 *
 * @param {any} stdin
 */
export function keyboard(stdin) {
  if (!stdin?.isTTY || typeof stdin.setRawMode !== "function") throw new Error("the keyboard is read on a terminal only");
  const queue = [];
  let waiting = null;
  let ended = false;
  const give = (key) => {
    if (waiting) {
      const resolve = waiting;
      waiting = null;
      resolve(key);
    } else queue.push(key);
  };
  const onData = (chunk) => readKeys(chunk).forEach(give);
  const onEnd = () => {
    ended = true;
    give({ name: "ctrl-d" });
  };
  stdin.setRawMode(true);
  stdin.setEncoding?.("utf8");
  stdin.on("data", onData);
  stdin.on("end", onEnd);
  stdin.resume();
  return {
    /**
     * The next key. After the end of the input: ctrl-d, for ever. `wait`: milliseconds after which `{ name: "woken" }`
     * comes when nothing was typed (a reminder is due).
     */
    next: (wait = null) => {
      if (queue.length) return Promise.resolve(queue.shift());
      if (ended) return Promise.resolve({ name: "ctrl-d" });
      return new Promise((resolve) => {
        if (wait === null) {
          waiting = resolve;
          return;
        }
        const take = (key) => {
          clearTimeout(timer);
          resolve(key);
        };
        const timer = setTimeout(() => {
          if (waiting !== take) return;
          waiting = null;
          resolve({ name: "woken" });
        }, Math.max(0, wait));
        waiting = take;
      });
    },
    close() {
      stdin.off("data", onData);
      stdin.off("end", onEnd);
      stdin.setRawMode(false);
      stdin.pause();
    },
  };
}

/** Thrown when the person leaves a question with Ctrl-C or Ctrl-D. */
export class Cancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "Cancelled";
  }
}

/**
 * A question answered by typing: `? Name (my_bot) `. Enter alone takes the default. `check` returns a
 * sentence when the answer is refused, and the question is asked again.
 *
 * @returns {Promise<string>}
 */
export async function ask(keys, stream, question, { fallback = "", check = () => null, paint = PLAIN } = {}) {
  let typed = "";
  let refused = "";
  const draw = () => stream.write(`${ERASE_LINE}${paint.bold("?")} ${question}${fallback ? ` ${paint.dim(`(${fallback})`)}` : ""} ${typed}${refused && !typed ? paint.yellow(`  ${WARNING} ${refused}`) : ""}`);
  for (;;) {
    draw();
    const key = await keys.next();
    if (key.name === "ctrl-c" || key.name === "ctrl-d") {
      stream.write("\n");
      throw new Cancelled();
    }
    if (key.name === "backspace") typed = [...typed].slice(0, -1).join("");
    else if (key.text) typed += key.text;
    else if (key.name === "enter") {
      const answer = typed.trim() || fallback;
      refused = check(answer) ?? "";
      if (!refused) {
        stream.write(`${ERASE_LINE}${state(`${paint.green(CHECK)} ${question}`, paint.bold(answer))}\n`);
        return answer;
      }
      typed = "";
    }
  }
}

/**
 * A question answered with the arrows: `? Runtime  [▸node ]  [ python ]`. Left, right, up, down and
 * tab move, a digit picks, enter confirms.
 *
 * @param {string[]} options
 * @returns {Promise<number>} the index picked
 */
export async function pick(keys, stream, question, options, { paint = PLAIN, first = 0 } = {}) {
  let at = first;
  for (;;) {
    stream.write(`${ERASE_LINE}${paint.bold("?")} ${question}  ${choices(options, paint, at)}  ${paint.dim("(arrows, then enter)")}`);
    const key = await keys.next();
    if (key.name === "ctrl-c" || key.name === "ctrl-d") {
      stream.write("\n");
      throw new Cancelled();
    }
    if (key.name === "right" || key.name === "down" || key.name === "tab") at = (at + 1) % options.length;
    else if (key.name === "left" || key.name === "up") at = (at + options.length - 1) % options.length;
    else if (key.text && /^[1-9]$/.test(key.text) && Number(key.text) <= options.length) at = Number(key.text) - 1;
    else if (key.name === "enter") {
      stream.write(`${ERASE_LINE}${state(`${paint.green(CHECK)} ${question}`, paint.bold(options[at]))}\n`);
      return at;
    }
  }
}

/**
 * One line of a live conversation: the person types a message, or picks one of the buttons of the last
 * answer (arrows or tab while nothing is typed, then enter). Returns { text }, { choice: index }, or
 * null when the person leaves (Ctrl-C, Ctrl-D). `wakeAt`: a moment (`Date.now()` milliseconds) at which
 * { woken: true } is returned when nothing is typed yet: a reminder is due.
 *
 * @param {string[]} buttons the titles offered, or []
 */
export async function line(keys, stream, who, buttons = [], { paint = PLAIN, wakeAt = null } = {}) {
  let typed = "";
  let at = 0;
  const prompt = `${paint.bold(who)} ${paint.dim(SAYS)} `;
  for (;;) {
    stream.write(`${ERASE_LINE}${prompt}${typed || !buttons.length ? typed : `${choices(buttons, paint, at)}  ${paint.dim("(arrows, enter; or write)")}`}`);
    // Nothing typed yet: a reminder that is due may wake the line. Once a word is started, it waits for enter.
    const key = await keys.next(wakeAt === null || typed ? null : wakeAt - Date.now());
    if (key.name === "woken") {
      stream.write(`${ERASE_LINE}`);
      return { woken: true };
    }
    if (key.name === "ctrl-c" || key.name === "ctrl-d") {
      stream.write(`${ERASE_LINE}`);
      return null;
    }
    if (key.name === "backspace") typed = [...typed].slice(0, -1).join("");
    else if (key.text) typed += key.text;
    else if (!typed && buttons.length && ["right", "down", "tab"].includes(key.name)) at = (at + 1) % buttons.length;
    else if (!typed && buttons.length && ["left", "up"].includes(key.name)) at = (at + buttons.length - 1) % buttons.length;
    else if (key.name === "enter" && typed.trim()) {
      stream.write(`${ERASE_LINE}${prompt}${typed.trim()}\n`);
      return { text: typed.trim() };
    } else if (key.name === "enter" && buttons.length) {
      stream.write(`${ERASE_LINE}${prompt}${choices([buttons[at]], paint)}\n`);
      return { choice: at };
    }
  }
}

/** Lines in a margin, behind a thin rule: the memory and the journal of a live conversation. */
export const margin = (lines, paint = PLAIN) => lines.map((text) => `  ${paint.dim(`│ ${text}`)}`);

/**
 * Everything a command needs to draw, decided once from where it writes.
 *
 * @param {{ stdout: any, stderr: any, stdin?: any, env?: Record<string, string | undefined>, json?: boolean, noColor?: boolean, platform?: string }} where
 */
export function createTui({ stdout, stderr, stdin, env = {}, json = false, noColor = false, platform = process.platform }) {
  const live = animationEnabled({ stream: stdout, env, json, platform });
  return Object.freeze({
    /** The styles of what goes to stdout, and of what goes to stderr. */
    paint: painter(colorEnabled({ stream: stdout, env, json, noColor, platform })),
    paintError: painter(colorEnabled({ stream: stderr, env, json, noColor, platform })),
    /** True when lines may be redrawn: a spinner turns, a question takes the arrows. */
    live,
    /** True when questions may be asked: a terminal on both sides. */
    interactive: live && Boolean(stdin?.isTTY) && typeof stdin?.setRawMode === "function",
    humor: humorEnabled({ env, json }),
    json,
  });
}
