// `technas/bot`: write the code of your bot with objects. No JSON, no magic string.
//
//   import { Bot, Language, Reply, Team, Timezone, t } from "technas/bot";
//
//   const bot = new Bot("suivi_commande", {
//     fallback: "Un conseiller vous répond dans un instant.",
//     team: new Team({ email: "equipe@example.com" }),   // who is told when the bot hands a conversation over (whatsapp too)
//     timezone: Timezone.AFRICA_LOME,          // a constant, never a string: the editor completes it
//     language: Language.FR,
//   });
//
//   bot.onMessage((message, ctx) =>
//     /^\d+$/.test(message.text)
//       ? Reply.text(`Commande ${message.text} : en préparation.`)
//       : Reply.text("Bonjour ! Écrivez votre numéro de commande."));
//
//   bot.tool("etat_commande", {
//     description: "L'état d'une commande, par son numéro.",
//     params: { numero: t.string("Le numéro de la commande") },
//   }, ({ numero }) => ({ numero, etat: "en préparation" }));
//
//   export const handle = bot.handle;      // the one line Technas looks for
//
// Try it without a network or a key: `await bot.testMessage("42")`, `await bot.testTool("etat_commande", { numero: "42" })`.
//
// The same bot can answer voice calls and step in around the Technas AI:
//
//   bot.onCallSpeech((turn, ctx) => new Say("Votre commande part demain."));      // said aloud by the voice
//   bot.onCallKeys((turn, ctx) => new Say(`Commande ${turn.digits} : elle part demain.`));   // the keys the caller pressed
//   bot.onCallVideo({ every: 5 }, (image, ctx) => looks(image.data) ? null : new Say("Regardez l'écran."));   // a video call: the camera
//   bot.onCallCamera((camera, ctx) => camera.on ? null : new Say("Merci de rallumer votre caméra."));         // camera off, or back on
//   bot.onCallMicrophone((microphone, ctx) => microphone.on ? null : new Say("Je ne vous entends plus."));    // microphone muted, or open again
//   bot.onCallInterrupted((interrupted, ctx) => { ctx.state.cut = interrupted.at; });                         // the caller cut the assistant off
//   bot.onCallStream((change, ctx) => (change.state === CallStreamState.STOPPED ? new Say("D'accord.") : null));   // the live stream of the call
//   bot.beforeReply((message, ctx) => (message.text === "horaires" ? Reply.text("Ouvert de 8 h à 18 h.") : undefined));
//   bot.onToolCall((call, ctx) => (call.tool === "rembourser" ? call.deny("Une personne s'en charge.") : call.allow()));
//
// It reads the files people send, and sends files back, answering one message in particular:
//
//   bot.onMedia(async (message, ctx) => {
//     const data = await message.media.download();                  // the bytes of the photo, the voice note, the document
//     return Reply.text("Bien reçu.").quote(message);               // shown as an answer to that message
//   });
//   Reply.image("https://exemple.com/menu.jpg", { caption: "Le menu" }).document("https://exemple.com/facture.pdf", { name: "facture.pdf" });
//
// It answers now and comes back later: `ctx.later({ after: 300, data: { job: "a1" } })` in onMessage asks Technas
// to call `bot.onDue((due, ctx) => …)` back after 300 seconds, with that data. Try it: `await bot.testDue({ job: "a1" })`.
//
// A server of yours that knows how to call back when it is done gets a return address instead:
// `const job = ctx.callback({ expires: 3600, data: { job: "a1" } })` gives `job.url`, a link to keep like a secret; that
// server sends `POST job.url` with a JSON body, nothing else, and `bot.onCallback((result, ctx) => …)` receives a
// CallbackResult (`.body`, `.data`, `.expired`). Try it: `await bot.testCallback({ ok: true }, { data: { job: "a1" } })`.
//
// Both take a `key`: `ctx.later({ after: 30, key: "report" })`; a new one under the same key replaces the one that waits,
// and `ctx.cancel("report")` cancels it (`ctx.cancel()` alone: everything that waits for this person).
//
// Both work during a voice call too (`ctx.later` in onCallSpeech…): while the person is still on the line,
// `due.onCall` is true and the voice says the texts returned, the links and files leave by message. Try it:
// `await bot.testDue({ job: "a1" }, { channel: Channel.CALL })`.
//
// It hears what became of a message it sent: `Reply.text("Question 1 ?").track("q1")`, then
// `bot.onStatus([StatusKind.READ, StatusKind.FAILED], (status, ctx) => { … })` (sent, delivered, read, failed; it
// sends nothing). `read` may never come (read receipts off): never wait for it. `ctx.replyWindowUntil` says until
// when a free message may still go. Try it: `await bot.testStatus(StatusKind.READ, { key: "q1" })`.
//
// It runs on a schedule, with nobody behind it: `bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }),
// { name: "morning" }, async (run, ctx) => { … })`; `ctx.send(number, Reply.text("…"))` writes from it to the people whose
// 24 hours of WhatsApp are open. Try it: `await bot.testSchedule("morning")`.
//
// THIS FILE TRAVELS WITH YOUR CODE: `technas deploy` copies it into the archive, because the hosted
// function has no SDK installed. It imports two modules when it loads, `./db.mjs` (`ctx.db`, `bot.testDb`) and
// `./files.mjs` (`ctx.media`, `bot.testFiles`), which travel next to it and import nothing themselves. Keep it so.
// Two things are loaded later, only when asked for: `new Bot(name, { sdk: true })` loads the whole SDK,
// which then travels too, and `ctx.technas` is its client (payments, AI, WhatsApp…), already connected;
// and a file of THIS machine (a local try, `Media.fromFile`) is read with the file module of Node.

import { Database, Document, MemoryDatabase, databaseFromContext } from "./db.mjs";
import { Files, MemoryFiles, StoredFile, filesFromContext } from "./files.mjs";

const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CHOICE_RE = /^[a-z0-9_]{1,40}$/;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const LANGUAGE_RE = /^[a-z]{2}(-[A-Z]{2})?$/;
// The keys of a phone: what a caller may press during a call.
const KEYS_RE = /^[0-9*#]*$/;
const SDK_SECRET = "TECHNAS_SECRET";
const MESSAGE = "whatsapp.message";
// Every channel sends its messages under its own name: "whatsapp.message", "instagram.message", "messenger.message",
// "telegram.message", "technas_chat.message".
const MESSAGE_SUFFIX = ".message";
const isMessageType = (type) => typeof type === "string" && type.length > MESSAGE_SUFFIX.length && type.endsWith(MESSAGE_SUFFIX);
const TOOL = "connector.tool";
const CALL_START = "call.start";
const CALL_SPEECH = "call.speech";
const CALL_KEYS = "call.keys";
// An image of the caller's camera, during a video call: bot.onCallVideo receives it.
const CALL_VIDEO = "call.video";
// The caller turned the camera off, or back on, during a video call: bot.onCallCamera receives it.
const CALL_CAMERA = "call.camera";
// The caller muted the microphone, or opened it again, during a call, audio or video: bot.onCallMicrophone receives it.
const CALL_MICROPHONE = "call.microphone";
// The caller cut the assistant off, by speaking over it or with a key: bot.onCallInterrupted receives it.
const CALL_INTERRUPTED = "call.interrupted";
// What becomes of the live stream of a call (bot.callStream): bot.onCallStream receives it.
const CALL_STREAM_STATE = "call.stream_state";
// What an answer carries to end the live stream of the call: call.stream.close().
const CLOSE_STREAM = Object.freeze({ flux: "fermer" });
// Never received: in the manifest, it says that the bot asks for the live stream of its calls (bot.callStream).
const CALL_STREAM = "call.stream";
// Never received: in the manifest, it says that the bot shows images in the video of its calls (bot.callShow).
const CALL_SHOW = "call.show";
// Never received: in the manifest, it says that the bot also answers in the groups of Technas Chat (bot.groupChats).
const GROUP_CHATS = "technas_chat.groups";
// Never received: in the manifest, it says that the bot may be invited to the call of a group of Technas Chat
// (bot.groupCalls). Technas then says call.group, call.participants and turn.speaker.
const GROUP_CALLS = "technas_chat.group_calls";
// The id of a person on Technas Chat: `tc-<uuid>`.
const PERSON_PREFIX = "tc-";
// The id of a group on Technas Chat: `tcg-<uuid>`.
const GROUP_PREFIX = "tcg-";
/** A group has two people at least, the bot aside. */
export const MIN_GROUP_SIZE = 2;
/** The name of a group has 80 characters at most. */
export const MAX_GROUP_NAME = 80;
// What an image of the camera is: a JPEG.
const JPEG_MIME = "image/jpeg";
const CALL_END = "call.end";
const BEFORE_REPLY = "ai.before_reply";
const TOOL_CALL = "ai.tool_call";
const AFTER_REPLY = "ai.after_reply";
const UNKNOWN = "ai.unknown";
// A reminder asked with ctx.later: bot.onDue receives it.
const DUE = "task.due";
// A return address asked with ctx.callback was called, or expired: bot.onCallback receives it.
const CALLBACK = "task.callback";
// WhatsApp says what became of a message the bot sent with Reply.….track(key): bot.onStatus receives it.
const STATUS = "whatsapp.status";
// A WhatsApp number, an Instagram account or a Facebook page was just connected with a link: bot.onChannelConnected receives it.
const CHANNEL_CONNECTED = "channel.connected";
// A scheduled task is due: the handler of bot.onSchedule receives it.
const SCHEDULE = "schedule.run";
const ENVELOPE = "envelope.threshold";
// A message or a call went past a limit: bot.onLimit receives it. A limit of calls is nearly reached: bot.onLimitNear.
const LIMIT = "limit.reached";
const LIMIT_NEAR = "limit.near";
// A payment in Telegram Stars (technas/sales), received or given back: bot.onPaid, bot.onRefunded.
const [SALE_PAID, SALE_REFUNDED] = ["sale.paid", "sale.refunded"];
// A conversation joined or left an account: bot.onAccountChange receives it.
const ACCOUNT_CHANGED = "account.changed";
// How long WhatsApp lets a bot write after the last message of the person, less the margin Technas keeps (seconds).
const WINDOW_SECONDS = 24 * 3600 - 15 * 60;
// One e-mail address: something, an @, a host with a dot. No space, no list, no "Name <address>".
const EMAIL_RE = /^[^\s@,;:<>()"]+@[^\s@,;:<>()"]+\.[^\s@,;:<>()".]+$/;
const CALL_REASONS = Object.freeze(["hangup", "silence", "bot", "handoff", "limit", "error"]);
const UNKNOWN_REASONS = Object.freeze(["unknown", "unavailable", "no_credits", "off"]);

/** What Technas accepts. Checked when you build the object, so a mistake never leaves your machine. */
export const LIMITS = Object.freeze({
  /** Actions in one reply. */
  actions: 5,
  /** Characters of one text, of the text of a link, or of a handoff. */
  textLength: 3500,
  /** Links in one reply, or in one tool result. */
  links: 2,
  /** Characters of the button of a link, or of the title of a choice. */
  buttonLength: 20,
  /** Choices under one question: up to `buttons` they are buttons, beyond that a WhatsApp list. */
  choices: 10,
  /** Choices shown as buttons; more are a WhatsApp list (a button that opens one line per choice). A title's 20
   *  characters are UTF-16 units in JavaScript, so it always fits a line of the list (24). */
  buttons: 3,
  /** Characters of the question above the choices. */
  choicesTextLength: 1000,
  /** Characters (UTF-16 units) of the grey line under a choice of a list. */
  listDescription: 72,
  /** Characters (UTF-16 units) of the button that opens a list, when the bot names it. */
  listButton: 20,
  /** Tools on one bot. */
  tools: 8,
  /** Characters of a tool description: least and most. */
  descriptionMin: 10,
  descriptionMax: 600,
  /** Characters of the JSON Schema of one tool's parameters. */
  schemaLength: 4000,
  /** Seconds one run may take: least and most. */
  timeoutMin: 1,
  timeoutMax: 30,
  toolsTimeoutMax: 6,
  /** Characters of the fallback sentence. */
  fallbackLength: 300,
  /** Settings on one bot (`new Setting(...)`), choices of one setting, characters of a text value and of a description. */
  settings: 20,
  settingChoices: 20,
  settingText: 500,
  settingDescription: 200,
  /** Characters of the e-mail address of the team. */
  emailLength: 254,
  /** Hosts declared in `network`. */
  hosts: 20,
  /** Bytes of the conversation state, as JSON. Kept one day. */
  stateBytes: 4096,
  /** Bytes of what the bot keeps of one person (`ctx.profile`), as compact JSON. Kept with no end date. */
  profile: 4096,
  /** Bytes of one answer, as JSON. */
  responseBytes: 64 * 1024,
  /** Characters of what the voice says in one turn of a call. */
  sayLength: 600,
  /** Characters of the greeting of a call: least and most. */
  greetingMin: 3,
  greetingLength: 400,
  /** WhatsApp messages (texts and links) sent during a call turn, or after the call. */
  callActions: 3,
  /** Audio files one Say plays as they are (`Say.play`). */
  plays: 3,
  /** The longest `Say.silence({ wait })`, in seconds. */
  wait: 900,
  /** The longest instructions of `say.live(...)`: what the voice follows while it leads a part of a call. */
  liveInstructions: 4000,
  /** Seconds of `say.live(..., { maxSeconds })`: the shortest and the longest live part. */
  liveSecondsMin: 15,
  liveSecondsMax: 3600,
  /** Seconds of one played file: Technas cuts it there. */
  playSeconds: 180,
  /** Bytes of one played file: a bigger one is not played (the call goes on). */
  playBytes: 10 * 1024 * 1024,
  /** Characters of the address of a played file (a signed link is about 600). */
  playUrlLength: 2048,
  /** `say.show(url, { seconds })`: the shortest and the longest time an image stays, in seconds, and the longest address of an image. */
  showSecondsMin: 1,
  showSecondsMax: 600,
  showUrlLength: 2000,
  /** Choices of one `Menu` of a call; characters of what a choice is called, of a word said for it, of a sentence around the menu; words per choice. */
  menuChoices: 12,
  menuLabel: 120,
  menuWord: 60,
  menuWords: 7,
  menuPhrase: 200,
  /** Seconds without an answer before a menu goes on by itself (least and most), and its readings at most. */
  menuSilenceMin: 3,
  menuSilenceMax: 120,
  menuReadings: 10,
  /** Characters of the reason given to the AI when a tool call is denied. */
  denyLength: 300,
  /** Characters of the instructions added to those of the Technas AI. */
  instructionsLength: 2000,
  /** Seconds one run may take, at most, for a bot that answers calls or steps in around the AI. */
  hooksTimeoutMax: 6,
  /** Tools of a bot built with `calls: Calls.AI`: the same 8 as in writing (our hand-off to your team comes on top). */
  callTools: 8,
  /** Tool calls our AI makes during ONE call led by it (`calls: Calls.AI`), keys pressed included. Past it, it answers with what it has. */
  callToolCalls: 40,
  /** Keys the caller presses in one go, at most: the keys end there (`KeysEnd.MAX`). */
  callKeys: 32,
  /** Seconds without a key that end what the caller presses (`KeysEnd.TIMEOUT`). */
  callKeysSilence: 3,
  /** Seconds between two images of the camera of a video call (`bot.onCallVideo({ every }, …)`): least, most, and when the bot sets nothing. */
  callVideoEveryMin: 1,
  callVideoEveryMax: 60,
  callVideoEvery: 5,
  /** Images a second of the live stream of a call (`bot.callStream({ fps })`): least, most, and when the bot sets nothing. */
  callStreamFpsMin: 1,
  callStreamFpsMax: 15,
  callStreamFps: 5,
  /** Characters of `bot.callStream({ announce })`, obsolete: accepted at any length, and no longer said. */
  callStreamAnnounceMin: 10,
  callStreamAnnounceMax: 300,
  /** Seconds `ctx.later({ after })` waits: least and most (24 hours). Whole seconds. */
  laterMin: 5,
  laterMax: 24 * 3600,
  /** Bytes of the `data` of `ctx.later`, as compact JSON: it comes back as it is, in `due.data`. */
  laterDataBytes: 4096,
  /** `ctx.later` calls in one answer. */
  laterPerReply: 3,
  /** Reminders and return addresses in one chain from one message (`due.attempt` counts them): the 100th cannot ask again. */
  laterChain: 100,
  /** Seconds a chain lives, from the message that started it (24 hours): to give up sooner, count the time yourself. */
  laterChainTime: 24 * 3600,
  /** The shortest delay of a chain: [up to this attempt, seconds]. 5 s up to the 10th, 30 s up to the 30th, 60 s after. Technas pushes a shorter one back. */
  laterIntervals: Object.freeze([Object.freeze([10, 5]), Object.freeze([30, 30]), Object.freeze([100, 60])]),
  /** Reminders waiting at the same time for one person, and for the whole account (adjustable by Technas for your account). Past them the new one is refused. */
  laterPerPerson: 3,
  laterPerAccount: 20,
  /** Characters of a key of `ctx.later`, `ctx.callback` and `ctx.cancel`, among A-Z a-z 0-9 _ . : - */
  key: 64,
  /** Keys `ctx.cancel(...)` names in one answer. */
  cancelKeys: 20,
  /** Times Technas plays a reminder or a return address again when your code fails (`due.retry`, `result.retry`), and after how many seconds. */
  retries: 2,
  retryDelays: Object.freeze([30, 120]),
  /** Scheduled tasks one bot declares (`bot.onSchedule`), and characters of the name of one: a-z, 0-9 and _, a letter first. */
  schedules: 5,
  scheduleName: 32,
  /** Minutes between two runs of one scheduled task, at least. */
  scheduleGapMinutes: 15,
  /** People `ctx.send` writes to in one run of a scheduled task. */
  sendsPerRun: 50,
  /** Minutes: a run missed by more than this (Technas was stopped) is not caught up, the next one plays. */
  scheduleLateMinutes: 60,
  /** Seconds a return address of `ctx.callback({ expires })` waits: least and most (24 hours). Whole seconds. */
  callbackMin: 30,
  callbackMax: 24 * 3600,
  /** Bytes of the `data` of `ctx.callback`, as compact JSON: it comes back as it is, in `result.data`. */
  callbackDataBytes: 4096,
  /** Bytes of the JSON body your server sends to the return address (`result.body`). */
  callbackBodyBytes: 16 * 1024,
  /** `ctx.callback` calls in one answer: Technas prepares two return addresses per run. */
  callbackPerReply: 2,
  /** Return addresses waiting at the same time for one person, and for the whole account (adjustable by Technas for your account). Past them the new one is refused. */
  callbackPerPerson: 3,
  callbackPerAccount: 20,
  /** Files (image, audio, video, document) sent in one reply. Each one counts among the actions. */
  attachments: 3,
  /** Characters of the caption under an image, a video or a document. */
  captionLength: 1000,
  /** Characters of the https address of a file the bot sends. */
  mediaUrlLength: 2000,
  /** Characters of the name of a document the bot sends. */
  mediaNameLength: 200,
  /** Characters of the id of the message a reply quotes. */
  quoteLength: 200,
  /** Bytes of a file a person sends: a heavier one does not reach the bot (`message.mediaRefused`). */
  mediaBytes: 16 * 1024 * 1024,
  /** Seconds the link of a received file lives (`media.expiresAt`). */
  mediaLinkMinutes: 15,
  /** Hours a received file is kept by Technas, then erased. */
  mediaKeptHours: 24,
});

// ---- Errors: what is wrong, then what to do ------------------------------------------------------

/** The parent of every error of this module. `code` is stable: test it, not the message. */
export class BotError extends Error {
  constructor(code, message) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** A reply Technas would refuse: too long, too many actions, a link that is not https… */
export class ReplyError extends BotError {
  constructor(message) {
    super("invalid_reply", message);
  }
}

/** A tool declared wrong, called with wrong arguments, or returning something that cannot be sent. */
export class ToolError extends BotError {
  constructor(message) {
    super("invalid_tool", message);
  }
}

/** The conversation state cannot be kept: not plain data, or more than 4,096 bytes. */
export class StateError extends BotError {
  constructor(message) {
    super("invalid_state", message);
  }
}

/** `ctx.profile` cannot be kept: not JSON, more than 4,096 bytes, or a key named `get` or `clear`. */
export class ProfileError extends BotError {
  constructor(message) {
    super("invalid_profile", message);
  }
}

/** A public page of a share card (`ctx.preuves`) asked without the explicit yes of the person, or for something that has no page. */
export class ProofError extends BotError {
  constructor(message) {
    super("invalid_proof", message);
  }
}

/** A setting declared wrong, or a value it does not allow (in a test on your machine). */
export class SettingError extends BotError {
  constructor(message) {
    super("invalid_setting", message);
  }
}

/**
 * A file a person sent cannot be read. `code` says why: "media_expired" (the link lived its 15 minutes:
 * download the file as soon as the message arrives) or "media_unavailable" (the file could not be reached).
 */
export class MediaError extends BotError {}

/** The name `media.download()` gives when it reads a file: the host of the files refuses a reader without a name. */
export const MEDIA_USER_AGENT = "technas-bot";

/** `ctx.secret(name)` found nothing. `secret` is the name asked, `command` what to run to set it. */
export class MissingSecret extends BotError {
  constructor(secret, botName) {
    const command = `technas secrets set ${botName} ${secret}`;
    super("missing_secret", `The secret ${secret} is not set on ${botName}. Set it with \`${command}\` `
      + `(the value is read on standard input, never typed as an argument). For a local run: \`technas run --secret ${secret}=...\`.`
      + (secret === SDK_SECRET ? " It is the key ctx.technas connects with: `technas deploy` stores it by itself for a bot built with "
        + "{ sdk: true } (unless --no-key), and `technas run` reads it from the TECHNAS_SECRET variable of this machine." : ""));
    this.secret = secret;
    this.command = command;
  }
}

// ---- Small checks shared by the classes below ----------------------------------------------------

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isPlain = (value) => isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const show = (value) => {
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "a function";
  if (value instanceof Promise) return "a Promise (did you forget `await`?)";
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text.length > 60 ? `${text.slice(0, 57)}...` : text;
  } catch {
    return Object.prototype.toString.call(value);
  }
};
const bytes = (text) => {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

// ---- One converter: what your code gives back, as plain data --------------------------------------

const whereOf = (keys) => {
  const path = keys.map((key, i) => (typeof key === "number" ? `[${key}]` : i ? `.${key}` : key)).join("");
  return path ? ` at \`${path}\`` : "";
};

function plain(value, key, job, read = false) {
  if (value === null) return null;
  const type = typeof value;
  if (type === "string" || type === "boolean") return value;
  if (type === "number") return Number.isFinite(value) ? (value === 0 ? 0 : value) : null;
  if (type === "undefined") return undefined;
  if (type === "function") throw job.refuse(`holds a function${whereOf(job.keys)}: a function is not data. Give what it returns, or leave the field out.`);
  if (type === "symbol") throw job.refuse(`holds a symbol${whereOf(job.keys)}: a symbol is not data. Give a text instead, or leave the field out.`);
  // An object that says how it is written (a Date, a Money currency, your own toJSON) is asked first, as JSON does.
  if (!read && typeof value.toJSON === "function") {
    const given = value.toJSON(String(key));
    return plain(given, key, job, given === value);
  }
  if (type === "bigint") {
    throw job.refuse(`holds a bigint${whereOf(job.keys)}: JSON has no number that large. Give Number(value) when it fits, or String(value).`);
  }
  if (value instanceof Number || value instanceof String || value instanceof Boolean) return plain(value.valueOf(), key, job, true);
  if (job.seen.includes(value)) {
    throw job.refuse(`holds a loop${whereOf(job.keys)}: this object is inside itself. Give its id there instead of the whole object.`);
  }
  job.seen.push(value);
  let out;
  if (Array.isArray(value)) {
    out = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) {
      job.keys.push(i);
      out[i] = plain(value[i], i, job) ?? null;                // a hole or undefined in a list is null, as in JSON
      job.keys.pop();
    }
  } else {
    out = {};
    // The fields the object holds itself: what a constructor wrote with `this.name = …`. Nothing inherited, no method.
    for (const name of Object.keys(value)) {
      job.keys.push(name);
      const inner = plain(value[name], name, job);
      job.keys.pop();
      if (inner === undefined) continue;                       // a field left undefined is left out, as in JSON
      if (name === "__proto__") Object.defineProperty(out, name, { value: inner, enumerable: true, writable: true, configurable: true });
      else out[name] = inner;
    }
  }
  job.seen.pop();
  return out;
}

/**
 * A value as plain data, ready to be written as JSON: the ONE rule of every place where your code gives a
 * value back (`new ToolResult(content)`, `new Json(value)` of technas/web).
 *
 * - a text, true, false, null: as they are; a number: as it is (NaN and Infinity become null, as in JSON);
 * - an object with `toJSON` (a Date gives its ISO text, a `Currency` its code): what `toJSON` gives, converted in turn;
 * - a list: each item converted (an item left undefined is null);
 * - any other object, of your own class or not: its own enumerable fields, each converted (a field left
 *   undefined is left out); nothing inherited, no getter of the class, no private field;
 * - a function, a symbol, a bigint, an object that contains itself: refused, with the place where it sits.
 *
 * Always a NEW value: what was given is never changed. `undefined` is given back as it is.
 *
 * @internal
 * @param {unknown} value
 * @param {string} what the start of the sentence of a refusal: "The content of a tool result"
 * @param {(sentence: string) => Error} fail builds the error thrown
 */
export function plainOf(value, what, fail) {
  const job = { keys: [], seen: [], refused: null, refuse: (sentence) => (job.refused = fail(`${what} ${sentence}`)) };
  try {
    return plain(value, "", job);
  } catch (error) {
    if (error === job.refused) throw error;
    if (error instanceof RangeError) throw fail(`${what} is nested too deep to be written as JSON${whereOf(job.keys.slice(0, 5))}: flatten it.`);
    throw fail(`${what} could not be read${whereOf(job.keys)}: a toJSON or a getter of the object failed (${error?.message ?? error}).`);
  }
}

function textOf(Failure, what, value, most) {
  if (typeof value !== "string") throw new Failure(`${what} is a string, received ${show(value)}.`);
  if (!value.trim()) throw new Failure(`${what} is empty: write what the person will read.`);
  if (value.length > most) {
    throw new Failure(`${what} has ${value.length} characters, ${most} at most: shorten it, or split it in two messages.`);
  }
  return value;
}

// A file kept with ctx.media.put IS its address: it goes wherever an address goes.
const addressOf = (url) => (url instanceof StoredFile ? url.url : url);

function httpsOf(Failure, value) {
  let url = null;
  try {
    url = typeof value === "string" && !/\s/.test(value) ? new URL(value) : null;
  } catch { /* not a URL: said below */ }
  if (!url || url.protocol !== "https:" || !value.startsWith("https://")) {
    throw new Failure(`The url of a link starts with https://, received ${show(value)}.`);
  }
  return value;
}

// ---- Constants instead of strings: time zones, languages, AI models -------------------------------

const inCapitals = (name) => (name === "WhatsApp" ? "WHATSAPP" : name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase());

/**
 * Constants, each readable under its name in capitals too, the one of the Python SDK (`Channel.WHATSAPP`). The names of
 * before 0.59.0 (`Channel.WhatsApp`) keep working, and `Object.keys` still lists each constant once. Internal to the SDK.
 */
export function constants(values, nameOf = inCapitals) {
  const all = { ...values };
  for (const [name, value] of Object.entries(values)) {
    const capitals = nameOf(name, value);
    if (!Object.hasOwn(all, capitals)) Object.defineProperty(all, capitals, { value });
  }
  return Object.freeze(all);
}
/** The names in capitals of `constants(…)`, as an error message writes them. Internal to the SDK. */
export const namesOf = (values) => Object.getOwnPropertyNames(values).filter((name) => /^[A-Z][A-Z0-9_]*$/.test(name));

// The IANA time zones, written here once (this file travels alone: nothing is read when it runs).
// Generated from the list of the IANA database, one name per city, by continent.
const ZONES = {
  Africa: "Abidjan Accra Addis_Ababa Algiers Asmara Bamako Bangui Banjul Bissau Blantyre Brazzaville Bujumbura Cairo Casablanca "
    + "Ceuta Conakry Dakar Dar_es_Salaam Djibouti Douala El_Aaiun Freetown Gaborone Harare Johannesburg Juba Kampala Khartoum "
    + "Kigali Kinshasa Lagos Libreville Lome Luanda Lubumbashi Lusaka Malabo Maputo Maseru Mbabane Mogadishu Monrovia Nairobi "
    + "Ndjamena Niamey Nouakchott Ouagadougou Porto-Novo Sao_Tome Tripoli Tunis Windhoek",
  America: "Adak Anchorage Anguilla Antigua Araguaina Argentina/Buenos_Aires Argentina/Catamarca Argentina/Cordoba Argentina/Jujuy "
    + "Argentina/La_Rioja Argentina/Mendoza Argentina/Rio_Gallegos Argentina/Salta Argentina/San_Juan Argentina/San_Luis "
    + "Argentina/Tucuman Argentina/Ushuaia Aruba Asuncion Atikokan Bahia Bahia_Banderas Barbados Belem Belize Blanc-Sablon "
    + "Boa_Vista Bogota Boise Cambridge_Bay Campo_Grande Cancun Caracas Cayenne Cayman Chicago Chihuahua Ciudad_Juarez "
    + "Costa_Rica Creston Cuiaba Curacao Danmarkshavn Dawson Dawson_Creek Denver Detroit Dominica Edmonton Eirunepe "
    + "El_Salvador Fort_Nelson Fortaleza Glace_Bay Goose_Bay Grand_Turk Grenada Guadeloupe Guatemala Guayaquil Guyana Halifax "
    + "Havana Hermosillo Indiana/Indianapolis Indiana/Knox Indiana/Marengo Indiana/Petersburg Indiana/Tell_City Indiana/Vevay "
    + "Indiana/Vincennes Indiana/Winamac Inuvik Iqaluit Jamaica Juneau Kentucky/Louisville Kentucky/Monticello Kralendijk "
    + "La_Paz Lima Los_Angeles Lower_Princes Maceio Managua Manaus Marigot Martinique Matamoros Mazatlan Menominee Merida "
    + "Metlakatla Mexico_City Miquelon Moncton Monterrey Montevideo Montserrat Nassau New_York Nome Noronha "
    + "North_Dakota/Beulah North_Dakota/Center North_Dakota/New_Salem Nuuk Ojinaga Panama Paramaribo Phoenix Port-au-Prince "
    + "Port_of_Spain Porto_Velho Puerto_Rico Punta_Arenas Rankin_Inlet Recife Regina Resolute Rio_Branco Santarem Santiago "
    + "Santo_Domingo Sao_Paulo Scoresbysund Sitka St_Barthelemy St_Johns St_Kitts St_Lucia St_Thomas St_Vincent Swift_Current "
    + "Tegucigalpa Thule Tijuana Toronto Tortola Vancouver Whitehorse Winnipeg Yakutat",
  Antarctica: "Casey Davis DumontDUrville Macquarie Mawson McMurdo Palmer Rothera Syowa Troll Vostok",
  Arctic: "Longyearbyen",
  Asia: "Aden Almaty Amman Anadyr Aqtau Aqtobe Ashgabat Atyrau Baghdad Bahrain Baku Bangkok Barnaul Beirut Bishkek Brunei Chita "
    + "Colombo Damascus Dhaka Dili Dubai Dushanbe Famagusta Gaza Hebron Ho_Chi_Minh Hong_Kong Hovd Irkutsk Jakarta Jayapura "
    + "Jerusalem Kabul Kamchatka Karachi Kathmandu Khandyga Kolkata Krasnoyarsk Kuala_Lumpur Kuching Kuwait Macau Magadan "
    + "Makassar Manila Muscat Nicosia Novokuznetsk Novosibirsk Omsk Oral Phnom_Penh Pontianak Pyongyang Qatar Qostanay "
    + "Qyzylorda Riyadh Sakhalin Samarkand Seoul Shanghai Singapore Srednekolymsk Taipei Tashkent Tbilisi Tehran Thimphu "
    + "Tokyo Tomsk Ulaanbaatar Urumqi Ust-Nera Vientiane Vladivostok Yakutsk Yangon Yekaterinburg Yerevan",
  Atlantic: "Azores Bermuda Canary Cape_Verde Faroe Madeira Reykjavik South_Georgia St_Helena Stanley",
  Australia: "Adelaide Brisbane Broken_Hill Darwin Eucla Hobart Lindeman Lord_Howe Melbourne Perth Sydney",
  Europe: "Amsterdam Andorra Astrakhan Athens Belgrade Berlin Bratislava Brussels Bucharest Budapest Busingen Chisinau Copenhagen "
    + "Dublin Gibraltar Guernsey Helsinki Isle_of_Man Istanbul Jersey Kaliningrad Kirov Kyiv Lisbon Ljubljana London "
    + "Luxembourg Madrid Malta Mariehamn Minsk Monaco Moscow Oslo Paris Podgorica Prague Riga Rome Samara San_Marino Sarajevo "
    + "Saratov Simferopol Skopje Sofia Stockholm Tallinn Tirane Ulyanovsk Vaduz Vatican Vienna Vilnius Volgograd Warsaw "
    + "Zagreb Zurich",
  Indian: "Antananarivo Chagos Christmas Cocos Comoro Kerguelen Mahe Maldives Mauritius Mayotte Reunion",
  Pacific: "Apia Auckland Bougainville Chatham Chuuk Easter Efate Fakaofo Fiji Funafuti Galapagos Gambier Guadalcanal Guam "
    + "Honolulu Kanton Kiritimati Kosrae Kwajalein Majuro Marquesas Midway Nauru Niue Norfolk Noumea Pago_Pago Palau Pitcairn "
    + "Pohnpei Port_Moresby Rarotonga Saipan Tahiti Tarawa Tongatapu Wake Wallis",
};

const constantOf = (name) => name.split(/[/_-]/).map((part) => part[0].toUpperCase() + part.slice(1)).join("");

function fixedOffset(hours) {
  if (!Number.isInteger(hours) || hours < -12 || hours > 14) {
    throw new BotError("invalid_bot", `Timezone.offset takes whole hours from -12 to 14: Timezone.offset(1) is one hour ahead of universal time, received ${show(hours)}. `
      + "For a half hour or daylight saving time, name the city instead, e.g. Timezone.ASIA_KOLKATA.");
  }
  // The norm writes the sign backwards: "Etc/GMT-1" is one hour AHEAD of universal time. Hidden here.
  return hours === 0 ? "UTC" : `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`;
}

/**
 * The time zones a bot may read its clock in: `Timezone.AFRICA_LOME`, `Timezone.EUROPE_PARIS`, `Timezone.UTC`.
 * Each constant is the IANA name of the zone. Prefer a city: it follows daylight saving time.
 * `Timezone.offset(1)` is a fixed offset, one hour ahead of universal time all year: it does not.
 */
export const Timezone = (() => {
  const zones = {};
  for (const [area, cities] of Object.entries(ZONES)) {
    for (const city of cities.split(" ")) zones[constantOf(`${area}/${city}`)] = `${area}/${city}`;
  }
  zones.UTC = "UTC";
  // Not listed with the zones: `Object.values(Timezone)` gives the names only.
  const named = { ...zones };
  Object.defineProperty(named, "offset", { value: fixedOffset });
  for (const zone of Object.values(zones)) {
    const capitals = zone.replace(/[/_-]/g, "_").toUpperCase();
    if (!Object.hasOwn(named, capitals)) Object.defineProperty(named, capitals, { value: zone });
  }
  // The fixed offsets by name, as in Python: `Timezone.UTC_PLUS_1` is `Timezone.offset(1)`.
  for (let hours = -12; hours <= 14; hours += 1) {
    if (hours !== 0) Object.defineProperty(named, `UTC_${hours > 0 ? "PLUS" : "MINUS"}_${Math.abs(hours)}`, { value: fixedOffset(hours) });
  }
  return Object.freeze(named);
})();

/**
 * The languages a bot may speak: `Language.FR`, `Language.EN`, `Language.FR_FR`… Each constant is the code
 * of the language (two letters), with the country when dates and numbers differ ("fr-FR").
 */
export const Language = constants({
  Fr: "fr", En: "en", Pt: "pt", Es: "es", Ar: "ar", De: "de", It: "it", Nl: "nl", Tr: "tr", Ru: "ru", Zh: "zh", Hi: "hi", Ja: "ja", Ko: "ko",
  Id: "id", Vi: "vi", Pl: "pl", Uk: "uk", Ro: "ro", El: "el", He: "he", Fa: "fa", Ur: "ur", Bn: "bn", Th: "th", Ms: "ms",
  // Languages of Africa.
  Ee: "ee", Yo: "yo", Ha: "ha", Ig: "ig", Sw: "sw", Wo: "wo", Bm: "bm", Ff: "ff", Ln: "ln", Am: "am", So: "so", Rw: "rw", Mg: "mg", Zu: "zu",
  Xh: "xh", Af: "af", Tw: "tw", Kg: "kg", Sn: "sn",
  // With the country: how dates and numbers are written there.
  FrFR: "fr-FR", FrTG: "fr-TG", FrBJ: "fr-BJ", FrCI: "fr-CI", FrSN: "fr-SN", FrBF: "fr-BF", FrML: "fr-ML", FrNE: "fr-NE", FrCM: "fr-CM",
  FrGA: "fr-GA", FrCD: "fr-CD", FrMA: "fr-MA", FrBE: "fr-BE", FrCH: "fr-CH", FrCA: "fr-CA",
  EnUS: "en-US", EnGB: "en-GB", EnNG: "en-NG", EnGH: "en-GH", EnKE: "en-KE", EnZA: "en-ZA",
  PtPT: "pt-PT", PtBR: "pt-BR", EsES: "es-ES", EsMX: "es-MX", ArMA: "ar-MA", ArEG: "ar-EG", DeDE: "de-DE", ItIT: "it-IT",
  // The other languages of ISO 639-1, and the other countries.
  AA: "aa", AB: "ab", AE: "ae", AK: "ak", AN: "an", AS: "as", AV: "av", AY: "ay", AZ: "az", BA: "ba", BE: "be", BG: "bg", BI: "bi",
  BO: "bo", BR: "br", BS: "bs", CA: "ca", CE: "ce", CH: "ch", CO: "co", CR: "cr", CS: "cs", CU: "cu", CV: "cv", CY: "cy", DA: "da",
  DV: "dv", DZ: "dz", EO: "eo", ET: "et", EU: "eu", FI: "fi", FJ: "fj", FO: "fo", FY: "fy", GA: "ga", GD: "gd", GL: "gl", GN: "gn",
  GU: "gu", GV: "gv", HO: "ho", HR: "hr", HT: "ht", HU: "hu", HY: "hy", HZ: "hz", IA: "ia", IE: "ie", II: "ii", IK: "ik", IO: "io",
  IS: "is", IU: "iu", JV: "jv", KA: "ka", KI: "ki", KJ: "kj", KK: "kk", KL: "kl", KM: "km", KN: "kn", KR: "kr", KS: "ks", KU: "ku",
  KV: "kv", KW: "kw", KY: "ky", LA: "la", LB: "lb", LG: "lg", LI: "li", LO: "lo", LT: "lt", LU: "lu", LV: "lv", MH: "mh", MI: "mi",
  MK: "mk", ML: "ml", MN: "mn", MR: "mr", MT: "mt", MY: "my", NA: "na", NB: "nb", ND: "nd", NE: "ne", NG: "ng", NN: "nn", NO: "no",
  NR: "nr", NV: "nv", NY: "ny", OC: "oc", OJ: "oj", OM: "om", OR: "or", OS: "os", PA: "pa", PI: "pi", PS: "ps", QU: "qu", RM: "rm",
  RN: "rn", SA: "sa", SC: "sc", SD: "sd", SE: "se", SG: "sg", SI: "si", SK: "sk", SL: "sl", SM: "sm", SQ: "sq", SR: "sr", SS: "ss",
  ST: "st", SU: "su", SV: "sv", TA: "ta", TE: "te", TG: "tg", TI: "ti", TK: "tk", TL: "tl", TN: "tn", TO: "to", TS: "ts", TT: "tt",
  TY: "ty", UG: "ug", UZ: "uz", VE: "ve", VO: "vo", WA: "wa", YI: "yi", ZA: "za", FR_CG: "fr-CG", FR_GN: "fr-GN", FR_MG: "fr-MG",
  EN_CA: "en-CA", EN_AU: "en-AU", EN_IN: "en-IN", PT_AO: "pt-AO", PT_MZ: "pt-MZ", ES_AR: "es-AR", ES_CO: "es-CO", DE_AT: "de-AT",
  DE_CH: "de-CH", NL_NL: "nl-NL", NL_BE: "nl-BE", AR_DZ: "ar-DZ", AR_TN: "ar-TN", AR_SA: "ar-SA", SW_KE: "sw-KE", SW_TZ: "sw-TZ",
  ZH_CN: "zh-CN", ZH_TW: "zh-TW",
}, (name, code) => code.replace("-", "_").toUpperCase());

// ── The countries (19/12/2026) ───────────────────────────────────────────────

/**
 * Each country of the table of the prices: its calling code, the prefixes that read it on a number (the longest wins:
 * "1" is the United States, "1416" Canada), its name in French, English, German, Spanish, Portuguese and Italian, and
 * its time zones (IANA). The hub reads the country of a person with the same table.
 */
const COUNTRY_DATA = {
  AE: ["971", "971", "Émirats arabes unis|United Arab Emirates|Vereinigte Arabische Emirate|Emiratos Árabes Unidos|Emirados Árabes Unidos|Emirati Arabi Uniti", "Asia/Dubai"],
  AF: ["93", "93", "Afghanistan|Afghanistan|Afghanistan|Afganistán|Afeganistão|Afghanistan", "Asia/Kabul"],
  AL: ["355", "355", "Albanie|Albania|Albanien|Albania|Albânia|Albania", "Europe/Tirane"],
  AM: ["374", "374", "Arménie|Armenia|Armenien|Armenia|Armênia|Armenia", "Asia/Yerevan"],
  AO: ["244", "244", "Angola|Angola|Angola|Angola|Angola|Angola", "Africa/Luanda"],
  AR: ["54", "54", "Argentine|Argentina|Argentinien|Argentina|Argentina|Argentina", "America/Argentina/Buenos_Aires America/Argentina/Cordoba America/Argentina/Salta America/Argentina/Jujuy America/Argentina/Tucuman America/Argentina/Catamarca America/Argentina/La_Rioja America/Argentina/San_Juan America/Argentina/Mendoza America/Argentina/San_Luis America/Argentina/Rio_Gallegos America/Argentina/Ushuaia"],
  AT: ["43", "43", "Autriche|Austria|Österreich|Austria|Áustria|Austria", "Europe/Vienna"],
  AU: ["61", "61", "Australie|Australia|Australien|Australia|Austrália|Australia", "Australia/Lord_Howe Antarctica/Macquarie Australia/Hobart Australia/Melbourne Australia/Sydney Australia/Broken_Hill Australia/Brisbane Australia/Lindeman Australia/Adelaide Australia/Darwin Australia/Perth Australia/Eucla"],
  AZ: ["994", "994", "Azerbaïdjan|Azerbaijan|Aserbaidschan|Azerbaiyán|Azerbaijão|Azerbaigian", "Asia/Baku"],
  BD: ["880", "880", "Bangladesh|Bangladesh|Bangladesch|Bangladesh|Bangladesh|Bangladesh", "Asia/Dhaka"],
  BE: ["32", "32", "Belgique|Belgium|Belgien|Bélgica|Bélgica|Belgio", "Europe/Brussels"],
  BF: ["226", "226", "Burkina Faso|Burkina Faso|Burkina Faso|Burkina Faso|Burquina Faso|Burkina Faso", "Africa/Ouagadougou"],
  BG: ["359", "359", "Bulgarie|Bulgaria|Bulgarien|Bulgaria|Bulgária|Bulgaria", "Europe/Sofia"],
  BH: ["973", "973", "Bahreïn|Bahrain|Bahrain|Bahráin|Bahrain|Bahrain", "Asia/Bahrain"],
  BI: ["257", "257", "Burundi|Burundi|Burundi|Burundi|Burundi|Burundi", "Africa/Bujumbura"],
  BJ: ["229", "229", "Benin|Benin|Benin|Benín|Benin|Benin", "Africa/Porto-Novo"],
  BO: ["591", "591", "Bolivie|Bolivia|Bolivien|Bolivia|Bolívia|Bolivia", "America/La_Paz"],
  BR: ["55", "55", "Brésil|Brazil|Brasilien|Brasil|Brasil|Brasile", "America/Noronha America/Belem America/Fortaleza America/Recife America/Araguaina America/Maceio America/Bahia America/Sao_Paulo America/Campo_Grande America/Cuiaba America/Santarem America/Porto_Velho America/Boa_Vista America/Manaus America/Eirunepe America/Rio_Branco"],
  BW: ["267", "267", "Botswana|Botswana|Botsuana|Botsuana|Botsuana|Botswana", "Africa/Gaborone"],
  BY: ["375", "375", "Biélo-Russie|Belarus|Belarus|Bielorrusia|Belarus|Bielorussia", "Europe/Minsk"],
  CA: ["1", "1204 1226 1236 1249 1250 1257 1263 1273 1289 1306 1343 1354 1365 1367 1368 1382 1403 1416 1418 1428 1431 1437 1438 1450 1468 1474 1506 1514 1519 1548 1579 1581 1584 1587 1600 1604 1613 1622 1633 1639 1647 1672 1683 1705 1709 1742 1753 1778 1780 1782 1807 1819 1825 1867 1873 1879 1902 1905 1942", "Canada|Canada|Kanada|Canadá|Canadá|Canada", "America/St_Johns America/Halifax America/Glace_Bay America/Moncton America/Goose_Bay America/Blanc-Sablon America/Toronto America/Iqaluit America/Atikokan America/Winnipeg America/Resolute America/Rankin_Inlet America/Regina America/Swift_Current America/Edmonton America/Cambridge_Bay America/Inuvik America/Vancouver America/Creston America/Dawson_Creek America/Fort_Nelson America/Whitehorse America/Dawson"],
  CG: ["242", "242", "Congo|Congo|Kongo|Congo|Congo - Brazzaville|Congo", "Africa/Brazzaville"],
  CH: ["41", "41", "Suisse|Switzerland|Schweiz|Suiza|Suíça|Svizzera", "Europe/Zurich"],
  CI: ["225", "225", "Côte d'Ivoire|Côte d'Ivoire|Elfenbeinküste|Costa de Marfil|Costa do Marfim|Costa d'Avorio", "Africa/Abidjan"],
  CL: ["56", "56", "Chili|Chile|Chile|Chile|Chile|Cile", "America/Santiago America/Coyhaique America/Punta_Arenas Pacific/Easter"],
  CM: ["237", "237", "Cameroun|Cameroon|Kamerun|Camerún|República dos Camarões|Camerun", "Africa/Douala"],
  CN: ["86", "86", "Chine|China|China|China|China|Cina", "Asia/Shanghai Asia/Urumqi"],
  CO: ["57", "57", "Colombie|Colombia|Kolumbien|Colombia|Colômbia|Colombia", "America/Bogota"],
  CR: ["506", "506", "Costa Rica|Costa Rica|Costa Rica|Costa Rica|Costa Rica|Costa Rica", "America/Costa_Rica"],
  CZ: ["420", "420", "République Tchèque|Czech Republic|Tschechische Republik|Chequia|República Tcheca|Repubblica Ceca", "Europe/Prague"],
  DE: ["49", "49", "Allemagne|Germany|Deutschland|Alemania|Alemanha|Germania", "Europe/Berlin Europe/Busingen"],
  DK: ["45", "45", "Danemark|Denmark|Dänemark|Dinamarca|Dinamarca|Danimarca", "Europe/Copenhagen"],
  DO: ["1", "1809 1829 1849", "République Dominicaine|Dominican Republic|Dominikanische Republik|República Dominicana|República Dominicana|Repubblica Dominicana", "America/Santo_Domingo"],
  DZ: ["213", "213", "Algérie|Algeria|Algerien|Argelia|Argélia|Algeria", "Africa/Algiers"],
  EC: ["593", "593", "Équateur|Ecuador|Ecuador|Ecuador|Equador|Ecuador", "America/Guayaquil Pacific/Galapagos"],
  EG: ["20", "20", "Égypte|Egypt|Ägypten|Egipto|Egito|Egitto", "Africa/Cairo"],
  ER: ["291", "291", "Érythrée|Eritrea|Eritrea|Eritrea|Eritreia|Eritrea", "Africa/Asmara"],
  ES: ["34", "34", "Espagne|Spain|Spanien|España|Espanha|Spagna", "Europe/Madrid Africa/Ceuta Atlantic/Canary"],
  ET: ["251", "251", "Éthiopie|Ethiopia|Äthiopien|Etiopía|Etiópia|Etiopia", "Africa/Addis_Ababa"],
  FI: ["358", "358", "Finlande|Finland|Finnland|Finlandia|Finlândia|Finlandia", "Europe/Helsinki"],
  FR: ["33", "33", "France|France|Frankreich|Francia|França|Francia", "Europe/Paris"],
  GA: ["241", "241", "Gabon|Gabon|Gabun|Gabón|Gabão|Gabon", "Africa/Libreville"],
  GB: ["44", "44", "Royaume-Uni|United Kingdom|Vereinigtes Königreich|Reino Unido|Reino Unido|Regno Unito", "Europe/London"],
  GE: ["995", "995", "Géorgie|Georgia|Georgien|Georgia|Geórgia|Georgia", "Asia/Tbilisi"],
  GH: ["233", "233", "Ghana|Ghana|Ghana|Ghana|Gana|Ghana", "Africa/Accra"],
  GM: ["220", "220", "Gambie|Gambia|Gambia|Gambia|Gâmbia|Gambia", "Africa/Banjul"],
  GR: ["30", "30", "Grèce|Greece|Griechenland|Grecia|Grécia|Grecia", "Europe/Athens"],
  GT: ["502", "502", "Guatemala|Guatemala|Guatemala|Guatemala|Guatemala|Guatemala", "America/Guatemala"],
  GW: ["245", "245", "Guinée-Bissau|Guinea-Bissau|Guinea-Bissau|Guinea-Bissau|Guiné Bissau|Guinea Bissau", "Africa/Bissau"],
  HK: ["852", "852", "Hong-Kong|Hong Kong|Hongkong|Hong Kong|Hong Kong, Região Admin. Especial da China|Hong Kong", "Asia/Hong_Kong"],
  HN: ["504", "504", "Honduras|Honduras|Honduras|Honduras|Honduras|Honduras", "America/Tegucigalpa"],
  HR: ["385", "385", "Croatie|Croatia|Kroatien|Croacia|Croácia|Croazia", "Europe/Zagreb"],
  HT: ["509", "509", "Haïti|Haiti|Haiti|Haití|Haiti|Haiti", "America/Port-au-Prince"],
  HU: ["36", "36", "Hongrie|Hungary|Ungarn|Hungría|Hungria|Ungheria", "Europe/Budapest"],
  ID: ["62", "62", "Indonésie|Indonesia|Indonesien|Indonesia|Indonésia|Indonesia", "Asia/Jakarta Asia/Pontianak Asia/Makassar Asia/Jayapura"],
  IE: ["353", "353", "Irlande|Ireland|Irland|Irlanda|Irlanda|Irlanda", "Europe/Dublin"],
  IL: ["972", "972", "Israël|Israel|Israel|Israel|Israel|Israele", "Asia/Jerusalem"],
  IN: ["91", "91", "Inde|India|Indien|India|Índia|India", "Asia/Kolkata"],
  IQ: ["964", "964", "Irak|Iraq|Irak|Iraq|Iraque|Iraq", "Asia/Baghdad"],
  IT: ["39", "39", "Italie|Italy|Italien|Italia|Itália|Italia", "Europe/Rome"],
  JM: ["1", "1658 1876", "Jamaïque|Jamaica|Jamaika|Jamaica|Jamaica|Giamaica", "America/Jamaica"],
  JO: ["962", "962", "Jordanie|Jordan|Jordanien|Jordania|Jordânia|Giordania", "Asia/Amman"],
  JP: ["81", "81", "Japon|Japan|Japan|Japón|Japão|Giappone", "Asia/Tokyo"],
  KE: ["254", "254", "Kenya|Kenya|Kenia|Kenia|Quênia|Kenya", "Africa/Nairobi"],
  KH: ["855", "855", "Cambodge|Cambodia|Kambodscha|Camboya|Camboja|Cambogia", "Asia/Phnom_Penh"],
  KW: ["965", "965", "Koweit|Kuwait|Kuwait|Kuwait|Kuwait|Kuwait", "Asia/Kuwait"],
  KZ: ["7", "76 77", "Kazakhstan|Kazakhstan|Kasachstan|Kazajstán|Casaquistão|Kazakhstan", "Asia/Almaty Asia/Qyzylorda Asia/Qostanay Asia/Aqtobe Asia/Aqtau Asia/Atyrau Asia/Oral"],
  LA: ["856", "856", "Laos|Laos|Laos|Laos|República Popular Democrática do Laos|Laos", "Asia/Vientiane"],
  LB: ["961", "961", "Liban|Lebanon|Libanon|Líbano|Líbano|Libano", "Asia/Beirut"],
  LK: ["94", "94", "Sri Lanka|Sri Lanka|Sri Lanka|Sri Lanka|Sri Lanka|Sri Lanka", "Asia/Colombo"],
  LR: ["231", "231", "Liberia|Liberia|Liberia|Liberia|Libéria|Liberia", "Africa/Monrovia"],
  LS: ["266", "266", "Lesotho|Lesotho|Lesotho|Lesoto|Lesoto|Lesotho", "Africa/Maseru"],
  LT: ["370", "370", "Lithuanie|Lithuania|Litauen|Lituania|Lituânia|Lituania", "Europe/Vilnius"],
  LV: ["371", "371", "Lettonie|Latvia|Lettland|Letonia|Letônia|Lettonia", "Europe/Riga"],
  LY: ["218", "218", "Libye|Libya|Libyen|Libia|Líbia|Libia", "Africa/Tripoli"],
  MA: ["212", "212", "Maroc|Morocco|Marokko|Marruecos|Marrocos|Marocco", "Africa/Casablanca"],
  MD: ["373", "373", "Moldavie|Moldova|Moldau|Moldavia|Moldávia|Moldavia", "Europe/Chisinau"],
  MG: ["261", "261", "Madagascar|Madagascar|Madagaskar|Madagascar|Madagascar|Madagascar", "Indian/Antananarivo"],
  MK: ["389", "389", "Macédoine|Macedonia|Mazedonien|Macedonia|Macedônia|Macedonia", "Europe/Skopje"],
  ML: ["223", "223", "Mali|Mali|Mali|Malí|Mali|Mali", "Africa/Bamako"],
  MN: ["976", "976", "Mongolie|Mongolia|Mongolei|Mongolia|Mongólia|Mongolia", "Asia/Ulaanbaatar Asia/Hovd"],
  MR: ["222", "222", "Mauritanie|Mauritania|Mauretanien|Mauritania|Mauritânia|Mauritania", "Africa/Nouakchott"],
  MW: ["265", "265", "Malawi|Malawi|Malawi|Malaui|Malawi|Malawi", "Africa/Blantyre"],
  MX: ["52", "52", "Mexique|Mexico|Mexiko|México|México|Messico", "America/Mexico_City America/Cancun America/Merida America/Monterrey America/Matamoros America/Chihuahua America/Ciudad_Juarez America/Ojinaga America/Mazatlan America/Bahia_Banderas America/Hermosillo America/Tijuana"],
  MY: ["60", "60", "Malaisie|Malaysia|Malaysia|Malasia|Malásia|Malaysia", "Asia/Kuala_Lumpur Asia/Kuching"],
  MZ: ["258", "258", "Mozambique|Mozambique|Mosambik|Mozambique|Moçambique|Mozambico", "Africa/Maputo"],
  NA: ["264", "264", "Namibie|Namibia|Namibia|Namibia|Namíbia|Namibia", "Africa/Windhoek"],
  NE: ["227", "227", "Niger|Niger|Niger|Níger|Níger|Niger", "Africa/Niamey"],
  NG: ["234", "234", "Nigéria|Nigeria|Nigeria|Nigeria|Nigéria|Nigeria", "Africa/Lagos"],
  NI: ["505", "505", "Nicaragua|Nicaragua|Nicaragua|Nicaragua|Nicarágua|Nicaragua", "America/Managua"],
  NL: ["31", "31", "Pays-Bas|Netherlands|Niederlande|Holanda|Holanda|Paesi Bassi", "Europe/Amsterdam"],
  NO: ["47", "47", "Norvège|Norway|Norwegen|Noruega|Noruega|Norvegia", "Europe/Oslo"],
  NP: ["977", "977", "Népal|Nepal|Nepal|Nepal|Nepal|Nepal", "Asia/Kathmandu"],
  NZ: ["64", "64", "Nouvelle-Zélande|New Zealand|Neuseeland|Nueva Zelanda|Nova Zelândia|Nuova Zelanda", "Pacific/Auckland Pacific/Chatham"],
  OM: ["968", "968", "Oman|Oman|Oman|Omán|Omã|Oman", "Asia/Muscat"],
  PA: ["507", "507", "Panama|Panama|Panama|Panamá|Panamá|Panama", "America/Panama"],
  PE: ["51", "51", "Pérou|Peru|Peru|Perú|Peru|Perù", "America/Lima"],
  PG: ["675", "675", "Papouasie-Nouvelle-Guinée|Papua New Guinea|Papua-Neuguinea|Papúa New Guinea|Papua-Nova Guiné|Papua Nuova Guinea", "Pacific/Port_Moresby Pacific/Bougainville"],
  PH: ["63", "63", "Philippines|Philippines|Philippinen|Filipinas|Filipinas|Filippine", "Asia/Manila"],
  PK: ["92", "92", "Pakistan|Pakistan|Pakistan|Paquistán|Paquistão|Pakistan", "Asia/Karachi"],
  PL: ["48", "48", "Pologne|Poland|Polen|Polonia|Polônia|Polonia", "Europe/Warsaw"],
  PR: ["1", "1787 1939", "Porto Rico|Puerto Rico|Puerto Rico|Puerto Rico|Porto Rico|Puerto Rico", "America/Puerto_Rico"],
  PT: ["351", "351", "Portugal|Portugal|Portugal|Portugal|Portugal|Portogallo", "Europe/Lisbon Atlantic/Madeira Atlantic/Azores"],
  PY: ["595", "595", "Paraguay|Paraguay|Paraguay|Paraguay|Paraguai|Paraguay", "America/Asuncion"],
  QA: ["974", "974", "Qatar|Qatar|Katar|Qatar|Catar|Qatar", "Asia/Qatar"],
  RO: ["40", "40", "Roumanie|Romania|Rumänien|Rumania|Romênia|Romania", "Europe/Bucharest"],
  RS: ["381", "381", "Serbie|Serbia|Serbien|Serbia|Sérvia|Serbia", "Europe/Belgrade"],
  RU: ["7", "7", "Russie|Russia|Russland|Rusia|Rússia|Russia", "Europe/Kaliningrad Europe/Moscow Europe/Kirov Europe/Volgograd Europe/Astrakhan Europe/Saratov Europe/Ulyanovsk Europe/Samara Asia/Yekaterinburg Asia/Omsk Asia/Novosibirsk Asia/Barnaul Asia/Tomsk Asia/Novokuznetsk Asia/Krasnoyarsk Asia/Irkutsk Asia/Chita Asia/Yakutsk Asia/Khandyga Asia/Vladivostok Asia/Ust-Nera Asia/Magadan Asia/Sakhalin Asia/Srednekolymsk Asia/Kamchatka Asia/Anadyr"],
  RW: ["250", "250", "Rwanda|Rwanda|Ruanda|Ruanda|Ruanda|Ruanda", "Africa/Kigali"],
  SA: ["966", "966", "Arabie saoudite|Saudi Arabia|Saudi-Arabien|Arabia Saudita|Arábia Saudita|Arabia Saudita", "Asia/Riyadh"],
  SD: ["249", "249", "Soudan|Sudan|Sudan|Sudán|Sudão|Sudan", "Africa/Khartoum"],
  SE: ["46", "46", "Suède|Sweden|Schweden|Suecia|Suécia|Svezia", "Europe/Stockholm"],
  SG: ["65", "65", "Singapour|Singapore|Singapur|Singapur|Cingapura|Singapore", "Asia/Singapore"],
  SI: ["386", "386", "Slovénie|Slovenia|Slowenien|Eslovenia|Eslovênia|Slovenia", "Europe/Ljubljana"],
  SK: ["421", "421", "Slovaquie|Slovakia|Slowakei|Eslovaquia|Eslováquia|Slovacchia", "Europe/Bratislava"],
  SL: ["232", "232", "Sierra Leone|Sierra Leone|Sierra Leone|Sierra Leona|Serra Leoa|Sierra Leone", "Africa/Freetown"],
  SN: ["221", "221", "Sénégal|Senegal|Senegal|Senegal|Senegal|Senegal", "Africa/Dakar"],
  SO: ["252", "252", "Somalie|Somalia|Somalia|Somalia|Somália|Somalia", "Africa/Mogadishu"],
  SS: ["211", "211", "Sud-Soudan|South Sudan|Südsudan|Sudán del Sur|South Sudan|Sudan del Sud", "Africa/Juba"],
  SV: ["503", "503", "El Salvador|El Salvador|El Salvador|El Salvador|El Salvador|El Salvador", "America/El_Salvador"],
  SZ: ["268", "268", "Swaziland|Swaziland|Swasiland|Suazilandia|Suazilândia|Swaziland", "Africa/Mbabane"],
  TD: ["235", "235", "Tchad|Chad|Tschad|Chad|Chade|Ciad", "Africa/Ndjamena"],
  TG: ["228", "228", "Togo|Togo|Togo|Togo|Togo|Togo", "Africa/Lome"],
  TH: ["66", "66", "Thaïlande|Thailand|Thailand|Tailandia|Tailândia|Thailandia", "Asia/Bangkok"],
  TJ: ["992", "992", "Tadjikistan|Tajikistan|Tadschikistan|Tayikistán|Tadjiquistão|Tagikistan", "Asia/Dushanbe"],
  TM: ["993", "993", "Turkménistan|Turkmenistan|Turkmenistan|Turkmenistán|Turcomenistão|Turkmenistan", "Asia/Ashgabat"],
  TN: ["216", "216", "Tunisie|Tunisia|Tunesien|Túnez|Tunísia|Tunisia", "Africa/Tunis"],
  TR: ["90", "90", "Turquie|Turkey|Türkei|Turquía|Turquia|Turchia", "Europe/Istanbul"],
  TW: ["886", "886", "Taiwan|Taiwan|Taiwan|Taiwán|Taiwan|Taiwan", "Asia/Taipei"],
  TZ: ["255", "255", "Tanzanie|Tanzania|Tansania|Tanzania|Tanzânia|Tanzania", "Africa/Dar_es_Salaam"],
  UA: ["380", "380", "Ukraine|Ukraine|Ukraine|Ucrania|Ucrânia|Ucraina", "Europe/Simferopol Europe/Kyiv"],
  UG: ["256", "256", "Ouganda|Uganda|Uganda|Uganda|Uganda|Uganda", "Africa/Kampala"],
  US: ["1", "1", "États-Unis|United States|Vereinigte Staaten von Amerika|Estados Unidos|Estados Unidos|Stati Uniti", "America/New_York America/Detroit America/Kentucky/Louisville America/Kentucky/Monticello America/Indiana/Indianapolis America/Indiana/Vincennes America/Indiana/Winamac America/Indiana/Marengo America/Indiana/Petersburg America/Indiana/Vevay America/Chicago America/Indiana/Tell_City America/Indiana/Knox America/Menominee America/North_Dakota/Center America/North_Dakota/New_Salem America/North_Dakota/Beulah America/Denver America/Boise America/Phoenix America/Los_Angeles America/Anchorage America/Juneau America/Sitka America/Metlakatla America/Yakutat America/Nome America/Adak Pacific/Honolulu"],
  UY: ["598", "598", "Uruguay|Uruguay|Uruguay|Uruguay|Uruguai|Uruguay", "America/Montevideo"],
  UZ: ["998", "998", "Ouzbékistan|Uzbekistan|Usbekistan|Uzbekistán|Uzbequistão|Uzbekistan", "Asia/Samarkand Asia/Tashkent"],
  VE: ["58", "58", "Vénézuela|Venezuela|Venezuela|Venezuela|Venezuela|Venezuela", "America/Caracas"],
  VN: ["84", "84", "Vietnam|Vietnam|Vietnam|Vietnam|Vietnã|Vietnam", "Asia/Ho_Chi_Minh"],
  YE: ["967", "967", "Yémen|Yemen|Jemen|Yemen|Iêmen|Yemen", "Asia/Aden"],
  ZA: ["27", "27", "Afrique du Sud|South Africa|Südafrika|Sudáfrica|África do Sul|Sudafrica", "Africa/Johannesburg"],
  ZM: ["260", "260", "Zambie|Zambia|Sambia|Zambia|Zâmbia|Zambia", "Africa/Lusaka"],
  ZW: ["263", "263", "Zimbabwe|Zimbabwe|Simbabwe|Zimbabue|Zimbábue|Zimbabwe", "Africa/Harare"],
};
const NAME_LANGUAGES = ["fr", "en", "de", "es", "pt", "it"];
const COUNTRY_BUILT_HERE = Symbol("country");

/**
 * One country: `Country.TG`. It IS its ISO code (`String(Country.TG) === "TG"`, `JSON.stringify` gives "TG") and knows
 * `nameIn(Language.FR)`, `timezones` (Timezone constants), `callingCode`. In French: `nomEn`, `fuseaux`, `indicatif`.
 * Never built with new: `Country.fromPhone("+22890…")` or a `Country` constant.
 */
export class CountryCode extends String {
  constructor(code, token) {
    if (token !== COUNTRY_BUILT_HERE) throw new TypeError("A country is a Country constant (Country.TG) or Country.fromPhone(\"+228…\"), never built with new.");
    super(code);
    Object.freeze(this);
  }
  /** The two letters. */
  get code() { return this.valueOf(); }
  /** The name for a person: `Country.BR.nameIn(Language.FR)` is "Brésil". English for a language other than fr, en, de, es, pt, it. */
  nameIn(language) {
    if (typeof language !== "string" || !Object.values(Language).includes(language)) {
      throw new TypeError(`Country.nameIn(Language.FR): a Language constant (got ${JSON.stringify(language)}).`);
    }
    const at = NAME_LANGUAGES.indexOf(language.slice(0, 2).toLowerCase());
    return COUNTRY_DATA[this.code][2].split("|")[at < 0 ? 1 : at];
  }
  /** `nameIn` in French: `Pays.BR.nomEn(Language.FR)`. */
  nomEn(langue) { return this.nameIn(langue); }
  /** The time zones of the country, as Timezone constants: `[Timezone.AFRICA_LOME]` for Country.TG. */
  get timezones() { return Object.freeze(COUNTRY_DATA[this.code][3].split(" ").filter((z) => Object.values(Timezone).includes(z))); }
  /** `timezones` in French. */
  get fuseaux() { return this.timezones; }
  /** The calling code, without "+": "228" for Country.TG. */
  get callingCode() { return COUNTRY_DATA[this.code][0]; }
  /** `callingCode` in French. */
  get indicatif() { return this.callingCode; }
  toJSON() { return this.code; }
  [Symbol.for("nodejs.util.inspect.custom")]() { return `Country.${this.code}`; }
}

/**
 * The countries, by their ISO code: `Country.TG`. The same table as the prices: the country of a person is read on
 * their calling code, `Country.fromPhone("+22890000000") === Country.TG`. `Pays` in French
 * (`Pays.depuisLeNumero(…)`).
 */
export const Country = (() => {
  const all = {};
  for (const code of Object.keys(COUNTRY_DATA)) all[code] = new CountryCode(code, COUNTRY_BUILT_HERE);
  const fromPhone = (number) => {
    if (typeof number !== "string") throw new TypeError(`Country.fromPhone(number): the number as written, "+22890000000" (got ${JSON.stringify(number)}).`);
    if (/\p{L}/u.test(number)) return null;   // "telegram-22890…", "tc-0b6e…": the id of a channel, not a number
    const digits = number.replace(/\D/g, "");
    let best = null;
    let size = 0;
    for (const [code, [, prefixes]] of Object.entries(COUNTRY_DATA)) {
      for (const prefix of prefixes.split(" ")) if (prefix.length > size && digits.startsWith(prefix)) { best = code; size = prefix.length; }
    }
    return best ? all[best] : null;
  };
  // Not listed with the countries: `Object.values(Country)` gives the countries only.
  Object.defineProperty(all, "fromPhone", { value: fromPhone });
  Object.defineProperty(all, "depuisLeNumero", { value: fromPhone });
  return Object.freeze(all);
})();
/** `Country` in French: `Pays.TG`. */
export const Pays = Country;

/**
 * What a person of a refused country gets (`bot.countries(…, { refusalMessage })`): `new CountryMessage("Sorry, we do not
 * deliver to {country} yet.", { times: 1 })`, or `CountryMessage.silent()` for nothing. `{country}`: the name of their
 * country in their language. Without it, Technas sends its own apology once a day, in the language of the person. Each
 * one is a service message, at the price of that country. `new MessageDePays("Désolé, {pays}…", { fois: 1 })` in French.
 */
export class CountryMessage {
  constructor(text, { times = 1 } = {}) {
    if (text === COUNTRY_BUILT_HERE) {
      this.text = null; this.times = 1; this.isSilent = true;
    } else {
      if (typeof text !== "string" || !text.trim() || text.trim().length > 1000) {
        throw new RangeError("CountryMessage(text) is a text of 1 to 1000 characters; CountryMessage.silent() sends nothing.");
      }
      if (!Number.isInteger(times) || times < 1 || times > 5) throw new RangeError(`CountryMessage(text, { times }) is a whole number from 1 to 5 (got ${times}).`);
      this.text = text.trim(); this.times = times; this.isSilent = false;
    }
    Object.freeze(this);
  }
  /** No answer to a refused country: the message is only logged. */
  static silent() { return new this(COUNTRY_BUILT_HERE); }
  toWire() { return this.isSilent ? { silence: true } : { texte: this.text, fois: this.times }; }
}

/** `CountryMessage` in French: `new MessageDePays("Nous ne livrons pas encore {pays}.", { fois: 1 })`, `MessageDePays.silence()`. */
export class MessageDePays extends CountryMessage {
  constructor(texte, { fois = 1 } = {}) { super(texte, { times: fois }); }
  static silence() { return this.silent(); }
}

/** The person who wrote: `ctx.user.phone`, `ctx.user.country` (a Country, or null). `pays` / `telephone` in French. */
export class User {
  constructor(phone, country = null) {
    this.phone = phone;
    this.country = country;
    Object.freeze(this);
  }
  get pays() { return this.country; }
  get telephone() { return this.phone; }
  /** From an event of Technas: its `from` and `country`; null when nobody wrote. */
  static fromEvent(event) {
    const phone = event?.from;
    if (typeof phone !== "string" || !phone) return null;
    const given = event.country;
    return new User(phone, typeof given === "string" && Object.prototype.hasOwnProperty.call(Country, given) ? Country[given] : Country.fromPhone(phone));
  }
}

// ── The limits of a bot: messages, calls and call minutes, per person and for the whole bot (0.27.0) ─────────────

/** The period of a limit. A limit of a bot takes `Period.DAY` or `Period.MONTH`. */
export const Period = Object.freeze({ MINUTE: "minute", HOUR: "hour", DAY: "day", MONTH: "month" });

/** Who a limit counts: each person (`LimitScope.USER`) or everybody together (`LimitScope.BOT`). */
export const LimitScope = Object.freeze({ USER: "user", BOT: "bot" });

/**
 * The most a limit may say, by scope, measure and period: the caps Technas keeps against abuse. You declare from 1 up
 * to the cap; without a declaration, the cap applies to calls (and the protection of Technas to messages).
 */
export const LIMIT_CAPS = Object.freeze({
  [LimitScope.USER]: Object.freeze({
    messages: Object.freeze({ [Period.DAY]: 1_000_000, [Period.MONTH]: 1_000_000 }),
    calls: Object.freeze({ [Period.DAY]: 20, [Period.MONTH]: 200 }),
    callMinutes: Object.freeze({ [Period.DAY]: 120, [Period.MONTH]: 1200 }),
  }),
  [LimitScope.BOT]: Object.freeze({
    calls: Object.freeze({ [Period.DAY]: 2000, [Period.MONTH]: 30_000 }),
    callMinutes: Object.freeze({ [Period.DAY]: 6000, [Period.MONTH]: 100_000 }),
  }),
});
/** The longest one call may last, in minutes: `new MaxCallDuration({ minutes })` goes from 1 to this. */
export const MAX_CALL_DURATION_MIN = 30;
/** The most alerts `bot.limits(..., { callAlerts })` takes. */
export const MAX_CALL_ALERTS = 5;
/** The most `ctx.limits.grant(person, { ... })` gives at once, and the most grants in one answer. */
export const MAX_GRANT = 1_000_000;
export const MAX_GRANTS = 20;

const PERIOD_WIRE = Object.freeze({ [Period.DAY]: "jour", [Period.MONTH]: "mois" });
const MEASURE_WIRE = Object.freeze({ messages: "messages", calls: "appels", callMinutes: "minutes" });
const SETTING_OF_LIMIT = Object.freeze({ [Period.DAY]: "messages_per_day", [Period.MONTH]: "messages_per_month" });
const spell = (n) => n.toLocaleString("en-US");

// One limit: exactly one measure the scope knows, a whole number from 1 to its cap, per day or per month.
function limitOf(self, name, scope, given) {
  const measures = Object.keys(LIMIT_CAPS[scope]);
  const form = `new ${name}({ ${measures.join(" | ")}: n, per: Period.DAY | Period.MONTH })`;
  if (!isPlain(given)) throw new TypeError(`${form}: an object of options (got ${show(given)}).`);
  const { per = Period.DAY, adjustable = true, setting, ...rest } = given;
  const named = Object.keys(rest).filter((key) => rest[key] !== undefined);
  if (named.length !== 1 || !measures.includes(named[0])) {
    throw new TypeError(`${form}: exactly one of ${measures.join(", ")} (got ${named.length ? named.join(", ") : "none"}).`);
  }
  if (per !== Period.DAY && per !== Period.MONTH) throw new RangeError(`${name}({ per }) is Period.DAY or Period.MONTH (got ${show(per)}).`);
  const [measure] = named;
  const most = LIMIT_CAPS[scope][measure][per];
  if (!Number.isInteger(rest[measure]) || rest[measure] < 1 || rest[measure] > most) {
    throw new RangeError(`${name}({ ${measure} }) per ${per} is a whole number from 1 to ${spell(most)} (got ${show(rest[measure])}).`);
  }
  const counted = scope === LimitScope.USER && measure === "messages";
  if (typeof adjustable !== "boolean") throw new TypeError(`${name}({ adjustable }) is true or false (got ${show(adjustable)}).`);
  if (setting !== undefined && !counted) throw new TypeError(`${name}({ setting }) names the setting of a limit of messages per person; this limit has none.`);
  if (setting !== undefined && !adjustable) throw new TypeError(`${name}({ adjustable: false }) is a limit without a setting: remove \`setting\`.`);
  if (setting !== undefined && typeof setting !== "string") throw new TypeError(`${name}({ setting }) is the name of a setting (got ${show(setting)}).`);
  for (const key of Object.keys(MEASURE_WIRE)) self[key] = key === measure ? rest[measure] : null;
  self.per = per;
  self.scope = scope;
  // A limit of messages per person is also a setting of the bot, unless it is fixed in the code (adjustable: false).
  self.adjustable = counted && adjustable;
  self.setting = self.adjustable ? (setting ?? SETTING_OF_LIMIT[per]) : null;
  Object.freeze(self);
}

function limitToWire(limit) {
  const measure = Object.keys(MEASURE_WIRE).find((key) => limit[key] !== null);
  return { [MEASURE_WIRE[measure]]: limit[measure], periode: PERIOD_WIRE[limit.per], ...(limit.scope === LimitScope.BOT ? { portee: "bot" } : {}),
    ...(limit.setting ? { reglage: limit.setting } : {}) };
}

/**
 * A limit YOU put on each person: `new PerUser({ messages: 50, per: Period.DAY })`, `new PerUser({ calls: 3, per: Period.DAY })`,
 * `new PerUser({ callMinutes: 60, per: Period.MONTH })`. One measure per object. Calls: 20 a day and 200 a month at most;
 * call minutes: 120 a day and 1,200 a month at most. The day and the month are those of the conversation.
 * Past it the message or the call does not reach your handlers: `bot.onLimit` receives it.
 * A limit of messages is also a setting of the bot (`messages_per_day`, `messages_per_month`, or `setting`): the owner
 * changes it without deploying. `new PerUser({ messages: 500, per: Period.DAY, adjustable: false })` fixes it in the
 * code instead: no setting, so it takes none of the 20 settings of the bot.
 */
export class PerUser {
  constructor(options) { limitOf(this, "PerUser", LimitScope.USER, options); }
  /** As the hub reads it, in the manifest of a bot. */
  toWire() { return limitToWire(this); }
}

/**
 * A limit on ALL the calls of the bot, everybody together: `new PerBot({ calls: 500, per: Period.DAY })` or
 * `new PerBot({ callMinutes: 2000, per: Period.MONTH })`. Calls: 2,000 a day and 30,000 a month at most; call minutes:
 * 6,000 a day and 100,000 a month at most.
 */
export class PerBot {
  constructor(options) { limitOf(this, "PerBot", LimitScope.BOT, options); }
  toWire() { return limitToWire(this); }
}

/** The longest one call lasts: `new MaxCallDuration({ minutes: 10 })`, from 1 to 30. A minute before, the voice says so. */
export class MaxCallDuration {
  constructor({ minutes } = {}) {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_CALL_DURATION_MIN) {
      throw new RangeError(`MaxCallDuration({ minutes }) is a whole number from 1 to ${MAX_CALL_DURATION_MIN} (got ${show(minutes)}).`);
    }
    this.minutes = minutes;
    Object.freeze(this);
  }
}

/** The languages a `LimitMessage` may be written in: the ones Technas writes `{reprise}` in. */
export const LIMIT_MESSAGE_LANGUAGES = Object.freeze([Language.FR, Language.EN, Language.DE, Language.ES, Language.PT, Language.IT]);

const LIMIT_MESSAGE_BUILT_HERE = Symbol("LimitMessage.perLanguage");
const limitText = (text) => typeof text === "string" && text.trim().length >= 1 && text.trim().length <= 1000;
const limitTimes = (times, where) => {
  if (!Number.isInteger(times) || times < 1 || times > 5) throw new RangeError(`${where} is a whole number from 1 to 5 (got ${times}).`);
  return times;
};

/**
 * What a person gets past a limit, without writing a function: `new LimitMessage("See you tomorrow!", { times: 1 })`.
 * `times` (1 to 5): how many times one person gets it in a period; then silence. A `bot.onLimit` comes first. This
 * refusal does not count in the limit of the person. The text is sent AS IT IS to everybody, whatever their language:
 * only `{reprise}` (the time they may come back, at their time) is written in the language of the person.
 *
 * One text per language of the person, for `message` and `callMessage` of `bot.limits`:
 *
 *     LimitMessage.perLanguage(new Map([[Language.FR, "Tu pourras me rappeler {reprise}."],
 *       [Language.EN, "You can call me again {reprise}."]]), { default: "Call me again {reprise}.", times: 1 })
 *
 * The languages: `Language.FR`, `En`, `De`, `Es`, `Pt`, `It` (`LIMIT_MESSAGE_LANGUAGES`). The language of a person is
 * the one of their profile, else the one of the country of their number, else the one of the bot. `default` is sent
 * in the languages you did not write; without it they get the sentence of Technas, translated.
 * `new MessageDeLimite("À demain !", { fois: 1 })` and `MessageDeLimite.parLangue(textes, { defaut, fois })` in French.
 */
export class LimitMessage {
  constructor(text, { times = 1 } = {}, built = null) {
    if (built?.key === LIMIT_MESSAGE_BUILT_HERE) {
      this.text = built.text;
      this.texts = built.texts;
    } else {
      if (!limitText(text)) throw new RangeError("LimitMessage(text) is a text of 1 to 1000 characters.");
      this.text = text.trim();
      this.texts = null;
    }
    this.times = built?.key === LIMIT_MESSAGE_BUILT_HERE ? built.times : limitTimes(times, "LimitMessage(text, { times })");
    Object.freeze(this);
  }

  /**
   * One text per language of the person: `LimitMessage.perLanguage(new Map([[Language.FR, "…"], [Language.EN, "…"]]),
   * { default: "…", times: 1 })`. `texts`: a Map whose keys are `Language` constants among `LIMIT_MESSAGE_LANGUAGES`,
   * one entry at least, each text of 1 to 1000 characters. `default`: the text of the other languages.
   */
  static perLanguage(texts, options = {}) {
    const where = "LimitMessage.perLanguage(new Map([[Language.FR, \"...\"], [Language.EN, \"...\"]]), { default, times })";
    if (!(texts instanceof Map)) throw new TypeError(`${where}: the texts are a Map of Language constants to texts (got ${show(texts)}).`);
    if (!isPlain(options)) throw new TypeError(`${where}: the options are { default, times } (got ${show(options)}).`);
    const unknown = Object.keys(options).find((key) => !["default", "times"].includes(key));
    if (unknown) throw new TypeError(`${where}: the options are default and times (got ${unknown}).`);
    if (!texts.size) throw new RangeError(`${where}: one language at least.`);
    const written = {};
    for (const [language, text] of texts) {
      if (!LIMIT_MESSAGE_LANGUAGES.includes(language)) {
        throw new RangeError(`${where}: a language is Language.FR, Language.EN, Language.DE, Language.ES, Language.PT or Language.IT (got ${show(language)}).`);
      }
      if (!limitText(text)) throw new RangeError(`${where}: the text in "${language}" is a text of 1 to 1000 characters.`);
      written[language] = text.trim();
    }
    const fallback = options.default;
    if (fallback !== undefined && !limitText(fallback)) throw new RangeError(`${where}: default is a text of 1 to 1000 characters.`);
    const sorted = Object.freeze(Object.fromEntries(Object.entries(written).sort(([a], [b]) => (a < b ? -1 : 1))));
    return new this(null, {}, { key: LIMIT_MESSAGE_BUILT_HERE, text: fallback === undefined ? null : fallback.trim(),
      texts: sorted, times: limitTimes(options.times ?? 1, "LimitMessage.perLanguage(texts, { times })") });
  }

  /** True when the message has one text per language (`LimitMessage.perLanguage`). */
  get isPerLanguage() { return this.texts !== null; }

  toWire() {
    if (this.texts === null) return { texte: this.text, fois: this.times };
    return { ...(this.text === null ? {} : { texte: this.text }), textes: { ...this.texts }, fois: this.times };
  }
}

/** `LimitMessage` in French: `new MessageDeLimite("À demain !", { fois: 1 })`, `MessageDeLimite.parLangue(textes, { defaut, fois })`. */
export class MessageDeLimite extends LimitMessage {
  constructor(texte, { fois = 1 } = {}, built = null) { super(texte, { times: fois }, built); }
  /** `perLanguage` in French: `MessageDeLimite.parLangue(new Map([[Language.FR, "…"]]), { defaut: "…", fois: 1 })`. */
  static parLangue(textes, options = {}) {
    if (!isPlain(options)) throw new TypeError(`MessageDeLimite.parLangue(textes, { defaut, fois }): the options are { defaut, fois } (got ${show(options)}).`);
    const unknown = Object.keys(options).find((key) => !["defaut", "fois"].includes(key));
    if (unknown) throw new TypeError(`MessageDeLimite.parLangue(textes, { defaut, fois }): the options are defaut and fois (got ${unknown}).`);
    return this.perLanguage(textes, { ...(options.defaut === undefined ? {} : { default: options.defaut }), ...(options.fois === undefined ? {} : { times: options.fois }) });
  }
  get estParLangue() { return this.isPerLanguage; }
}

const wholeOr = (value, otherwise) => (typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : otherwise);
const oneOf = (constants, value, otherwise) => (Object.values(constants).includes(value) ? value : otherwise);

// What `limit` of an event says: the measure (messages, calls, callMinutes), its value, the period and the scope.
function limitGiven(event) {
  const given = isObject(event.limit) ? event.limit : {};
  return {
    messages: wholeOr(given.messages, null), calls: wholeOr(given.calls, null), callMinutes: wholeOr(given.call_minutes, null),
    period: oneOf(Period, given.period, Period.DAY), scope: oneOf(LimitScope, given.scope, LimitScope.USER),
    channel: oneOf(Channel, event.channel, Channel.WHATSAPP),
    resetsAt: new Date(wholeOr(event.resets_at, Math.floor(Date.now() / 1000)) * 1000),
  };
}

/**
 * What `bot.onLimit` receives: a message or a call went past a limit and was not served.
 *
 * `channel`: `Channel.WHATSAPP` (a message) or `Channel.CALL` (a call, refused before it was answered);
 * `scope`: `LimitScope.USER` (the limit of this person) or `LimitScope.BOT` (the limit of the whole bot);
 * `messages`, `calls`, `callMinutes`: the limit reached, under its measure (the two others are null); `value` is that number;
 * `period`: `Period.DAY` or `Period.MONTH`; `count`: what was counted in the period; `resetsAt`: a `Date`, when it starts again;
 * `first`: true for the first refusal of the period (answer then, stay quiet after, if you like);
 * `reprise`: when the person may come back, at THEIR time and in their language, ready to send (« demain à partir de 1 h
 * (heure de Paris) »), or null; `localResume()` always gives a text. `message`: what the person wrote (null for a call);
 * `sender`: their number; `callId`: the call refused (null for a message).
 */
export class LimitHit {
  constructor(event, message = null) {
    Object.assign(this, limitGiven(event));
    this.value = this.messages ?? this.calls ?? this.callMinutes ?? 0;
    this.count = wholeOr(event.count, 0);
    this.first = event.first !== false;
    this.reprise = typeof event.reprise === "string" && event.reprise ? event.reprise : null;
    this.message = message;
    this.sender = typeof event.from === "string" ? event.from : "";
    this.callId = typeof event.call === "string" ? event.call : null;
    Object.freeze(this);
  }
  /** True when a CALL was refused: what you return is written to the person, if WhatsApp's 24 hours are open. */
  get onCall() { return this.channel === Channel.CALL; }
  /** When the person may come back, at their time and in their language: `reprise`, or the UTC time without it. */
  localResume() { return this.reprise ?? `${this.resetsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`; }
  /** `localResume()` in French. */
  repriseLocale() { return this.localResume(); }
}

/**
 * What `bot.onLimitNear` receives: a limit of calls crossed one of the alerts of `bot.limits(..., { callAlerts: [80, 95] })`.
 *
 * `percent`: the alert crossed; `limit`: the limit itself, a number, under its measure in `calls` or `callMinutes` too;
 * `used` and `remaining`: counted in the period, and what is left; `period`, `scope`, `channel`, `resetsAt`: as in a
 * `LimitHit`; `sender`: the person whose call crossed it.
 */
export class LimitNear {
  constructor(event) {
    Object.assign(this, limitGiven(event));
    this.limit = this.messages ?? this.calls ?? this.callMinutes ?? 0;
    this.percent = wholeOr(event.percent, 0);
    this.used = wholeOr(event.used, 0);
    this.remaining = wholeOr(event.remaining, Math.max(0, this.limit - this.used));
    this.sender = typeof event.from === "string" ? event.from : "";
    Object.freeze(this);
  }
}

/**
 * One period of a person's limit of messages, as Technas counted it with the message being answered:
 * `ctx.limits.usage(Period.DAY)`. `used` (this message included), `limit`, `remaining`, `resetsAt` (a `Date`).
 */
export class Usage {
  constructor({ used, limit, remaining, resetsAt }) {
    this.used = used;
    this.limit = limit;
    this.remaining = remaining;
    this.resetsAt = resetsAt;
    Object.freeze(this);
  }
  /** @internal What the event says of one period, or null when no limit of that period applies. */
  static fromWire(raw) {
    if (!isObject(raw)) return null;
    const whole = [raw.used, raw.limit, raw.remaining, raw.resets_at];
    if (whole.some((n) => typeof n !== "number" || !Number.isFinite(n))) return null;
    const [used, limit, remaining] = whole.map(Math.trunc);
    return new Usage({ used, limit, remaining, resetsAt: new Date(raw.resets_at * 1000) });
  }
}

const grantsOf = new WeakMap();
const usageOf = new WeakMap();
const PERSON_RE = /^\+?[0-9]{6,20}$/;
// What `ctx.limits.grant` takes, and the key of `accorder` each one becomes: a whole number, or true / false.
const GRANTS = Object.freeze({
  messages: ["messages", "count"], unlimited: ["illimite", "switch"], revoke: ["retirer", "only true"],
  calls: ["appels", "count"], callMinutes: ["minutes_d_appel", "count"], unlimitedCalls: ["appels_illimites", "switch"],
  revokeCalls: ["retirer_appels", "only true"],
});

/**
 * `ctx.limits`: lift YOUR limits for one person, from a handler of a conversation (`bot.onMessage`, `bot.onLimit`,
 * `bot.onDue`, `bot.onCallback`, a call handler). One thing per grant:
 *
 *     ctx.limits.grant(message.sender, { messages: 100 });        // 100 messages more, used past the limits
 *     ctx.limits.grant(hit.sender, { calls: 2 });                 // two calls more
 *     ctx.limits.grant(hit.sender, { callMinutes: 30 });          // thirty minutes of call more
 *     ctx.limits.grant(hit.sender, { unlimitedCalls: true });     // no call limit for this person (false: the limits again)
 *     ctx.limits.revokeCalls(hit.sender);                         // back to the call limits, what was granted is erased
 *
 * `unlimited` and `revoke(person)` are the same for messages. Applied when Technas accepts the answer. What is granted
 * is kept 400 days. The limit of the whole bot (`PerBot`) and the anti-abuse cap of Technas stay above.
 */
export class Limits {
  constructor(usage = null) {
    grantsOf.set(this, { asked: [], refused: null });
    const given = isObject(usage) ? usage : {};
    usageOf.set(this, { [Period.DAY]: Usage.fromWire(given.day), [Period.MONTH]: Usage.fromWire(given.month) });
  }

  /**
   * What the person who writes used of the limit of messages of `per` (`Period.DAY` or `Period.MONTH`), this message
   * included: a `Usage` (`.used`, `.limit`, `.remaining`, `.resetsAt`), or null when no limit of that period applies,
   * or outside `bot.onMessage`. E.g. warn at the last one:
   *
   *     const left = ctx.limits.usage(Period.DAY);
   *     if (left && left.remaining === 0) reply = reply.text("C'était votre dernier message du jour.");
   *
   * @param {string} [per]
   * @returns {Usage | null}
   */
  usage(per = Period.DAY) {
    if (per !== Period.DAY && per !== Period.MONTH) throw new BotError("invalid_bot", `ctx.limits.usage(per) is Period.DAY or Period.MONTH (got ${show(per)}).`);
    return usageOf.get(this)[per];
  }

  grant(person, given) {
    const kept = grantsOf.get(this);
    if (kept.refused) throw new BotError("invalid_bot", kept.refused);
    const number = typeof person === "string" ? person : person?.sender ?? person?.phone;
    if (typeof number !== "string" || !PERSON_RE.test(number)) {
      throw new BotError("invalid_bot", `ctx.limits: the person is a number, digits only, e.g. message.sender (got ${show(number)}).`);
    }
    const named = isPlain(given) ? Object.keys(given).filter((key) => given[key] !== undefined) : [];
    if (named.length !== 1 || !(named[0] in GRANTS)) {
      throw new BotError("invalid_bot", `ctx.limits.grant(person, { calls: 2 }): exactly one of ${Object.keys(GRANTS).join(", ")} (got ${named.length ? named.join(", ") : show(given)}).`);
    }
    const [name] = named;
    const [key, kind] = GRANTS[name];
    const value = given[name];
    if (kind === "count" && !(Number.isInteger(value) && value >= 1 && value <= MAX_GRANT)) {
      throw new BotError("invalid_bot", `ctx.limits.grant(person, { ${name} }) is a whole number from 1 to ${spell(MAX_GRANT)} (got ${show(value)}).`);
    }
    if (kind === "switch" && typeof value !== "boolean") throw new BotError("invalid_bot", `ctx.limits.grant(person, { ${name} }) is true or false (got ${show(value)}).`);
    if (kind === "only true" && value !== true) throw new BotError("invalid_bot", `ctx.limits.grant(person, { ${name}: true }): only true (got ${show(value)}).`);
    if (kept.asked.length >= MAX_GRANTS) throw new BotError("invalid_bot", `ctx.limits: ${MAX_GRANTS} grants at most in one answer.`);
    kept.asked.push(Object.freeze({ de: number.replace(/^\+/, ""), [key]: value }));
  }

  /** Back to the limits of messages for this person: unlimited lifted, messages granted erased. */
  revoke(person) { this.grant(person, { revoke: true }); }
  /** Back to the limits of calls for this person: unlimited lifted, calls and minutes granted erased. */
  revokeCalls(person) { this.grant(person, { revokeCalls: true }); }
  /** What this handler asked, in order, as Technas receives it (`accorder`). */
  get granted() { return Object.freeze(grantsOf.get(this).asked.map((grant) => ({ ...grant }))); }
}


/**
 * The AI models of Technas, for `ctx.technas.llm.chat({ model: Model.FAST, … })` in a bot built with
 * `{ sdk: true }`. The same names as `Model` of the `technas` package.
 */
export const Model = Object.freeze({
  /** Short answers, classification, extraction: the quickest and the cheapest. The default. */
  FAST: "technas-fast",
  /** Writing, summaries, conversations that need judgement. */
  BALANCED: "technas-balanced",
  /** Hard reasoning and long, careful work. The most credits. */
  EXPERT: "technas-expert",
  /** One exact model, served by Technas: this one answers, or the error `model_unavailable`, never another one. */
  CLAUDE_HAIKU_4_5: "technas/claude-haiku-4-5",
  CLAUDE_SONNET_4_6: "technas/claude-sonnet-4-6",
  CLAUDE_OPUS_4_7: "technas/claude-opus-4-7",
  /** These two think before they answer: their thinking is counted in the tokens of the answer. */
  CLAUDE_HAIKU_5_5: "technas/claude-haiku-5-5",
  CLAUDE_SONNET_5_6: "technas/claude-sonnet-5-6",
});

/** The voices of Technas, for `new Persona(id, name, { voice: Voice.CEDAR })`. The same names as `Voice` of the `technas` package. */
export const Voice = Object.freeze({
  ALBA: "alba",
  ELIOTT: "eliott",
  FLORE: "flore",
  NINA: "nina",
  OSCAR: "oscar",
  SOPHIE: "sophie",
  /** The voice of the calls. */
  MARIN: "marin",
  CEDAR: "cedar",
  /** The voice Technas answers a call with: the same as `MARIN`. */
  CALL: "marin",
});

// Every name of the list, and the same in lowercase: a name that differs only by its capitals is refused.
const ZONE_NAMES = new Set(Object.values(Timezone));
const ZONE_TWINS = new Set(Object.values(Timezone).map((name) => name.toLowerCase()));

// How far two words are from each other: the letters to add, remove or change.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const bare = (text) => String(text).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");

// The constant the developer most likely meant, as "Timezone.AFRICA_LOME", or null when nothing is close.
function closest(constants, family, value, alias = () => []) {
  if (typeof value !== "string" || !bare(value)) return null;
  const wanted = bare(value);
  let best = null;
  for (const key of namesOf(constants)) {
    const name = constants[key];
    for (const candidate of [bare(name), ...alias(name, key).map(bare)]) {
      const far = distance(wanted, candidate);
      if (!best || far < best.far) best = { key, far };
    }
  }
  return best && best.far <= Math.max(1, Math.floor(wanted.length / 3)) ? `${family}.${best.key}` : null;
}

function timezoneOf(value) {
  try {
    if (typeof value !== "string" || !value.includes("/") && value !== "UTC") throw new RangeError();
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    // "africa/lome" is read here, not everywhere: the exact name only.
    if (!ZONE_NAMES.has(value) && ZONE_TWINS.has(value.toLowerCase())) throw new RangeError();
    return value;
  } catch {
    // "Lome" is close to "Africa/Lome": the city alone counts.
    const meant = closest(Timezone, "Timezone", value, (name) => [name.slice(name.lastIndexOf("/") + 1)]);
    throw new BotError("invalid_bot", `\`timezone\` is a Timezone constant, e.g. Timezone.AFRICA_LOME (the IANA time zone "Africa/Lome") or Timezone.offset(1), `
      + `received ${show(value)}.${meant ? ` Did you mean ${meant}? Write timezone: ${meant}.` : " Write timezone: Timezone.AFRICA_LOME, or the city nearest to your customers."}`);
  }
}

// What a developer may write instead of the code of a language: its name, in English or in French.
const LANGUAGE_NAMES = { FR: ["french", "francais"], EN: ["english", "anglais"], PT: ["portuguese", "portugais"], ES: ["spanish", "espagnol"],
  AR: ["arabic", "arabe"], DE: ["german", "allemand"], IT: ["italian", "italien"], EE: ["ewe"], YO: ["yoruba"], HA: ["hausa"], SW: ["swahili"], WO: ["wolof"] };

function languageOf(value) {
  if (typeof value === "string" && LANGUAGE_RE.test(value)) return value;
  const meant = closest(Language, "Language", value, (name, key) => LANGUAGE_NAMES[key] ?? []);
  throw new BotError("invalid_bot", `\`language\` is a Language constant, e.g. Language.FR (two letters, "fr"), Language.EN or Language.FR_FR ("fr-FR"), `
    + `received ${show(value)}.${meant ? ` Did you mean ${meant}? Write language: ${meant}.` : " Write language: Language.FR."}`);
}

// ---- Constants instead of strings: where a message comes from, what kind of file it carries -------

/** The form of an answer of `t.llm.chat` (`responseFormat`). */
export const ResponseFormat = Object.freeze({
  /** Plain text. The default. */
  TEXT: "text",
  /** One JSON object, alone, ready for your JSON parser. Say in the message which fields you want. */
  JSON: "json_object",
});

/** Who says a message given to `t.llm`. */
export const Role = Object.freeze({
  /** Your instructions to the model. */
  SYSTEM: "system",
  /** The person. */
  USER: "user",
  /** An earlier answer of the model. */
  ASSISTANT: "assistant",
});

/** Why an answer of `t.llm` stopped (`finishReason`). A model may give another text: compare, never assume. */
export const FinishReason = Object.freeze({
  /** The answer is complete. */
  STOP: "stop",
  /** Cut at `maxTokens`: ask for more, or for a shorter answer. */
  LENGTH: "length",
  /** The model refused to go on. */
  CONTENT_FILTER: "content_filter",
});

/** What went wrong (`error.code`), the same in every product. The server may send a newer code: it stays a text, handle it like any other error. */
export const ErrorCode = Object.freeze({
  INSUFFICIENT_CREDITS: "insufficient_credits",
  NO_CREDITS: "no_credits",
  UNKNOWN_MODEL: "unknown_model",
  MODEL_UNAVAILABLE: "model_unavailable",
  UNKNOWN_VOICE: "unknown_voice",
  AI_NOT_AVAILABLE: "ai_not_available",
  MISSING_API_KEY: "missing_api_key",
  INVALID_API_KEY: "invalid_api_key",
  INVALID_SECRET: "invalid_secret",
  UNAUTHORIZED: "unauthorized",
  INVALID_REQUEST: "invalid_request",
  RATE_LIMITED: "rate_limited",
  LIMIT_REACHED: "limit_reached",
  QUOTA_EXCEEDED: "quota_exceeded",
  UNAVAILABLE: "unavailable",
  TIMEOUT: "timeout",
  SALE_NOT_FOUND: "sale_not_found",
  STAR_SALE_NOT_FOUND: "star_sale_not_found",
  NOT_FOUND: "not_found",
  NOT_AVAILABLE: "not_available",
  FORBIDDEN: "forbidden",
  CONFLICT: "conflict",
  INVALID_FUNCTION: "invalid_function",
  INVALID_FLOW: "invalid_flow",
  INVALID_CONNECTOR: "invalid_connector",
  LINE_TAKEN: "line_taken",
  REQUEST_REFUSED: "request_refused",
  TOO_LARGE: "too_large",
  FILE_TOO_LARGE: "file_too_large",
  DOCUMENT_TOO_LARGE: "document_too_large",
  REQUEST_TOO_LARGE: "request_too_large",
  AUDIO_TOO_LARGE: "audio_too_large",
  UNSUPPORTED_TYPE: "unsupported_type",
  MEDIA_EXPIRED: "media_expired",
  MEDIA_UNAVAILABLE: "media_unavailable",
  IDENTITY_NOT_AVAILABLE: "identity_not_available",
  IDENTITY_DISABLED: "identity_disabled",
  IDENTITY_UNAVAILABLE: "identity_unavailable",
  LIVE_NOT_OPEN: "live_not_open",
  SERVICE_DISABLED: "service_disabled",
});

/** Why a call ended (`call.reason`). */
export const CallEndReason = Object.freeze({
  /** The caller hung up. */
  HANGUP: "hangup",
  /** Nobody spoke for a long time. */
  SILENCE: "silence",
  /** Your code hung up. */
  BOT: "bot",
  /** Your code handed the call over. */
  HANDOFF: "handoff",
  /** The longest call allowed was reached. */
  LIMIT: "limit",
  /** A failure. */
  ERROR: "error",
});

/** Why the Technas AI did not answer (`message.reason`). */
export const UnknownReason = Object.freeze({
  /** It does not know. */
  UNKNOWN: "unknown",
  /** It could not be reached. */
  UNAVAILABLE: "unavailable",
  /** The account has no AI credit left. */
  NO_CREDITS: "no_credits",
  /** The AI is switched off for the account. */
  OFF: "off",
});

/** Who said a line of a call (`line.who`). */
export const Speaker = Object.freeze({
  /** The person. */
  CALLER: "caller",
  /** Your bot. */
  BOT: "bot",
});

/** What your code decided about a tool the AI wants to call (`decision.kind`). */
export const DecisionKind = Object.freeze({
  ALLOW: "allow",
  DENY: "deny",
  /** Allowed, with other arguments. */
  REPLACE: "replace",
});

/** What a share card is about (`family`): its title. */
export const CardFamily = Object.freeze({
  /** An estimated level. */
  LEVEL: "niveau",
  /** Days in a row. */
  STREAK: "serie",
  PROGRESS: "progression",
  EXAM: "examen",
  TOPIC: "theme",
  /** A result, with its own overline, footer and note. */
  RESULT: "resultat",
});

/** The shape of a share card. */
export const CardFormat = Object.freeze({
  /** 1080 x 1920, a WhatsApp status. */
  VERTICAL: "vertical",
  /** 1080 x 1080. */
  SQUARE: "carre",
});

/** The look of a card or a report. The last eight are the premium ones. */
export const CardStyle = Object.freeze({
  WHITE: "blanc",
  BLACK: "noir",
  MIDNIGHT_BLUE: "bleu-nuit",
  SAND: "sable",
  PEARL_GREY: "gris-perle",
  LINE: "ligne",
  KENTE: "kente",
  BOGOLAN: "bogolan",
  INDIGO: "indigo",
  WAX: "wax",
  SAVANNA: "savane",
  NIGHT: "nuit",
  EMERALD: "emeraude",
  TERRACOTTA: "terracotta",
  TICKET: "billet",
  SPORT: "sport",
  SAHEL: "sahel",
  LAGOON: "lagune",
  GOLD: "or",
  SILVER: "argent",
  HOLO: "holo",
  NEON: "neon",
  MEDAL: "medaille",
  TROPHY: "trophee",
  ROYAL_KENTE: "kente-royal",
  AURORA: "aurore",
});

/** What `Reply.card` draws: a style, then a format. `VERTICAL` is a WhatsApp status, `SQUARE` a square. */
export const CardModel = Object.freeze({
  WHITE_VERTICAL: "blanc-vertical",
  WHITE_SQUARE: "blanc-carre",
  BLACK_VERTICAL: "noir-vertical",
  BLACK_SQUARE: "noir-carre",
  MIDNIGHT_BLUE_VERTICAL: "bleu-nuit-vertical",
  MIDNIGHT_BLUE_SQUARE: "bleu-nuit-carre",
  SAND_VERTICAL: "sable-vertical",
  SAND_SQUARE: "sable-carre",
  PEARL_GREY_VERTICAL: "gris-perle-vertical",
  PEARL_GREY_SQUARE: "gris-perle-carre",
  LINE_VERTICAL: "ligne-vertical",
  LINE_SQUARE: "ligne-carre",
  KENTE_VERTICAL: "kente-vertical",
  KENTE_SQUARE: "kente-carre",
  BOGOLAN_VERTICAL: "bogolan-vertical",
  BOGOLAN_SQUARE: "bogolan-carre",
  INDIGO_VERTICAL: "indigo-vertical",
  INDIGO_SQUARE: "indigo-carre",
  WAX_VERTICAL: "wax-vertical",
  WAX_SQUARE: "wax-carre",
  SAVANNA_VERTICAL: "savane-vertical",
  SAVANNA_SQUARE: "savane-carre",
  NIGHT_VERTICAL: "nuit-vertical",
  NIGHT_SQUARE: "nuit-carre",
  EMERALD_VERTICAL: "emeraude-vertical",
  EMERALD_SQUARE: "emeraude-carre",
  TERRACOTTA_VERTICAL: "terracotta-vertical",
  TERRACOTTA_SQUARE: "terracotta-carre",
  TICKET_VERTICAL: "billet-vertical",
  TICKET_SQUARE: "billet-carre",
  SPORT_VERTICAL: "sport-vertical",
  SPORT_SQUARE: "sport-carre",
  SAHEL_VERTICAL: "sahel-vertical",
  SAHEL_SQUARE: "sahel-carre",
  LAGOON_VERTICAL: "lagune-vertical",
  LAGOON_SQUARE: "lagune-carre",
  GOLD_VERTICAL: "or-vertical",
  GOLD_SQUARE: "or-carre",
  SILVER_VERTICAL: "argent-vertical",
  SILVER_SQUARE: "argent-carre",
  HOLO_VERTICAL: "holo-vertical",
  HOLO_SQUARE: "holo-carre",
  NEON_VERTICAL: "neon-vertical",
  NEON_SQUARE: "neon-carre",
  MEDAL_VERTICAL: "medaille-vertical",
  MEDAL_SQUARE: "medaille-carre",
  TROPHY_VERTICAL: "trophee-vertical",
  TROPHY_SQUARE: "trophee-carre",
  ROYAL_KENTE_VERTICAL: "kente-royal-vertical",
  ROYAL_KENTE_SQUARE: "kente-royal-carre",
  AURORA_VERTICAL: "aurore-vertical",
  AURORA_SQUARE: "aurore-carre",
});

/**
 * Where a message comes from: `message.channel === Channel.WHATSAPP`.
 *
 * A bot answers on WhatsApp. `new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] })`
 * adds the direct messages of an Instagram account and of a Facebook page: they reach the same `bot.onMessage`,
 * `bot.onMedia` and `bot.onChoice`, and the same `Reply` answers them. Technas opens these two channels account by
 * account. `message.sender` is then an id (`"instagram-1784…"`), never a phone number, and `message.country` is null.
 * No calls, no `bot.onStatus`, no referral link there.
 *
 * `Channel.TECHNAS_CHAT`: the conversations of a bot on Technas Chat (chat.technas.fr), same code again.
 * `message.sender` is the account of the person there (`"tc-0b6e…"`, `tc-` then a UUID) and `message.country` is null.
 * No 24-hour window, no `bot.onStatus`, no calls there.
 *
 * `Channel.PHONE`: a call on a real phone number. Nothing to declare: the call handlers answer it (`bot.onCallStart`,
 * `bot.onCallSpeech`, `bot.onCallKeys`, `bot.onCallEnd`) and `call.channel === Channel.PHONE` says where the call came
 * from. Never the channel of a written message, and nothing can be written to the person during such a call.
 *
 * `Channel.CALL` is never the channel of a message: it is the one of a reminder (`due.channel`) or a return address
 * (`result.channel`) played while the person is still on the call that asked it; the voice says the answer.
 */
export const Channel = constants({
  WhatsApp: "whatsapp",
  /** The direct messages of an Instagram professional account. */
  Instagram: "instagram",
  /** The messages of a Facebook page. */
  Messenger: "messenger",
  /** The private messages of a Telegram bot (groups and broadcast channels are not read). Not open yet on Technas:
   * a deploy that declares it is refused until it is. */
  Telegram: "telegram",
  /** The conversations of a bot on Technas Chat (chat.technas.fr). A person is their account there: `tc-` and a UUID. */
  TechnasChat: "technas_chat",
  /** A call on a real phone number: where a call came from (`call.channel`). Never declared in `channels: [...]`. */
  Phone: "phone",
  Call: "call",
});

/**
 * Which version of your bot a person gets: `ctx.track === Track.PRODUCTION`, `t.functions.deploy(dir, { track: Track.INTERNAL })`.
 *
 * `INTERNAL`: you and your team, by phone number. `EXTERNAL`: the people you invite with a link. `PRODUCTION`: everyone
 * else. Each track serves its own version. A tester has a memory, a profile and documents apart from production, and a
 * live Technas key is never given to the code of a test.
 */
export const Track = Object.freeze({ INTERNAL: "internal", EXTERNAL: "external", PRODUCTION: "production" });

// The track an event names. Left out: production. A track this version does not know stays as it came.
const trackOf = (event) => (typeof event?.track === "string" && event.track ? event.track : Track.PRODUCTION);

// The track of a turn played on this machine: a wrong one throws here.
function testTrack(track, method) {
  if (track === undefined || Object.values(Track).includes(track)) return track ?? Track.PRODUCTION;
  throw new BotError("invalid_event", `${method}: \`track\` is a Track constant (Track.INTERNAL, Track.EXTERNAL, Track.PRODUCTION), received ${show(track)}.`);
}

// The channels a person writes on, in the order a manifest lists them.
const WRITTEN = Object.freeze([Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER, Channel.TELEGRAM, Channel.TECHNAS_CHAT]);
const channelName = (value) => (value === Channel.TECHNAS_CHAT ? "Technas Chat" : Object.keys(Channel).find((name) => Channel[name] === value));
// What starts the id of a person, by channel. A person of WhatsApp has none: their number. On Technas Chat a person is
// the account they have there: "tc-" then its UUID, never "technas_chat-" and digits.
// The channels whose account is connected with a link.
const LINKED = Object.freeze([Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER]);
const PERSON_PREFIXES = Object.freeze({ [Channel.INSTAGRAM]: "instagram-", [Channel.MESSENGER]: "messenger-", [Channel.TELEGRAM]: "telegram-",
  [Channel.TECHNAS_CHAT]: "tc-" });
/** The channel a person writes on, read on their id: "technas_chat" for `tc-…`, "whatsapp" for a number. Internal to the SDK. */
export const channelOfPerson = (person) => Object.keys(PERSON_PREFIXES).find((channel) => typeof person === "string"
  && person.startsWith(PERSON_PREFIXES[channel])) ?? Channel.WHATSAPP;
/**
 * The person of a test on `channel`, as Technas names them: `instagram-17840000000000`, and on Technas Chat a UUID that
 * ends with the same digits. Internal to the SDK.
 */
export const testPerson = (channel, digits = "17840000000000") => (channel === Channel.TECHNAS_CHAT
  ? `tc-00000000-0000-4000-8000-${digits.slice(-12).padStart(12, "0")}` : `${PERSON_PREFIXES[channel]}${digits}`);

// `new Bot(name, { channels: [...] })`, checked: written channels, at least one, each once.
function channelsOf(given) {
  const example = "channels: [Channel.WHATSAPP, Channel.INSTAGRAM]";
  if (!Array.isArray(given)) throw new BotError("invalid_bot", `\`channels\` is a list: write ${example}.`);
  for (const channel of given) {
    if (!WRITTEN.includes(channel)) {
      throw new BotError("invalid_bot", `\`channels\`: ${show(channel)} is not a channel people write on. Choose among `
        + WRITTEN.map((written) => `Channel.${written.toUpperCase()}`).join(", ")
        + (channel === Channel.CALL ? " (calls are answered with bot.onCallSpeech or calls: Calls.AI)."
          : channel === Channel.PHONE ? " (phone calls are answered with the call handlers, bot.onCallSpeech or calls: Calls.AI: there is nothing to declare)."
            : "."));
    }
  }
  if (!given.length || new Set(given).size !== given.length) {
    throw new BotError("invalid_bot", `\`channels\` has at least one channel, each once: write ${example}.`);
  }
  return Object.freeze(WRITTEN.filter((channel) => given.includes(channel)));
}

/**
 * How the texts of a reply reach the person. Meta bills every bubble. With `Bubbles.SEPARATE` (the default), ALL the texts
 * of a reply leave together in ONE bubble, a blank line between them, before the bubbles of the links, files and question:
 * `Reply.text("Bravo !").choices("Question 2 ?", { a: "A" })` is two bubbles. With `Bubbles.JOINED` it is one: the texts go
 * at the top of the bubble of the buttons (or link) that follows, same words. With `Bubbles.PER_TEXT`, each text leaves in
 * its OWN bubble, in the order written, then the links, files and question: `Reply.text("a").text("b")` is two bubbles,
 * each one billed by Meta and counted in the envelope of the account. For the bot
 * (`new Bot(name, { bubbles: Bubbles.JOINED })`), one run (`ctx.bubbles = …`, e.g. from a setting) or one reply
 * (`reply.withBubbles(…)`): the reply wins over the run, the run over the bot. With `Bubbles.JOINED`, an image, video or
 * document without a caption takes the texts as its caption; over 1,000 characters, or before an audio, a card or a
 * captioned file, Technas sends separate bubbles and logs it.
 */
export const Bubbles = constants({ Separate: "separees", Joined: "jointes", PerText: "par_texte" });

/** The body of a bubble that takes the texts with `Bubbles.JOINED` (WhatsApp allows 1,024; Technas keeps a margin). */
export const MAX_JOINED_BODY = 1000;

function bubblesOf(value, where, ErrorClass = ReplyError) {
  if (Object.values(Bubbles).includes(value)) return value;
  throw new ErrorClass(...(ErrorClass === BotError ? ["invalid_bot"] : []),
    `${where}: Bubbles.SEPARATE (the texts together in one bubble), Bubbles.JOINED (the texts inside the next bubble) `
    + `or Bubbles.PER_TEXT (one bubble per text, each one billed), received ${show(value)}.`);
}

/**
 * The bubbles an answer (`turn.wire`) makes on WhatsApp, the way Technas sends it: every text together in ONE bubble, then one
 * per link, file, card and question; with `bulles: "jointes"`, the texts go inside the first link or question when it comes
 * first among them and the whole fits `MAX_JOINED_BODY`; with `bulles: "par_texte"` (`Bubbles.PER_TEXT`), one bubble per
 * text, then one per link, file, card and question. A hand-off is always one bubble.
 */
export function bubblesSent(wire) {
  const actions = (wire?.actions ?? []).filter((a) => a && typeof a === "object");
  const isText = (a) => a.type === "texte" || a.type === "humain";
  const texts = actions.filter(isText).map((a) => String(a.texte).trim());
  const others = actions.filter((a) => !isText(a));
  if (actions.some((a) => a.type === "humain")) return 1;
  if (wire.bulles === Bubbles.PER_TEXT) return texts.length + others.length;
  const first = others[0] ?? {};
  if (texts.length && others.length && wire.bulles === Bubbles.JOINED) {
    if (["choix", "lien"].includes(first.type) && [...texts, String(first.texte ?? "").trim()].join("\n\n").length <= MAX_JOINED_BODY) {
      return others.length;
    }
    if (first.type === "media" && ["image", "video", "document"].includes(first.genre) && !first.legende
        && texts.join("\n\n").length <= MAX_JOINED_BODY) {
      return others.length;   // the texts become the caption of the image, video or document
    }
  }
  return (texts.length ? 1 : 0) + others.length;
}

/**
 * Who answers when a person CALLS the number: `new Bot("suivi_commande", { calls: Calls.AI })`.
 *
 * - `Calls.AI`: our AI leads the call. It calls the tools of the bot (`bot.tool`, declared once, the same
 *   as in writing), behind the same guard (`bot.onToolCall`), with the `bot.instructions` ADDED to ours.
 *   Your code is never asked what to say: no `bot.onCallSpeech`. `bot.onCallStart` (your greeting),
 *   `bot.onCallKeys` (the keys the caller presses) and `bot.onCallEnd` stay possible.
 * - `Calls.CODE`: your code answers each turn, with `bot.onCallSpeech`. It is what a bot does when
 *   `calls` is left out: writing it changes nothing.
 */
export const Calls = constants({ AI: "ia", Code: "code" });

/**
 * How the keys a caller pressed came to an end: `turn.end === KeysEnd.TERMINATOR`.
 * `TERMINATOR`: the caller pressed # (the # itself is not in `turn.keys`). `TIMEOUT`: 3 seconds without a key.
 * `MAX`: 32 keys.
 */
export const KeysEnd = constants({ Terminator: "terminator", Timeout: "timeout", Max: "max" });

/**
 * What just happened to the live stream of a call: `change.state === CallStreamState.CONNECTED`.
 * `CONNECTED`: your server connected; the caller hears that the call is sent out, then the frames leave.
 * `DISCONNECTED`: your server left, or was lost (`change.reason`, `change.duration`).
 * `REFUSED`: ANOTHER client showed the secret while the place was taken. It received nothing. If it is not one of your
 * servers, the secret leaked: end the stream (`change.stream.close()`).
 * `STOPPED`: a person of the call stopped the stream. The call goes on; nobody can read it any more.
 */
export const CallStreamState = constants({ Connected: "connected", Disconnected: "disconnected", Refused: "refused", Stopped: "stopped" });

/**
 * Why the live stream of a call is no longer read: `change.reason === CallStreamEnd.LOST`.
 * `CLOSED`: your server closed the connection. `LOST`: the connection broke. `TOO_LARGE`: your server sent a message too
 * big. `STOPPED`: a person of the call stopped it. `CLOSED_BY_BOT`: your bot ended it (`call.stream.close()`).
 */
export const CallStreamEnd = constants({ Closed: "closed", Lost: "lost", TooLarge: "too_large", Stopped: "stopped", ClosedByBot: "closed_by_bot" });

/**
 * The short sound the caller hears as soon as a key is pressed: `new Keypad({ maxKeys: 1, sound: KeySound.SOFT })`. Technas
 * plays it at once, before your code is called, and it costs nothing. `CLICK`: a short, clear click (the default). `SOFT`: a
 * softer, rounder note. `RISING`: two rising notes. `NONE`: no sound.
 */
export const KeySound = constants({ Click: "touche", Soft: "touche_douce", Rising: "touche_montante", None: "" });

/**
 * How the keypad of a call behaves, for the whole bot: `bot.keypad(new Keypad({ maxKeys: 1, sound: KeySound.SOFT }))`.
 *
 * `maxKeys`: the entry reaches `bot.onCallKeys` as soon as this many keys are typed, without waiting 3 seconds or #.
 * `new Keypad({ maxKeys: 1 })` for a menu or a quiz answered with ONE key: the answer counts at once. 1 to 32 (32 when left out).
 * `sound`: a `KeySound`; left out, the click. `new Clavier({ touchesMax: 1, son: KeySound.SOFT })` in French.
 */
export class Keypad {
  /** @param {{ maxKeys?: number, sound?: string | null }} [options] */
  constructor({ maxKeys = LIMITS.callKeys, sound = null } = {}) {
    if (!Number.isInteger(maxKeys) || maxKeys < 1 || maxKeys > LIMITS.callKeys) {
      throw new BotError("invalid_bot", `new Keypad({ maxKeys }) is a whole number of keys from 1 to ${LIMITS.callKeys}, received ${show(maxKeys)}.`);
    }
    if (sound !== null && !Object.values(KeySound).includes(sound)) {
      throw new BotError("invalid_bot", `new Keypad({ sound }) is KeySound.CLICK, KeySound.SOFT, KeySound.RISING or KeySound.NONE, received ${show(sound)}.`);
    }
    this.maxKeys = maxKeys;
    this.sound = sound;
    Object.freeze(this);
  }

  /** The keypad as Technas receives it: `{ saisie_max: 1, son?: "touche_douce" }`. You never need to call it. */
  toWire() {
    return { saisie_max: this.maxKeys, ...(this.sound === null ? {} : { son: this.sound }) };
  }
}

/** `Keypad` in French: `bot.clavier(new Clavier({ touchesMax: 1, son: KeySound.SOFT }))`. */
export class Clavier extends Keypad {
  /** @param {{ touchesMax?: number, son?: string | null }} [options] */
  constructor({ touchesMax, son } = {}) {
    super({ maxKeys: touchesMax, sound: son });
  }
}

/**
 * The kinds of file: `media.kind === MediaKind.IMAGE`. A person may send any of them; a bot sends an image,
 * an audio, a video, a document or a sticker.
 */
export const MediaKind = constants({ Image: "image", Audio: "audio", Video: "video", Document: "document", Sticker: "sticker" });

/**
 * Why a file a person sent did not reach the bot: what `message.mediaRefused` holds. `TooLarge`: more than
 * 16 MB. `Unavailable`: it could not be read or stored.
 */
export const MediaRefused = constants({ TooLarge: "too_large", Unavailable: "unavailable" });

/**
 * Why nothing a reminder returns can be sent: `due.blocked === Blocked.WINDOW_CLOSED`. Null when it can.
 * `WindowClosed`: WhatsApp lets a bot write for 24 hours after the last message of the person (Technas keeps
 * 15 minutes of margin), and that time is over. `HandedOver`: your team has the conversation. The memory is kept.
 */
export const Blocked = constants({ WindowClosed: "window_closed", HandedOver: "handed_over" });

/**
 * What WhatsApp says of a message the bot sent with `.track(key)`: `status.kind === StatusKind.READ`.
 *
 * `SENT`: WhatsApp took the message and sent it. `DELIVERED`: it reached the phone of the person. `READ`: the person
 * opened the conversation and saw it (only when read receipts are on). `FAILED`: it could not be delivered,
 * `status.errorCode` says why (131047: the 24 hours were over; 131026: the number cannot receive it).
 *
 * `READ` may NEVER come: a person who turned read receipts off sends none, and WhatsApp does not say they are off.
 * Never make it a condition: measure from `status.sentAt` (or from the moment you answered) when it is missing.
 */
export const StatusKind = Object.freeze({ SENT: "sent", DELIVERED: "delivered", READ: "read", FAILED: "failed" });

// What a file is, read from the end of its name: [kind, MIME type]. Used for a file of this machine only.
const FILE_TYPES = Object.freeze({
  jpg: [MediaKind.IMAGE, "image/jpeg"], jpeg: [MediaKind.IMAGE, "image/jpeg"], png: [MediaKind.IMAGE, "image/png"], webp: [MediaKind.IMAGE, "image/webp"],
  gif: [MediaKind.IMAGE, "image/gif"], mp3: [MediaKind.AUDIO, "audio/mpeg"], ogg: [MediaKind.AUDIO, "audio/ogg"], opus: [MediaKind.AUDIO, "audio/ogg"],
  m4a: [MediaKind.AUDIO, "audio/mp4"], aac: [MediaKind.AUDIO, "audio/aac"], amr: [MediaKind.AUDIO, "audio/amr"], wav: [MediaKind.AUDIO, "audio/wav"],
  mp4: [MediaKind.VIDEO, "video/mp4"], "3gp": [MediaKind.VIDEO, "video/3gpp"], mov: [MediaKind.VIDEO, "video/quicktime"],
  pdf: [MediaKind.DOCUMENT, "application/pdf"], txt: [MediaKind.DOCUMENT, "text/plain"], csv: [MediaKind.DOCUMENT, "text/csv"],
  doc: [MediaKind.DOCUMENT, "application/msword"], docx: [MediaKind.DOCUMENT, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: [MediaKind.DOCUMENT, "application/vnd.ms-excel"], xlsx: [MediaKind.DOCUMENT, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: [MediaKind.DOCUMENT, "application/vnd.ms-powerpoint"], pptx: [MediaKind.DOCUMENT, "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
});
const UNKNOWN_FILE = Object.freeze([MediaKind.DOCUMENT, "application/octet-stream"]);

/** [kind, MIME type] of a file, read from the end of its name: "photo.JPG" is an image. Unknown: a document. */
function fileType(name) {
  const ending = /\.([A-Za-z0-9]+)$/.exec(String(name ?? ""))?.[1].toLowerCase();
  return FILE_TYPES[ending] ?? UNKNOWN_FILE;
}

// ---- What your code receives ---------------------------------------------------------------------

/**
 * A file a person sent: a photo, a voice note, a video, a document, a sticker. Read only.
 * `message.media` holds one. Read its bytes with `await media.download()` while its link lives (15
 * minutes); Technas keeps the file 24 hours, then erases it. Never write `media.url` in the journal.
 */
export class Media {
  /**
   * @param {{ kind?: string, mime?: string, size?: number, name?: string | null, url?: string, expires?: number | null,
   *   expiresAt?: Date | null }} [fields] expires: seconds since 1970, as Technas sends it
   */
  constructor({ kind = MediaKind.DOCUMENT, mime = "", size = 0, name = null, url = "", expires = null, expiresAt = null } = {}) {
    /** What kind of file: a `MediaKind` constant. */
    this.kind = String(kind ?? MediaKind.DOCUMENT);
    /** Its MIME type: "image/jpeg", "audio/ogg", "application/pdf"… */
    this.mime = String(mime ?? "");
    /** Its weight, in bytes. */
    this.size = Number(size) || 0;
    /** The name the person's phone gave to the file ("facture.pdf"), or null: a photo has none. */
    this.name = name ?? null;
    /** Where the file is read: a signed link, for your code only. `download()` reads it for you. */
    this.url = String(url ?? "");
    /** When the link stops working (15 minutes after the message), or null when unknown. */
    this.expiresAt = expiresAt instanceof Date ? expiresAt : typeof expires === "number" ? new Date(expires * 1000) : null;
    Object.freeze(this);
  }

  /** True once the link of the file has stopped working: `download()` would then throw MediaError ("media_expired"). */
  get expired() {
    return this.expiresAt !== null && this.expiresAt.getTime() <= Date.now();
  }

  /**
   * The bytes of the file. Call it while the link lives: past `expiresAt`, it throws MediaError
   * ("media_expired"). On this machine (`technas run --media`, `bot.testMedia`) it reads the file itself.
   *
   * @returns {Promise<Uint8Array>}
   */
  async download() {
    const expired = () => new MediaError("media_expired", `The link of this file has expired: it lives ${LIMITS.mediaLinkMinutes} minutes after the message. `
      + "Call `await message.media.download()` as soon as the message arrives, in bot.onMedia, and keep what you need.");
    if (this.expired) throw expired();
    if (this.url.startsWith("file://")) {
      try {
        const { readFile } = await import("node:fs/promises");
        return new Uint8Array(await readFile(new URL(this.url)));
      } catch {
        throw new MediaError("media_unavailable", "This file of your machine can no longer be read: was it moved or deleted since the message was played?");
      }
    }
    // The address itself is never written in an error: it is signed, and an error ends up in the journal.
    if (!this.url.startsWith("https://")) throw new MediaError("media_unavailable", "This file has no address to read it from.");
    let response;
    try {
      response = await fetch(this.url, { headers: { "User-Agent": MEDIA_USER_AGENT } });
    } catch {
      throw new MediaError("media_unavailable", "The file could not be reached. Try once more; if it lasts, tell the person to send it again.");
    }
    if ([401, 403, 404, 410].includes(response.status)) throw expired();
    if (!response.ok) throw new MediaError("media_unavailable", `The file could not be read (HTTP ${response.status}). Try once more; if it lasts, tell the person to send it again.`);
    return new Uint8Array(await response.arrayBuffer());
  }

  /**
   * A file of THIS machine as a Media, to try a bot: its kind and its type are read from the end of its
   * name ("photo.jpg" is an image), its link is the file itself. `bot.testMedia(path)` calls it for you.
   *
   * @param {string} path e.g. "./photo.jpg"
   * @param {{ kind?: string, mime?: string, name?: string }} [options] to say it yourself: { kind: MediaKind.STICKER }
   * @returns {Promise<Media>}
   */
  static async fromFile(path, options = {}) {
    if (typeof path !== "string" || !path) throw new BotError("invalid_event", `Media.fromFile takes the path of a file, e.g. Media.fromFile("./photo.jpg"), received ${show(path)}.`);
    if (!isObject(options)) throw new BotError("invalid_event", `The options of Media.fromFile are an object, e.g. { kind: MediaKind.STICKER }, received ${show(options)}.`);
    if (options.kind !== undefined && !Object.values(MediaKind).includes(options.kind)) {
      throw new BotError("invalid_event", `\`kind\` is a MediaKind constant (${namesOf(MediaKind).map((key) => `MediaKind.${key}`).join(", ")}), received ${show(options.kind)}.`);
    }
    const { stat } = await import("node:fs/promises");
    const { basename, resolve } = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const found = await stat(path).catch(() => null);
    if (!found?.isFile()) throw new BotError("invalid_event", `There is no file at ${path}: give the path of a photo, a voice note, a video or a document of this machine.`);
    const name = options.name ?? basename(path);
    const [kind, mime] = fileType(name);
    return new Media({ kind: options.kind ?? kind, mime: options.mime ?? mime, size: found.size, name, url: pathToFileURL(resolve(path)).href,
      expires: Math.floor(Date.now() / 1000) + LIMITS.mediaLinkMinutes * 60 });
  }

  /**
   * What the end of a file name tells: `Media.typeOf("photo.JPG")` is `{ kind: MediaKind.IMAGE, mime: "image/jpeg" }`.
   * An ending it does not know is a document.
   *
   * @param {string | null} name
   * @returns {{ kind: string, mime: string }}
   */
  static typeOf(name) {
    const [kind, mime] = fileType(name);
    return { kind, mime };
  }

  /** The file as Technas sends it. You never need to call it. */
  toWire() {
    return { kind: this.kind, mime: this.mime, size: this.size, name: this.name, url: this.url,
      expires: this.expiresAt ? Math.floor(this.expiresAt.getTime() / 1000) : null };
  }
}

/** A place a person shared. Read only. `message.location` holds one. */
export class Location {
  /** @param {{ latitude?: number, longitude?: number }} [fields] */
  constructor({ latitude = 0, longitude = 0 } = {}) {
    /** Degrees north of the equator (south: negative). */
    this.latitude = Number(latitude) || 0;
    /** Degrees east of Greenwich (west: negative). */
    this.longitude = Number(longitude) || 0;
    Object.freeze(this);
  }
}

const REFERENCE = /^[A-Za-z0-9_-]{1,64}$/;
/** What a `reference` is, in the words of the errors. */
const REFERENCE_RULE = "1 to 64 characters among A-Z a-z 0-9 _ -";

/**
 * The Instagram account or the Facebook page that received a message: `message.receiver`. Read only.
 *
 *   message.receiver.id            // the id Meta gives the account or the page, the `account` of channels.list
 *   message.receiver.reference     // yours: the `reference` of the link that connected it, or null
 *
 * One bot may answer for many accounts, one per customer of yours: `reference` says whose account it is. In a test:
 * `bot.testMessage("hi", { channel: Channel.INSTAGRAM, receiver: new Receiver("17841400000000001", { reference: "pro-42" }) })`.
 */
export class Receiver {
  /** @param {string} id @param {{ reference?: string | null }} [options] */
  constructor(id, { reference = null } = {}) {
    if (typeof id !== "string" || !id.trim()) {
      throw new BotError("invalid_event", "new Receiver(id): the id Meta gives the account or the page, e.g. new Receiver(\"17841400000000001\", { reference: \"pro-42\" }).");
    }
    if (reference !== null && (typeof reference !== "string" || !REFERENCE.test(reference))) {
      throw new BotError("invalid_event", `new Receiver(id, { reference }): ${REFERENCE_RULE}, received ${show(reference)}.`);
    }
    /** The id Meta gives the account or the page. */
    this.id = id;
    /** The `reference` given to `t.functions.channels.link(…, { reference })`, or null. */
    this.reference = reference;
    Object.freeze(this);
  }

  /** The account carried by an event, or null (WhatsApp, Telegram, Technas Chat, a call). */
  static fromEvent(raw) {
    if (!isObject(raw) || !raw.id) return null;
    return new Receiver(String(raw.id), { reference: typeof raw.reference === "string" && REFERENCE.test(raw.reference) ? raw.reference : null });
  }

  toWire() {
    return { id: this.id, reference: this.reference };
  }
}

/** The message a person answers, when they answer one in particular. Read only. `message.replyTo` holds one. */
export class Quoted {
  /** @param {string} id */
  constructor(id) {
    /** The id of the message the person answers: the `id` of an earlier message. */
    this.id = String(id ?? "");
    Object.freeze(this);
  }
}

/**
 * How a message of a group was written TO the bot: `message.group.addressed`.
 *
 * A bot in a group never receives the rest of the conversation: only what one of these three gestures hands it.
 * `MENTION`: the person named the bot (`@dodokpo`). `REPLY`: they answered one of its messages. `CHOICE`: they
 * tapped a button of one of its messages.
 */
export const Addressed = constants({ Mention: "mention", Reply: "reply", Choice: "choice" });

/**
 * Who reads one part of a reply written in a group: `Audience.GROUP` (everybody, the default) or `Audience.PRIVATE`
 * (the person who just wrote, in their private conversation with the bot: `reply.privately()`). Each part of a reply
 * says it (`reply.actions[0].audience`); outside a group it changes nothing. `Audience.SENDER`: the person who just
 * wrote, IN the group, where nobody else receives it (`reply.onlyToSender()`).
 */
export const Audience = constants({ Group: "groupe", Private: "prive", Sender: "auteur" });

/** The longest sentence `reply.privately({ notice })` leaves in the group. */
export const MAX_NOTICE = 200;
/** How many messages one answer replaces with `ctx.update(handle, reply)`. */
export const MAX_UPDATES = 5;
/** The longest name of a `Handle`. */
export const MAX_HANDLE = 40;
const HANDLE_RE = new RegExp(`^[a-z0-9][a-z0-9_-]{0,${MAX_HANDLE - 1}}$`);

/**
 * The name YOUR code gives to a message the bot posts, to replace it later: `new Handle("question-3")`.
 *
 *   const QUESTION = new Handle("question-3");
 *   return Reply.choices("Question 3 : …", { a: "A", b: "B" }, { silent: true }).keep(QUESTION);   // posted, and kept
 *   // a later turn of the same conversation:
 *   if (ctx.canUpdate) ctx.update(QUESTION, Reply.text("Question 3 : 6 sur 8 ont répondu."));
 *
 * A lowercase letter or a digit, then lowercase letters, digits, `_` or `-`: 40 characters at most. Technas keeps which
 * message it names (20 handles per conversation, for 24 hours); the code never sees the id of the message. Never a bare
 * string: `reply.keep` and `ctx.update` take a `Handle`.
 */
export class Handle {
  /** @param {string} name */
  constructor(name) {
    if (typeof name !== "string" || !HANDLE_RE.test(name)) {
      throw new BotError("invalid_handle", `new Handle(name): a lowercase letter or a digit, then lowercase letters, digits, _ or -, 40 characters at most, `
        + `e.g. new Handle("question-3"), received ${show(name)}.`);
    }
    /** The name of the handle: "question-3". */
    this.name = name;
    Object.freeze(this);
  }

  toString() {
    return this.name;
  }
}

/** One message replaced in a turn: what `ctx.update(handle, reply)` asked, read back in `turn.updates`. */
export class Update {
  /** @param {Handle} handle @param {Reply | string} reply ONE text, or one question with its buttons */
  constructor(handle, reply) {
    if (!(handle instanceof Handle)) {
      throw new BotError("invalid_update", `ctx.update(handle, reply): \`handle\` is the Handle given to reply.keep(...), e.g. new Handle("question-3"), received ${show(handle)}.`);
    }
    const given = typeof reply === "string" ? Reply.text(reply) : reply;
    if (!(given instanceof Reply) || given.actions.length !== 1 || !["text", "choices"].includes(given.actions[0].kind)
      || given.audiences[0] !== Audience.GROUP || given.closesGroup || given.opensGroup || given.kept !== null || given.quoted !== null || given.tracked !== null) {
      throw new ReplyError("ctx.update(handle, reply): `reply` is what the message becomes, ONE text or ONE question with its buttons and nothing else "
        + "(no file, no link, no hand-off, no .privately(), .onlyToSender(), .keep(), .quote() or .track()): "
        + `Reply.text("6 sur 8 ont répondu.") or Reply.choices("…", { a: "A" }), received ${given instanceof Reply ? "a Reply with more than that" : show(reply)}.`);
    }
    /** The name the message was kept under (`reply.keep(handle)`). */
    this.handle = handle;
    /** What replaces it: ONE text, or one question with its buttons. */
    this.reply = given;
    Object.freeze(this);
  }

  /** As Technas reads it, in `modifier`. */
  toWire() {
    return { poignee: this.handle.name, actions: this.reply[TURN_WIRE]({ group: true, admin: false, update: false }).actions };
  }
}

/**
 * The group a message was written in, on Technas Chat: `message.group`. Null in a private conversation. Read only.
 *
 *   bot.groupChats();                                   // once: this bot also answers in groups
 *
 *   bot.onMessage((message, ctx) => {
 *     const group = message.group;
 *     if (group === null) return Reply.text("Bonjour !");            // a private conversation, as before
 *     return Reply.text(`${message.name}, bienvenue dans « ${group.name} ».`);
 *   });
 *
 * `message.sender` and `message.name` are the person who wrote; the answer goes to the group, quoting their message.
 * `ctx.state` is then the state of the GROUP, shared by its members, one turn at a time; the profile and the limits
 * are those of the person who wrote. Technas says who wrote and where: the code never does.
 */
export class GroupChat {
  /** @param {{ id?: string, name?: string, size?: number, addressed?: string, senderIsAdmin?: boolean, canReachPrivately?: boolean, canShowToSender?: boolean | null }} [fields] */
  constructor(fields = {}) {
    if (!isObject(fields)) throw new BotError("invalid_event", `new GroupChat({ name: "Classe B1", size: 12 }): an object of fields, received ${show(fields)}.`);
    const { id = "tcg-00000000-0000-4000-8000-000000000001", name = "", size = MIN_GROUP_SIZE, addressed = Addressed.MENTION,
      senderIsAdmin = false, canReachPrivately = false, canShowToSender = null } = fields;
    if (typeof id !== "string" || !id.startsWith(GROUP_PREFIX) || id.length <= GROUP_PREFIX.length) {
      throw new BotError("invalid_event", `new GroupChat({ id }): the id of a group starts with "${GROUP_PREFIX}", e.g. "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c", received ${show(id)}.`);
    }
    if (typeof name !== "string" || name.length > MAX_GROUP_NAME) {
      throw new BotError("invalid_event", `new GroupChat({ name }): a string of ${MAX_GROUP_NAME} characters at most.`);
    }
    if (!Number.isInteger(size) || size < MIN_GROUP_SIZE) {
      throw new BotError("invalid_event", `new GroupChat({ size }): how many people are in the group, ${MIN_GROUP_SIZE} at least, received ${show(size)}.`);
    }
    if (!Object.values(Addressed).includes(addressed)) {
      throw new BotError("invalid_event", `new GroupChat({ addressed }): Addressed.MENTION, Addressed.REPLY or Addressed.CHOICE, received ${show(addressed)}.`);
    }
    /** The id of the group, the same at each message: "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c". */
    this.id = id;
    /** The name the group gave itself, "" when it has none. */
    this.name = name;
    /** How many people are in the group, the bot aside. */
    this.size = size;
    for (const [field, given] of [["senderIsAdmin", senderIsAdmin], ["canReachPrivately", canReachPrivately], ["canShowToSender", canShowToSender ?? false]]) {
      if (typeof given !== "boolean") throw new BotError("invalid_event", `new GroupChat({ ${field} }): true or false, received ${show(given)}.`);
    }
    /** How this message was written to the bot: `Addressed.MENTION`, `Addressed.REPLY` or `Addressed.CHOICE`. */
    this.addressed = addressed;
    /**
     * True when the person who wrote is an admin of the group (who created it, or whom an admin named). Technas says
     * it: the code never guesses it. Only an admin's turn closes or opens the group (`Reply.closeGroup()`).
     */
    this.senderIsAdmin = senderIsAdmin;
    /**
     * True when the person who wrote already has a private conversation with this bot: what `reply.privately()` sends
     * arrives there at once. False: Technas leaves a « Recevoir en privé » button in the group, for that person only.
     */
    this.canReachPrivately = canReachPrivately;
    /**
     * True when `reply.onlyToSender()` shows its message in the group to the person who wrote, and to nobody else.
     * False: not for this person (an older app, the bot blocked). null: this Technas does not do it yet. When it is
     * not true, that message leaves in private, never to the group.
     */
    this.canShowToSender = canShowToSender;
    Object.freeze(this);
  }

  /**
   * The group carried by a message event, or null (a private conversation, an older Technas). Only what Technas
   * wrote is read. A way of being addressed this version does not know yet stays as it came.
   */
  static fromEvent(raw) {
    if (!isObject(raw) || typeof raw.id !== "string" || !raw.id.startsWith(GROUP_PREFIX) || raw.id.length <= GROUP_PREFIX.length) return null;
    const group = Object.create(GroupChat.prototype);
    group.id = raw.id;
    group.name = String(raw.name ?? "").slice(0, MAX_GROUP_NAME);
    group.size = Number.isInteger(raw.size) && raw.size >= MIN_GROUP_SIZE ? raw.size : MIN_GROUP_SIZE;
    group.addressed = typeof raw.addressed === "string" && raw.addressed ? raw.addressed : Addressed.MENTION;
    group.senderIsAdmin = raw.sender_is_admin === true;
    group.canReachPrivately = raw.can_reach_privately === true;
    group.canShowToSender = typeof raw.can_show_to_sender === "boolean" ? raw.can_show_to_sender : null;
    return Object.freeze(group);
  }

  /** As Technas writes it in the event of a message. */
  toWire() {
    return { id: this.id, name: this.name, size: this.size, addressed: this.addressed, sender_is_admin: this.senderIsAdmin,
      can_reach_privately: this.canReachPrivately, ...(this.canShowToSender === null ? {} : { can_show_to_sender: this.canShowToSender }) };
  }
}

/** What a person wrote to the bot. Read only. */
export class Message {
  /**
   * @param {{ text?: string, sender?: string, name?: string, id?: string | null, choice?: string | null,
   *   country?: string | null, language?: string | null, reason?: string | null, channel?: string, media?: Media | object | null,
   *   mediaRefused?: string | null, replyTo?: Quoted | { id: string } | string | null,
   *   location?: Location | { latitude: number, longitude: number } | null, choiceTyped?: string | null,
   *   group?: GroupChat | null, receiver?: Receiver | null }} [fields]
   */
  constructor({ text = "", sender = "", name = "", id = null, choice = null, country = null, language = null, reason = null,
    channel = Channel.WHATSAPP, media = null, mediaRefused = null, replyTo = null, location = null, choiceTyped = null,
    texts = null, medias = null, group = null, receiver = null } = {}) {
    /**
     * The Instagram account or the Facebook page that received this message (a `Receiver`: `.id`, `.reference`), when
     * one bot answers for several. Null on the other channels.
     */
    this.receiver = receiver instanceof Receiver ? receiver : null;
    /**
     * The group this message was written in (a `GroupChat`), for a bot with `bot.groupChats()`: the person named the
     * bot, answered one of its messages or tapped one of its buttons. Null in a private conversation, and everywhere
     * but Technas Chat. `sender` and `name` are then the person who wrote, in that group.
     */
    this.group = group instanceof GroupChat ? group : null;
    /** The id the channel gave to this message, or null. Give the message to `.quote(...)` to answer it in particular. */
    this.id = id ?? null;
    /** Where the message comes from: a `Channel` constant. */
    this.channel = String(channel ?? Channel.WHATSAPP);
    /** What the person wrote. With a choice: the title of the button. With a file: its caption, or "". */
    this.text = String(text ?? "");
    /**
     * The file the person sent (a `Media`), or null. Files reach a bot that has `bot.onMedia(...)`, or
     * that is built with `{ media: true }`; no other bot receives them.
     */
    this.media = media instanceof Media ? media : isObject(media) ? new Media(media) : null;
    /**
     * Why the file the person sent is not in `media`: a `MediaRefused` constant (more than 16 MB, or it
     * could not be read). Null when there was no file, or when it is in `media`.
     */
    this.mediaRefused = mediaRefused ?? null;
    /** The message the person answers (`.id`), when they answer one in particular. Null otherwise. */
    this.replyTo = replyTo instanceof Quoted ? replyTo : typeof replyTo === "string" && replyTo ? new Quoted(replyTo)
      : isObject(replyTo) && typeof replyTo.id === "string" && replyTo.id ? new Quoted(replyTo.id) : null;
    /** The place the person shared (`.latitude`, `.longitude`), or null. */
    this.location = location instanceof Location ? location : isObject(location) ? new Location(location) : null;
    /** The id of the choice the person picked (see `Reply.choices`), or null. */
    this.choice = choice ?? null;
    /**
     * What the person WROTE when Technas read it as a pick: they typed « changer langue » instead of tapping
     * « Changer de langue », and `choice` is that option, `text` its title, as for a tap. Null for a tap and for any
     * other message. Never for a question asked with `.choices(…, { freeText: true })`.
     */
    this.choiceTyped = this.choice !== null && typeof choiceTyped === "string" && choiceTyped ? choiceTyped : null;
    /**
     * Every text of a burst, in order (see `bot.groupBursts`): three bubbles in a row, or photos forwarded with
     * captions. One text for a message alone, none for a file without a caption.
     */
    this.texts = Object.freeze(Array.isArray(texts) ? texts.filter((t) => typeof t === "string" && t).map(String)
      : this.text ? [this.text] : []);
    /** Every file of a burst, in order (`media` is the first). Same rule as `media`: a bot that reads files. */
    this.medias = Object.freeze((Array.isArray(medias) ? medias : [this.media])
      .map((m) => (m instanceof Media ? m : isObject(m) && m.url ? new Media(m) : null)).filter(Boolean));
    /** The person's number, digits only: "22890000000". */
    this.sender = String(sender ?? "");
    /** The person's first name on the channel, or "". */
    this.name = String(name ?? "");
    /** The country of the number, two letters ("TG"), or null when unknown. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot ("fr", "fr-FR"), or null. */
    this.language = language ?? null;
    /**
     * In `bot.onUnknown` only: why the Technas AI did not answer. "unknown" (it does not know), "unavailable"
     * (it could not be reached), "no_credits" (no AI credit left) or "off" (the AI is off). Null everywhere else.
     */
    this.reason = reason ?? null;
    Object.freeze(this);
  }
}

/** One line of the transcript of a call: who spoke ("caller" or "bot"), and what was said. */
export class Line {
  /**
   * @param {"caller" | "bot"} who
   * @param {string} text
   */
  constructor(who, text) {
    this.who = who === "bot" ? "bot" : "caller";
    this.text = String(text ?? "");
    Object.freeze(this);
  }
}

// Where a call takes place, as its event says it: a Technas of before says nothing, and means WhatsApp. A channel this
// version does not know yet stays the text received.
const callChannelOf = (channel) => (typeof channel === "string" && channel ? channel : Channel.WHATSAPP);
const CALL_CHANNELS = Object.freeze([Channel.WHATSAPP, Channel.PHONE, Channel.TECHNAS_CHAT]);
// The channel a call is played on, in a test: where calls take place.
function testCallChannel(channel, method) {
  if (channel === undefined || channel === null) return Channel.WHATSAPP;
  if (!CALL_CHANNELS.includes(channel)) {
    throw new BotError("invalid_event", `${method}: \`channel\` is Channel.WHATSAPP (the default), Channel.PHONE (a call on a real phone number) `
      + `or Channel.TECHNAS_CHAT, received ${show(channel)}.`);
  }
  return channel;
}

/** Where the stream of a run on this machine points: nothing serves it. `technas run . --call-stream` serves a real one. */
export const LOCAL_STREAM_URL = "wss://example.com/technas/streams/";

// What ends the live stream of the call an event belongs to: the event (or its CallStream) -> its CallStreamLink.
const linkOf = new WeakMap();
// The runs whose handler called stream.close(): their answer ends the stream.
const streamClosed = new WeakSet();
// What bot.callStream({ announce }) answers since Technas alone announces a stream.
const ANNOUNCE_OBSOLETE = "bot.callStream({ announce }) is obsolete and is no longer said: Technas announces the stream itself; your bot can speak in its greeting. Leave it out.";

/**
 * The live stream of the call an event belongs to: `turn.stream`, `change.stream`… in a bot that declared
 * `bot.callStream(...)`. It holds neither the address nor the secret: those come once, in `bot.onCallStart`.
 *
 *   bot.onCallSpeech((turn, ctx) => {
 *     if (turn.stream && turn.text.includes("arrête d'écouter")) {
 *       turn.stream.close();                              // your server is disconnected; the call goes on
 *       return new Say("C'est fait, votre appel n'est plus transmis.");
 *     }
 *     return new Say("Je vous écoute.");
 *   });
 */
export class CallStreamLink {
  #ctx;

  constructor(ctx) {
    this.#ctx = ctx;
    Object.freeze(this);
  }

  /**
   * Ends the stream, once this handler returns: your server is disconnected (`stream.stoppedBy` is `"bot"`), the caller
   * hears that the call is no longer sent out, and nobody can read it again in this call.
   */
  close() {
    streamClosed.add(this.#ctx);
  }

  toString() {
    return "CallStreamLink()";
  }
}

/**
 * The live stream of a call, offered when the call is answered: `call.stream` in `bot.onCallStart`, for a bot that
 * declared `bot.callStream(...)`. Read only.
 *
 *   bot.onCallStart(async (call, ctx) => {
 *     if (call.stream) {                                          // your server reads the stream, not the hosted bot
 *       await fetch("https://api.example.com/calls", { method: "POST", headers: { "content-type": "application/json" },
 *         body: JSON.stringify({ url: call.stream.url, secret: call.stream.secret }) });
 *     }
 *     return new Say("Bonjour, je vous écoute.");
 *   });
 *
 * The secret opens the stream: it goes in the header `Authorization: Bearer <secret>`, never in an address.
 * console.log, String, JSON.stringify and `ctx.log` write it `***`: read `stream.secret` to hand it over.
 *
 * `send` says what your server may SEND into this call (`send.audio`, `send.video`): both false unless the bot
 * declared `bot.callStream({ sendAudio: true })` or `sendVideo`, and Technas grants it for this call.
 */
export class CallStream {
  #secret;

  /** @param {{ url?: string, secret?: string, audio?: boolean, video?: boolean, fps?: number, id?: string, sendAudio?: boolean, sendVideo?: boolean }} [fields] */
  constructor({ url = "", secret = "", audio = false, video = false, fps = LIMITS.callStreamFps, id = "", sendAudio = false, sendVideo = false } = {}) {
    /** The address of the stream, `wss://…`: a WebSocket. It holds no secret. */
    this.url = String(url ?? "");
    this.#secret = String(secret ?? "");
    /** The stream carries the sound of the caller: 16-bit PCM, mono, 16,000 Hz. */
    this.audio = audio === true;
    /** The stream carries the images of the camera: a video call whose caller agreed that the bot sees the camera. */
    this.video = video === true;
    /** Images a second, when the stream carries images. */
    this.fps = Number.isInteger(fps) ? fps : LIMITS.callStreamFps;
    /** The public name of the stream: the end of its address. */
    this.id = String(id ?? "");
    /**
     * What your server may send into this call: `send.audio` (its sound is played as the voice of the assistant),
     * `send.video` (its images are shown as the video of the assistant; a video call on Technas Chat only).
     */
    this.send = Object.freeze({ audio: sendAudio === true, video: sendVideo === true });
    Object.freeze(this);
  }

  /** What opens the stream. Never log it; give it to your server in the body of a request. */
  get secret() {
    return this.#secret;
  }

  /**
   * No stream for this call: nobody will be able to read it, and the caller is not told of one. The call goes on.
   * During the call, the same gesture is `turn.stream.close()`.
   */
  close() {
    const link = linkOf.get(this);
    if (!link) throw new BotError("invalid_event", "stream.close() works in a handler of the bot, while it answers the event.");
    link.close();
  }

  /** The offer of a `call.start` event, or null when it holds no stream. */
  static fromEvent(raw) {
    if (!isObject(raw) || typeof raw.url !== "string" || !raw.url || typeof raw.secret !== "string" || !raw.secret) return null;
    const send = isObject(raw.send) ? raw.send : {};               // absent: nothing may be sent
    return new CallStream({ url: raw.url, secret: raw.secret, audio: raw.audio, video: raw.video, fps: raw.images_par_s,
      id: typeof raw.id === "string" ? raw.id : "", sendAudio: send.audio, sendVideo: send.video });
  }

  /** As Technas writes it in `call.start`: with the secret. For `callStartEvent({ stream })`, never for a journal. */
  toEvent() {
    return { id: this.id, url: this.url, secret: this.#secret, audio: this.audio, video: this.video, images_par_s: this.fps,
      ...(this.send.audio || this.send.video ? { send: { audio: this.send.audio, video: this.send.video } } : {}) };   // as Technas: no "send" for a stream that takes nothing
  }

  /** Without the secret. */
  toJSON() {
    return { url: this.url, secret: "***", audio: this.audio, video: this.video, fps: this.fps,
      ...(this.send.audio || this.send.video ? { send: { audio: this.send.audio, video: this.send.video } } : {}) };
  }

  toString() {
    return `CallStream ${JSON.stringify(this.toJSON())}`;
  }

  /** What console.log shows: the secret written ***. */
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toString();
  }
}

// What ctx.log never writes during this run: the secret and the name of an offered stream.
const concealedOf = new WeakMap();

/**
 * A person in the call of a group, on Technas Chat: `call.participants`, `call.speaker`. Read only.
 *
 *   bot.onCallSpeech((turn, ctx) => {
 *     const speaker = turn.speaker;
 *     if (speaker === null) return new Say("Bonjour.");              // a call with one person, as before
 *     const following = turn.nextParticipant();
 *     if (following === null) return new Say(`Merci ${speaker.name}.`);
 *     return new Say(`Merci ${speaker.name}. À toi, ${following.name}.`).listenTo(following);
 *   });
 *
 * Technas says who is there and who spoke: the code never does. The bot hears ONE person at a time, the one it listens
 * to; the keys of everyone always reach `bot.onCallKeys`.
 */
export class Participant {
  /** @param {{ id?: string, name?: string, camera?: boolean, turns?: number }} [fields] */
  constructor(fields = {}) {
    if (!isObject(fields)) throw new BotError("invalid_event", `new Participant({ id: "tc-…", name: "Awa" }): an object of fields, received ${show(fields)}.`);
    const { id = "tc-00000000-0000-4000-8000-000000000001", name = "", camera = false, turns = 0 } = fields;
    if (!isIdOf(PERSON_PREFIX, id)) {
      throw new BotError("invalid_event", `new Participant({ id }): the id of a person on Technas Chat starts with "${PERSON_PREFIX}", e.g. "tc-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c", received ${show(id)}.`);
    }
    if (typeof name !== "string") throw new BotError("invalid_event", `new Participant({ name }): a string, received ${show(name)}.`);
    if (typeof camera !== "boolean") throw new BotError("invalid_event", `new Participant({ camera }): true or false, received ${show(camera)}.`);
    if (!Number.isInteger(turns) || turns < 0) throw new BotError("invalid_event", `new Participant({ turns }): a whole number, 0 at least, received ${show(turns)}.`);
    /** The id of the person on Technas Chat, the same in every call and every message: "tc-3f2a9c1e-…". */
    this.id = id;
    /** The name the person shows, "" when Technas does not say it. */
    this.name = name;
    /** True when the person agreed to show their camera to the bot in this call. */
    this.camera = camera;
    /** In `CallEnd` only: how many turns (speech or keys) were theirs in this call. 0 before the end. */
    this.turns = turns;
    Object.freeze(this);
  }

  /** The person carried by a call event, or null. Only what Technas wrote is read. @returns {Participant | null} */
  static fromEvent(raw) {
    if (!isObject(raw) || !isIdOf(PERSON_PREFIX, raw.id)) return null;
    return new Participant({ id: raw.id, name: String(raw.name || ""), camera: raw.camera === true,
      turns: Number.isInteger(raw.turns) && raw.turns >= 0 ? raw.turns : 0 });
  }
}

/**
 * The group whose call the bot was invited to, on Technas Chat: `call.group`. Null in a call with one person, and on
 * every other channel. Read only.
 *
 *   bot.groupCalls();                                   // once: an admin may invite this bot to a group call
 *
 *   bot.onCallStart((call, ctx) => {
 *     const group = call.group;
 *     if (group === null) return new Say("Bonjour !");
 *     return new Say(`Bonjour « ${group.name} », je vous écoute un par un.`);
 *   });
 */
export class CallGroup {
  /** @param {{ id?: string, name?: string, size?: number }} [fields] */
  constructor(fields = {}) {
    if (!isObject(fields)) throw new BotError("invalid_event", `new CallGroup({ name: "Classe B1", size: 12 }): an object of fields, received ${show(fields)}.`);
    const { id = "tcg-00000000-0000-4000-8000-000000000001", name = "", size = MIN_GROUP_SIZE } = fields;
    if (!isIdOf(GROUP_PREFIX, id)) {
      throw new BotError("invalid_event", `new CallGroup({ id }): the id of a group starts with "${GROUP_PREFIX}", received ${show(id)}.`);
    }
    if (typeof name !== "string" || name.length > MAX_GROUP_NAME) {
      throw new BotError("invalid_event", `new CallGroup({ name }): a string of ${MAX_GROUP_NAME} characters at most.`);
    }
    if (!Number.isInteger(size) || size < MIN_GROUP_SIZE) {
      throw new BotError("invalid_event", `new CallGroup({ size }): how many people are in the group, ${MIN_GROUP_SIZE} at least, received ${show(size)}.`);
    }
    /** The id of the group, the same as `message.group.id`: "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c". */
    this.id = id;
    /** The name the group gave itself, "" when it has none. */
    this.name = name;
    /** How many people are in the group, the bot aside (those in the call are `call.participants`). */
    this.size = size;
    Object.freeze(this);
  }

  /**
   * The group carried by a call event (`call_group`), or null (one person, another channel, an older Technas). Only
   * what Technas wrote is read.
   * @returns {CallGroup | null}
   */
  static fromEvent(raw) {
    if (!isObject(raw) || !isIdOf(GROUP_PREFIX, raw.id)) return null;
    return new CallGroup({ id: raw.id, name: String(raw.name || "").slice(0, MAX_GROUP_NAME),
      size: Number.isInteger(raw.size) && raw.size >= MIN_GROUP_SIZE ? raw.size : MIN_GROUP_SIZE });
  }
}

const isIdOf = (prefix, id) => typeof id === "string" && id.startsWith(prefix) && id.length > prefix.length;
const participantsOf = (given) => Object.freeze((Array.isArray(given) ? given : []).filter((one) => one instanceof Participant));

// The group, the people and who spoke, in a call event: nobody outside the call of a group.
function groupCallOf(event) {
  const group = CallGroup.fromEvent(event.call_group);
  const participants = group === null || !Array.isArray(event.participants) ? [] : event.participants.map((raw) => Participant.fromEvent(raw)).filter(Boolean);
  return { group, participants, speaker: participants.length ? Participant.fromEvent(event.speaker) : null };
}

// Who comes after `speaker`, back to the first after the last. Null when there is nobody else (one person, or no group).
function nextOf(participants, speaker) {
  if (speaker === null) return participants.length < 2 ? null : participants[0];
  const others = participants.filter((one) => one.id !== speaker.id);
  if (!others.length) return null;
  const at = participants.findIndex((one) => one.id === speaker.id);
  return at < 0 ? others[0] : participants[(at + 1) % participants.length];
}

/**
 * A person calls the number of the bot. Read only. `bot.onCallStart` receives one.
 *
 *   call.channel === Channel.PHONE        // a call on a real phone number (Channel.WHATSAPP, Channel.TECHNAS_CHAT)
 *
 * On `Channel.PHONE`, `sender` is the number of the caller, digits only, or `"tel-anonyme-…"` (then a fingerprint) when
 * the caller hides their number; nothing can be WRITTEN to the person during the call (no text, link or file), and
 * Technas itself says that an automatic assistant is speaking, after your greeting.
 */
export class CallStart {
  /** @param {{ id?: string, sender?: string, country?: string | null, language?: string | null, channel?: string, stream?: CallStream | null, group?: CallGroup | null, participants?: Participant[] }} [fields] */
  constructor({ id = "", sender = "", country = null, language = null, channel = Channel.WHATSAPP, stream = null, canShow = false, group = null, participants = [] } = {}) {
    /**
     * The live stream of this call, for a bot that asked for one with `bot.callStream(...)`: give `stream.url` and
     * `stream.secret` to your server, which reads it with `connect` of `technas/stream`. Null otherwise.
     */
    this.stream = stream instanceof CallStream ? stream : null;
    /** The id of the call: the same in every event of this call. */
    this.id = String(id ?? "");
    /** The caller's number, digits only: "22890000000". */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters ("TG"), or null when unknown. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot ("fr", "fr-FR"), or null. */
    this.language = language ?? null;
    /**
     * Where the call takes place: `Channel.WHATSAPP` (a WhatsApp call, and what an older Technas means when it says
     * nothing), `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT` (a call in Technas Chat).
     */
    this.channel = callChannelOf(channel);
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    /** The group whose call this is (a `CallGroup`), for a bot with `bot.groupCalls()` invited by an admin of the group. Null in a call with one person, and on every channel but Technas Chat. */
    this.group = group instanceof CallGroup ? group : null;
    /** The people in the call right now (`Participant`), the bot aside. Empty outside the call of a group. */
    this.participants = participantsOf(participants);
    Object.freeze(this);
  }
}

/**
 * What the voice of a call has used SO FAR: the tokens the AI gateway bills, by kind (`audio_out`, `text_in`…), and the
 * model. In `turn.usage` (onCallSpeech, onCallKeys) and `call.usage` (onCallEnd), or null when Technas does not say it: the
 * difference between two events is what the part of the call between them cost.
 *
 *   const before = turn.usage?.total ?? 0;
 */
export class CallUsage {
  /** @param {{ tokens?: Record<string, number>, model?: string }} [fields] */
  constructor({ tokens = {}, model = "" } = {}) {
    /** Tokens by kind, as the gateway counts them. */
    this.tokens = Object.freeze({ ...tokens });
    /** The model of the voice, "" when it is not said. */
    this.model = String(model ?? "");
    Object.freeze(this);
  }

  /** All the tokens, every kind. */
  get total() {
    return Object.values(this.tokens).reduce((sum, count) => sum + count, 0);
  }

  /** What the `usage` of an event says, or null. You never need to call it. @returns {CallUsage | null} */
  static fromEvent(raw) {
    const given = isObject(raw) ? raw.tokens ?? raw.jetons : null;
    if (!isPlain(given)) return null;
    const tokens = Object.fromEntries(Object.entries(given).filter(([, count]) => Number.isInteger(count) && count >= 0));
    return Object.keys(tokens).length ? new CallUsage({ tokens, model: raw.model || raw.modele || "" }) : null;
  }
}

/** What the caller just said, in one turn of a call. Read only. `bot.onCallSpeech` receives one. */
export class CallTurn {
  /**
   * @param {{ id?: string, text?: string, turn?: number, elapsed?: number, sender?: string, country?: string | null,
   *   language?: string | null, usage?: CallUsage | null, channel?: string, group?: CallGroup | null, participants?: Participant[], speaker?: Participant | null }} [fields]
   */
  constructor({ id = "", text = "", turn = 1, elapsed = 0, sender = "", country = null, language = null, usage = null, channel = Channel.WHATSAPP, canShow = false, group = null, participants = [], speaker = null } = {}) {
    /** The id of the call. */
    this.id = String(id ?? "");
    /** What the caller just said, as text (1,000 characters at most). */
    this.text = String(text ?? "");
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** The number of this turn in the call, from 1. */
    this.turn = Number(turn) || 1;
    /** Seconds since the call started. */
    this.elapsed = Number(elapsed) || 0;
    /** The caller's number, digits only. */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /**
     * Where the call takes place: `Channel.WHATSAPP` (a WhatsApp call, and what an older Technas means when it says
     * nothing), `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT` (a call in Technas Chat).
     */
    this.channel = callChannelOf(channel);
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    /** The group whose call this is (a `CallGroup`), for a bot with `bot.groupCalls()` invited by an admin of the group. Null in a call with one person, and on every channel but Technas Chat. */
    this.group = group instanceof CallGroup ? group : null;
    /** The people in the call right now (`Participant`), the bot aside. Empty outside the call of a group. */
    this.participants = participantsOf(participants);
    /** Who just spoke or typed (a `Participant`), said by Technas. Null outside the call of a group. */
    this.speaker = speaker instanceof Participant ? speaker : null;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /**
   * Who comes after `speaker` among `participants`, back to the first after the last: to go round the group,
   * `new Say("À toi.").listenTo(turn.nextParticipant())`. Null when nobody else is in the call.
   * @returns {Participant | null}
   */
  nextParticipant() {
    return nextOf(this.participants, this.speaker);
  }
}

/**
 * The keys a caller pressed on the phone during a call: a menu choice, an order number. Read only.
 * `bot.onCallKeys` receives one.
 */
export class CallKeys {
  /**
   * @param {{ id?: string, keys?: string, end?: string, turn?: number, elapsed?: number, sender?: string, country?: string | null,
   *   language?: string | null, usage?: CallUsage | null, spoken?: boolean, silent?: boolean, channel?: string, group?: CallGroup | null, participants?: Participant[], speaker?: Participant | null }} [fields]
   */
  constructor({ id = "", keys = "", end = KeysEnd.TIMEOUT, turn = 1, elapsed = 0, sender = "", country = null, language = null, usage = null, spoken = false, silent = false, channel = Channel.WHATSAPP, canShow = false, group = null, participants = [], speaker = null } = {}) {
    /** The id of the call. */
    this.id = String(id ?? "");
    /**
     * The keys pressed, in order, among 0-9, * and #: "1234". The # that ENDS the keys is not in it (see `end`):
     * a # alone gives "". 32 keys at most.
     */
    this.keys = String(keys ?? "");
    /** How the keys came to an end: a `KeysEnd` constant. */
    this.end = Object.values(KeysEnd).includes(end) ? end : KeysEnd.TIMEOUT;
    /** The number of this turn in the call, from 1: spoken turns and keys count together. */
    this.turn = Number(turn) || 1;
    /** Seconds since the call started. */
    this.elapsed = Number(elapsed) || 0;
    /** The caller's number, digits only. */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /** True when the caller SAID a choice of the `Menu` being read, instead of pressing its key. */
    this.spoken = spoken === true;
    /** True when nobody answered: the `Menu` made its `default` choice after `silence` seconds. */
    this.silent = silent === true;
    /**
     * Where the call takes place: `Channel.WHATSAPP` (a WhatsApp call, and what an older Technas means when it says
     * nothing), `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT` (a call in Technas Chat).
     */
    this.channel = callChannelOf(channel);
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    /** The group whose call this is (a `CallGroup`), for a bot with `bot.groupCalls()` invited by an admin of the group. Null in a call with one person, and on every channel but Technas Chat. */
    this.group = group instanceof CallGroup ? group : null;
    /** The people in the call right now (`Participant`), the bot aside. Empty outside the call of a group. */
    this.participants = participantsOf(participants);
    /** Who just spoke or typed (a `Participant`), said by Technas. Null outside the call of a group. */
    this.speaker = speaker instanceof Participant ? speaker : null;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /**
   * Who comes after `speaker` among `participants`, back to the first after the last: to go round the group,
   * `new Say("À toi.").listenTo(turn.nextParticipant())`. Null when nobody else is in the call.
   * @returns {Participant | null}
   */
  nextParticipant() {
    return nextOf(this.participants, this.speaker);
  }

  /** The digits only, without * and #: "12*3" gives "123". "" when no digit was pressed. */
  get digits() {
    return this.keys.replace(/[^0-9]/g, "");
  }
}

const isBytes = (value) => value instanceof Uint8Array;
const isJpeg = (data) => isBytes(data) && data.length >= 2 && data[0] === 0xff && data[1] === 0xd8;
const secondsOf = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
const countOf = (value, least = 0) => (Number.isInteger(value) && value >= least ? value : least);

// [width, height] of a JPEG, read in its header; [0, 0] when it does not say.
function jpegSize(data) {
  let at = 2;
  while (isJpeg(data) && at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1];
    const length = (data[at + 2] << 8) | data[at + 3];
    // A start of frame: it holds the size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [(data[at + 7] << 8) | data[at + 8], (data[at + 5] << 8) | data[at + 6]];
    }
    if (length < 2) break;
    at += 2 + length;
  }
  return [0, 0];
}

// The bytes a base64 text holds, or none when it is not base64: an image that cannot be read is no image.
function bytesOf(text) {
  if (typeof text !== "string" || text.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return new Uint8Array(0);
  return Uint8Array.from(atob(text), (one) => one.charCodeAt(0));
}

function base64Of(data) {
  let text = "";
  for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * An image of the camera of the caller, during a video call. Read only. `bot.onCallVideo` receives one.
 *
 *   image.data                    // the bytes of the JPEG, a Uint8Array
 *   image.width, image.height     // its size, in pixels
 *   image.at                      // seconds since the call started: 12.4
 *
 * The image is personal data: read it, decide, and let it go. Never log it, never keep it in `ctx.state`;
 * `console.log(image)`, `String(image)` and `JSON.stringify(image)` never show it.
 */
export class CallVideo {
  #data;

  /**
   * @param {{ data?: Uint8Array, mime?: string, width?: number, height?: number, at?: number, id?: string, turn?: number, elapsed?: number,
   *   sender?: string, country?: string | null, language?: string | null, usage?: CallUsage | null }} [fields]
   */
  constructor({ data = new Uint8Array(0), mime = JPEG_MIME, width = 0, height = 0, at = 0, id = "", turn = 1, elapsed = 0, sender = "", country = null,
    language = null, usage = null, canShow = false } = {}) {
    this.#data = isBytes(data) ? data : new Uint8Array(0);
    /** Its MIME type: "image/jpeg". */
    this.mime = String(mime || JPEG_MIME);
    /** Its width and its height, in pixels. */
    this.width = countOf(width);
    this.height = countOf(height);
    /** Seconds since the call started when the image was taken: 12.4. */
    this.at = secondsOf(at);
    /** The id of the call: the same as in CallStart and CallEnd. */
    this.id = String(id ?? "");
    /** The turn of the call the image was taken in, from 1. */
    this.turn = countOf(turn, 1);
    /** Seconds since the call started, whole. */
    this.elapsed = countOf(elapsed);
    /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /** The image, as the bytes of a JPEG. Empty when Technas sent none that could be read. @returns {Uint8Array} */
  get data() {
    return this.#data;
  }

  /** What an `image` of a `call.video` event says. You never need to call it. @returns {CallVideo} */
  static fromEvent(event) {
    const given = isObject(event) ? event : {};
    const image = isObject(given.image) ? given.image : {};
    return new CallVideo({ data: bytesOf(image.data), mime: image.mime, width: image.width, height: image.height, at: given.at, id: given.call,
      turn: given.turn, elapsed: given.elapsed, sender: given.from, country: given.country, language: given.language, usage: CallUsage.fromEvent(given.usage),
      canShow: given.can_show === true });
  }

  /** The `image` of a `call.video` event, as Technas sends it. */
  toEvent() {
    return { data: base64Of(this.#data), mime: this.mime, width: this.width, height: this.height };
  }

  // Never the image: it shows a person.
  toJSON() {
    return { data: `<${this.#data.length} bytes hidden>`, mime: this.mime, width: this.width, height: this.height, at: this.at, id: this.id, turn: this.turn,
      elapsed: this.elapsed, sender: this.sender, country: this.country, language: this.language };
  }

  toString() {
    return `CallVideo(data=<${this.#data.length} bytes hidden>, mime=${this.mime}, width=${this.width}, height=${this.height}, at=${this.at}, id=${this.id})`;
  }

  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toString();
  }
}

/**
 * The image a try plays: the bytes of a JPEG. `refuse` builds the error of the one who asked. Shared with `callVideoEvent`.
 * @returns {CallVideo}
 */
export function cameraFrame(data, { at = 0, width, height, turn = 1, elapsed, sender = "", country = null, call = "essai", language = null } = {}, refuse, example) {
  if (!isJpeg(data)) throw refuse(`An image of the camera is a JPEG: give its bytes or the path of a .jpg file, e.g. ${example}.`);
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
    throw refuse(`at is the seconds since the call started when the image was taken, 0 or more, e.g. { at: 12.5 }, received ${show(at)}.`);
  }
  const found = jpegSize(data);
  for (const [name, given] of [["width", width], ["height", height]]) {
    if (given !== undefined && (!Number.isInteger(given) || given < 1)) {
      throw refuse(`${name} is the ${name} of the image in pixels, a whole number from 1, received ${show(given)}.`);
    }
  }
  return new CallVideo({ data: Uint8Array.from(data), width: width ?? found[0], height: height ?? found[1], at, id: call, turn,
    elapsed: elapsed ?? Math.floor(at), sender, country, language });
}

/**
 * The caller turned the camera off, or back on, during a video call. Read only. `bot.onCallCamera` receives one.
 *
 *   camera.on      // true: the camera is back on; false: the caller turned it off
 *   camera.at      // seconds since the call started: 12.4
 */
export class CallCamera {
  /**
   * @param {{ on?: boolean, at?: number, id?: string, turn?: number, elapsed?: number, sender?: string, country?: string | null,
   *   language?: string | null, usage?: CallUsage | null }} [fields]
   */
  constructor({ on = false, at = 0, id = "", turn = 1, elapsed = 0, sender = "", country = null, language = null, usage = null, canShow = false } = {}) {
    /** true when the camera is on again, false when the caller turned it off. */
    this.on = on === true;
    /** Seconds since the call started when the camera changed: 12.4. */
    this.at = secondsOf(at);
    /** The id of the call: the same as in CallStart and CallEnd. */
    this.id = String(id ?? "");
    /** The turn of the call the camera changed in, from 1. */
    this.turn = countOf(turn, 1);
    /** Seconds since the call started, whole. */
    this.elapsed = countOf(elapsed);
    /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /** What a `call.camera` event says. You never need to call it. @returns {CallCamera} */
  static fromEvent(event) {
    const given = isObject(event) ? event : {};
    const camera = isObject(given.camera) ? given.camera : {};
    return new CallCamera({ on: camera.on === true, at: given.at, id: given.call, turn: given.turn, elapsed: given.elapsed, sender: given.from,
      country: given.country, language: given.language, usage: CallUsage.fromEvent(given.usage), canShow: given.can_show === true });
  }

  /** The `camera` of a `call.camera` event, as Technas sends it. */
  toEvent() {
    return { on: this.on };
  }
}

/**
 * The change of camera a try plays. `refuse` builds the error of the one who asked. Shared with `callCameraEvent`.
 * @returns {CallCamera}
 */
export function cameraChange(on, { at = 0, turn = 1, elapsed, sender = "", country = null, call = "essai", language = null } = {}, refuse, example) {
  if (typeof on !== "boolean") {
    throw refuse(`on is true when the caller turns the camera back on, false when they turn it off, e.g. ${example}, received ${show(on)}.`);
  }
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
    throw refuse(`at is the seconds since the call started when the camera changed, 0 or more, e.g. { at: 12.5 }, received ${show(at)}.`);
  }
  return new CallCamera({ on, at, id: call, turn, elapsed: elapsed ?? Math.floor(at), sender, country, language });
}

/**
 * The caller muted the microphone, or opened it again, during a call, audio or video. Read only. `bot.onCallMicrophone` receives one.
 *
 *   microphone.on      // true: the microphone is open again; false: the caller muted it
 *   microphone.at      // seconds since the call started: 12.4
 */
export class CallMicrophone {
  /**
   * @param {{ on?: boolean, at?: number, id?: string, turn?: number, elapsed?: number, sender?: string, country?: string | null,
   *   language?: string | null, usage?: CallUsage | null }} [fields]
   */
  constructor({ on = false, at = 0, id = "", turn = 1, elapsed = 0, sender = "", country = null, language = null, usage = null, canShow = false } = {}) {
    /** true when the microphone is open again, false when the caller muted it. */
    this.on = on === true;
    /** Seconds since the call started when the microphone changed: 12.4. */
    this.at = secondsOf(at);
    /** The id of the call: the same as in CallStart and CallEnd. */
    this.id = String(id ?? "");
    /** The turn of the call the microphone changed in, from 1. */
    this.turn = countOf(turn, 1);
    /** Seconds since the call started, whole. */
    this.elapsed = countOf(elapsed);
    /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /** What a `call.microphone` event says. You never need to call it. @returns {CallMicrophone} */
  static fromEvent(event) {
    const given = isObject(event) ? event : {};
    const microphone = isObject(given.microphone) ? given.microphone : {};
    return new CallMicrophone({ on: microphone.on === true, at: given.at, id: given.call, turn: given.turn, elapsed: given.elapsed, sender: given.from,
      country: given.country, language: given.language, usage: CallUsage.fromEvent(given.usage), canShow: given.can_show === true });
  }

  /** The `microphone` of a `call.microphone` event, as Technas sends it. */
  toEvent() {
    return { on: this.on };
  }
}

/**
 * The change of microphone a try plays. `refuse` builds the error of the one who asked. Shared with `callMicrophoneEvent`.
 * @returns {CallMicrophone}
 */
export function microphoneChange(on, { at = 0, turn = 1, elapsed, sender = "", country = null, call = "essai", language = null } = {}, refuse, example) {
  if (typeof on !== "boolean") {
    throw refuse(`on is true when the caller opens the microphone again, false when they mute it, e.g. ${example}, received ${show(on)}.`);
  }
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
    throw refuse(`at is the seconds since the call started when the microphone changed, 0 or more, e.g. { at: 12.5 }, received ${show(at)}.`);
  }
  return new CallMicrophone({ on, at, id: call, turn, elapsed: elapsed ?? Math.floor(at), sender, country, language });
}

/**
 * The caller cut the assistant off during a call, by speaking over it or with a key. Read only. `bot.onCallInterrupted` receives one.
 *
 *   interrupted.at     // seconds since the call started: 12.4
 */
export class CallInterrupted {
  /**
   * @param {{ at?: number, id?: string, turn?: number, elapsed?: number, sender?: string, country?: string | null,
   *   language?: string | null, usage?: CallUsage | null }} [fields]
   */
  constructor({ at = 0, id = "", turn = 1, elapsed = 0, sender = "", country = null, language = null, usage = null, canShow = false } = {}) {
    /** Seconds since the call started when the caller cut the assistant off: 12.4. */
    this.at = secondsOf(at);
    /** The id of the call: the same as in CallStart and CallEnd. */
    this.id = String(id ?? "");
    /** The turn of the call the assistant was cut off in, from 1. */
    this.turn = countOf(turn, 1);
    /** Seconds since the call started, whole. */
    this.elapsed = countOf(elapsed);
    /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /** What a `call.interrupted` event says. You never need to call it. @returns {CallInterrupted} */
  static fromEvent(event) {
    const given = isObject(event) ? event : {};
    return new CallInterrupted({ at: given.at, id: given.call, turn: given.turn, elapsed: given.elapsed, sender: given.from,
      country: given.country, language: given.language, usage: CallUsage.fromEvent(given.usage), canShow: given.can_show === true });
  }
}

/**
 * The moment a try plays, when the caller cuts the assistant off. `refuse` builds the error of the one who asked.
 * Shared with `callInterruptedEvent`.
 * @returns {CallInterrupted}
 */
export function interruption({ at = 0, turn = 1, elapsed, sender = "", country = null, call = "essai", language = null } = {}, refuse) {
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
    throw refuse(`at is the seconds since the call started when the caller cut the assistant off, 0 or more, e.g. { at: 12.5 }, received ${show(at)}.`);
  }
  return new CallInterrupted({ at, id: call, turn, elapsed: elapsed ?? Math.floor(at), sender, country, language });
}

/**
 * What becomes of the live stream of a call. Read only. `bot.onCallStream` receives one.
 *
 *   change.state === CallStreamState.CONNECTED       // your server reads the call
 *   change.reason, change.duration                   // once it left: why, and how many seconds it read
 *   change.stream.close()                            // end it yourself
 */
export class CallStreamChange {
  /**
   * @param {{ state?: string, reason?: string | null, duration?: number | null, resumed?: boolean, id?: string, turn?: number, elapsed?: number,
   *   sender?: string, country?: string | null, language?: string | null, usage?: CallUsage | null, canShow?: boolean }} [fields]
   */
  constructor({ state = CallStreamState.CONNECTED, reason = null, duration = null, resumed = false, id = "", turn = 0, elapsed = 0, sender = "", country = null,
    language = null, usage = null, canShow = false } = {}) {
    /** What happened: a `CallStreamState` constant. A word this version does not know arrives as it is. */
    this.state = String(state ?? "");
    /** Why it is no longer read, a `CallStreamEnd` constant; null for `CONNECTED` and `REFUSED`. */
    this.reason = typeof reason === "string" ? reason : null;
    /** How long your server read, in seconds; null for `CONNECTED` and `REFUSED`. */
    this.duration = Number.isInteger(duration) && duration >= 0 ? duration : null;
    /** true when your server came back after a cut. The caller, already told, does not hear it again. */
    this.resumed = resumed === true;
    /** The id of the call: the same as in CallStart and CallEnd. */
    this.id = String(id ?? "");
    /** The turn of the call it happened in. */
    this.turn = countOf(turn);
    /** Seconds since the call started, whole. */
    this.elapsed = countOf(elapsed);
    /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
    this.sender = String(sender ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /** true when this call can show an image (`new Say("…").show(url)`). */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. @returns {CallStreamLink | null} */
  get stream() {
    return linkOf.get(this) ?? null;
  }

  /** What a `call.stream_state` event says. You never need to call it. @returns {CallStreamChange} */
  static fromEvent(event) {
    const given = isObject(event) ? event : {};
    const change = isObject(given.stream) ? given.stream : {};
    return new CallStreamChange({ state: change.state, reason: change.reason, duration: change.duration, resumed: change.resumed, id: given.call, turn: given.turn,
      elapsed: given.elapsed, sender: given.from, country: given.country, language: given.language, usage: CallUsage.fromEvent(given.usage), canShow: given.can_show === true });
  }

  /** The `stream` of a `call.stream_state` event, as Technas sends it. */
  toEvent() {
    return { state: this.state, ...(this.state === CallStreamState.CONNECTED ? { resumed: this.resumed } : {}),
      ...(this.reason === null ? {} : { reason: this.reason }), ...(this.duration === null ? {} : { duration: this.duration }) };
  }
}

/**
 * The change of the stream a try plays. `refuse` builds the error of the one who asked. Shared with `callStreamEvent`.
 * @returns {CallStreamChange}
 */
export function streamChange(state, { reason, duration, resumed = false, turn = 1, elapsed = 0, sender = "", country = null, call = "essai", language = null } = {}, refuse) {
  const [states, reasons] = [CallStreamState, CallStreamEnd].map((named) => [...new Set(Object.values(named))]);
  if (!states.includes(state)) throw refuse(`state is one of ${states.join(", ")}, e.g. CallStreamState.CONNECTED, received ${show(state)}.`);
  const over = state === CallStreamState.DISCONNECTED || state === CallStreamState.STOPPED;
  const given = (value) => value !== undefined && value !== null;
  if (!over && (given(reason) || given(duration))) throw refuse(`reason and duration go with disconnected and stopped, not with ${state}.`);
  if (given(reason) && !reasons.includes(reason)) throw refuse(`reason is one of ${reasons.join(", ")}, e.g. CallStreamEnd.LOST, received ${show(reason)}.`);
  if (given(duration) && (!Number.isInteger(duration) || duration < 0)) {
    throw refuse(`duration is how many seconds your server read, a whole number, 0 or more, received ${show(duration)}.`);
  }
  return new CallStreamChange({ state, reason: over ? reason ?? (state === CallStreamState.STOPPED ? CallStreamEnd.STOPPED : CallStreamEnd.CLOSED) : null,
    duration: over ? duration ?? 0 : null, resumed: resumed === true && state === CallStreamState.CONNECTED, id: call, turn, elapsed, sender, country, language });
}

/** A call is over. Read only. `bot.onCallEnd` receives one. */
export class CallEnd {
  /**
   * @param {{ id?: string, reason?: string, duration?: number, turns?: number, transcript?: Array<Line | { who: string, text: string }>,
   *   sender?: string, usage?: CallUsage | null, channel?: string, group?: CallGroup | null, participants?: Participant[] }} [fields]
   */
  constructor({ id = "", reason = "hangup", duration = 0, turns = 0, transcript = [], sender = "", usage = null, channel = Channel.WHATSAPP, group = null, participants = [] } = {}) {
    /** The id of the call. */
    this.id = String(id ?? "");
    /**
     * Why the call ended: "hangup" (the caller hung up), "silence" (nobody spoke for a long time), "bot" (your
     * code hung up), "handoff" (your code handed over to your team), "limit" (the longest call allowed) or "error".
     */
    this.reason = String(reason ?? "hangup");
    /** Seconds the call lasted. */
    this.duration = Number(duration) || 0;
    /** How many turns the caller spoke. */
    this.turns = Number(turns) || 0;
    /** The last 40 lines of the call, oldest first: `Line` objects (`.who`, `.text`, 300 characters each). */
    this.transcript = Object.freeze((Array.isArray(transcript) ? transcript : []).filter(isObject)
      .map((line) => (line instanceof Line ? line : new Line(line.who, line.text))));
    /** The caller's number, digits only. */
    this.sender = String(sender ?? "");
    /** What the voice of the call has used so far (`CallUsage`), or null when Technas does not say it. */
    this.usage = usage instanceof CallUsage ? usage : null;
    /**
     * Where the call takes place: `Channel.WHATSAPP` (a WhatsApp call, and what an older Technas means when it says
     * nothing), `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT` (a call in Technas Chat).
     */
    this.channel = callChannelOf(channel);
    /** The group whose call this is (a `CallGroup`), for a bot with `bot.groupCalls()` invited by an admin of the group. Null in a call with one person, and on every channel but Technas Chat. */
    this.group = group instanceof CallGroup ? group : null;
    /** The people still in the call at its end (`Participant`), each with their `turns`. Empty outside the call of a group. */
    this.participants = participantsOf(participants);
    Object.freeze(this);
  }
}

/**
 * A reminder asked with `ctx.later`, now due: what `bot.onDue` receives. Read only.
 *
 *   due.data          // what ctx.later({ data }) gave, as plain JSON
 *   due.key           // the key of ctx.later({ key }), or null
 *   due.attempt       // 1 for the reminder a message asked, 2 for the one that reminder asked…
 *   due.retry         // 0, then 1 and 2 when Technas plays it again after your code failed
 *   due.canReply      // false: nothing returned is sent (due.blocked says why), ctx.state is kept
 *   due.onCall        // true: the person is still on the call that asked it, the voice says the answer
 */
export class Due {
  /**
   * @param {{ data?: unknown, key?: string | null, attempt?: number, retry?: number, task?: string, canReply?: boolean, blocked?: string | null,
   *   replyWindow?: number, late?: number, origin?: Quoted | string | null, sender?: string, name?: string, country?: string | null,
   *   language?: string | null, channel?: string, callId?: string | null }} [fields]
   */
  constructor({ data = null, key = null, attempt = 1, retry = 0, task = "", canReply, blocked = null, replyWindow = 0, late = 0, origin = null,
    sender = "", name = "", country = null, language = null, channel = Channel.WHATSAPP, callId = null, canShow = false } = {}) {
    /** What `ctx.later({ data })` gave, as plain JSON (an object, a list, a text, a number…). Never read by Technas. */
    this.data = data ?? null;
    /** The key of `ctx.later({ key })`, or null. */
    this.key = typeof key === "string" && key ? key : null;
    /** Its place in a chain, from 1 (100 at most): not a count of tries, `retry` is. */
    this.attempt = Number.isInteger(attempt) && attempt >= 1 ? attempt : 1;
    /** 0 the first time; 1, then 2, when Technas plays it again because your code failed and nothing left. */
    this.retry = Number.isInteger(retry) && retry >= 0 ? retry : 0;
    /** The id of THIS reminder: a new one for each reminder of a chain. Never shown to the person. */
    this.task = String(task ?? "");
    /** A `Blocked` constant when nothing returned can be sent, else null. */
    this.blocked = blocked ?? null;
    /** True when what is returned is sent. False: nothing leaves (`blocked` says why), the memory is kept. */
    this.canReply = typeof canReply === "boolean" ? canReply : this.blocked === null;
    /** Seconds the bot may still write to this person (WhatsApp's 24 hours, less a margin). 0 when blocked. */
    this.replyWindow = Number(replyWindow) || 0;
    /** Seconds the reminder is played after the moment it was due. */
    this.late = Number(late) || 0;
    /** The message that started the chain (`.id`), or null. When there is one, `.quote(due.origin)` shows the answer under it. */
    this.origin = origin instanceof Quoted ? origin : typeof origin === "string" && origin ? new Quoted(origin) : null;
    /** The person's number, digits only. */
    this.sender = String(sender ?? "");
    /** Their first name on the channel, or "". */
    this.name = String(name ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** Where the answer goes: `Channel.CALL` while the person is still on the call that asked it (the voice says it), else `Channel.WHATSAPP`. */
    this.channel = String(channel ?? Channel.WHATSAPP);
    /** The call that asked it, while it is still going on (the `id` of CallStart, CallTurn and CallKeys), else null. */
    this.callId = this.channel === Channel.CALL && typeof callId === "string" && callId ? callId : null;
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** True while the person is still on the call that asked this reminder: what you return is said by the voice. */
  get onCall() {
    return this.channel === Channel.CALL;
  }
}

// An epoch of the wire (seconds since 1970) as a Date, or null.
function wireMoment(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? new Date(value * 1000) : null;
}

/**
 * A WhatsApp number, an Instagram account or a Facebook page was just connected to the bot with a link: what `bot.onChannelConnected`
 * receives. Read only. Nobody wrote: the handler returns nothing and nothing is sent to anyone.
 */
export class ChannelConnected {
  /** @param {{ channel?: string, accountId?: string, accountName?: string, reference?: string | null }} [fields] */
  constructor({ channel = Channel.INSTAGRAM, accountId = "", accountName = "", reference = null } = {}) {
    /** `Channel.WHATSAPP`, `Channel.INSTAGRAM` or `Channel.MESSENGER`. */
    this.channel = String(channel ?? "");
    /** The id Meta gives the account or the page. */
    this.accountId = String(accountId ?? "");
    /** Its name there ("salon.awa"), "" when Technas does not know it. */
    this.accountName = String(accountName ?? "");
    /** The `reference` given to `t.functions.channels.link(…, { reference })`, or null. */
    this.reference = typeof reference === "string" && REFERENCE.test(reference) ? reference : null;
    Object.freeze(this);
  }

  /** The account carried by a `channel.connected` event. */
  static fromEvent(event) {
    const account = isObject(event?.account) ? event.account : {};
    return new ChannelConnected({ channel: event?.channel, accountId: account.id, accountName: account.name, reference: account.reference });
  }
}

/**
 * What WhatsApp says of a message the bot sent with `.track(key)`: what `bot.onStatus` receives. Read only.
 *
 *   status.kind          // StatusKind.SENT, DELIVERED, READ or FAILED
 *   status.key           // what Reply.….track(key) gave: which message it is
 *   status.at            // when WhatsApp says it happened (a Date)
 *   status.errorCode     // FAILED only: WhatsApp's code (131047: the 24 hours were over)
 *
 * `READ` may never come (the person turned read receipts off): never wait for it. Several statuses of one message
 * may arrive in any order, and each one once. Nothing is sent back: keep what you learn in `ctx.state`.
 */
export class Status {
  /**
   * @param {{ kind?: string, key?: string | null, messageId?: string, at?: Date | null, sentAt?: Date | null, errorCode?: number | null,
   *   errorTitle?: string | null, sender?: string, name?: string, country?: string | null, language?: string | null, channel?: string }} [fields]
   */
  constructor({ kind = StatusKind.SENT, key = null, messageId = "", at = null, sentAt = null, errorCode = null, errorTitle = null, sender = "", name = "",
    country = null, language = null, channel = Channel.WHATSAPP } = {}) {
    /** `StatusKind.SENT`, `DELIVERED`, `READ` or `FAILED` (or the text itself, when this version does not know it yet). */
    this.kind = String(kind ?? "");
    /** What `.track(key)` gave to the reply whose last message this is, or null. */
    this.key = typeof key === "string" && key ? key : null;
    /** The id WhatsApp gave the message (`wamid.…`): `Reply.text("…").quote(status.messageId)` answers under it. */
    this.messageId = String(messageId ?? "");
    /** When WhatsApp says it happened, a Date (compare it with `ctx.now().date` freely), or null. */
    this.at = at instanceof Date ? at : null;
    /** When Technas sent the message, a Date, or null. */
    this.sentAt = sentAt instanceof Date ? sentAt : null;
    /** `FAILED` only: WhatsApp's error code, else null. */
    this.errorCode = Number.isInteger(errorCode) ? errorCode : null;
    /** `FAILED` only: WhatsApp's short reason, else null. */
    this.errorTitle = typeof errorTitle === "string" && errorTitle ? errorTitle : null;
    /** The number of the person, digits only. */
    this.sender = String(sender ?? "");
    /** Their first name on the channel, or "". */
    this.name = String(name ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** `Channel.WHATSAPP`. */
    this.channel = String(channel ?? Channel.WHATSAPP);
    Object.freeze(this);
  }

  /** True when the person read it. It may never come: never wait for it. */
  get read() {
    return this.kind === StatusKind.READ;
  }

  /** True when it could not be delivered (`errorCode` says why). */
  get failed() {
    return this.kind === StatusKind.FAILED;
  }

  /** The status carried by a `whatsapp.status` event. */
  static fromEvent(event, language = null) {
    const error = isObject(event.error) ? event.error : {};
    return new Status({ kind: event.status, key: event.key, messageId: event.id, at: wireMoment(event.at), sentAt: wireMoment(event.sent_at),
      errorCode: error.code, errorTitle: error.title, sender: event.from, name: event.name, country: event.country, language,
      channel: event.channel ?? Channel.WHATSAPP });
  }
}

/** A reminder asked with `ctx.later`: Technas calls `bot.onDue` back after `after` seconds, with `data`. `ctx.later` gives it back. */
export class Later {
  /** @internal Use ctx.later({ after, data, key }). */
  constructor(build, after, data, key = null) {
    if (build !== BUILD) throw new BotError("invalid_later", "A reminder is asked with ctx.later({ after: 30, data: { job: \"a1\" } }).");
    /** Seconds Technas waits before calling the bot back: 5 to 86,400, whole. */
    this.after = after;
    /** What comes back in `due.data`, as plain JSON. */
    this.data = data;
    /** Its key (`due.key`), or null: a new reminder under the same key replaces the one that waits. */
    this.key = key;
    Object.freeze(this);
  }

  /** The request in the format Technas reads: { dans_s: 300, data: …, cle: "report" }. */
  toWire() {
    return this.key === null ? { dans_s: this.after, data: this.data } : { dans_s: this.after, data: this.data, cle: this.key };
  }
}

// Why ctx.later is refused where it is called. null: it works.
const LATER_ELSEWHERE = "ctx.later(...) is called back after an answer to a written message, to a turn of a call (onCallStart, onCallSpeech, "
  + "onCallKeys), in bot.onDue or in bot.onCallback: not in a tool, at the end of a call or in a step into the Technas AI.";
// What each Context asked with ctx.later, and whether it may: set by the bot, never by your code.
const laterOf = new WeakMap();
// Why ctx.cancel is refused where it is called. null: it works.
const CANCEL_ELSEWHERE = "ctx.cancel(...) is called in an answer to a written message, to a turn of a call (onCallStart, onCallSpeech, "
  + "onCallKeys), in bot.onDue or in bot.onCallback: not in a tool, at the end of a call or in a step into the Technas AI.";
// What each Context cancelled with ctx.cancel, and whether it may: set by the bot, never by your code.
const cancelOf = new WeakMap();
// What ctx.update asked in this answer: the messages to replace, whether this turn can replace one, and why not.
const updateOf = new WeakMap();
// Set by bot.testMessage only: a try on this machine, where ctx.update says aloud what a channel cannot do.
const TRIAL = Symbol("trial");
const UPDATE_ELSEWHERE = "ctx.update(handle, reply) replaces a message in a handler that answers a person (bot.onMessage, bot.onChoice, bot.onMedia, "
  + "bot.onDue, bot.onCallback, bot.onLimit), not here.";
const KEY_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

// A key of ctx.later, ctx.callback or ctx.cancel: a short text, or null when left out.
function keyOf(key, where, code) {
  if (key === undefined || key === null) return null;
  if (typeof key !== "string" || !KEY_RE.test(key)) {
    throw new BotError(code, `${where}: a key is a short text, 1 to ${LIMITS.key} characters among A-Z a-z 0-9 _ . : -, e.g. key: "report"; received ${show(key)}.`);
  }
  return key;
}

// retry of a test: 0 the first time, 1 or 2 when Technas plays it again after a failure.
function retryOf(retry, method) {
  if (!Number.isInteger(retry) || retry < 0 || retry > LIMITS.retries) {
    throw new BotError("invalid_event", `${method}: \`retry\` is 0 the first time, 1 or 2 when Technas plays it again after a failure `
      + `(${LIMITS.retries} times at most), received ${show(retry)}.`);
  }
  return retry;
}

function laterSeconds(after) {
  if (typeof after !== "number" || !Number.isFinite(after)) {
    throw new BotError("invalid_later", `ctx.later({ after }) is a number of seconds, e.g. ctx.later({ after: 300, data: { job: "a1" } }), received ${show(after)}.`);
  }
  if (!Number.isInteger(after)) throw new BotError("invalid_later", `ctx.later({ after }) is a whole number of seconds, received ${after}: e.g. after: 30.`);
  if (after < LIMITS.laterMin || after > LIMITS.laterMax) {
    throw new BotError("invalid_later", `ctx.later({ after }) waits from ${LIMITS.laterMin} seconds to 24 hours (${LIMITS.laterMax} seconds); this one is ${after} seconds.`);
  }
  return after;
}

function laterData(data, what = "ctx.later({ data })") {
  const value = data === undefined ? null : plainOf(data, what, (sentence) => new BotError("invalid_later", sentence));
  const size = bytes(JSON.stringify(value) ?? "null");
  if (size > LIMITS.laterDataBytes) {
    throw new BotError("invalid_later", `${what} weighs ${size} bytes as JSON, ${LIMITS.laterDataBytes} at most: keep an id (the job at your server) `
      + "and read the rest from there when the bot is called back.");
  }
  return value;
}

function callbackSeconds(expires) {
  if (typeof expires !== "number" || !Number.isFinite(expires)) {
    throw new BotError("invalid_callback", `ctx.callback({ expires }) is a number of seconds, e.g. ctx.callback({ expires: 3600, data: { job: "a1" } }), received ${show(expires)}.`);
  }
  if (!Number.isInteger(expires)) throw new BotError("invalid_callback", `ctx.callback({ expires }) is a whole number of seconds, received ${expires}: e.g. expires: 3600.`);
  if (expires < LIMITS.callbackMin || expires > LIMITS.callbackMax) {
    throw new BotError("invalid_callback", `ctx.callback({ expires }) waits from ${LIMITS.callbackMin} seconds to 24 hours (${LIMITS.callbackMax} seconds); this one is ${expires} seconds.`);
  }
  return expires;
}

function callbackData(data, what = "ctx.callback({ data })") {
  const value = data === undefined ? null : plainOf(data, what, (sentence) => new BotError("invalid_callback", sentence));
  const size = bytes(JSON.stringify(value) ?? "null");
  if (size > LIMITS.callbackDataBytes) {
    throw new BotError("invalid_callback", `${what} weighs ${size} bytes as JSON, ${LIMITS.callbackDataBytes} at most: keep an id (the job at your server) `
      + "and read the rest from there when the result comes back.");
  }
  return value;
}

function callbackBody(body) {
  let written;
  try {
    // NaN and Infinity are not JSON: Technas refuses them, so a test does too.
    written = JSON.stringify(body ?? null, (key, value) => {
      if (typeof value === "number" && !Number.isFinite(value)) throw new RangeError(String(value));
      return value;
    });
  } catch {
    written = undefined;
  }
  if (written === undefined) {
    throw new BotError("invalid_event", "testCallback: the body is what your server sends, plain JSON: an object, a list, a text, a number, true, false or null.");
  }
  const size = bytes(written);
  if (size > LIMITS.callbackBodyBytes) {
    throw new BotError("invalid_event", `testCallback: the body weighs ${size} bytes as JSON, ${LIMITS.callbackBodyBytes} at most: Technas answers 413 to a larger one, and your bot never sees it.`);
  }
  return body ?? null;
}

/** Where the return addresses of a run on this machine point: nothing listens there. */
export const LOCAL_CALLBACK_URL = "https://example.com/technas/callbacks/";

// 32 random bytes written in base64url: 43 characters, as Technas makes them.
function randomId(bytes = 32) {
  const values = new Uint8Array(bytes);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
  else for (let i = 0; i < values.length; i += 1) values[i] = Math.floor(Math.random() * 256);
  return btoa(String.fromCharCode(...values)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The stream Technas would offer to a bot that declares `flux` in its manifest, for a run on this machine: nothing serves it. */
export function localStream(declared) {
  const id = randomId();
  return { id, url: LOCAL_STREAM_URL + id, secret: randomId(), audio: declared?.audio !== false, video: declared?.video === true,
    images_par_s: Number.isInteger(declared?.images_par_s) ? declared.images_par_s : LIMITS.callStreamFps,
    // As Technas: "send" only for a bot that declares it.
    ...(isObject(declared?.entrant) ? { send: { audio: declared.entrant.audio === true, video: declared.entrant.video === true } } : {}) };
}

/** Two return addresses as Technas prepares them, for a run on this machine: on example.com, never called. */
export function localCallbacks() {
  return Array.from({ length: LIMITS.callbackPerReply }, () => {
    const id = randomId();
    return { id, url: LOCAL_CALLBACK_URL + id, secret: randomId() };
  });
}

/** The card families that have a public page: an estimated level, and a result (a quiz, a session). */
export const PROOF_FAMILIES = Object.freeze(["niveau", "resultat"]);
/** Where the public pages of a run on this machine point: nothing listens there. */
export const LOCAL_PROOF_URL = "https://example.com/technas/r/";
const PROOF_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

// Two page tokens as Technas prepares them, for a run on this machine: on example.com, never served.
function localProofs(mine = []) {
  const offers = Array.from({ length: 2 }, () => randomId(16)).map((token) => ({ token, url: LOCAL_PROOF_URL + token }));
  return { offers, mine: [...mine] };
}

/**
 * `ctx.preuves`: a public page for a share card, `https://bot.technas.fr/r/<token>`, with the person's EXPLICIT consent.
 * There only where Technas offers it (an account opened to cards, pages switched on, a written message); elsewhere
 * `ctx.preuves` is null, so test it first:
 *
 *   if (ctx.preuves && message.choice === "publier") {        // she said yes, just now, to THIS question
 *     const url = ctx.preuves.publier(card, { consentement: true });
 *     return Reply.text(`Ta page : ${url}`);
 *   }
 *
 * The page shows the card and nothing more: the FIRST NAME only (the first word of `name`, on the page and on its image),
 * never its caption. Search engines do not index it, it lives a limited time (decided by Technas), and the person can take
 * it down at any time: `ctx.preuves.retirer(token)`. Nothing here is async: the page exists once your answer is sent.
 */
export class Proofs {
  #offers;
  #mine;
  #published = [];
  #withdrawn = [];

  /** Built by the bot from the event. @param {{ offers?: Array<{ token: string, url: string }>, mine?: string[] }} given */
  constructor(given) {
    const { offers, mine } = isObject(given) ? given : {};
    this.#offers = (Array.isArray(offers) ? offers : []).filter((one) => isObject(one) && typeof one.token === "string" && typeof one.url === "string");
    this.#mine = (Array.isArray(mine) ? mine : []).filter((token) => typeof token === "string");
    Object.freeze(this);
  }

  /**
   * Publishes the card as a public page and gives back its address, at once (no network call).
   *
   * `consentement` must be exactly `true`: the person said yes, explicitly, to a question that told them the page is
   * public. Anything else throws `ProofError` and nothing is published. A `Card` of family "niveau" or "resultat"; two
   * pages at most per answer. When the answer is refused, the address leads nowhere (404).
   *
   * @param {Card} carte @param {{ consentement: true }} options @returns {string}
   */
  publier(carte, options) {
    if (!isObject(options) || options.consentement !== true) {
      throw new ProofError("ctx.preuves.publier(card, { consentement: true }): a public page needs the explicit yes of the person, asked just before "
        + "(they see what will be public). Nothing was published.");
    }
    if (!(carte instanceof Card)) throw new ProofError(`ctx.preuves.publier(card, ...): card is a new Card(model, { ... }), received ${show(carte)}.`);
    if (!PROOF_FAMILIES.includes(carte.family)) {
      throw new ProofError(`A public page is for a card of family ${PROOF_FAMILIES.join(" or ")}, received "${carte.family}".`);
    }
    if (this.#published.length >= this.#offers.length) {
      throw new ProofError(`ctx.preuves.publier(...) publishes ${this.#offers.length} pages at most in one answer.`);
    }
    const offer = this.#offers[this.#published.length];
    // The first name only, and no caption: nothing more travels to a public page.
    const { legende, ...wire } = carte.toWire();
    this.#published.push({ jeton: offer.token, carte: { ...wire, nom: carte.name.trim().split(/\s+/)[0] }, consentement: true });
    this.#mine.push(offer.token);
    return offer.url;
  }

  /**
   * Takes one of the person's pages down: true when it is withdrawn (or was already), false for an unknown token or a page
   * of someone else (a person takes down only their own pages). Done once your answer is sent.
   *
   * @param {string} jeton the token, or the whole address @returns {boolean}
   */
  retirer(jeton) {
    if (typeof jeton !== "string") return false;
    const token = jeton.replace(/\/+$/, "").split("/").pop();
    if (!PROOF_TOKEN_RE.test(token) || !this.#mine.includes(token)) return false;
    const published = this.#published.findIndex((page) => page.jeton === token);
    if (published >= 0) {
      // Published in this very answer: it never goes out.
      this.#published.splice(published, 1);
      this.#mine.splice(this.#mine.indexOf(token), 1);
    } else if (!this.#withdrawn.includes(token)) this.#withdrawn.push(token);
    return true;
  }

  /** The tokens of the person's pages for this bot's account (still up, or withdrawn but not expired). @returns {readonly string[]} */
  get mine() {
    return Object.freeze([...this.#mine]);
  }

  /** What the answer says of the pages: `{ preuves?, preuves_retirees? }`. You never need to call it. */
  toWire() {
    return { ...(this.#published.length ? { preuves: this.#published.map((page) => ({ ...page })) } : {}),
      ...(this.#withdrawn.length ? { preuves_retirees: [...this.#withdrawn] } : {}) };
  }
}

// The return addresses an event carries (callbacks), or null when it carries none at all.
function offersOf(given) {
  if (!Array.isArray(given)) return null;
  return given.filter((one) => isObject(one) && ["id", "url"].every((key) => typeof one[key] === "string" && one[key]))
    .map(({ id, url, secret }) => ({ id, url, secret: typeof secret === "string" ? secret : "" }));
}

/** The header a server sends with a signed result: `X-Technas-Signature: sha256=<hex>`. */
export const CALLBACK_SIGNATURE_HEADER = "X-Technas-Signature";

/**
 * The value of `X-Technas-Signature` for a signed return address: `sha256=` and the hex of the HMAC-SHA256 of the
 * body, with `job.secret` as the key. Sign the very bytes you send.
 *
 *   const body = JSON.stringify({ link: "https://example.com/d.pdf" });
 *   const headers = { "Content-Type": "application/json", [CALLBACK_SIGNATURE_HEADER]: await callbackSignature(secret, body) };
 *
 * @param {string} secret `job.secret`, from ctx.callback({ signed: true })
 * @param {string | Uint8Array} body the body your server sends
 * @returns {Promise<string>}
 */
export async function callbackSignature(secret, body) {
  if (typeof secret !== "string" || !secret) {
    throw new BotError("invalid_callback", "callbackSignature(secret, body): secret is job.secret, from ctx.callback({ signed: true }).");
  }
  if (typeof body !== "string" && !(body instanceof Uint8Array)) {
    throw new BotError("invalid_callback", `callbackSignature(secret, body): body is the text or the bytes your server sends, received ${show(body)}. `
      + "Sign the very bytes you send, e.g. JSON.stringify(...).");
  }
  // Loaded here, only when asked: this file imports nothing when it loads.
  const { createHmac } = await import("node:crypto");
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

/**
 * A return address asked with `ctx.callback`: give `url` to the server that does the work, in a body. Read only.
 *
 *   const job = ctx.callback({ expires: 3600, data: { job: "a1" } });
 *   // your server, when it is done:  POST job.url   { "result": … }   (nothing else: the address is enough)
 *
 * Keep `job.url` like a secret: whoever knows it can hand in a result, once, until it expires, and only to the code of
 * this bot. console.log, JSON.stringify and `ctx.log` write it `…/***`. Signed (`{ signed: true }`), it also has
 * `secret`, never shown either: your server signs its body with it (`callbackSignature`).
 */
export class Callback {
  #url;
  #secret;

  /** @internal Use ctx.callback({ expires, data, key, signed }). */
  constructor(build, { id, url, secret = null, expires, data, key = null, signed = false }) {
    if (build !== BUILD) throw new BotError("invalid_callback", "A return address is asked with ctx.callback({ expires: 3600, data: { job: \"a1\" } }).");
    this.#url = url;
    this.#secret = signed ? secret : null;
    /** Seconds the address waits for the call: 30 to 86,400. */
    this.expires = expires;
    /** What comes back in `result.data`, as plain JSON. */
    this.data = data;
    /** Its key (`result.key`), or null: a new address under the same key replaces the one that waits. */
    this.key = key;
    /** True when the server must sign its body (`X-Technas-Signature`). */
    this.signed = signed === true;
    /** The id of the address, the last part of `url`. Never shown either. */
    Object.defineProperty(this, "id", { value: id, enumerable: false });
    Object.freeze(this);
  }

  /** The address your server calls with POST and a JSON body, once. Keep it like a secret. */
  get url() {
    return this.#url;
  }

  /** The key your server signs its body with, when `signed`; else null. Never shown by console.log nor JSON.stringify. */
  get secret() {
    return this.#secret;
  }

  /** Without the link nor the secret. */
  toJSON() {
    return { url: this.#masked(), expires: this.expires, data: this.data, key: this.key, signed: this.signed };
  }

  /** What console.log shows: the link written …/***. */
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return `Callback ${JSON.stringify(this.toJSON())}`;
  }

  #masked() {
    return this.#url.endsWith(this.id) ? `${this.#url.slice(0, -this.id.length)}***` : "***";
  }

  /** The claim in the format Technas reads: { id, expire_s: 3600, data, cle, signe }. */
  toWire() {
    return { id: this.id, expire_s: this.expires, data: this.data, ...(this.key === null ? {} : { cle: this.key }), ...(this.signed ? { signe: true } : {}) };
  }
}

/**
 * A return address asked with `ctx.callback` was called, or expired: what `bot.onCallback` receives. Read only.
 *
 *   result.body       // the JSON your server sent, or null
 *   result.data       // what ctx.callback({ data }) gave
 *   result.key        // the key of ctx.callback({ key }), or null
 *   result.retry      // 0, then 1 and 2 when Technas plays it again after your code failed
 *   result.expired    // true: nobody called the address in time (result.body is null)
 *   result.canReply   // false: nothing returned is sent (result.blocked says why), ctx.state is kept
 *   result.onCall     // true: the person is still on the call that asked it, the voice says the answer
 */
export class CallbackResult {
  /**
   * @param {{ data?: unknown, key?: string | null, body?: unknown, expired?: boolean, expires?: number | null, received?: number | null,
   *   attempt?: number, retry?: number, task?: string, canReply?: boolean, blocked?: string | null, replyWindow?: number, origin?: Quoted | string | null, sender?: string,
   *   name?: string, country?: string | null, language?: string | null, channel?: string, callId?: string | null }} [fields]
   */
  constructor({ data = null, key = null, body = null, expired = false, expires = null, received = null, attempt = 1, retry = 0, task = "", canReply,
    blocked = null, replyWindow = 0, origin = null, sender = "", name = "", country = null, language = null, channel = Channel.WHATSAPP, callId = null, canShow = false } = {}) {
    /** What `ctx.callback({ data })` gave, as plain JSON. Never read by Technas. */
    this.data = data ?? null;
    /** The key of `ctx.callback({ key })`, or null. */
    this.key = typeof key === "string" && key ? key : null;
    /** True when nobody called the address before it expired: `body` is null. */
    this.expired = expired === true;
    /** The JSON body your server sent (16 KB at most), or null: an empty body, or `expired`. */
    this.body = this.expired ? null : body ?? null;
    /** When the address expires (or expired): seconds since 1970, or null. */
    this.expires = typeof expires === "number" && expires > 0 ? expires : null;
    /** When your server called it: seconds since 1970; null when `expired`. */
    this.received = !this.expired && typeof received === "number" && received > 0 ? received : null;
    /** Its place in a chain of reminders and return addresses, from 1 (100 at most). */
    this.attempt = Number.isInteger(attempt) && attempt >= 1 ? attempt : 1;
    /** 0 the first time; 1, then 2, when Technas plays it again because your code failed and nothing left (the body is kept). */
    this.retry = Number.isInteger(retry) && retry >= 0 ? retry : 0;
    /** A mark of THIS return address (not its link). Never shown to the person. */
    this.task = String(task ?? "");
    /** A `Blocked` constant when nothing returned can be sent, else null. */
    this.blocked = blocked ?? null;
    /** True when what is returned is sent. False: nothing leaves (`blocked` says why), the memory is kept. */
    this.canReply = typeof canReply === "boolean" ? canReply : this.blocked === null;
    /** Seconds the bot may still write to this person (WhatsApp's 24 hours, less a margin). 0 when blocked. */
    this.replyWindow = Number(replyWindow) || 0;
    /** The message that started the chain (`.id`), or null. */
    this.origin = origin instanceof Quoted ? origin : typeof origin === "string" && origin ? new Quoted(origin) : null;
    /** The person's number, digits only. */
    this.sender = String(sender ?? "");
    /** Their first name on the channel, or "". */
    this.name = String(name ?? "");
    /** The country of the number, two letters, or null. */
    this.country = country === undefined || country === null ? null : String(country);
    /** The language of the bot, or null. */
    this.language = language ?? null;
    /** Where the answer goes: `Channel.CALL` while the person is still on the call that asked it (the voice says it), else `Channel.WHATSAPP`. */
    this.channel = String(channel ?? Channel.WHATSAPP);
    /** The call that asked it, while it is still going on (the `id` of CallStart, CallTurn and CallKeys), else null. */
    this.callId = this.channel === Channel.CALL && typeof callId === "string" && callId ? callId : null;
    /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
    this.canShow = canShow === true;
    Object.freeze(this);
  }

  /** True while the person is still on the call that asked this address: what you return is said by the voice. */
  get onCall() {
    return this.channel === Channel.CALL;
  }
}

// Why ctx.callback is refused where it is called. null: it works.
const CALLBACK_ELSEWHERE = "ctx.callback(...) is asked in an answer to a written message, to a turn of a call (onCallStart, onCallSpeech, "
  + "onCallKeys), in bot.onDue or in bot.onCallback: not in a tool, at the end of a call or in a step into the Technas AI.";
// What each Context asked with ctx.callback, what Technas prepared, and whether it may: set by the bot, never by your code.
const callbackOf = new WeakMap();

/** A moment, read in a time zone. `ctx.now()` gives one. */
export class LocalTime {
  #parts;

  /**
   * @param {Date} date
   * @param {string} timezone IANA, e.g. "Africa/Lome"
   * @param {string} [language]
   */
  constructor(date, timezone, language = "fr") {
    /** The instant itself. Its own getters read universal time: prefer the fields below. */
    this.date = date;
    /** The IANA time zone the fields below are read in. */
    this.timezone = timezone;
    /** The language `format` writes in. */
    this.language = language;
    Object.freeze(this);
  }

  #read() {
    if (!this.#parts) {
      const found = {};
      const formatter = new Intl.DateTimeFormat("en-US", { timeZone: this.timezone, hourCycle: "h23", weekday: "short",
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      for (const { type, value } of formatter.formatToParts(this.date)) found[type] = value;
      this.#parts = found;
    }
    return this.#parts;
  }

  /** 0 to 23, in the time zone. */
  get hour() {
    return Number(this.#read().hour);
  }

  /** 0 to 59, in the time zone. */
  get minute() {
    return Number(this.#read().minute);
  }

  /** 1 (Monday) to 7 (Sunday), in the time zone. */
  get weekday() {
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(this.#read().weekday) + 1;
  }

  /** The day in the time zone: "2026-12-14". */
  get isoDate() {
    const p = this.#read();
    return `${p.year}-${p.month}-${p.day}`;
  }

  /**
   * The moment as text, in the time zone and the language of the bot.
   * `format()` gives the date and the time; pass the options of Intl.DateTimeFormat for another shape.
   *
   * @param {Intl.DateTimeFormatOptions} [options]
   */
  format(options = { dateStyle: "long", timeStyle: "short" }) {
    return new Intl.DateTimeFormat(this.language, { ...options, timeZone: this.timezone }).format(this.date);
  }

  toString() {
    return this.format();
  }
}

/** The second argument of your handlers: secrets, log, time, and the memory of the conversation. */
// ---- Settings: values changed without deploying ------------------------------------------------

const SETTING_NAME_RE = /^[a-z][a-z0-9_]{0,39}$/;
// The methods of ctx.settings: a setting of that name would hide them.
const SETTING_RESERVED = Object.freeze(["get", "has", "constructor"]);
// The type of a value, as people read it, and as the manifest says it.
const SETTING_WIRE = Object.freeze({ string: "texte", number: "nombre", boolean: "booleen" });

function settingType(value) {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : null;
  if (typeof value === "string") return value.length <= LIMITS.settingText ? "string" : null;
  return null;
}

/**
 * A value the owner of the bot changes WITHOUT deploying again: `new Bot(name, { settings: [new Setting(...)] })`.
 *
 *   const bot = new Bot("anglais", { settings: [
 *     new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc" }),
 *     new Setting("questions", { default: 20, description: "Questions per test" }),
 *   ] });
 *   bot.onMessage((message, ctx) => (ctx.settings.images === "couleur" ? ... : ...));
 *
 * Change it with `technas settings set anglais images couleur` (or `t.functions.settings.set`, or the Console):
 * the next event of the bot carries the new value, defaults included. The type is the one of `default`: a text,
 * a number or true/false. `choices` (texts or numbers) lists the values allowed; Technas refuses any other. A
 * setting is not a secret: it is shown in the Console. A key goes in `technas secrets set`.
 */
export class Setting {
  /**
   * @param {string} name a lowercase letter, then up to 39 lowercase letters, digits or underscores
   * @param {{ default: string | number | boolean, choices?: Array<string | number>, description?: string }} options
   */
  constructor(name, options = {}) {
    if (typeof name !== "string" || !SETTING_NAME_RE.test(name)) {
      throw new SettingError(`Setting name ${show(name)}: a lowercase letter, then up to 39 lowercase letters, digits or underscores, e.g. new Setting("images", { default: "couleur" }).`);
    }
    if (SETTING_RESERVED.includes(name)) {
      throw new SettingError(`A setting cannot be called "${name}": ctx.settings.${name} is a method. Choose another name.`);
    }
    if (!isObject(options) || !("default" in options)) {
      throw new SettingError(`The setting "${name}" needs a default, e.g. new Setting("${name}", { default: "couleur" }): it also gives its type.`);
    }
    const unknown = Object.keys(options).find((key) => !["default", "choices", "description"].includes(key));
    if (unknown) throw new SettingError(`new Setting("${name}", { ... }) takes default, choices and description: \`${unknown}\` is not one of them.`);
    const { default: fallback, choices = null, description = null } = options;
    const type = settingType(fallback);
    if (type === null) {
      throw new SettingError(`The default of the setting "${name}" is a text of ${LIMITS.settingText} characters at most, a number or true/false, `
        + `received ${show(fallback)}: it also gives the type of the setting.`);
    }
    let allowed = null;
    if (choices !== null && choices !== undefined) {
      if (!Array.isArray(choices)) throw new SettingError(`choices of the setting "${name}" is an array, e.g. choices: ["noir_et_blanc", "couleur"].`);
      if (type === "boolean") throw new SettingError(`The setting "${name}" is true or false: it takes no choices.`);
      if (choices.length < 1 || choices.length > LIMITS.settingChoices) {
        throw new SettingError(`The setting "${name}" has ${choices.length} choices: 1 to ${LIMITS.settingChoices}.`);
      }
      for (const choice of choices) {
        if (settingType(choice) !== type) throw new SettingError(`The choice ${show(choice)} of the setting "${name}" is not a ${type} like its default.`);
      }
      if (new Set(choices).size !== choices.length) throw new SettingError(`The setting "${name}" lists a choice twice.`);
      if (!choices.includes(fallback)) {
        throw new SettingError(`The default ${show(fallback)} of the setting "${name}" is not among its choices (${choices.map(show).join(", ")}).`);
      }
      allowed = Object.freeze([...choices]);
    }
    if (description !== null && description !== undefined && (typeof description !== "string" || description.length > LIMITS.settingDescription)) {
      throw new SettingError(`The description of the setting "${name}" is a text of ${LIMITS.settingDescription} characters at most.`);
    }
    /** Its name: what `ctx.settings.<name>` reads. */
    this.name = name;
    /** The value when nobody set one. */
    this.default = fallback;
    /** The values allowed, or null for any value of its type. */
    this.choices = allowed;
    /** What the Console shows next to it, or null. */
    this.description = description ? description.trim() : null;
    /** "string", "number" or "boolean": the type of `default`. */
    this.type = type;
    Object.freeze(this);
  }

  /** Whether `value` may be set: its type, then its choices. */
  allows(value) {
    return settingType(value) === this.type && (this.choices === null || this.choices.includes(value));
  }

  /** `value` when allowed, else a SettingError that says what is. */
  check(value) {
    if (!this.allows(value)) {
      throw new SettingError(`The setting "${this.name}" does not allow ${show(value)}: `
        + (this.choices ? `one of ${this.choices.map(show).join(", ")}.` : `a ${this.type}.`));
    }
    return value;
  }

  /** What the manifest says of it. */
  toWire() {
    return { nom: this.name, type: SETTING_WIRE[this.type], defaut: this.default, ...(this.choices ? { choix: [...this.choices] } : {}),
      ...(this.description ? { description: this.description } : {}) };
  }
}

/**
 * `ctx.settings`: the settings of the bot, as they are set now (the default when nobody set one). Read-only:
 * change them with `technas settings set`, never from the code.
 *
 *   ctx.settings.images                          // "couleur"
 *   ctx.settings.get("images", "noir_et_blanc")  // the same, with a value for a setting the bot does not declare
 */
export class Settings {
  /** @param {Record<string, string | number | boolean>} [values] */
  constructor(values = {}) {
    for (const [name, value] of Object.entries(isObject(values) ? values : {})) {
      Object.defineProperty(this, name, { value, enumerable: true });
    }
    Object.freeze(this);
  }

  /**
   * The value of a setting, or `fallback` when the bot declares none of that name.
   *
   * @param {string} name
   * @param {unknown} [fallback]
   */
  get(name, fallback = undefined) {
    return Object.prototype.hasOwnProperty.call(this, name) ? this[name] : fallback;
  }

  /** Whether the bot declares the setting `name`. */
  has(name) {
    return Object.prototype.hasOwnProperty.call(this, name);
  }
}

/**
 * The value of each declared setting: the one given when allowed, else its default. `strict` (a test on your
 * machine): an unknown setting or a value not allowed throws SettingError instead of being left out.
 */
function settingValues(declared, given, strict, where = "settings") {
  const values = Object.fromEntries([...declared.values()].map((setting) => [setting.name, setting.default]));
  if (!isObject(given) || Array.isArray(given)) {
    if (strict && given !== null && given !== undefined) {
      throw new SettingError(`${where} is an object, e.g. { settings: { images: "couleur" } }, received ${show(given)}.`);
    }
    return new Settings(values);
  }
  for (const [name, value] of Object.entries(given)) {
    const setting = declared.get(name);
    if (!setting) {
      if (strict) {
        throw new SettingError(`The bot declares no setting "${name}" (declared: ${[...declared.keys()].join(", ") || "none"}): `
          + `add new Setting("${name}", { default: ... }) to new Bot(name, { settings: [...] }).`);
      }
      continue;
    }
    if (strict) values[name] = setting.check(value);
    else if (setting.allows(value)) values[name] = value;
  }
  return new Settings(values);
}

// ---- The profile: what the bot keeps of one person ------------------------------------------------

// The methods of ctx.profile: a key of that name would hide them, so the code cannot write one.
const PROFILE_METHODS = Object.freeze(["get", "clear"]);

// ── The referral programme of a bot (technas.referral in Python): typed objects, nothing to store yourself ──

const MILESTONE_NAME = /^[a-z0-9_]{1,40}$/;
const MAX_PER_MONTH = 100;

/** A referral declared or used the wrong way: the message says how to write it. */
export class ReferralError extends Error {
  constructor(message) { super(message); this.name = "ReferralError"; }
}

/** What the friend must reach for the rewards to fall, named by you: `new Milestone("test_done")`. */
export class Milestone {
  constructor(name) {
    if (typeof name !== "string" || !MILESTONE_NAME.test(name)) {
      throw new ReferralError(`new Milestone(name): lowercase letters, digits and _ (40 at most), e.g. new Milestone("test_done") (got ${JSON.stringify(name)}).`);
    }
    this.name = name;
    Object.freeze(this);
  }
  toString() { return this.name; }
}

/** The cap: rewards for ONE referrer per calendar month (UTC), 1 to 100. Over it, only the friend is rewarded. */
export class PerMonth {
  constructor(rewards) {
    if (!Number.isInteger(rewards) || rewards < 1 || rewards > MAX_PER_MONTH) {
      throw new ReferralError(`new PerMonth(rewards): a whole number from 1 to ${MAX_PER_MONTH} (got ${JSON.stringify(rewards)}).`);
    }
    this.rewards = rewards;
    Object.freeze(this);
  }
  toWire() { return { par_mois: this.rewards }; }
}

/** The programme: `new Referral({ reward: "one free lesson", when: new Milestone("test_done"), cap: new PerMonth(5) })`. */
export class Referral {
  constructor({ reward, when, cap = new PerMonth(MAX_PER_MONTH) } = {}) {
    if (!(when instanceof Milestone)) throw new ReferralError('new Referral({ when }): a Milestone, when: new Milestone("test_done").');
    if (!(cap instanceof PerMonth)) throw new ReferralError("new Referral({ cap }): a PerMonth, cap: new PerMonth(5).");
    if (reward === undefined || reward === null) throw new ReferralError('new Referral({ reward }): what you give, e.g. reward: "one free lesson".');
    this.reward = reward;
    this.when = when;
    this.cap = cap;
    Object.freeze(this);
  }
  toWire() { return { jalon: this.when.name, plafond: this.cap.toWire() }; }
}

/** Who is rewarded in this run. */
export const ReferralRole = Object.freeze({ REFERRER: "referrer", REFERRED: "referred" });

/** Given to `bot.onReferralReward`: one reward, for the person of this run (`ctx.profile` is theirs). */
export class ReferralReward {
  constructor({ role, milestone, capped = false, reward, canReply = true }) {
    this.role = role === ReferralRole.REFERRER ? ReferralRole.REFERRER : ReferralRole.REFERRED;
    this.milestone = new Milestone(milestone || "milestone");
    /** The friend was rewarded but the referrer had reached the cap of the month. */
    this.capped = Boolean(capped);
    /** What `new Referral({ reward })` declared. */
    this.reward = reward;
    /** False outside WhatsApp's 24 hours: give the reward anyway, only the message waits. */
    this.canReply = canReply !== false;
    Object.freeze(this);
  }
}

/** `ctx.referral`: this person's own link and code, and the milestone this turn reaches. */
export class ReferralLink {
  #given;
  #programme;
  #reached = null;
  constructor(given, programme) {
    this.#given = isObject(given) ? given : {};
    this.#programme = programme ?? null;
  }
  /** This person's code (`K7F2`), or null (no person). */
  get code() { return this.#given.code ? String(this.#given.code) : null; }
  /** This person's link to share, or null (no person). */
  link() { return this.#given.link ? String(this.#given.link) : null; }
  /** This person reached `milestone` in this turn: the friend who came by a link and the referrer are rewarded (once). */
  reach(milestone) {
    const name = milestone instanceof Milestone ? milestone.name : new Milestone(String(milestone)).name;
    if (this.#programme && name !== this.#programme.when.name) {
      throw new ReferralError(`ctx.referral.reach("${name}"): this bot's milestone is "${this.#programme.when.name}".`);
    }
    this.#reached = name;
  }
  /** @internal */
  get reached() { return this.#reached; }
}

// The same, in French, like the rest of the SDK.
export const Jalon = Milestone;
export const ParMois = PerMonth;
export const Parrainage = Referral;

const referralOf = new WeakMap();

// ── One person, one account, on every channel (technas.linking in Python) ──
//
// A person who writes on WhatsApp and on Telegram is two people for your code, until they link the two themselves. Your
// bot proposes it; Technas sends the code, checks it, asks to confirm on the other channel and tells the first one.
// Your code never sees the link code, nor the number or the id of the other channel. `ctx.profile` and `ctx.state` stay
// those of each channel: nothing is merged. The credits of `technas/credits` are the exception: 24 hours after a channel
// joined the account, the linked channels share ONE balance. The whole journey, here: `await bot.testLinking()`.

/** What happened to a conversation: `change.kind === AccountChangeKind.LINKED`. */
export const AccountChangeKind = constants({
  Linked: "linked",
  /** Removed by the person, from this channel or from another one of the account. */
  Unlinked: "unlinked",
  /** « It wasn't me », on the channel that gave the code. */
  Cancelled: "cancelled",
});

/**
 * ONE conversation joined or left an account: what `bot.onAccountChange` receives. The first link sends two of them, one
 * per conversation. `ctx.account` is this conversation's account AFTER the change.
 */
export class AccountChange {
  constructor({ kind = AccountChangeKind.LINKED, channel = Channel.WHATSAPP, accountId = "", sender = "" } = {}) {
    this.kind = String(kind ?? "");
    /** The channel of this conversation. */
    this.channel = String(channel ?? "");
    /** The account it joined, or the one it left (`"acc_…"`): the key of your own database. */
    this.accountId = String(accountId ?? "");
    /** This conversation, as in `message.sender`. Never the others. */
    this.sender = String(sender ?? "");
    Object.freeze(this);
  }
  /** The change carried by an `account.changed` event. */
  static fromEvent(event) {
    return new AccountChange({ kind: event?.change, channel: event?.channel, accountId: event?.account_id, sender: event?.from });
  }
}

/** What `bot.testAccountChange` gives back. Nothing is ever sent to the person. */
export class AccountChangeResult {
  constructor(change, state, logs, wire, profile = {}) {
    this.change = change;
    this.state = state;
    this.logs = Object.freeze([...logs]);
    /** The exact answer sent to Technas. */
    this.wire = wire;
    this.profile = profile;
    Object.freeze(this);
  }
}

const LINK_ELSEWHERE = "ctx.account.proposeLink(), manage() and unlink() work in an answer to a written message (bot.onMessage, "
  + "bot.onChoice, bot.onMedia): elsewhere the person has not just written.";

/** Account linking used the wrong way: the message says how to write it. */
export class LinkingError extends Error {
  constructor(message) { super(message); this.name = "LinkingError"; }
}

/** `ctx.account`: the account that gathers the channels this person linked themselves. */
export class AccountLink {
  #given;
  #declared;
  #asked = null;
  /** @internal */
  refused = LINK_ELSEWHERE;
  constructor(given = null, declared = false) {
    this.#given = declared && isObject(given) && typeof given.linked === "boolean" ? given : null;
    this.#declared = declared;
    Object.defineProperty(this, "refused", { enumerable: false });
  }
  /**
   * True when Technas opened linking for this bot and knows about this person. False: say nothing about accounts, it
   * does NOT mean « not linked » (linking is closed, or could not be read just now).
   */
  get available() { return this.#given !== null; }
  /** True when this person linked this channel with at least one other. */
  get linked() { return this.#given?.linked === true; }
  /**
   * The account (`"acc_…"`), the same on every linked channel and stable: a key for your own database. null before the
   * first link. It can stay when `linked` is false: the other channel left, this one kept the account.
   */
  get id() { return this.#given?.id ? String(this.#given.id) : null; }
  /** The channels of the account (`["whatsapp", "telegram"]`), empty without an account. */
  get channels() { return Object.freeze((Array.isArray(this.#given?.channels) ? this.#given.channels : []).map(String)); }
  #usable() {
    if (!this.#declared) throw new LinkingError("ctx.account needs bot.linkAccounts() first, under new Bot(\"…\", { channels: [...] }).");
    if (this.refused) throw new LinkingError(this.refused);
    return this.available;
  }
  #ask(what) {
    if (!this.#usable()) return false;
    this.#asked = what;
    return true;
  }
  /**
   * Technas sends this person a code to write on another channel, right after your answer. True when it will; false when
   * linking is not open: answer something else. Also works to add a third channel.
   */
  proposeLink() { return this.#ask("proposer"); }
  /**
   * Technas shows its own screen, right after your answer: the linked channels, « link another », « unlink » for each. It
   * fits the buttons of every channel. True when it will; false when linking is not open.
   */
  manage() { return this.#ask("gerer"); }
  /**
   * Without argument, THIS channel leaves the account, now: the next message says `linked` false.
   *
   * `unlink(Channel.INSTAGRAM)`: that one leaves (a lost phone), this one keeps the account. Technas asks the person to
   * confirm first, and tells the channel that left when it still may write there. False when linking is not open, or when
   * that channel is not in the account.
   */
  unlink(channel) {
    if (channel === undefined || channel === null) return this.#ask("delier");
    if (!this.channels.includes(channel)) {
      if (!WRITTEN.includes(channel)) throw new LinkingError(`ctx.account.unlink(${show(channel)}): a Channel, e.g. ctx.account.unlink(Channel.TELEGRAM).`);
      this.#usable();
      return false;
    }
    return this.#ask(`delier:${channel}`);
  }
  /** Every OTHER channel leaves the account; this one keeps it. Technas asks to confirm first. False when linking is not open. */
  unlinkAll() { return this.#ask("delier_tout"); }
  /** @internal */
  toWire() { return this.#asked; }
}

// `account` of a test, as Technas writes it in an event: true, the linked channels, or that very object.
function localAccount(account, method) {
  if (isObject(account) && !Array.isArray(account)) return account;
  const channels = account === true ? [] : Array.isArray(account) ? [...new Set(account.map(String))] : null;
  if (channels === null || (account !== true && (channels.length < 2 || !channels.every((one) => WRITTEN.includes(one))))) {
    throw new BotError("invalid_event", `${method}: \`account\` is true (linking is open, this person linked nothing) or the channels they linked, `
      + `two at least: { account: [Channel.WHATSAPP, Channel.TELEGRAM] }, received ${show(account)}.`);
  }
  return { id: channels.length ? `acc_${"0".repeat(24)}` : null, linked: channels.length > 0, channels: WRITTEN.filter((one) => channels.includes(one)) };
}

const accountOf = new WeakMap();

const profileOf = new WeakMap();

// A number written the way people read it (1,234): the messages of the profile say sizes so.
const thousands = (n) => n.toLocaleString("en-US");

/**
 * The object ctx.profile is: plain data the code changes in place, with `get(key, fallback)` and `clear()` that are
 * NOT enumerable (JSON.stringify and Object.keys leave them out). Writing a key `get` or `clear` throws ProfileError.
 */
function profileObject(values) {
  const profile = {};
  const reserved = (name) => () => {
    throw new ProfileError(`ctx.profile.${name} is a method: a key cannot be called "${name}". Choose another name, e.g. ctx.profile.${name}_ = ...`);
  };
  Object.defineProperty(profile, "get", {
    get: () => (key, fallback = undefined) => (Object.prototype.hasOwnProperty.call(profile, key) && !PROFILE_METHODS.includes(key) ? profile[key] : fallback),
    set: reserved("get"), enumerable: false, configurable: false,
  });
  Object.defineProperty(profile, "clear", {
    get: () => () => {
      for (const key of Object.keys(profile)) delete profile[key];
    },
    set: reserved("clear"), enumerable: false, configurable: false,
  });
  for (const [key, value] of Object.entries(values)) {
    // defineProperty, not `=`: a key "__proto__" stays a key.
    if (!PROFILE_METHODS.includes(key)) Object.defineProperty(profile, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return profile;
}

// The profile in compact JSON: what tells a change apart, what is weighed. Anything that is not JSON throws.
function profileJson(profile) {
  if (!isObject(profile) || Array.isArray(profile)) {
    throw new ProfileError(`ctx.profile is an object, e.g. ctx.profile.niveau = "B1", received ${show(profile)}.`);
  }
  let text;
  try {
    text = JSON.stringify(profile, (key, value) => {
      if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
        throw new TypeError(`${key ? `"${key}" holds` : "it is"} a ${typeof value}`);
      }
      return value;
    });
  } catch (error) {
    throw new ProfileError(`ctx.profile must be JSON (texts, numbers, booleans, null, lists and objects): ${error?.message ?? error}. `
      + "Store a text or a number, not a function nor an object that contains itself.");
  }
  const size = bytes(text);
  if (size > LIMITS.profile) {
    throw new ProfileError(`ctx.profile weighs ${thousands(size)} bytes as JSON, ${thousands(LIMITS.profile)} at most: keep short values `
      + "(a level, a language, a choice), and the rest in your own database.");
  }
  return text;
}

// What the event carries: an object for a person ({} when nothing is kept), anything else when there is none (a web request).
function profileGiven(given) {
  return isPlain(given) ? JSON.parse(JSON.stringify(given)) : null;
}

/**
 * After the handler: `profile`, a plain copy of ctx.profile (what a test gives back), and `wire`, `{ profil }` when
 * the handler changed it (null once emptied), else `{}`. Without a person, nothing is ever sent.
 */
async function profileAfter(ctx) {
  await ctx[CREDITS_TURN]("flush");        // the shared balance of technas/credits: what the turn spent goes to the account
  const kept = profileOf.get(ctx);
  const text = profileJson(kept.profile);
  const profile = JSON.parse(text);
  const reached = referralOf.get(ctx)?.reached;
  // What ctx.limits.grant asked rides along with every answer of a conversation (`accorder`).
  const granted = ctx.limits.granted;
  const jalon = { ...(reached ? { jalon: reached } : {}), ...(granted.length ? { accorder: granted } : {}) };
  if (kept.before === null || text === kept.before) return { profile, wire: { ...jalon } };
  return { profile, wire: { profil: Object.keys(profile).length ? profile : null, ...jalon } };
}

// A test on this machine: the profile it plays, checked as Technas would send it (always a person).
function testProfile(profile, method) {
  if (profile === undefined || profile === null) return {};
  if (!isPlain(profile)) {
    throw new ProfileError(`${method}: \`profile\` is a plain object, e.g. { profile: { niveau: "B1" } } ({} starts over), received ${show(profile)}.`);
  }
  const reserved = Object.keys(profile).find((key) => PROFILE_METHODS.includes(key));
  if (reserved) throw new ProfileError(`${method}: \`profile\` cannot hold a key "${reserved}": ctx.profile.${reserved} is a method.`);
  return JSON.parse(profileJson(profile));
}

// ── Technas Identity (ctx.identity; t.identity reads the same objects) ─────────────────────────────────────
//
// Is this name the one on the person's identity document? Asked once per person and per app. In a hosted bot the
// person is the one who wrote: Technas knows them, the code cannot verify somebody else.
//
//   const v = await ctx.identity.start("Kossi Agbeko", { country: "TG" });
//   if (v.url) return Reply.link("Vérifie ton identité ici :", { button: "Ouvrir", url: v.url });
//   const s = await ctx.identity.status();         // IdentityStatus: verified, state, name, since
//
// The answer never carries an image, a document number or a birth date: Technas does not keep them. Paid in
// Technas credits at the verdict the provider charges (an abandoned session costs nothing). Opened account by
// account: elsewhere every call throws IdentityNotAvailable. In your tests: `bot.testIdentity` (a MemoryIdentity).
// No dependency: this part travels with a hosted bot.

/** The longest name `start` takes. */
export const MAX_DECLARED_NAME = 200;
const IDENTITY_PERSON_RE = /^[\p{L}\p{N}_.:@+-]{1,128}$/u;
const IDENTITY_COUNTRY_RE = /^[A-Za-z]{2}$/;
const IDENTITY_TIMEOUT_MS = 20_000;
const IDENTITY_USER_AGENT = "technas-node";

/**
 * Where a verification stands: `status.state === IdentityState.VERIFIED`. `OPEN` (link sent, not opened),
 * `IN_PROGRESS`, `VERIFIED`, `TO_REVIEW` (the name is almost the one on the document: a person of your team decides
 * in the Console), `REJECTED` (another name: start again with the right one), `EXPIRED`, `CANCELED`, `WITHDRAWN`
 * (erased on request: remove what carries the name). `status.state` is null when nothing was ever asked.
 */
export const IdentityState = Object.freeze({
  OPEN: "ouverte", IN_PROGRESS: "en_cours", VERIFIED: "verifiee", TO_REVIEW: "a_revoir",
  REJECTED: "refusee", EXPIRED: "expiree", CANCELED: "annulee", WITHDRAWN: "retiree",
});
const IDENTITY_STATES = new Set(Object.values(IdentityState));
const IDENTITY_PENDING = new Set([IdentityState.OPEN, IdentityState.IN_PROGRESS, IdentityState.TO_REVIEW]);

/** Something Technas refused or could not do about an identity. `code` is stable, the message says why. */
export class IdentityError extends BotError {
  static code = "identity_error";
  /** @param {string} message @param {string | null} [code] */
  constructor(message, code = null) {
    super(code || new.target.code, message);
  }
}

/** `ctx.identity` is not offered here: outside a turn of a hosted bot, or not opened for this account. */
export class IdentityNotAvailable extends IdentityError {
  static code = "not_available";
}

/** Technas could not answer for now: try again. Nothing was charged. */
export class IdentityUnavailable extends IdentityError {
  static code = "unavailable";
}

/** The account has too few Technas credits for a verification: nothing was opened. */
export class NoCreditsForIdentity extends IdentityError {
  static code = "insufficient_credits";
}

const IDENTITY_ERRORS = Object.freeze({
  identity_not_available: IdentityNotAvailable, not_available: IdentityNotAvailable, identity_disabled: IdentityNotAvailable,
  live_not_open: IdentityNotAvailable, service_disabled: IdentityNotAvailable, unauthorized: IdentityNotAvailable,
  identity_unavailable: IdentityUnavailable, unavailable: IdentityUnavailable, insufficient_credits: NoCreditsForIdentity,
});

/** The document Technas read: `type` (`passport`, `id_card` or `driving_license`) and `country` (two letters, `TG`). */
export class IdentityDocument {
  constructor(type = null, country = null) {
    this.type = typeof type === "string" ? type : null;
    this.country = typeof country === "string" ? country : null;
    Object.freeze(this);
  }
}

function identityDate(value) {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// What Technas answers, as the fields of an IdentityStatus: the name, the date and the document only when verified.
function identityFields(raw) {
  const d = isObject(raw) ? raw : {};
  const state = IDENTITY_STATES.has(d.state) ? d.state : null;
  const verified = d.verified === true && (state === null || state === IdentityState.VERIFIED);
  const doc = verified && isObject(d.document) ? d.document : null;
  return {
    verified, state,
    verificationId: typeof d.verification_id === "string" ? d.verification_id : null,
    name: verified && typeof d.name === "string" ? d.name : null,
    since: verified ? identityDate(d.since) : null,
    document: doc ? new IdentityDocument(doc.type, doc.country) : null,
    assurance: verified && typeof d.assurance === "string" ? d.assurance : null,
  };
}

/** Is the name verified, and when it is: `name` (AS WRITTEN ON THE DOCUMENT, not the one declared), `since`, `document`. */
export class IdentityStatus {
  /** @internal Read with IdentityStatus.parse(...), or given by `status()`. */
  constructor(fields, freeze = true) {
    /** True only once Technas Identity verified the name. */
    this.verified = fields.verified === true;
    /** An `IdentityState` constant; null: nothing was ever asked for this person. */
    this.state = fields.state ?? null;
    this.verificationId = fields.verificationId ?? null;
    /** The name READ on the document. Only when `verified`. */
    this.name = fields.name ?? null;
    /** @type {Date | null} */
    this.since = fields.since ?? null;
    /** @type {IdentityDocument | null} */
    this.document = fields.document ?? null;
    this.assurance = fields.assurance ?? null;
    if (freeze) Object.freeze(this);
  }

  /** A verification is under way (a link to open, the provider's page, a review): wait, do not start another one. */
  get pending() {
    return this.state !== null && IDENTITY_PENDING.has(this.state);
  }

  /** What Technas answers (`verified`, `state`, `verification_id`, `name`, `since`, `document`, `assurance`), as an object. */
  static parse(raw) {
    return new IdentityStatus(identityFields(raw));
  }
}

/** What `start` gives: the status, plus the link to send when there is one (`url`, not enumerable: kept out of logs). */
export class IdentityVerification extends IdentityStatus {
  /** @internal */
  constructor(fields, url = null, expiresAt = null) {
    super(fields, false);
    // The link opens the person's verification: out of JSON.stringify and console.log, like a secret.
    Object.defineProperty(this, "url", { value: typeof url === "string" && url.startsWith("https://") ? url : null, enumerable: false });
    /** @type {Date | null} */
    this.expiresAt = expiresAt;
    Object.freeze(this);
  }

  static parse(raw) {
    const d = isObject(raw) ? raw : {};
    return new IdentityVerification(identityFields(d), d.url, identityDate(d.expires_at));
  }
}

// The same checks as Technas, before the network: a wrong request costs no call.
/** @internal */
export function identityPerson(person) {
  if (typeof person !== "string" || !IDENTITY_PERSON_RE.test(person)) {
    throw new IdentityError("person: letters, digits and . : @ + - _ only, 1 to 128 characters", "invalid_request");
  }
  return person;
}

// The two letters of a country: `Country.TG` of technas/bot, the one of technas/pay, or the text itself.
const isoCode = (country) => (country !== null && typeof country === "object" && typeof country.code === "string" ? country.code : country);

/** @internal */
export function identityStartBody(declaredName, returnUrl, country) {
  if (typeof declaredName !== "string" || declaredName.trim().length < 2 || declaredName.trim().length > MAX_DECLARED_NAME) {
    throw new IdentityError(`declaredName: the full name on the document, 2 to ${MAX_DECLARED_NAME} characters`, "invalid_request");
  }
  const body = { declared_name: declaredName.trim().split(/\s+/).join(" ") };
  if (returnUrl !== undefined && returnUrl !== null) {
    if (typeof returnUrl !== "string" || !returnUrl.startsWith("https://") || returnUrl.length > 500) {
      throw new IdentityError("returnUrl: an https:// address, 500 characters at most", "invalid_request");
    }
    body.return_url = returnUrl;
  }
  if (country !== undefined && country !== null) {
    const code = isoCode(country);
    if (typeof code !== "string" || !IDENTITY_COUNTRY_RE.test(code)) throw new IdentityError("country: two letters, for example TG", "invalid_request");
    body.country = code.toUpperCase();
  }
  return body;
}

function identityOptions(options, where) {
  if (options === undefined || options === null) return {};
  if (!isPlain(options)) throw new IdentityError(`${where} takes the name, then { country, returnUrl }, received ${show(options)}.`, "invalid_request");
  const unknown = Object.keys(options).find((key) => key !== "country" && key !== "returnUrl");
  if (unknown) throw new IdentityError(`${where}: \`${unknown}\` is not an option (country, returnUrl).`, "invalid_request");
  return options;
}

/**
 * `ctx.identity`: the identity of the person who wrote. `await start(declaredName)` and `await status()`.
 * In your tests: `bot.testIdentity` (a `MemoryIdentity`).
 */
export class PersonIdentity {
  #ask;

  /** @internal Given by the context: `ctx.identity`. */
  constructor(ask) {
    if (typeof ask !== "function") throw new IdentityError("ctx.identity is given by the context: read ctx.identity, or use bot.testIdentity in a test.");
    this.#ask = ask;
  }

  /**
   * Opens the verification of this person (or gives the one under way, or the verified one).
   * `declaredName`: the full name the person TYPED, as on their document. `country`: two letters, when you know it
   * (it chooses the provider). `returnUrl`: where to send the person afterwards (https:// only). Send `.url` when
   * there is one; null means verified already, or being reviewed. Charged in the account's Technas credits at the
   * verdict the provider charges.
   *
   * @param {string} declaredName
   * @param {{ country?: string, returnUrl?: string }} [options]
   * @returns {Promise<IdentityVerification>}
   */
  async start(declaredName, options) {
    const { country, returnUrl } = identityOptions(options, "ctx.identity.start(declaredName, options)");
    return IdentityVerification.parse(await this.#ask("start", identityStartBody(declaredName, returnUrl, country)));
  }

  /** Is this person's name verified, and since when. @returns {Promise<IdentityStatus>} */
  async status() {
    return IdentityStatus.parse(await this.#ask("status", null));
  }
}

// Each call goes to Technas, the token of the turn in a header (never in the address).
function identityOverHttp(url, token) {
  return async (action, body) => {
    let response;
    try {
      response = await fetch(`${url.replace(/\/+$/, "")}/${action}`, {
        method: "POST", body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(IDENTITY_TIMEOUT_MS),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "User-Agent": IDENTITY_USER_AGENT },
      });
    } catch (error) {
      throw new IdentityUnavailable(`Technas could not be reached (${error?.name ?? "Error"}): try again.`);
    }
    const said = await response.json().catch(() => null);
    if (!response.ok) {
      const code = isObject(said) ? String(said.code ?? said.error ?? "") : "";
      const Kind = IDENTITY_ERRORS[code] ?? (response.status >= 500 ? IdentityUnavailable : IdentityError);
      throw new Kind(isObject(said) && said.message ? String(said.message) : `Technas answered ${response.status}`, code || null);
    }
    return isObject(said) ? said : {};
  };
}

async function identityNotAvailable() {
  throw new IdentityNotAvailable("ctx.identity is not offered here: it exists during a turn of a hosted bot, on an account Technas opened to "
    + "identity verification. In a test, use bot.testIdentity.");
}

/** @internal What the launcher put on the context (`ctx.identite`: an address and a token for THIS person and THIS turn). */
export function identityFromContext(access) {
  if (isObject(access) && typeof access.url === "string" && typeof access.jeton === "string") return new PersonIdentity(identityOverHttp(access.url, access.jeton));
  return new PersonIdentity(identityNotAvailable);
}


// ---- What a paid call was for (X-Technas-* headers, read by the Console) -------------------------------------

const CALL_LABEL_MAX = 80;

/** The bot, the person and the exchange of one run: the label of the paid calls made during it. */
function callLabelOf(bot, event) {
  const said = (v) => (v === null || v === undefined || v === "" ? null : String(v));
  return {
    source: said(bot),
    person: said(event.name) ?? said(event.from),
    exchange: said(event.id) ?? said(event.call) ?? said(event.run) ?? said(event.task),
  };
}

/** The headers of a label: one line, 80 characters at most, percent-encoded. */
function callLabelHeaders(label) {
  const headers = {};
  if (!isObject(label)) return headers;
  for (const [key, name] of [["label", "Label"], ["source", "Source"], ["person", "Person"], ["exchange", "Exchange"]]) {
    const value = label[key];
    if (value === null || value === undefined) continue;
    const text = String(value).split(/\s+/).filter(Boolean).join(" ").slice(0, CALL_LABEL_MAX);
    if (text) headers[`X-Technas-${name}`] = encodeURIComponent(text);
  }
  return headers;
}

// What the call says itself (a `label` given to llm.chat) wins over the run's.
function withCallLabel(headers, label) {
  if (!label || !Object.keys(label).length) return headers;
  const given = headers instanceof Headers ? Object.fromEntries(headers.entries()) : { ...(headers ?? {}) };
  const lower = new Set(Object.keys(given).map((k) => k.toLowerCase()));
  for (const [k, v] of Object.entries(label)) if (!lower.has(k.toLowerCase())) given[k] = v;
  return given;
}

/**
 * The same `ctx.identity`, in memory, for your tests: same refusals, no network, no credits.
 * `started`: the names declared, in order. Move the person along as the provider would: `verify("KPODAR Akossiwa")`,
 * `review()`, `reject()`, `withdraw()`. `closed = true`: every call throws IdentityNotAvailable, as on an account
 * Technas has not opened.
 */
export class MemoryIdentity extends PersonIdentity {
  static LINK = "https://pay-api.example.com/identity/v/test-link";
  #state = null;
  #name = null;
  #since = null;

  constructor() {
    super((action, body) => this.#answer(action, body));
    /** The names declared with `start`, in order. @type {string[]} */
    this.started = [];
    /** True: behaves as an account Technas has not opened. */
    this.closed = false;
  }

  #view() {
    const view = { verified: this.#state === IdentityState.VERIFIED, state: this.#state };
    if (this.#state !== null) view.verification_id = "00000000-0000-0000-0000-000000000001";
    if (this.#state === IdentityState.VERIFIED) {
      Object.assign(view, { name: this.#name, since: this.#since ? this.#since.toISOString() : null,
        document: { type: "id_card", country: "TG" }, assurance: "substantial" });
    }
    return view;
  }

  async #answer(action, body) {
    if (this.closed) await identityNotAvailable();
    if (action === "start") {
      this.started.push(String(body?.declared_name));
      if (![IdentityState.VERIFIED, IdentityState.TO_REVIEW, IdentityState.IN_PROGRESS].includes(this.#state)) this.#state = IdentityState.OPEN;
      const link = this.#state === IdentityState.OPEN || this.#state === IdentityState.IN_PROGRESS ? MemoryIdentity.LINK : null;
      return { ...this.#view(), url: link };
    }
    return this.#view();
  }

  /** The person showed a document with this name. @param {string} name @param {Date} [since] */
  verify(name, since = new Date()) {
    [this.#state, this.#name, this.#since] = [IdentityState.VERIFIED, name, since];
  }

  /** The name is almost the one on the document: a person of the team decides. */
  review() {
    this.#state = IdentityState.TO_REVIEW;
  }

  /** Another name was on the document. */
  reject() {
    [this.#state, this.#name, this.#since] = [IdentityState.REJECTED, null, null];
  }

  /** Erased on request. */
  withdraw() {
    [this.#state, this.#name, this.#since] = [IdentityState.WITHDRAWN, null, null];
  }

  /** Back to nobody verified, nothing started, open. */
  clear() {
    this.started.length = 0;
    [this.#state, this.#name, this.#since] = [null, null, null];
    this.closed = false;
  }
}

// A Credits of technas/credits, which this file does not import: it travels only when the bot imports it.
const CREDITS_MARK = Symbol.for("technas.credits");
// Around every handler of a person: the balance shared by the channels they linked is read before, written after.
const CREDITS_TURN = Symbol("technas.credits.turn");
// The same for technas/sales: a Product, and a Credits with packs in Stars, carry its classes under this mark.
const SALES_MARK = Symbol.for("technas.sales");
const CHAT_MARK = Symbol.for("technas.sales.technas_chat");

export class Context {
  #bubbles = null;
  #identity;
  #db;
  #files;
  #credits;
  #sales;
  #secrets;
  #log;
  #now;
  #state;
  #client;
  #connect;
  #callLabel;
  #window;
  #settings;
  #proofs;
  #persona;
  #preloaded;
  #track;
  #model;

  /**
   * Built by the bot for each event. You never build one: `bot.testMessage` and `bot.testTool` do.
   *
   * @param {{ function?: string, version?: number, secrets?: Record<string, string>, deadline?: number, log?: Function }} [raw]
   * @param {{ timezone?: string, language?: string, now?: number, state?: Record<string, unknown>, technas?: object, connect?: Function,
   *   callbacks?: Array<{ id: string, url: string, secret?: string }>, replyWindowUntil?: number | null, settings?: Settings,
   *   profile?: Record<string, unknown> | null, user?: User | null, proofs?: object | null }} [more]
   *   replyWindowUntil: what the event says in `reply_window_until`, seconds since 1970, or null (the 24 hours are over);
   *   profile: what the event says in `profile`, an object, or null when it has no person (nothing is then kept)
   */
  constructor(raw = {}, { timezone = "UTC", language = "fr", now, state = {}, technas = null, connect = null, callbacks, replyWindowUntil = null, settings = null,
    profile = null, user = null, referral = null, account = null, proofs = null, usage = null, persona = null, preloaded = null } = {}) {
    /** The person who wrote: `ctx.user.phone`, `ctx.user.country` (`Country.TG`); null when nobody wrote (a web request). */
    this.user = user instanceof User ? user : null;
    /** The name of the bot. */
    this.function = String(raw.function ?? "");
    /** The version in service (0 in a local run). */
    this.version = raw.version ?? 0;
    this.#track = trackOf(raw);
    this.#model = raw.model ?? null;
    /** When the run must be over: milliseconds since 1970, like Date.now(). See `remaining()`. */
    this.deadline = typeof raw.deadline === "number" ? raw.deadline : Date.now() + 3000;
    /** The time zone of the conversation (IANA). */
    this.timezone = timezone;
    /** The language of the bot. */
    this.language = language;
    this.#secrets = Object.freeze({ ...(isObject(raw.secrets) ? raw.secrets : {}) });
    this.#log = typeof raw.log === "function" ? raw.log : (...values) => console.log(...values);
    this.#now = typeof now === "number" ? now * 1000 : null;
    this.#state = state;
    this.#client = technas;
    this.#connect = connect;
    this.#callLabel = callLabelHeaders(raw.callLabel);
    this.#window = typeof replyWindowUntil === "number" && Number.isFinite(replyWindowUntil) && replyWindowUntil > 0 ? replyWindowUntil * 1000 : null;
    this.#settings = settings instanceof Settings ? settings : new Settings(isObject(settings) ? settings : {});
    this.#proofs = isObject(proofs) ? new Proofs(proofs) : null;
    // What Technas says of this person: their persona, and what it read when it answered the call.
    this.#persona = typeof persona === "string" ? persona : null;
    this.#preloaded = isObject(preloaded) ? preloaded : {};
    /** Lift your limits for one person: `ctx.limits.grant(message.sender, { messages: 100 })`, `{ calls: 2 }`, `{ callMinutes: 30 }`. */
    this.limits = new Limits(usage);
    // Technas Identity for the person who wrote: what a test gives (bot.testIdentity), else what the launcher put on the context.
    this.#identity = raw.identity instanceof PersonIdentity ? raw.identity : identityFromContext(raw.identite);
    // The database of the bot: what a test gives (bot.testDb), else what the launcher put on the context.
    this.#db = raw.db instanceof Database ? raw.db : databaseFromContext(raw.documents);
    // The files the bot makes: what a test gives (bot.testFiles), else what the launcher put on the context.
    this.#files = raw.files instanceof Files ? raw.files : filesFromContext(raw.fichiers);
    // The credits the bot declared (bot.credits), or null.
    this.#credits = raw.credits?.[CREDITS_MARK] === true ? raw.credits : null;
    // What the bot sells (bot.sell), and what Technas says of the Stars here: "open" or why not.
    this.#sales = raw.sales ?? null;
    laterOf.set(this, { asked: [], refused: LATER_ELSEWHERE });
    referralOf.set(this, new ReferralLink(referral?.given, referral?.programme));
    accountOf.set(this, new AccountLink(account?.given, account?.declared === true));
    callbackOf.set(this, { asked: [], refused: CALLBACK_ELSEWHERE, offers: offersOf(callbacks) });
    cancelOf.set(this, { keys: [], all: false, refused: CANCEL_ELSEWHERE });
    updateOf.set(this, { asked: [], called: false, can: false, group: false, channel: null, trial: raw?.[TRIAL] === true, refused: UPDATE_ELSEWHERE });
    sendOf.set(this, { asked: [], refused: SEND_ELSEWHERE });
    // What Technas keeps of this person for this bot; `before` (its JSON as it came) is null without a person.
    const person = profileGiven(profile);
    const kept = profileObject(person ?? {});
    profileOf.set(this, { profile: kept, before: person === null ? null : JSON.stringify(kept) });
  }

  /** The track this run serves: `Track.PRODUCTION`, or `Track.INTERNAL` / `Track.EXTERNAL` for a tester. */
  get track() {
    return this.#track;
  }

  /**
   * A return address for a server of yours that knows how to call back when its work is done. Gives back a `Callback`.
   *
   *   const job = ctx.callback({ expires: 3600, data: { job: "a1" }, key: "document" });
   *   await startTheJob({ callbackUrl: job.url });   // in a body, never in an address
   *   return Reply.text("Je m'en occupe, je vous écris dès que c'est prêt.");
   *
   * Your server then sends `POST job.url` with a JSON body (16 KB at most), once, and nothing else: the address is
   * enough. Keep it like a secret: whoever knows it can hand in a result, once, until it expires, and only to the code
   * of this bot. Technas answers it 202, and calls `bot.onCallback` with that body and `data`. Nobody called before
   * `expires`: `bot.onCallback` is called with `result.expired`. `signed: true` also gives `job.secret`: the server
   * then adds `X-Technas-Signature: sha256=<hex HMAC-SHA256 of the raw body, keyed with job.secret>` (`callbackSignature`).
   * `key`: as for `ctx.later`, a new address under the same key replaces the one that waits; `ctx.cancel(key)` cancels it.
   *
   * `expires`: whole seconds, from 30 to 86,400 (24 hours), 3600 when left out. `data`: what `result.data` gives back,
   * 4,096 bytes of JSON at most. 2 calls per answer. Works in `onMessage`, `onMedia`, `onChoice`, the turns of a call
   * (`onCallStart`, `onCallSpeech`, `onCallKeys`), `onDue` and `onCallback`, once the bot has `onCallback`. A mistake
   * throws HERE, not when the answer leaves. Your server cannot call back? Use `ctx.later` and look yourself. Asked
   * during a call, the voice says what `bot.onCallback` returns if the person is still on the line (`result.onCall`),
   * as for `ctx.later`.
   *
   * @param {{ expires?: number, data?: unknown, key?: string, signed?: boolean }} [request]
   * @returns {Callback}
   */
  callback(request = {}) {
    const kept = callbackOf.get(this);
    if (kept.refused) throw new BotError("invalid_callback", kept.refused);
    if (!isObject(request)) throw new BotError("invalid_callback", `ctx.callback takes { expires, data, key, signed }, e.g. ctx.callback({ expires: 3600, data: { job: "a1" } }), received ${show(request)}.`);
    const unknown = Object.keys(request).find((key) => !["expires", "data", "key", "signed"].includes(key));
    if (unknown) throw new BotError("invalid_callback", `ctx.callback takes { expires, data, key, signed }: \`${unknown}\` is not one of them.`);
    const expires = callbackSeconds(request.expires ?? 3600);
    const data = callbackData(request.data);
    const key = keyOf(request.key, "ctx.callback({ key })", "invalid_callback");
    const signed = request.signed ?? false;
    if (typeof signed !== "boolean") throw new BotError("invalid_callback", `ctx.callback({ signed }) is true or false, received ${show(signed)}.`);
    if (key !== null && kept.asked.some((asked) => asked.key === key)) {
      throw new BotError("invalid_callback", `ctx.callback({ key: "${key}" }) is asked twice in one answer: one return address per key.`);
    }
    if (kept.asked.length >= LIMITS.callbackPerReply) {
      throw new BotError("invalid_callback", `ctx.callback(...) is called ${LIMITS.callbackPerReply} times at most in one answer: one address per server `
        + "that does a job, e.g. { data: { jobs: [\"a1\", \"b2\"] } }.");
    }
    if (kept.offers === null) {
      throw new BotError("invalid_callback", "ctx.callback(...): this run carries no return address. Technas prepares them for a bot that has "
        + "bot.onCallback: deploy this version, then try again.");
    }
    if (kept.asked.length >= kept.offers.length) {
      throw new BotError("invalid_callback", "ctx.callback(...): Technas could not prepare a return address for this run (it happens rarely). "
        + "Catch the BotError to tell the person, or ask ctx.later(...) to look again yourself.");
    }
    const offer = kept.offers[kept.asked.length];
    if (signed && !offer.secret) {
      throw new BotError("invalid_callback", "ctx.callback({ signed: true }): this run carries no secret to sign with. Update the technas package, "
        + "or ask it without signed.");
    }
    const asked = new Callback(BUILD, { ...offer, expires, data, key, signed });
    kept.asked.push(asked);
    return asked;
  }

  /**
   * Cancels what waits for this person: the reminders (`ctx.later`) and return addresses (`ctx.callback`) asked
   * under these keys; with no key, all of them.
   *
   *   ctx.cancel("report");                    // what was asked with key: "report"
   *   ctx.cancel();                            // everything that waits for this person
   *   return Reply.text("C'est annulé.");
   *
   * Only for the person of this run, and only for this bot. A key that matches nothing does nothing. What Technas is
   * playing at that very moment cannot be cancelled any more. The cancellation comes first: a `ctx.later` or
   * `ctx.callback` of the same answer is kept. A cancelled return address answers 404. 20 keys per answer at most.
   * Works where `ctx.later` works.
   *
   * @param {...string} keys
   */
  cancel(...keys) {
    const kept = cancelOf.get(this);
    if (kept.refused) throw new BotError("invalid_later", kept.refused);
    if (!keys.length) {
      kept.all = true;
      return;
    }
    for (const key of keys) {
      const named = keyOf(key, "ctx.cancel(key)", "invalid_later");
      if (named === null) throw new BotError("invalid_later", "ctx.cancel(key): a key is a short text; ctx.cancel() with no key cancels everything.");
      if (!kept.keys.includes(named)) kept.keys.push(named);
    }
    if (kept.keys.length > LIMITS.cancelKeys) {
      throw new BotError("invalid_later", `ctx.cancel(...) names ${LIMITS.cancelKeys} keys at most in one answer; ctx.cancel() with no key `
        + "cancels everything that waits for this person.");
    }
  }

  /**
   * True when Technas can REPLACE a message the bot already posted in this conversation: `ctx.update(handle, reply)`
   * works. On Technas Chat; false on WhatsApp, Telegram, Instagram, Messenger, on an older Technas, and wherever
   * nobody wrote. Test it to say the same thing with a new message where it is false.
   */
  get canUpdate() {
    return updateOf.get(this).can;
  }

  /**
   * Replaces a message the bot posted earlier and kept with `reply.keep(handle)`: a counter, a question that freezes,
   * a ranking that moves. Nothing new is posted, nobody is notified.
   *
   *   const QUESTION = new Handle("question-3");
   *   bot.onChoice("a", (message, ctx) => {
   *     ctx.state.answered = (ctx.state.answered ?? 0) + 1;
   *     if (ctx.canUpdate) ctx.update(QUESTION, Reply.choices(`Question 3 (${ctx.state.answered} sur 8 ont répondu)`, { a: "A", b: "B" }, { silent: true }));
   *   });                                             // returns nothing: the tap only moves the counter
   *
   * `reply`: ONE text (`Reply.text`) or ONE question with its buttons (`Reply.choices`), or a string. 5 messages per
   * answer at most. A handler that calls it may return nothing. Works in `onMessage`, `onChoice`, `onMedia`, `onDue`,
   * `onCallback` and `onLimit`. A handle Technas no longer keeps
   * (20 per conversation, 24 hours) is ignored, and the journal of the bot says `poignee_inconnue`.
   *
   * Where `ctx.canUpdate` is false, WhatsApp for one, no message can be replaced: in service nothing is sent and the
   * turn goes on (the journal says `modification_impossible`); played here with `bot.testMessage`, it throws with a
   * sentence, so that a bot that serves both channels learns it before its users do.
   *
   * @param {Handle} handle
   * @param {Reply | string} reply
   */
  update(handle, reply, ...rest) {
    const kept = updateOf.get(this);
    if (rest.length) throw new BotError("invalid_update", "ctx.update(handle, reply) takes the Handle and what the message becomes, nothing else: it replaces a message of THIS conversation.");
    const asked = new Update(handle, reply);
    kept.called = true;
    const refused = kept.refused ?? (kept.can ? null
      : `a message already sent cannot be replaced ${kept.channel === null || kept.channel === Channel.TECHNAS_CHAT ? "here" : `on ${channelName(kept.channel) ?? kept.channel}`} `
        + "(ctx.canUpdate is false): only Technas Chat lets a bot do it. Test it first: if (ctx.canUpdate) ctx.update(handle, reply); else send a new message.");
    if (refused) {
      // Played here it is said aloud. In service a bot that serves several channels keeps answering: nothing is sent,
      // and the journal says why (modification_impossible), once.
      if (kept.trial) throw new BotError("invalid_update", kept.refused ? refused : `ctx.update(...): ${refused} In service nothing would be sent.`);
      if (!kept.told) this.log(`ctx.update: nothing replaced (modification_impossible): ${refused}`);
      kept.told = true;
      return;
    }
    if (kept.asked.length >= MAX_UPDATES) {
      throw new BotError("invalid_update", `ctx.update(...) replaces ${MAX_UPDATES} messages at most in one answer: replace the others in the next turn.`);
    }
    kept.asked.push(asked);
  }

  /**
   * Writes to `to` (the number, digits only, with the country code) from a scheduled task. Gives back the `Send`.
   *
   *   bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: "morning" }, async (run, ctx) => {
   *     for (const student of await ctx.db.collection("students").find()) {
   *       ctx.send(student.data.number, Reply.text("Le mot du jour : …"));
   *     }
   *   });
   *
   * WhatsApp forbids a free message outside the 24 hours after the person's last message: Technas sends it only to
   * a person who wrote to this account less than 24 hours ago, from the number they wrote to. The others receive
   * nothing (a message outside the 24 hours needs a template approved by Meta: hosted bots do not send them yet),
   * and `technas logs` counts them, without their numbers. A hand-off is refused: there is nobody to hand over.
   * 50 people per run, one message each; a mistake throws HERE.
   *
   * @param {string} to
   * @param {Reply | string} reply
   * @returns {Send}
   */
  send(to, reply) {
    const kept = sendOf.get(this);
    if (kept.refused) throw new BotError("invalid_send", kept.refused);
    const number = typeof to === "string" ? to : Number.isSafeInteger(to) ? String(to) : "";
    if (!/^[0-9]{6,15}$/.test(number)) {
      throw new BotError("invalid_send", `ctx.send(to, reply): \`to\` is the number, digits only with the country code (6 to 15 digits), e.g. "22890000000", `
        + `received ${show(to)}. message.sender gives it in this form.`);
    }
    if (typeof reply !== "string" && !(reply instanceof Reply)) {
      throw new ReplyError(`ctx.send(to, reply): \`reply\` is a Reply (Reply.text("...")) or a string, received ${show(reply)}.`);
    }
    const made = new Send(number, reply);
    made.toWire();
    if (made.reply.handsOff) {
      throw new ReplyError("ctx.send(...) cannot hand over (Reply.handoff): there is nobody to hand over in a scheduled task. Write a text.");
    }
    if (kept.asked.some((asked) => asked.to === number)) {
      throw new BotError("invalid_send", `ctx.send("${number}", ...) is asked twice in one run: one message per person, put the texts in one Reply `
        + "(Reply.text(\"...\").text(\"...\")).");
    }
    if (kept.asked.length >= LIMITS.sendsPerRun) {
      throw new BotError("invalid_send", `ctx.send(...) writes to ${LIMITS.sendsPerRun} people at most in one run: send the rest in the next run `
        + "(keep where you stopped in ctx.db), or declare a second schedule.");
    }
    kept.asked.push(made);
    return made;
  }

  /**
   * Asks Technas to call this bot back after `after` seconds, in `bot.onDue`, with `data`. Gives back the `Later`.
   *
   *   ctx.later({ after: 300, data: { job: jobId } });        // in 5 minutes
   *   return Reply.text("Je lance l'analyse, je reviens vers vous.");
   *
   * `after`: whole seconds, from 5 to 86,400 (24 hours). `key`: a short text, 1 to 64 characters among A-Z a-z 0-9 _ . : -;
   * a new reminder under the same key replaces the one that waits for this person, `ctx.cancel(key)` cancels it. `data`: what `due.data` gives back, 4,096 bytes of
   * JSON at most: an object, a list, a text, or an object of your own class (converted as a `ToolResult` is).
   * 3 calls per answer. Works in `onMessage`, `onMedia`, `onChoice`, the turns of a call (`onCallStart`,
   * `onCallSpeech`, `onCallKeys`), `onDue` and `onCallback`, once the bot has `onDue`. A mistake throws HERE, not
   * when the answer leaves.
   *
   * When the code fails at that moment, Technas plays it again 2 times at most, after 30 s then 2 min (`due.retry`),
   * and only when nothing left: never the same message twice. After 3 failures it is lost: write work that can be
   * done again without harm. A chain lives 24 hours and 100 reminders at most; its shortest delay is 5 s up to the
   * 10th, 30 s up to the 30th, 60 s after. Nothing is sent while WhatsApp's 24 hours are over or your team has the
   * conversation (`due.canReply`); the memory is kept.
   * Your server can call back when it is done? Prefer `ctx.callback`.
   *
   * Asked during a call, it keeps the person on the line while your server works: the voice says what `bot.onDue`
   * returns if the call is still going on (`due.onCall`). The call is over, or the voice cannot say it: the answer
   * is written on WhatsApp, if the 24 hours are open. Your code is called once either way (unless it fails). Nothing tells the person
   * to wait: say it yourself, e.g. `new Say("Je regarde, restez en ligne.")`.
   *
   * @param {{ after: number, data?: unknown, key?: string }} request
   * @returns {Later}
   */
  later(request) {
    const kept = laterOf.get(this);
    if (kept.refused) throw new BotError("invalid_later", kept.refused);
    if (!isObject(request)) throw new BotError("invalid_later", `ctx.later takes { after, data, key }, e.g. ctx.later({ after: 300, data: { job: "a1" } }), received ${show(request)}.`);
    const unknown = Object.keys(request).find((key) => !["after", "data", "key"].includes(key));
    if (unknown) throw new BotError("invalid_later", `ctx.later takes { after, data, key }: \`${unknown}\` is not one of them.`);
    const after = laterSeconds(request.after);
    const data = laterData(request.data);
    const key = keyOf(request.key, "ctx.later({ key })", "invalid_later");
    if (key !== null && kept.asked.some((asked) => asked.key === key)) {
      throw new BotError("invalid_later", `ctx.later({ key: "${key}" }) is asked twice in one answer: one reminder per key.`);
    }
    if (kept.asked.length >= LIMITS.laterPerReply) {
      throw new BotError("invalid_later", `ctx.later(...) is called ${LIMITS.laterPerReply} times at most in one answer: put what the reminders share `
        + "in one data, e.g. { jobs: [\"a1\", \"b2\"] }.");
    }
    const asked = new Later(BUILD, after, data, key);
    kept.asked.push(asked);
    return asked;
  }

  /**
   * The Technas SDK, already connected: `ctx.technas.pay.payments.create(...)`, `ctx.technas.llm.chat(...)`,
   * `ctx.technas.whatsapp…`, the same client as `createTechnas()` on your machine. Needs a bot built with
   * `{ sdk: true }`. It connects with the secret TECHNAS_SECRET of the bot, which `technas deploy` stores;
   * without it, throws MissingSecret. Its calls stop when the run does (`remaining()`), and count as
   * calls of your account: same quotas, same credits.
   */
  /**
   * How the texts of THIS run's replies reach the person (`Bubbles.SEPARATE`, `Bubbles.JOINED` or `Bubbles.PER_TEXT`), or null: the bot's
   * choice. Set it from a setting to change it without redeploying: `ctx.bubbles = ctx.settings.get("bulles")`.
   * A reply's own `.withBubbles(...)` wins over it.
   */
  get bubbles() { return this.#bubbles; }

  set bubbles(value) { this.#bubbles = value === null || value === undefined ? null : bubblesOf(value, "ctx.bubbles"); }

  /**
   * The AI model of this run: the one of `new Bot(name, { model })`, or the value its `Setting` has now. Every
   * `ctx.technas.llm.chat` and `stream` without `model` uses it. Null: the bot names none (`Model.FAST`).
   */
  get model() {
    return this.#model instanceof Setting ? this.#settings.get(this.#model.name, this.#model.default) : this.#model;
  }

  get technas() {
    if (this.#client) return this.#client;
    if (!this.#connect) {
      throw new BotError("sdk_off", `ctx.technas needs the SDK next to the code: build the bot with new Bot("${this.function || "name"}", { sdk: true }).`);
    }
    const left = () => AbortSignal.timeout(Math.max(1, Math.floor(this.remaining() * 1000)));
    this.#client = this.#connect({
      secret: this.secret(SDK_SECRET),
      ...(this.model === null ? {} : { model: this.model }),
      // Never longer than the run itself: past the deadline the person has received the fallback.
      fetch: (url, init = {}) => fetch(url, { ...init, headers: withCallLabel(init.headers, this.#callLabel),
        signal: init.signal && typeof AbortSignal.any === "function" ? AbortSignal.any([init.signal, left()]) : left() }),
    });
    return this.#client;
  }

  /**
   * The memory of this conversation: a plain object you read and change. What it holds when your
   * handler returns is kept for the next message of the same person (one day, 4,096 bytes of JSON).
   * `ctx.state.step = "waiting_number"` is enough. Forget everything: `ctx.clearState()`.
   */
  get state() {
    return this.#state;
  }

  set state(value) {
    if (!isPlain(value)) throw new StateError(`ctx.state is a plain object, e.g. { step: "waiting_number" }, received ${show(value)}.`);
    this.#state = value;
  }

  /** Forgets the memory of this conversation. */
  clearState() {
    this.#state = {};
  }

  /**
   * The settings of the bot (`new Bot(name, { settings: [new Setting(...)] })`), as they are set now: the value set
   * with `technas settings set`, else the default. Every event carries them; changing one needs no deploy. Read only.
   *
   *   if (ctx.settings.images === "couleur") ...
   *   const images = ctx.settings.get("images", "noir_et_blanc");
   *
   * @returns {Settings}
   */
  /** `ctx.user` in French: `ctx.utilisateur.pays`. */
  get utilisateur() { return this.user; }

  get settings() {
    return this.#settings;
  }

  /**
   * What the bot keeps of THIS person, from one message to the next, with no end date: an object you change in place.
   *
   *   ctx.profile.niveau = "B1";
   *   const langue = ctx.profile.get("langue", "fr");
   *   ctx.profile.clear();                     // forgets everything kept of this person
   *
   * One per person and per bot, 4,096 bytes of compact JSON at most (ProfileError beyond, with the size). Kept when
   * your handler returns, only when it changed. `ctx.state` is the memory of ONE conversation, forgotten after a day;
   * the profile stays until your code clears it, the owner deletes it (`technas profile delete`) or the bot is
   * removed. Not for sensitive data: no health, no password, no card number. `get` and `clear` are methods, left out of
   * `JSON.stringify` and `Object.keys`: a key of that name throws ProfileError. Empty, and never kept, when the event
   * has no person (a web request). `ctx.profile = { ... }` replaces everything it holds.
   *
   * @returns {Record<string, unknown> & { get(key: string, fallback?: unknown): unknown, clear(): void }}
   */
  get profile() {
    return profileOf.get(this).profile;
  }

  /**
   * This person's referral link and code, and the milestone this turn reaches:
   * `ctx.referral.link()`, `ctx.referral.reach(TEST_DONE)`.
   * @returns {ReferralLink}
   */
  get referral() {
    return referralOf.get(this);
  }

  /**
   * The account that gathers the channels this person linked themselves. Declare it first: `bot.linkAccounts()`.
   * `ctx.account.linked`, `ctx.account.id` (the same on every linked channel), `ctx.account.proposeLink()`,
   * `ctx.account.unlink()`.
   * @returns {AccountLink}
   */
  get account() {
    return accountOf.get(this);
  }

  /**
   * Technas Identity for the person who wrote: `const v = await ctx.identity.start("Kossi Agbeko")` gives the link to
   * send (`v.url`), `await ctx.identity.status()` says `verified`, the name read on the document and since when. No
   * `person`: Technas knows who wrote, the code cannot verify somebody else. Opened account by account
   * (`IdentityNotAvailable` elsewhere), paid in Technas credits at the verdict. In your tests: `bot.testIdentity`.
   * @returns {PersonIdentity}
   */
  get identity() {
    return this.#identity;
  }

  /**
   * The documents of the bot, kept by Technas: `await ctx.db.collection("sessions").insert({…}, { ttlDays: 7 })`,
   * `.find(new Where({ student: message.sender }), { sort: new Desc("created_at") })`, `.count(…)`, `.update(…)`,
   * `.delete(…)` (see `technas/db`). For lists that grow (a history of sessions, answers, orders): `ctx.profile`
   * holds a few short values per person. `ctx.db.cache` (key → value that expires), `ctx.db.sql` (tables) and
   * `ctx.db.graph` (nodes and links) are opened account by account. The bot never sees the database, and no other
   * bot reads these documents. Each call is awaited. In your tests: `bot.testDb`.
   * @returns {Database}
   */
  get db() {
    return this.#db;
  }

  /**
   * The conversation with the person of this turn, kept by Technas: `await ctx.history.add(Entry.user(message.text),
   * Entry.assistant(answer))`, `await ctx.history.read({ limit: 20 })` (the oldest first),
   * `await ctx.history.last(Author.ASSISTANT)`, `.replace([...])`, `.clear()` (see `technas/db`). For a bot that
   * talks to its OWN model, or that needs what was said before. A sliding window: the 50 last entries (`keep`: 200
   * at most), 7 days after the last write (`ttl`: 30 at most). Another bot cannot read it; this bot cannot read
   * another person's. A turn nobody wrote has none (`NoConversation`). In your tests:
   * `bot.testDb.historyOf("22890000000")`.
   * @returns {History}
   */
  get history() {
    return this.#db.history;
  }

  /**
   * The files the bot makes, kept by Technas: `const link = await ctx.media.put(audio, { contentType: FileType.MP3,
   * ttlDays: 3 })`, then `Reply.audio(link)` (see `technas/files`). For a file the bot built itself (a synthesized
   * audio, a drawn image): a bot sends a file by an https address only. 5 MB at most, MP3, OGG, PNG or JPEG, 1 to 7
   * days, charged in AI credits (`link.creditsCharged`). In your tests: `bot.testFiles`.
   * @returns {Files}
   */
  get media() {
    return this.#files;
  }

  /**
   * Public pages of share cards (`Proofs`): `ctx.preuves.publier(card, { consentement: true })`, `ctx.preuves.retirer(token)`.
   * Null where Technas does not offer them (elsewhere than in the answer to a written message, or on an account where the
   * pages are not opened): write `if (ctx.preuves)`. In your tests: `bot.testMessage("oui", { proofs: true })`.
   * @returns {Proofs | null}
   */
  get preuves() {
    return this.#proofs;
  }

  /**
   * The credits of the person of this turn (`technas/credits`): `ctx.credits.charge("exam")`, `ctx.credits.balance`,
   * `ctx.credits.packsReply()`. Declare them first: `bot.credits(new Credits({ … }))`.
   */
  get credits() {
    if (this.#credits === null) throw new BotError("invalid_credits", "ctx.credits needs bot.credits(new Credits({ prices: { lesson: 5 } })) first.");
    return this.#credits.view(this);
  }

  /**
   * What the person of this turn may buy here (`technas/sales`): `ctx.sales.request("exam").reply`. Declare the products
   * first: `bot.sell([new Product(…)])`.
   */
  get sales() {
    if (!this.#sales?.declared) throw new BotError("invalid_sale", 'ctx.sales needs bot.sell([new Product("exam", "Mock exam", { stars: 77 })], { support, terms }) first.');
    return new this.#sales.kit.SalesView(this, this.#sales.declared, this.#sales.stars, this.#sales.technasChat, this.#sales.test);
  }

  /**
   * @internal `ctx.credits.sync()` before a handler, `ctx.credits.flush()` after it, when the bot declared credits that
   * the linked channels share. Never fails the turn: the channel then keeps its own balance, and nothing is lost.
   */
  async [CREDITS_TURN](step) {
    if (this.#credits?.shared !== true) return;
    try {
      await this.#credits.view(this)[step]();
    } catch (error) {
      this.log(`credits: ${step} failed (${error?.name ?? "Error"})`);
    }
  }

  /** @internal True when a pack may be sold in Stars here (`technas/credits`). */
  get [SALES_MARK]() {
    return this.#sales?.declared != null && this.#sales.stars === "open";
  }

  /** @internal True when Technas Chat sells the packs of this bot (`technas/credits`). */
  get [CHAT_MARK]() {
    return this.#sales?.declared != null && this.#sales.technasChat === "open";
  }

  set profile(value) {
    if (!isPlain(value)) throw new ProfileError(`ctx.profile is replaced by a plain object, e.g. ctx.profile = { niveau: "B1" }, received ${show(value)}.`);
    const reserved = Object.keys(value).find((key) => PROFILE_METHODS.includes(key));
    if (reserved) throw new ProfileError(`ctx.profile.${reserved} is a method: a key cannot be called "${reserved}". Choose another name.`);
    const { profile } = profileOf.get(this);
    profile.clear();
    for (const [key, one] of Object.entries(value)) Object.defineProperty(profile, key, { value: one, enumerable: true, writable: true, configurable: true });
  }

  /**
   * The id of the persona of this person (`bot.personas`): their pick, else the default; null when the bot declares
   * none. `ctx.persona = "max"` (or a `Persona`) keeps a new pick in their profile (key `_persona`); `ctx.persona = null`
   * forgets it. `bot.personaOf(ctx)` gives the `Persona`.
   * @returns {string | null}
   */
  get persona() {
    const { profile } = this;
    const picked = Object.hasOwn(profile, PROFILE_PERSONA_KEY) ? profile[PROFILE_PERSONA_KEY] : null;
    return typeof picked === "string" ? picked : this.#persona;
  }

  set persona(value) {
    const id = value instanceof Persona ? value.id : value;
    if (id === null || id === undefined) {
      delete this.profile[PROFILE_PERSONA_KEY];
      this.#persona = null;
      return;
    }
    if (typeof id !== "string" || !PERSONA_ID_RE.test(id)) throw new ProfileError(`ctx.persona is the id of a Persona, a Persona or null, received ${show(value)}.`);
    this.profile[PROFILE_PERSONA_KEY] = id;
  }

  /**
   * Keep the persona a person picked from `bot.personaQuestion(…)`: `ctx.choosePersona(message.choice)` is true (and
   * the pick is kept) when the choice was a persona, false otherwise.
   * @param {string | null | undefined} choice
   */
  choosePersona(choice) {
    if (typeof choice !== "string" || !choice.startsWith(PERSONA_CHOICE_PREFIX)) return false;
    this.persona = choice.slice(PERSONA_CHOICE_PREFIX.length);
    return true;
  }

  /**
   * The documents of the caller that Technas read when it answered the call (`bot.preload`): a list of `Document`
   * (maybe empty: this person has none), or null when they are not there (not a call, not read yet, too big, the
   * database did not answer). On null, read `ctx.db` as before.
   * @param {string} collection
   * @returns {Document[] | null}
   */
  preloaded(collection) {
    const found = Object.hasOwn(this.#preloaded, collection) ? this.#preloaded[collection] : null;
    return Array.isArray(found) ? found.filter((one) => isObject(one) && "id" in one).map((one) => Document._fromWire(one)) : null;
  }

  /** The names and values `technas secrets set` stored. Read only. Prefer `secret(name)`. */
  get secrets() {
    return this.#secrets;
  }

  /**
   * The value of a secret. Throws MissingSecret, which names the command to run, when it is not set.
   *
   * @param {string} name e.g. "CLE_API"
   * @returns {string}
   */
  secret(name) {
    const value = this.#secrets[name];
    if (typeof value !== "string" || !value) throw new MissingSecret(String(name), this.function || "<bot>");
    return value;
  }

  /** Writes a line in the journal of the run: `technas logs` shows it. Never log a secret. The link of a return address (`ctx.callback`) is written …/***, its secret ***; so are the secret and the name of the stream of a call (`call.stream`). */
  log(...values) {
    const hidden = [...(callbackOf.get(this)?.offers ?? []).flatMap((offer) => [offer.id, offer.secret]), ...(concealedOf.get(this) ?? [])].filter(Boolean);
    if (!hidden.length) return this.#log(...values);
    const masked = (text) => hidden.reduce((written, one) => written.split(one).join("***"), text);
    this.#log(...values.map((value) => {
      if (typeof value === "string") return masked(value);
      if (value === null || typeof value !== "object" || value instanceof Error) return value;
      let written;
      try { written = JSON.stringify(value); } catch { return value; }
      return typeof written === "string" && hidden.some((one) => written.includes(one)) ? masked(written) : value;
    }));
  }

  /** Seconds left before the run is cut. Give a little less to your own network calls. */
  remaining() {
    return Math.max(0, (this.deadline - Date.now()) / 1000);
  }

  /** The current moment in the time zone of the conversation: `ctx.now().hour`, `ctx.now().format()`. */
  now() {
    return new LocalTime(new Date(this.#now ?? Date.now()), this.timezone, this.language);
  }

  /**
   * Until when the bot may still write to this person, as a Date, or null when that time is over.
   *
   * WhatsApp lets a business write freely for 24 hours after the LAST message of the person; Technas closes 15
   * minutes earlier, to keep a margin. Known in `onMessage` (and `onMedia`, `onChoice`), `onDue`, `onCallback` and
   * `onStatus`; null in a tool or a call, where it is not given. `ctx.replyWindowUntil - ctx.now().date` is the
   * time left, in milliseconds. Read it in the time zone of the bot with
   * `new LocalTime(ctx.replyWindowUntil, ctx.timezone)`.
   *
   * @returns {Date | null}
   */
  get replyWindowUntil() {
    if (this.#window === null || this.#window <= (this.#now ?? Date.now())) return null;
    return new Date(this.#window);
  }
}

// ---- What your code returns ----------------------------------------------------------------------

/** A link sent as a button: the text above it, the button (20 characters at most), an https address. */
export class Link {
  /**
   * @param {string} text
   * @param {{ button: string, url: string }} options
   */
  constructor(text, options) {
    Link.check(ReplyError, text, options);
    this.text = text;
    this.button = options.button;
    this.url = addressOf(options.url);
    Object.freeze(this);
  }

  /** @internal */
  static check(Failure, text, options) {
    if (!isObject(options)) {
      throw new Failure(`A link takes its text, then { button, url }, e.g. .link("Suivre ma commande", { button: "Ouvrir", url: "https://..." }).`);
    }
    textOf(Failure, "The text of a link", text, LIMITS.textLength);
    textOf(Failure, "The button of a link", options.button, LIMITS.buttonLength);
    httpsOf(Failure, addressOf(options.url));
  }

  /** The link as Technas receives it. */
  toWire() {
    return { texte: this.text, bouton: this.button, url: this.url };
  }
}

/** One button under a question: its id (what your code receives) and its title (what the person reads). */
export class Choice {
  /**
   * @param {string} id lowercase letters, digits or underscores, 40 at most
   * @param {string} title 20 characters at most
   * @param {string} [description] a grey line under the title, 72 characters at most. Only a list shows it: with a
   *   description on any choice, the choices are sent as a list, even 3 or fewer.
   */
  constructor(id, title, description) {
    if (typeof id !== "string" || !CHOICE_RE.test(id)) {
      throw new ReplyError(`The id of a choice is 1 to 40 lowercase letters, digits or underscores, e.g. "oui", received ${show(id)}.`);
    }
    textOf(ReplyError, `The title of the choice "${id}"`, title, LIMITS.buttonLength);
    if (description !== undefined && description !== null
      && (typeof description !== "string" || !description.trim() || description.trim().length > LIMITS.listDescription)) {
      throw new ReplyError(`The description of the choice "${id}" is a text of 1 to ${LIMITS.listDescription} characters, or nothing, received ${show(description)}.`);
    }
    this.id = id;
    this.title = title;
    this.description = typeof description === "string" ? description.trim() : null;
    Object.freeze(this);
  }

  /** The choice as Technas receives it. */
  toWire() {
    return { id: this.id, titre: this.title, ...(this.description ? { description: this.description } : {}) };
  }
}

const BUILD = Symbol("build");
// The answer to a turn, as Technas reads it there: with what only a group reads, and the handle only where a message can be replaced.
const TURN_WIRE = Symbol("turnWire");
// What a reply holds besides its actions, for a group: the sentence left there, the group closed or opened, the handle kept.
const KEPT_FOR_ONE = "reply.keep(handle) names the first message of the reply, and .onlyToSender() shows that one to one person: it cannot be replaced later. "
  + "Keep the message of the group in a reply that starts with it.";
const NO_EXTRAS = Object.freeze({ notice: null, hasPrivate: false, writing: null, handle: null });
// Reply.silence(): nothing is sent, and nothing can be chained after it.
const SILENT_EXTRAS = Object.freeze({ ...NO_EXTRAS, silent: true });
const GROUP_WRITING = Object.freeze({ closed: "fermee", open: "ouverte" });

// The kinds of file a bot sends, with what each one takes besides its address.
const SENT = Object.freeze({
  [MediaKind.IMAGE]: { options: ["caption"], example: '.image("https://exemple.com/menu.jpg", { caption: "Le menu" })' },
  [MediaKind.DOCUMENT]: { options: ["name", "caption"], example: '.document("https://exemple.com/facture.pdf", { name: "facture.pdf" })' },
  [MediaKind.AUDIO]: { options: [], example: '.audio("https://exemple.com/note.mp3")' },
  [MediaKind.VIDEO]: { options: ["caption"], example: '.video("https://exemple.com/demo.mp4", { caption: "La démonstration" })' },
  [MediaKind.STICKER]: { options: [], example: '.sticker("https://exemple.com/bravo.webp")' },
});
// The endings that are surely not a sticker: WhatsApp takes WebP only, and refuses the rest after it took the message.
const NOT_A_STICKER = /\.(gif|png|jpe?g|mp4|webm|tgs|json)$/i;
const isSent = (action) => action.kind in SENT;
// What Technas draws for the bot: a report (Reply.report), a share card (Reply.card).
const isDrawn = (action) => action.kind === "report" || action.kind === "card";
// A file of a reply: a file sent by its address, or one Technas draws.
const isFile = (action) => isSent(action) || isDrawn(action);
const article = (kind) => (/^[aeiou]/.test(kind) ? "an" : "a");

// One file to send, checked: its https address, its caption, its name. Returns the action kept by a Reply or a Say.
function sentFile(kind, given, options) {
  const url = addressOf(given);
  const { options: allowed, example } = SENT[kind];
  if (typeof url !== "string" || /\s/.test(url) || !url.startsWith("https://") || !URL.canParse(url)) {
    throw new ReplyError(`The address of ${article(kind)} ${kind} starts with https://, e.g. ${example}, received ${show(url)}. `
      + "Technas sends the file the address gives: put it online first (a file of your machine cannot be sent).");
  }
  if (url.length > LIMITS.mediaUrlLength) {
    throw new ReplyError(`The address of the ${kind} has ${url.length} characters, ${LIMITS.mediaUrlLength} at most: give a shorter address.`);
  }
  if (kind === MediaKind.STICKER && NOT_A_STICKER.test(new URL(url).pathname)) {
    throw new ReplyError(`A sticker is a WebP file, 512 × 512, e.g. ${example}, received ${show(url)}: give the address of a .webp, or send this file with .image(...) or .video(...).`);
  }
  if (!isObject(options)) {
    throw new ReplyError(allowed.length
      ? `.${kind} takes the address, then { ${allowed.join(", ")} }, e.g. ${example}, received ${show(options)}.`
      : `.${kind} takes the address only, e.g. ${example}, received ${show(options)} after it. ${kind === MediaKind.STICKER ? "A sticker" : "An audio"} has no caption: send the sentence with .text("...").`);
  }
  const unknown = Object.keys(options).find((key) => !allowed.includes(key));
  if (unknown === "caption") throw new ReplyError(`${kind === MediaKind.STICKER ? "A sticker" : "An audio"} has no caption: send the sentence as a message, with .text("...") before ${example}.`);
  if (unknown === "name") throw new ReplyError(`Only a document has a name: write ${SENT[MediaKind.DOCUMENT].example}, and say the rest in a caption.`);
  if (unknown) throw new ReplyError(`Unknown option \`${unknown}\` for .${kind}: ${allowed.length ? `it takes ${allowed.join(" and ")}` : "it takes the address only"}, e.g. ${example}.`);
  const { caption, name } = options;
  if (caption !== undefined) textOf(ReplyError, `The caption of the ${kind}`, caption, LIMITS.captionLength);
  if (name !== undefined) {
    textOf(ReplyError, "The name of the document", name, LIMITS.mediaNameLength);
    if (/[\\/]/.test(name)) throw new ReplyError(`The name of the document is a file name, e.g. "facture.pdf", not a path, received ${show(name)}.`);
  }
  return { kind, url, caption: caption ?? null, name: name ?? null };
}

function fileWire(action) {
  return { type: "media", genre: action.kind, url: action.url, ...(action.caption === null ? {} : { legende: action.caption }),
    ...(action.name === null ? {} : { nom: action.name }) };
}

// The id of the message to quote: a Message (its id; null when it has none), what `message.replyTo` holds, or the id itself.
function quotedOf(value) {
  if (value instanceof Message || value instanceof Quoted) return value.id || null;
  if (typeof value !== "string" || !value.trim()) {
    throw new ReplyError(`.quote takes the message to answer, or its id, e.g. Reply.text("Bien reçu.").quote(message), received ${show(value)}.`);
  }
  if (value.length > LIMITS.quoteLength) {
    throw new ReplyError(`The id given to .quote has ${value.length} characters, ${LIMITS.quoteLength} at most: give message.id, or the message itself.`);
  }
  return value;
}

// ── The level report: a PDF Technas draws for the bot (Reply.report) ─────────────────────────────────────────

/**
 * The styles Technas draws a report (and a share card) in, the free ones first: six plain ones, then the patterned
 * ones. The last eight are the premium ones: which person may have them is your bot's choice.
 */
export const CARD_STYLES = Object.freeze(["blanc", "noir", "bleu-nuit", "sable", "gris-perle", "ligne",
  "kente", "bogolan", "indigo", "wax", "savane", "nuit", "emeraude", "terracotta", "billet", "sport",
  "sahel", "lagune", "or", "argent", "holo", "neon", "medaille", "trophee", "kente-royal", "aurore"]);
/** The premium styles of CARD_STYLES. */
export const CARD_PREMIUM_STYLES = Object.freeze(CARD_STYLES.slice(-8));
/** The two formats of a share card: "vertical" (1080 x 1920, a WhatsApp status) and "carre" (1080 x 1080). */
export const CARD_FORMATS = Object.freeze(["vertical", "carre"]);
/** What a share card is about: its title. "resultat" is the one that takes `overline`, `footer` and `note`. */
export const CARD_FAMILIES = Object.freeze(["niveau", "serie", "progression", "examen", "theme", "resultat"]);
const CARD_MODELS = Object.freeze(CARD_STYLES.flatMap((style) => CARD_FORMATS.map((format) => `${style}-${format}`)));

/** Every model of a share card: a style of `CARD_STYLES`, then a format, e.g. "kente-vertical". @returns {readonly string[]} */
export function cardModels() {
  return CARD_MODELS;
}

/** The languages of the words Technas adds to a report or a card (« Identité vérifiée », the QR caption, the headings): `uiLanguage`. Null: French. */
export const CARD_UI_LANGUAGES = Object.freeze(["fr", "en", "es", "de", "pt", "it"]);
/** A report lists 1 to 200 questions; a skill has 40 characters at most, a file name 60. */
export const MAX_REPORT_QUESTIONS = 200;
export const MAX_REPORT_SKILL = 40;
export const MAX_REPORT_FILE_NAME = 60;
const CARD_MAX = Object.freeze({ name: 120, big: 24, language: 30, detail: 60, figures: 3, label: 20, value: 12, overline: 30, footer: 40, note: 60 });
// Never in a report nor on a card, whatever the case or the accents: it is an estimate, not a certificate.
const CARD_FORBIDDEN_WORDS = Object.freeze(["certifi", "diplome", "toeic"]);
const REPORT_FILE_NAME_RE = /^[\p{L}\p{N}_ .()-]{1,56}\.pdf$/u;
const REPORT_OPTIONS = Object.freeze(["name", "big", "language", "questions", "overline", "detail", "figures", "on", "totalSeconds",
  "estimate", "note", "caption", "fileName", "uiLanguage", "verifiable", "run"]);

function forbiddenWord(text) {
  const flat = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  return CARD_FORBIDDEN_WORDS.find((word) => flat.includes(word)) ?? null;
}

const CARD_OPTIONS = Object.freeze(["family", "name", "big", "language", "detail", "figures", "on", "caption", "overline", "footer", "note",
  "verifiable", "uiLanguage", "run"]);

// What a report and a card check alike. `what`: "report" or "card".
function refuseForbidden(what, texts) {
  for (const text of texts) {
    if (text && forbiddenWord(text)) {
      throw new ReplyError(`A ${what} never says « certifié », « diplôme » or « TOEIC » (found ${show(text)}): it is an estimate. Write « niveau estimé », or « résultat ».`);
    }
  }
}

function figurePairs(what, figures) {
  const pairs = Array.isArray(figures) ? figures.map((pair) => (Array.isArray(pair) ? Object.freeze([...pair]) : pair)) : null;
  if (pairs === null || pairs.length > CARD_MAX.figures || pairs.some((pair) => !Array.isArray(pair) || pair.length !== 2)) {
    throw new ReplyError(`A ${what} has ${CARD_MAX.figures} figures at most, each a pair ["Écoute", "78 %"].`);
  }
  for (const [label, value] of pairs) {
    reportText("The label of a figure", label, CARD_MAX.label, 'write it, e.g. "Écoute".');
    reportText("The value of a figure", value, CARD_MAX.value, 'write it, e.g. "78 %".');
  }
  return Object.freeze(pairs);
}

function runOf(run, where) {
  if (run !== null && !(run instanceof TestRun)) {
    throw new ReplyError(`${where}: run is a new TestRun({ mode, questions, ... }) or null, received ${show(run)}.`);
  }
  return run;
}

// Rounds half to even, as Technas reads the seconds: 41.5 gives 42, 42.5 gives 42.
function roundHalfEven(value) {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest > 0.5) return floor + 1;
  if (rest < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

function reportText(what, value, most, empty) {
  if (typeof value !== "string") throw new ReplyError(`${what} is a string, received ${show(value)}.`);
  if (!value.trim()) throw new ReplyError(`${what} is empty: ${empty}`);
  if (value.length > most) throw new ReplyError(`${what} has ${value.length} characters, ${most} at most: shorten it.`);
  return value;
}

function uiLanguageOf(value, where) {
  if (value === undefined || value === null) return null;
  if (!CARD_UI_LANGUAGES.includes(value)) {
    throw new ReplyError(`${where}: uiLanguage is one of ${CARD_UI_LANGUAGES.join(", ")} (or null: French), received ${show(value)}.`);
  }
  return value;
}

// The date written on a report or a card: a Date (its calendar day, where the code runs) or "YYYY-MM-DD".
function reportDate(value, what = "report") {
  if (value === undefined || value === null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (n, size = 2) => String(n).padStart(size, "0");
    return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
    && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)) return value;
  throw new ReplyError(`The date of a ${what} is a Date or "YYYY-MM-DD", received ${show(value)}.`);
}

/** How a test was taken, written on the page that confirms a report (`TestRun.mode`): in writing, during a voice call,
 * or listening questions (audios sent, answers written). */
export const TestMode = constants({ Written: "ecrit", Call: "appel", Listening: "oreille" });

/** A test run (`TestRun`): 1 to 200 questions, 8 skills at most, a skill name of 40 characters. */
export const MAX_RUN_QUESTIONS = 200;
export const MAX_RUN_SKILLS = 8;
export const MAX_RUN_SKILL = 40;
const RUN_OPTIONS = Object.freeze(["mode", "questions", "totalSeconds", "skills", "readReceipts"]);

/**
 * The score of one skill in a test run: `new SkillScore("Écoute", 7, 10)` (7 right out of 10 asked).
 */
export class SkillScore {
  /**
   * @param {string} name 40 characters at most
   * @param {number} correct 0 to `asked`
   * @param {number} asked 1 or more
   */
  constructor(name, correct, asked) {
    reportText("The name of a skill", name, MAX_RUN_SKILL, 'write it, e.g. "Écoute".');
    for (const [what, value] of [["correct", correct], ["asked", asked]]) {
      if (!Number.isInteger(value)) throw new ReplyError(`SkillScore.${what} is a whole number, received ${show(value)}.`);
    }
    if (asked < 1) throw new ReplyError(`SkillScore.asked is 1 or more, received ${show(asked)}.`);
    if (correct < 0 || correct > asked) throw new ReplyError(`SkillScore.correct is between 0 and asked (${asked}), received ${show(correct)}.`);
    if (forbiddenWord(name)) throw new ReplyError(`A test run never says « certifié », « diplôme » or « TOEIC » (found ${show(name)}).`);
    this.name = name;
    this.correct = correct;
    this.asked = asked;
    Object.freeze(this);
  }

  /** The score as Technas receives it: [name, correct, asked]. */
  toWire() {
    return [this.name, this.correct, this.asked];
  }
}

/**
 * How the test went, joined to a report (`run`) and shown on the public page that confirms it: the mode, the number of
 * questions, the total time, the score per skill, and whether the person's WhatsApp read receipts were on. Never a
 * question, an option or an answer.
 *
 *   new TestRun({ mode: TestMode.WRITTEN, questions: 20, totalSeconds: 540, skills: [new SkillScore("Écoute", 7, 10)], readReceipts: true })
 *
 * The time counts from the moment each question was READ when read receipts are on, from the moment it was SENT when
 * they are off (`readReceipts: false`); null: not known.
 */
export class TestRun {
  /**
   * @param {{ mode: string, questions: number, totalSeconds?: number | null, skills?: SkillScore[], readReceipts?: boolean | null }} fields
   */
  constructor(fields) {
    if (!isPlain(fields)) {
      throw new ReplyError(`A test run takes { mode, questions, totalSeconds, skills, readReceipts }, e.g. new TestRun({ mode: TestMode.WRITTEN, `
        + `questions: 20 }), received ${show(fields)}.`);
    }
    const unknown = Object.keys(fields).find((key) => !RUN_OPTIONS.includes(key));
    if (unknown) throw new ReplyError(`Unknown field \`${unknown}\` for a test run: it takes ${RUN_OPTIONS.join(", ")}.`);
    const { mode, questions, totalSeconds = null, skills = [], readReceipts = null } = fields;
    if (!Object.values(TestMode).includes(mode)) {
      throw new ReplyError(`TestRun.mode is a TestMode constant (TestMode.WRITTEN, TestMode.CALL, TestMode.LISTENING), received ${show(mode)}.`);
    }
    if (!Number.isInteger(questions) || questions < 1 || questions > MAX_RUN_QUESTIONS) {
      throw new ReplyError(`TestRun.questions is a whole number from 1 to ${MAX_RUN_QUESTIONS}, received ${show(questions)}.`);
    }
    if (totalSeconds !== null && (typeof totalSeconds !== "number" || !Number.isFinite(totalSeconds) || totalSeconds < 0 || totalSeconds > 7 * 86400)) {
      throw new ReplyError(`TestRun.totalSeconds is between 0 and a week, or null, received ${show(totalSeconds)}.`);
    }
    if (!Array.isArray(skills) || skills.length > MAX_RUN_SKILLS || !skills.every((s) => s instanceof SkillScore)) {
      throw new ReplyError(`TestRun.skills lists ${MAX_RUN_SKILLS} new SkillScore(name, correct, asked) at most.`);
    }
    if (readReceipts !== null && typeof readReceipts !== "boolean") {
      throw new ReplyError(`TestRun.readReceipts is true, false or null, received ${show(readReceipts)}.`);
    }
    Object.assign(this, { mode, questions, totalSeconds, skills: Object.freeze([...skills]), readReceipts });
    Object.freeze(this);
  }

  /** The run as Technas receives it: `{ mode, questions, temps_total_s, competences, lecture }`. */
  toWire() {
    return { mode: this.mode, questions: this.questions, temps_total_s: this.totalSeconds === null ? null : roundHalfEven(this.totalSeconds),
      competences: this.skills.map((s) => s.toWire()), lecture: this.readReceipts };
  }
}

/**
 * One line of a report: the number of the question, the SKILL it measured (« Écoute », « Grammaire »), right or wrong,
 * and the time spent. Never the question, its options, the answer or the correction: a report must not let anyone
 * copy the test.
 *
 *   new ReportQuestion(1, "Écoute", true, 14)
 */
export class ReportQuestion {
  /**
   * @param {number} number 1 to 999
   * @param {string} skill 40 characters at most
   * @param {boolean} correct
   * @param {number | null} [seconds] between the question sent and the answer received, 0 to 86,400; null: not measured
   * @param {{ topic?: string | null }} [options] `topic`: the topic of the question in the reader's language
   *   (« Logement »), 40 characters, shown in its own column; null: none. A topic, never the question.
   */
  constructor(number, skill, correct, seconds = null, { topic = null } = {}) {
    if (!Number.isInteger(number) || number < 1 || number > 999) {
      throw new ReplyError(`ReportQuestion.number is a whole number from 1 to 999, received ${show(number)}.`);
    }
    reportText("The skill of a report line", skill, MAX_REPORT_SKILL, 'write it, e.g. "Écoute".');
    if (typeof correct !== "boolean") throw new ReplyError(`ReportQuestion.correct is true or false, received ${show(correct)}.`);
    if (seconds !== null && seconds !== undefined && (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0 || seconds > 86400)) {
      throw new ReplyError(`ReportQuestion.seconds is between 0 and 86400, or null, received ${show(seconds)}.`);
    }
    if (topic !== null && topic !== undefined) reportText("The topic of a report line", topic, MAX_REPORT_SKILL, "write it, or leave it null.");
    for (const text of [skill, topic ?? ""]) {
      if (forbiddenWord(text)) throw new ReplyError(`A report never says « certifié », « diplôme » or « TOEIC » (found ${show(text)}).`);
    }
    this.number = number;
    this.skill = skill;
    this.correct = correct;
    this.seconds = seconds ?? null;
    this.topic = topic ?? null;
    Object.freeze(this);
  }

  /** The line as Technas receives it: [number, skill, correct, whole seconds or null], then the topic when given. */
  toWire() {
    const line = [this.number, this.skill, this.correct, this.seconds === null ? null : roundHalfEven(this.seconds)];
    return this.topic === null ? line : [...line, this.topic];
  }
}

/**
 * A PDF Technas draws for the bot and sends as a document: a level report. Built by `Reply.report(...)`.
 *
 * Page 1 is the result, in the style of the share card (`style`, one of `CARD_STYLES`) with the total time; the next
 * pages list each question: its number, the skill measured, right or wrong, the time spent; the last one ends with
 * the signature, the identity line (« Identité vérifiée par Technas Identity le … » only when Technas Identity
 * verified this person, else « Identité non vérifiée ») and a QR code to the public page that confirms the report
 * (`verifiable`). Never a question, an option, an answer or a correction. It says « niveau estimé » (`estimate`) or
 * « résultat d'entraînement », never « certifié ». Drawn after the turn.
 */
export class Report {
  /**
   * @param {string} style one of CARD_STYLES
   * @param {{ name: string, big: string, language: string, questions: ReportQuestion[], overline?: string, detail?: string,
   *   figures?: Array<[string, string]>, on?: Date | string, totalSeconds?: number, estimate?: boolean, note?: string,
   *   caption?: string, fileName?: string, uiLanguage?: string, verifiable?: boolean, run?: TestRun }} fields
   */
  constructor(style, fields) {
    if (!CARD_STYLES.includes(style)) throw new ReplyError(`Unknown report style ${show(style)}: one of ${CARD_STYLES.join(", ")}.`);
    if (!isPlain(fields)) {
      throw new ReplyError(`A report takes its style, then { name, big, language, questions, ... }, e.g. Reply.report("kente", { name: "Akossiwa", big: "B1", `
        + `language: "Anglais", questions: [new ReportQuestion(1, "Écoute", true, 14)] }), received ${show(fields)}.`);
    }
    const unknown = Object.keys(fields).find((key) => !REPORT_OPTIONS.includes(key));
    if (unknown) throw new ReplyError(`Unknown field \`${unknown}\` for a report: it takes ${REPORT_OPTIONS.join(", ")}.`);
    const { name, big, language, questions, overline = null, detail = null, figures = [], on = null, totalSeconds = null, estimate = true,
      note = null, caption = null, fileName = null, uiLanguage = null, verifiable = true, run = null } = fields;
    runOf(run, "Reply.report(...)");
    reportText("The name on a report", name, CARD_MAX.name, "write the name the person confirmed.");
    reportText("The big text of a report", big, CARD_MAX.big, 'write the level, e.g. "B2".');
    reportText("The language of a report", language, CARD_MAX.language, 'write it, e.g. "Anglais".');
    const lines = Array.isArray(questions) ? [...questions] : [];
    if (lines.length < 1 || lines.length > MAX_REPORT_QUESTIONS || !lines.every((q) => q instanceof ReportQuestion)) {
      throw new ReplyError(`A report lists 1 to ${MAX_REPORT_QUESTIONS} questions, each a new ReportQuestion(number, skill, correct, seconds).`);
    }
    const pairs = figurePairs("report", figures);
    for (const [value, what, most] of [[overline, "overline", CARD_MAX.overline], [detail, "detail", CARD_MAX.detail],
      [note, "note", CARD_MAX.note], [caption, "caption", LIMITS.captionLength]]) {
      if (value !== null) reportText(`The ${what} of a report`, value, most, "leave it out.");
    }
    const day = reportDate(on);
    if (totalSeconds !== null && (!Number.isInteger(totalSeconds) || totalSeconds < 0 || totalSeconds > 7 * 86400)) {
      throw new ReplyError(`totalSeconds is a whole number of seconds (0 to a week), or null, received ${show(totalSeconds)}.`);
    }
    for (const [flag, value] of [["estimate", estimate], ["verifiable", verifiable]]) {
      if (typeof value !== "boolean") throw new ReplyError(`${flag} is true or false, received ${show(value)}.`);
    }
    if (fileName !== null && (typeof fileName !== "string" || !REPORT_FILE_NAME_RE.test(fileName))) {
      throw new ReplyError(`fileName ends with .pdf, ${MAX_REPORT_FILE_NAME} characters at most (letters, digits, spaces, . ( ) - _), e.g. "niveau-anglais.pdf".`);
    }
    const ui = uiLanguageOf(uiLanguage, "Reply.report(...)");
    refuseForbidden("report", [name, big, language, overline, detail, note, caption, ...pairs.flat()]);
    Object.assign(this, { style, name, big, language, questions: Object.freeze(lines), overline, detail,
      figures: pairs, on: day, totalSeconds, estimate, note, caption, fileName, uiLanguage: ui, verifiable, run });
    Object.freeze(this);
  }

  /** The total time written on page 1, in seconds: `totalSeconds`, or the sum of the measured times. */
  get total() {
    if (this.totalSeconds !== null) return this.totalSeconds;
    return roundHalfEven(this.questions.reduce((sum, q) => sum + (q.seconds ?? 0), 0));
  }

  /** The report as Technas receives it: `{ type: "rapport", ... }`. You never need to call it. */
  toWire() {
    const wire = { type: "rapport", style: this.style, nom: this.name, grand: this.big, langue: this.language,
      questions: this.questions.map((q) => q.toWire()), temps_total_s: this.total, estime: this.estimate, verifiable: this.verifiable };
    for (const [key, value] of [["surtitre", this.overline], ["detail", this.detail], ["note", this.note], ["legende", this.caption],
      ["fichier", this.fileName], ["langue_interface", this.uiLanguage]]) {
      if (value !== null) wire[key] = value;
    }
    if (this.figures.length) wire.chiffres = this.figures.map((pair) => [...pair]);
    if (this.on !== null) wire.date = this.on;
    if (this.run !== null) wire.deroule = this.run.toWire();
    return wire;
  }
}

/**
 * An image Technas draws for the bot and sends: a share card (a level, a streak, a progress). Built by `Reply.card(...)`.
 *
 * The bot gives the words; the background, the fonts, the contrast and the shortening of a long name are Technas's. The
 * card is drawn after your code answered: it costs nothing of your timeout. Opened account by account: elsewhere it is
 * not sent, and your journal says so.
 */
export class Card {
  /**
   * @param {string} model a style of CARD_STYLES, then the format: "kente-vertical", "kente-carre" (see cardModels())
   * @param {{ family: string, name: string, big: string, language: string, detail?: string, figures?: Array<[string, string]>,
   *   on?: Date | string, caption?: string, overline?: string, footer?: string, note?: string, verifiable?: boolean,
   *   uiLanguage?: string, run?: TestRun }} fields
   */
  constructor(model, fields) {
    if (!CARD_MODELS.includes(model)) {
      throw new ReplyError(`Unknown card model ${show(model)}: a style (${CARD_STYLES.join(", ")}), then -vertical or -carre, e.g. "kente-vertical".`);
    }
    if (!isPlain(fields)) {
      throw new ReplyError(`A card takes its model, then { family, name, big, language, ... }, e.g. Reply.card("kente-vertical", { family: "niveau", `
        + `name: "Akossiwa", big: "B2", language: "Anglais" }), received ${show(fields)}.`);
    }
    const unknown = Object.keys(fields).find((key) => !CARD_OPTIONS.includes(key));
    if (unknown) throw new ReplyError(`Unknown field \`${unknown}\` for a card: it takes ${CARD_OPTIONS.join(", ")}.`);
    const { family, name, big, language, detail = null, figures = [], on = null, caption = null, overline = null, footer = null, note = null,
      verifiable = false, uiLanguage = null, run = null } = fields;
    if (typeof verifiable !== "boolean") throw new ReplyError(`verifiable is true or false, received ${show(verifiable)}.`);
    runOf(run, "Reply.card(...)");
    const ui = uiLanguageOf(uiLanguage, "Reply.card(...)");
    if (!CARD_FAMILIES.includes(family)) throw new ReplyError(`Unknown card family ${show(family)}: one of ${CARD_FAMILIES.join(", ")}.`);
    reportText("The name on a card", name, CARD_MAX.name, "write the name the person confirmed.");
    reportText("The big text of a card", big, CARD_MAX.big, 'write the level, e.g. "B2".');
    reportText("The language of a card", language, CARD_MAX.language, 'write it, e.g. "Anglais".');
    const pairs = figurePairs("card", figures);
    const day = reportDate(on, "card");
    const given = Object.entries({ overline, footer, note }).filter(([, value]) => value !== null).map(([key]) => key);
    if (given.length && family !== "resultat") {
      throw new ReplyError(`${given.join(", ")}: for a card with family: "resultat" only. A "${family}" card keeps its title and « niveau estimé »: leave them out.`);
    }
    for (const [value, what, most, empty] of [[detail, "detail", CARD_MAX.detail, "leave it out."], [caption, "caption", LIMITS.captionLength, "leave it out."],
      [overline, "overline", CARD_MAX.overline, "leave it out (the card says « RÉSULTAT »)."], [note, "note", CARD_MAX.note, "leave it out."]]) {
      if (value !== null) reportText(`The ${what} of a card`, value, most, empty);
    }
    // The one text that may be empty: "" writes the date alone.
    if (footer !== null && footer !== "") reportText("The footer of a card", footer, CARD_MAX.footer, 'write it, or "" for the date alone.');
    refuseForbidden("card", [name, big, language, detail, caption, overline, footer, note, ...pairs.flat()]);
    /** "kente-vertical" (1080 x 1920) or "kente-carre" (1080 x 1080). */
    this.model = model;
    /** One of CARD_FAMILIES: the title of the card. */
    this.family = family;
    /** The name written on the card, as the person gave it. */
    this.name = name;
    /** The big text: "B2", "30", "A2 → B1". */
    this.big = big;
    this.language = language;
    /** One line under the big text, or null. */
    this.detail = detail;
    /** Up to 3 pairs ["Écoute", "78 %"]. */
    this.figures = pairs;
    /** The date written on the card, "YYYY-MM-DD"; null: the day it is drawn. */
    this.on = day;
    /** The sentence under the image, or null. */
    this.caption = caption;
    /** family "resultat" only: the title above the big text; null: « RÉSULTAT ». */
    this.overline = overline;
    /** family "resultat" only: the foot of the card. null: « niveau estimé »; "": the date alone. */
    this.footer = footer;
    /** family "resultat" only: one short line. */
    this.note = note;
    /** True: a QR code to a public page that confirms the card, and the name read on the identity document with its seal
     * only when Technas Identity verified this person. */
    this.verifiable = verifiable;
    /** The language of the words Technas adds (CARD_UI_LANGUAGES); null: French. */
    this.uiLanguage = ui;
    /** How the test went (TestRun), shown on the page that confirms the card, or null. */
    this.run = run;
    Object.freeze(this);
  }

  /** The card as Technas receives it: `{ type: "carte", ... }`. You never need to call it. */
  toWire() {
    const wire = { type: "carte", modele: this.model, famille: this.family, nom: this.name, grand: this.big, langue: this.language };
    if (this.detail !== null) wire.detail = this.detail;
    if (this.figures.length) wire.chiffres = this.figures.map((pair) => [...pair]);
    for (const [key, value] of [["date", this.on], ["legende", this.caption], ["surtitre", this.overline], ["mention", this.footer], ["note", this.note]]) {
      if (value !== null) wire[key] = value;
    }
    if (this.verifiable) wire.verifiable = true;
    if (this.uiLanguage !== null) wire.langue_interface = this.uiLanguage;
    if (this.run !== null) wire.deroule = this.run.toWire();
    return wire;
  }
}

/** One file a reply sends: its kind (a `MediaKind` constant), its https address, its caption and its name (or null). */
export class Attachment {
  /** @internal */
  constructor(token, { kind, url, caption, name }) {
    if (token !== BUILD) throw new ReplyError("A file is sent with Reply.image(...), Reply.document(...), Reply.audio(...), Reply.video(...) or Reply.sticker(...).");
    this.kind = kind;
    this.url = url;
    this.caption = caption;
    this.name = name;
    Object.freeze(this);
  }
}

/**
 * What the bot answers: 1 to 5 actions. Start with `Reply.text(...)`, `Reply.image(...)`, `Reply.handoff(...)`
 * or `Reply.choices(...)`, then chain. Each call returns a NEW reply and checks the limits at once.
 */
export class Reply {
  #actions;
  #quoted;
  #tracked;
  #bubbles;
  #extras;

  /** @internal Use Reply.text(...), Reply.image(...), Reply.handoff(...) or Reply.choices(...). */
  constructor(token, actions, quoted = undefined, tracked = null, bubbles = null, extras = NO_EXTRAS) {
    if (token !== BUILD) throw new ReplyError("A reply starts with Reply.text(\"...\"), Reply.image(\"https://...\"), Reply.handoff(\"...\") or Reply.choices(\"...\", { ... }).");
    this.#actions = Object.freeze(actions);
    if (extras.silent && (actions.length || quoted !== undefined || tracked !== null || bubbles !== null || extras !== SILENT_EXTRAS)) {
      throw new ReplyError("Reply.silence() stands alone: the person receives nothing, so nothing can follow it. To say something, start with Reply.text(\"...\").");
    }
    // undefined: .quote was not called. null: it was, with a message that has no id (nothing is quoted).
    this.#quoted = quoted;
    // The key of .track(key), or null: not tracked.
    this.#tracked = tracked;
    // Bubbles.SEPARATE, Bubbles.JOINED, Bubbles.PER_TEXT, or null: the run's or the bot's choice.
    this.#bubbles = bubbles;
    // What only a group reads (.privately, .closeGroup, .openGroup) and the handle of .keep: see NO_EXTRAS.
    this.#extras = extras;
    Object.freeze(this);
  }

  /**
   * Closes the group: only the bot writes in it, until `Reply.openGroup()`. Then chain what the group reads:
   * `Reply.closeGroup().text("L'examen commence : plus personne n'écrit.")`. See the instance method.
   */
  static closeGroup(...rest) {
    return new Reply(BUILD, []).closeGroup(...rest);
  }

  /** Opens the group again: everybody writes. Then chain: `Reply.openGroup().text("C'est fini, bravo !")`. See the instance method. */
  static openGroup(...rest) {
    return new Reply(BUILD, []).openGroup(...rest);
  }

  /** One text. @param {string} text 3,500 characters at most */
  static text(text) {
    return new Reply(BUILD, []).text(text);
  }

  /**
   * Says nothing, on purpose: the person receives nothing, not even the `fallback` of the bot.
   *
   *   if (paused(message.receiver.reference)) return Reply.silence();     // someone of the salon answers this conversation
   *
   * The run is not an error, and in a private conversation the message is not counted in your envelope (the compute of
   * the run is, as usual). What the handler kept in `ctx.state` is kept. A handler that returns nothing by mistake is
   * still an error: silence is said, never guessed. Not for `bot.beforeReply`, where returning nothing lets the AI
   * answer, nor on a call (`Say.silence()`).
   */
  static silence() {
    return new Reply(BUILD, [], undefined, null, null, SILENT_EXTRAS);
  }

  /** @internal A payment asked: `ctx.sales.request(…).reply` builds it. Technas sends the invoice or the button. */
  static payment({ product, data = null, text = null, button = null, url = null }) {
    return new Reply(BUILD, [Object.freeze({ kind: "payment", product, data, text, button, url, audience: Audience.GROUP })]);
  }

  /**
   * Hands the conversation to a person of your team, with this sentence. Ends the reply.
   *
   * What happens in production, exactly:
   * 1. The person receives the sentence.
   * 2. Your team is told by e-mail and/or WhatsApp, at the contacts the bot declares (`new Bot(name, { team: new Team({ email,
   *    whatsapp }) })`): the first name, the number, what the person wrote, a link to answer on WhatsApp, how to give the
   *    conversation back. 30 e-mails an hour per account at most. Without `team`, the owner of the account is told by
   *    e-mail. When nobody can be told, there is no hand-off: the sentence is sent, but the bot does not go silent.
   * 3. The bot stops answering THIS person (the others are not touched) for `silence` (2 hours by default;
   *    `Duration.ZERO`: never silent), or until your team gives the conversation back. What the person writes
   *    meanwhile is kept (20 messages) and sent to your team by e-mail. Right after the hand-off the person receives
   *    a "Continuer ici" button, in their language, which gives the conversation back to the bot at once (your team
   *    stays told).
   * 4. The bot answers again when your team gives the conversation back (`technas handback <number>`), or by
   *    itself after `silence`. `technas handoffs` lists who is with your team.
   *
   * A failure is not a hand-off: when the code crashes or is too slow, the person receives the fallback and your
   * team is told, but the bot does not go silent. Voice calls are still answered during the silence.
   */
  static handoff(text) {
    return new Reply(BUILD, []).handoff(text);
  }

  /** A question and 1 to 3 buttons. Ends the reply. See the instance method. */
  static choices(text, ...choices) {
    return new Reply(BUILD, []).choices(text, ...choices);
  }

  /** A text and a link. See the instance method. */
  static link(text, options) {
    return new Reply(BUILD, []).link(text, options);
  }

  /** An image. See the instance method. */
  static image(url, options) {
    return new Reply(BUILD, []).image(url, options);
  }

  /** A document. See the instance method. */
  static document(url, options) {
    return new Reply(BUILD, []).document(url, options);
  }

  /** A sound. See the instance method. */
  static audio(url, ...rest) {
    return new Reply(BUILD, []).audio(url, ...rest);
  }

  /** A video. See the instance method. */
  static video(url, options) {
    return new Reply(BUILD, []).video(url, options);
  }

  /** A sticker. See the instance method. */
  static sticker(url, ...rest) {
    return new Reply(BUILD, []).sticker(url, ...rest);
  }

  /** A level report, as a PDF Technas draws. See the instance method. */
  static report(style, fields) {
    return new Reply(BUILD, []).report(style, fields);
  }

  /** A share card Technas draws. See the instance method. */
  static card(model, fields) {
    return new Reply(BUILD, []).card(model, fields);
  }

  /** A reply shown as the answer to one message in particular. Then chain: `Reply.quote(message).text("...")`. See the instance method. */
  static quote(messageOrId) {
    return new Reply(BUILD, []).quote(messageOrId);
  }

  /**
   * What a handler may return, as a Reply: a Reply, or a string (the same as `Reply.text(string)`).
   *
   * @param {unknown} value
   * @param {string} [where] named in the error
   */
  static from(value, where = "The handler") {
    if (value instanceof Reply) return value;
    if (typeof value === "string") return Reply.text(value);
    throw new ReplyError(`${where} returned ${show(value)}: return a Reply (Reply.text("...")) or a string${value === undefined || value === null ? ", or Reply.silence() to say nothing on purpose" : ""}.`);
  }

  #add(action) {
    const last = this.#actions[this.#actions.length - 1];
    if (last?.kind === "handoff" || last?.kind === "choices") {
      throw new ReplyError(`Nothing comes after ${last.kind === "handoff" ? "a handoff" : "choices"}: it ends the reply. Put the other messages before it.`);
    }
    if (this.#actions.length + (this.#extras.writing === null ? 0 : 1) >= LIMITS.actions) {
      throw new ReplyError(`A reply has ${LIMITS.actions} actions at most${this.#extras.writing === null ? "" : " (closing or opening the group is one of them)"}: join two texts in one message.`);
    }
    // Each part says who reads it. What is chained after .privately() goes to the group.
    return new Reply(BUILD, [...this.#actions, Object.freeze({ ...action, audience: Audience.GROUP })], this.#quoted, this.#tracked, this.#bubbles, this.#extras);
  }

  /**
   * In a group, sends this reply to the person who just wrote, in their PRIVATE conversation with the bot, and to
   * nobody else: a certificate, a result, a mark.
   *
   *   const certificate = Reply.image(url, { caption: "Ton attestation B1." });
   *   return message.group === null ? certificate : certificate.privately({ notice: "Awa, je te l'ai envoyée en privé." });
   *
   * `notice`: the sentence left in the group, so that the others understand (200 characters at most). Without it
   * Technas writes a short one: never a silent private message. The code never says WHO receives it: Technas knows who
   * wrote. A person who never wrote to the bot in private gets a « Recevoir en privé » button in the group
   * (`message.group.canReachPrivately` says which case it is).
   *
   * Everything the reply holds WHEN `.privately()` is called goes in private; what is chained after it goes to the
   * group: `Reply.text("Tes erreurs : …").privately().text("Le podium : …")`. Call it last to send the whole reply
   * in private. Once per reply; a hand-off is never private. Outside a group it changes nothing: the same code
   * answers a private conversation, WhatsApp or Telegram. Try it: `turn.reply.private` and `turn.reply.group`.
   *
   * @param {{ notice?: string }} [options]
   */
  privately(options = {}, ...rest) {
    if (!isPlain(options) || rest.length || Object.keys(options).some((key) => key !== "notice")) {
      throw new ReplyError(`reply.privately({ notice }) takes the sentence left in the group and nothing else, e.g. .privately({ notice: "Awa, je te l'ai envoyé en privé." }): `
        + "the person who just wrote receives it, Technas knows who. Nobody else can be named.");
    }
    if (this.#extras.hasPrivate) throw new ReplyError("A reply is sent privately once: .privately() is already set. Put what is private first, call .privately(), then chain what the group reads.");
    if (!this.#actions.length) throw new ReplyError("reply.privately(): nothing to send in private yet. Write it first: Reply.text(\"...\").privately().");
    if (this.#actions.some((action) => action.kind === "handoff")) {
      throw new ReplyError("A hand-off is never private: the team takes the conversation where the person wrote. Send the private part in one reply, hand over in another.");
    }
    let notice = null;
    if (options.notice !== undefined && options.notice !== null) {
      if (typeof options.notice !== "string" || !options.notice.trim() || options.notice.trim().length > MAX_NOTICE) {
        throw new ReplyError(`reply.privately({ notice }): the sentence left in the group, 1 to ${MAX_NOTICE} characters, received ${show(options.notice)}.`);
      }
      notice = options.notice.trim();
    }
    return new Reply(BUILD, this.#actions.map((action) => Object.freeze({ ...action, audience: Audience.PRIVATE })), this.#quoted, this.#tracked, this.#bubbles,
      Object.freeze({ ...this.#extras, notice, hasPrivate: true }));
  }

  /**
   * In a group, shows this reply IN the group, to the person who just wrote and to NOBODY else: a mark, a correction.
   *
   *   const mark = Reply.text("14 sur 20. Revois le passé simple.");
   *   return mark.onlyToSender();
   *
   * The message is at its place in the conversation of the group, marked « Visible par toi seul »; the other members do
   * not receive it (Technas filters, not the app). Everything the reply holds WHEN `.onlyToSender()` is called; what is
   * chained after it goes to the group. Its buttons are silent, it sends no notification and it cannot be kept
   * (`.keep`): for a certificate or a receipt, prefer `.privately()`.
   *
   * The code never says WHO: Technas knows who wrote. Where it cannot be shown (`message.group.canShowToSender` is not
   * true: an older app, an older Technas), it leaves in private, never to the group, exactly as
   * `.privately({ notice })`: `notice` is the sentence the group reads in that case only. Outside a group it changes
   * nothing. Try it: `turn.reply.toSender`.
   *
   * @param {{ notice?: string }} [options]
   */
  onlyToSender(options = {}, ...rest) {
    if (!isPlain(options) || rest.length || Object.keys(options).some((key) => key !== "notice")) {
      throw new ReplyError("reply.onlyToSender({ notice }) takes the sentence the group reads when it can only leave in private, and nothing else: "
        + "the person who just wrote sees it, Technas knows who. Nobody else can be named.");
    }
    if (!this.#actions.length) throw new ReplyError("reply.onlyToSender(): nothing to show yet. Write it first: Reply.text(\"...\").onlyToSender().");
    if (this.#actions.some((action) => action.kind === "handoff")) {
      throw new ReplyError("A hand-off is never for one person of a group: the team takes the conversation where the person wrote. Answer in one reply, hand over in another.");
    }
    if (this.#extras.handle !== null && this.audiences[0] === Audience.GROUP) throw new ReplyError(KEPT_FOR_ONE);
    let { notice } = this.#extras;
    if (options.notice !== undefined && options.notice !== null) {
      if (typeof options.notice !== "string" || !options.notice.trim() || options.notice.trim().length > MAX_NOTICE) {
        throw new ReplyError(`reply.onlyToSender({ notice }): the sentence the group reads when it can only leave in private, 1 to ${MAX_NOTICE} characters, received ${show(options.notice)}.`);
      }
      notice = options.notice.trim();
    }
    const mine = this.#actions.map((action) => ((action.audience ?? Audience.GROUP) === Audience.GROUP ? Object.freeze({ ...action, audience: Audience.SENDER }) : action));
    return new Reply(BUILD, mine, this.#quoted, this.#tracked, this.#bubbles, Object.freeze({ ...this.#extras, notice }));
  }

  #writing(method, writing, rest) {
    if (rest.length) throw new ReplyError(`reply.${method}() takes nothing: it ${writing === GROUP_WRITING.closed ? "closes" : "opens"} the group this turn was written in.`);
    if (this.#extras.writing !== null) throw new ReplyError("A reply closes the group or opens it, once: keep one of .closeGroup() and .openGroup().");
    if (this.#actions.length >= LIMITS.actions) {
      throw new ReplyError(`A reply has ${LIMITS.actions} actions at most, and closing or opening the group is one of them: join two texts in one message.`);
    }
    return new Reply(BUILD, [...this.#actions], this.#quoted, this.#tracked, this.#bubbles, Object.freeze({ ...this.#extras, writing }));
  }

  /**
   * Closes the group this turn was written in: only the bot writes in it (an exam starts, nobody whispers an answer),
   * until a reply opens it again.
   *
   *   return Reply.closeGroup().choices("Question 1 : …", { a: "A", b: "B" }, { silent: true });
   *
   * Technas does it only in a turn of a group whose author is an admin (`message.group.senderIsAdmin`), and opens the
   * group again by itself if the bot fails. Anywhere else it is ignored, without an error: the rest of the reply
   * leaves as written. Once per reply, anywhere in the chain: Technas closes the group before what the reply posts, and
   * opens it after.
   */
  closeGroup(...rest) {
    return this.#writing("closeGroup", GROUP_WRITING.closed, rest);
  }

  /** Opens the group again: everybody writes. Same rules as `.closeGroup()`: an admin's turn, ignored anywhere else. */
  openGroup(...rest) {
    return this.#writing("openGroup", GROUP_WRITING.open, rest);
  }

  /**
   * Keeps a handle on the FIRST message of this reply, to replace it later with `ctx.update(handle, reply)`: a counter
   * (« 6 sur 8 ont répondu »), a question that freezes, a ranking that moves.
   *
   *   const QUESTION = new Handle("question-3");
   *   return Reply.choices("Question 3 : …", { a: "A", b: "B" }, { silent: true }).keep(QUESTION);
   *
   * Where a message cannot be replaced (`ctx.canUpdate` is false: WhatsApp, Telegram…), nothing is kept and the reply
   * leaves as written. Technas keeps 20 handles per conversation, for 24 hours; the same handle again names the new
   * message. Once per reply.
   *
   * @param {Handle} handle
   */
  keep(handle, ...rest) {
    if (!(handle instanceof Handle) || rest.length) {
      throw new ReplyError(`reply.keep(handle) takes a Handle, e.g. .keep(new Handle("question-3")), received ${show(handle)}.`);
    }
    if (this.audiences[0] === Audience.SENDER) throw new ReplyError(KEPT_FOR_ONE);
    if (this.#extras.handle !== null) throw new ReplyError(`A reply keeps ONE handle, on its first message, and this one already keeps "${this.#extras.handle.name}".`);
    return new Reply(BUILD, [...this.#actions], this.#quoted, this.#tracked, this.#bubbles, Object.freeze({ ...this.#extras, handle }));
  }

  #file(kind, url, options = {}) {
    const action = sentFile(kind, url, options);
    return this.#addFile(action);
  }

  #addFile(action) {
    if (this.#actions.filter(isFile).length >= LIMITS.attachments) {
      throw new ReplyError(`A reply sends ${LIMITS.attachments} files at most (images, documents, sounds, videos, reports and cards together): send the others in the next reply, or give their address in a text.`);
    }
    return this.#add(action);
  }

  /**
   * Sends a level report as a PDF Technas draws (see `Report`): page 1 the result and the total time, then one line per
   * question (number, skill, right or wrong, time), then the signature, the identity line and a QR code to the page
   * that confirms it. Counts as a file (3 at most in a reply). Never put a question, an option, an answer or a correction in it.
   *
   *   Reply.report("kente", { name: "Akossiwa", big: "B1", language: "Anglais",
   *     questions: [new ReportQuestion(1, "Écoute", true, 14)], figures: [["Score", "14/20"]], caption: "Ton document de niveau" })
   *
   * `verifiable` (true by default): a QR code to a public page that confirms the report, and the name read on the
   * identity document with an « Identité vérifiée » line only when Technas Identity verified this person.
   * `uiLanguage`: the language of the words Technas adds (`CARD_UI_LANGUAGES`; null: French).
   * `run: new TestRun({ mode: TestMode.WRITTEN, questions: 20, totalSeconds: 540, skills: [new SkillScore("Écoute", 7, 10)], readReceipts: true })`:
   * how the test went (mode, questions, total time, score per skill, read receipts), shown on the page that confirms it.
   *
   * @param {string} style one of CARD_STYLES
   * @param {ConstructorParameters<typeof Report>[1]} fields
   */
  report(style, fields) {
    return this.#addFile({ kind: "report", report: style instanceof Report ? style : new Report(style, fields) });
  }

  /**
   * Sends a share card Technas draws (see `Card`): an image to put in a WhatsApp status. Counts as a file (3 at most in a reply).
   *
   *   Reply.text("Bravo !").card("kente-vertical", { family: "niveau", name: "Akossiwa", big: "B2", language: "Anglais",
   *     detail: "Intermédiaire avancé", figures: [["Écoute", "78 %"]], caption: "Ton niveau estimé" })
   *
   * `family: "resultat"` (a quiz, a session) takes its own title (`overline`), foot (`footer`: null « niveau estimé », "" the date
   * alone) and line (`note`); the other families keep theirs. `verifiable: true`: a QR code to a public page that confirms the card.
   * Never « certifié », « diplôme » nor « TOEIC ». Opened account by account: elsewhere the card is not sent, and your journal says so.
   * Not during a call, nor after it.
   *
   * @param {string | Card} model a model of cardModels(), or a Card already built
   * @param {ConstructorParameters<typeof Card>[1]} [fields]
   */
  card(model, fields) {
    return this.#addFile({ kind: "card", card: model instanceof Card ? model : new Card(model, fields) });
  }

  /**
   * Adds an image, sent as a photo. 3 files at most per reply.
   *
   * @param {string} url the https address of the image
   * @param {{ caption?: string }} [options] caption: the text under the image, 1,000 characters at most
   */
  image(url, options) {
    return this.#file(MediaKind.IMAGE, url, options);
  }

  /**
   * Adds a document: a PDF, a spreadsheet, any file the person opens. 3 files at most per reply.
   *
   * @param {string} url the https address of the file
   * @param {{ name?: string, caption?: string }} [options] name: the file name the person sees ("facture.pdf")
   */
  document(url, options) {
    return this.#file(MediaKind.DOCUMENT, url, options);
  }

  /**
   * Adds a sound, played in the conversation. It has no caption. 3 files at most per reply.
   *
   * @param {string} url the https address of the sound
   */
  audio(url, ...rest) {
    return this.#file(MediaKind.AUDIO, url, rest.length ? rest[0] ?? null : {});
  }

  /**
   * Adds a video. 3 files at most per reply.
   *
   * @param {string} url the https address of the video
   * @param {{ caption?: string }} [options] caption: the text under the video, 1,000 characters at most
   */
  video(url, options) {
    return this.#file(MediaKind.VIDEO, url, options);
  }

  /**
   * Adds a sticker: a WebP file of 512 × 512, 100 KB at most, 500 KB when it moves. It has no caption. 3 files at most
   * per reply. Opened account by account: elsewhere the person reads the fallback of the bot. On Instagram and
   * Messenger it leaves as an image.
   *
   * @param {string} url the https address of the sticker
   */
  sticker(url, ...rest) {
    return this.#file(MediaKind.STICKER, url, rest.length ? rest[0] ?? null : {});
  }

  /**
   * Shows the reply as the answer to one message in particular: its FIRST message quotes that one.
   * Give the message itself (`.quote(message)`), or an id (`message.id`, `message.replyTo.id`). Once per
   * reply. A message without an id (some tests) is not quoted, and nothing fails.
   *
   * @param {Message | Quoted | string} messageOrId
   */
  quote(messageOrId) {
    if (this.#quoted !== undefined) throw new ReplyError("A reply quotes one message: .quote(...) is already set. Keep one of the two.");
    return new Reply(BUILD, [...this.#actions], quotedOf(messageOrId), this.#tracked, this.#bubbles, this.#extras);
  }

  /**
   * Follows the LAST message of this reply: WhatsApp's statuses (sent, delivered, read, failed) reach `bot.onStatus`
   * with `status.key === key`. Needs `bot.onStatus` in the bot: without it, the answer throws.
   *
   *   return Reply.text("Question 3 :").choices("Your answer?", { a: "A", b: "B" }).track("q3");
   *
   * `key`: 1 to 64 characters among A-Z a-z 0-9 _ . : -. Only the last message is followed (the question, the choices:
   * what the person reads last; reading it reads those before). Each status is one more run of your code: 3 per
   * message at most, fewer with `bot.onStatus([StatusKind.READ], …)`. `READ` may never come: read receipts can be off.
   * A reply without `.track` costs nothing more. Once per reply; it stays through the rest of the chain.
   *
   * @param {string} key
   */
  track(key) {
    if (this.#tracked !== null) throw new ReplyError("A reply is tracked under ONE key, and this one already is: keep one .track(...).");
    if (typeof key !== "string" || !KEY_RE.test(key)) {
      throw new ReplyError(`Reply.track(key): a key is a short text, 1 to ${LIMITS.key} characters among A-Z a-z 0-9 _ . : -, e.g. .track("q1"); received ${show(key)}.`);
    }
    return new Reply(BUILD, [...this.#actions], this.#quoted, key, this.#bubbles, this.#extras);
  }

  /**
   * Adds a text. The texts of a reply reach the person in ONE message, a blank line between them; with
   * `.withBubbles(Bubbles.PER_TEXT)`, one message per text, each one billed. @param {string} text 3,500 characters at most
   */
  text(text) {
    return this.#add({ kind: "text", text: textOf(ReplyError, "The text of a reply", text, LIMITS.textLength) });
  }

  /**
   * Adds a link, sent as a button. 2 links at most per reply.
   *
   * @param {string} text what the person reads above the button
   * @param {{ button: string, url: string }} options the button (20 characters at most) and an https address
   */
  link(text, options) {
    const link = text instanceof Link ? text : new Link(text, options);
    if (this.links.length >= LIMITS.links) throw new ReplyError(`A reply has ${LIMITS.links} links at most: put the other address in a text.`);
    return this.#add({ kind: "link", text: link.text, button: link.button, url: link.url });
  }

  /** Hands the conversation to a person of your team, with this sentence. Ends the reply. See `Reply.handoff`. */
  handoff(text) {
    return this.#add({ kind: "handoff", text: textOf(ReplyError, "The text of a handoff", text, LIMITS.textLength) });
  }

  /**
   * Asks a question with 1 to 10 choices: up to 3 buttons, beyond that a WhatsApp list. Ends the reply. The person's pick reaches `bot.onChoice(id, …)`,
   * or `message.choice` in `onMessage`.
   *
   *   .choices("On vous livre ?", { oui: "Oui", non: "Non" })
   *   .choices("On vous livre ?", new Choice("oui", "Oui"), new Choice("non", "Non"))
   *
   * A person who TYPES a title instead of tapping it (« changer langue » for « Changer de langue ») is read as a tap:
   * same `message.choice`, and what they wrote in `message.choiceTyped`. `{ freeText: true }` turns that off for this
   * question: the answer is written (a conversation, a dictation) and the buttons are only a way out.
   *
   *   .choices("Écris la phrase, ou :", { terminer: "Terminer" }, { freeText: true })
   *
   * @param {string} text the question, 1,000 characters at most
   * @param {...(Choice | Record<string, string>)} choices
   */
  choices(text, ...choices) {
    textOf(ReplyError, "The question above the choices", text, LIMITS.choicesTextLength);
    // `{ freeText: true }`, `{ listButton: "…" }`, `{ silent: true }`: options of the question, never a choice (an id has
    // no capital letter, and the title of a choice is never true or false).
    const options = choices.filter((choice) => isPlain(choice) && ("freeText" in choice || "listButton" in choice || typeof choice.silent === "boolean"));
    if (options.length > 1 || options.some((o) => Object.keys(o).some((key) => !["freeText", "listButton", "silent"].includes(key))
      || ("freeText" in o && typeof o.freeText !== "boolean") || ("silent" in o && typeof o.silent !== "boolean"))) {
      throw new ReplyError("{ freeText: true }, { listButton: \"…\" } and { silent: true } are given once, in one object of their own: .choices(\"…\", { terminer: \"Terminer\" }, { freeText: true }).");
    }
    const freeText = options[0]?.freeText === true;
    const silent = options[0]?.silent === true;
    if (silent && freeText) {
      throw new ReplyError("{ silent: true } and { freeText: true } do not go together: a silent question is answered by its buttons, a free one by writing.");
    }
    const named = options[0] && "listButton" in options[0];
    if (named && (typeof options[0].listButton !== "string" || !options[0].listButton.trim() || options[0].listButton.trim().length > LIMITS.listButton)) {
      throw new ReplyError(`listButton is what the button that opens the list says: 1 to ${LIMITS.listButton} characters, received ${show(options[0].listButton)}.`);
    }
    const listButton = named ? options[0].listButton.trim() : null;
    const list = choices.filter((choice) => !options.includes(choice)).flatMap((choice) => {
      if (choice instanceof Choice) return [choice];
      if (isPlain(choice)) return Object.entries(choice).map(([id, title]) => new Choice(id, title));
      throw new ReplyError(`Choices are { id: "Title" } or new Choice(id, title), received ${show(choice)}.`);
    });
    if (list.length < 1 || list.length > LIMITS.choices) {
      throw new ReplyError(`A question has 1 to ${LIMITS.choices} choices (up to ${LIMITS.buttons} buttons, then a WhatsApp list), received ${list.length}. Ask in two steps.`);
    }
    const twice = list.find((choice, i) => list.findIndex((other) => other.id === choice.id) !== i);
    if (twice) throw new ReplyError(`Two choices have the id "${twice.id}": each id is unique.`);
    return this.#add({ kind: "choices", text, choices: Object.freeze(list), freeText, listButton, silent });
  }

  /** The actions, in order. Each has a `kind`: "text", "link", "handoff", "choices", "report" (`.report`: a Report), "card" (`.card`: a Card), or a `MediaKind` for a file. */
  get actions() {
    return this.#actions;
  }

  /** The texts the person reads, in order (messages, link texts, captions, the handoff sentence, the question). */
  get texts() {
    return this.#actions.flatMap((action) => (isDrawn(action) || action.kind === "payment" ? [] : !isSent(action) ? [action.text] : action.caption === null ? [] : [action.caption]));
  }

  /** The links of the reply. */
  get links() {
    return this.#actions.filter((action) => action.kind === "link").map(({ text, button, url }) => new Link(text, { button, url }));
  }

  /** The files the reply sends, in order: `Attachment` objects (`.kind`, `.url`, `.caption`, `.name`). */
  get attachments() {
    return this.#actions.filter(isSent).map((action) => new Attachment(BUILD, action));
  }

  /** The PDF reports Technas draws and sends, in order (`Reply.report`). */
  get reports() {
    return this.#actions.filter((action) => action.kind === "report").map((action) => action.report);
  }

  /** The payment this reply asks (`ctx.sales.request(…).reply`): `{ product, data, text, button, url }`, or null. */
  get payment() {
    return this.#actions.find((action) => action.kind === "payment") ?? null;
  }

  /** The share cards Technas draws and sends, in order (`Reply.card`). */
  get cards() {
    return this.#actions.filter((action) => action.kind === "card").map((action) => action.card);
  }

  /** The id of the message the reply quotes, or null. */
  get quoted() {
    return this.#quoted ?? null;
  }

  /**
   * This reply only: `Bubbles.JOINED` (the texts inside the bubble of the buttons or link that follows: one bubble billed
   * instead of two), `Bubbles.PER_TEXT` (one bubble per text, each one billed) or `Bubbles.SEPARATE` (the texts together
   * in one bubble). Wins over `ctx.bubbles` and `new Bot(name, { bubbles })`.
   */
  withBubbles(bubbles) {
    return new Reply(BUILD, [...this.#actions], this.#quoted, this.#tracked, bubblesOf(bubbles, "reply.withBubbles(...)"), this.#extras);
  }

  /** `Bubbles.SEPARATE`, `Bubbles.JOINED`, `Bubbles.PER_TEXT`, or null: the run's or the bot's choice. */
  get bubbles() {
    return this.#bubbles;
  }

  /** The key given to `.track(key)`: WhatsApp's statuses of the last message of this reply reach `bot.onStatus` with it. Null: not tracked. */
  get tracked() {
    return this.#tracked;
  }

  /** True when the question that ends the reply was asked with `{ freeText: true }`. */
  get freeText() {
    return this.#actions.find((action) => action.kind === "choices")?.freeText === true;
  }

  /**
   * True when the question that ends the reply was asked with `{ silent: true }`: in a group, a tap goes to the bot
   * and writes nothing in the group. Outside a group the buttons are ordinary ones.
   */
  get silent() {
    return this.#actions.find((action) => action.kind === "choices")?.silent === true;
  }

  /** What `.privately()` sends to the person who wrote, in private: a Reply of those parts only (empty when there is none). */
  get private() {
    return new Reply(BUILD, this.#actions.filter((action) => action.audience === Audience.PRIVATE));
  }

  /** What `.onlyToSender()` shows in the group to the person who wrote only: a Reply of those parts (empty when there is none). */
  get toSender() {
    return new Reply(BUILD, this.#actions.filter((action) => action.audience === Audience.SENDER));
  }

  /** What the group reads: a Reply of the parts that everyone receives (empty when there is none). */
  get group() {
    return new Reply(BUILD, this.#actions.filter((action) => (action.audience ?? Audience.GROUP) === Audience.GROUP));
  }

  /** Who reads each part, in order: `Audience.GROUP`, `Audience.PRIVATE` or `Audience.SENDER`, one per action. */
  get audiences() {
    return Object.freeze(this.#actions.map((action) => action.audience ?? Audience.GROUP));
  }

  /** The sentence `.privately({ notice })` leaves in the group, or null: Technas writes its own. */
  get notice() {
    return this.#extras.notice;
  }

  /** True when the reply closes the group (`.closeGroup()`). */
  get closesGroup() {
    return this.#extras.writing === GROUP_WRITING.closed;
  }

  /** True when the reply opens the group again (`.openGroup()`). */
  get opensGroup() {
    return this.#extras.writing === GROUP_WRITING.open;
  }

  /** The handle `.keep(handle)` put on the first message of this reply, or null. */
  get kept() {
    return this.#extras.handle;
  }

  /** The choices offered, or an empty list. */
  get options() {
    return this.#actions.find((action) => action.kind === "choices")?.choices ?? [];
  }

  /** True for `Reply.silence()`. */
  get saysNothing() {
    return this.#extras.silent === true;
  }

  /** True when the reply hands the conversation to a person. */
  get handsOff() {
    return this.#actions.some((action) => action.kind === "handoff");
  }

  /**
   * The reply as Technas receives it outside a group: `{ actions: [...] }`. You never need to call it. What only a
   * group reads (`.privately`, `.closeGroup`, `{ silent: true }`) and the handle of `.keep` are written by the turn
   * that can carry them: read `turn.wire` after `bot.testMessage(…, { group })`.
   */
  toWire() {
    return this[TURN_WIRE]({ group: false, admin: false, update: false });
  }

  /**
   * @internal The answer to one turn: `group` when it was written in a group, `admin` when its author is an admin of
   * it, `update` when a message can be replaced there, `shows` when this Technas knows `.onlyToSender()` (otherwise
   * it leaves in private: written to the group, everyone would read it).
   */
  [TURN_WIRE]({ group, admin, update, shows = false }) {
    if (this.saysNothing) return { actions: [], silence: true };
    const { notice, writing, handle } = this.#extras;
    if (this.#actions.length ? !this.#actions.some((action) => action.kind !== "link") : writing === null) {
      throw new ReplyError("A reply needs at least one text, file, handoff or question: a link alone tells the person nothing. Add .text(\"...\").");
    }
    // Outside a group nothing of a group is written: an audience there would be read by nobody, or refused.
    const written = this.#actions.map((action) => (group
      ? { ...actionWire(action, true), ...audienceWire(action.audience, shows) } : actionWire(action)));
    // Closed BEFORE what is posted (nobody writes over the question), opened AFTER it. Only an admin's turn does it.
    const turned = group && admin && writing !== null ? [{ type: "groupe", ecriture: writing }] : [];
    const actions = writing === GROUP_WRITING.closed ? [...turned, ...written] : [...written, ...turned];
    // A reply that only closed a group, where it may not: no message is sent.
    if (!actions.length) return { actions: [] };
    return { actions, ...(this.#quoted ? { citer: this.#quoted } : {}), ...(this.#tracked === null ? {} : { suivre: this.#tracked }),
      ...(this.#bubbles === null ? {} : { bulles: this.#bubbles }), ...(group && notice !== null ? { avis_prive: notice } : {}),
      ...(update && handle !== null ? { poignee: handle.name } : {}) };
  }
}

// Who reads one part, as Technas receives it: nothing is written for everyone.
function audienceWire(audience, shows) {
  if (audience === Audience.PRIVATE || (audience === Audience.SENDER && !shows)) return { audience: Audience.PRIVATE };
  return audience === Audience.SENDER ? { audience } : {};
}

// One action of a reply, as Technas receives it. `inGroup`: the turn was written in a group (a silent button exists there only).
function actionWire(action, inGroup = false) {
  if (action.kind === "text") return { type: "texte", texte: action.text };
  if (action.kind === "link") return { type: "lien", texte: action.text, bouton: action.button, url: action.url };
  if (action.kind === "handoff") return { type: "humain", texte: action.text };
  if (isSent(action)) return fileWire(action);
  if (action.kind === "report") return action.report.toWire();
  if (action.kind === "card") return action.card.toWire();
  if (action.kind === "payment") {
    const given = { donnees: action.data, texte: action.text, bouton: action.button, url: action.url };
    return { type: "paiement", produit: action.product, ...Object.fromEntries(Object.entries(given).filter(([, value]) => value !== null)) };
  }
  return { type: "choix", texte: action.text, options: action.choices.map((choice) => choice.toWire()), ...(action.freeText ? { libre: true } : {}), ...(action.listButton ? { bouton: action.listButton } : {}),
    ...(inGroup && action.silent ? { silencieux: true } : {}) };
}

/**
 * What bot.onDue or bot.onCallback returned: { reply: what is written, say: what the voice says, wire }.
 * Written (onCall false): a Reply or a string, as for a message. During the call (onCall true): a Say (its .text,
 * .link and files leave by message), a string, or a Reply: its texts are said as one sentence, its links, files
 * and choices leave by message, a handoff at the end ends the call.
 */
// `canShow` of a try: true for a call that can show an image, false (or left out) otherwise.
function canShowOf(given, method) {
  if (given === undefined || given === null) return false;
  if (typeof given !== "boolean") {
    throw new BotError("invalid_event", `${method}({ canShow }): true for a call that can show an image (a video call on Technas Chat), false otherwise, received ${show(given)}.`);
  }
  return given;
}

function comeBack(returned, onCall, where, subject) {
  if (returned === undefined || returned === null || (returned instanceof Reply && returned.saysNothing)) return { reply: null, say: null, wire: { actions: [] } };
  if (!onCall) {
    if (returned instanceof Say) {
      throw new ReplyError(`${where} returned a Say, and nobody is on a call now (${subject}.onCall is false): what you return is written on `
        + "WhatsApp. Return a Reply: the same Reply is said during a call (its texts) and written after it.");
    }
    const reply = Reply.from(returned, where);
    return { reply, say: null, wire: reply.toWire() };
  }
  const value = typeof returned === "string" ? new Say(returned) : returned;
  let say;
  let written;
  let quoted = null;
  if (value instanceof Say) {
    // Say.show(url) alone says nothing: the image is shown, the call goes on.
    say = value.silent && value.shown !== null ? Say.show(value.shown === false ? null : value.shown)
      : new Say(value.sentence, BUILD, { ending: value.ending, actions: [], shown: value.shown });
    written = [...value.actions];
  } else if (value instanceof Reply) {
    const spoken = value.actions.filter((action) => action.kind === "text" || action.kind === "handoff").map((action) => action.text.trim());
    written = value.actions.filter((action) => action.kind !== "text" && action.kind !== "handoff");
    quoted = value.quoted;
    const sentence = spoken.join(" ");
    if (sentence.length > LIMITS.sayLength) {
      throw new ReplyError(`${where} returned a Reply whose texts make ${sentence.length} characters, and the person is still on the call `
        + `(${subject}.onCall): the voice says them, ${LIMITS.sayLength} characters at most. Say less, and send the details by message: `
        + "new Say(\"...\").text(\"...\").");
    }
    say = spoken.length ? new Say(sentence, BUILD, { ending: value.handsOff ? "handoff" : null, actions: [] }) : null;
  } else {
    throw new ReplyError(`${where} returned ${show(returned)}, and the person is still on the call (${subject}.onCall): return new Say("..."), `
      + "a string or a Reply; or nothing to say nothing.");
  }
  const wire = { ...(say ? (say.silent ? { montrer: say.toWire().montrer } : say.toWire()) : {}), ...(written.length ? { actions: written.map(actionWire) } : {}), ...(quoted ? { citer: quoted } : {}) };
  return { reply: written.length ? new Reply(BUILD, written, quoted ?? undefined) : null, say, wire: Object.keys(wire).length ? wire : { actions: [] } };
}

/**
 * What a tool gives back to the AI when it needs more than plain data: the content the AI reads, and
 * up to 2 links sent to the person as buttons. Returning a string, an object or a list is enough otherwise.
 * The object may be one of your own classes: `new ToolResult(new OrderState(order))`.
 */
export class ToolResult {
  /**
   * @param {string | object | unknown[]} content what the AI reads: a text, a list, an object; an object of your own
   *   class is written with its fields (a Date as its ISO text). The wire stays JSON: a function, a symbol, a bigint
   *   or an object that contains itself is refused here, when the result is built
   * @param {{ links?: Link[] }} [options]
   */
  constructor(content, { links = [] } = {}) {
    if (typeof content !== "string" && (content === null || typeof content !== "object")) {
      throw new ToolError(`The content of a tool result is a text, an object or a list, received ${show(content)}.`);
    }
    if (!Array.isArray(links) || links.some((link) => !(link instanceof Link))) {
      throw new ToolError("The links of a tool result are Link objects: new Link(\"Suivre\", { button: \"Ouvrir\", url: \"https://...\" }), or .link(...).");
    }
    if (links.length > LIMITS.links) throw new ToolError(`A tool result has ${LIMITS.links} links at most.`);
    const data = typeof content === "string" ? content : plainOf(content, "The content of a tool result", (sentence) => new ToolError(sentence));
    if (typeof data !== "string" && (data === null || typeof data !== "object")) {
      throw new ToolError(`The content of a tool result is a text, an object or a list, received ${show(data)} from the toJSON of the object given.`);
    }
    /** The content as plain data: what the AI reads. An object of your own class is here with its fields. */
    this.content = data;
    this.links = Object.freeze([...links]);
    // A subclass adds its own fields, then freezes.
    if (new.target === ToolResult) Object.freeze(this);
  }

  /** Adds a link sent to the person as a button. Returns a NEW result. */
  link(text, options) {
    return new ToolResult(this.content, { links: [...this.links, text instanceof Link ? text : new Link(text, options)] });
  }

  /**
   * What a tool handler may return, as a ToolResult.
   *
   * @param {unknown} value
   * @param {string} [tool] named in the error
   */
  static from(value, tool = "The tool") {
    if (value instanceof ToolResult) return value;
    if (typeof value === "number" || typeof value === "boolean") return new ToolResult(String(value));
    if (value === undefined || value === null || typeof value === "function" || value instanceof Promise) {
      throw new ToolError(`${tool} returned ${show(value)}: return a text, an object, a list or a ToolResult. The AI reads it to answer.`);
    }
    return new ToolResult(value);
  }

  /** The result as Technas receives it: `{ contenu, liens? }`. */
  toWire() {
    return { contenu: this.content, ...(this.links.length ? { liens: this.links.map((link) => link.toWire()) } : {}) };
  }
}

// What `bot.testTool` gives back: the ToolResult, with the profile of the person after the tool (`.profile`).
class ToolTurn extends ToolResult {
  constructor(result, profile) {
    super(result.content, { links: [...result.links] });
    /** What the bot keeps of this person after the tool (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    Object.freeze(this);
  }
}

// ---- Voice calls: what the voice says ------------------------------------------------------------

function spokenOf(what, value, most) {
  if (typeof value !== "string") throw new ReplyError(`${what} is a string, received ${show(value)}.`);
  if (!value.trim()) throw new ReplyError(`${what} is empty: a call is never silent. Write the sentence the voice says.`);
  if (value.length > most) {
    throw new ReplyError(`${what} has ${value.length} characters, ${most} at most: say one or two sentences, and send the details with .text("...").`);
  }
  return value;
}

/**
 * What the voice says in one turn of a call: `new Say("Votre commande part demain.")`, or `Say.text("...")`.
 * Then chain: `.text(...)`, `.link(...)`, `.image(...)`, `.document(...)`, `.audio(...)` and `.video(...)` send
 * written messages to the caller during the call (3 at most), `.hangup()` says the sentence then hangs up, `.handoff()` says it, ends the call and tells your team.
 * Each call returns a NEW Say and checks the limits at once.
 */
/**
 * What is shown in the video of the call, in place of the face of the assistant: what `say.show(…)` adds, in `say.shown`.
 * An image (`url`) or a canvas of `technas/canvas` that Technas draws (`canvas`), never both. Read only.
 *
 *   say.shown.url        // "https://example.com/question-3.png", or null for a canvas
 *   say.shown.canvas     // the Canvas of .show(canvas) or of .show(new ExamQuestion({ … })), or null for an image
 *   say.shown.seconds    // 20, or null: until the next image, .show(null) or the end of the call
 */
export class Show {
  /**
   * @param {string | Canvas | ExamQuestion | ExamPanel} url a public https address: JPEG, PNG, WebP or GIF
   *   (a signed link works, e.g. what ctx.media.put returns); or a Canvas, an ExamQuestion or an ExamPanel of `technas/canvas`
   * @param {{ seconds?: number | null }} [options] how long it stays, a whole number of seconds from 1 to 600
   */
  constructor(url, options = {}) {
    const canvas = canvasOf(url);
    const address = canvas ? null : addressOf(url);
    if (!canvas) {
      if (typeof address !== "string") {
        throw new ReplyError(`say.show(url): the url is a string, received ${show(address)}. To take the image away: new Say("…").show(null). `
          + "To show a screen Technas draws: a Canvas, an ExamQuestion or an ExamPanel of technas/canvas, never a plain object.");
      }
      if (!address.startsWith("https://") || /\s/.test(address)) {
        throw new ReplyError("say.show(url): the image is read from an https:// address without spaces, e.g. "
          + "new Say(\"Question 3.\").show(\"https://example.com/question-3.png\"). Upload it, then give its link (a signed link works, e.g. what ctx.media.put returns).");
      }
      if (address.length > LIMITS.showUrlLength) {
        throw new ReplyError(`say.show(url): the address has ${address.length} characters, ${LIMITS.showUrlLength} at most.`);
      }
    }
    if (options === undefined || options === null) options = {};
    if (!isPlain(options) || Object.keys(options).some((key) => key !== "seconds")) {
      throw new ReplyError(`say.show(url, { seconds }): the only option is seconds, e.g. .show(url, { seconds: 20 }), received ${show(options)}.`);
    }
    const { seconds = null } = options;
    if (seconds !== null && (!Number.isInteger(seconds) || seconds < LIMITS.showSecondsMin || seconds > LIMITS.showSecondsMax)) {
      throw new ReplyError(`say.show(url, { seconds }): a whole number of seconds, from ${LIMITS.showSecondsMin} to ${LIMITS.showSecondsMax}, `
        + `received ${show(seconds)}. E.g. .show(url, { seconds: 20 }); leave it out and the image stays until the next one or .show(null).`);
    }
    /** The https address of the image, or null when a canvas is shown. */
    this.url = address;
    /** How long the image stays, in whole seconds, or null: until the next image, `.show(null)` or the end of the call. */
    this.seconds = seconds;
    /** The Canvas of `technas/canvas` that Technas draws, or null when an image is shown. */
    this.canvas = canvas;
    Object.freeze(this);
  }

  /** What is shown as Technas receives it: an image or a canvas, never both. You never need to call it. */
  toWire() {
    return { ...(this.canvas === null ? { url: this.url } : { canevas: this.canvas.toWire() }), ...(this.seconds === null ? {} : { secondes: this.seconds }) };
  }
}

// What an object of technas/canvas (a Canvas, an ExamQuestion, an ExamPanel) gives its Canvas with. That file travels
// with a bot only when its code imports it: bot.mjs never imports it.
const DRAWN = Symbol.for("technas.canvas");
const canvasOf = (value) => (isObject(value) && typeof value[DRAWN] === "function" ? value[DRAWN]() : null);

// What say.show(url, options) keeps: a Show, or false for show(null).
function shownOf(url, options) {
  if (url === null) {
    if (options !== undefined && options !== null && isPlain(options) && options.seconds !== undefined && options.seconds !== null) {
      throw new ReplyError("say.show(null) takes the image away now: seconds goes with an address, e.g. .show(\"https://example.com/question-3.png\", { seconds: 20 }).");
    }
    return false;
  }
  return url instanceof Show && options === undefined ? url : new Show(url, options);
}

function playOf(given, after) {
  const url = addressOf(given);
  if (typeof url !== "string") throw new ReplyError(`Say.play(url): the url is a string, received ${show(url)}.`);
  if (!url.startsWith("https://") || /\s/.test(url)) {
    throw new ReplyError("Say.play(url): the file is played from an https:// address without spaces, e.g. "
      + "Say.play(\"https://example.com/question-3.mp3\"). Upload it, then give its link (a signed link works).");
  }
  if (url.length > LIMITS.playUrlLength) {
    throw new ReplyError(`Say.play(url): the address has ${url.length} characters, ${LIMITS.playUrlLength} at most.`);
  }
  if (after !== undefined && after !== null) {
    if (typeof after !== "string" || !after.trim()) {
      throw new ReplyError("Say.play(url, after): leave after out, or write the sentence the voice says after the file.");
    }
    spokenOf("Say.play(url, after)", after, LIMITS.sayLength);
  }
  return Object.freeze({ url, after: after ?? null });
}

/** What the voice follows while it leads a part of a call: `new Say("...").live(instructions, { tools })`. */
function liveOf(instructions, options = {}) {
  if (typeof instructions !== "string" || !instructions.trim()) {
    throw new ReplyError("say.live(instructions): write what the voice does in this part of the call: its role, the language, the subject.");
  }
  if (instructions.length > LIMITS.liveInstructions) {
    throw new ReplyError(`say.live(instructions) has ${instructions.length} characters, ${LIMITS.liveInstructions} at most.`);
  }
  const given = options?.tools;
  let tools = null;
  if (given !== undefined && given !== null) {
    if (!Array.isArray(given)) throw new ReplyError("say.live(instructions, { tools }) takes a list of tool names, e.g. { tools: [\"topics\"] }.");
    tools = given.map((tool) => (typeof tool === "function" ? tool.name : tool));
    if (tools.some((name) => typeof name !== "string" || !name.trim())) {
      throw new ReplyError("say.live(instructions, { tools }) takes the names of the tools of the bot, e.g. { tools: [\"topics\", \"weakPoints\"] }.");
    }
    if (tools.length > LIMITS.tools) throw new ReplyError(`say.live(instructions, { tools }) gives ${LIMITS.tools} tools at most; this is ${tools.length}.`);
  }
  const maxSeconds = options?.maxSeconds ?? null;
  if (maxSeconds !== null && (!Number.isInteger(maxSeconds) || maxSeconds < LIMITS.liveSecondsMin || maxSeconds > LIMITS.liveSecondsMax)) {
    throw new ReplyError(`say.live(instructions, { maxSeconds }) is a whole number of seconds from ${LIMITS.liveSecondsMin} to ${LIMITS.liveSecondsMax}, `
      + "counted from the start of the live part, e.g. { maxSeconds: 120 }.");
  }
  const goodbye = options?.goodbye ?? null;
  if (goodbye !== null) {
    if (maxSeconds === null) throw new ReplyError("say.live(instructions, { goodbye }) is said when maxSeconds is reached: give maxSeconds too, e.g. { maxSeconds: 120 }.");
    if (typeof goodbye !== "string" || !goodbye.trim()) throw new ReplyError("say.live(instructions, { goodbye }) is what the voice says before it hangs up: write it, or leave goodbye out.");
    spokenOf("say.live(instructions, { goodbye })", goodbye, LIMITS.sayLength);
  }
  return Object.freeze({ instructions, tools: tools && Object.freeze(tools), maxSeconds, goodbye });
}

export class Say {
  #actions;
  #plays;

  /** @param {string} text what the voice says, 1 to 600 characters */
  constructor(text, token, more) {
    const { ending = null, actions = [], plays = [], live = null, menu = null, silent = false, wait = null, noVoiceLine = false, noSounds = false, shown = null, listeningTo = null } = token === BUILD ? more : {};
    if (silent && (plays.length || ending)) {
      throw new ReplyError("Say.silence() says nothing: no file and no .hangup() nor .handoff() with it. To say something, return new Say(\"...\") instead; "
        + "to play a file, Say.play(url).");
    }
    if (live !== null && (silent || noVoiceLine)) {
      throw new ReplyError(".live(...) and .endLive() go with a sentence the voice says, in a call with the voice line: not with Say.silence() nor .withoutVoiceLine().");
    }
    if (menu !== null && (ending || live !== null || silent)) {
      throw new ReplyError("A menu waits for a choice of the caller: MENU.say() does not go with .hangup(), .handoff(), .live(...), .endLive() or Say.silence(). "
        + "Read the menu in one turn, end the call or open the live talk in the turn of the choice.");
    }
    if (plays.length > LIMITS.plays) {
      throw new ReplyError(`A Say plays ${LIMITS.plays} files at most; this is the ${plays.length}th. Join them into one file, or play the next ones in the next turn.`);
    }
    /** What the voice says. Empty only when the turn plays files (`Say.play(url)`) or says nothing (`Say.silence()`). */
    this.sentence = silent ? "" : plays.length && typeof text === "string" && !text.trim() ? ""
      : spokenOf("What the voice says", text, LIMITS.sayLength);
    /** How the turn ends: "hangup", "handoff", or null when the call goes on. */
    this.ending = ending;
    this.#actions = Object.freeze(actions);
    this.#plays = Object.freeze(plays);
    /** null (nothing changes), `{ instructions, tools }` after `.live(...)`, or false after `.endLive()`. */
    this.direct = live;
    /** The `Menu` this sentence reads (`MENU.say()`), or null. */
    this.menu = menu;
    /** True for `Say.silence()`: the voice says nothing this turn, the caller goes on. */
    this.silent = silent;
    /** `Say.silence({ wait })`: the seconds the call waits for a written answer, or null. */
    this.wait = wait;
    /** True after `.withoutVoiceLine()`: the whole call runs without the voice model. */
    this.noVoiceLine = noVoiceLine;
    /** True after `.withoutSounds()`: no opening jingle and no waiting music in this call. */
    this.noSounds = noSounds;
    /**
     * null (the image of the call does not change), a `Show` after `.show(url)` (this image is shown in the video of the
     * call) or false after `.show(null)` (the image is taken away, the face of the assistant comes back).
     */
    this.shown = shown;
    /**
     * After `.listenTo(participant)`: the id of the person the bot listens to next, in the call of a group. "" after
     * `.listenToNobody()`. null: nothing changes.
     */
    this.listeningTo = listeningTo;
    Object.freeze(this);
  }

  // A copy that changes only what it is given: every other choice of this Say stays.
  #with(changes) {
    return new Say(this.sentence, BUILD, { ending: this.ending, actions: this.#actions, plays: this.#plays, live: this.direct, menu: this.menu, silent: this.silent, wait: this.wait,
      noVoiceLine: this.noVoiceLine, noSounds: this.noSounds, shown: this.shown, listeningTo: this.listeningTo, ...changes });
  }

  /**
   * Shows an image in the video of the call, in place of the face of the assistant; `null` takes it away.
   *
   *     bot.callShow();                                                // once: this bot shows images in its calls
   *
   *     bot.onCallSpeech((turn) => turn.canShow                        // a video call on Technas Chat
   *       ? new Say("Voici la question 3.").show("https://example.com/question-3.png")
   *       : new Say("Question 3 : quelle est la capitale du Togo ?"));
   *
   *     new Say("Regardez bien.").show(url, { seconds: 20 })           // the face comes back after 20 seconds
   *     new Say("Merci.").show(null)                                   // the face comes back now
   *     Say.show(url)                                                  // only the image: nothing is said this turn
   *
   * The image STAYS until another `.show(url)` replaces it, `.show(null)` takes it away, its `seconds` are over, or the
   * call ends. A new `.show` cancels the time of the one before; there is no pile: to bring an image back, show it again.
   * `url`: a public `https://` address (JPEG, PNG, WebP or GIF; what `ctx.media.put` returns works). Technas fetches it and
   * resizes it: the image appears a moment after the sentence starts, and an address it cannot read shows nothing, the
   * call goes on.
   *
   * In place of an address, a screen Technas draws for you (`import { … } from "technas/canvas"`): a `Canvas` of `Text`,
   * `Box`, `Circle`, `Image`, `Clock` and `Bar`, or a template, `ExamQuestion` and `ExamPanel`. A clock and a bar then
   * move by themselves, your code is not called again:
   *
   *     const question = new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?",
   *       choices: ["Lomé", "Accra", "Cotonou"], seconds: 20 });
   *     new Say("Question 3. Quelle est la capitale du Togo ?").show(question)
   *
   * Where `canShow` is false (an audio call, WhatsApp, a phone number), `.show(…)` is ignored, without an error. On every
   * answer of a call but `bot.onCallEnd`. Needs `bot.callShow()`.
   *
   * @param {string | Canvas | ExamQuestion | ExamPanel | null} url the https address of the image,
   *   a Canvas, an ExamQuestion or an ExamPanel of `technas/canvas`, or null to take the image away
   * @param {{ seconds?: number | null }} [options] `seconds`: a whole number from 1 to 600; left out, the image stays
   */
  show(url, options) {
    if (this.ending) throw new ReplyError(`Nothing comes after .${this.ending}(): it ends the turn. Put .show(...) before it.`);
    return this.#with({ shown: shownOf(url, options) });
  }

  /**
   * Only the image: nothing is said this turn (the same as `Say.silence().show(url)`). See `say.show`.
   *
   * @param {string | Canvas | ExamQuestion | ExamPanel | null} url the https address of the image,
   *   a Canvas, an ExamQuestion or an ExamPanel of `technas/canvas`, or null to take the image away
   * @param {{ seconds?: number | null }} [options]
   */
  static show(url, options) {
    return new Say("", BUILD, { silent: true, shown: shownOf(url, options) });
  }

  /**
   * Says nothing this turn: the caller is answering aloud, and the voice lets them speak. No AI is spent for the turn.
   *
   *     bot.onCallSpeech((turn, ctx) => {
   *       ctx.state.answer = `${ctx.state.answer ?? ""} ${turn.text}`;
   *       return Say.silence();                       // keep listening; # on the keypad ends the answer
   *     });
   *
   * `.text(...)` and the other written messages may follow it; `.play(...)`, `.hangup()`, `.handoff()` and `.live(...)` may not.
   *
   * `wait` (whole seconds, 1 to 900): in a call `.withoutVoiceLine()`, the call does not hang up for silence before then,
   * because the caller is WRITING the answer on WhatsApp: `Say.silence({ wait: 600 }).text("Écris ta réponse ici.")`. Each
   * message the caller sends restarts the usual silence rule; the next turn you return ends the wait. With the voice line,
   * `wait` changes nothing. Not in `bot.onCallStart`: a call starts with a greeting.
   *
   * @param {{ wait?: number | null }} [options]
   */
  static silence(options = {}) {
    if (!isPlain(options) || Object.keys(options).some((key) => key !== "wait")) {
      throw new ReplyError(`Say.silence() takes nothing, or { wait: seconds }, e.g. Say.silence({ wait: 600 }), received ${show(options)}.`);
    }
    const { wait = null } = options;
    if (wait !== null && (!Number.isInteger(wait) || wait < 1 || wait > LIMITS.wait)) {
      throw new ReplyError(`Say.silence({ wait }) waits a whole number of seconds, from 1 to ${LIMITS.wait}, e.g. Say.silence({ wait: 600 }), received ${show(wait)}.`);
    }
    return new Say("", BUILD, { silent: true, wait });
  }

  /**
   * In the call of a GROUP: after this sentence, listen to this person (`call.participants`, `turn.nextParticipant()`).
   *
   *     bot.onCallSpeech((turn) => new Say("Merci. À la personne suivante.").listenTo(turn.nextParticipant()));
   *
   * The bot hears one person at a time: the admin who invited it first, then whoever it listens to. The keys of everyone
   * always reach `bot.onCallKeys`. `null` changes nothing (nobody else is in the call), and so does a person who has
   * left. Outside the call of a group, and on every other channel, it is ignored.
   *
   * @param {Participant | null | undefined} participant
   */
  listenTo(participant) {
    if (participant === null || participant === undefined) return this;
    if (!(participant instanceof Participant)) {
      throw new ReplyError(`say.listenTo(participant): a Participant of this call (call.participants, turn.nextParticipant()), received ${show(participant)}.`);
    }
    return this.#with({ listeningTo: participant.id });
  }

  /**
   * In the call of a GROUP: after this sentence, listen to nobody. The keys of everyone still reach `bot.onCallKeys`: an
   * exam answered on the keypad, each person for themselves.
   *
   *     new Say("Question 1. Tapez 1, 2 ou 3.").listenToNobody()
   */
  listenToNobody(...rest) {
    if (rest.length) throw new ReplyError("say.listenToNobody() takes nothing. To listen to one person, say.listenTo(participant).");
    return this.#with({ listeningTo: "" });
  }

  /**
   * In `bot.onCallStart` only: runs this whole call WITHOUT the voice model.
   *
   *     bot.onCallStart(() => new Say("Bonjour, examen blanc d'anglais.").withoutVoiceLine());
   *
   * Every sentence of the bot is then read by speech synthesis (the same words, never rephrased), what the caller says
   * reaches `bot.onCallSpeech` through transcription only, and the keypad works as before. Nothing is said unless your code
   * returns it. For a test on the keypad, with files (`Say.play`) and answers spoken aloud.
   */
  withoutVoiceLine(...rest) {
    if (rest.length) throw new ReplyError("say.withoutVoiceLine() takes nothing.");
    return this.#with({ noVoiceLine: true, wait: null });
  }

  /**
   * In `bot.onCallStart` only: this whole call has NO opening jingle and NO waiting music.
   *
   *     bot.onCallStart(() => new Say("Bonjour, vous êtes bien à la boutique. Pour commander, faites le 1.").withoutSounds());
   *
   * Without it a short jingle plays when the call is picked up, then your greeting, and a soft music covers a turn of your
   * code that lasts. With it the call starts with your greeting, about 1.5 seconds sooner, and a slow turn is silent: say a
   * waiting sentence yourself. The sound that confirms a key (`new Keypad({ sound })`) is not changed by this.
   */
  withoutSounds(...rest) {
    if (rest.length) throw new ReplyError("say.withoutSounds() takes nothing.");
    return this.#with({ noSounds: true });
  }

  /**
   * Plays an audio file AS IT IS in the call, without the voice model: no AI is spent for it.
   *
   *     Say.play("https://…/q3.mp3")                          // only the file: no AI at all for this turn
   *     new Say("Question 3.").play("https://…/q3.mp3")      // the voice says the sentence, then the file
   *     Say.play(url, "Tapez 1, 2, 3 ou 4.")                  // the file, then a sentence said by the voice
   *
   * `https://` only, mp3, wav, flac or ogg; `LIMITS.playSeconds` seconds at most (cut beyond), `LIMITS.playBytes`
   * bytes at most (not played beyond: the call goes on). `LIMITS.plays` files per Say, in order. A key of the keypad
   * stops the file that plays. Unlike `.audio(...)`, nothing is sent on WhatsApp.
   *
   * @param {string} url the https address of the file
   * @param {string} [after] a short sentence the voice says once the file has played
   */
  static play(url, after) {
    return new Say("", BUILD, { plays: [playOf(url, after)] });
  }

  /** The same as `new Say(text)`. @param {string} text what the voice says, 1 to 600 characters */
  static text(text) {
    return new Say(text);
  }

  /**
   * What a call handler may return, as a Say: a Say, or a string (the same as `new Say(string)`).
   *
   * @param {unknown} value
   * @param {string} [where] named in the error
   */
  static from(value, where = "The handler") {
    if (value instanceof Say) return value;
    if (typeof value === "string") return new Say(value);
    if (value === undefined || value === null) {
      throw new ReplyError(`${where} returned ${show(value)}: a call is never silent. Return new Say("...") or a string, on every path (Say.silence() to let the caller go on).`);
    }
    throw new ReplyError(`${where} returned ${show(value)}: during a call, return a Say (new Say("...")) or a string.`
      + (value instanceof Reply ? " A Reply is for written messages: send one during the call with new Say(\"...\").text(\"...\")." : ""));
  }

  #add(action) {
    if (this.ending) {
      throw new ReplyError(`Nothing comes after .${this.ending}(): it ends the turn. Put .text(...), .link(...) and the files before it.`);
    }
    if (this.#actions.length >= LIMITS.callActions) {
      throw new ReplyError(`A call turn sends ${LIMITS.callActions} written messages at most (texts, links and files together): join two texts in one message.`);
    }
    return this.#with({ actions: [...this.#actions, Object.freeze(action)] });
  }

  #end(ending) {
    if (this.ending) throw new ReplyError(`This Say already ends with .${this.ending}(): a turn ends once.`);
    if (this.direct !== null) throw new ReplyError(`.live(...) and .endLive() keep the call going: not with .${ending}().`);
    return this.#with({ ending });
  }

  /**
   * After the sentence, plays an audio file AS IT IS, without the voice model (see `Say.play`).
   *
   * @param {string} url the https address of the file
   * @param {string} [after] a short sentence the voice says once the file has played
   */
  play(url, after) {
    if (this.ending) {
      throw new ReplyError(`Nothing comes after .${this.ending}(): it ends the turn. Put .play(...) before it.`);
    }
    return this.#with({ plays: [...this.#plays, playOf(url, after)] });
  }

  /**
   * From this turn on, the voice leads the call ON ITS OWN: a real-time conversation, no wait.
   *
   *     bot.onCallKeys((entry) => entry.keys === "3"
   *       ? new Say("C'est parti. What did you do today?").live(
   *           "You chat in English with a B1 learner about travel. Short sentences.", { tools: ["topics"] })
   *       : new Say("Merci.").endLive());
   *
   * The voice says the sentence, then answers the caller by itself, in about half a second: `bot.onCallSpeech` is
   * NOT called while it leads. `instructions` (`LIMITS.liveInstructions` characters at most) are added to the rules
   * of Technas, never in their place. `tools`: the names of the tools of the bot the voice may call to read your
   * data; leave it out for all of them. The keypad still reaches `bot.onCallKeys`: return `new Say("...").endLive()`
   * there to lead again. If the account cannot pay for the voice, the request is ignored and `bot.onCallSpeech` is
   * called as before. Not in `bot.onCallStart`.
   *
   * @param {string} instructions the role, the language and the subject of this part of the call
   * @param {{ tools?: string[] }} [options]
   *
   * `maxSeconds` (15 to 3600, from the start of the live part) is the longest it lasts: the voice then says `goodbye`
   * if you give one, and hangs up BY ITSELF, without asking your code. Another `.live(...)` or `.endLive()` cancels it.
   */
  live(instructions, options) {
    if (this.ending) throw new ReplyError(`Nothing comes after .${this.ending}(): .live(...) keeps the call going.`);
    return this.#with({ live: liveOf(instructions, options) });
  }

  /** After `.live(...)`: the voice says the sentence and your code leads the call again (`bot.onCallSpeech`). */
  endLive(...rest) {
    if (rest.length) throw new ReplyError("say.endLive() takes nothing.");
    if (this.ending) throw new ReplyError(`Nothing comes after .${this.ending}(): .endLive() keeps the call going.`);
    return this.#with({ live: false });
  }

  /** The files played as they are, in order: `{ url, after }`. */
  get plays() {
    return this.#plays;
  }

  /** Sends a written message to the caller during the call. @param {string} text 3,500 characters at most */
  text(text) {
    return this.#add({ kind: "text", text: textOf(ReplyError, "The text sent during a call", text, LIMITS.textLength) });
  }

  /**
   * Sends a link to the caller during the call, as a button. 2 links at most.
   *
   * @param {string} text what the person reads above the button
   * @param {{ button: string, url: string }} options the button (20 characters at most) and an https address
   */
  link(text, options) {
    const link = text instanceof Link ? text : new Link(text, options);
    if (this.links.length >= LIMITS.links) throw new ReplyError(`A call turn sends ${LIMITS.links} links at most: put the other address in a text.`);
    return this.#add({ kind: "link", text: link.text, button: link.button, url: link.url });
  }

  #file(kind, url, options = {}) {
    return this.#add(sentFile(kind, url, options));
  }

  /**
   * Sends an image to the caller during the call.
   *
   * @param {string} url the https address of the image
   * @param {{ caption?: string }} [options]
   */
  image(url, options) {
    return this.#file(MediaKind.IMAGE, url, options);
  }

  /**
   * Sends a document to the caller during the call.
   *
   * @param {string} url the https address of the file
   * @param {{ name?: string, caption?: string }} [options]
   */
  document(url, options) {
    return this.#file(MediaKind.DOCUMENT, url, options);
  }

  /** Sends a sound to the caller during the call. It has no caption. @param {string} url its https address */
  audio(url, ...rest) {
    return this.#file(MediaKind.AUDIO, url, rest.length ? rest[0] ?? null : {});
  }

  /**
   * Sends a video to the caller during the call.
   *
   * @param {string} url the https address of the video
   * @param {{ caption?: string }} [options]
   */
  video(url, options) {
    return this.#file(MediaKind.VIDEO, url, options);
  }

  /** The voice says the sentence, then hangs up. Ends the turn: nothing can follow. */
  hangup(...rest) {
    if (rest.length) throw new ReplyError("say.hangup() takes nothing: the voice says the sentence of the Say, then hangs up.");
    return this.#end("hangup");
  }

  /**
   * The voice says the sentence, the call ends, and what a written hand-off does happens (see `Reply.handoff`):
   * your team is told by e-mail at the address of `new Bot(name, { team: new Team({ email }) })` (without `team`,
   * the owner of the account is told), and the bot stops answering the WRITTEN messages of this person for `silence` (2 hours by default), or until your
   * team gives the conversation back (`technas handback <number>`). Voice calls are still answered meanwhile.
   * The call is not transferred to a phone. Ends the turn: nothing can follow.
   */
  handoff(...rest) {
    if (rest.length) {
      throw new ReplyError("say.handoff() takes nothing: the voice says the sentence of the Say, then the call ends and your team is told. "
        + "Write new Say(\"Je préviens l'équipe, on vous rappelle.\").handoff().");
    }
    return this.#end("handoff");
  }

  /** The written messages sent during the call, in order. Each has a `kind`: "text", "link", or a `MediaKind` for a file. */
  get actions() {
    return this.#actions;
  }

  /** The texts of the written messages sent during the call, in order (captions included). */
  get texts() {
    return this.#actions.flatMap((action) => (!isSent(action) ? [action.text] : action.caption === null ? [] : [action.caption]));
  }

  /** The files sent during the call, in order: `Attachment` objects (`.kind`, `.url`, `.caption`, `.name`). */
  get attachments() {
    return this.#actions.filter(isSent).map((action) => new Attachment(BUILD, action));
  }

  /** The links sent during the call. */
  get links() {
    return this.#actions.filter((action) => action.kind === "link").map(({ text, button, url }) => new Link(text, { button, url }));
  }

  /** True when the voice hangs up after the sentence. */
  get hangsUp() {
    return this.ending === "hangup";
  }

  /** True when the call ends and your team is told. */
  get handsOff() {
    return this.ending === "handoff";
  }

  /** The turn as Technas receives it. You never need to call it. */
  toWire() {
    return {
      dire: this.sentence,
      ...(this.silent ? { silence: true } : {}),
      ...(this.noVoiceLine ? { sans_ligne: true } : {}),
      ...(this.noSounds ? { sans_sons: true } : {}),
      ...(this.listeningTo === null ? {} : { ecouter: this.listeningTo }),
      ...(this.wait === null ? {} : { attente_s: this.wait }),
      ...(this.menu ? { menu: this.menu.toWire() } : {}),
      ...(this.ending ? { fin: this.ending === "hangup" ? "raccrocher" : "humain" } : {}),
      ...(this.#actions.length ? { actions: this.#actions.map((action) => (action.kind === "text" ? { type: "texte", texte: action.text }
        : isSent(action) ? fileWire(action) : { type: "lien", texte: action.text, bouton: action.button, url: action.url })) } : {}),
      ...(this.#plays.length ? { jouer: this.#plays.map(({ url, after }) => (after ? { url, apres: after } : { url })) } : {}),
      ...(this.shown === null ? {} : { montrer: this.shown === false ? false : this.shown.toWire() }),
      ...(this.direct === false ? { direct: false }
        : this.direct ? { direct: { consignes: this.direct.instructions, ...(this.direct.tools ? { outils: [...this.direct.tools] } : {}),
          ...(this.direct.maxSeconds === null ? {} : { max_s: this.direct.maxSeconds }), ...(this.direct.goodbye === null ? {} : { fin_dite: this.direct.goodbye }) } } : {}),
    };
  }
}

// ---- The menu of a call ---------------------------------------------------------------------------

const MENU_KEYS = Object.freeze([..."0123456789*"]);
// How the star is said in a sentence.
const STAR = Object.freeze({ fr: "étoile", en: "star", de: "Sterntaste", es: "asterisco" });
const MENU_PHRASES = Object.freeze(["option", "announce", "wait", "unknown", "repeat", "goodbye", "back", "backTitle", "sayOption"]);
const squeezed = (text) => text.split(/\s+/).filter(Boolean).join(" ");

/**
 * The sentences the voice says around a `Menu`. `{label}` and `{key}` are replaced. A sentence left out keeps the ready
 * one of the language (French, English, German, Spanish).
 *
 *     new MenuPhrases({ option: "Pour {label}, tape {key}.", unknown: "Je n'ai pas compris ton choix." })
 */
export class MenuPhrases {
  /** @param {{ option?: string, announce?: string, wait?: string, unknown?: string, repeat?: string, goodbye?: string, back?: string, backTitle?: string, sayOption?: string }} [given] */
  constructor(given = {}) {
    if (!isPlain(given)) throw new ReplyError(`new MenuPhrases({ option: "Pour {label}, tape {key}." }) takes an object, received ${show(given)}.`);
    const unknown = Object.keys(given).find((name) => !MENU_PHRASES.includes(name));
    if (unknown) throw new ReplyError(`MenuPhrases does not know \`${unknown}\`: it takes ${MENU_PHRASES.join(", ")}.`);
    for (const name of MENU_PHRASES) {
      if (given[name] !== undefined && given[name] !== null) textOf(ReplyError, `MenuPhrases({ ${name} })`, given[name], LIMITS.menuPhrase);
      /** `option`: how one choice is read (`sayOption`: with `Menu({ sayLabels: true })`). `announce`: said at once when a choice is made. `wait`: when your code is still working. */
      this[name] = given[name] ?? null;
    }
    for (const [name, needed] of [["option", ["{label}", "{key}"]], ["sayOption", ["{label}", "{key}"]], ["announce", ["{label}"]], ["repeat", ["{key}"]]]) {
      if (this[name] !== null && !needed.every((mark) => this[name].includes(mark))) {
        throw new ReplyError(`MenuPhrases({ ${name} }) says the choice: write ${needed.join(" and ")} in it, e.g. "Pour {label}, tape {key}."`);
      }
    }
    Object.freeze(this);
  }
}

const phrases = (option, announce, wait, unknown, repeat, goodbye, back, backTitle, sayOption) =>
  new MenuPhrases({ option, announce, wait, unknown, repeat, goodbye, back, backTitle, sayOption });
/** @internal The ready sentences, by language. */
export const READY_PHRASES = Object.freeze({
  fr: phrases("Pour {label}, faites le {key}.", "Choix {key} : {label}.", "Un instant.", "Je n'ai pas compris votre choix.",
    "Pour réécouter, faites le {key}.", "Je n'ai pas eu de réponse. À bientôt.", "le menu précédent", "Menu précédent",
    "Dites « {label} », ou faites le {key}."),
  en: phrases("For {label}, press {key}.", "Choice {key}: {label}.", "One moment.", "I did not get your choice.",
    "To hear this again, press {key}.", "I did not get an answer. Goodbye.", "the previous menu", "Previous menu",
    "Say \"{label}\", or press {key}."),
  de: phrases("Für {label} drücken Sie die {key}.", "Auswahl {key}: {label}.", "Einen Moment.", "Ich habe Ihre Auswahl nicht verstanden.",
    "Zum Wiederholen drücken Sie die {key}.", "Ich habe keine Antwort erhalten. Auf Wiederhören.", "das vorherige Menü", "Vorheriges Menü",
    "Sagen Sie „{label}“ oder drücken Sie die {key}."),
  es: phrases("Para {label}, pulse {key}.", "Opción {key}: {label}.", "Un momento.", "No he entendido su opción.",
    "Para volver a escuchar, pulse {key}.", "No he recibido respuesta. Hasta pronto.", "el menú anterior", "Menú anterior",
    "Diga «{label}» o pulse {key}."),
});

function menuKey(key, what) {
  const plain = typeof key === "number" ? String(key) : key;
  if (!MENU_KEYS.includes(plain)) {
    throw new ReplyError(`${what}: one key of the keypad among 0-9 and *, e.g. "3", received ${show(key)}. The # ends an entry: it is never a choice.`);
  }
  return plain;
}

/** One choice of a `Menu`: `new MenuChoice("3", "la conversation en direct", { words: ["conversation"] })`. */
export class MenuChoice {
  /**
   * @param {string} key one of 0-9 and *
   * @param {string} label what the choice is called, read in the menu and announced
   * @param {{ words?: string[] }} [options] more words the caller may SAY for it (its number and its label are always heard)
   */
  constructor(key, label, { words = [] } = {}) {
    this.key = menuKey(key, "MenuChoice(key)");
    this.label = squeezed(textOf(ReplyError, "The label of a MenuChoice", label, LIMITS.menuLabel) ?? label);
    if (!Array.isArray(words)) throw new ReplyError(`new MenuChoice("${this.key}", ..., { words }) is a list: { words: [${show(words)}] }.`);
    if (words.length > LIMITS.menuWords) {
      throw new ReplyError(`A MenuChoice takes ${LIMITS.menuWords} words at most; this one has ${words.length}. Keep the ones a caller really says.`);
    }
    for (const word of words) {
      textOf(ReplyError, "A word of a MenuChoice", word, LIMITS.menuWord);
      if (!/[\p{L}\p{N}]/u.test(word)) throw new ReplyError(`MenuChoice({ words }): ${show(word)} has no letter and no digit, nobody can say it.`);
    }
    this.words = Object.freeze(words.map(squeezed));
    Object.freeze(this);
  }

  /** What the caller may say for this choice, besides its number: the label, then the words. */
  heard() {
    return [...new Set([...(this.label.length <= LIMITS.menuWord ? [this.label] : []), ...this.words])];
  }
}

const MENU_OPTIONS = ["repeat", "language", "phrases", "voice", "audio", "secondListen", "silence", "default", "goodbye", "maxReadings", "sayLabels"];

/**
 * The menu of a call: choices the caller picks with ONE key, or by SAYING the choice.
 *
 *     const MENU = new Menu("Bienvenue.", [new MenuChoice("1", "le test"), new MenuChoice("2", "la révision")], { repeat: "9", silence: 20 });
 *     bot.onCallStart(() => MENU.say());                          // « … Pour le test, faites le 1. … »
 *     bot.onCallKeys((entry) => MENU.choice(entry).key === "1" ? new Say("C'est parti.") : MENU.say());
 *
 * While this menu is the last thing your bot said, Technas stops the reading as soon as a choice arrives, announces the
 * choice at once, says a waiting sentence if your code is still working, and reads the menu again on a key that is no
 * choice, without calling your code. The menu ends with the next thing your bot says: return `MENU.say()` to stay in it.
 *
 * When nobody answers, counted from the END of the last reading: `silence: 20` says `goodbye` and hangs up;
 * `silence: 4, default: "1"` makes the choice 1 (`entry.silent` is true); `maxReadings: 3` caps the readings.
 *
 * `sayLabels: true`: the menu invites the caller to SAY the name of a choice (« Dites « la révision », ou faites le 2. »).
 * On the phone a short word such as "un" is often misheard, a name rarely is. The keys and the numbers are accepted as
 * before. Put in `words` the short ways to say it: `{ words: ["réviser"] }`. Off by default.
 *
 * Menus with sub-menus, declared once for calls and for writing: `MenuTree`, in `technas/menus`.
 */
export class Menu {
  /**
   * @param {string} intro the sentence said before the choices ("" for none)
   * @param {MenuChoice[]} choices 1 to 12
   * @param {{ repeat?: string | null, language?: string, phrases?: MenuPhrases | null, voice?: boolean, audio?: string | null, secondListen?: boolean,
   *   silence?: number | null, default?: string | null, goodbye?: string | null, maxReadings?: number | null, sayLabels?: boolean }} [options]
   */
  constructor(intro, choices, options = {}) {
    if (typeof intro !== "string") throw new ReplyError(`new Menu(intro, choices): the intro is the sentence said before the choices, received ${show(intro)}.`);
    if (!Array.isArray(choices) || choices.some((choice) => !(choice instanceof MenuChoice))) {
      throw new ReplyError("The choices of a Menu are a list of MenuChoice: new Menu(\"Bienvenue.\", [new MenuChoice(\"1\", \"le test\")]).");
    }
    if (!isPlain(options)) throw new ReplyError(`The options of a Menu are an object, e.g. { repeat: "9" }, received ${show(options)}.`);
    const stranger = Object.keys(options).find((name) => !MENU_OPTIONS.includes(name));
    if (stranger) throw new ReplyError(`Menu does not know \`${stranger}\`: it takes ${MENU_OPTIONS.join(", ")}.`);
    if (choices.length < 1 || choices.length > LIMITS.menuChoices) throw new ReplyError(`A Menu has 1 to ${LIMITS.menuChoices} choices; this one has ${choices.length}.`);
    const { language = Language.FR, phrases: given = null, voice = true, audio = null, secondListen = false, silence = null, goodbye = null, maxReadings = null, sayLabels = false } = options;
    const keys = choices.map((choice) => choice.key);
    const twice = keys.find((key, i) => keys.indexOf(key) !== i);
    if (twice !== undefined) throw new ReplyError(`Two choices of this Menu have the key "${twice}": one key, one choice.`);
    const repeat = options.repeat === undefined || options.repeat === null ? null : menuKey(options.repeat, "Menu({ repeat })");
    if (keys.includes(repeat)) throw new ReplyError(`Menu({ repeat: "${repeat}" }) is already the key of a choice: take a free key, e.g. "9" or "*".`);
    if (typeof language !== "string" || language.length < 2 || language.length > 8) throw new ReplyError("Menu({ language }) is a Language, e.g. Language.FR.");
    if (given !== null && !(given instanceof MenuPhrases)) throw new ReplyError("Menu({ phrases }) is a MenuPhrases: new MenuPhrases({ option: \"Pour {label}, tape {key}.\" }).");
    if (typeof voice !== "boolean" || typeof secondListen !== "boolean") throw new ReplyError("Menu({ voice, secondListen }) are true or false.");
    if (typeof sayLabels !== "boolean") throw new ReplyError("Menu({ sayLabels }) is true (the menu invites the caller to say the name of a choice) or false.");
    if (sayLabels && !voice) throw new ReplyError("Menu({ sayLabels: true }) invites the caller to SAY a choice: leave voice: false out.");
    if (silence !== null && !(Number.isInteger(silence) && silence >= LIMITS.menuSilenceMin && silence <= LIMITS.menuSilenceMax)) {
      throw new ReplyError(`Menu({ silence }) is a whole number of seconds without an answer, ${LIMITS.menuSilenceMin} to ${LIMITS.menuSilenceMax}, received ${show(silence)}.`);
    }
    const chosen = options.default === undefined || options.default === null ? null : menuKey(options.default, "Menu({ default })");
    if (chosen !== null && !keys.includes(chosen)) throw new ReplyError(`Menu({ default: "${chosen}" }) is the key of one of its choices: ${keys.join(", ")}.`);
    if (chosen !== null && silence === null) throw new ReplyError(`Menu({ default }) is the choice made when nobody answers: say after how long, e.g. { silence: 4, default: "${chosen}" }.`);
    if (maxReadings !== null && !(Number.isInteger(maxReadings) && maxReadings >= 1 && maxReadings <= LIMITS.menuReadings)) {
      throw new ReplyError(`Menu({ maxReadings }) is a whole number of readings, 1 to ${LIMITS.menuReadings}, received ${show(maxReadings)}.`);
    }
    if (goodbye !== null) textOf(ReplyError, "Menu({ goodbye })", goodbye, LIMITS.menuPhrase);
    const ready = READY_PHRASES[language.slice(0, 2).toLowerCase()] ?? null;
    const leaves = maxReadings !== null || (silence !== null && chosen === null);
    const needed = [sayLabels ? "sayOption" : "option", "announce", "wait", "unknown", ...(repeat === null ? [] : ["repeat"]), ...(leaves && goodbye === null ? ["goodbye"] : [])];
    const missing = needed.filter((name) => !ready && !given?.[name]);
    if (missing.length) {
      throw new ReplyError(`Menu({ language: "${language}" }): the ready sentences exist in fr, en, de and es. For this language, write them: `
        + `{ phrases: new MenuPhrases({ ${missing.map((name) => `${name}: "…"`).join(", ")} }) }.`);
    }
    this.intro = squeezed(intro);
    this.choices = Object.freeze([...choices]);
    this.repeat = repeat;
    this.language = language;
    this.phrases = new MenuPhrases(Object.fromEntries(MENU_PHRASES.map((name) => [name, given?.[name] ?? ready?.[name] ?? null])));
    this.voice = voice;
    this.secondListen = secondListen;
    this.sayLabels = sayLabels;
    this.silence = silence;
    this.default = chosen;
    this.maxReadings = maxReadings;
    /** Said before the call ends for want of an answer. null: this menu never ends the call. */
    this.goodbye = silence === null && maxReadings === null ? null : goodbye === null ? this.phrases.goodbye : squeezed(goodbye);
    if (audio !== null) playOf(audio);
    this.audio = audio;
    Object.freeze(this);
    for (const choice of this.choices) textOf(ReplyError, `The announcement of the choice ${choice.key}`, this.announcement(choice), LIMITS.menuPhrase);
  }

  #fill(phrase, key, label = "") {
    const code = this.language.slice(0, 2).toLowerCase();
    const said = key === "*" && code === "fr" ? phrase.replaceAll("le {key}", "l'{key}") : phrase;      // « l'étoile », never « le étoile »
    return said.replaceAll("{label}", () => label).replaceAll("{key}", () => (key === "*" ? STAR[code] ?? "*" : key));
  }

  /** What the voice says at once when this choice is made: « Choix 3 : la conversation en direct. » */
  announcement(choice) {
    return this.#fill(this.phrases.announce, choice.key, choice.label);
  }

  /** The menu as the voice reads it: the intro, each choice, then the key that reads it again. */
  get sentence() {
    const option = this.sayLabels ? this.phrases.sayOption : this.phrases.option;
    return [this.intro, ...this.choices.map((choice) => this.#fill(option, choice.key, choice.label)),
      ...(this.repeat === null ? [] : [this.#fill(this.phrases.repeat, this.repeat)])].filter(Boolean).join(" ");
  }

  /** The Say that reads this menu, and carries it. @param {string} [before] a sentence said first */
  say(before = "") {
    if (typeof before !== "string") throw new ReplyError(`MENU.say(before) is a sentence said before the menu, received ${show(before)}.`);
    const first = squeezed(before);
    return this.audio !== null ? new Say(first, BUILD, { plays: [playOf(this.audio)], menu: this })
      : new Say([first, this.sentence].filter(Boolean).join(" "), BUILD, { menu: this });
  }

  /** The choice made in `bot.onCallKeys`, pressed or said, or null when the entry is not ONE key of this menu. */
  choice(entry) {
    const keys = entry instanceof CallKeys ? entry.keys : entry;
    return this.choices.find((choice) => choice.key === keys) ?? null;
  }

  /** The menu as Technas receives it. You never need to call it. */
  toWire() {
    return {
      choix: this.choices.map((choice) => ({ touche: choice.key, annonce: this.announcement(choice), ...(choice.heard().length ? { mots: choice.heard() } : {}) })),
      attente: this.phrases.wait, inconnu: this.phrases.unknown, langue: this.language.slice(0, 2).toLowerCase(),
      ...(this.repeat === null ? {} : { relire: this.repeat }),
      ...(this.voice ? {} : { voix: false }),
      ...(this.secondListen ? { seconde_ecoute: true } : {}),
      ...(this.silence === null ? {} : { silence_s: this.silence }),
      ...(this.default === null ? {} : { defaut: this.default }),
      ...(this.maxReadings === null ? {} : { lectures_max: this.maxReadings }),
      ...(this.goodbye === null ? {} : { au_revoir: this.goodbye }),
    };
  }
}

// ---- Around the Technas AI: the tool call you guard, the answer you read again ------------------

const frozen = (value) => {
  if (value !== null && typeof value === "object") {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
};

function plainData(Failure, what, value) {
  if (!isPlain(value)) throw new Failure(`${what} are an object, e.g. { montant: 50 }, received ${show(value)}.`);
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    throw new Failure(`${what} hold something that is not plain data: keep texts, numbers, booleans, lists and objects.`);
  }
}

/** What `bot.onToolCall` decides. Build it with `call.allow()`, `call.deny("...")` or `call.replace({ ... })`. */
export class Decision {
  /** @internal */
  constructor(token, decision, reason = null, args = null) {
    if (token !== BUILD) throw new ToolError("A decision is built with call.allow(), call.deny(\"...\") or call.replace({ ... }).");
    /** "allow", "deny" or "replace". */
    this.decision = decision;
    /** With "deny": what the AI is told. Null otherwise. */
    this.reason = reason;
    /** With "replace": the arguments the tool is called with. Null otherwise. */
    this.arguments = args === null ? null : frozen(args);
    Object.freeze(this);
  }

  /** The decision as Technas receives it. You never need to call it. */
  toWire() {
    if (this.decision === "deny") return { decision: "refuser", raison: this.reason };
    if (this.decision === "replace") return { decision: "modifier", arguments: this.arguments };
    return { decision: "permettre" };
  }
}

/** The Technas AI is about to call a tool. Read only. `bot.onToolCall` receives one, and decides. */
export class ToolCall {
  /** @param {{ tool?: string, arguments?: Record<string, unknown>, text?: string, sender?: string }} [fields] */
  constructor({ tool = "", arguments: args = {}, text = "", sender = "" } = {}) {
    /** The tool: the name of your own tool ("etat_commande"), or the full name of a tool of a Technas connector ("agenda__creer"). */
    this.tool = String(tool ?? "");
    /** The arguments the AI chose. Read only: change them with `replace`. */
    this.arguments = frozen(isPlain(args) ? JSON.parse(JSON.stringify(args)) : {});
    /** What the person asked. */
    this.text = String(text ?? "");
    /** The person's number, digits only. */
    this.sender = String(sender ?? "");
    Object.freeze(this);
  }

  /** The tool is called as the AI asked. Returning nothing from the handler means the same. */
  allow() {
    return new Decision(BUILD, "allow");
  }

  /**
   * The tool is NOT called. The AI reads this reason and answers the person with it in mind.
   *
   * @param {string} reason 300 characters at most
   */
  deny(reason) {
    if (typeof reason !== "string" || !reason.trim()) {
      throw new ToolError(`call.deny takes the reason the AI reads, e.g. call.deny("Un remboursement de plus de 100 est fait par une personne."), received ${show(reason)}.`);
    }
    if (reason.length > LIMITS.denyLength) {
      throw new ToolError(`The reason of call.deny has ${reason.length} characters, ${LIMITS.denyLength} at most: say it in one sentence.`);
    }
    return new Decision(BUILD, "deny", reason);
  }

  /**
   * The tool is called with other arguments: the ones you give replace those of the same name, the
   * others stay as the AI chose them. `call.replace({ montant: 50 })`.
   *
   * @param {Record<string, unknown>} args
   */
  replace(args) {
    return new Decision(BUILD, "replace", null, { ...this.arguments, ...plainData(ToolError, "The arguments of call.replace", args) });
  }
}

/** What the Technas AI is about to answer. Read only. `bot.afterReply` receives one. */
export class AiReply {
  /** @param {{ text?: string, question?: string, tools?: string[], sender?: string }} [fields] */
  constructor({ text = "", question = "", tools = [], sender = "" } = {}) {
    /** The answer of the AI. */
    this.text = String(text ?? "");
    /** What the person asked. */
    this.question = String(question ?? "");
    /** The tools the AI called to answer, in order. */
    this.tools = Object.freeze((Array.isArray(tools) ? tools : []).map(String));
    /** The person's number, digits only. */
    this.sender = String(sender ?? "");
    Object.freeze(this);
  }
}

// ---- Tool parameters: t.string(), t.integer()… ---------------------------------------------------

const KINDS = {
  string: { accepts: (v) => typeof v === "string", read: (v) => (typeof v === "number" || typeof v === "boolean" ? String(v) : v) },
  number: { accepts: (v) => typeof v === "number" && Number.isFinite(v), read: (v) => (typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : v) },
  integer: { accepts: (v) => Number.isInteger(v), read: (v) => (typeof v === "string" && /^\s*-?\d+\s*$/.test(v) ? Number(v) : v) },
  boolean: { accepts: (v) => typeof v === "boolean", read: (v) => (v === "true" ? true : v === "false" ? false : v) },
};

/** One parameter of a tool. Build it with `t.string(...)`, `t.integer(...)`…, never with `new`. */
export class Param {
  #kind;
  #description;
  #values;
  #required;
  #default;

  /** @internal */
  constructor(token, kind, description, values, required = true, fallback = undefined) {
    if (token !== BUILD) throw new ToolError("A parameter is built with t.string(), t.number(), t.integer(), t.boolean() or t.enum([...]).");
    if (description !== undefined && typeof description !== "string") {
      throw new ToolError(`The description of a parameter is a string, e.g. t.${kind}("Le numéro de la commande"), received ${show(description)}.`);
    }
    this.#kind = kind;
    this.#description = description;
    this.#values = values;
    this.#required = required;
    this.#default = fallback;
    Object.freeze(this);
  }

  /** The AI may leave this parameter out: your handler then receives `undefined`. */
  optional() {
    return new Param(BUILD, this.#kind, this.#description, this.#values, false, this.#default);
  }

  /** The AI may leave this parameter out: your handler then receives this value. */
  default(value) {
    if (!this.#fits(value)) throw new ToolError(`The default ${show(value)} is not ${this.#expected()}.`);
    return new Param(BUILD, this.#kind, this.#description, this.#values, false, value);
  }

  /** False after `.optional()` or `.default(...)`. */
  get required() {
    return this.#required;
  }

  /** What the AI reads to fill the parameter. */
  get description() {
    return this.#description;
  }

  #fits(value) {
    return KINDS[this.#kind].accepts(value) && (!this.#values || this.#values.includes(value));
  }

  #expected() {
    return this.#values ? `one of ${this.#values.map((v) => JSON.stringify(v)).join(", ")}` : `${/^i/.test(this.#kind) ? "an" : "a"} ${this.#kind}`;
  }

  /**
   * The value your handler receives for what the AI sent. A number sent as "3" is read as 3.
   * Throws ToolError when it is missing or of the wrong type.
   *
   * @internal
   */
  read(name, value) {
    if (value === undefined || value === null) {
      if (this.#required) throw new ToolError(`\`${name}\` is required (${this.#expected()}).`);
      return this.#default;
    }
    const read = KINDS[this.#kind].read(value);
    if (!this.#fits(read)) throw new ToolError(`\`${name}\` is ${this.#expected()}, received ${show(value)}.`);
    return read;
  }

  /** The parameter as JSON Schema. */
  toSchema() {
    return {
      type: this.#kind,
      ...(this.#description ? { description: this.#description } : {}),
      ...(this.#values ? { enum: [...this.#values] } : {}),
      ...(this.#default !== undefined ? { default: this.#default } : {}),
    };
  }
}

/**
 * The parameters of a tool, typed: `{ numero: t.string("Le numéro"), detail: t.enum(["court", "complet"]).optional() }`.
 * The description is what the AI reads to fill the parameter.
 */
export const t = Object.freeze({
  /** A text. */
  string: (description) => new Param(BUILD, "string", description),
  /** A number, whole or not. */
  number: (description) => new Param(BUILD, "number", description),
  /** A whole number. */
  integer: (description) => new Param(BUILD, "integer", description),
  /** true or false. */
  boolean: (description) => new Param(BUILD, "boolean", description),
  /** One text among these. */
  enum: (values, description) => {
    if (!Array.isArray(values) || !values.length || values.some((v) => typeof v !== "string" || !v) || new Set(values).size !== values.length) {
      throw new ToolError(`t.enum takes a list of different texts, e.g. t.enum(["court", "complet"], "Le niveau de détail"), received ${show(values)}.`);
    }
    return new Param(BUILD, "string", description, Object.freeze([...values]));
  },
});

// ---- The bot -------------------------------------------------------------------------------------

// The pages where people pay. The same list as Technas and technas-python: a link to one never leaves on Telegram.
const PAYMENT_PAGES = ["pay-api\\.technas\\.fr/checkout", "pay\\.technas\\.fr", "checkout\\.stripe\\.com", "buy\\.stripe\\.com",
  "(?:[a-z0-9-]+\\.)*saspay\\.me", "(?:www\\.)?paypal\\.me"];
const PAYMENT_LINK = new RegExp(`(?<![\\w.-])(?:${PAYMENT_PAGES.join("|")})(?![\\w-])`, "i");

/** A test refuses the reply Technas would have to mask: the developer learns it before anyone writes. */
function noPaymentOnTelegram(channel, wire) {
  if (channel === Channel.TELEGRAM && PAYMENT_LINK.test(JSON.stringify((wire?.actions ?? []).filter((action) => action.type !== "paiement")))) {
    throw new ReplyError("This reply has a payment link, and Telegram only allows its own Stars for digital goods: it closes a bot that "
      + "takes another payment. Technas hides the link there, and the bot can no longer join Telegram with this version. When "
      + "message.channel is Channel.TELEGRAM, declare what you sell with bot.sell([new Product(…)]) and ask with ctx.sales.request(…): "
      + "Technas then sends an invoice in Stars, or the page of an object.");
  }
}

/** What `bot.testMessage` gives back: the reply, and the memory of the conversation after it. */
export class MessageResult {
  /**
   * @param {Reply} reply
   * @param {Record<string, unknown>} state
   * @param {Later[]} [later]
   * @param {Callback[]} [callbacks]
   * @param {{ keys: string[], all: boolean }} [cancel]
   */
  #fallbacks;

  constructor(reply, state, later = [], callbacks = [], cancel = { keys: [], all: false }, profile = {}, wire = null, channel = Channel.WHATSAPP, fallbacks = [], updates = []) {
    /** What the bot answered. In a group: `reply.private` goes to the person who wrote, `reply.group` is what the group reads. */
    this.reply = reply;
    /** The messages the handler replaced with `ctx.update(handle, reply)`, in order: `Update` objects (`.handle`, `.reply`). */
    this.updates = Object.freeze([...updates]);
    /** The exact answer sent to Technas. */
    this.wire = wire ?? reply.toWire();
    /** The channel the message was played on: `Channel.WHATSAPP` unless `testMessage(…, { channel })` says otherwise. */
    this.channel = String(channel ?? Channel.WHATSAPP);
    this.#fallbacks = Object.freeze([...fallbacks]);
    /** How many WhatsApp bubbles this answer makes, as Technas sends them (each one is billed by Meta). */
    this.bubblesSent = bubblesSent(this.wire);
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** The keys the handler cancelled with `ctx.cancel(key)`. */
    this.cancelled = Object.freeze([...cancel.keys]);
    /** True when the handler cancelled everything with `ctx.cancel()`. */
    this.cancelledAll = cancel.all;
    /** The memory after the handler: give it to the next `testMessage` to play the next turn. */
    this.state = state;
    /** The reminders the handler asked with `ctx.later`, in order: play one with `bot.testDue(later.data)`. */
    this.later = Object.freeze([...later]);
    /** The return addresses the handler asked with `ctx.callback`: play one with `bot.testCallback(body, { data: callback.data })`. */
    this.callbacks = Object.freeze([...callbacks]);
    Object.freeze(this);
  }

  /**
   * What Technas replaces to send this answer on `channel`, one sentence each: a list that becomes quick replies, a
   * caption that becomes a message… Empty when it leaves as written, and always on WhatsApp.
   *
   *   const turn = await bot.testMessage("menu", { channel: Channel.INSTAGRAM });
   *   assert.deepEqual(turn.fallbacks, []);
   *
   * @returns {readonly string[]}
   */
  get fallbacks() {
    return this.#fallbacks;
  }
}

/** What `bot.testDue` gives back: one reminder, played as Technas would play it. */
export class DueResult {
  /**
   * @param {Reply | null} reply
   * @param {boolean} canReply
   * @param {Record<string, unknown>} state
   * @param {Later[]} later
   * @param {Callback[]} [callbacks]
   */
  constructor(reply, canReply, state, later, callbacks = [], say = null, cancel = { keys: [], all: false }, profile = {}) {
    /** What is written to the person, or null. During the call: the links, files and choices sent by message while the voice speaks. */
    this.reply = reply;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** The keys the handler cancelled with `ctx.cancel(key)`. */
    this.cancelled = Object.freeze([...cancel.keys]);
    /** True when the handler cancelled everything with `ctx.cancel()`. */
    this.cancelledAll = cancel.all;
    /** What the voice says (`.sentence`, `.handsOff`, `.hangsUp`), when the reminder is played during the call (`channel: Channel.CALL`), else null. */
    this.say = say;
    /** True when the person would receive it: a reply (or a sentence said on the call), and `due.canReply`. */
    this.sent = (reply !== null || say !== null) && canReply;
    /** The memory after the reminder: kept even when nothing is sent. */
    this.state = state;
    /** The reminders asked again with `ctx.later`: play the next one with `bot.testDue(…, { attempt: 2, key: later.key })`. */
    this.later = Object.freeze([...later]);
    /** The return addresses asked with `ctx.callback`. */
    this.callbacks = Object.freeze([...callbacks]);
    Object.freeze(this);
  }
}

/** What `bot.testCallback` gives back: one return address called (or expired), played as Technas would. */
export class CallbackTurn {
  /**
   * @param {Reply | null} reply
   * @param {boolean} canReply
   * @param {Record<string, unknown>} state
   * @param {Later[]} later
   * @param {Callback[]} callbacks
   */
  constructor(reply, canReply, state, later, callbacks, say = null, cancel = { keys: [], all: false }, profile = {}) {
    /** What is written to the person, or null. During the call: the links, files and choices sent by message while the voice speaks. */
    this.reply = reply;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** The keys the handler cancelled with `ctx.cancel(key)`. */
    this.cancelled = Object.freeze([...cancel.keys]);
    /** True when the handler cancelled everything with `ctx.cancel()`. */
    this.cancelledAll = cancel.all;
    /** What the voice says (`.sentence`, `.handsOff`, `.hangsUp`), when the address is played during the call (`channel: Channel.CALL`), else null. */
    this.say = say;
    /** True when the person would receive it: a reply (or a sentence said on the call), and `result.canReply`. */
    this.sent = (reply !== null || say !== null) && canReply;
    /** The memory afterwards: kept even when nothing is sent. */
    this.state = state;
    /** The reminders asked with `ctx.later`. */
    this.later = Object.freeze([...later]);
    /** The return addresses asked again with `ctx.callback`. */
    this.callbacks = Object.freeze([...callbacks]);
    Object.freeze(this);
  }
}

/** What `bot.testChannelConnected` gives back: one account just connected, played as Technas would play it. */
export class ChannelConnectedResult {
  /**
   * @param {ChannelConnected} connected
   * @param {Record<string, unknown>} state
   * @param {string[]} logs
   * @param {Record<string, unknown>} wire
   */
  constructor(connected, state, logs, wire) {
    /** What the handler received. */
    this.connected = connected;
    /** What the handler kept in `ctx.state`. */
    this.state = state;
    /** What the handler logged with `ctx.log`, one line per call. */
    this.logs = Object.freeze([...logs]);
    /** The exact answer sent to Technas: `{}`, or `{ etat: … }`. Nothing is ever sent to anyone. */
    this.wire = wire;
    Object.freeze(this);
  }
}

/** What `bot.testStatus` gives back: one status of a tracked message, played as Technas would play it. */
export class StatusResult {
  /**
   * @param {Status} status
   * @param {Record<string, unknown>} state
   * @param {string[]} logs
   * @param {Record<string, unknown>} wire
   */
  constructor(status, state, logs, wire, profile = {}) {
    /** What the handler received. */
    this.status = status;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** The memory of the conversation after it (`bot.onStatus` keeps what it learns there). */
    this.state = state;
    /** What the handler logged with `ctx.log`, one line per call. */
    this.logs = Object.freeze([...logs]);
    /** The exact answer sent to Technas: `{}`, or `{ etat: … }`, with `profil` when the handler changed the profile. Nothing is ever sent to the person. */
    this.wire = wire;
    Object.freeze(this);
  }
}

/** What `bot.testLimit` and `bot.testCallLimit` give back: a message or a call past a limit, played as Technas would play it. */
export class LimitTurn {
  constructor(reply, sent, state, logs, wire, granted, profile = {}) {
    /** What the person gets, or null (the handler returned nothing). */
    this.reply = reply;
    /** True when something is sent. */
    this.sent = sent;
    /** The memory of the conversation after it: give it to the next test as `{ state }`. */
    this.state = state;
    /** What the handler logged with `ctx.log`, one line per call. */
    this.logs = Object.freeze([...logs]);
    /** The exact answer sent to Technas. */
    this.wire = wire;
    /** What `ctx.limits.grant`, `revoke` and `revokeCalls` asked, as Technas receives it. */
    this.granted = granted;
    /** What the bot keeps of this person after it (`ctx.profile`): give it to the next test as `{ profile }`. */
    this.profile = profile;
    Object.freeze(this);
  }
}

/** What `bot.testLimitNear` gives back: one alert before a limit of calls, played as Technas would play it. Nothing is sent to anyone. */
export class LimitNearTurn {
  constructor(state, logs, wire, granted, profile = {}) {
    /** The memory of the conversation after it. */
    this.state = state;
    /** What the handler logged with `ctx.log`, one line per call. */
    this.logs = Object.freeze([...logs]);
    /** The exact answer sent to Technas. */
    this.wire = wire;
    /** What `ctx.limits.grant` asked, as Technas receives it. */
    this.granted = granted;
    /** What the bot keeps of this person after it (`ctx.profile`). */
    this.profile = profile;
    Object.freeze(this);
  }
}

/** What `bot.testCallStart`, `bot.testCallSpeech` and `bot.testCallKeys` give back: what the voice says, and the memory after it. */
export class Spoken {
  /**
   * @param {Say} say
   * @param {Record<string, unknown>} state
   * @param {Later[]} [later]
   * @param {Callback[]} [callbacks]
   */
  constructor(say, state, later = [], callbacks = [], cancel = { keys: [], all: false }, profile = {}, closesStream = false) {
    /** What the voice says, the messages sent meanwhile, and how the turn ends. */
    this.say = say;
    /** True when the handler ended the live stream of the call (`stream.close()`). */
    this.closesStream = closesStream === true;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** The keys the handler cancelled with `ctx.cancel(key)`. */
    this.cancelled = Object.freeze([...cancel.keys]);
    /** True when the handler cancelled everything with `ctx.cancel()`. */
    this.cancelledAll = cancel.all;
    /** The memory after the handler: the same memory as the written messages of this person. */
    this.state = state;
    /** The reminders the handler asked with `ctx.later`: play one on the call with `bot.testDue(later.data, { channel: Channel.CALL })`. */
    this.later = Object.freeze([...later]);
    /** The return addresses the handler asked with `ctx.callback`. */
    this.callbacks = Object.freeze([...callbacks]);
    Object.freeze(this);
  }
}

/**
 * What `bot.testCallVideo`, `bot.testCallCamera`, `bot.testCallMicrophone`, `bot.testCallInterrupted` and
 * `bot.testCallStream` give back: what the bot did with one image of the camera, or when the caller turned the camera off
 * or back on, muted the microphone or opened it again, or cut the assistant off, or when the live stream changed.
 */
export class Watched {
  /**
   * @param {Say | null} say
   * @param {Record<string, unknown>} state
   * @param {Record<string, unknown>} [wire]
   */
  constructor(say, state, wire = {}, profile = {}) {
    /** What the voice says, or null when the bot only looked (the usual case). `.say.hangsUp` ends the call. */
    this.say = say;
    /** The memory after the handler: give it to the next test as `{ state }`. */
    this.state = state;
    /** The exact answer sent to Technas: {} when the bot says nothing. */
    this.wire = wire;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    Object.freeze(this);
  }

  /** True when the handler ended the live stream of the call (`stream.close()`). */
  get closesStream() {
    return this.wire.flux === CLOSE_STREAM.flux;
  }
}

/** What `bot.testCallEnd` gives back: the messages sent after the call (or null), and the memory. */
export class AfterCall {
  /**
   * @param {Reply | null} reply
   * @param {Record<string, unknown>} state
   */
  constructor(reply, state, profile = {}) {
    /** The WhatsApp messages sent after the call, or null when the handler sends nothing. */
    this.reply = reply;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** True when nothing is sent. */
    this.passed = reply === null;
    this.state = state;
    Object.freeze(this);
  }
}

/** What `bot.testBeforeReply`, `bot.testAfterReply` and `bot.testUnknown` give back. */
export class Hooked {
  /**
   * @param {Reply | null} reply
   * @param {Record<string, unknown>} state
   */
  constructor(reply, state, profile = {}) {
    /** What the bot answers in place of Technas, or null when it lets Technas go on. */
    this.reply = reply;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** True when the handler returned nothing: the AI answers, its answer leaves as it is, or the handoff of Technas is sent. */
    this.passed = reply === null;
    this.state = state;
    Object.freeze(this);
  }
}

/** What `bot.testToolCall` gives back: what the bot decided for this tool call. */
export class Guarded {
  /**
   * @param {Decision} decision
   * @param {Record<string, unknown>} state
   */
  constructor(decision, state, profile = {}) {
    /** "allow", "deny" or "replace". */
    this.decision = decision.decision;
    /** What the bot keeps of this person after the handler (`ctx.profile`), a plain object: give it to the next test as `{ profile }`. */
    this.profile = profile;
    /** With "deny": what the AI is told. */
    this.reason = decision.reason;
    /** With "replace": the arguments the tool is called with. */
    this.arguments = decision.arguments;
    /** True when the tool is called as the AI asked. */
    this.passed = decision.decision === "allow";
    this.state = state;
    Object.freeze(this);
  }
}

// What each event is called in the code, for the messages: [the method that declares it, how its handler is written].
const HOOKS = Object.freeze({
  [CALL_START]: ["onCallStart", "(call, ctx) => new Say(\"Bonjour, je vous écoute.\")"],
  [CALL_SPEECH]: ["onCallSpeech", "(turn, ctx) => new Say(\"...\")"],
  [CALL_KEYS]: ["onCallKeys", "(turn, ctx) => new Say(\"...\")"],
  [CALL_VIDEO]: ["onCallVideo", "(image, ctx) => new Say(\"...\") or nothing"],
  [CALL_CAMERA]: ["onCallCamera", "(camera, ctx) => new Say(\"...\") or nothing"],
  [CALL_MICROPHONE]: ["onCallMicrophone", "(microphone, ctx) => new Say(\"...\") or nothing"],
  [CALL_INTERRUPTED]: ["onCallInterrupted", "(interrupted, ctx) => new Say(\"...\") or nothing"],
  [CALL_STREAM_STATE]: ["onCallStream", "(change, ctx) => new Say(\"...\") or nothing"],
  [CALL_END]: ["onCallEnd", "(call, ctx) => Reply.text(\"Merci pour votre appel.\")"],
  [BEFORE_REPLY]: ["beforeReply", "(message, ctx) => Reply.text(\"...\") or nothing"],
  [TOOL_CALL]: ["onToolCall", "(call, ctx) => call.allow(), call.deny(\"...\") or call.replace({ ... })"],
  [AFTER_REPLY]: ["afterReply", "(reply, ctx) => Reply.text(\"...\") or nothing"],
  [UNKNOWN]: ["onUnknown", "(message, ctx) => Reply.text(\"...\") or nothing"],
});

// What a Reply may hold when it is not the answer to a written message.
function afterCallWire(reply) {
  if (reply.cards.length) throw new ReplyError("After a call the bot sends texts, links and files only: no card. Send it when the person writes.");
  const other = reply.actions.find((action) => action.kind !== "text" && action.kind !== "link" && !isFile(action));
  if (other) {
    throw new ReplyError(`After a call the bot sends texts, links and files only: ${other.kind === "choices" ? "no choices" : "no handoff"}. `
      + (other.kind === "handoff" ? "To hand over, end the call with new Say(\"...\").handoff()." : "Ask the question as a text."));
  }
  if (reply.quoted !== null) throw new ReplyError("After a call there is no message to quote: remove .quote(...) from the reply of bot.onCallEnd.");
  if (reply.actions.length > LIMITS.callActions) {
    throw new ReplyError(`After a call the bot sends ${LIMITS.callActions} messages at most, this reply has ${reply.actions.length}: join two texts in one message.`);
  }
  return reply.toWire();
}

// The channel a reminder is played on, in a test: a written channel or Channel.CALL.
function testChannel(channel, method) {
  if (!WRITTEN.includes(channel) && channel !== Channel.CALL) {
    throw new BotError("invalid_event", `${method}: \`channel\` is Channel.WHATSAPP (written, the default), Channel.INSTAGRAM, Channel.MESSENGER, Channel.TELEGRAM, Channel.TECHNAS_CHAT or Channel.CALL (the person is still on `
      + `the call that asked it), received ${show(channel)}.`);
  }
}

// The answer with what the handler cancelled (annuler, read first by Technas), the reminders (plus_tard) and the
// return addresses (retours) it asked. `kinds` says what this bot can cancel: { rappels, retours }.
function withLater(wire, later, callbacks = [], cancel = null, kinds = { rappels: true, retours: true }) {
  let out = wire;
  if (cancel && (cancel.all || cancel.keys.length)) {
    const which = cancel.all ? true : [...cancel.keys];
    out = { ...out, annuler: { ...(kinds.rappels ? { rappels: which } : {}), ...(kinds.retours ? { retours: which } : {}) } };
  }
  if (later.length) out = { ...out, plus_tard: later.map((asked) => asked.toWire()) };
  return callbacks.length ? { ...out, retours: callbacks.map((asked) => asked.toWire()) } : out;
}

function hookWire(reply, method) {
  if (reply.saysNothing) {
    throw new ReplyError(`bot.${method} returned Reply.silence(), which belongs to a handler of messages (bot.onMessage, bot.onChoice, bot.onMedia). Here, returning nothing lets Technas go on.`);
  }
  if (reply.actions.some((action) => action.kind === "choices")) {
    throw new ReplyError(`The reply of bot.${method} takes texts, links, files and a handoff, not choices: ask the question as a text.`);
  }
  return reply.toWire();
}

let createTechnas = null;

// The whole SDK, loaded once, only for a bot built with { sdk: true }: it sits next to this file.
async function sdk(botName) {
  if (!createTechnas) {
    try {
      ({ createTechnas } = await import("./index.js"));
    } catch (error) {
      throw new BotError("sdk_missing", `The bot ${botName} is built with { sdk: true } but the Technas SDK is not next to its code `
        + `(${error?.message ?? error}). Put it in service with \`technas deploy\`, which packs the SDK with the bot.`);
    }
  }
  return createTechnas;
}

function stateOf(state) {
  if (!isPlain(state)) throw new StateError(`ctx.state is a plain object, e.g. { step: "waiting_number" }, received ${show(state)}.`);
  let text;
  try {
    text = JSON.stringify(state);
  } catch {
    throw new StateError("ctx.state holds something that is not plain data (a loop between objects?): keep texts, numbers, booleans, lists and objects.");
  }
  const size = bytes(text);
  if (size > LIMITS.stateBytes) {
    throw new StateError(`ctx.state weighs ${size} bytes as JSON, ${LIMITS.stateBytes} at most: keep ids and steps, not whole documents.`);
  }
  return JSON.parse(text);
}

/**
 * A length of time, as an object: `Duration.minutes(30)`, `Duration.hours(2)`, `Duration.ZERO`. Never a bare
 * number, so a unit is never guessed. Frozen; `.seconds` and `.minutes` read it back.
 */
export class Duration {
  #seconds;

  /** @param {number} seconds whole seconds, 0 or more. Prefer `Duration.seconds`, `Duration.minutes`, `Duration.hours`. */
  constructor(seconds) {
    if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0) {
      throw new BotError("invalid_bot", `A duration is a whole number of seconds, 0 or more: write Duration.minutes(30) or Duration.hours(2), received ${show(seconds)}.`);
    }
    this.#seconds = seconds;
    Object.freeze(this);
  }

  /** @param {number} count @returns {Duration} */
  static seconds(count) { return new Duration(Duration.#whole(count, 1, "seconds")); }

  /** @param {number} count @returns {Duration} */
  static minutes(count) { return new Duration(Duration.#whole(count, 60, "minutes")); }

  /** @param {number} count @returns {Duration} */
  static hours(count) { return new Duration(Duration.#whole(count, 3600, "hours")); }

  static #whole(count, unit, name) {
    if (typeof count !== "number" || !Number.isFinite(count) || count < 0) {
      throw new BotError("invalid_bot", `Duration.${name}(…) takes a number, 0 or more, received ${show(count)}.`);
    }
    const seconds = count * unit;
    if (!Number.isInteger(seconds)) {
      throw new BotError("invalid_bot", `Duration.${name}(${count}) is not a whole number of seconds.`);
    }
    return seconds;
  }

  /** The whole seconds of this duration. */
  get seconds() { return this.#seconds; }

  /** The minutes of this duration (a fraction when it does not fall on a minute). */
  get minutes() { return this.#seconds / 60; }

  /** `30 min`, `2 h`, `90 s`. */
  toString() {
    if (this.#seconds % 3600 === 0 && this.#seconds) return `${this.#seconds / 3600} h`;
    if (this.#seconds % 60 === 0) return `${this.#seconds / 60} min`;
    return `${this.#seconds} s`;
  }
}

/** No time at all: `silence: Duration.ZERO`, a bot that is never silent after a hand-off. */
Duration.ZERO = new Duration(0);
Object.freeze(Duration);

/** The longest silence of a bot after a hand-off: one day. */
const MAX_SILENCE_S = 24 * 3600;

/**
 * How a team with two contacts is told at a hand-off: `new Team({ email, whatsapp, notify: Notify.FIRST })`.
 * - `Notify.BOTH` (the default): both ways, a WhatsApp message (when its 24 h window is open) and an e-mail.
 * - `Notify.FIRST`: the first that works, WhatsApp first (when its 24 h window is open), else the e-mail.
 */
export const Notify = constants({ Both: "les_deux", First: "le_premier" });

/** A WhatsApp number: digits only, 8 to 15, a `+` in front if you like. */
const WHATSAPP_RE = /^\+?[0-9]{8,15}$/;

/**
 * The people behind the bot: who is told when it hands a conversation over.
 *
 *   new Bot("suivi_commande", { team: new Team({ email: "equipe@example.com", whatsapp: "+22890000000" }) })
 *
 * One contact is enough, at least one is needed. At each hand-off (`Reply.handoff`, `say.handoff()`, the Technas
 * AI that has no answer) Technas tells the team: the first name of the person, the number, what the person wrote,
 * a link to answer on WhatsApp, and how to give the conversation back to the bot. WhatsApp only goes out when the
 * 24 h window is open between the number of the team and the line of the bot; else the notice goes by e-mail. Each
 * day the bot sends that number a summary of the hand-offs and asks for an answer (one word is enough) to keep the
 * window open. The team answers the e-mail of the notice, or quotes the notice on WhatsApp: the bot sends the answer
 * to the person ("Réponse de l'équipe : …") and takes the conversation back.
 * Without a team, the e-mail goes to the owner of the account (the address they sign in to the Technas Console
 * with). When nobody can be told, there is no hand-off: the sentence is sent, but the bot does not go silent.
 * The contacts are checked here, when the object is built, and are never shown to the people who write.
 */
export class Team {
  /**
   * @param {{ email?: string, whatsapp?: string, notify?: "les_deux" | "le_premier", silence?: Duration }} fields
   *   email: one e-mail address, 254 characters at most; whatsapp: digits only, 8 to 15, a `+` in front if you
   *   like; notify: `Notify.BOTH` (the default) or `Notify.FIRST`. One contact at least. silence: how long the bot
   *   stays silent after a hand-off, a `Duration` from 0 to 24 hours, to the minute (`Duration.minutes(30)`);
   *   left out, the default of Technas (2 hours); `Duration.ZERO`, your team is told but the bot is never silent.
   */
  constructor(fields) {
    if (!isObject(fields)) throw new BotError("invalid_bot", `A team is built with an object: new Team({ email: "equipe@example.com" }), received ${show(fields)}.`);
    const unknown = Object.keys(fields).find((key) => !["email", "whatsapp", "notify", "silence"].includes(key));
    if (unknown) throw new BotError("invalid_bot", `Unknown field \`${unknown}\`: a team takes email, whatsapp, notify and silence, e.g. new Team({ email: "equipe@example.com" }).`);
    const { email, whatsapp, notify = Notify.BOTH, silence } = fields;
    if (email === undefined && whatsapp === undefined) {
      throw new BotError("invalid_bot", 'A team needs a contact: new Team({ email: "equipe@example.com" }), new Team({ whatsapp: "+22890000000" }), or both.');
    }
    if (email !== undefined) {
      if (typeof email !== "string" || !email.trim()) {
        throw new BotError("invalid_bot", `\`email\` is the e-mail address of your team, e.g. new Team({ email: "equipe@example.com" }), received ${show(email)}.`);
      }
      const address = email.trim();
      if (address.length > LIMITS.emailLength) {
        throw new BotError("invalid_bot", `\`email\` has ${address.length} characters, ${LIMITS.emailLength} at most: give a shorter address.`);
      }
      if (!EMAIL_RE.test(address)) {
        throw new BotError("invalid_bot", `\`email\` is ONE e-mail address, e.g. "equipe@example.com" (no name, no list), received ${show(email)}. `
          + "To tell several people, give the address of a group or a shared mailbox.");
      }
    }
    if (whatsapp !== undefined && (typeof whatsapp !== "string" || !WHATSAPP_RE.test(whatsapp.trim()))) {
      throw new BotError("invalid_bot", `\`whatsapp\` is the number of your team, digits only, 8 to 15, a + in front if you like, `
        + `e.g. new Team({ whatsapp: "+22890000000" }), received ${show(whatsapp)}.`);
    }
    if (!Object.values(Notify).includes(notify)) {
      throw new BotError("invalid_bot", `\`notify\` is Notify.BOTH or Notify.FIRST, received ${show(notify)}.`);
    }
    if (silence !== undefined) {
      if (!(silence instanceof Duration)) {
        throw new BotError("invalid_bot", `\`silence\` is a Duration, never a bare number: write silence: Duration.minutes(30), or Duration.ZERO for a bot that is never silent, received ${show(silence)}.`);
      }
      if (silence.seconds > MAX_SILENCE_S) {
        throw new BotError("invalid_bot", `\`silence\` is from 0 to 24 hours, received ${silence}: e.g. silence: Duration.minutes(30).`);
      }
      if (silence.seconds % 60) {
        throw new BotError("invalid_bot", `\`silence\` is counted to the minute, received ${silence}: e.g. silence: Duration.minutes(30).`);
      }
    }
    /** The address Technas writes to at each hand-off, or null. */
    this.email = email === undefined ? null : email.trim();
    /** The WhatsApp number of the team, digits only (no `+`), or null. */
    this.whatsapp = whatsapp === undefined ? null : whatsapp.trim().replace(/^\+/, "");
    /** `Notify.BOTH` or `Notify.FIRST`. */
    this.notify = notify;
    /** How long the bot stays silent after a hand-off, a `Duration`, or null: the default of Technas (2 hours). */
    this.silence = silence ?? null;
    Object.freeze(this);
  }

  /** The team as it travels in the manifest: `{ email?, whatsapp?, avis?, silence_min? }` (`avis` left out for `Notify.BOTH`). */
  toWire() {
    return {
      ...(this.email !== null ? { email: this.email } : {}),
      ...(this.whatsapp !== null ? { whatsapp: this.whatsapp } : {}),
      ...(this.notify !== Notify.BOTH ? { avis: this.notify } : {}),
      ...(this.silence !== null ? { silence_min: this.silence.minutes } : {}),
    };
  }
}

// ---- Scheduled tasks: bot.onSchedule --------------------------------------------------------------

const SCHEDULE_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;
// Why ctx.send is refused where it is called. null: it works.
const SEND_ELSEWHERE = "ctx.send(to, reply) writes to people from a scheduled task (bot.onSchedule), where nobody wrote first. "
  + "Elsewhere, return the Reply: it goes to the person who wrote.";
// What each Context asked with ctx.send, and whether it may: set by the bot, never by your code.
const sendOf = new WeakMap();
const CRON_BOUNDS = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
const CRON_FIELDS = ["minute", "hour", "day of month", "month", "day of week"];
// "February 29" comes once in four years.
const CRON_YEARS = 8;
const DIGITS_RE = /^[0-9]+$/;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** A schedule that cannot run: the sentence says what to write instead. */
export class ScheduleError extends BotError {
  constructor(message) {
    super("invalid_schedule", message);
  }
}

/** A day of the week, as cron counts it: `Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) })`. */
export const Weekday = constants({ Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 });

/**
 * A time of the day, on the minute, without a date or a time zone: `TimeOfDay.at(8)` is 8:00, `TimeOfDay.at(8, 30)`
 * is 8:30. What `Schedule.daily({ at })` takes; the time zone goes in `timezone`.
 */
export class TimeOfDay {
  /** @param {number} hour 0 to 23 @param {number} [minute] 0 to 59 */
  constructor(hour, minute = 0) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      throw new ScheduleError(`A time of the day is an hour from 0 to 23 and a minute from 0 to 59: TimeOfDay.at(8) or TimeOfDay.at(8, 30), received ${show(hour)} and ${show(minute)}.`);
    }
    /** 0 to 23. */
    this.hour = hour;
    /** 0 to 59. */
    this.minute = minute;
    Object.freeze(this);
  }

  /** @param {number} hour 0 to 23 @param {number} [minute] 0 to 59 @returns {TimeOfDay} */
  static at(hour, minute = 0) {
    return new TimeOfDay(hour, minute);
  }

  /** `08:30`. */
  toString() {
    return `${String(this.hour).padStart(2, "0")}:${String(this.minute).padStart(2, "0")}`;
  }
}

function cronField(text, rank) {
  const [low, high] = CRON_BOUNDS[rank];
  const values = new Set();
  for (let part of text.split(",")) {
    let step = 1;
    const cut = part.indexOf("/");
    if (cut >= 0) {
      const raw = part.slice(cut + 1);
      part = part.slice(0, cut);
      if (!DIGITS_RE.test(raw) || Number(raw) < 1) throw new ScheduleError(`cron: the step after / in the ${CRON_FIELDS[rank]} is a whole number, 1 or more`);
      step = Number(raw);
    }
    let start;
    let end;
    if (part === "*") [start, end] = [low, high];
    else if (part.includes("-")) {
      const dash = part.indexOf("-");
      const [a, b] = [part.slice(0, dash), part.slice(dash + 1)];
      if (!DIGITS_RE.test(a) || !DIGITS_RE.test(b)) throw new ScheduleError(`cron: "${part}" in the ${CRON_FIELDS[rank]} is not a range of numbers`);
      [start, end] = [Number(a), Number(b)];
    } else if (DIGITS_RE.test(part)) {
      start = Number(part);
      end = step > 1 ? high : start;
    } else {
      throw new ScheduleError(`cron: "${part}" in the ${CRON_FIELDS[rank]} is not a number, a range or *; names (MON, JAN) are not read: write numbers, or use Weekday`);
    }
    if (!(low <= start && start <= high && low <= end && end <= high && start <= end)) {
      throw new ScheduleError(`cron: the ${CRON_FIELDS[rank]} goes from ${low} to ${high}`);
    }
    for (let value = start; value <= end; value += step) values.add(value);
  }
  if (rank === 4 && values.has(7)) {
    values.delete(7);
    values.add(0);
  }
  return values;
}

// A cron expression of five fields, read: what each field allows, and whether the two day fields are both given.
function readCron(text) {
  const parts = typeof text === "string" ? text.trim().split(/\s+/) : [];
  if (typeof text !== "string" || text.length > 100 || parts.length !== 5) {
    throw new ScheduleError("cron: five fields separated by spaces, \"minute hour day month weekday\" (\"0 8 * * *\": every day at 8:00)");
  }
  const [minutes, hours, days, months, weekdays] = parts.map((part, rank) => cronField(part, rank));
  const sorted = (values) => [...values].sort((a, b) => a - b);
  return { text: parts.join(" "), minutes: sorted(minutes), hours: sorted(hours), days, months, weekdays, daysSet: parts[2] !== "*", weekdaysSet: parts[4] !== "*" };
}

const wallFormats = new Map();

// What the clocks of a zone show at an instant, as milliseconds read as if they were universal time.
function wallClock(instant, zone) {
  let format = wallFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" });
    wallFormats.set(zone, format);
  }
  const found = {};
  for (const { type, value } of format.formatToParts(new Date(instant))) found[type] = Number(value);
  return Date.UTC(found.year, found.month - 1, found.day, found.hour, found.minute, found.second);
}

// The instant the clocks of a zone show `wall`: the first one when they show it twice (summer time ends), null when
// they skip it (summer time starts).
function instantOf(wall, zone) {
  let found = null;
  for (const probe of [wall - DAY_MS, wall + DAY_MS]) {
    const instant = wall - (wallClock(probe, zone) - probe);
    if (wallClock(instant, zone) === wall && (found === null || instant < found)) found = instant;
  }
  return found;
}

// The first run of a cron strictly after `moment` (milliseconds), in a zone; null when it never comes.
function cronAfter(cron, moment, zone) {
  const local = Math.floor(wallClock(moment, zone) / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
  const first = new Date(local);
  let day = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate());
  for (let i = 0; i < 366 * CRON_YEARS; i += 1, day += DAY_MS) {
    const date = new Date(day);
    if (!cron.months.has(date.getUTCMonth() + 1)) continue;
    const [ofMonth, ofWeek] = [cron.days.has(date.getUTCDate()), cron.weekdays.has(date.getUTCDay())];
    if (!(cron.daysSet && cron.weekdaysSet ? ofMonth || ofWeek : ofMonth && ofWeek)) continue;
    for (const hour of cron.hours) {
      for (const minute of cron.minutes) {
        const wall = day + hour * 60 * MINUTE_MS + minute * MINUTE_MS;
        if (wall < local) continue;
        // A time the clock skips (summer time starts) does not exist: it is skipped.
        const instant = instantOf(wall, zone);
        if (instant !== null && instant > moment) return instant;
      }
    }
  }
  return null;
}

// An IANA time zone, by its exact name.
function scheduleZone(name) {
  const fail = () => new ScheduleError(`timezone: ${show(name)} is not an IANA time zone: use Timezone.AFRICA_LOME, Timezone.EUROPE_PARIS…`);
  if (typeof name !== "string" || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(name)) throw fail();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
  } catch {
    throw fail();
  }
  if (!ZONE_NAMES.has(name) && ZONE_TWINS.has(name.toLowerCase())) throw fail();
  return name;
}

// The options of a Schedule builder: an object with the keys it knows.
function scheduleOptions(options, known, example) {
  if (!isPlain(options)) throw new ScheduleError(`${example}: the options are an object, received ${show(options)}.`);
  const unknown = Object.keys(options).find((key) => !known.includes(key));
  if (unknown) throw new ScheduleError(`${example}: \`${unknown}\` is not one of ${known.join(", ")}.`);
  return options;
}

function clockOf(at, where) {
  if (at instanceof TimeOfDay) return at;
  // A moment read in its zone (ctx.now()) gives its hour and its minute.
  if (at instanceof LocalTime) return new TimeOfDay(at.hour, at.minute);
  throw new ScheduleError(`${where}({ at }) is a time of the day on the minute, without a time zone: at: TimeOfDay.at(8) or TimeOfDay.at(8, 30); `
    + `the time zone goes in timezone. Received ${show(at)}.`);
}

/**
 * When a task runs: a cron expression read in a time zone. Build it with the methods below.
 *
 *   Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME })     // every day at 8:00, Lomé time
 *   Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) })                   // every Monday at 9:00
 *   Schedule.monthly(1, { at: TimeOfDay.at(7) })                               // the 1st of each month at 7:00
 *   Schedule.hourly({ minute: 30 })                                            // every hour at :30
 *   Schedule.cron("0 8 * * 1-5", { timezone: Timezone.AFRICA_LOME })            // weekdays at 8:00
 *
 * `timezone`: left out, the one of the bot (`new Bot(name, { timezone })`). Two runs of one task are 15 minutes
 * apart at least.
 */
export class Schedule {
  /**
   * @param {string} expression five fields: minute, hour, day of the month, month, day of the week (0 or 7 = Sunday)
   * @param {string | null} [timezone] a `Timezone` constant, or null for the one of the bot
   */
  constructor(expression, timezone = null) {
    /** Five fields: minute, hour, day of the month, month, day of the week (0 or 7 = Sunday). */
    this.expression = readCron(expression).text;
    /** An IANA time zone, or null for the one of the bot. */
    this.timezone = timezone === null || timezone === undefined ? null : scheduleZone(timezone);
    Object.freeze(this);
  }

  /**
   * Any cron expression of five fields, numbers only: `Schedule.cron("0 8 * * 1")`.
   * @param {string} expression @param {{ timezone?: string }} [options] @returns {Schedule}
   */
  static cron(expression, options = {}) {
    return new Schedule(expression, scheduleOptions(options, ["timezone"], "Schedule.cron(\"0 8 * * 1-5\", { timezone })").timezone);
  }

  /** Every day at `at`. @param {{ at: TimeOfDay, timezone?: string }} options @returns {Schedule} */
  static daily(options) {
    const { at, timezone } = scheduleOptions(options, ["at", "timezone"], "Schedule.daily({ at: TimeOfDay.at(8), timezone })");
    const clock = clockOf(at, "Schedule.daily");
    return new Schedule(`${clock.minute} ${clock.hour} * * *`, timezone);
  }

  /** Every week, on `day` (a `Weekday`), at `at`. @param {number} day @param {{ at: TimeOfDay, timezone?: string }} options @returns {Schedule} */
  static weekly(day, options) {
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new ScheduleError(`Schedule.weekly(day, { at }): \`day\` is a Weekday, e.g. Weekday.MONDAY, received ${show(day)}.`);
    }
    const { at, timezone } = scheduleOptions(options, ["at", "timezone"], "Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9), timezone })");
    const clock = clockOf(at, "Schedule.weekly");
    return new Schedule(`${clock.minute} ${clock.hour} * * ${day}`, timezone);
  }

  /** Every month, on `day` (1 to 28: every month has it), at `at`. @param {number} day @param {{ at: TimeOfDay, timezone?: string }} options @returns {Schedule} */
  static monthly(day, options) {
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      throw new ScheduleError(`Schedule.monthly(day, { at }): \`day\` is 1 to 28, a day every month has, received ${show(day)}; for the 29th to the 31st, write Schedule.cron(…).`);
    }
    const { at, timezone } = scheduleOptions(options, ["at", "timezone"], "Schedule.monthly(1, { at: TimeOfDay.at(7), timezone })");
    const clock = clockOf(at, "Schedule.monthly");
    return new Schedule(`${clock.minute} ${clock.hour} ${day} * *`, timezone);
  }

  /** Every hour, at `minute` (0 by default). @param {{ minute?: number, timezone?: string }} [options] @returns {Schedule} */
  static hourly(options = {}) {
    const { minute = 0, timezone } = scheduleOptions(options, ["minute", "timezone"], "Schedule.hourly({ minute: 30, timezone })");
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) throw new ScheduleError(`Schedule.hourly({ minute }) is 0 to 59, received ${show(minute)}.`);
    return new Schedule(`${minute} * * * *`, timezone);
  }

  /**
   * The next `count` runs after `after` (now by default), each a `LocalTime` in the time zone of the schedule
   * (`timezone`: the one to use when the schedule has none, as the bot gives it; else UTC).
   *
   * @param {{ after?: Date | LocalTime, count?: number, timezone?: string }} [options]
   * @returns {LocalTime[]}
   */
  nextRuns(options = {}) {
    const { after, count = 3, timezone } = scheduleOptions(options, ["after", "count", "timezone"], "schedule.nextRuns({ after, count, timezone })");
    if (!Number.isInteger(count) || count < 1 || count > 1000) throw new ScheduleError(`schedule.nextRuns({ count }) is a whole number from 1 to 1000, received ${show(count)}.`);
    const zone = scheduleZone(this.timezone ?? timezone ?? "UTC");
    const start = after === undefined || after === null ? new Date() : after instanceof LocalTime ? after.date : after;
    if (!(start instanceof Date) || !Number.isFinite(start.getTime())) {
      throw new ScheduleError(`schedule.nextRuns({ after }) is a Date (or a LocalTime, as ctx.now() gives), received ${show(after)}.`);
    }
    const cron = readCron(this.expression);
    const found = [];
    let moment = start.getTime();
    while (found.length < count) {
      const next = cronAfter(cron, moment, zone);
      if (next === null) break;
      found.push(new LocalTime(new Date(next), zone));
      moment = next;
    }
    return found;
  }

  /** The task in the format Technas reads: `{ nom, cron, fuseau }`. */
  toWire(name, timezone = null) {
    return { nom: name, cron: this.expression, fuseau: this.timezone ?? timezone ?? "UTC" };
  }
}

/**
 * @internal Throws a ScheduleError when this schedule cannot run: never, or more often than every 15 minutes.
 * @param {Schedule} schedule @param {string} name @param {string | null} [timezone]
 */
export function checkSchedule(schedule, name, timezone = null) {
  const zone = scheduleZone(schedule.timezone ?? timezone ?? "UTC");
  const start = instantOf(Date.UTC(2027, 0, 1), zone) ?? Date.UTC(2027, 0, 1);
  const runs = schedule.nextRuns({ after: new Date(start), count: 100, timezone: zone }).map((run) => run.date.getTime());
  if (!runs.length) throw new ScheduleError(`The schedule "${name}" (${schedule.expression}) never comes: that date does not exist.`);
  const gap = Math.min(...runs.slice(1).map((run, i) => run - runs[i]));
  if (gap < LIMITS.scheduleGapMinutes * MINUTE_MS) {
    throw new ScheduleError(`The schedule "${name}" (${schedule.expression}) runs more often than every ${LIMITS.scheduleGapMinutes} minutes: a task runs every `
      + `${LIMITS.scheduleGapMinutes} minutes at most. Something to do right after a message? ctx.later(...).`);
  }
}

/**
 * One run of a scheduled task: what `bot.onSchedule` receives. Read only.
 *
 *   run.name           // the task: "morning"
 *   run.scheduled      // the time it was due, a LocalTime in the time zone of the task (.hour, .isoDate, .date)
 *   run.late           // how late it is played (a Duration)
 *   run.retry          // 0; 1, then 2 when Technas plays it again after your code failed
 *   run.id             // the same for the tries of one run: "morning-1797310800" (keep it to do things once)
 *
 * There is nobody behind a run: no `ctx.state`, no `ctx.profile`. `ctx.db` works, and `ctx.send(number, reply)`
 * writes to people whose 24 hours of WhatsApp are open with this account.
 */
export class ScheduledRun {
  /**
   * @param {{ name?: string, scheduled?: LocalTime, id?: string, expression?: string, retry?: number, late?: Duration, timezone?: string }} [fields]
   */
  constructor({ name = "", scheduled = null, id = "", expression = "", retry = 0, late = null, timezone = "UTC" } = {}) {
    /** The name of the task (the name of the function, or `name` of `bot.onSchedule`). */
    this.name = String(name ?? "");
    /** The IANA time zone of the task. */
    this.timezone = String(timezone ?? "UTC");
    /** The time this run was due, a LocalTime in the time zone of the task. */
    this.scheduled = scheduled instanceof LocalTime ? scheduled : new LocalTime(new Date(0), this.timezone);
    /** The same for the tries of one run: write the work so that doing it again does no harm. */
    this.id = String(id ?? "");
    /** The cron expression of the task. */
    this.expression = String(expression ?? "");
    /** 0 the first time; 1, then 2: Technas plays it again because your code failed the time before. After 3 failures the run is lost (`technas logs` says so). */
    this.retry = Number.isInteger(retry) ? retry : 0;
    /** How late it is played, after the moment it was due: a Duration. */
    this.late = late instanceof Duration ? late : Duration.ZERO;
    Object.freeze(this);
  }

  /** The run carried by a `schedule.run` event. */
  static fromEvent(event, language = "fr") {
    let timezone = "UTC";
    try {
      timezone = scheduleZone(event.timezone || "UTC");
    } catch { /* a zone this machine does not know is read in universal time */ }
    const due = typeof event.scheduled === "number" && Number.isFinite(event.scheduled) ? event.scheduled : 0;
    const late = typeof event.late === "number" && Number.isFinite(event.late) && event.late > 0 ? Math.round(event.late) : 0;
    return new ScheduledRun({ name: event.schedule || "", scheduled: new LocalTime(new Date(due * 1000), timezone, language ?? "fr"), id: event.run || "",
      expression: event.cron || "", retry: event.retry, late: new Duration(late), timezone });
  }
}

/**
 * A message a scheduled task writes to someone: `ctx.send("22890000000", Reply.text("…"))` makes it.
 *
 * It leaves only if the 24 hours of WhatsApp of that person with this account are open (they wrote less than
 * 24 hours ago): WhatsApp forbids a free message outside them. Otherwise nothing leaves, and `technas logs`
 * counts it.
 */
export class Send {
  /** @param {string} to the number, digits only, with the country code @param {Reply | string} reply */
  constructor(to, reply) {
    /** The number, digits only, with the country code: `"22890000000"`. */
    this.to = String(to ?? "");
    /** What is written: texts, links, files, choices. Never a hand-off (`Reply.handoff`). */
    this.reply = Reply.from(reply, "new Send(to, reply): the reply");
    if (this.reply.saysNothing) throw new ReplyError("new Send(to, Reply.silence()) sends nothing: leave this person out.");
    Object.freeze(this);
  }

  /** The message in the format Technas reads: `{ a: "22890000000", actions: [...] }`. */
  toWire() {
    return { a: this.to, actions: this.reply.toWire().actions };
  }
}

/** What `bot.testSchedule` gives back: one run of a scheduled task, played as Technas would play it. */
export class ScheduleResult {
  /**
   * @param {ScheduledRun} run
   * @param {Send[]} sends
   * @param {string[]} logs
   * @param {Record<string, unknown>} wire
   */
  constructor(run, sends = [], logs = [], wire = {}) {
    /** The run the handler received. */
    this.run = run;
    /** The messages it asked to send (`ctx.send`), in order. Technas sends those whose 24 hours are open. */
    this.sends = Object.freeze([...sends]);
    /** What the handler logged with `ctx.log`, one line per call. */
    this.logs = Object.freeze([...logs]);
    /** The exact answer sent to Technas: `{}`, or `{ envois: [...] }`. */
    this.wire = wire;
    Object.freeze(this);
  }
}

// ---- Personas: the person picks who talks ----------------------------------------------------------

/** At most this many collections preloaded when a call is answered. */
export const MAX_PRELOADS = 3;
/** At most this many personas per bot. */
export const MAX_PERSONAS = 8;
/** The `tone` of a persona, in characters. */
export const MAX_PERSONA_TONE = 600;
/** The `manner` of a persona, in characters. */
export const MAX_PERSONA_MANNER = 300;
/** The `pace` of a persona: from slow to fast. */
export const PERSONA_PACE = Object.freeze([0.5, 1.5]);
const PERSONA_ID_RE = /^[a-z0-9_]{1,32}$/;
const PRELOAD_RE = /^[a-z][a-z0-9_]{0,39}$/;
const PRELOAD_FIELD_RE = /^[a-z_][a-z0-9_]{0,39}$/;
// The key of the profile where the pick of a person is kept, and the prefix of the choice a persona question sends back.
const PROFILE_PERSONA_KEY = "_persona";
const PERSONA_CHOICE_PREFIX = "persona_";
const oneLine = (text) => text.trim().split(/\s+/).join(" ");

/** How warm a `Persona` sounds on a call: said to the voice as a way of speaking. */
export const Warmth = Object.freeze({ CALM: "calm", WARM: "warm", LIVELY: "lively" });

/**
 * A personality of the bot that the person picks: a tone, a voice, a way of speaking.
 *
 *   bot.personas(
 *     new Persona("camille", "Camille", { tone: "Warm and patient, short sentences.", voice: Voice.CEDAR, pace: 0.8, warmth: Warmth.WARM }),
 *     new Persona("max", "Max", { tone: "Direct, a bit of humour.", pace: 1.1, warmth: Warmth.LIVELY }),
 *     { default: "camille" });
 *
 * `tone` is added to the instructions of the AI, in writing and on a call (600 characters at most). `voice` (a `Voice`,
 * `Voice.CALL` by default) and `pace` (0.5 to 1.5, 0.9 by default) are the voice of the call; `warmth` (a `Warmth`) its
 * way of speaking, or `manner`, your own words for it ("Icy and polite. A pause before each punchline.", 300
 * characters). The voice is chosen when the call is answered: a pick made during a call counts from the next one.
 * `Voice.FLORE`, `NINA` and `OSCAR` exist for synthesis only: on a call they keep the voice of the calls. `name` is
 * what the person reads (20 characters, a button).
 */
export class Persona {
  /**
   * @param {string} id 1 to 32 lowercase letters, digits or underscores
   * @param {string} name what the person reads on a button
   * @param {{ tone?: string, voice?: string, pace?: number, warmth?: string, manner?: string }} [options]
   */
  constructor(id, name, options = {}) {
    const wrong = (said) => new BotError("invalid_bot", said);
    const long = (text, most) => typeof text !== "string" || [...text].length > most;
    if (typeof id !== "string" || !PERSONA_ID_RE.test(id)) {
      throw wrong(`The id of a Persona is 1 to 32 lowercase letters, digits or underscores, e.g. new Persona("camille", "Camille"), received ${show(id)}.`);
    }
    if (typeof name !== "string" || !name.trim() || long(name.trim(), LIMITS.buttonLength)) {
      throw wrong(`The name of a Persona is what the person reads on a button, 1 to ${LIMITS.buttonLength} characters, received ${show(name)}.`);
    }
    if (!isPlain(options)) throw wrong(`new Persona(id, name, { tone, voice, pace, warmth, manner }): the options are an object, received ${show(options)}.`);
    const unknown = Object.keys(options).find((key) => !["tone", "voice", "pace", "warmth", "manner"].includes(key));
    if (unknown) throw wrong(`new Persona(id, name, { tone, voice, pace, warmth, manner }): \`${unknown}\` is not one of them.`);
    const { tone = "", voice = Voice.CALL, pace = 0.9, warmth = Warmth.CALM, manner = "" } = options;
    if (long(tone, MAX_PERSONA_TONE)) throw wrong(`new Persona({ tone }) is a text of ${MAX_PERSONA_TONE} characters at most.`);
    if (!Object.values(Voice).includes(voice)) throw wrong(`new Persona({ voice }) is a Voice: Voice.CEDAR, Voice.MARIN…, received ${show(voice)}.`);
    const [slow, fast] = PERSONA_PACE;
    if (typeof pace !== "number" || !(pace >= slow && pace <= fast)) {
      throw wrong(`new Persona({ pace }) is a number from ${slow} (slow) to ${fast} (fast), received ${show(pace)}.`);
    }
    if (!Object.values(Warmth).includes(warmth)) throw wrong(`new Persona({ warmth }) is Warmth.CALM, Warmth.WARM or Warmth.LIVELY, received ${show(warmth)}.`);
    if (long(manner, MAX_PERSONA_MANNER)) {
      throw wrong(`new Persona({ manner }) is how it speaks on a call, in your words, ${MAX_PERSONA_MANNER} characters at most: `
        + "e.g. \"Icy and polite. A pause before each punchline.\"");
    }
    this.id = id;
    this.name = oneLine(name);
    this.tone = oneLine(tone);
    this.voice = voice;
    this.pace = pace;
    this.warmth = warmth;
    /** How the voice speaks on a call, in your words, in place of the ready sentence of `warmth`. */
    this.manner = oneLine(manner);
    Object.freeze(this);
  }

  /** The button of this persona in a written question: `new Choice("persona_<id>", name)`. */
  choice() {
    return new Choice(PERSONA_CHOICE_PREFIX + this.id, this.name);
  }

  /** The persona as Technas receives it. You never need to call it. */
  toWire() {
    return { id: this.id, nom: this.name, ton: this.tone, voix: this.voice, debit: this.pace, chaleur: this.warmth, ...(this.manner ? { maniere: this.manner } : {}) };
  }
}

/**
 * A collection of `ctx.db` that Technas reads as soon as it answers a call, for the caller:
 * `bot.preload(new Preload("memory", { by: "student" }))`.
 *
 * `by` is the field of your documents that holds the phone of the person (what you wrote from `ctx.user.phone`).
 * Technas reads the documents of the caller (5 at most, 8 KB) while the call opens and gives them to `bot.onCallSpeech`
 * and `bot.onCallKeys`: `ctx.preloaded("memory")` is the list of `Document`, or null when it is not there (not read yet,
 * too big, the database did not answer): then read as before. Your code saves a request during the call.
 */
export class Preload {
  /** @param {string} collection @param {{ by: string }} options */
  constructor(collection, { by } = {}) {
    if (typeof collection !== "string" || !PRELOAD_RE.test(collection)) {
      throw new BotError("invalid_bot", `new Preload(collection) is the name of a collection of ctx.db, received ${show(collection)}.`);
    }
    if (typeof by !== "string" || !PRELOAD_FIELD_RE.test(by)) {
      throw new BotError("invalid_bot", `new Preload("${collection}", { by }) is the field that holds the phone of the person, e.g. { by: "student" }, received ${show(by)}.`);
    }
    this.collection = collection;
    this.by = by;
    Object.freeze(this);
  }

  /** As Technas receives it. You never need to call it. */
  toWire() {
    return { collection: this.collection, champ: this.by };
  }
}

/**
 * The code of a bot hosted by Technas. Declare what it does with `onMessage`, `onMedia`, `onChoice`
 * and `tool`, then end the file with `export const handle = bot.handle;`.
 */
export class Bot {
  #onMessage = null;
  #testIdentity = null;
  #testDb = null;
  #testFiles = null;
  #onMedia = null;
  #onDue = null;
  #referral = null;
  #linksAccounts = false;
  #listing = null;
  #credits = null;
  #sold = null;                    // bot.sell(…): { products, support, terms, kit }
  #onPaid = null;
  #onRefunded = null;
  #tree = null;                    // bot.menu(…): the navigation of technas/menus
  #onReferralReward = null;
  #onCallback = null;
  #onChannelConnected = null;
  #onAccountChange = null;
  #onStatus = null;
  #onEnvelope = null;
  #limitMessage = null;
  #abuseMessage = null;
  #limited = false;
  #messageLimits = [];
  #callLimits = null;
  #callRules = [];
  #callAlerts = [];
  #onLimit = null;
  #onLimitNear = null;
  #bursts = null;
  #keypad = null;
  // bot.onCallVideo({ every }): seconds between two images, or null when the bot sets nothing.
  #videoEvery = null;
  // bot.callStream(...): what the bot asks of the live stream of its calls, as the manifest writes it, or null.
  #stream = null;
  // bot.callShow(): the bot shows images in the video of its calls.
  #shows = false;
  // bot.groupChats(): the bot also answers in the groups of Technas Chat.
  #groupChats = false;
  // bot.groupCalls(): an admin of a group may invite the bot to the call of the group.
  #groupCalls = false;
  #personas = [];
  #personaDefault = null;
  #personasLive = false;
  #preloads = [];
  #countries = null;
  #statusKinds = [];
  #schedules = new Map();
  #onChoice = new Map();
  #tools = new Map();
  #hooks = new Map();
  #instructions = null;
  #settings = new Map();

  /**
   * @param {string} name the identifier of the bot on your account: a lowercase letter, then 1 to 31 lowercase letters,
   *   digits or underscores. It is the name of `technas deploy/invoke/logs/remove <name>` and the one a flow names;
   *   the people who write never see it. Changing it then deploying creates ANOTHER bot: the old one stays in
   *   service, with its secrets and its memory.
   * @param {{ fallback?: string, timeout?: number, timezone?: string, language?: string, network?: string[], sdk?: boolean,
   *   media?: boolean, team?: Team, calls?: string, settings?: Setting[], channels?: string[], model?: string | Setting }} [options]
   *   timeout: how long one answer may take, in seconds: you choose, from 1 to 30 (6 at most for a bot with a tool);
   *   timezone: a `Timezone` constant; language: a `Language` constant;
   *   media: true to receive the files people send in `onMessage` (a bot with `onMedia` receives them anyway);
   *   team: a `Team`, who is told by e-mail and/or WhatsApp when the bot hands a conversation over (without it, the owner of the account is told by e-mail);
   *   calls: a `Calls` constant: `Calls.AI`, our AI answers the phone with the tools and the instructions of this bot
   *   (8 tools at most, no `onCallSpeech`); `Calls.CODE` or nothing, your code answers each turn (`onCallSpeech`);
   *   settings: the `Setting`s the owner changes without deploying (`technas settings set`), read with `ctx.settings`;
   *   channels: where people write to this bot, e.g. `[Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER]`. Without
   *   it, WhatsApp only. Nothing else changes in the code (see `Channel`); `result.fallbacks` says what a channel renders differently;
   *   model: a `Model`, the AI model of every `ctx.technas.llm.chat` and `stream` that names none (`Model.FAST` without it), or a
   *   `Setting` that holds it, to change it without deploying. Needs `sdk: true`. The AI that calls your tools and the
   *   voice of the calls stay the ones of Technas. A larger model is slower: give it time with `timeout`
   */
  constructor(name, options = {}) {
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      throw new BotError("invalid_bot", `The name of a bot is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores, e.g. "suivi_commande", received ${show(name)}.`);
    }
    if (!isObject(options)) throw new BotError("invalid_bot", `The options of a bot are an object, e.g. new Bot("${name}", { fallback: "...", timeout: 3 }).`);
    const known = ["fallback", "timeout", "timezone", "language", "network", "sdk", "media", "team", "calls", "settings", "bubbles", "channels", "model"];
    const unknown = Object.keys(options).find((key) => !known.includes(key));
    if (unknown) throw new BotError("invalid_bot", `Unknown option \`${unknown}\`: a bot takes ${known.join(", ")}.`);
    const { fallback, timeout = 3, timezone = Timezone.AFRICA_LOME, language = Language.FR, network = [], sdk: withSdk = false, media = false, team = null, calls = null, settings = [] } = options;
    if (calls !== null && calls !== undefined && !Object.values(Calls).includes(calls)) {
      throw new BotError("invalid_bot", "`calls` is a Calls constant: Calls.AI (our AI answers the phone with the tools and the instructions of this bot) "
        + `or Calls.CODE (your code answers each turn, with bot.onCallSpeech), received ${show(calls)}.`);
    }
    if (typeof withSdk !== "boolean") throw new BotError("invalid_bot", `\`sdk\` is true or false, received ${show(withSdk)}.`);
    if (typeof media !== "boolean") {
      throw new BotError("invalid_bot", `\`media\` is true or false: write media: true to receive the files people send, received ${show(media)}.`);
    }
    if (team !== null && team !== undefined && !(team instanceof Team)) {
      throw new BotError("invalid_bot", `\`team\` is a Team object: write team: new Team({ email: "equipe@example.com" }), received ${show(team)}.`);
    }
    if (fallback !== undefined) {
      try {
        textOf(ReplyError, "The fallback", fallback, LIMITS.fallbackLength);
      } catch (error) {
        throw new BotError("invalid_bot", error.message);
      }
    }
    if (typeof timeout !== "number" || !(timeout >= LIMITS.timeoutMin && timeout <= LIMITS.timeoutMax)) {
      throw new BotError("invalid_bot", `\`timeout\` is how long one answer may take, in seconds: you choose, from ${LIMITS.timeoutMin} to ${LIMITS.timeoutMax}, received ${show(timeout)}. `
        + `Write timeout: ${typeof timeout === "number" && timeout > LIMITS.timeoutMax ? LIMITS.timeoutMax : typeof timeout === "number" && timeout < LIMITS.timeoutMin ? LIMITS.timeoutMin : 3}.`);
    }
    timezoneOf(timezone);
    languageOf(language);
    if (!Array.isArray(settings) || settings.some((setting) => !(setting instanceof Setting))) {
      throw new BotError("invalid_bot", `\`settings\` is an array of Setting, e.g. settings: [new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc" })], received ${show(settings)}.`);
    }
    if (settings.length > LIMITS.settings) throw new SettingError(`The bot ${name} declares ${settings.length} settings: ${LIMITS.settings} at most.`);
    for (const setting of settings) {
      if (this.#settings.has(setting.name)) throw new SettingError(`The bot ${name} declares the setting "${setting.name}" twice.`);
      this.#settings.set(setting.name, setting);
    }
    const model = options.model ?? null;
    if (model !== null) this.#checkModel(model, withSdk);
    if (!Array.isArray(network) || network.length > LIMITS.hosts || network.some((host) => typeof host !== "string" || !HOST_RE.test(host))) {
      throw new BotError("invalid_bot", `\`network\` is the list of the hosts your code calls, ${LIMITS.hosts} at most, names only: ["api.example.com"], not "https://api.example.com/v1".`);
    }
    /** Where people write to this bot (`new Bot(name, { channels: [...] })`): `[Channel.WHATSAPP]` unless you say otherwise. */
    this.channels = channelsOf(options.channels === undefined ? [Channel.WHATSAPP] : options.channels);
    /** How the texts of every reply reach the person, unless the run or the reply says otherwise (`Bubbles`). Null: `Bubbles.SEPARATE`, the texts together in one bubble. */
    this.bubbles = options.bubbles === undefined || options.bubbles === null ? null : bubblesOf(options.bubbles, "new Bot(name, { bubbles })", BotError);
    /** The name of the bot: what `technas deploy` puts in service, and what a flow names. */
    this.name = name;
    /** What the person receives when the code crashes or is too slow. Undefined: the sentence of Technas. */
    this.fallback = fallback;
    /** Seconds one run may take. */
    this.timeout = timeout;
    /** The time zone `ctx.now()` reads in. */
    this.timezone = timezone;
    /** The language of the bot. */
    this.language = language;
    /** The hosts the code calls. */
    this.network = Object.freeze([...network]);
    /** True when the whole SDK travels with the code and `ctx.technas` is there. */
    this.sdk = withSdk;
    /** True when the bot was built with `{ media: true }`. See `receivesMedia`. */
    this.media = media;
    /** Who is told when the bot hands a conversation over: a `Team`, or null (the owner of the account is told). */
    this.team = team ?? null;
    /** Who answers a voice call: `Calls.AI`, `Calls.CODE`, or null when `calls` was left out (your code answers, if it has `onCallSpeech`). */
    this.calls = calls ?? null;
    /** The settings the bot declares: what `ctx.settings` reads, changed with `technas settings set`. */
    this.settings = Object.freeze(model instanceof Setting && !settings.includes(model) ? [...settings, model] : [...settings]);
    /** The AI model of the bot: its name, the `Setting` that holds it, or null (`Model.FAST`). */
    this.model = model;
    /**
     * The function Technas calls for each event. Already bound: export it as is.
     *
     *   export const handle = bot.handle;
     *
     * @type {(event: object, ctx?: object) => Promise<object>}
     */
    this.handle = (event, ctx) => this.#handle(event, ctx);
    Object.defineProperty(this.handle, "bot", { value: this });
    Object.freeze(this);
  }

  // The model of the bot. A Setting joins the settings of the bot, unless it is already there.
  #checkModel(model, withSdk) {
    if (!withSdk) throw new BotError("invalid_bot", "`model` is the AI model of ctx.technas.llm: write { sdk: true, model: ... }.");
    if (!(model instanceof Setting)) {
      if (typeof model !== "string" || model.trim() === "") {
        throw new BotError("invalid_bot", `\`model\` is a Model, e.g. model: Model.CLAUDE_SONNET_4_6, or a Setting, received ${show(model)}.`);
      }
      return;
    }
    if (model.type !== "string" || [model.default, ...(model.choices ?? [])].some((name) => name.trim() === "")) {
      throw new SettingError(`The setting "${model.name}" holds the model of the bot: its default and its choices are Models, `
        + 'e.g. new Setting("model", { default: Model.FAST, choices: [Model.FAST, Model.CLAUDE_SONNET_4_6] }).');
    }
    const declared = this.#settings.get(model.name);
    if (declared === model) return;
    if (declared) throw new SettingError(`Two settings are named "${model.name}".`);
    if (this.#settings.size >= LIMITS.settings) throw new SettingError(`The bot declares ${this.#settings.size + 1} settings: ${LIMITS.settings} at most.`);
    this.#settings.set(model.name, model);
  }

  /**
   * What the bot does when a person writes. One handler per bot. Return a Reply, or a string.
   *
   * @param {(message: Message, ctx: Context) => Reply | string | Promise<Reply | string>} handler
   */
  onMessage(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onMessage takes a function (message, ctx) => Reply, received ${show(handler)}.`);
    if (this.#onMessage) throw new BotError("invalid_bot", "bot.onMessage is already set: a bot has one message handler. Route inside it, or use bot.onChoice.");
    this.#onMessage = handler;
    return this;
  }

  /**
   * A reminder asked with `ctx.later` is due: what the bot does then. One handler per bot. It answers like
   * `onMessage`: a Reply (or a string), with texts, links, files, choices or a hand-off; or nothing to send
   * nothing. It may call `ctx.later` again.
   *
   *   bot.onMessage((message, ctx) => {
   *     ctx.later({ after: 300, data: { job: startTheJob(message.text) } });
   *     return Reply.text("Je m'en occupe, je reviens vers vous.");
   *   });
   *   bot.onDue(async (due, ctx) => {
   *     const result = await readTheJob(due.data.job);
   *     if (!result) { ctx.later({ after: 60, data: due.data }); return undefined; }   // not ready: once more, later
   *     return Reply.text(`C'est prêt : ${result}.`);
   *   });
   *
   * `ctx.state` is the memory of the conversation, and is kept even when `due.canReply` is false (WhatsApp's 24
   * hours are over, or your team has the conversation): keep the result there and give it at the next message.
   * When this code fails (an error, the time is up, a reply refused), Technas plays it again 2 times at most, after
   * 30 s then 2 min (`due.retry`), only when nothing left: never the same message twice. After 3 failures it is lost:
   * write work that can be done again without harm. Needs
   * `onMessage` (or `onMedia`, `onChoice`).
   *
   * A reminder asked during a call (`ctx.later` in onCallSpeech, for instance) keeps the person on the line: while
   * the call goes on, `due.onCall` is true and the voice SAYS the texts you return; links, files and choices leave
   * by message; a Say works too (`.hangup()`, `.handoff()`). The call is over, or the voice cannot say it: what you
   * return is written, if WhatsApp's 24 hours are open. This code is called once either way (unless it fails). The voice does not
   * tell the person to wait: say it yourself when you ask the reminder, e.g. `new Say("Je regarde, restez en ligne.")`.
   *
   * @param {(due: Due, ctx: Context) => Reply | Say | string | void | Promise<Reply | Say | string | void>} handler
   */
  /**
   * Declare the referral programme of this bot. Each person then has their own link (`ctx.referral.link()`);
   * `ctx.referral.reach(milestone)` rewards the friend who came by a link and the person who shared it, each in
   * `bot.onReferralReward`.
   *
   *   bot.referral(new Referral({ reward: "one free lesson", when: new Milestone("test_done"), cap: new PerMonth(5) }));
   *
   * @param {Referral} programme
   */
  referral(programme) {
    if (!(programme instanceof Referral)) throw new ReferralError('bot.referral(...) takes a Referral: bot.referral(new Referral({ reward, when: new Milestone("test_done"), cap: new PerMonth(5) })).');
    if (this.#referral) throw new ReferralError(`The bot ${this.name} already has a referral programme: one per bot.`);
    this.#referral = programme;
    return programme;
  }

  /**
   * Let a person link the channels they write on into one account.
   *
   *   const bot = new Bot("english_level", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
   *   bot.linkAccounts();
   *
   * Your code then proposes it (`ctx.account.proposeLink()`) and recognises the person everywhere (`ctx.account.id`).
   * Technas writes the messages and checks the code. Opened bot by bot: until then `ctx.account.available` is false.
   * Play it here with `await bot.testLinking()`.
   */
  linkAccounts() {
    this.#linksAccounts = true;
    return this;
  }

  /**
   * People who link their channels, played here with no network (`technas/linking`, `LinkingRehearsal`):
   *
   *   const play = await bot.testLinking();
   *   const { code } = await play.write("link my accounts", { on: Channel.WHATSAPP });
   *   await play.write(code, { on: Channel.TELEGRAM });
   *   await play.confirm({ on: Channel.TELEGRAM });
   *   play.account({ on: Channel.WHATSAPP }).linked;      // true
   *
   * @returns {Promise<import("./linking.mjs").LinkingRehearsal>}
   */
  async testLinking() {
    this.#checkLinking();
    if (!this.#linksAccounts) throw new BotError("invalid_bot", `The bot ${this.name} does not link accounts: add bot.linkAccounts().`);
    // Loaded here only: this file travels ALONE in a deployed bot, where testLinking is never played.
    const { LinkingRehearsal } = await import("./linking.mjs");
    return new LinkingRehearsal(this);
  }

  #checkLinking() {
    if (this.#linksAccounts && this.channels.length < 2) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.linkAccounts() and one channel: there is nothing to link. `
        + `Declare another one, new Bot("${this.name}", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] }).`);
    }
  }

  /**
   * Declare the listing of this bot (`technas/listing`): what a store shows of it. Returns it.
   *
   *   import { Category, Listing, Publisher, Texts } from "technas/listing";
   *   bot.listing(new Listing({ slug: "my-bot", name: "My bot", icon: "https://example.com/icon.png",
   *     tagline: new Texts({ fr, en, pt, es, de, it }), description: new Texts({ fr, en, pt, es, de, it }),
   *     category: Category.EDUCATION, publisher: new Publisher("My company") }));
   *
   * `technas deploy` sends it; `technas list` shows the link and the QR code of the bot. A listing is born a draft:
   * nothing here publishes it. Once per bot. `bot.fiche(new Fiche({...}))` in French.
   *
   * @param {object} declared a Listing of technas/listing
   */
  listing(declared) {
    // The classes live in technas/listing, which travels next to this file only when the bot imports it.
    if (!declared || declared[Symbol.for("technas.listing")] !== true || typeof declared.toWire !== "function") {
      throw new BotError("invalid_bot", 'bot.listing(...) takes a Listing: import { Listing } from "technas/listing", then bot.listing(new Listing({ slug: "my-bot", ... })).');
    }
    if (this.#listing) throw new BotError("invalid_bot", `The bot ${this.name} already declares its listing: once per bot.`);
    this.#listing = declared;
    return declared;
  }

  /**
   * Declare the credits of this bot (`technas/credits`): what each activity costs, the packs sold, the free uses.
   * Returns it. Each turn then reads `ctx.credits`.
   *
   *   import { Credits, Free, Pack } from "technas/credits";
   *   bot.credits(new Credits({ prices: { lesson: 5, exam: 60 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })],
   *     free: [Free.daily("lesson")] }));
   *   const charge = ctx.credits.charge("exam");          // in a handler, BEFORE the activity
   *
   * Declares the setting of the prices (`credits_prix`, or the name in `new Credits({ priceSetting })`; a setting of
   * yours with that name is kept). Once per bot.
   *
   * @param {object} declared a `Credits` of `technas/credits`
   */
  credits(declared) {
    if (declared?.[CREDITS_MARK] !== true) {
      throw new BotError("invalid_credits", 'bot.credits(...) takes a Credits: import { Credits } from "technas/credits", then bot.credits(new Credits({ prices: { lesson: 5 } })).');
    }
    if (this.#credits) throw new BotError("invalid_credits", `The bot ${this.name} already declares its credits: once per bot.`);
    const added = declared.settings().filter((setting) => !this.#settings.has(setting.name));
    if (this.#settings.size + added.length > LIMITS.settings) {
      throw new BotError("invalid_credits", `The bot already declares ${LIMITS.settings} settings: free one, or name one of yours in new Credits({ priceSetting }).`);
    }
    for (const setting of added) this.#settings.set(setting.name, setting);
    this.#credits = declared;
    return declared;
  }

  /**
   * Declare what this bot sells (`technas/sales`), and whether each product is digital:
   *
   *   import { Kind, Product } from "technas/sales";
   *   bot.sell([new Product("exam", "Mock exam", { description: "A full exam, corrected.", stars: 77 }),
   *     new Product("book", "Workbook", { kind: Kind.OBJECT })], { support: "help@example.com", terms: "https://example.com/terms" });
   *
   * Then `ctx.sales.request("exam").reply` asks for the payment, with the means this channel allows. `support` and
   * `terms` are required for Telegram Stars. The packs of `bot.credits` that have a price in Stars are products too:
   * `bot.sell([], { support, terms })` is then enough. Once per bot.
   */
  sell(products, options) {
    const { support = null, terms = null } = isObject(options) ? options : {};
    if (!Array.isArray(products) || products.some((one) => !one?.[SALES_MARK])) {
      throw new BotError("invalid_sale", 'bot.sell([new Product(…), …], { support, terms }) takes a list of Product: import { Product } from "technas/sales".');
    }
    if (this.#sold) throw new BotError("invalid_sale", `The bot ${this.name} already declares what it sells: one bot.sell([…]) with every product.`);
    const kit = products[0]?.[SALES_MARK] ?? null;
    if (kit) new kit.Sales(products, support, terms);      // a mistake throws here, not at the deploy
    this.#sold = { products: [...products], support, terms, kit };
    return this;
  }

  // Everything on sale, or null: the products of bot.sell and the packs of credits (in Stars, and in money for a bot of
  // Technas Chat). { declared, kit }
  #sales() {
    const packs = this.#credits?.starProducts?.(this.language, this.channels.includes(Channel.TECHNAS_CHAT)) ?? [];
    const kit = this.#sold?.kit ?? packs[0]?.[SALES_MARK] ?? null;
    if (!kit) return null;
    return { kit, packs, declared: new kit.Sales([...(this.#sold?.products ?? []), ...packs], this.#sold?.support ?? null, this.#sold?.terms ?? null) };
  }

  // What ctx.sales reads. A local trial costs nothing: the switch of Technas is not needed (`handle` marks a real event).
  #salesOf(event, raw) {
    const sales = this.#sales();
    const local = raw?.callLabel === undefined;
    return sales && { ...sales, stars: event?.sales?.stars ?? (local ? "open" : "stars_off"), technasChat: event?.sales?.technas_chat ?? (local ? "open" : ""),
      test: event?.sales?.technas_chat_test === true || Boolean(local) };
  }

  /**
   * A payment is received, in Telegram Stars or in money in Technas Chat: deliver here. Answers like `bot.onMessage`, or returns nothing.
   *
   *   bot.onPaid((sale, ctx) => {
   *     ctx.profile.exams = (ctx.profile.exams ?? 0) + 1;
   *     return Reply.text(`Paid. ${sale.title} is yours.`);
   *   });
   *
   * Called once per payment, and again (after 30 seconds, 2 minutes, then up to every hour) only when your code failed.
   * A pack of `bot.credits` is credited before this runs, once: without `bot.onPaid` the person is told their new
   * balance. `ctx.later` and `ctx.callback` do not work here.
   */
  onPaid(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onPaid takes a function (sale, ctx) => Reply or nothing, received ${show(handler)}.`);
    if (this.#onPaid) throw new BotError("invalid_bot", "bot.onPaid is already set: a bot has one. Branch inside it on sale.product.");
    this.#onPaid = handler;
    return this;
  }

  /**
   * A payment in Telegram Stars was given back (`t.functions.sales.refund(…)`, or by Telegram): take back what
   * `bot.onPaid` gave. A pack of credits leaves the balance by itself, before this runs.
   */
  onRefunded(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onRefunded takes a function (sale, ctx) => Reply or nothing, received ${show(handler)}.`);
    if (this.#onRefunded) throw new BotError("invalid_bot", "bot.onRefunded is already set: a bot has one.");
    this.#onRefunded = handler;
    return this;
  }

  // "sale.paid" or "sale.refunded": the pack moves the balance, then the handler answers.
  async #answerSale(event, raw) {
    const paid = event.type === SALE_PAID;
    const sales = this.#sales();
    const handler = paid ? this.#onPaid : this.#onRefunded;
    if (!sales) throw new BotError("no_handler", `The bot ${this.name} received a payment and sells nothing: add bot.sell([new Product(…)], { support, terms }) and bot.onPaid.`);
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, timezone: event.timezone ?? this.timezone, language: event.language ?? this.language, now: event.now, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    const sale = new sales.kit.Sale(event);
    const credited = this.#credits?.starProducts ? ctx.credits[SALES_MARK](sale, paid) : null;
    if (!handler && credited === null && paid) {
      throw new BotError("no_handler", `The bot ${this.name} received a payment and has no bot.onPaid: add one, it delivers.`);
    }
    const { reply, wire } = comeBack(handler ? await handler(sale, ctx) : credited, false, `The ${paid ? "onPaid" : "onRefunded"} handler`, "sale");
    return { sale, reply, wire: this.#withLater(wire, [], [], { keys: [], all: false }, ctx), state: stateOf(ctx.state), profiled: await profileAfter(ctx) };
  }

  /**
   * Play a payment in Telegram Stars, here, without money: what `bot.onPaid` answers. With `sender: "tc-…"` (a
   * `message.sender` of Technas Chat): a payment in money, in Technas Chat.
   *
   *   const asked = await bot.testMessage("buy", { channel: Channel.TELEGRAM });
   *   const paid = await bot.testPaid(asked.reply.payment, { state: asked.state });     // or bot.testPaid("exam", { data })
   *   const again = await bot.testPaid("exam", { profile: paid.profile });              // the same payment (same id): no effect
   *   const back = await bot.testRefunded("exam", { profile: paid.profile });
   *
   * @returns {Promise<DueResult>}
   */
  async testPaid(product, options = {}) {
    return this.#playSale(SALE_PAID, "testPaid", product, options);
  }

  /** Play a payment given back: what `bot.onRefunded` answers. Same options as `testPaid`. @returns {Promise<DueResult>} */
  async testRefunded(product, options = {}) {
    return this.#playSale(SALE_REFUNDED, "testRefunded", product, options);
  }

  async #playSale(type, method, product, options) {
    if (!isObject(options)) throw new BotError("invalid_event", `${method}: the options are an object, e.g. { data: { level: "B1" } }, received ${show(options)}.`);
    const { id = "sale-test", state = {}, sender = "telegram-7000000001", name = "Test", secrets = {}, now, log = () => {}, technas, settings, profile } = options;
    if (!isPlain(state)) throw new StateError(`${method}: \`state\` is a plain object, received ${show(state)}.`);
    const wanted = product?.kind === "payment" ? product.product : product;
    const data = options.data ?? (product?.kind === "payment" ? product.data : null) ?? {};
    const found = this.#sales()?.declared.find(wanted) ?? null;
    const inChat = String(sender).startsWith("tc-");
    if (!found || !(inChat ? found.inMoney : found.stars !== null)) {
      throw new BotError("invalid_sale", `${method}(${show(wanted)}): a product of bot.sell with a price in ${inChat ? "cfa or eur" : "Stars"} (or the id of a pack).`);
    }
    const price = !inChat ? { amount: found.stars, currency: "XTR", method: "telegram_stars", charge_id: "test" }
      : { ...(found.cfa === null ? { amount: found.eur.toFixed(2), currency: "EUR" } : { amount: String(found.cfa), currency: "XOF" }), method: "technas_pay", charge_id: "" };
    const moment = Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000);
    const answer = await this.#answerSale({ type, channel: inChat ? Channel.TECHNAS_CHAT : Channel.TELEGRAM, from: sender, name, language: this.language, timezone: this.timezone, now: moment,
      state, profile: testProfile(profile, method), payment: { id, product: found.id, title: found.name, ...price, data, test: true, paid_at: moment, refunded_at: type === SALE_REFUNDED ? moment : null } },
    { [TRIAL]: true, version: 0, secrets, log, technas, settings: this.#testSettings(settings, method), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    return new DueResult(answer.reply, true, answer.state, [], [], null, undefined, answer.profiled.profile);
  }

  /** `bot.listing`, in French. */
  fiche(declared) {
    return this.listing(declared);
  }

  /**
   * A reward of the referral programme falls, for the person of this run. Answers like `bot.onDue`.
   *
   *   bot.onReferralReward((reward, ctx) => {
   *     ctx.profile.lessons = (ctx.profile.lessons ?? 0) + 1;
   *     return Reply.text(reward.role === ReferralRole.REFERRER ? "Your friend finished the test: one free lesson!" : "Welcome gift: one free lesson!");
   *   });
   *
   * @param {(reward: ReferralReward, ctx: Context) => Reply | string | void | Promise<Reply | string | void>} handler
   */
  onReferralReward(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", "bot.onReferralReward takes a function: (reward, ctx) => Reply.text(\"...\").");
    if (this.#onReferralReward) throw new BotError("invalid_bot", "bot.onReferralReward is already set: a bot has one. Branch inside it on reward.role.");
    this.#onReferralReward = handler;
    return this;
  }

  onDue(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onDue takes a function (due, ctx) => Reply or nothing, received ${show(handler)}.`);
    if (this.#onDue) throw new BotError("invalid_bot", "bot.onDue is already set: a bot has one reminder handler. Branch inside it on due.data, e.g. due.data.kind.");
    this.#onDue = handler;
    return this;
  }

  /**
   * Runs this function on a schedule, with nobody behind it (a report, cleaning `ctx.db`, a message to the people
   * who wrote today).
   *
   *   bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: "morning" }, async (run, ctx) => {
   *     const old = await ctx.db.collection("sessions").delete(new Where({ day: new Lt(run.scheduled.isoDate) }));
   *     ctx.log(`${old} sessions removed`);
   *   });
   *
   * The function receives a `ScheduledRun` (`.name`, `.scheduled`, `.late`, `.retry`, `.id`) and the `Context`; it
   * returns nothing. `ctx.db`, `ctx.settings`, `ctx.secret` work; there is no `ctx.state` (nobody).
   * `ctx.send(number, reply)` writes to people whose 24 hours of WhatsApp are open. Technas plays each run once,
   * plays it again twice after a failure (`run.retry`), does not catch up a run missed by more than an hour, and
   * writes each one in `technas logs`. `name`: the name of the function when it has one
   * (`bot.onSchedule(schedule, async function morning(run, ctx) { … })`), 1 to 32 of a-z 0-9 _. 5 tasks per bot,
   * each 15 minutes apart at least.
   *
   * @param {Schedule} schedule
   * @param {{ name?: string } | ((run: ScheduledRun, ctx: Context) => void | Promise<void>)} optionsOrHandler
   * @param {(run: ScheduledRun, ctx: Context) => void | Promise<void>} [handler]
   */
  onSchedule(schedule, optionsOrHandler, handler) {
    const example = "bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: \"morning\" }, (run, ctx) => { ... })";
    if (!(schedule instanceof Schedule)) throw new BotError("invalid_bot", `bot.onSchedule takes a Schedule first, received ${show(schedule)}: ${example}.`);
    const options = typeof optionsOrHandler === "function" ? {} : optionsOrHandler;
    const run = typeof optionsOrHandler === "function" ? optionsOrHandler : handler;
    if (!isObject(options) || Object.keys(options).some((key) => key !== "name")) {
      throw new BotError("invalid_bot", `bot.onSchedule takes a Schedule, then { name } (or nothing), then the function: ${example}.`);
    }
    if (typeof run !== "function") throw new BotError("invalid_bot", `bot.onSchedule takes a function (run, ctx) => { ... } last, received ${show(run)}: ${example}.`);
    const name = options.name ?? run.name;
    if (typeof name !== "string" || !SCHEDULE_NAME_RE.test(name)) {
      throw new BotError("invalid_bot", `The name of a scheduled task is 1 to ${LIMITS.scheduleName} of a-z, 0-9 and _, starting with a letter, received ${show(name)}: ${example}.`);
    }
    if (this.#schedules.has(name)) throw new BotError("invalid_bot", `Two scheduled tasks are named "${name}": give one { name: "..." }.`);
    if (this.#schedules.size >= LIMITS.schedules) throw new BotError("invalid_bot", `A bot has ${LIMITS.schedules} scheduled tasks at most: run two things in one task.`);
    checkSchedule(schedule, name, this.timezone);
    this.#schedules.set(name, { schedule, handler: run });
    return this;
  }

  /** The scheduled tasks of this bot, by name: `{ morning: Schedule }`. */
  get schedules() {
    return Object.freeze(Object.fromEntries([...this.#schedules].map(([name, entry]) => [name, entry.schedule])));
  }

  /**
   * A return address asked with `ctx.callback` was called by your server, or expired: what the bot does then.
   * One handler per bot. It answers like `onDue`: a Reply (or a string), or nothing to send nothing. It may call
   * `ctx.later`, `ctx.callback` and `ctx.cancel` again.
   *
   *   bot.onMessage(async (message, ctx) => {
   *     const job = ctx.callback({ expires: 3600, data: { doc: "a1" } });
   *     await askThePartner(job.url);                            // their server calls job.url when it is done
   *     return Reply.text("Je m'en occupe, je vous écris dès que c'est prêt.");
   *   });
   *   bot.onCallback((result, ctx) => {
   *     if (result.expired) return Reply.text("Cela n'a pas abouti. Réessayez plus tard.");   // nobody called in time
   *     return Reply.text(`C'est prêt : ${result.body.link}`);
   *   });
   *
   * `ctx.state` is kept even when `result.canReply` is false: keep the result there and give it at the next
   * message. An address takes one call; when this code fails, it is played again as a reminder is (`result.retry`, the
   * body is kept), and nothing is sent twice. Needs
   * `onMessage` (or `onMedia`, `onChoice`). Asked during a call, the answer is said while the person is on the
   * line (`result.onCall`), as for `onDue`.
   *
   * @param {(result: CallbackResult, ctx: Context) => Reply | Say | string | void | Promise<Reply | Say | string | void>} handler
   */
  onCallback(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onCallback takes a function (result, ctx) => Reply or nothing, received ${show(handler)}.`);
    if (this.#onCallback) throw new BotError("invalid_bot", "bot.onCallback is already set: a bot has one handler of return addresses. Branch inside it on result.data, e.g. result.data.kind.");
    this.#onCallback = handler;
    return this;
  }

  /**
   * WhatsApp says what became of a message the bot sent with `.track(key)`: what the bot does then.
   *
   *   bot.onMessage((message, ctx) => {
   *     ctx.state.askedAt = Math.floor(ctx.now().date.getTime() / 1000);
   *     return Reply.text("Question 1 :").choices("Your answer?", { a: "A", b: "B" }).track("q1");
   *   });
   *   bot.onStatus([StatusKind.READ], (status, ctx) => {            // only READ: one run per message, not three
   *     ctx.state.readAt = Math.floor(status.at.getTime() / 1000);
   *   });
   *
   * `bot.onStatus(handler)` alone receives the four kinds (`SENT`, `DELIVERED`, `READ`, `FAILED`); name the ones you
   * need, each kind is one run of your code per tracked message. The handler returns nothing: nothing is sent to the
   * person; keep what you learn in `ctx.state` (merged with what a message changes meanwhile).
   * `READ` may never come: a person who turned read receipts off sends none, and nobody can tell. Never wait for it:
   * measure from the moment you answered when it is missing. Needs `onMessage` (or `onMedia`, `onChoice`). One
   * `onStatus` per bot.
   *
   * @param {string[] | ((status: Status, ctx: Context) => void | Promise<void>)} kindsOrHandler
   * @param {(status: Status, ctx: Context) => void | Promise<void>} [handler]
   */
  /**
   * The envelope of the account crossed one of these thresholds (`Threshold.percent(20)`, `Threshold.messages(100)`,
   * from "technas/limits"; `Seuil.pourcentage(20)` in French). Each fires once a month, and again after a top-up;
   * the Console shows it too. What the handler returns is sent to nobody. One to five thresholds.
   *
   *     bot.onEnvelope(Threshold.percent(20), Threshold.messages(100), (alert, ctx) => ctx.log(`${alert.remaining} left`));
   */
  onEnvelope(...args) {
    const handler = args.pop();
    const ok = (t) => t !== null && typeof t === "object" && (t.kind === "percent" || t.kind === "messages") && typeof t.toWire === "function";
    if (typeof handler !== "function" || !args.length || args.length > 5 || !args.every(ok)) {
      throw new BotError("invalid_bot", "bot.onEnvelope(Threshold.percent(20), (alert, ctx) => ...): one to five Threshold objects, then the handler. Never a number or a plain object.");
    }
    if (this.#onEnvelope) throw new BotError("invalid_bot", "A bot has ONE bot.onEnvelope: give it every threshold.");
    this.#onEnvelope = { thresholds: args, handler };
    return this;
  }

  /**
   * The limits YOU put on the bot, and the text a person gets past one. The rules first, the options last:
   *
   *     bot.limits(new PerUser({ messages: 50, per: Period.DAY }),                    // messages of each person
   *       new PerUser({ calls: 3, per: Period.DAY }), new PerUser({ callMinutes: 60, per: Period.MONTH }),
   *       new PerBot({ callMinutes: 2000, per: Period.MONTH }),                       // every call of the bot together
   *       new MaxCallDuration({ minutes: 10 }),                                       // one call, 30 minutes at most
   *       { callAlerts: [80, 95], callMessage: new LimitMessage("See you {reprise}.") });
   *
   * One limit per measure, scope and period. For calls you LOWER the caps of Technas, never raise them (`LIMIT_CAPS`).
   * Past a limit the message or the call does not reach your handlers: `bot.onLimit` receives it, or the person gets
   * `message` (written) or `callMessage` (said by the voice, then written when WhatsApp's 24 hours are open), or the
   * default sentence of Technas. `callAlerts`: up to five percentages (1 to 99) where `bot.onLimitNear` is told.
   * `{ message }` alone puts your text on the protection Technas puts on each person; `abuseMessage`
   * (`messageAntiAbus`): your text at the anti-abuse cap of Technas, once a day. `{reprise}` in a text becomes the time
   * the person may come back. A text is said as it is to everybody; `LimitMessage.perLanguage(...)` gives one text per
   * language of the person, for `message` and `callMessage` (never `abuseMessage`).
   * `ctx.limits.grant(person, { ... })` lifts a limit for one person.
   */
  limits(...rules) {
    const options = isPlain(rules[rules.length - 1]) ? rules.pop() : {};
    const unknown = Object.keys(options).find((key) => !["message", "abuseMessage", "messageAntiAbus", "callAlerts", "callMessage"].includes(key));
    if (unknown) throw new BotError("invalid_bot", `bot.limits(..., { ${unknown} }): the options are message, abuseMessage, callAlerts and callMessage.`);
    const { message, callAlerts, callMessage } = options;
    const isMessage = (m) => m instanceof LimitMessage;
    const abuse = options.abuseMessage ?? options.messageAntiAbus;
    const rest = rules.length > 0 || message !== undefined || callAlerts !== undefined || callMessage !== undefined;
    if (abuse !== undefined) {
      // Your text at the anti-abuse cap of Technas (500 a day), once a day; the cap itself is not yours to change.
      if (!isMessage(abuse) || abuse.times !== 1) {
        throw new BotError("invalid_bot", "bot.limits({ abuseMessage: new LimitMessage(\"...\") }): a LimitMessage sent once a day (times 1), never a bare text.");
      }
      if (abuse.isPerLanguage) {
        throw new BotError("invalid_bot", "bot.limits({ abuseMessage }): the anti-abuse text is ONE text, new LimitMessage(\"...\"), said as it is to everybody. "
          + "LimitMessage.perLanguage(...) is for message and callMessage only.");
      }
      this.#abuseMessage = abuse;
      if (!rest) return this;
    }
    if (!rest || (message !== undefined && !isMessage(message))) {
      throw new BotError("invalid_bot", "bot.limits({ message: new LimitMessage(\"...\", { times: 1 }) }): a LimitMessage, never a bare text. "
        + "Or limits: bot.limits(new PerUser({ calls: 3, per: Period.DAY })).");
    }
    if (this.#limited) throw new BotError("invalid_bot", "bot.limits(...) is called once, with every limit.");
    if (callMessage !== undefined && !isMessage(callMessage)) {
      throw new BotError("invalid_bot", "bot.limits(..., { callMessage: new LimitMessage(\"... {reprise}\") }): a LimitMessage, never a bare text.");
    }
    if (callAlerts !== undefined && (!Array.isArray(callAlerts) || !callAlerts.length || callAlerts.length > MAX_CALL_ALERTS
      || new Set(callAlerts).size !== callAlerts.length || callAlerts.some((a) => !Number.isInteger(a) || a < 1 || a > 99))) {
      throw new BotError("invalid_bot", `bot.limits(..., { callAlerts: [80, 95] }): one to ${MAX_CALL_ALERTS} different whole numbers from 1 to 99, in percent of each call limit (got ${show(callAlerts)}).`);
    }
    const seen = new Set();
    const messages = [];
    const calls = [];
    let duration = null;
    for (const rule of rules) {
      if (rule instanceof MaxCallDuration) {
        if (duration !== null) throw new BotError("invalid_bot", "bot.limits: one MaxCallDuration at most.");
        duration = rule.minutes;
        continue;
      }
      if (!(rule instanceof PerUser) && !(rule instanceof PerBot)) {
        throw new BotError("invalid_bot", `bot.limits takes PerUser, PerBot and MaxCallDuration objects, then the options (got ${show(rule)}): `
          + "bot.limits(new PerUser({ calls: 3, per: Period.DAY })). Never a number or a plain object.");
      }
      const measure = rule.messages !== null ? "messages" : rule.calls !== null ? "calls" : "callMinutes";
      const key = `${measure} ${rule.scope} ${rule.per}`;
      if (seen.has(key)) {
        throw new BotError("invalid_bot", `bot.limits: one limit of ${measure} per ${rule.per} for ${rule.scope === LimitScope.BOT ? "the bot" : "a person"}, not two.`);
      }
      seen.add(key);
      (measure === "messages" ? messages : calls).push(rule);
    }
    const added = new Map();
    for (const limit of messages) {
      if (limit.setting === null) continue;           // adjustable: false, fixed in the code
      if (this.#settings.has(limit.setting) || added.has(limit.setting)) {
        throw new SettingError(`The setting "${limit.setting}" already exists: the limit of messages per ${limit.per} declares it. Rename yours, or write new PerUser({ ..., setting: "another_name" }).`);
      }
      added.set(limit.setting, new Setting(limit.setting, { default: limit.messages, description: `Messages per person per ${limit.per}` }));
    }
    if (this.#settings.size + added.size > LIMITS.settings) {
      throw new SettingError(`The bot would declare ${this.#settings.size + added.size} settings, ${LIMITS.settings} at most (each limit of messages is one; new PerUser({ ..., adjustable: false }) takes none).`);
    }
    for (const [name, setting] of added) this.#settings.set(name, setting);
    this.#limited = true;
    this.#limitMessage = message ?? null;
    this.#messageLimits = messages;
    this.#callRules = calls;
    this.#callAlerts = callAlerts ? [...callAlerts].sort((a, b) => a - b) : [];
    if (calls.length || duration !== null || callAlerts || callMessage) {
      this.#callLimits = {
        ...(calls.length ? { limites: calls.map((limit) => limit.toWire()) } : {}),
        ...(duration !== null ? { duree_max_min: duration } : {}),
        ...(callAlerts ? { alertes: this.#callAlerts } : {}),
        ...(callMessage ? { mot: callMessage.toWire() } : {}),
      };
    }
    return this;
  }

  /**
   * A message or a call went past a limit and was not served. Return what the person gets, a `Reply` (texts, a pay
   * link, buttons), or nothing to send nothing:
   *
   *     bot.onLimit((hit, ctx) => {
   *       if (!hit.first) return null;                                        // said once this period: quiet now
   *       if (hit.channel === Channel.CALL) return Reply.text(`No more calls for now. Call me again ${hit.localResume()}.`);
   *       return Reply.text(`You used your ${hit.messages} messages. Write again ${hit.localResume()}.`);
   *     });
   *
   * Called at EACH refusal (`hit.first` is true for the first of the period), for the limits you declared and for the
   * ones Technas keeps. A refused call was answered by the voice, which said the text and hung up; what you return is
   * WRITTEN to the person, only when WhatsApp's 24 hours are open. `ctx.limits.grant(hit.sender, { calls: 1 })` lifts
   * the limit. One `onLimit` per bot: branch on `hit.channel`, `hit.scope`, `hit.period`.
   */
  onLimit(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", "bot.onLimit((hit, ctx) => Reply.text(\"...\")): a function.");
    if (this.#onLimit) throw new BotError("invalid_bot", "A bot has ONE bot.onLimit: branch inside it on hit.channel, hit.scope or hit.period.");
    this.#onLimit = handler;
    return this;
  }

  /**
   * A limit of calls is nearly reached: it crossed one of the percentages of `bot.limits(..., { callAlerts: [80, 95] })`.
   * Each alert fires once per limit and per period. What the handler returns is sent to nobody.
   *
   *     bot.onLimitNear((near, ctx) => ctx.log(`${near.percent} %: ${near.remaining} left until ${near.resetsAt.toISOString()}`));
   */
  onLimitNear(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", "bot.onLimitNear((near, ctx) => { ... }): a function.");
    if (this.#onLimitNear) throw new BotError("invalid_bot", "A bot has ONE bot.onLimitNear: branch inside it on near.scope or near.percent.");
    this.#onLimitNear = handler;
    return this;
  }

  /**
   * The countries the bot serves, read on the calling code of the person (the table of the prices):
   * `bot.countries(new Allowed(Country.TG, Country.BJ), new MaxPricePerMessage({ eur: 0.01 }), { message })`.
   * A message from a country refused never reaches onMessage and is logged (`pays.refuse`); the person gets an apology
   * that names their country in their language, once a day, at the price of that country. Your own text:
   * `{ refusalMessage: new CountryMessage("We only deliver in Togo, not in {country}.") }`; none: `CountryMessage.silent()`.
   * In French: `bot.pays(new Autorises(Pays.TG), { messageDeRefus: new MessageDePays("…{pays}…") })`.
   * `t.functions.setCountries(name, ...)` changes it without deploying. `bot.pays(new Autorises(Pays.TG))` in French.
   */
  countries(...args) {
    const last = args[args.length - 1];
    const options = last && !Array.isArray(last?.countries) && last.eur === undefined && typeof last === "object" ? args.pop() : {};
    if (this.#countries) throw new BotError("invalid_bot", "bot.countries(...) is called once, with every rule.");
    const wire = {};
    for (const rule of args) {
      const name = rule?.constructor?.name;
      if (Array.isArray(rule?.countries) && ["Allowed", "Autorises", "Blocked", "Interdits"].includes(name)) {
        if (wire.autorises || wire.interdits) throw new BotError("invalid_bot", "One Allowed(...) OR one Blocked(...), not both.");
        wire[["Allowed", "Autorises"].includes(name) ? "autorises" : "interdits"] = rule.countries.map(String);
      } else if (typeof rule?.eur === "number" && ["MaxPricePerMessage", "PrixMaxParMessage"].includes(name)) {
        wire.prix_max_ueur = Math.round(rule.eur * 1_000_000);
      } else if (typeof rule?.eur === "number" && ["MaxPricePerMinute", "PrixMaxParMinute"].includes(name)) {
        // The same rule for a CALL: a country whose minute costs more is refused (the voice says the apology, then hangs up).
        wire.prix_max_minute_ueur = Math.round(rule.eur * 1_000_000);
      } else {
        throw new BotError("invalid_bot", "bot.countries(new Allowed(Country.TG)): Allowed, Blocked, MaxPricePerMessage or MaxPricePerMinute objects, never a bare text.");
      }
    }
    if (!Object.keys(wire).length) throw new BotError("invalid_bot", "bot.countries(new Allowed(Country.TG)): at least one rule.");
    const refusal = options.refusalMessage ?? options.messageDeRefus;
    if (refusal !== undefined && options.message !== undefined) {
      throw new BotError("invalid_bot", "bot.countries(..., { refusalMessage: new CountryMessage(\"...\") }): one message, not two.");
    }
    if (refusal !== undefined && !(refusal instanceof CountryMessage)) {
      throw new BotError("invalid_bot", "bot.countries(..., { refusalMessage: new CountryMessage(\"...{country}...\") }): a CountryMessage, never a bare text.");
    }
    const message = refusal ?? options.message;
    if (message !== undefined) {
      if (!message || typeof message.toWire !== "function") {
        throw new BotError("invalid_bot", "bot.countries(..., { refusalMessage: new CountryMessage(\"...\") }): never a bare text.");
      }
      if (message.isPerLanguage) {
        throw new BotError("invalid_bot", "bot.countries(..., { message }): the text to a refused country is ONE text, new CountryMessage(\"...\"), said as it is to everybody. "
          + "LimitMessage.perLanguage(...) is for message and callMessage of bot.limits only.");
      }
      wire.mot = message.toWire();
    }
    this.#countries = wire;
    return this;
  }

  /** `bot.countries` in French: `bot.pays(new Autorises(Pays.TG, Pays.BJ))`. */
  pays(...args) { return this.countries(...args); }

  /**
   * How long Technas waits for the person to stop typing, then hands the bot their messages ONCE:
   * `bot.groupBursts(new BurstGrouping({ waitS: 3 }))`. Three bubbles in a row, or five photos forwarded at once,
   * reach onMessage as one Message: `message.texts`, `message.medias`. Without this call Technas waits 2.5 seconds;
   * `new BurstGrouping({ waitS: 0 })` hands each message at once. `bot.regrouper(new Regroupement({ attenteS: 3 }))`
   * in French.
   */
  groupBursts(grouping) {
    if (!["BurstGrouping", "Regroupement"].includes(grouping?.constructor?.name) || typeof grouping.waitS !== "number") {
      throw new BotError("invalid_bot", "bot.groupBursts(new BurstGrouping({ waitS: 3 })): a BurstGrouping, never a bare number.");
    }
    if (this.#bursts) throw new BotError("invalid_bot", "bot.groupBursts(...) is called once.");
    this.#bursts = { attente_s: grouping.waitS };
    return this;
  }

  /** `bot.groupBursts` in French: `bot.regrouper(new Regroupement({ attenteS: 3 }))`. */
  regrouper(regroupement) { return this.groupBursts(regroupement); }

  /**
   * How a keypad entry ends during a call, and the sound of a key, for this bot:
   *
   *   bot.keypad(new Keypad({ maxKeys: 1 }));                          // a menu, a quiz: one key is the answer, at once
   *   bot.keypad(new Keypad({ maxKeys: 1, sound: KeySound.SOFT }));
   *
   * Without this call, an entry ends on #, after 3 seconds without a key or at 32 keys, and each key clicks.
   * `bot.clavier(new Clavier({ touchesMax: 1 }))` in French.
   *
   * @param {Keypad} keypad
   */
  keypad(keypad) {
    if (!(keypad instanceof Keypad)) {
      throw new BotError("invalid_bot", `bot.keypad(new Keypad({ maxKeys: 1 })): a Keypad, never a bare number, received ${show(keypad)}.`);
    }
    if (this.#keypad) throw new BotError("invalid_bot", "bot.keypad(...) is called once.");
    this.#keypad = keypad;
    return this;
  }

  /** `bot.keypad` in French: `bot.clavier(new Clavier({ touchesMax: 1 }))`. */
  clavier(clavier) { return this.keypad(clavier); }

  /**
   * The personalities a person can pick (1 to 8 `Persona`), and the one used before any pick:
   *
   *   bot.personas(new Persona("camille", "Camille", { tone: "Warm." }), new Persona("max", "Max"), { default: "camille" });
   *
   * Technas applies the persona of each person on its own: its tone with the instructions of the AI, its voice, pace and
   * warmth on a call. Your code reads `ctx.persona`; `bot.personaQuestion("…")` offers the list,
   * `ctx.choosePersona(message.choice)` keeps the pick.
   *
   * `default`: the id of one of them, or the `Persona` (the first when left out). `live: true`: a pick made during a call
   * changes the way of speaking at once (`manner` or `warmth`, and in `say.live` the tone at the next `.live(…)`). The
   * voice and the pace stay those of the start of the call. Off by default. Once per bot.
   *
   * @param {...(Persona | { default?: string | Persona, live?: boolean })} given
   */
  personas(...given) {
    const wrong = (said) => new BotError("invalid_bot", said);
    const last = given.at(-1);
    const options = isPlain(last) && !(last instanceof Persona) ? given.pop() : {};
    if (this.#personas.length) throw wrong("bot.personas(...) is called once.");
    if (!given.length || given.length > MAX_PERSONAS || given.some((one) => !(one instanceof Persona))) {
      throw wrong(`bot.personas(new Persona("camille", "Camille"), …) takes 1 to ${MAX_PERSONAS} Persona.`);
    }
    const unknown = Object.keys(options).find((key) => !["default", "live"].includes(key));
    if (unknown) throw wrong(`bot.personas(…, { default, live }): \`${unknown}\` is not one of them.`);
    const ids = given.map((one) => one.id);
    if (new Set(ids).size !== ids.length) throw wrong("Two personas have the same id: each Persona has its own.");
    const { live = false } = options;
    const first = options.default instanceof Persona ? options.default.id : options.default ?? ids[0];
    if (!ids.includes(first)) throw wrong(`bot.personas(…, { default }) is the id of one of them (${ids.join(", ")}), received ${show(first)}.`);
    if (typeof live !== "boolean") throw wrong(`bot.personas(…, { live }) is true or false, received ${show(live)}.`);
    this.#personas = given;
    this.#personaDefault = first;
    this.#personasLive = live;
    return this;
  }

  /**
   * The `Persona` of the person of `ctx`: their pick, else the default; null without personas.
   * @param {Context} ctx
   * @returns {Persona | null}
   */
  personaOf(ctx) {
    const find = (id) => this.#personas.find((one) => one.id === id);
    return find(ctx.persona) ?? find(this.#personaDefault) ?? null;
  }

  /**
   * A written question with one button per persona (a list beyond 3):
   * `return bot.personaQuestion("Who should talk with you?")`. Keep the pick with `ctx.choosePersona(message.choice)`.
   * @param {string} text
   * @returns {Reply}
   */
  personaQuestion(text) {
    if (!this.#personas.length) throw new BotError("invalid_bot", "bot.personaQuestion(...) needs bot.personas(...) first.");
    return Reply.choices(text, ...this.#personas.map((one) => one.choice()));
  }

  /**
   * The same choice on a call: a `Menu` with one key per persona (1, 2, 3…), read with
   * `return bot.personaMenu("Who should talk with you?", { language: Language.EN }).say()`. In `bot.onCallKeys`,
   * `bot.personaForKey(entry.keys)` gives the persona of a key. The voice changes from the next call.
   * @param {string} [intro] the sentence said before the choices
   * @param {ConstructorParameters<typeof Menu>[2]} [options] those of a `Menu`; its ready sentences are French by default
   * @returns {Menu}
   */
  personaMenu(intro = "", options = {}) {
    if (!this.#personas.length) throw new BotError("invalid_bot", "bot.personaMenu(...) needs bot.personas(...) first.");
    return new Menu(intro, this.#personas.map((one, i) => new MenuChoice(String(i + 1), one.name)), options);
  }

  /**
   * The persona of the key typed on a call after `bot.personaMenu` (1, 2, 3…), or null:
   * `const persona = bot.personaForKey(entry.keys); if (persona) ctx.persona = persona;`
   * @param {string} keys
   * @returns {Persona | null}
   */
  personaForKey(keys) {
    const key = String(keys ?? "").trim();
    return /^\d+$/.test(key) ? this.#personas[Number(key) - 1] ?? null : null;
  }

  /**
   * What Technas reads from `ctx.db` as soon as it answers a call (1 to 3 `Preload`):
   * `bot.preload(new Preload("memory", { by: "student" }))`, then `ctx.preloaded("memory")` in a call handler. Once per bot.
   * @param {...Preload} preloads
   */
  preload(...preloads) {
    if (this.#preloads.length) throw new BotError("invalid_bot", "bot.preload(...) is called once.");
    if (!preloads.length || preloads.length > MAX_PRELOADS || preloads.some((one) => !(one instanceof Preload))) {
      throw new BotError("invalid_bot", `bot.preload(new Preload("memory", { by: "student" }), …) takes 1 to ${MAX_PRELOADS} Preload.`);
    }
    if (new Set(preloads.map((one) => one.collection)).size !== preloads.length) throw new BotError("invalid_bot", "bot.preload(...): each collection once.");
    this.#preloads = preloads;
    return this;
  }

  /**
   * A WhatsApp number, an Instagram account or a Facebook page was just connected to this bot with a link (`t.functions.channels.link`, or
   * `technas channels connect`).
   *
   *   bot.onChannelConnected((connected, ctx) => ctx.log(`connected on ${connected.channel}: ${connected.accountName}`));
   *
   * The handler returns nothing: nobody wrote, nothing is sent to anyone. Needs `Channel.INSTAGRAM` or
   * `Channel.MESSENGER` in `new Bot(name, { channels: [...] })`. One per bot.
   */
  onChannelConnected(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onChannelConnected takes a function (connected, ctx) => nothing, received ${show(handler)}.`);
    if (this.#onChannelConnected) throw new BotError("invalid_bot", "bot.onChannelConnected is already set: a bot has one. Branch inside it on connected.channel.");
    this.#onChannelConnected = handler;
    return this;
  }

  onStatus(kindsOrHandler, handler) {
    let kinds = [];
    if (typeof kindsOrHandler === "function" && handler === undefined) {
      handler = kindsOrHandler;
    } else {
      if (!Array.isArray(kindsOrHandler)) {
        throw new BotError("invalid_bot", `bot.onStatus takes the kinds to receive, then a function: bot.onStatus([StatusKind.READ, StatusKind.FAILED], (status, ctx) => { ... }), `
          + `or a function alone to receive all four, received ${show(kindsOrHandler)}.`);
      }
      if (!kindsOrHandler.length) {
        throw new BotError("invalid_bot", "bot.onStatus([], ...) with an empty list: write bot.onStatus((status, ctx) => { ... }) (all four kinds) or name them, "
          + "e.g. bot.onStatus([StatusKind.READ], ...).");
      }
      for (const kind of kindsOrHandler) {
        if (!Object.values(StatusKind).includes(kind)) {
          throw new BotError("invalid_bot", `bot.onStatus([${show(kind)}]): name kinds of StatusKind, e.g. bot.onStatus([StatusKind.READ, StatusKind.FAILED], ...), `
            + "or give the function alone to receive all four.");
        }
        if (kinds.includes(kind)) throw new BotError("invalid_bot", `bot.onStatus names ${show(kind)} twice.`);
        kinds.push(kind);
      }
    }
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onStatus takes a function (status, ctx) => nothing, received ${show(handler)}.`);
    if (this.#onStatus) throw new BotError("invalid_bot", "bot.onStatus is already set: a bot has one status handler. Branch inside it on status.kind and status.key.");
    this.#onStatus = handler;
    this.#statusKinds = Object.freeze(kinds);
    return this;
  }

  /** The kinds `bot.onStatus([...], …)` named, in order; empty when it receives all four (or has no `onStatus`). */
  get statusKinds() {
    return this.#statusKinds;
  }

  /**
   * What the bot does when a person sends a file: a photo, a voice note, a video, a document, a sticker.
   * One handler per bot. `message.media` is the file (`await message.media.download()` gives its bytes),
   * `message.text` its caption. A file that could not reach the bot is a message without a file: it arrives
   * in `onMessage`, with `message.mediaRefused` saying why. Declaring this handler is what makes Technas keep the files
   * people send to this bot (24 hours) and hand them to it. Return a Reply, or a string.
   *
   * @param {(message: Message, ctx: Context) => Reply | string | Promise<Reply | string>} handler
   */
  onMedia(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onMedia takes a function (message, ctx) => Reply, received ${show(handler)}.`);
    if (this.#onMedia) throw new BotError("invalid_bot", "bot.onMedia is already set: a bot has one media handler. Route inside it, on message.media.kind.");
    this.#onMedia = handler;
    return this;
  }

  /** True when the files people send reach this bot: it has `onMedia`, or it was built with `{ media: true }`. */
  get receivesMedia() {
    return this.media || this.#onMedia !== null;
  }

  /**
   * What the bot does when the person picks this choice (see `Reply.choices`). A choice without a
   * handler reaches `onMessage`, with `message.choice` set.
   *
   * @param {string} id the id given to Reply.choices
   * @param {(message: Message, ctx: Context) => Reply | string | Promise<Reply | string>} handler
   */
  onChoice(id, handler) {
    if (typeof id !== "string" || !CHOICE_RE.test(id)) {
      throw new BotError("invalid_bot", `bot.onChoice takes the id of a choice (1 to 40 lowercase letters, digits or underscores), received ${show(id)}.`);
    }
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onChoice("${id}", handler) takes a function (message, ctx) => Reply.`);
    if (this.#onChoice.has(id)) throw new BotError("invalid_bot", `bot.onChoice("${id}") is already set.`);
    this.#onChoice.set(id, handler);
    return this;
  }

  /**
   * A tool the AI of a flow may call. The handler receives the arguments, checked and typed, then ctx.
   * It returns a text, an object, a list, or a ToolResult.
   *
   * @param {string} name a lowercase letter, then 1 to 31 lowercase letters, digits or underscores
   * @param {{ description: string, params?: Record<string, Param> }} definition
   * @param {(args: Record<string, any>, ctx: Context) => unknown} handler
   */
  tool(name, definition, handler) {
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      throw new ToolError(`The name of a tool is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores, e.g. "etat_commande", received ${show(name)}.`);
    }
    if (this.#tools.has(name)) throw new ToolError(`The tool ${name} is declared twice: each tool has its own name.`);
    if (this.timeout > LIMITS.toolsTimeoutMax) {
      throw new ToolError(`A bot with tools has ${LIMITS.toolsTimeoutMax} seconds at most, for the whole bot, messages included `
        + `(the AI is waiting for the tool during a live conversation), and this one has a timeout of ${this.timeout}: `
        + `build it with { timeout: ${LIMITS.toolsTimeoutMax} } or less, or put the tool ${name} in a second bot.`);
    }
    if (this.calls === Calls.AI && this.#tools.size >= LIMITS.callTools) {
      throw new ToolError(`A bot built with calls: Calls.AI has ${LIMITS.callTools} tools at most, the same as in writing (our hand-off to your team comes on top): `
        + `${name} is one too many. Join two tools, or put the others in a second bot.`);
    }
    if (this.#tools.size >= LIMITS.tools) throw new ToolError(`A bot has ${LIMITS.tools} tools at most: ${name} is one too many. Join two tools, or make a second bot.`);
    if (!isObject(definition) || typeof handler !== "function") {
      throw new ToolError(`bot.tool("${name}", { description, params }, handler): a definition, then the function that answers.`);
    }
    const unknown = Object.keys(definition).find((key) => key !== "description" && key !== "params");
    if (unknown) throw new ToolError(`Unknown key \`${unknown}\` in the definition of ${name}: it takes description and params.`);
    const { description, params = {} } = definition;
    const length = typeof description === "string" ? description.trim().length : -1;
    if (length < LIMITS.descriptionMin || length > LIMITS.descriptionMax) {
      throw new ToolError(`The description of ${name} has ${LIMITS.descriptionMin} to ${LIMITS.descriptionMax} characters`
        + `${length >= 0 ? ` (it has ${length})` : ""}: the AI reads it to know when to call the tool.`);
    }
    if (!isPlain(params)) throw new ToolError(`The params of ${name} are an object, e.g. { numero: t.string("Le numéro de la commande") }.`);
    for (const [key, param] of Object.entries(params)) {
      if (!PARAM_RE.test(key)) throw new ToolError(`\`${key}\` is not a parameter name for ${name}: letters, digits and underscores, not starting with a digit.`);
      if (!(param instanceof Param)) {
        throw new ToolError(`The parameter \`${key}\` of ${name} is built with t.string(), t.number(), t.integer(), t.boolean() or t.enum([...]), received ${show(param)}.`);
      }
    }
    const required = Object.keys(params).filter((key) => params[key].required);
    const schema = { type: "object", properties: Object.fromEntries(Object.entries(params).map(([key, param]) => [key, param.toSchema()])),
      ...(required.length ? { required } : {}) };
    const size = JSON.stringify(schema).length;
    if (size > LIMITS.schemaLength) {
      throw new ToolError(`The parameters of ${name} weigh ${size} characters as JSON Schema, ${LIMITS.schemaLength} at most: shorten the descriptions.`);
    }
    this.#tools.set(name, { description: description.trim(), params: { ...params }, schema, handler });
    return this;
  }

  /**
   * Declares the menu of this bot, with its sub-menus, once: Technas leads the person through it. Returns the bot.
   *
   *   import { MenuTree, Option } from "technas/menus";
   *   bot.menu(new MenuTree("Que voulez-vous faire ?", [
   *     new Option("Nos horaires", () => "De 8 h à 18 h."),                         // your function: (pick, ctx) => …
   *     new Option("Mes commandes", new MenuTree("Laquelle ?", [                    // a sub-menu
   *       new Option("La dernière", lastOrder), new Option("Une autre", otherOrder)])),
   *   ]), { calls: true });
   *
   * `written` (true): the menu answers messages, with buttons or a list. Without `bot.onMessage`, any message opens it;
   * with one, only the `words` (["menu"]) do, and `return TREE` from your handler. `calls` (false): true, or a
   * `CallSettings`, answers the calls with it: no `bot.onCall…` is needed, and those you declare keep working.
   *
   * @param {object} tree a MenuTree of `technas/menus`
   * @param {{ written?: boolean, calls?: boolean | object, words?: string[] }} [options]
   */
  menu(tree, options = {}) {
    if (this.#tree) throw new BotError("invalid_bot", "bot.menu(...) is called once: put every choice in one MenuTree, with sub-menus.");
    if (typeof tree?._navigation !== "function") {
      throw new BotError("invalid_bot", "bot.menu(...) takes a MenuTree: import { MenuTree, Option } from \"technas/menus\", then "
        + "bot.menu(new MenuTree(\"Que voulez-vous faire ?\", [new Option(\"Nos horaires\", () => \"De 8 h à 18 h.\")])).");
    }
    const navigation = tree._navigation({ language: this.language, hears: () => this.#onMessage !== null, hook: (event) => this.#hooks.get(event) ?? null }, options);
    if (navigation.calls && this.calls === Calls.AI) {
      throw new BotError("invalid_bot", `The bot ${this.name} has calls: Calls.AI and a menu on calls: in that mode our AI answers the caller. Write calls: Calls.CODE, or keep the menu for writing.`);
    }
    if (navigation.calls && this.timeout > LIMITS.hooksTimeoutMax) {
      throw new BotError("invalid_bot", `The bot ${this.name} has a timeout of ${this.timeout} and a menu on calls: a person waits on the line. Build it with { timeout: ${LIMITS.hooksTimeoutMax} } or less.`);
    }
    this.#tree = navigation;
    return this;
  }

  /** @internal What `technas menus record` reads. */
  get _tree() {
    return this.#tree;
  }

  // The events of calls and of the AI this bot answers: its handlers, and those its menu answers.
  #mayShow(say, where) {
    if (say && say.shown !== null && !this.#shows) {
      throw new ReplyError(`${where} returned .show(...), and the bot ${this.name} does not say it shows images: write bot.callShow() once, under the bot. `
        + "Technas then says canShow in each event of a call, and shows the image in a video call on Technas Chat.");
    }
  }

  #hooked() {
    const led = this.#tree?.calls ? [CALL_START, CALL_SPEECH, CALL_KEYS] : [];
    return Object.keys(HOOKS).filter((event) => this.#hooks.has(event) || led.includes(event));
  }

  /** The names of the tools declared, in order. */
  get tools() {
    return [...this.#tools.keys()];
  }

  #hook(event, handler) {
    const [method, shape] = HOOKS[event];
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.${method} takes a function ${shape}, received ${show(handler)}.`);
    if (this.#hooks.has(event)) throw new BotError("invalid_bot", `bot.${method} is already set: a bot has one ${method} handler. Route inside it.`);
    if (event === CALL_SPEECH && this.calls === Calls.AI) {
      throw new BotError("invalid_bot", "bot.onCallSpeech does not go with calls: Calls.AI: our AI answers the caller, so your code is never asked what to say. "
        + "Remove bot.onCallSpeech, or build the bot with calls: Calls.CODE.");
    }
    if (this.timeout > LIMITS.hooksTimeoutMax) {
      throw new BotError("invalid_bot", `A bot that ${event.startsWith("call.") ? "answers calls" : "steps in around the AI"} has ${LIMITS.hooksTimeoutMax} seconds at most `
        + `(the caller or the AI waits for the answer), and this one has a timeout of ${this.timeout}: build it with { timeout: ${LIMITS.hooksTimeoutMax} } or less.`);
    }
    this.#hooks.set(event, handler);
    return this;
  }

  /**
   * A person calls the number: what the voice says first. Return a Say (or a string), 3 to 400
   * characters, nothing else: no message, no hangup. Without this handler the voice says the greeting
   * of Technas. Needs `onCallSpeech`.
   *
   * @param {(call: CallStart, ctx: Context) => Say | string | Promise<Say | string>} handler
   */
  onCallStart(handler) {
    return this.#hook(CALL_START, handler);
  }

  /**
   * The caller just said something: what the voice answers. Return a Say (or a string), on every path:
   * a call is never silent. `ctx.state` is the same memory as the written messages of this person.
   *
   * @param {(turn: CallTurn, ctx: Context) => Say | string | Promise<Say | string>} handler
   */
  onCallSpeech(handler) {
    return this.#hook(CALL_SPEECH, handler);
  }

  /**
   * The caller pressed keys on the phone: what the voice answers. `turn.keys` is what was pressed ("1234",
   * without the # that ends it), `turn.end` how it ended (a `KeysEnd` constant), `turn.digits` the digits only.
   * Return a Say (or a string), on every path, as for `onCallSpeech`. With `calls: Calls.AI` your code answers
   * the keys and our AI says your sentence; otherwise it needs `onCallSpeech`. Without this handler the keys
   * are not asked for, and a key pressed is ignored.
   *
   * @param {(turn: CallKeys, ctx: Context) => Say | string | Promise<Say | string>} handler
   */
  onCallKeys(handler) {
    return this.#hook(CALL_KEYS, handler);
  }

  /**
   * An image of the camera of the caller, during a VIDEO call. Return nothing, or a Say.
   *
   *   bot.onCallVideo({ every: 5 }, (image, ctx) => {             // or bot.onCallVideo(handler): an image every 5 seconds
   *     if (!candidateLooksAtTheScreen(image.data)) return new Say("Merci de regarder votre écran pendant le test.");
   *   });                                                         // nothing returned: the call goes on
   *
   * When it comes: during a video call only, never an audio one, and only on a channel that carries the camera,
   * which is Technas Chat today. The person agreed, before the call, that the bot sees their camera; without
   * that agreement no image is sent. One image at a time: while your function has not returned, the next image is
   * skipped, not queued. `every`: seconds between two images, a whole number from 1 to 60 (5 when you set nothing).
   *
   * The image is personal data: read it, decide, and do not keep it longer than you need. Never log it, never put it
   * in `ctx.state`; `console.log(image)` never shows it.
   *
   * Return nothing (the usual case), a Say or a string (the voice says the sentence), or `new Say("…").hangup()`.
   * Nothing else: no hand-off, menu, live talk, file, silence or written message here. Needs `onCallSpeech`, or
   * `calls: Calls.AI`.
   *
   * @param {{ every?: number } | ((image: CallVideo, ctx: Context) => Say | string | void | Promise<Say | string | void>)} optionsOrHandler
   * @param {(image: CallVideo, ctx: Context) => Say | string | void | Promise<Say | string | void>} [handler]
   */
  onCallVideo(optionsOrHandler, handler) {
    const [options, declared] = handler === undefined && typeof optionsOrHandler === "function" ? [{}, optionsOrHandler] : [optionsOrHandler, handler];
    const example = `bot.onCallVideo({ every: ${LIMITS.callVideoEvery} }, (image, ctx) => { ... })`;
    if (!isPlain(options)) {
      throw new BotError("invalid_bot", `bot.onCallVideo takes a function, or the options then the function: ${example}, received ${show(options)}.`);
    }
    const every = options.every;
    if (every !== undefined && (!Number.isInteger(every) || every < LIMITS.callVideoEveryMin || every > LIMITS.callVideoEveryMax)) {
      throw new BotError("invalid_bot", `bot.onCallVideo({ every }): every is a whole number of seconds between two images, from ${LIMITS.callVideoEveryMin} to `
        + `${LIMITS.callVideoEveryMax} (${LIMITS.callVideoEvery} when you set nothing), e.g. ${example}, received ${show(every)}.`);
    }
    this.#hook(CALL_VIDEO, declared);
    this.#videoEvery = every ?? null;
    return this;
  }

  /**
   * The caller turned the camera off, or back on, during a VIDEO call. Return nothing, or a Say.
   *
   *   bot.onCallCamera((camera, ctx) => {
   *     if (!camera.on) return new Say("Merci de rallumer votre caméra pour continuer le test.");   // camera.at: seconds since the call started
   *   });                                                                                           // back on: nothing to say
   *
   * When it comes: during a video call only, each time the caller turns the camera off (`camera.on` is false) or
   * back on (true). It is not a turn of the conversation: nobody spoke.
   *
   * Return nothing, a Say or a string (the voice says the sentence), or `new Say("…").hangup()`. Nothing else: no
   * hand-off, menu, live talk, file, silence or written message here. Needs `onCallSpeech`, or `calls: Calls.AI`.
   * It does not need `onCallVideo`: a bot may follow the state of the camera without seeing its images.
   *
   * @param {(camera: CallCamera, ctx: Context) => Say | string | void | Promise<Say | string | void>} handler
   */
  onCallCamera(handler) {
    return this.#hook(CALL_CAMERA, handler);
  }

  /**
   * The caller muted the microphone, or opened it again, during a call, audio or video. Return nothing, or a Say.
   *
   *   bot.onCallMicrophone((microphone, ctx) => {
   *     if (!microphone.on) return new Say("Je ne vous entends plus : rouvrez votre micro quand vous voulez.");   // microphone.at: seconds since the call started
   *   });                                                                                                         // open again: nothing to say
   *
   * When it comes: during any call, audio or video, each time the caller mutes the microphone (`microphone.on` is
   * false) or opens it again (true). It is not a turn of the conversation: nobody spoke. While the microphone is
   * muted the caller says nothing: no `onCallSpeech` comes, and the live stream of the call carries no sound.
   *
   * Return nothing, a Say or a string (the voice says the sentence), or `new Say("…").hangup()`. Nothing else: no
   * hand-off, menu, live talk, file, silence or written message here. Needs `onCallSpeech`, or `calls: Calls.AI`.
   * It needs nothing of the camera: neither `onCallVideo` nor `onCallCamera`.
   *
   * @param {(microphone: CallMicrophone, ctx: Context) => Say | string | void | Promise<Say | string | void>} handler
   */
  onCallMicrophone(handler) {
    return this.#hook(CALL_MICROPHONE, handler);
  }

  /**
   * The caller cut the assistant off during a call, by speaking over it or with a key. Return nothing, or a Say.
   *
   *   bot.onCallInterrupted((interrupted, ctx) => {
   *     ctx.state.cuts = (ctx.state.cuts ?? 0) + 1;                 // interrupted.at: seconds since the call started
   *     if (ctx.state.cuts >= 3) return new Say("Je vous écoute.");
   *   });
   *
   * When it comes: during any call, each time the caller cuts off what the assistant was saying (its voice, a
   * sentence of the bot, or the sound your server sends on the live stream), by speaking over it or by pressing a
   * key. Never during the announcement of a call that is listened to. It is not a turn of the conversation: what the
   * caller says next comes to `onCallSpeech` as usual. It needs neither the live stream nor the camera.
   *
   * Return nothing (the usual case), a Say or a string (the voice says the sentence), or `new Say("…").hangup()`.
   * Nothing else: no hand-off, menu, live talk, file, silence or written message here. Needs `onCallSpeech`, or
   * `calls: Calls.AI`.
   *
   * @param {(interrupted: CallInterrupted, ctx: Context) => Say | string | void | Promise<Say | string | void>} handler
   */
  onCallInterrupted(handler) {
    return this.#hook(CALL_INTERRUPTED, handler);
  }

  /**
   * Your server connected to the live stream of the call, left it, another client was refused, or a person stopped it.
   *
   *   bot.onCallStream((change, ctx) => {
   *     if (change.state === CallStreamState.STOPPED) {                      // a person said no
   *       return new Say("D'accord, je continue sans transmettre l'appel.");
   *     }
   *     if (change.state === CallStreamState.REFUSED) change.stream.close(); // someone else has the secret
   *     return null;
   *   });
   *
   * When your server connects, Technas ALWAYS tells the caller first: a short sound, then its own sentence, in the
   * language of the call. No byte leaves before the end of that sentence. What you return comes after: it neither
   * replaces it nor delays it. A server that comes back after a short cut is not announced again.
   *
   * Return nothing, a Say or a string (the voice says the sentence), or `new Say("…").hangup()`. Nothing else: no
   * hand-off, menu, live talk, file, silence or written message here. Needs `bot.callStream(...)`.
   *
   * @param {(change: CallStreamChange, ctx: Context) => Say | string | null | void | Promise<Say | string | null | void>} handler
   */
  onCallStream(handler) {
    return this.#hook(CALL_STREAM_STATE, handler);
  }

  /**
   * Asks for the live stream of each call, read by YOUR server while the call is on: the sound of the caller and,
   * in a video call, the images of the camera, as bytes. A server that transcribes, scores or records what is said.
   * With `sendAudio` or `sendVideo`, your server may also talk and show images in the call, on the same connection.
   *
   *   bot.callStream({ audio: true, video: true, fps: 5 });
   *   bot.callStream({ sendAudio: true });                        // your server listens AND talks
   *   bot.callStream({ audio: false, sendAudio: true });          // your server only talks: audio: false, in full
   *   bot.onCallStart(async (call, ctx) => {
   *     if (call.stream) await handOver(call.stream.url, call.stream.secret);      // to your server, in the body of a request
   *     return new Say("Bonjour, je vous écoute.");
   *   });
   *
   * `audio` (true when you set nothing): the sound, 16-bit PCM, mono, 16,000 Hz. `video` (false): the images of the
   * camera, JPEG, `fps` a second (1 to 15, 5 when you set nothing); they come only in a video call on Technas Chat
   * whose caller agreed that the bot sees the camera. At least one of the two.
   *
   * `sendAudio` (false): your server may send sound, played as the voice of the assistant (`stream.sendAudio(pcm)`,
   * `stream.flush()`). `sendVideo` (false): it may send images, shown as the video of the assistant, in a video
   * call on Technas Chat (`stream.sendVideo(jpeg)`). `call.stream.send` says, for each call, what Technas grants.
   *
   * `audio` is true when you leave it out, with `sendAudio` too: the bot then LISTENS to the caller, who is
   * told. A bot whose server only talks writes `audio: false` in full: nothing is listened
   * to, nothing is announced, and `call.stream` is null on a call where Technas grants nothing to send.
   *
   * `interruptible` (true), with `sendAudio`: when the caller cuts in, Technas drops the sound your server sent that
   * was not played yet, and your reader receives an `Interrupted` frame: stop sending the rest of that sentence.
   * `interruptible: false` keeps your sound playing while the caller speaks; the frame still comes, and
   * `stream.flush()` still drops the sound when YOU decide.
   *
   * The caller is always told, by Technas: when your server connects, a short sound, then a sentence in the language of
   * the call says that the call is sent live to an outside service. No byte leaves before its end. The announcement is
   * mandatory. `announce` is obsolete: still accepted, with a warning, and never said; your bot can speak in its
   * greeting. `bot.onCallStream` tells your code who connects, leaves, is refused, or stops it.
   *
   * Your server reads the stream with `connect(url, secret)` of `technas/stream`. Called once. Needs `onCallStart`,
   * and `onCallSpeech` or `calls: Calls.AI`. Not open on every Technas yet: where it is not, the deploy is refused.
   *
   * @param {{ audio?: boolean, video?: boolean, fps?: number, announce?: string, sendAudio?: boolean, sendVideo?: boolean, interruptible?: boolean }} [options]
   */
  callStream(options = {}) {
    const example = "bot.callStream({ audio: true, video: false, fps: 5 })";
    if (this.#stream) throw new BotError("invalid_bot", `bot.callStream is called once: a bot has one stream. ${example}.`);
    if (!isPlain(options)) throw new BotError("invalid_bot", `bot.callStream takes its options: ${example}, received ${show(options)}.`);
    const unknown = Object.keys(options).find((key) => !["audio", "video", "fps", "announce", "sendAudio", "sendVideo", "interruptible"].includes(key));
    if (unknown !== undefined) {
      throw new BotError("invalid_bot", `bot.callStream({ ${unknown} }): the options are audio, video, fps, announce, sendAudio, sendVideo and interruptible, e.g. ${example}.`);
    }
    const { audio = true, video = false, fps = LIMITS.callStreamFps, announce, sendAudio = false, sendVideo = false, interruptible = true } = options;
    for (const [name, value] of [["audio", audio], ["video", video], ["sendAudio", sendAudio], ["sendVideo", sendVideo], ["interruptible", interruptible]]) {
      if (typeof value !== "boolean") throw new BotError("invalid_bot", `bot.callStream({ ${name} }): true or false, received ${show(value)}.`);
    }
    if (!audio && !video && !sendAudio && !sendVideo) {
      throw new BotError("invalid_bot", `bot.callStream({ audio: false, video: false }) asks for nothing: a stream carries the sound, the images, or both. ${example} `
        + "(or { audio: false, sendAudio: true } for a server that only talks).");
    }
    if (!interruptible && !sendAudio) {
      throw new BotError("invalid_bot", "bot.callStream({ interruptible: false }) goes with sendAudio: true: it keeps the sound YOUR server sends playing when the caller "
        + "cuts in, and this bot sends none. Write bot.callStream({ sendAudio: true, interruptible: false }), or leave interruptible out.");
    }
    if (!Number.isInteger(fps) || fps < LIMITS.callStreamFpsMin || fps > LIMITS.callStreamFpsMax) {
      throw new BotError("invalid_bot", `bot.callStream({ fps }): fps is the images a second, a whole number from ${LIMITS.callStreamFpsMin} to ${LIMITS.callStreamFpsMax} `
        + `(${LIMITS.callStreamFps} when you set nothing), received ${show(fps)}.`);
    }
    if (announce !== undefined && announce !== null) {
      if (typeof announce !== "string") throw new BotError("invalid_bot", `bot.callStream({ announce }): a text, received ${show(announce)}. ${ANNOUNCE_OBSOLETE}`);
      globalThis.process?.emitWarning?.(ANNOUNCE_OBSOLETE, "DeprecationWarning");      // accepted, never sent nor said
    }
    // entrant: absent when the server sends nothing, so that nothing changes for a bot that only listens.
    // coupure: written only when false, so that the manifest of a bot that sets nothing stays the one it was.
    this.#stream = { audio, video, images_par_s: fps,
      ...(sendAudio || sendVideo ? { entrant: { audio: sendAudio, video: sendVideo, ...(interruptible ? {} : { coupure: false }) } } : {}) };
    return this;
  }

  /**
   * Say that this bot also answers in the GROUPS of Technas Chat: `message.group` then says where.
   *
   *   const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
   *   bot.groupChats();
   *
   *   bot.onMessage((message, ctx) => {
   *     const group = message.group;                              // a GroupChat, or null in private
   *     if (group === null) return Reply.text("Bonjour !");
   *     if (group.addressed === Addressed.MENTION) return Reply.text(`${message.name}, voici le défi de « ${group.name} ».`);
   *     return Reply.text("Bien noté.");
   *   });
   *
   * In a group the bot receives ONLY what is written to it: a message that names it (`Addressed.MENTION`), an answer
   * to one of its messages (`Addressed.REPLY`), a tap on one of its buttons (`Addressed.CHOICE`). The rest of the
   * conversation never reaches it. Its answer goes to the group, quoting the message of the person who wrote
   * (`message.sender`, `message.name`). `ctx.state` is the state of the group, shared by its members; the profile and
   * the limits are those of the person who wrote. Without this line nothing changes: the bot is never added to a group.
   *
   * On Technas Chat only: the other channels do not offer it, and nothing changes there. Needs `Channel.TECHNAS_CHAT`
   * in `channels` and a handler of messages. Not open on every Technas yet: where it is not, the deploy is refused.
   * Try it here: `await bot.testMessage("@dodokpo défi", { channel: Channel.TECHNAS_CHAT, group: new GroupChat({ name: "Classe B1", size: 12 }) })`.
   */
  groupChats(...rest) {
    if (rest.length) throw new BotError("invalid_bot", "bot.groupChats() takes nothing: it says that the bot also answers in the groups of Technas Chat; message.group then says where.");
    this.#groupChats = true;
    return this;
  }

  /**
   * Say that an admin of a group may invite this bot to the CALL of the group, on Technas Chat.
   *
   *   const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
   *   bot.groupChats();
   *   bot.groupCalls();
   *
   *   bot.onCallSpeech((turn, ctx) => {
   *     const speaker = turn.speaker;
   *     if (speaker === null) return new Say("Je t'écoute.");      // a call with one person, as before
   *     return new Say(`Merci ${speaker.name}.`).listenTo(turn.nextParticipant());
   *   });
   *
   * In such a call `call.group` is the group (a `CallGroup`), `call.participants` the people there, and `turn.speaker`
   * who just spoke or typed: Technas says it, the code never does. The bot hears ONE person at a time: the admin who
   * invited it first, then whoever `say.listenTo(participant)` names; `say.listenToNobody()` hears nobody, and the keys
   * of everyone always reach `bot.onCallKeys`. `ctx.state` is the state of the call; count each person under their
   * `participant.id`.
   *
   * On Technas Chat only: on the other channels, and in a call with one person, `group` is null and `participants` is
   * empty. Needs `bot.groupChats()` and `bot.onCallSpeech`. Not open on every Technas yet: where it is not, the deploy
   * is refused.
   */
  groupCalls(...rest) {
    if (rest.length) throw new BotError("invalid_bot", "bot.groupCalls() takes nothing: it says that an admin of a group may invite the bot to the call of the group; call.group then says which one.");
    this.#groupCalls = true;
    return this;
  }

  /**
   * Says that this bot shows images in its video calls: `new Say("…").show(url)` then works, without a server.
   *
   *   bot.callShow();
   *
   *   bot.onCallSpeech((turn) => turn.canShow
   *     ? new Say("Voici le plan.").show("https://example.com/plan.png", { seconds: 30 })
   *     : new Say("Je vous envoie le plan par message.").image("https://example.com/plan.png"));
   *
   * Technas then says `canShow` in each event of a call (`call.canShow`, `turn.canShow`, `entry.canShow`…): true in a
   * video call on Technas Chat, false in an audio call, on WhatsApp and on a phone number, where `.show(…)` is ignored
   * without an error. The image takes the place of the face of the assistant, and stays until the next `.show(url)`,
   * `.show(null)`, the end of its `seconds` or the end of the call. A bot that also sends images from its own server
   * (`bot.callStream({ sendVideo: true })`): the images of the server come first while they arrive.
   *
   * Needs a handler of a call (`bot.onCallStart` or `bot.onCallSpeech`). Not open on every Technas yet: where it is
   * not, the deploy is refused.
   */
  callShow(...rest) {
    if (rest.length) throw new BotError("invalid_bot", "bot.callShow() takes nothing: it says that the bot shows images in its video calls, with new Say(\"…\").show(url).");
    this.#shows = true;
    return this;
  }

  /**
   * The call is over (the caller hung up, a long silence, your code hung up…): `call.reason` says why.
   * Return a Reply (or a string) to send up to 3 texts and links on WhatsApp, or nothing. Needs `onCallSpeech`.
   *
   * @param {(call: CallEnd, ctx: Context) => Reply | string | void | Promise<Reply | string | void>} handler
   */
  onCallEnd(handler) {
    return this.#hook(CALL_END, handler);
  }

  /**
   * Before the Technas AI answers a message. Return a Reply (or a string) and the bot answers: the AI
   * is not called, no AI credit is spent. Return nothing and the AI answers.
   *
   * @param {(message: Message, ctx: Context) => Reply | string | void | Promise<Reply | string | void>} handler
   */
  beforeReply(handler) {
    return this.#hook(BEFORE_REPLY, handler);
  }

  /**
   * The Technas AI is about to call a tool: yours, or one of a Technas connector. Return `call.allow()`,
   * `call.deny("...")` or `call.replace({ ... })`. Returning nothing allows. When this code fails, the
   * tool is NOT called.
   *
   * @param {(call: ToolCall, ctx: Context) => Decision | void | Promise<Decision | void>} handler
   */
  onToolCall(handler) {
    return this.#hook(TOOL_CALL, handler);
  }

  /**
   * The Technas AI has written its answer. Return a Reply (or a string) to send in its place, or
   * nothing to let it leave as it is.
   *
   * @param {(reply: AiReply, ctx: Context) => Reply | string | void | Promise<Reply | string | void>} handler
   */
  afterReply(handler) {
    return this.#hook(AFTER_REPLY, handler);
  }

  /**
   * The Technas AI does not answer: it does not know, it cannot be reached, the AI credits are spent,
   * or the AI is off (`message.reason`). Return a Reply (or a string) and the bot takes over, or nothing
   * and the handoff of Technas is sent.
   *
   * @param {(message: Message, ctx: Context) => Reply | string | void | Promise<Reply | string | void>} handler
   */
  onUnknown(handler) {
    return this.#hook(UNKNOWN, handler);
  }

  /**
   * Instructions for the Technas AI, ADDED after the rules of Technas, as "instructions of the company":
   * tone, what to say, what never to say. They never replace the rules of Technas, which are not shown
   * and cannot be changed. Once per bot, 1 to 2,000 characters. Kept secret like ours.
   *
   * @param {string} text
   */
  instructions(text) {
    if (this.#instructions !== null) throw new BotError("invalid_bot", "bot.instructions is already set: a bot has one text of instructions. Join the two.");
    if (typeof text !== "string" || !text.trim()) {
      throw new BotError("invalid_bot", `bot.instructions takes a text, e.g. bot.instructions("Vouvoie toujours. Ne parle jamais de la concurrence."), received ${show(text)}.`);
    }
    if (text.length > LIMITS.instructionsLength) {
      throw new BotError("invalid_bot", `The instructions have ${text.length} characters, ${LIMITS.instructionsLength} at most: keep the rules, move the knowledge into a tool.`);
    }
    this.#instructions = text;
    return this;
  }

  /** True when `bot.instructions(...)` was called. */
  get hasInstructions() {
    return this.#instructions !== null;
  }

  /**
   * What `technas deploy` sends with the code: name, events, tools and their parameters, timeout,
   * time zone, language, hosts, fallback, team. Built from this object: you write none of it by hand.
   */
  manifest() {
    const hears = this.#onMessage !== null || this.#onMedia !== null || this.#onChoice.size > 0 || this.#tree?.written === true;
    const hooked = this.#hooked();
    if (!hears && !(this.channels.length === 1 && this.channels[0] === Channel.WHATSAPP)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has channels: [...] and nothing that answers a written message: add `
        + "bot.onMessage((message, ctx) => Reply.text(\"...\")).");
    }
    this.#checkLinking();
    if (this.#onAccountChange && !this.#linksAccounts) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onAccountChange and does not link accounts: add bot.linkAccounts().`);
    }
    if (this.#linksAccounts && !hears) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.linkAccounts() and nothing that answers a written message: add `
        + "bot.onMessage((message, ctx) => Reply.text(\"...\")) (linking is proposed in a conversation).");
    }
    if ((this.#referral || this.#onReferralReward) && (!this.#referral || !this.#onReferralReward || !hears)) {
      throw new BotError("invalid_bot", `The bot ${this.name} needs the three of a referral programme: bot.referral(new Referral(...)), `
        + "bot.onReferralReward (it gives the reward) and bot.onMessage (the conversation where the milestone is reached).");
    }
    const byAi = this.calls === Calls.AI;
    if (this.#onDue && !hears) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onDue and nothing that answers a written message: a reminder follows a conversation, `
        + "asked with ctx.later(...) in bot.onMessage. Add bot.onMessage((message, ctx) => Reply.text(\"...\")).");
    }
    if (this.#onCallback && !hears) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onCallback and nothing that answers a written message: a return address follows a `
        + "conversation, asked with ctx.callback(...) in bot.onMessage. Add bot.onMessage((message, ctx) => Reply.text(\"...\")).");
    }
    if (this.#onEnvelope && !hears) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onEnvelope and nothing that answers a written message: the envelope counts the messages your bots answer. Add bot.onMessage(...).`);
    }
    const sales = this.#sales();
    if (this.#sold || sales || this.#onPaid || this.#onRefunded) {
      if (!sales || !sales.declared.products.length || !hears) {
        throw new BotError("invalid_bot", `The bot ${this.name} has bot.onPaid, bot.onRefunded or bot.sell(…) and nothing to sell in a conversation: declare `
          + "bot.sell([new Product(…)], { support, terms }) and bot.onMessage.");
      }
      if (!this.#onPaid && this.#sold?.products.some((one) => one.stars !== null)) {
        throw new BotError("invalid_bot", `The bot ${this.name} sells in Telegram Stars and has no bot.onPaid: nobody would deliver what is paid. Add bot.onPaid((sale, ctx) => …).`);
      }
    }
    const takesCalls = [CALL_START, CALL_SPEECH, CALL_KEYS, CALL_END].some((event) => hooked.includes(event));
    if (this.#onLimit && !hears && !takesCalls) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onLimit and nothing that answers a message or a call: a limit counts the messages `
        + "and the calls of a conversation. Add bot.onMessage((message, ctx) => Reply.text(\"...\")) or bot.onCallSpeech(...).");
    }
    if (this.#onLimitNear && !this.#callAlerts.length) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onLimitNear and no alert: it would never be called. Declare when with `
        + "bot.limits(..., { callAlerts: [80, 95] }), in percent of each call limit.");
    }
    if (this.#onStatus && !hears) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onStatus and nothing that answers a written message: a status follows a message the bot `
        + "sent with .track(key), in bot.onMessage. Add bot.onMessage((message, ctx) => Reply.text(\"...\")).");
    }
    if (this.#onStatus && !this.channels.includes(Channel.WHATSAPP)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onStatus and no Channel.WHATSAPP: Instagram, Messenger, Telegram and Technas Chat send no status. `
        + "Add Channel.WHATSAPP to channels, or remove bot.onStatus.");
    }
    if (this.#onChannelConnected && !LINKED.some((channel) => this.channels.includes(channel))) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onChannelConnected and none of Channel.WHATSAPP, Channel.INSTAGRAM and Channel.MESSENGER: only a WhatsApp number, an Instagram account or a `
        + "Facebook page is connected with a link. Add one of them to new Bot(name, { channels: [...] }), or remove bot.onChannelConnected.");
    }
    if (byAi && !this.#tools.size && this.#instructions === null) {
      throw new BotError("invalid_bot", `The bot ${this.name} is built with calls: Calls.AI but has neither a tool nor instructions: our AI would have nothing to say on the phone. `
        + "Add bot.tool(...) or bot.instructions(\"...\").");
    }
    if (byAi && !hears && !this.#tools.size && !hooked.length && !this.#schedules.size) {
      throw new BotError("invalid_bot", `The bot ${this.name} has instructions and nothing else: add bot.tool(...) (our AI calls it on the phone and in writing), `
        + "bot.onMessage((message, ctx) => Reply.text(\"...\")) or bot.onCallStart(...).");
    }
    if (!hears && !this.#tools.size && !hooked.length && !this.#schedules.size) {
      throw new BotError("invalid_bot", `The bot ${this.name} does nothing yet: add bot.onMessage((message, ctx) => Reply.text("...")), bot.onMedia(...), bot.tool(...), `
        + "bot.onCallSpeech(...), bot.beforeReply(...) or bot.onSchedule(...).");
    }
    if (this.media && this.#onMessage === null && this.#onMedia === null) {
      throw new BotError("invalid_bot", `The bot ${this.name} is built with { media: true } but nothing reads a file: add bot.onMedia((message, ctx) => Reply.text("...")), `
        + "or bot.onMessage(...) and read message.media in it.");
    }
    const alone = [CALL_START, CALL_KEYS, CALL_VIDEO, CALL_CAMERA, CALL_MICROPHONE, CALL_INTERRUPTED, CALL_STREAM_STATE, CALL_END].find((event) => hooked.includes(event));
    if (alone && !byAi && !hooked.includes(CALL_SPEECH)) {
      throw new BotError("invalid_bot", alone === CALL_KEYS
        ? `The bot ${this.name} has bot.onCallKeys but no bot.onCallSpeech: nobody would answer what the caller says. `
          + "Add bot.onCallSpeech((turn, ctx) => new Say(\"...\")), or build the bot with calls: Calls.AI (our AI answers the words, your code the keys)."
        : `The bot ${this.name} has bot.${HOOKS[alone][0]} but no bot.onCallSpeech: nobody would answer the caller. `
          + "Add bot.onCallSpeech((turn, ctx) => new Say(\"...\")).");
    }
    if (!this.#stream && hooked.includes(CALL_STREAM_STATE)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.onCallStream and no live stream: add bot.callStream({ audio: true }), or remove the handler.`);
    }
    if (this.#stream && !hooked.includes(CALL_START)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.callStream and no bot.onCallStart: the stream of a call is offered there (call.stream), and your code `
        + "gives its url and its secret to your server. Add bot.onCallStart((call, ctx) => new Say(\"...\")).");
    }
    if (this.#shows && !hooked.some((event) => event.startsWith("call.") && event !== CALL_END)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.callShow() and nothing that answers a call: an image is shown with what a call handler returns. `
        + "Add bot.onCallSpeech((turn) => new Say(\"Voici le plan.\").show(url)).");
    }
    if (this.#groupChats && !this.channels.includes(Channel.TECHNAS_CHAT)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.groupChats() and does not answer on Technas Chat: groups are offered there only. `
        + `Declare it, new Bot("${this.name}", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] }).`);
    }
    if (this.#groupChats && !hears) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.groupChats() and nothing that answers a message: add bot.onMessage((message, ctx) => Reply.text("...")).`);
    }
    if (this.#groupCalls && !this.#groupChats) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.groupCalls() without bot.groupChats(): the bot is first a member of the group. Add bot.groupChats() under the bot.`);
    }
    if (this.#groupCalls && !hooked.includes(CALL_SPEECH)) {
      throw new BotError("invalid_bot", `The bot ${this.name} has bot.groupCalls() and nothing that answers a call: add bot.onCallSpeech((turn, ctx) => new Say("...")) `
        + "(a call led by Calls.AI is not offered in a group).");
    }
    return {
      nom: this.name,
      evenements: [...(hears ? this.channels.map((channel) => `${channel}${MESSAGE_SUFFIX}`) : []), ...(this.#tools.size ? [TOOL] : []), ...hooked, ...(this.#stream ? [CALL_STREAM] : []),
        ...(this.#shows ? [CALL_SHOW] : []),
        ...(this.#groupChats ? [GROUP_CHATS] : []),
        ...(this.#groupCalls ? [GROUP_CALLS] : []),
        ...(this.#onDue || this.#referral ? [DUE] : []), ...(this.#onCallback ? [CALLBACK] : []), ...(this.#schedules.size ? [SCHEDULE] : []),
        ...(this.#onStatus ? [STATUS] : []), ...(this.#onChannelConnected ? [CHANNEL_CONNECTED] : []), ...(this.#onAccountChange ? [ACCOUNT_CHANGED] : []), ...(this.#onEnvelope ? [ENVELOPE] : []), ...(this.#onLimit ? [LIMIT] : []), ...(this.#onLimitNear ? [LIMIT_NEAR] : []),
        ...(sales?.declared.inStars || sales?.declared.inMoney ? [SALE_PAID, SALE_REFUNDED] : [])],
      ...(sales ? { ventes: sales.declared.toWire() } : {}),
      ...(this.#messageLimits.length ? { limites: this.#messageLimits.map((limit) => limit.toWire()) } : {}),
      ...(this.#callLimits ? { limites_d_appel: this.#callLimits } : {}),
      ...(this.#referral ? { parrainage: this.#referral.toWire() } : {}),
      ...(this.#linksAccounts ? { liaison: true } : {}),
      // What a store shows of the bot, born a draft.
      ...(this.#listing ? { fiche: this.#listing.toWire() } : {}),
      ...(this.#onEnvelope ? { enveloppe: { seuils: this.#onEnvelope.thresholds.map((t) => t.toWire()) } } : {}),
      ...(this.#limitMessage ? { mot_de_limite: this.#limitMessage.toWire() } : {}),
      ...(this.#abuseMessage ? { mot_anti_abus: this.#abuseMessage.toWire() } : {}),
      ...(this.#countries ? { pays: this.#countries } : {}),
      ...(this.#bursts ? { regroupement: this.#bursts } : {}),
      ...(this.#keypad ? { clavier: this.#keypad.toWire() } : {}),
      // Left out when the bot sets nothing: an image every 5 seconds.
      ...(this.#videoEvery === null ? {} : { camera: { intervalle_s: this.#videoEvery } }),
      ...(this.#stream ? { flux: { ...this.#stream } } : {}),
      ...(this.#personas.length ? { personas: { liste: this.#personas.map((one) => one.toWire()), defaut: this.#personaDefault, ...(this.#personasLive ? { en_appel: true } : {}) } } : {}),
      ...(this.#preloads.length ? { precharge: this.#preloads.map((one) => one.toWire()) } : {}),
      // Only the kinds named: left out, the four come.
      ...(this.#statusKinds.length ? { statuts: [...this.#statusKinds] } : {}),
      outils: [...this.#tools].map(([nom, tool]) => ({ nom, description: tool.description, parametres: tool.schema })),
      delai_s: this.timeout,
      fuseau: this.timezone,
      langue: this.language,
      reseau: [...this.network],
      ...(this.fallback === undefined ? {} : { repli: this.fallback }),
      ...(this.#instructions === null ? {} : { consignes: this.#instructions }),
      // Our AI leads the calls, with the tools and the instructions above. Left out otherwise: the code answers, as before.
      ...(byAi ? { appels: { mode: Calls.AI } } : {}),
      // Only a bot that reads files asks for them: Technas keeps no file for the others.
      ...(this.receivesMedia ? { medias: true } : {}),
      // Who is told at each hand-off. Left out without a team: the owner of the account is told.
      ...(this.team ? { equipe: this.team.toWire() } : {}),
      // What the owner changes without deploying: Technas checks each value against this list, and sends them all with each event.
      ...(this.#settings.size ? { reglages: [...this.#settings.values()].map((setting) => setting.toWire()) } : {}),
      // The scheduled tasks: Technas plays each one at its time, in its time zone.
      ...(this.#schedules.size ? { planifiees: [...this.#schedules].map(([name, entry]) => entry.schedule.toWire(name, this.timezone)) } : {}),
    };
  }

  // What ctx.settings holds: already checked in a test on this machine (raw.settings), else what the event carries,
  // each value the bot no longer allows giving its default.
  #settingsOf(event, raw) {
    return raw?.settings instanceof Settings ? raw.settings : settingValues(this.#settings, event.settings, false);
  }

  // A test on this machine: an unknown setting or a value not allowed throws here, as Technas would refuse it.
  #testSettings(settings, method) {
    return settingValues(this.#settings, settings, true, `${method}: \`settings\``);
  }

  // What gives ctx.technas: the client of a test, or the SDK itself for a bot built with { sdk: true }.
  async #sdk(raw) {
    if (raw?.technas) return { technas: raw.technas };
    return this.sdk ? { connect: await sdk(this.name) } : {};
  }

  // The message an event carries, whatever its channel: "whatsapp.message" comes from WhatsApp.
  #message(event, language, reason = null) {
    const channel = event.channel ?? (isMessageType(event.type) ? event.type.slice(0, -MESSAGE_SUFFIX.length) : Channel.WHATSAPP);
    return new Message({ text: event.text, sender: event.from, name: event.name, id: event.id, choice: event.choice, country: event.country, language, reason,
      channel, media: event.media, mediaRefused: event.media_refused, replyTo: event.reply_to, location: event.location,
      choiceTyped: event.choice_typed, texts: event.texts ?? null, medias: event.medias ?? null,
      group: GroupChat.fromEvent(event.group), receiver: Receiver.fromEvent(event.receiver) });
  }

  async #answerMessage(event, raw) {
    const message = this.#message(event, event.language ?? this.language);
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language: message.language, now: event.now, callbacks: event.callbacks, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, proofs: event.proofs, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    // A file goes to onMedia; without that handler, to onMessage like any message. A file that could not
    // come (message.mediaRefused) is a message without a file: it goes to onMessage.
    const own = (message.media !== null && this.#onMedia) || (message.choice !== null && this.#onChoice.get(message.choice)) || null;
    const led = this.#tree && !own && message.media === null ? this.#tree.reads(message) : null;       // why the menu answers it, or null
    const handler = own || (led ? (received, context) => this.#tree.answer(led, received, context) : this.#onMessage);
    if (!handler) {
      throw new BotError("no_handler", message.choice !== null
        ? `The bot ${this.name} has no handler for the choice "${message.choice}": add bot.onChoice("${message.choice}", ...) or bot.onMessage(...).`
        : message.mediaRefused !== null
          ? `The bot ${this.name} has no message handler: a file that could not come (message.mediaRefused) arrives in bot.onMessage. Add bot.onMessage((message, ctx) => Reply.text("...")).`
          : `The bot ${this.name} has no message handler: add bot.onMessage((message, ctx) => Reply.text("...")).`);
    }
    const where = led ? "The function of the menu" : handler === this.#onMessage ? "The onMessage handler" : handler === this.#onMedia ? "The onMedia handler" : `The onChoice("${message.choice}") handler`;
    laterOf.get(ctx).refused = this.#onDue ? null
      : `ctx.later(...) calls this bot back in bot.onDue, and the bot ${this.name} has none: add bot.onDue((due, ctx) => Reply.text("...")).`;
    callbackOf.get(ctx).refused = this.#callbackRefused();
    cancelOf.get(ctx).refused = this.#cancelRefused();
    accountOf.get(ctx).refused = null;       // this person has just written: the code may leave after the answer
    // What only a group reads leaves only in a turn of a group; a message is replaced only where Technas says it can be.
    const scope = { group: message.group !== null, admin: message.group?.senderIsAdmin === true, update: event.can_update === true,
      shows: typeof message.group?.canShowToSender === "boolean" };
    const updates = this.#mayUpdate(ctx, event, message.channel);
    const returned = await handler(message, ctx);
    // A tap that only moves a counter: the handler called ctx.update and returns nothing, no new message is posted.
    const nothing = (returned === undefined || returned === null) && updates.called;
    const reply = nothing ? new Reply(BUILD, []) : Reply.from(this.#tree ? await this.#tree.writtenReply(returned, ctx) : returned, where);
    const later = laterOf.get(ctx).asked;
    const callbacks = callbackOf.get(ctx).asked;
    const cancel = cancelOf.get(ctx);
    const asked = accountOf.get(ctx).toWire();         // link or unlink this channel
    return { reply, updates: updates.asked, wire: { ...this.#withLater(nothing ? { actions: [] } : reply[TURN_WIRE](scope), later, callbacks, cancel, ctx, scope.group), ...ctx.preuves?.toWire(), ...(asked ? { liaison: asked } : {}) }, state: stateOf(ctx.state), later, callbacks, cancel, profiled: await profileAfter(ctx) };
  }

  // Why ctx.cancel cannot work in a handler of this bot, or null.
  #cancelRefused() {
    return this.#onDue || this.#onCallback ? null
      : `ctx.cancel(...) cancels what ctx.later(...) or ctx.callback(...) asked, and the bot ${this.name} has neither bot.onDue nor bot.onCallback.`;
  }

  // This turn answers a person: ctx.update may replace a message, where Technas says it can (`can_update` of the event).
  #mayUpdate(ctx, event, channel = event.channel ?? null) {
    return Object.assign(updateOf.get(ctx), { can: event.can_update === true, channel, refused: null });
  }

  // The answer with annuler, plus_tard and retours: annuler names the kinds this bot has. With `modifier`: what ctx.update asked.
  #withLater(wire, later, callbacks, cancel, ctx = null, inGroup = true) {
    const replaced = ctx ? updateOf.get(ctx).asked : [];
    // A silent button exists in a group only: the question that replaces one says it there, and nowhere else.
    if (replaced.length) wire = { ...wire, modifier: replaced.map((one) => (inGroup ? one.toWire() : { ...one.toWire(), actions: one.reply.toWire().actions })) };
    const bubbles = ctx?.bubbles ?? this.bubbles;
    if (bubbles !== null && Array.isArray(wire.actions) && wire.actions.length && !("bulles" in wire)) wire = { ...wire, bulles: bubbles };
    if ("suivre" in wire && !this.#onStatus) {
      throw new ReplyError(`The reply is tracked (.track("${wire.suivre}")) and the bot ${this.name} has no bot.onStatus: nobody would receive the statuses. `
        + "Add bot.onStatus((status, ctx) => { ... }), or remove .track(...).");
    }
    return withLater(wire, later, callbacks, cancel, { rappels: Boolean(this.#onDue), retours: Boolean(this.#onCallback) });
  }

  // Why ctx.callback cannot work in a handler of this bot, or null.
  #callbackRefused() {
    return this.#onCallback ? null
      : `ctx.callback(...) calls this bot back in bot.onCallback, and the bot ${this.name} has none: add bot.onCallback((result, ctx) => Reply.text("...")).`;
  }

  // A limit reached (bot.onLimit: what it returns is written to the person) or nearly reached (bot.onLimitNear: nothing is sent).
  async #answerLimit(event, raw) {
    const near = event.type === LIMIT_NEAR;
    const handler = near ? this.#onLimitNear : this.#onLimit;
    if (!handler) {
      throw new BotError("no_handler", near ? `The bot ${this.name} received ${LIMIT_NEAR} and has no bot.onLimitNear: add bot.onLimitNear((near, ctx) => { ... }).`
        : `The bot ${this.name} received ${LIMIT} and has no bot.onLimit: add bot.onLimit((hit, ctx) => Reply.text("...")).`);
    }
    const language = event.language ?? this.language;
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language, now: event.now, callbacks: event.callbacks, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    if (near) {
      const alert = new LimitNear(event);
      const returned = await handler(alert, ctx);
      if (returned !== undefined && returned !== null) {
        throw new ReplyError(`The onLimitNear handler returned ${show(returned)}: an alert sends nothing to the person. Return nothing, and keep what you `
          + "learn in ctx.state.");
      }
      // Nothing to send: `passer` is how an answer says so to an event that is not a conversation turn.
      return { near: alert, wire: { passer: true }, state: stateOf(ctx.state), granted: ctx.limits.granted, profiled: await profileAfter(ctx) };
    }
    laterOf.get(ctx).refused = this.#onDue ? null
      : `ctx.later(...) calls this bot back in bot.onDue, and the bot ${this.name} has none: add bot.onDue((due, ctx) => Reply.text("...")).`;
    callbackOf.get(ctx).refused = this.#callbackRefused();
    cancelOf.get(ctx).refused = this.#cancelRefused();
    this.#mayUpdate(ctx, event);
    const onCall = event.channel === Channel.CALL;
    const hit = new LimitHit(event, onCall ? null : this.#message({ ...event, type: MESSAGE }, language));
    const returned = await handler(hit, ctx);
    if (returned instanceof Say) {
      throw new ReplyError("The onLimit handler returned a Say: the call was refused and is over, what you return is written on WhatsApp. Return a Reply, or nothing.");
    }
    const reply = returned === undefined || returned === null || (returned instanceof Reply && returned.saysNothing) ? null : Reply.from(returned, "The onLimit handler");
    const later = laterOf.get(ctx).asked;
    const callbacks = callbackOf.get(ctx).asked;
    const cancel = cancelOf.get(ctx);
    return { hit, reply, granted: ctx.limits.granted, wire: this.#withLater(reply ? reply.toWire() : { actions: [] }, later, callbacks, cancel, ctx), state: stateOf(ctx.state), later, callbacks, cancel, profiled: await profileAfter(ctx) };
  }

  // A reminder asked with ctx.later, now due: the Due the handler receives, what it returned, and what leaves on the wire.
  async #answerDue(event, raw) {
    if (event.referral_reward && this.#onReferralReward) return this.#answerReward(event, raw);
    if (!this.#onDue) throw new BotError("no_handler", `The bot ${this.name} has no onDue handler: add bot.onDue((due, ctx) => Reply.text("...")).`);
    const language = event.language ?? this.language;
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language, now: event.now, callbacks: event.callbacks, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    laterOf.get(ctx).refused = null;
    callbackOf.get(ctx).refused = this.#callbackRefused();
    cancelOf.get(ctx).refused = null;
    this.#mayUpdate(ctx, event);
    const due = new Due({ data: event.data, key: event.key, attempt: event.attempt, retry: event.retry, task: event.task, canReply: event.can_reply, blocked: event.blocked,
      replyWindow: event.reply_window_s, late: event.late, origin: event.origin_id, sender: event.from, name: event.name, country: event.country,
      language, channel: event.channel, callId: event.call, canShow: event.can_show === true });
    const { reply, say, wire } = comeBack(await this.#onDue(due, ctx), due.onCall, "The onDue handler", "due");
    this.#mayShow(say, "The onDue handler");
    const later = laterOf.get(ctx).asked;
    const callbacks = callbackOf.get(ctx).asked;
    const cancel = cancelOf.get(ctx);
    return { reply, say, due, wire: this.#withLater(wire, later, callbacks, cancel, ctx), state: stateOf(ctx.state), later, callbacks, cancel, profiled: await profileAfter(ctx) };
  }

  // A reward of the referral programme (a task.due with referral_reward): the ReferralReward the handler receives.
  async #answerReward(event, raw) {
    const language = event.language ?? this.language;
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { timezone: event.timezone ?? this.timezone, language, now: event.now, callbacks: event.callbacks, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile,
        referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    laterOf.get(ctx).refused = this.#onDue ? null : "ctx.later(...) needs bot.onDue.";
    callbackOf.get(ctx).refused = this.#callbackRefused();
    cancelOf.get(ctx).refused = null;
    const r = event.referral_reward;
    const reward = new ReferralReward({ role: r.role, milestone: r.milestone, capped: r.capped, reward: this.#referral?.reward, canReply: event.can_reply });
    const due = new Due({ data: event.data, key: event.key, attempt: event.attempt, retry: event.retry, task: event.task, canReply: event.can_reply, blocked: event.blocked,
      replyWindow: event.reply_window_s, late: event.late, origin: event.origin_id, sender: event.from, name: event.name, country: event.country,
      language, channel: event.channel, callId: event.call });
    const { reply, say, wire } = comeBack(await this.#onReferralReward(reward, ctx), false, "The onReferralReward handler", "reward");
    const later = laterOf.get(ctx).asked;
    const callbacks = callbackOf.get(ctx).asked;
    const cancel = cancelOf.get(ctx);
    return { reply, say, due, wire: this.#withLater(wire, later, callbacks, cancel, ctx), state: stateOf(ctx.state), later, callbacks, cancel, profiled: await profileAfter(ctx) };
  }

  // A return address asked with ctx.callback was called, or expired: the CallbackResult the handler receives, and what leaves on the wire.
  async #answerCallback(event, raw) {
    if (!this.#onCallback) throw new BotError("no_handler", `The bot ${this.name} has no onCallback handler: add bot.onCallback((result, ctx) => Reply.text("...")).`);
    const language = event.language ?? this.language;
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language, now: event.now, callbacks: event.callbacks, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    laterOf.get(ctx).refused = this.#onDue ? null
      : `ctx.later(...) calls this bot back in bot.onDue, and the bot ${this.name} has none: add bot.onDue((due, ctx) => Reply.text("...")).`;
    callbackOf.get(ctx).refused = null;
    cancelOf.get(ctx).refused = null;
    this.#mayUpdate(ctx, event);
    const result = new CallbackResult({ data: event.data, key: event.key, body: event.body, expired: event.expired, expires: event.expires,
      received: event.received, attempt: event.attempt, retry: event.retry, task: event.task, canReply: event.can_reply, blocked: event.blocked, replyWindow: event.reply_window_s,
      origin: event.origin_id, sender: event.from, name: event.name, country: event.country, language, channel: event.channel, callId: event.call, canShow: event.can_show === true });
    const { reply, say, wire } = comeBack(await this.#onCallback(result, ctx), result.onCall, "The onCallback handler", "result");
    this.#mayShow(say, "The onCallback handler");
    const later = laterOf.get(ctx).asked;
    const callbacks = callbackOf.get(ctx).asked;
    const cancel = cancelOf.get(ctx);
    return { reply, say, result, wire: this.#withLater(wire, later, callbacks, cancel, ctx), state: stateOf(ctx.state), later, callbacks, cancel, profiled: await profileAfter(ctx) };
  }

  // A scheduled task is due: the ScheduledRun the handler receives, and the messages it asked to send. Nobody wrote:
  // no memory, no profile, nothing to answer.
  async #answerSchedule(event, raw) {
    const language = event.language ?? this.language;
    const run = ScheduledRun.fromEvent(event, language);
    const entry = this.#schedules.get(run.name);
    if (!entry) {
      throw new BotError("no_handler", `The bot ${this.name} received the scheduled task ${show(run.name)} and declares ${[...this.#schedules.keys()].sort().join(", ") || "none"}: `
        + "deploy again (technas deploy) after renaming a task.");
    }
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { timezone: event.timezone ? run.timezone : this.timezone, language, now: event.now, state: {}, settings: this.#settingsOf(event, raw), ...(await this.#sdk(raw)) });
    sendOf.get(ctx).refused = null;
    grantsOf.get(ctx.limits).refused = "ctx.limits works in a conversation (bot.onMessage, bot.onLimit, bot.onDue, bot.onCallback, a call handler), not in a scheduled task: nobody wrote.";
    const returned = await entry.handler(run, ctx);
    if (returned !== undefined && returned !== null) {
      throw new ReplyError(`The onSchedule handler returned ${show(returned)}: nobody wrote, there is nobody to answer. Return nothing, and write to people `
        + "with ctx.send(number, reply).");
    }
    if (Object.keys(stateOf(ctx.state)).length) {
      throw new StateError("ctx.state is the memory of one conversation, and a scheduled task has none: keep what you need in ctx.db "
        + "(await ctx.db.collection(\"...\").insert({ ... })).");
    }
    const sends = sendOf.get(ctx).asked;
    const wire = sends.length ? { envois: sends.map((made) => made.toWire()) } : {};
    const size = bytes(JSON.stringify(wire));
    if (size > LIMITS.responseBytes) {
      throw new ReplyError(`What this run asks to send weighs ${size} bytes as JSON, ${LIMITS.responseBytes} at most: write shorter messages, or to fewer people per run.`);
    }
    return { run, sends, wire };
  }

  // WhatsApp says what became of a tracked message: the Status the handler receives; nothing leaves but the memory.
  async #answerStatus(event, raw) {
    if (!this.#onStatus) throw new BotError("no_handler", `The bot ${this.name} received ${STATUS} and has no onStatus handler: add bot.onStatus((status, ctx) => { ... }).`);
    const language = event.language ?? this.language;
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language, now: event.now, replyWindowUntil: event.reply_window_until,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    grantsOf.get(ctx.limits).refused = "ctx.limits works in a conversation (bot.onMessage, bot.onLimit, bot.onDue, bot.onCallback, a call handler), not in bot.onStatus: a status sends nothing.";
    const status = Status.fromEvent(event, language);
    const returned = await this.#onStatus(status, ctx);
    if (returned !== undefined && returned !== null) {
      throw new ReplyError(`The onStatus handler returned ${show(returned)}: a status sends nothing to the person. Return nothing, and keep what you learn `
        + "in ctx.state (the next message reads it).");
    }
    return { status, wire: {}, state: stateOf(ctx.state), profiled: await profileAfter(ctx) };
  }

  /**
   * A conversation joined or left an account. Keep your own database right here:
   *
   *   bot.onAccountChange(async (change, ctx) => {
   *     if (change.kind === AccountChangeKind.LINKED) await link(change.accountId, change.sender);
   *     else await forget(change.accountId, change.sender);
   *   });
   *
   * Called once per conversation, and once more when your code fails: write it so that twice is harmless. Return nothing:
   * Technas already told the person. `ctx.account` in the next message is always right, even if this call never came. Not
   * called when Technas erases a person.
   *
   * @param {(change: AccountChange, ctx: Context) => void | Promise<void>} handler
   */
  onAccountChange(handler) {
    if (typeof handler !== "function") throw new BotError("invalid_bot", `bot.onAccountChange takes a function (change, ctx) => nothing, received ${show(handler)}.`);
    if (this.#onAccountChange) throw new BotError("invalid_bot", "bot.onAccountChange is already set: a bot has one. Branch inside it on change.kind.");
    this.#onAccountChange = handler;
    return this;
  }

  /**
   * Plays one change here: `await bot.testAccountChange(AccountChangeKind.UNLINKED, { channel: Channel.TELEGRAM })`.
   * `account`: what `ctx.account` says after it, as in `testMessage` (by default: linked after Linked, nothing otherwise).
   * `bot.testLinking()` plays these changes by itself.
   *
   * @returns {Promise<AccountChangeResult>}
   */
  async testAccountChange(kind = AccountChangeKind.LINKED, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testAccountChange: the options are an object, e.g. { channel: Channel.TELEGRAM }, received ${show(options)}.`);
    const { channel = Channel.WHATSAPP, accountId = `acc_${"0".repeat(24)}`, state = {}, secrets = {}, now, log = () => {}, technas, settings, profile } = options;
    if (!Object.values(AccountChangeKind).includes(kind)) throw new BotError("invalid_event", `testAccountChange(${show(kind)}): AccountChangeKind.LINKED, UNLINKED or CANCELLED.`);
    if (!this.channels.includes(channel)) throw new BotError("invalid_event", `testAccountChange({ channel: ${show(channel)} }): the bot ${this.name} does not answer there.`);
    if (!isPlain(state)) throw new StateError(`testAccountChange: \`state\` is a plain object, received ${show(state)}.`);
    const sender = options.sender ?? (channel === Channel.WHATSAPP ? "22890000000" : testPerson(channel, "17841400000001"));
    const account = localAccount(options.account ?? (kind === AccountChangeKind.LINKED ? this.channels : true), "testAccountChange");
    const logs = [];
    const kept = (...values) => {
      logs.push(values.map((value) => (typeof value === "object" && value !== null && !(value instanceof Error) ? JSON.stringify(value) : String(value))).join(" "));
      return log(...values);
    };
    const event = { type: ACCOUNT_CHANGED, change: kind, channel, account_id: accountId, from: sender, account, language: this.language, timezone: this.timezone,
      now: Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000), state, profile: testProfile(profile, "testAccountChange") };
    const answer = await this.#answerAccountChange(event, { [TRIAL]: true, version: 0, secrets, log: kept, technas, settings: this.#testSettings(settings, "testAccountChange"),
      deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    const wire = { ...(Object.keys(answer.state).length ? { etat: answer.state } : Object.keys(state).length ? { etat: null } : {}), ...answer.profiled.wire };
    return new AccountChangeResult(answer.change, answer.state, logs, wire, answer.profiled.profile);
  }

  async #answerAccountChange(event, raw) {
    if (!this.#onAccountChange) {
      throw new BotError("no_handler", `The bot ${this.name} received ${ACCOUNT_CHANGED} and has no onAccountChange handler: add bot.onAccountChange((change, ctx) => { ... }).`);
    }
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language: event.language ?? this.language, now: event.now,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    grantsOf.get(ctx.limits).refused = "ctx.limits works in a conversation (bot.onMessage, bot.onLimit, bot.onDue, bot.onCallback, a call handler), not in bot.onAccountChange: nobody wrote.";
    const change = AccountChange.fromEvent(event);
    const returned = await this.#onAccountChange(change, ctx);
    if (returned !== undefined && returned !== null) {
      throw new ReplyError(`The onAccountChange handler returned ${show(returned)}: Technas already told the person, nothing more is sent. Return nothing.`);
    }
    return { change, wire: {}, state: stateOf(ctx.state), profiled: await profileAfter(ctx) };
  }

  // An account was just connected with a link: nobody wrote, nothing leaves but the memory.
  async #answerConnected(event, raw) {
    if (!this.#onChannelConnected) {
      throw new BotError("no_handler", `The bot ${this.name} received ${CHANNEL_CONNECTED} and has no onChannelConnected handler: add bot.onChannelConnected((connected, ctx) => { ... }).`);
    }
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language: event.language ?? this.language, now: event.now,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), ...(await this.#sdk(raw)) });
    grantsOf.get(ctx.limits).refused = "ctx.limits works in a conversation (bot.onMessage, bot.onLimit, bot.onDue, bot.onCallback, a call handler), not in bot.onChannelConnected: nobody wrote.";
    const connected = ChannelConnected.fromEvent(event);
    const returned = await this.#onChannelConnected(connected, ctx);
    if (returned !== undefined && returned !== null) {
      throw new ReplyError(`The onChannelConnected handler returned ${show(returned)}: nobody wrote, there is nobody to answer. Return nothing.`);
    }
    return { connected, wire: {}, state: stateOf(ctx.state), profiled: await profileAfter(ctx) };
  }

  async #answerTool(event, raw, strict) {
    const name = event.outil;
    const tool = this.#tools.get(name);
    if (!tool) {
      throw new ToolError(`The bot ${this.name} has no tool ${show(name)}. Its tools: ${this.tools.join(", ") || "none"}. Declare it with bot.tool(...).`);
    }
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: this.timezone, language: this.language, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    grantsOf.get(ctx.limits).refused = "ctx.limits works in a conversation (bot.onMessage, bot.onLimit, bot.onDue, bot.onCallback, a call handler), not in a tool called by the AI.";
    const given = isObject(event.arguments) ? event.arguments : {};
    const args = {};
    const wrong = [];
    for (const [key, param] of Object.entries(tool.params)) {
      try {
        args[key] = param.read(key, given[key]);
      } catch (error) {
        wrong.push(error.message);
      }
    }
    if (wrong.length) {
      const message = `Wrong arguments for ${name}: ${wrong.join(" ")}`;
      if (strict) throw new ToolError(message);
      // The AI reads this and calls again with the right arguments: better than the fallback.
      ctx.log(message);
      return { result: new ToolResult(message), profiled: await profileAfter(ctx) };
    }
    const result = ToolResult.from(await tool.handler(args, ctx), `The tool ${name}`);
    return { result, profiled: await profileAfter(ctx) };
  }

  // A call, or a step around the AI: the object the handler receives, what it returned, and what leaves on the wire.
  async #answerHook(event, raw) {
    const [method] = HOOKS[event.type];
    const led = this.#tree?.calls && [CALL_START, CALL_SPEECH, CALL_KEYS].includes(event.type);
    const handler = led ? (received, context) => this.#tree.speak(event.type, received, context) : this.#hooks.get(event.type);
    if (!handler && event.type === CALL_SPEECH && this.calls === Calls.AI) {
      throw new BotError("no_handler", `The bot ${this.name} is built with calls: Calls.AI: our AI answers the caller, so no call turn reaches your code. `
        + "Play one of its tools instead (bot.testTool(name, args), or technas run . --tool NAME). The voice itself is not simulated.");
    }
    if (!handler) throw new BotError("no_handler", `The bot ${this.name} has no ${method} handler: add bot.${method}(${HOOKS[event.type][1]}).`);
    const language = event.language ?? this.language;
    const ctx = new Context({ function: this.name, ...raw, secrets: raw?.secrets, log: raw?.log, identite: raw?.identite, documents: raw?.documents, fichiers: raw?.fichiers, credits: this.#credits, sales: this.#salesOf(event, raw), model: this.model },
      { user: User.fromEvent(event), usage: event.usage, persona: event.persona, preloaded: event.preloaded, timezone: event.timezone ?? this.timezone, language, now: event.now, callbacks: event.callbacks,
        state: isPlain(event.state) ? JSON.parse(JSON.stringify(event.state)) : {}, settings: this.#settingsOf(event, raw), profile: event.profile, referral: { given: event.referral, programme: this.#referral }, account: { given: event.account, declared: this.#linksAccounts }, ...(await this.#sdk(raw)) });
    await ctx[CREDITS_TURN]("sync");
    const where = `The ${method} handler`;
    const person = { sender: event.from, country: event.country, language, canShow: event.can_show === true };
    const usage = CallUsage.fromEvent(event.usage);
    const callChannel = callChannelOf(event.channel);
    const groupCall = groupCallOf(event);
    // The event with stream.close() in reach, for a bot that declared bot.callStream.
    const linked = (received, there = this.#stream) => {
      if (there) linkOf.set(received, new CallStreamLink(ctx));
      return received;
    };
    const done = async (wire, more) => ({ wire: streamClosed.has(ctx) ? { ...wire, ...CLOSE_STREAM } : wire, closesStream: streamClosed.has(ctx), state: stateOf(ctx.state), profiled: await profileAfter(ctx), ...more });

    if (event.type === CALL_START || event.type === CALL_SPEECH || event.type === CALL_KEYS) {
      // A turn of a call may ask to be called back (ctx.later, ctx.callback): the person stays on the line meanwhile.
      laterOf.get(ctx).refused = this.#onDue ? null
        : `ctx.later(...) calls this bot back in bot.onDue, and the bot ${this.name} has none: add bot.onDue((due, ctx) => Reply.text("...")).`;
      callbackOf.get(ctx).refused = this.#callbackRefused();
      cancelOf.get(ctx).refused = this.#cancelRefused();
      const offered = event.type === CALL_START ? CallStream.fromEvent(event.stream) : null;
      if (offered) {
        concealedOf.set(ctx, [offered.secret, offered.id].filter(Boolean));
        linked(offered, true);
      }
      const received = event.type === CALL_START ? new CallStart({ id: event.call, ...person, channel: callChannel, stream: offered, ...groupCall })
        : linked(event.type === CALL_KEYS ? new CallKeys({ id: event.call, keys: event.keys, end: event.end, turn: event.turn, elapsed: event.elapsed, usage, ...person,
          spoken: event.spoken, silent: event.silent, channel: callChannel, ...groupCall })
          : new CallTurn({ id: event.call, text: event.text, turn: event.turn, elapsed: event.elapsed, usage, ...person, channel: callChannel, ...groupCall }));
      const say = Say.from(await handler(received, ctx), where);
      this.#mayShow(say, where);
      if (say.menu && !this.#hooked().includes(CALL_KEYS)) {
        throw new ReplyError("A Menu needs bot.onCallKeys: it is where the choice of the caller arrives, pressed or said. Add the handler, and read the choice with MENU.choice(entry).");
      }
      if (event.type !== CALL_START && (say.noVoiceLine || say.noSounds)) {
        throw new ReplyError(`${say.noVoiceLine ? ".withoutVoiceLine()" : ".withoutSounds()"} is chosen when the call starts, in bot.onCallStart, for the whole call: it cannot change during the call.`);
      }
      if (event.type === CALL_START && say.silent) {
        throw new ReplyError("A call starts with a greeting, not Say.silence(): say who answers, e.g. new Say(\"Bonjour, examen blanc.\").withoutVoiceLine().");
      }
      if (say.direct !== null && event.type === CALL_START) {
        throw new ReplyError(`${where} returns the greeting: .live(...) starts during the call, in bot.onCallSpeech or bot.onCallKeys. `
          + "For a call the Technas AI leads from the first second, use new Bot(name, { calls: Calls.AI }).");
      }
      if (say.direct && say.direct.tools) {
        const unknown = say.direct.tools.find((name) => !this.#tools.has(name));
        if (unknown !== undefined) {
          throw new ReplyError(`say.live(..., { tools }) names "${unknown}", which is not a tool of the bot ${this.name}: declare it with bot.tool(...)`
            + (this.#tools.size ? ` (its tools: ${[...this.#tools.keys()].sort().join(", ")}).` : "."));
        }
      }
      if (event.type === CALL_START) {
        if (say.ending || say.actions.length) {
          throw new ReplyError(`${where} returns the greeting only: one sentence, without .${say.ending ?? say.actions[0].kind}(...). Messages and endings belong to bot.onCallSpeech.`);
        }
        const length = say.sentence.trim().length;
        if (!(say.plays.length && !length) && (length < LIMITS.greetingMin || say.sentence.length > LIMITS.greetingLength)) {
          throw new ReplyError(`The greeting of a call has ${LIMITS.greetingMin} to ${LIMITS.greetingLength} characters, this one has ${say.sentence.length}: `
            + "say who answers and that you listen, e.g. \"Bonjour, vous êtes bien à la boutique. Je vous écoute.\"");
        }
      }
      const later = laterOf.get(ctx).asked;
      const callbacks = callbackOf.get(ctx).asked;
      const cancel = cancelOf.get(ctx);
      return done(this.#withLater(say.toWire(), later, callbacks, cancel, ctx), { say, later, callbacks, cancel });
    }
    if (event.type === CALL_VIDEO || event.type === CALL_CAMERA || event.type === CALL_MICROPHONE || event.type === CALL_INTERRUPTED || event.type === CALL_STREAM_STATE) {
      const watched = { [CALL_VIDEO]: CallVideo, [CALL_CAMERA]: CallCamera, [CALL_MICROPHONE]: CallMicrophone, [CALL_INTERRUPTED]: CallInterrupted, [CALL_STREAM_STATE]: CallStreamChange }[event.type];
      const returned = await handler(linked(watched.fromEvent({ ...event, language })), ctx);
      if (returned === undefined || returned === null) return done({}, { say: null });
      const say = Say.from(returned, where);
      const wrong = [[say.handsOff, ".handoff()"], [say.menu !== null && say.menu !== undefined, "a Menu"], [say.direct !== null, ".live(…) or .endLive()"],
        [say.silent && say.shown === null, "Say.silence()"], [say.plays.length > 0, ".play(…)"], [say.actions.length > 0, "a written message or a file"],
        [say.noVoiceLine, ".withoutVoiceLine()"], [say.noSounds, ".withoutSounds()"]].find(([there]) => there);
      if (wrong) {
        throw new ReplyError(`bot.${method} returned ${wrong[1]}: after ${{ [CALL_VIDEO]: "an image", [CALL_CAMERA]: "the camera goes off or back on", [CALL_MICROPHONE]: "the microphone is muted or opened again", [CALL_INTERRUPTED]: "the caller cuts the assistant off", [CALL_STREAM_STATE]: "a change of the live stream" }[event.type]}, the voice says a sentence `
          + "(new Say(\"…\")), says it and hangs up (new Say(\"…\").hangup()), or the bot returns nothing and the call goes on. "
          + "The rest belongs to bot.onCallSpeech and bot.onCallKeys.");
      }
      this.#mayShow(say, where);
      // Say.show(url) alone: the image is shown and nothing is said.
      return done(say.silent ? { montrer: say.toWire().montrer } : say.toWire(), { say });
    }
    if (event.type === CALL_END) {
      const returned = await handler(new CallEnd({ id: event.call, reason: event.reason, duration: event.duration, turns: event.turns,
        transcript: event.transcript, sender: event.from, usage, channel: callChannel, ...groupCall }), ctx);
      if (returned === undefined || returned === null || (returned instanceof Reply && returned.saysNothing)) return done({}, { reply: null });
      const reply = Reply.from(returned, where);
      return done(afterCallWire(reply), { reply });
    }
    if (event.type === TOOL_CALL) {
      const call = new ToolCall({ tool: event.tool, arguments: event.arguments, text: event.text, sender: event.from });
      const returned = await handler(call, ctx);
      if (returned !== undefined && returned !== null && !(returned instanceof Decision)) {
        throw new ToolError(`${where} returned ${show(returned)}: return call.allow(), call.deny("...") or call.replace({ ... }). Returning nothing allows.`);
      }
      const decision = returned ?? call.allow();
      return done(decision.toWire(), { decision });
    }
    const received = event.type === AFTER_REPLY ? new AiReply({ text: event.reply, question: event.text, tools: event.tools, sender: event.from })
      : this.#message({ ...event, choice: null }, language, event.type === UNKNOWN ? event.reason ?? "unknown" : null);
    const returned = await handler(received, ctx);
    if (returned === undefined || returned === null) return done({ passer: true }, { reply: null });
    const reply = Reply.from(returned, where);
    return done(hookWire(reply, method), { reply });
  }

  async #handle(event, raw) {
    if (!isObject(event)) throw new BotError("invalid_event", `handle(event, ctx) takes an event object, received ${show(event)}.`);
    // What the paid calls of ctx.technas were for, on the movements of the AI credits in the Console: this bot, the
    // person (their name, else their number, which Technas masks before writing it down) and the exchange.
    // A copy that keeps what the launcher hid (`identite` and `documents` are not enumerable).
    raw = Object.defineProperties({}, { ...(isObject(raw) ? Object.getOwnPropertyDescriptors(raw) : {}),
      callLabel: { value: callLabelOf(this.name, event), enumerable: true, configurable: true, writable: true },
      track: { value: trackOf(event), enumerable: true, configurable: true, writable: true } });
    if (event.type === TOOL) {
      // A tool may change what the bot keeps of the person: `profil` rides along with the content.
      const { result, profiled } = await this.#answerTool(event, raw, false);
      return { ...result.toWire(), ...profiled.wire };
    }
    // A message of any channel ("whatsapp.message", and the channels to come) is answered the same way.
    if (event.type === ENVELOPE) {
      if (!this.#onEnvelope) throw new BotError("invalid_event", `The bot ${this.name} received ${ENVELOPE} and has no bot.onEnvelope: add one.`);
      const t = event.threshold ?? {};
      const alert = Object.freeze({ threshold: Object.freeze(Number.isInteger(t.percent) ? { kind: "percent", value: t.percent } : { kind: "messages", value: t.messages }),
        remaining: Number(event.remaining) || 0, total: Number(event.total) || 0, credits: typeof event.credits === "number" ? event.credits : null });
      await this.#onEnvelope.handler(alert, raw);
      return { actions: [] };
    }
    // A scheduled task has no conversation: its answer carries the messages to send, never a memory or a profile.
    if (event.type === SCHEDULE) return (await this.#answerSchedule(event, raw)).wire;
    if (isMessageType(event.type) || event.type in HOOKS || event.type === DUE || event.type === CALLBACK || event.type === STATUS || event.type === CHANNEL_CONNECTED
      || event.type === LIMIT || event.type === LIMIT_NEAR || event.type === SALE_PAID || event.type === SALE_REFUNDED || event.type === ACCOUNT_CHANGED) {
      const { wire, state, profiled } = await (isMessageType(event.type) ? this.#answerMessage(event, raw)
        : event.type === LIMIT || event.type === LIMIT_NEAR ? this.#answerLimit(event, raw)
        : event.type === ACCOUNT_CHANGED ? this.#answerAccountChange(event, raw) : event.type === SALE_PAID || event.type === SALE_REFUNDED ? this.#answerSale(event, raw)
        : event.type === DUE ? this.#answerDue(event, raw) : event.type === CALLBACK ? this.#answerCallback(event, raw)
          : event.type === STATUS ? this.#answerStatus(event, raw) : event.type === CHANNEL_CONNECTED ? this.#answerConnected(event, raw) : this.#answerHook(event, raw));
      // The memory: an object replaces it, null erases it, and nothing is said when it was empty and still is.
      // The profile: `profil` only when the handler changed it (null once emptied), never without a person.
      if (Object.keys(state).length) return { ...wire, etat: state, ...profiled.wire };
      return isPlain(event.state) && Object.keys(event.state).length ? { ...wire, etat: null, ...profiled.wire } : { ...wire, ...profiled.wire };
    }
    throw new BotError("invalid_event", `Unknown event type ${show(event.type)}: a bot receives ${[MESSAGE, TOOL, ...Object.keys(HOOKS), DUE, CALLBACK, STATUS, CHANNEL_CONNECTED, ACCOUNT_CHANGED, SCHEDULE, ENVELOPE, LIMIT, LIMIT_NEAR, SALE_PAID, SALE_REFUNDED].map((type) => `"${type}"`).join(", ")}.`);
  }

  /**
   * What `ctx.identity` answers in the turns you play here (in memory): nobody is verified until you say so.
   * `bot.testIdentity.verify("KPODAR Akossiwa")`, `.review()`, `.reject()`, `.withdraw()`; `.started` lists the names
   * declared; `.closed = true` behaves as an account not opened.
   * @returns {MemoryIdentity}
   */
  get testIdentity() {
    return (this.#testIdentity ??= new MemoryIdentity());
  }

  /**
   * The database the turns you play here share (`ctx.db`), in memory, with the rules and the limits of Technas:
   * read what a turn wrote with `await bot.testDb.collection("sessions").find()`, empty it with `bot.testDb.clear()`,
   * move its clock with `bot.testDb.now` (seconds since 1970). `forgetPerson()` forgets the `sender` of the turn.
   * @returns {MemoryDatabase}
   */
  get testDb() {
    return (this.#testDb ??= new MemoryDatabase());
  }

  /**
   * What the turns you play here keep with `ctx.media.put` (in memory): `bot.testFiles.stored` lists the links,
   * `bot.testFiles.dataOf(link)` gives the bytes, `bot.testFiles.clear()` empties it.
   * @returns {MemoryFiles}
   */
  get testFiles() {
    return (this.#testFiles ??= new MemoryFiles());
  }

  /**
   * Plays a message on this machine, as the channel would: no network, no key, nothing sent.
   * Gives the reply and the memory after it; pass that memory back as `state` to play the next turn.
   * `technas`: what `ctx.technas` is during the test, e.g. a fake client, so that nothing is called.
   * `replyTo`: the id of the message the person answers. `location`: the place the person shares.
   * `id`: the id of this message (what `.quote(message)` quotes). For a file, see `testMedia`.
   * `after`: the result this message answers. When it ended with buttons and `text` names one of them (« changer
   * langue » for « Changer de langue »), the message arrives as the tap, as on WhatsApp: `message.choice` is set and
   * `message.choiceTyped` keeps what was written.
   * `channel`: `Channel.INSTAGRAM` or `Channel.MESSENGER`, when the bot declares it; `result.fallbacks` then says what
   * the person sees differently there.
   *
   *   const menu = await bot.testMessage("menu");
   *   const next = await bot.testMessage("changer langue", { state: menu.state, after: menu });
   *
   * @param {string} text what the person writes
   * @param {{ state?: Record<string, unknown>, choice?: string, sender?: string, name?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object, id?: string | null, replyTo?: string,
   *   location?: { latitude: number, longitude: number }, media?: Media, mediaRefused?: string, channel?: string,
   *   after?: MessageResult, proofs?: boolean | string[], account?: true | string[] }} [options]
   *   account: what `ctx.account` says, when the bot has `bot.linkAccounts()`: true (linking is open, this person linked
   *   nothing) or the channels they linked, `[Channel.WHATSAPP, Channel.TELEGRAM]`; left out, linking is not open
   *   proofs: true (or the tokens of the person's pages) offers `ctx.preuves`, as on an account where Technas opened public
   *   card pages; read what was claimed in `result.wire.preuves`
   * @returns {Promise<MessageResult>}
   */
  async testMessage(text = "", options = {}) {
    let { choice = null } = options;
    let typed = null;
    const after = options.after?.reply;
    if (choice === null && after instanceof Reply && String(text).trim() && after.options.length && !after.freeText) {
      // Loaded here only: this file travels ALONE in a deployed bot, where testMessage is never played.
      const { match: matchTyped } = await import("./typed_choice.js");
      const found = matchTyped(String(text), after.options.map((c) => ({ id: c.id, title: c.title })));
      if (found) [choice, typed, text] = [found.option.id, String(text), found.option.title];
    }
    const { state = {}, name = "Test", country = null, secrets = {}, now, log = () => {}, technas,
      id = null, replyTo = null, location = null, media = null, mediaRefused = null, channel = Channel.WHATSAPP, settings, profile, proofs = false, account = null, group = null, receiver = null } = options;
    if (receiver !== null) {
      if (!(receiver instanceof Receiver)) {
        throw new BotError("invalid_event", `testMessage: \`receiver\` is a Receiver, e.g. { receiver: new Receiver("17841400000000001", { reference: "pro-42" }) }, received ${show(receiver)}.`);
      }
      if (channel !== Channel.INSTAGRAM && channel !== Channel.MESSENGER) {
        throw new BotError("invalid_event", "testMessage: `receiver`: only Instagram and Messenger say which account received the message, write { channel: Channel.INSTAGRAM } or { channel: Channel.MESSENGER } with it.");
      }
    }
    if (group !== null) {
      if (!(group instanceof GroupChat)) {
        throw new BotError("invalid_event", `testMessage: \`group\` is a GroupChat, e.g. { group: new GroupChat({ name: "Classe B1", size: 12 }) }, received ${show(group)}.`);
      }
      if (!this.#groupChats) {
        throw new BotError("invalid_bot", `testMessage: \`group\`: the bot ${this.name} does not answer in groups, add bot.groupChats() once, under the bot. Without it Technas never hands it a message of a group.`);
      }
      if (channel !== Channel.TECHNAS_CHAT) {
        throw new BotError("invalid_event", "testMessage: `group`: groups are on Technas Chat only, write { channel: Channel.TECHNAS_CHAT } with it.");
      }
    }
    let { sender = "22890000000" } = options;
    if (channel !== Channel.WHATSAPP && WRITTEN.includes(channel)) {
      if (!this.channels.includes(channel)) {
        throw new BotError("invalid_event", `The bot ${this.name} does not answer on ${channelName(channel)}: declare it, `
          + `new Bot("${this.name}", { channels: [Channel.WHATSAPP, Channel.${channel.toUpperCase()}] }).`);
      }
      if (sender === "22890000000") sender = testPerson(channel);     // as Technas names a person who has no phone number here
    }
    if (!isPlain(state)) throw new StateError(`testMessage: \`state\` is a plain object, received ${show(state)}.`);
    if (replyTo !== null && (typeof replyTo !== "string" || !replyTo)) {
      throw new BotError("invalid_event", `testMessage: \`replyTo\` is the id of the message the person answers, e.g. { replyTo: "wamid.1" }, received ${show(replyTo)}.`);
    }
    if (location !== null && !(isObject(location) && [[location.latitude, 90], [location.longitude, 180]].every(([degrees, most]) => typeof degrees === "number" && Math.abs(degrees) <= most))) {
      throw new BotError("invalid_event", `testMessage: \`location\` is a place, e.g. { location: { latitude: 6.13, longitude: 1.22 } }, received ${show(location)}.`);
    }
    if (media !== null && !(media instanceof Media)) {
      throw new BotError("invalid_event", `testMessage: \`media\` is a Media: play a file of this machine with bot.testMedia("./photo.jpg"), received ${show(media)}.`);
    }
    if (mediaRefused !== null && !Object.values(MediaRefused).includes(mediaRefused)) {
      throw new BotError("invalid_event", `testMessage: \`mediaRefused\` is a MediaRefused constant (MediaRefused.TOO_LARGE, MediaRefused.UNAVAILABLE), received ${show(mediaRefused)}.`);
    }
    if (typeof proofs !== "boolean" && !(Array.isArray(proofs) && proofs.every((token) => typeof token === "string"))) {
      throw new BotError("invalid_event", `testMessage: \`proofs\` is true, or the tokens of the person's pages, received ${show(proofs)}.`);
    }
    if (account !== null && !this.#linksAccounts) {
      throw new BotError("invalid_bot", `testMessage: \`account\`: the bot ${this.name} does not link accounts, add bot.linkAccounts().`);
    }
    const moment = Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000);
    // The person just wrote: WhatsApp's 24 hours are open (less the 15 minutes Technas keeps).
    const event = { type: `${channel}${MESSAGE_SUFFIX}`, ...(account === null ? {} : { account: localAccount(account, "testMessage") }), channel, id, text, choice, ...(typed ? { choice_typed: typed } : {}), ...(group === null ? {} : { group: group.toWire() }), ...(receiver === null ? {} : { receiver: receiver.toWire() }), ...(channel === Channel.TECHNAS_CHAT ? { can_update: true } : {}), from: sender, name, country, language: this.language, timezone: this.timezone,
      now: moment, reply_window_until: moment + WINDOW_SECONDS, state, media: media ? media.toWire() : null,
      media_refused: mediaRefused, reply_to: replyTo === null ? null : { id: replyTo },
      location: location === null ? null : { latitude: location.latitude, longitude: location.longitude }, callbacks: localCallbacks(),
      profile: testProfile(profile, "testMessage"), ...(proofs === false ? {} : { proofs: localProofs(proofs === true ? [] : proofs) }) };
    const answer = await this.#answerMessage(event, { [TRIAL]: true, version: 0, secrets, log, technas, settings: this.#testSettings(settings, "testMessage"), track: testTrack(options.track, "testMessage"), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    noPaymentOnTelegram(channel, answer.wire);
    // Loaded here only: this file travels ALONE in a deployed bot, where testMessage is never played.
    const { fallbacks } = await import("./channels.js");
    return new MessageResult(answer.reply, answer.state, answer.later, answer.callbacks, answer.cancel, answer.profiled.profile, answer.wire,
      channel, fallbacks(answer.wire, channel), answer.updates);
  }

  /**
   * Plays a reminder asked with `ctx.later`, on this machine, without waiting: no network, nothing sent.
   *
   *   const first = await bot.testMessage("analyse");                       // the handler asks ctx.later(...)
   *   const due = await bot.testDue(first.later[0].data, { state: first.state });
   *   const again = await bot.testDue(first.later[0].data, { attempt: 2, key: first.later[0].key, canReply: false });   // 24 hours over: nothing sent
   *   const replayed = await bot.testDue(first.later[0].data, { retry: 1 });   // played again after your code failed
   *   const said = await bot.testDue({ order: "42" }, { channel: Channel.CALL });   // still on the call: said.say, said.reply
   *
   * @param {unknown} [data] what `ctx.later({ data })` gave (converted as there)
   * @param {{ attempt?: number, key?: string | null, retry?: number, canReply?: boolean, blocked?: string | null, late?: number, origin?: string | null, task?: string,
   *   state?: Record<string, unknown>, sender?: string, name?: string, country?: string, secrets?: Record<string, string>,
   *   now?: Date, log?: Function, technas?: object, channel?: string, call?: string }} [options]
   *   channel: Channel.CALL plays it while the person is still on the call that asked it (`due.onCall`; `.say` is what the
   *   voice says, `.reply` what leaves by message); attempt: its place in the chain, 1 to 100; key: what ctx.later({ key }) gave (`due.key`);
   *   retry: 0, or 1 and 2 to play it as Technas plays it again after a failure (`due.retry`); canReply: false plays it as WhatsApp's 24 hours over (`blocked`:
   *   `Blocked.WINDOW_CLOSED` by default, or `Blocked.HANDED_OVER`): the handler runs, nothing is sent, `.state` is kept;
   *   origin: the id of the message that started the chain (`due.origin`)
   * @returns {Promise<DueResult>}
   */
  async testDue(data = null, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testDue: the options are an object, e.g. { attempt: 2 }, received ${show(options)}.`);
    const { attempt = 1, key = null, retry = 0, canReply = true, blocked = null, late = 0, origin = "essai", task = "essai", state = {}, sender = "22890000000",
      name = "Test", country = null, secrets = {}, now, log = () => {}, technas, channel = Channel.WHATSAPP, call = "essai", settings, profile } = options;
    testChannel(channel, "testDue");
    const named = keyOf(key, "testDue({ key })", "invalid_event");
    retryOf(retry, "testDue");
    const plain = laterData(data, "testDue: the data");
    if (!Number.isInteger(attempt) || attempt < 1 || attempt > LIMITS.laterChain) {
      throw new BotError("invalid_event", `testDue: \`attempt\` is the place of the reminder in its chain, 1 to ${LIMITS.laterChain}, received ${show(attempt)}.`);
    }
    if (blocked !== null && !Object.values(Blocked).includes(blocked)) {
      throw new BotError("invalid_event", `testDue: \`blocked\` is a Blocked constant (Blocked.WINDOW_CLOSED, Blocked.HANDED_OVER) or null, received ${show(blocked)}.`);
    }
    if (typeof canReply !== "boolean") throw new BotError("invalid_event", `testDue: \`canReply\` is true or false, received ${show(canReply)}.`);
    if (!isPlain(state)) throw new StateError(`testDue: \`state\` is a plain object, received ${show(state)}.`);
    // A reminder that is blocked cannot reply, and one that cannot reply says why.
    const shut = blocked ?? (canReply ? null : Blocked.WINDOW_CLOSED);
    const moment = Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000);
    // The 24 hours are over only when that is why it is blocked: a conversation with your team keeps them open.
    const window = shut === Blocked.WINDOW_CLOSED ? null : moment + WINDOW_SECONDS;
    const event = { type: DUE, channel, ...(channel === Channel.TECHNAS_CHAT ? { can_update: true } : {}), ...(channel === Channel.CALL ? { call } : {}), ...(canShowOf(options.canShow, "testDue") ? { can_show: true } : {}), task, data: plain, ...(named === null ? {} : { key: named }), attempt, retry, late, can_reply: shut === null, reply_window_s: shut === null ? 85500 : 0,
      blocked: shut, origin_id: origin, from: sender, name, country, language: this.language, timezone: this.timezone,
      now: moment, reply_window_until: window, state, callbacks: localCallbacks(), profile: testProfile(profile, "testDue") };
    const answer = await this.#answerDue(event, { [TRIAL]: true, version: 0, secrets, log, technas, settings: this.#testSettings(settings, "testDue"), track: testTrack(options.track, "testDue"), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    return new DueResult(answer.reply, answer.due.canReply, answer.state, answer.later, answer.callbacks, answer.say, answer.cancel, answer.profiled.profile);
  }

  // One event of a limit, played here: the common fields of the wire, then the handler, and the exact answer.
  async #playLimit(method, options, build) {
    const { state = {}, sender = "22890000000", name = "Test", country = null, secrets = {}, now, log = () => {}, technas, settings, profile, window = true } = options;
    if (!isPlain(state)) throw new StateError(`${method}: \`state\` is a plain object, received ${show(state)}.`);
    if (typeof window !== "boolean") throw new BotError("invalid_event", `${method}: \`window\` is true or false (WhatsApp's 24 hours), received ${show(window)}.`);
    const moment = Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000);
    const values = this.#testSettings(settings, method);
    const { per, ...event } = build(values);
    const logs = [];
    const kept = (...said) => {
      logs.push(said.map((value) => (typeof value === "string" ? value : typeof value === "object" && value !== null && !(value instanceof Error) ? JSON.stringify(value) : String(value))).join(" "));
      return log(...said);
    };
    const answer = await this.#answerLimit({ ...event, resets_at: moment + (per === Period.DAY ? 1 : 31) * 86400, from: sender, name, country, language: this.language,
      timezone: this.timezone, now: moment, reply_window_until: window ? moment + WINDOW_SECONDS : null, state, callbacks: localCallbacks(), profile: testProfile(profile, method) },
    { [TRIAL]: true, version: 0, secrets, log: kept, technas, settings: values, track: testTrack(options.track, method), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    const wire = { ...answer.wire, ...(Object.keys(answer.state).length ? { etat: answer.state } : Object.keys(state).length ? { etat: null } : {}), ...answer.profiled.wire };
    return { ...answer, logs, wire, profile: answer.profiled.profile };
  }

  /**
   * Plays a message past the limit of `per` (declared with `bot.limits`), on this machine: what `bot.onLimit` receives.
   * No network, nothing sent.
   *
   *   const turn = await bot.testLimit("encore une question");
   *   turn.reply.options[0].id;                                                     // "pack"
   *   const paid = await bot.testLimit("", { choice: "pack", first: false, state: turn.state });
   *
   * The value of the limit follows `settings` (`messages_per_day`…), as on Technas.
   *
   * @param {string} [text] what the person writes
   * @param {{ choice?: string | null, per?: string, count?: number | null, first?: boolean, state?: Record<string, unknown>, sender?: string,
   *   name?: string, country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object,
   *   settings?: Record<string, unknown>, profile?: Record<string, unknown> }} [options]
   *   count: the messages counted in the period (the limit by default); first: the first refusal of the period
   * @returns {Promise<LimitTurn>}
   */
  async testLimit(text = "", options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testLimit: the options are an object, e.g. { per: Period.MONTH }, received ${show(options)}.`);
    const { choice = null, per = Period.DAY, count = null, first = true } = options;
    const limit = this.#messageLimits.find((one) => one.per === per);
    if (!limit) {
      throw new BotError("invalid_event", `testLimit({ per: ${show(per)} }): the bot declares no limit of messages for that period (bot.limits(new PerUser({ messages: 50, per: Period.DAY }))).`);
    }
    const { window: _, ...rest } = options;
    const turn = await this.#playLimit("testLimit", rest, (settings) => {
      const value = limit.setting === null ? limit.messages : settings[limit.setting] ?? limit.messages;
      return { type: LIMIT, channel: Channel.WHATSAPP, per, id: "essai", text: String(text), choice, limit: { messages: value, period: per, scope: LimitScope.USER },
        count: count ?? value, first };
    });
    return new LimitTurn(turn.reply, turn.reply !== null, turn.state, turn.logs, turn.wire, turn.granted, turn.profile);
  }

  // The limit of calls a test plays: the one named, or the first one declared.
  #callLimitOf(method, { calls = false, callMinutes = false, per = Period.DAY, scope = LimitScope.USER }) {
    if (calls && callMinutes) throw new BotError("invalid_event", `${method}({ calls: true }) or ${method}({ callMinutes: true }): one measure.`);
    if (!Object.values(LimitScope).includes(scope)) throw new BotError("invalid_event", `${method}({ scope }) is LimitScope.USER or LimitScope.BOT (got ${show(scope)}).`);
    if (per !== Period.DAY && per !== Period.MONTH) throw new BotError("invalid_event", `${method}({ per }) is Period.DAY or Period.MONTH (got ${show(per)}).`);
    const found = this.#callRules.find((one) => one.per === per && one.scope === scope && (!calls || one.calls !== null) && (!callMinutes || one.callMinutes !== null));
    if (!found) {
      throw new BotError("invalid_event", `${method}: the bot declares no such limit of calls for ${per === Period.DAY ? "Period.DAY" : "Period.MONTH"} and `
        + `${scope === LimitScope.USER ? "LimitScope.USER" : "LimitScope.BOT"} (it declares ${JSON.stringify(this.#callRules.map((one) => one.toWire()))}): `
        + "bot.limits(new PerUser({ calls: 3, per: Period.DAY })).");
    }
    return found;
  }

  /**
   * Plays a call REFUSED by a limit of calls (declared with `bot.limits`), on this machine: what `bot.onLimit` receives.
   *
   *   const turn = await bot.testCallLimit();                      // the 4th call of the day: not taken
   *   turn.sent; turn.reply.texts;
   *   const closed = await bot.testCallLimit({ window: false });   // 24 hours over: nothing is written, closed.sent is false
   *
   * `calls: true` or `callMinutes: true`, `per` and `scope` (`LimitScope.BOT` for a `PerBot`) choose the limit; without
   * them, the first one declared for the day and per person. No call is placed and no voice speaks: only YOUR `onLimit`
   * runs. `window: false`: WhatsApp's 24 hours are over, so what it returns is not sent (a call does not open them).
   *
   * @param {{ calls?: boolean, callMinutes?: boolean, per?: string, scope?: string, count?: number | null, first?: boolean, window?: boolean,
   *   call?: string, state?: Record<string, unknown>, sender?: string, secrets?: Record<string, string>, now?: Date, log?: Function,
   *   technas?: object, settings?: Record<string, unknown>, profile?: Record<string, unknown> }} [options]
   *   count: what was counted (the limit by default); first: the first refusal of the period
   * @returns {Promise<LimitTurn>}
   */
  async testCallLimit(options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallLimit: the options are an object, e.g. { per: Period.MONTH }, received ${show(options)}.`);
    const limit = this.#callLimitOf("testCallLimit", options);
    const { count = null, first = true, call = "essai", window = true } = options;
    const turn = await this.#playLimit("testCallLimit", options, () => ({ type: LIMIT, channel: Channel.CALL, call, per: limit.per,
      limit: { calls: limit.calls, call_minutes: limit.callMinutes, period: limit.per, scope: limit.scope }, count: count ?? limit.calls ?? limit.callMinutes, first }));
    return new LimitTurn(turn.reply, window && turn.reply !== null, turn.state, turn.logs, turn.wire, turn.granted, turn.profile);
  }

  /**
   * Plays an alert before a limit of calls (`callAlerts`), on this machine: what `bot.onLimitNear` receives.
   *
   *   bot.limits(new PerUser({ callMinutes: 60, per: Period.MONTH }), { callAlerts: [80] });
   *   const turn = await bot.testLimitNear({ per: Period.MONTH });       // 80 % of the 60 minutes: 48 used, 12 left
   *   const late = await bot.testLimitNear(95, { per: Period.MONTH });   // one of the alerts declared
   *
   * `percent`: the first alert declared when it is left out. The limit is chosen as in `testCallLimit`; `used` is the
   * first count that crosses the alert, as on Technas.
   *
   * @param {number | object | null} [percent]
   * @param {{ calls?: boolean, callMinutes?: boolean, per?: string, scope?: string, call?: string, state?: Record<string, unknown>, sender?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object, settings?: Record<string, unknown>,
   *   profile?: Record<string, unknown> }} [options]
   * @returns {Promise<LimitNearTurn>}
   */
  async testLimitNear(percent = null, options = {}) {
    if (isObject(percent)) [percent, options] = [null, percent];
    if (!isObject(options)) throw new BotError("invalid_event", `testLimitNear: the options are an object, e.g. { per: Period.MONTH }, received ${show(options)}.`);
    if (!this.#callAlerts.length) throw new BotError("invalid_event", "testLimitNear: the bot declares no alert (bot.limits(..., { callAlerts: [80] })).");
    const crossed = percent ?? this.#callAlerts[0];
    if (!this.#callAlerts.includes(crossed)) throw new BotError("invalid_event", `testLimitNear(${show(percent)}): the bot declares the alerts ${JSON.stringify(this.#callAlerts)}.`);
    const limit = this.#callLimitOf("testLimitNear", options);
    const value = limit.calls ?? limit.callMinutes;
    const used = Math.min(value, Math.ceil(value * crossed / 100));              // the first count at or past the alert
    const { window: _, ...rest } = options;
    const turn = await this.#playLimit("testLimitNear", rest, () => ({ type: LIMIT_NEAR, channel: Channel.CALL, call: options.call ?? "essai", per: limit.per, percent: crossed,
      limit: { calls: limit.calls, call_minutes: limit.callMinutes, period: limit.per, scope: limit.scope }, used, remaining: value - used }));
    return new LimitNearTurn(turn.state, turn.logs, turn.wire, turn.granted, turn.profile);
  }

  /**
   * Plays a return address called by your server (or expired), on this machine, without a server: no network, nothing sent.
   *
   *   const turn = await bot.testMessage("document");                     // the handler asks ctx.callback(...)
   *   const job = turn.callbacks[0];                                      // job.url, job.data, job.key
   *   const done = await bot.testCallback({ link: "https://example.com/d.pdf" }, { data: job.data, state: turn.state });
   *   const late = await bot.testCallback(null, { data: job.data, expired: true });          // nobody called in time
   *   const kept = await bot.testCallback({ link: "…" }, { data: job.data, canReply: false }); // 24 hours over: nothing sent
   *   const again = await bot.testCallback({ link: "…" }, { data: job.data, key: job.key, retry: 1 }); // played again after a failure
   *
   * A signed address plays the same: Technas checks the signature before your code runs, and answers 401 to a wrong one.
   *
   * @param {unknown} [body] what your server sends, plain JSON of 16 KB at most (null for an empty body)
   * @param {{ data?: unknown, key?: string | null, retry?: number, expired?: boolean, attempt?: number, canReply?: boolean, blocked?: string | null, origin?: string | null,
   *   task?: string, state?: Record<string, unknown>, sender?: string, name?: string, country?: string, secrets?: Record<string, string>,
   *   now?: Date, log?: Function, technas?: object, channel?: string, call?: string }} [options]
   *   channel: Channel.CALL plays it while the person is still on the call that asked it; data: what `ctx.callback({ data })` gave; expired: true plays an address nobody called (no body); canReply: false
   *   plays it as WhatsApp's 24 hours over (`blocked`: `Blocked.WINDOW_CLOSED` by default, or `Blocked.HANDED_OVER`)
   * @returns {Promise<CallbackTurn>}
   */
  async testCallback(body = null, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallback: the options are an object, e.g. { data: { job: "a1" } }, received ${show(options)}.`);
    const { data = null, key = null, retry = 0, expired = false, attempt = 1, canReply = true, blocked = null, origin = "essai", task = "essai", state = {},
      sender = "22890000000", name = "Test", country = null, secrets = {}, now, log = () => {}, technas, channel = Channel.WHATSAPP, call = "essai", settings, profile } = options;
    testChannel(channel, "testCallback");
    const named = keyOf(key, "testCallback({ key })", "invalid_event");
    retryOf(retry, "testCallback");
    if (typeof expired !== "boolean") throw new BotError("invalid_event", `testCallback: \`expired\` is true or false, received ${show(expired)}.`);
    if (expired && body !== null && body !== undefined) {
      throw new BotError("invalid_event", "testCallback: an expired address was never called: it has no body. Give null: bot.testCallback(null, { expired: true }).");
    }
    const sent = callbackBody(body);
    const plain = callbackData(data, "testCallback: the data");
    if (!Number.isInteger(attempt) || attempt < 1 || attempt > LIMITS.laterChain) {
      throw new BotError("invalid_event", `testCallback: \`attempt\` is the place of the address in its chain, 1 to ${LIMITS.laterChain}, received ${show(attempt)}.`);
    }
    if (blocked !== null && !Object.values(Blocked).includes(blocked)) {
      throw new BotError("invalid_event", `testCallback: \`blocked\` is a Blocked constant (Blocked.WINDOW_CLOSED, Blocked.HANDED_OVER) or null, received ${show(blocked)}.`);
    }
    if (typeof canReply !== "boolean") throw new BotError("invalid_event", `testCallback: \`canReply\` is true or false, received ${show(canReply)}.`);
    if (!isPlain(state)) throw new StateError(`testCallback: \`state\` is a plain object, received ${show(state)}.`);
    const shut = blocked ?? (canReply ? null : Blocked.WINDOW_CLOSED);
    const moment = Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000);
    const event = { type: CALLBACK, channel, ...(channel === Channel.TECHNAS_CHAT ? { can_update: true } : {}), ...(channel === Channel.CALL ? { call } : {}), ...(canShowOf(options.canShow, "testCallback") ? { can_show: true } : {}), task, data: plain, ...(named === null ? {} : { key: named }), body: sent, expired, expires: moment,
      received: expired ? null : moment, attempt, retry, can_reply: shut === null, reply_window_s: shut === null ? 85500 : 0, blocked: shut, origin_id: origin, from: sender, name, country,
      language: this.language, timezone: this.timezone, now: moment, reply_window_until: shut === Blocked.WINDOW_CLOSED ? null : moment + WINDOW_SECONDS, state, callbacks: localCallbacks(),
      profile: testProfile(profile, "testCallback") };
    const answer = await this.#answerCallback(event, { [TRIAL]: true, version: 0, secrets, log, technas, settings: this.#testSettings(settings, "testCallback"), track: testTrack(options.track, "testCallback"), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    return new CallbackTurn(answer.reply, answer.result.canReply, answer.state, answer.later, answer.callbacks, answer.say, answer.cancel, answer.profiled.profile);
  }

  /**
   * Plays a run of a scheduled task, on this machine, now: no network, nothing sent. Gives back a `ScheduleResult`
   * (`.run`, `.sends`, `.logs`, `.wire`).
   *
   *   const played = await bot.testSchedule("morning");                  // the next run of the task "morning"
   *   assert.deepEqual(played.sends.map((send) => send.to), ["22890000000"]);
   *   assert.ok(played.sends[0].reply.texts[0].startsWith("Le mot du jour"));
   *
   * `name`: the task (the only one when the bot has one). `at`: the time it was due, a Date or a LocalTime (default:
   * its next run). `retry`: 0, or 1 and 2 as Technas plays it again after a failure. `late`: how late it is played, a
   * `Duration` or seconds. `ctx.db` is `bot.testDb`, shared with the other turns you play here.
   *
   * @param {string | null} [name]
   * @param {{ at?: Date | LocalTime, retry?: number, late?: Duration | number, secrets?: Record<string, string>, log?: Function, technas?: object,
   *   settings?: Record<string, string | number | boolean> }} [options]
   * @returns {Promise<ScheduleResult>}
   */
  async testSchedule(name = null, options = {}) {
    if (isObject(name) && !Object.keys(options).length) [name, options] = [null, name];
    if (!isObject(options)) throw new BotError("invalid_event", `testSchedule: the options are an object, e.g. { retry: 1 }, received ${show(options)}.`);
    const unknown = Object.keys(options).find((key) => !["at", "retry", "late", "secrets", "log", "technas", "settings"].includes(key));
    if (unknown) throw new BotError("invalid_event", `testSchedule takes { at, retry, late, secrets, log, technas, settings }: \`${unknown}\` is not one of them.`);
    const { at = null, retry = 0, late = 0, secrets = {}, log = () => {}, technas, settings } = options;
    const names = [...this.#schedules.keys()];
    if (!names.length) throw new BotError("no_handler", `The bot ${this.name} has no bot.onSchedule: add bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: "morning" }, (run, ctx) => { ... }).`);
    if (name === null || name === undefined) {
      if (names.length > 1) throw new BotError("invalid_event", `testSchedule(name): the bot has ${names.length} tasks, ${names.sort().join(", ")}. Name one, e.g. bot.testSchedule("${names[0]}").`);
      [name] = names;
    }
    if (!this.#schedules.has(name)) throw new BotError("invalid_event", `testSchedule(${show(name)}): the tasks are ${names.sort().join(", ")}.`);
    retryOf(retry, "testSchedule");
    const { schedule } = this.#schedules.get(name);
    const wire = schedule.toWire(name, this.timezone);
    const when = at === null || at === undefined ? schedule.nextRuns({ count: 1, timezone: this.timezone })[0].date : at instanceof LocalTime ? at.date : at;
    if (!(when instanceof Date) || !Number.isFinite(when.getTime())) {
      throw new BotError("invalid_event", `testSchedule: \`at\` is the time the run was due, a Date (or a LocalTime), e.g. new Date("2027-01-04T08:00:00Z"), received ${show(at)}.`);
    }
    const lateSeconds = late instanceof Duration ? late.seconds : late;
    if (!Number.isInteger(lateSeconds) || lateSeconds < 0) {
      throw new BotError("invalid_event", `testSchedule: \`late\` is a Duration (Duration.minutes(3)) or whole seconds, 0 or more, received ${show(late)}.`);
    }
    const due = when.getTime() / 1000;
    const event = { type: SCHEDULE, schedule: name, scheduled: due, run: `${name}-${Math.floor(due)}`, cron: wire.cron, retry, late: lateSeconds,
      timezone: wire.fuseau, language: this.language, now: due + lateSeconds };
    const logs = [];
    const kept = (...values) => {
      logs.push(values.map((value) => (typeof value === "string" ? value : typeof value === "object" && value !== null && !(value instanceof Error) ? JSON.stringify(value) : String(value))).join(" "));
      return log(...values);
    };
    const answer = await this.#answerSchedule(event, { [TRIAL]: true, version: 0, secrets, log: kept, technas, settings: this.#testSettings(settings, "testSchedule"),
      deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for("schedule") });
    return new ScheduleResult(answer.run, answer.sends, logs, answer.wire);
  }

  /**
   * Plays an account that was just connected with a link, on this machine: what `bot.onChannelConnected` receives.
   *
   *   const seen = await bot.testChannelConnected(Channel.MESSENGER, { accountId: "100000000000001", accountName: "Salon Awa" });
   *   seen.wire                                                   // {}: nothing is sent to anyone
   *
   * @param {string} [channel] `Channel.WHATSAPP`, `Channel.INSTAGRAM` or `Channel.MESSENGER`, one the bot declares
   * @param {{ accountId?: string, accountName?: string, state?: Record<string, unknown>, secrets?: Record<string, string>, now?: Date, log?: Function,
   *   technas?: object, settings?: Record<string, unknown> }} [options]
   * @returns {Promise<ChannelConnectedResult>}
   */
  async testChannelConnected(channel = Channel.INSTAGRAM, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testChannelConnected: the options are an object, e.g. { accountName: "salon.awa" }, received ${show(options)}.`);
    const { accountId = "17841400000000001", accountName = "salon.awa", reference = null, state = {}, secrets = {}, now, log = () => {}, technas, settings } = options;
    if (reference !== null && (typeof reference !== "string" || !REFERENCE.test(reference))) throw new BotError("invalid_event", `testChannelConnected: \`reference\` is ${REFERENCE_RULE}, received ${show(reference)}.`);
    if (!LINKED.includes(channel)) {
      throw new BotError("invalid_event", `testChannelConnected(${show(channel)}): Channel.WHATSAPP, Channel.INSTAGRAM or Channel.MESSENGER. Only a WhatsApp number, an Instagram account or a Facebook page is connected with a link.`);
    }
    if (!this.channels.includes(channel)) {
      const name = { [Channel.INSTAGRAM]: "Instagram", [Channel.MESSENGER]: "Messenger", [Channel.WHATSAPP]: "WhatsApp" }[channel];
      throw new BotError("invalid_event", `The bot ${this.name} does not answer on ${name}: declare it, new Bot(name, { channels: [Channel.WHATSAPP, Channel.${name.toUpperCase()}] }).`);
    }
    if (typeof accountId !== "string" || !accountId.trim()) throw new BotError("invalid_event", "testChannelConnected: `accountId` is the id Meta gives the account or the page, e.g. \"17841400000000001\".");
    if (typeof accountName !== "string") throw new BotError("invalid_event", `testChannelConnected: \`accountName\` is a text, received ${show(accountName)}.`);
    if (!isPlain(state)) throw new StateError(`testChannelConnected: \`state\` is a plain object, received ${show(state)}.`);
    const logs = [];
    const kept = (...values) => {
      logs.push(values.map((value) => (typeof value === "string" ? value : typeof value === "object" && value !== null && !(value instanceof Error) ? JSON.stringify(value) : String(value))).join(" "));
      return log(...values);
    };
    const event = { type: CHANNEL_CONNECTED, channel, account: { id: accountId, name: accountName, ...(reference === null ? {} : { reference }) }, state,
      now: Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000) };
    const answer = await this.#answerConnected(event, { [TRIAL]: true, version: 0, secrets, log: kept, technas, settings: this.#testSettings(settings, "testChannelConnected"),
      deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, db: this.testDb._for("channel") });
    const wire = Object.keys(answer.state).length ? { etat: answer.state } : Object.keys(state).length ? { etat: null } : {};
    return new ChannelConnectedResult(answer.connected, answer.state, logs, wire);
  }

  /**
   * Plays a status of a tracked message, on this machine: what `bot.onStatus` receives. No network, nothing sent.
   *
   *   const asked = await bot.testMessage("go", { now: MONDAY_NOON });                     // .track("q1") in the reply
   *   const seen = await bot.testStatus(StatusKind.READ, { key: "q1", at: new Date(MONDAY_NOON.getTime() + 20_000), state: asked.state });
   *   const lost = await bot.testStatus(StatusKind.FAILED, { key: "q1", errorCode: 131047 });
   *
   * `kind`: a `StatusKind` the bot receives (throws when `bot.onStatus([...], …)` does not name it: Technas would not
   * call it). `at` and `sentAt`: a Date, or seconds since 1970 (default: `now`). `errorCode` and `errorTitle`: for
   * `StatusKind.FAILED` only. Gives `.state`, `.logs` (what the handler logged) and `.wire` (the exact answer: `{}` or
   * `{ etat }`, never anything for the person).
   *
   * @param {string} [kind] a `StatusKind` constant, `StatusKind.READ` by default
   * @param {{ key?: string | null, at?: Date | number, sentAt?: Date | number, messageId?: string, errorCode?: number | null, errorTitle?: string | null,
   *   state?: Record<string, unknown>, sender?: string, name?: string, country?: string | null, secrets?: Record<string, string>, now?: Date,
   *   log?: Function, technas?: object }} [options]
   * @returns {Promise<StatusResult>}
   */
  async testStatus(kind = StatusKind.READ, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testStatus: the options are an object, e.g. { key: "q1" }, received ${show(options)}.`);
    const { key = null, at = null, sentAt = null, messageId = "wamid.test", errorCode = null, errorTitle = null, state = {}, sender = "22890000000", name = "Test",
      country = null, secrets = {}, now, log = () => {}, technas, settings, profile } = options;
    if (!Object.values(StatusKind).includes(kind)) {
      throw new BotError("invalid_event", `testStatus(${show(kind)}): StatusKind.SENT, DELIVERED, READ or FAILED.`);
    }
    if (this.#onStatus && this.#statusKinds.length && !this.#statusKinds.includes(kind)) {
      throw new BotError("invalid_event", `The bot receives ${this.#statusKinds.map((one) => `"${one}"`).join(", ")} only (bot.onStatus([...], ...)): `
        + `Technas would not call it for "${kind}".`);
    }
    if ((errorCode !== null || errorTitle !== null) && kind !== StatusKind.FAILED) {
      throw new BotError("invalid_event", "testStatus: errorCode and errorTitle come with StatusKind.FAILED only.");
    }
    if (errorCode !== null && !Number.isInteger(errorCode)) throw new BotError("invalid_event", `testStatus: \`errorCode\` is WhatsApp's code, a whole number, e.g. 131047, received ${show(errorCode)}.`);
    if (errorTitle !== null && typeof errorTitle !== "string") throw new BotError("invalid_event", `testStatus: \`errorTitle\` is a text, received ${show(errorTitle)}.`);
    if (typeof messageId !== "string" || !messageId) throw new BotError("invalid_event", `testStatus: \`messageId\` is the id WhatsApp gave the message, e.g. "wamid.1", received ${show(messageId)}.`);
    if (!isPlain(state)) throw new StateError(`testStatus: \`state\` is a plain object, received ${show(state)}.`);
    const named = keyOf(key, "testStatus({ key })", "invalid_event");
    const moment = Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000);
    const when = (value, what) => {
      if (value === null || value === undefined) return moment;
      if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime() / 1000;
      if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
      throw new BotError("invalid_event", `testStatus: \`${what}\` is a Date, or seconds since 1970, received ${show(value)}.`);
    };
    const event = { type: STATUS, channel: Channel.WHATSAPP, id: messageId, ...(named === null ? {} : { key: named }), status: kind, at: when(at, "at"),
      sent_at: when(sentAt, "sentAt"), error: errorCode === null && errorTitle === null ? null : { code: errorCode, title: errorTitle },
      reply_window_until: moment + WINDOW_SECONDS, from: sender, name, country, language: this.language, timezone: this.timezone, now: moment, state,
      profile: testProfile(profile, "testStatus") };
    const logs = [];
    const kept = (...values) => {
      logs.push(values.map((value) => (typeof value === "string" ? value : typeof value === "object" && value !== null && !(value instanceof Error) ? JSON.stringify(value) : String(value))).join(" "));
      return log(...values);
    };
    const answer = await this.#answerStatus(event, { [TRIAL]: true, version: 0, secrets, log: kept, technas, settings: this.#testSettings(settings, "testStatus"), track: testTrack(options.track, "testStatus"), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
    const wire = { ...(Object.keys(answer.state).length ? { etat: answer.state } : Object.keys(state).length ? { etat: null } : {}), ...answer.profiled.wire };
    return new StatusResult(answer.status, answer.state, logs, wire, answer.profiled.profile);
  }

  /**
   * Plays a message that carries a file of this machine: a photo, a voice note, a document… No network,
   * nothing sent: `message.media.download()` reads the file itself. The kind of the file is read from the
   * end of its name ("photo.jpg" is an image).
   *
   *   const { reply } = await bot.testMedia("./photo.jpg", { caption: "Ma facture" });
   *
   * @param {string} path the file, e.g. "./photo.jpg"
   * @param {{ caption?: string, kind?: string, mime?: string, fileName?: string, state?: Record<string, unknown>, sender?: string,
   *   name?: string, country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object,
   *   id?: string | null, replyTo?: string, channel?: string }} [options]
   *   caption: what the person wrote under the file; kind: a MediaKind, to say it yourself; name: the person's first name
   * @returns {Promise<MessageResult>}
   */
  async testMedia(path, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testMedia: the options are an object, e.g. { caption: "Ma facture" }, received ${show(options)}.`);
    const { caption = "", kind, mime, fileName, ...rest } = options;
    if (typeof caption !== "string") throw new BotError("invalid_event", `testMedia: \`caption\` is what the person wrote under the file, received ${show(caption)}.`);
    const media = await Media.fromFile(path, { ...(kind === undefined ? {} : { kind }), ...(mime === undefined ? {} : { mime }), ...(fileName === undefined ? {} : { name: fileName }) });
    return this.testMessage(caption, { ...rest, media });
  }

  /**
   * Calls a tool on this machine, as the AI would: no network, no key. Wrong arguments throw ToolError.
   *
   * @param {string} name
   * @param {Record<string, unknown>} [args]
   * @param {{ secrets?: Record<string, string>, sender?: string, log?: Function, technas?: object }} [options]
   * @returns {Promise<ToolResult>}
   */
  async testTool(name, args = {}, { secrets = {}, sender = "22890000000", log = () => {}, technas, settings, profile, track } = {}) {
    const { result, profiled } = await this.#answerTool({ type: TOOL, outil: name, arguments: args, from: sender, profile: testProfile(profile, "testTool") },
      { [TRIAL]: true, version: 0, secrets, log, technas, settings: this.#testSettings(settings, "testTool"), track: testTrack(track, "testTool"), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) }, true);
    return new ToolTurn(result, profiled.profile);
  }

  // One event of a call or of the AI, played here: the common fields of the wire, then the handler.
  async #play(method, event, options) {
    if (!isObject(options)) throw new BotError("invalid_event", `${method}: the options are an object, e.g. { state: { step: "waiting_number" } }, received ${show(options)}.`);
    const { state = {}, sender = "22890000000", name = "Test", country = null, secrets = {}, now, log = () => {}, technas, settings, profile } = options;
    if (!isPlain(state)) throw new StateError(`${method}: \`state\` is a plain object, received ${show(state)}.`);
    if (canShowOf(options.canShow, method)) event = { ...event, can_show: true };
    return this.#answerHook({ ...event, from: sender, name, country, language: this.language, timezone: this.timezone,
      now: Math.floor((now instanceof Date ? now.getTime() : Date.now()) / 1000), state, callbacks: localCallbacks(), profile: testProfile(profile, method) },
    { [TRIAL]: true, version: 0, secrets, log, technas, settings: this.#testSettings(settings, method), track: testTrack(options.track, method), deadline: Date.now() + this.timeout * 1000, identity: this.testIdentity, files: this.testFiles, db: this.testDb._for(sender) });
  }

  /**
   * Plays the start of a call on this machine: no network, no key, no call. Gives what the voice says first.
   *
   * @param {{ call?: string, state?: Record<string, unknown>, sender?: string, country?: string, secrets?: Record<string, string>,
   *   now?: Date, log?: Function, technas?: object, channel?: string, stream?: CallStream }} [options]
   *   channel: `Channel.PHONE` plays a call on a real phone number (`call.channel`); the same on `testCallSpeech`,
   *   `testCallKeys` and `testCallEnd`. Default `Channel.WHATSAPP`.
   *   stream: the `call.stream` the bot receives, for a bot with `bot.callStream`; left out, an address that nothing
   *   serves (`replay` of `technas/stream` serves a real one on this machine)
   * @returns {Promise<Spoken>}
   */
  async testCallStart(options = {}) {
    const given = options?.stream;
    if (given !== undefined && given !== null) {
      if (!(given instanceof CallStream)) {
        throw new BotError("invalid_event", `testCallStart({ stream }): a CallStream, e.g. new CallStream({ url, secret, audio: true }), received ${show(given)}.`);
      }
      if (!this.#stream) throw new BotError("invalid_event", `testCallStart({ stream }): the bot ${this.name} declares no stream. Add bot.callStream({ audio: true }).`);
    }
    const stream = given ? given.toEvent() : this.#stream ? localStream(this.#stream) : undefined;
    const answer = await this.#play("testCallStart", { type: CALL_START, call: options?.call ?? "essai",
      channel: testCallChannel(options?.channel, "testCallStart"), ...(stream ? { stream } : {}) }, options);
    return new Spoken(answer.say, answer.state, answer.later, answer.callbacks, answer.cancel, answer.profiled.profile, answer.closesStream);
  }

  /**
   * Plays one turn of a call on this machine: the caller says `text`. Gives what the voice answers, the
   * messages sent meanwhile and how the turn ends; pass the memory back as `state` to play the next turn.
   *
   * @param {string} text what the caller says
   * @param {{ turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>, sender?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<Spoken>}
   */
  async testCallSpeech(text = "", options = {}) {
    const answer = await this.#play("testCallSpeech", { type: CALL_SPEECH, call: options?.call ?? "essai", text,
      turn: options?.turn ?? 1, elapsed: options?.elapsed ?? 0, channel: testCallChannel(options?.channel, "testCallSpeech") }, options);
    return new Spoken(answer.say, answer.state, answer.later, answer.callbacks, answer.cancel, answer.profiled.profile, answer.closesStream);
  }

  /**
   * Plays keys the caller pressed during a call, on this machine: no network, no call. Gives what the voice
   * answers; pass the memory back as `state` to play the next turn.
   *
   *   const { say } = await bot.testCallKeys("1234", { end: KeysEnd.TERMINATOR });
   *
   * @param {string} keys what the caller pressed, among 0-9, * and #, without the # that ends it ("" for a # alone)
   * @param {{ end?: string, turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>, sender?: string,
   *   country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object, spoken?: boolean, silent?: boolean }} [options]
   *   spoken: the caller said a choice of the menu; silent: nobody answered, its default choice was made
   *   end: a `KeysEnd` constant, `KeysEnd.TERMINATOR` by default (the caller pressed #)
   * @returns {Promise<Spoken>}
   */
  async testCallKeys(keys = "", options = {}) {
    const end = options?.end ?? KeysEnd.TERMINATOR;
    if (typeof keys !== "string" || !KEYS_RE.test(keys) || keys.length > LIMITS.callKeys) {
      throw new BotError("invalid_event", `testCallKeys: \`keys\` is what the caller pressed, ${LIMITS.callKeys} keys at most among 0-9, * and #, `
        + `e.g. bot.testCallKeys("1234"), received ${show(keys)}.`);
    }
    if (!Object.values(KeysEnd).includes(end)) {
      throw new BotError("invalid_event", `testCallKeys: \`end\` is a KeysEnd constant (KeysEnd.TERMINATOR, KeysEnd.TIMEOUT, KeysEnd.MAX), received ${show(end)}.`);
    }
    const answer = await this.#play("testCallKeys", { type: CALL_KEYS, call: options?.call ?? "essai", keys, end,
      ...(options?.spoken ? { spoken: true } : {}), ...(options?.silent ? { silent: true } : {}),
      turn: options?.turn ?? 1, elapsed: options?.elapsed ?? 0, channel: testCallChannel(options?.channel, "testCallKeys") }, options);
    return new Spoken(answer.say, answer.state, answer.later, answer.callbacks, answer.cancel, answer.profiled.profile, answer.closesStream);
  }

  /**
   * Plays one image of the camera of the caller, on this machine: no call is placed and no camera is opened.
   *
   *   const watched = await bot.testCallVideo(readFileSync("face.jpg"));          // the bytes of a JPEG
   *   assert.equal(watched.say, null);                                            // the bot looked, and said nothing
   *   const late = await bot.testCallVideo("empty_chair.jpg", { at: 42.5 });      // or the path of a JPEG of this machine
   *
   * @param {Uint8Array | string} image the bytes of a JPEG, or the path of one
   * @param {{ at?: number, width?: number, height?: number, turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>,
   *   sender?: string, country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   *   at: seconds since the call started (`image.at`); width and height: read in the file unless you give them
   * @returns {Promise<Watched>}
   */
  async testCallVideo(image, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallVideo: the options are an object, e.g. { at: 12.5 }, received ${show(options)}.`);
    let data = image;
    if (typeof image === "string") {
      const { readFile } = await import("node:fs/promises");
      try {
        data = await readFile(image);
      } catch {
        throw new BotError("invalid_event", `testCallVideo: ${image} is not a file of this machine: give the bytes of a JPEG or the path of one, e.g. bot.testCallVideo("face.jpg").`);
      }
    }
    const frame = cameraFrame(data, { at: options.at, width: options.width, height: options.height, turn: options.turn, elapsed: options.elapsed,
      call: options.call }, (said) => new BotError("invalid_event", `testCallVideo: ${said}`), "bot.testCallVideo(readFileSync(\"face.jpg\"))");
    const answer = await this.#play("testCallVideo", { type: CALL_VIDEO, call: frame.id, image: frame.toEvent(), at: frame.at, turn: frame.turn,
      elapsed: frame.elapsed }, options);
    return new Watched(answer.say, answer.state, this.#wired(answer, options), answer.profiled.profile);
  }

  /**
   * Plays the caller turning the camera off, or back on, on this machine: no call is placed and no camera is opened.
   *
   *   const watched = await bot.testCallCamera(false, { at: 42.5 });              // the caller turned the camera off
   *   assert.equal(watched.say.sentence, "Merci de rallumer votre caméra pour continuer le test.");
   *   assert.equal((await bot.testCallCamera(true)).say, null);                   // back on: the bot says nothing
   *
   * @param {boolean} on true for a camera turned back on, false for one turned off (`camera.on`)
   * @param {{ at?: number, turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>, sender?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options] at: seconds since the call started (`camera.at`)
   * @returns {Promise<Watched>}
   */
  async testCallCamera(on, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallCamera: the options are an object, e.g. { at: 12.5 }, received ${show(options)}.`);
    const change = cameraChange(on, { at: options.at, turn: options.turn, elapsed: options.elapsed, call: options.call },
      (said) => new BotError("invalid_event", `testCallCamera: ${said}`), "bot.testCallCamera(false)");
    const answer = await this.#play("testCallCamera", { type: CALL_CAMERA, call: change.id, camera: change.toEvent(), at: change.at, turn: change.turn,
      elapsed: change.elapsed }, options);
    return new Watched(answer.say, answer.state, this.#wired(answer, options), answer.profiled.profile);
  }

  /**
   * Plays the caller muting the microphone, or opening it again, on this machine: no call is placed and no microphone is opened.
   *
   *   const watched = await bot.testCallMicrophone(false, { at: 42.5 });              // the caller muted the microphone
   *   assert.equal(watched.say.sentence, "Je ne vous entends plus : rouvrez votre micro quand vous voulez.");
   *   assert.equal((await bot.testCallMicrophone(true)).say, null);                   // open again: the bot says nothing
   *
   * @param {boolean} on true for a microphone opened again, false for one muted (`microphone.on`)
   * @param {{ at?: number, turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>, sender?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options] at: seconds since the call started (`microphone.at`)
   * @returns {Promise<Watched>}
   */
  async testCallMicrophone(on, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallMicrophone: the options are an object, e.g. { at: 12.5 }, received ${show(options)}.`);
    const change = microphoneChange(on, { at: options.at, turn: options.turn, elapsed: options.elapsed, call: options.call },
      (said) => new BotError("invalid_event", `testCallMicrophone: ${said}`), "bot.testCallMicrophone(false)");
    const answer = await this.#play("testCallMicrophone", { type: CALL_MICROPHONE, call: change.id, microphone: change.toEvent(), at: change.at, turn: change.turn,
      elapsed: change.elapsed }, options);
    return new Watched(answer.say, answer.state, this.#wired(answer, options), answer.profiled.profile);
  }

  /**
   * Plays the caller cutting the assistant off, on this machine: no call is placed and nobody speaks.
   *
   *   const watched = await bot.testCallInterrupted({ at: 42.5 });
   *   assert.equal(watched.say, null);                                                // the bot only took note
   *   assert.deepEqual(watched.state, { cuts: 1 });
   *
   * @param {{ at?: number, turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>, sender?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options] at: seconds since the call started (`interrupted.at`)
   * @returns {Promise<Watched>}
   */
  async testCallInterrupted(options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallInterrupted: the options are an object, e.g. { at: 12.5 }, received ${show(options)}.`);
    const moment = interruption({ at: options.at, turn: options.turn, elapsed: options.elapsed, call: options.call },
      (said) => new BotError("invalid_event", `testCallInterrupted: ${said}`));
    const answer = await this.#play("testCallInterrupted", { type: CALL_INTERRUPTED, call: moment.id, at: moment.at, turn: moment.turn, elapsed: moment.elapsed }, options);
    return new Watched(answer.say, answer.state, this.#wired(answer, options), answer.profiled.profile);
  }

  /**
   * Plays a change of the live stream of a call, on this machine: no call is placed and nobody connects.
   *
   *   const said = await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 });      // a person stopped it
   *   assert.equal(said.say.sentence, "D'accord, je continue sans transmettre l'appel.");
   *   assert.ok((await bot.testCallStream(CallStreamState.REFUSED)).closesStream);           // the bot ended it
   *
   * @param {string} [state] a `CallStreamState` constant (`change.state`), `CONNECTED` by default
   * @param {{ reason?: string, duration?: number, resumed?: boolean, turn?: number, elapsed?: number, call?: string, state?: Record<string, unknown>,
   *   sender?: string, country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   *   reason and duration: with `DISCONNECTED` and `STOPPED` only (a `CallStreamEnd` constant, seconds); resumed: with
   *   `CONNECTED`, your server came back after a cut; state: the memory of the conversation, as in every try
   * @returns {Promise<Watched>}
   */
  async testCallStream(state = CallStreamState.CONNECTED, options = {}) {
    if (!isObject(options)) throw new BotError("invalid_event", `testCallStream: the options are an object, e.g. { duration: 12 }, received ${show(options)}.`);
    const change = streamChange(state, { reason: options.reason, duration: options.duration, resumed: options.resumed, turn: options.turn, elapsed: options.elapsed,
      call: options.call }, (said) => new BotError("invalid_event", `testCallStream: ${said}`));
    const answer = await this.#play("testCallStream", { type: CALL_STREAM_STATE, call: change.id, stream: change.toEvent(), turn: change.turn, elapsed: change.elapsed }, options);
    return new Watched(answer.say, answer.state, this.#wired(answer, options), answer.profiled.profile);
  }

  // The exact answer of a try, as `handle` would give it: the memory rides along (null once emptied), and the profile.
  #wired(answer, options) {
    const before = isPlain(options?.state) && Object.keys(options.state).length > 0;
    return { ...answer.wire, ...(Object.keys(answer.state).length ? { etat: answer.state } : before ? { etat: null } : {}), ...answer.profiled.wire };
  }

  /**
   * Plays the end of a call on this machine. Gives the messages sent after it (`.reply`, null when none).
   *
   * @param {{ reason?: "hangup" | "silence" | "bot" | "handoff" | "limit" | "error", duration?: number, turns?: number,
   *   transcript?: Array<Line | { who: string, text: string }>, call?: string, state?: Record<string, unknown>, sender?: string,
   *   country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<AfterCall>}
   */
  async testCallEnd(options = {}) {
    const { reason = "hangup", duration = 0, turns = 0, transcript = [] } = options ?? {};
    if (!CALL_REASONS.includes(reason)) {
      throw new BotError("invalid_event", `testCallEnd: \`reason\` is one of ${CALL_REASONS.join(", ")}, received ${show(reason)}.`);
    }
    if (!Array.isArray(transcript) || transcript.some((line) => !isObject(line))) {
      throw new BotError("invalid_event", `testCallEnd: \`transcript\` is a list of lines, e.g. [{ who: "caller", text: "Bonjour" }, { who: "bot", text: "Je vous écoute." }].`);
    }
    const answer = await this.#play("testCallEnd", { type: CALL_END, call: options?.call ?? "essai", reason, duration, turns,
      transcript: transcript.map(({ who, text }) => ({ who, text })), channel: testCallChannel(options?.channel, "testCallEnd") }, options);
    return new AfterCall(answer.reply, answer.state, answer.profiled.profile);
  }

  /**
   * Plays `beforeReply` on this machine: a person writes `text` to the AI. `.reply` is what the bot answers
   * in its place; `.passed` is true when the AI would answer.
   *
   * @param {string} text what the person writes
   * @param {{ state?: Record<string, unknown>, sender?: string, name?: string, country?: string, secrets?: Record<string, string>,
   *   now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<Hooked>}
   */
  async testBeforeReply(text = "", options = {}) {
    const answer = await this.#play("testBeforeReply", { type: BEFORE_REPLY, text }, options);
    return new Hooked(answer.reply, answer.state, answer.profiled.profile);
  }

  /**
   * Plays `onToolCall` on this machine: the AI wants to call `tool` with `args`. `.decision` is "allow",
   * "deny" (with `.reason`) or "replace" (with `.arguments`).
   *
   * @param {string} tool
   * @param {Record<string, unknown>} [args]
   * @param {{ text?: string, state?: Record<string, unknown>, sender?: string, name?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<Guarded>}
   */
  async testToolCall(tool, args = {}, options = {}) {
    if (typeof tool !== "string" || !tool) throw new BotError("invalid_event", `testToolCall takes the name of the tool, e.g. bot.testToolCall("rembourser", { montant: 150 }), received ${show(tool)}.`);
    const answer = await this.#play("testToolCall", { type: TOOL_CALL, tool, arguments: plainData(ToolError, "testToolCall: the arguments", args),
      text: options?.text ?? "" }, options);
    return new Guarded(answer.decision, answer.state, answer.profiled.profile);
  }

  /**
   * Plays `afterReply` on this machine: the AI wrote `reply`. `.reply` is what is sent in its place;
   * `.passed` is true when the answer of the AI leaves as it is.
   *
   * @param {string} reply the answer of the AI
   * @param {{ question?: string, tools?: string[], state?: Record<string, unknown>, sender?: string, name?: string, country?: string,
   *   secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<Hooked>}
   */
  async testAfterReply(reply = "", options = {}) {
    const tools = options?.tools ?? [];
    if (!Array.isArray(tools) || tools.some((tool) => typeof tool !== "string")) {
      throw new BotError("invalid_event", `testAfterReply: \`tools\` is the list of the tools the AI called, e.g. ["etat_commande"], received ${show(tools)}.`);
    }
    const answer = await this.#play("testAfterReply", { type: AFTER_REPLY, text: options?.question ?? "", reply, tools }, options);
    return new Hooked(answer.reply, answer.state, answer.profiled.profile);
  }

  /**
   * Plays `onUnknown` on this machine: the AI does not answer `text`. `.reply` is what the bot sends;
   * `.passed` is true when the handoff of Technas would be sent.
   *
   * @param {string} text what the person wrote
   * @param {{ reason?: "unknown" | "unavailable" | "no_credits" | "off", state?: Record<string, unknown>, sender?: string, name?: string,
   *   country?: string, secrets?: Record<string, string>, now?: Date, log?: Function, technas?: object }} [options]
   * @returns {Promise<Hooked>}
   */
  async testUnknown(text = "", options = {}) {
    const reason = options?.reason ?? "unknown";
    if (!UNKNOWN_REASONS.includes(reason)) {
      throw new BotError("invalid_event", `testUnknown: \`reason\` is one of ${UNKNOWN_REASONS.join(", ")}, received ${show(reason)}.`);
    }
    const answer = await this.#play("testUnknown", { type: UNKNOWN, text, reason }, options);
    return new Hooked(answer.reply, answer.state, answer.profiled.profile);
  }
}

/** `Language` in French. */
export const Langue = Language;
/** `Period` in French. */
export const Periode = Period;
/** `LimitScope` in French. */
export const Portee = LimitScope;
