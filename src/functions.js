// `technas/functions`: host the code of your bot at Technas. Same secret as the rest.
// No dependency: the platform's fetch, and Node's own fs and zlib to read and zip the folder.
//
//   import { createTechnasFunctions } from "technas/functions";
//   const functions = createTechnasFunctions();              // reads TECHNAS_SECRET
//   const fn = await functions.deploy("./suivi_commande");   // reads technas.json, zips the folder, puts it in service
//   await functions.secrets.put(fn.name, { CLE_API: process.env.CLE_API });
//   const run = await functions.invoke(fn.name, messageEvent("42"));
//   await functions.logs(fn.name);                           // the last runs
//   await functions.rollback(fn.name);                       // back to the previous version
//   const { handoffs } = await functions.handoffs();         // who is with your team after a hand-off
//   await functions.handBack(handoffs[0].number);            // the bot answers that person again
//
// A function is a folder: technas.json ({ "runtime": "node", "entree": "bot.mjs" }) and your code, written
// with the objects of `technas/bot`. Everything else (name, tools, timeout…) is read from the Bot object.
// The same from a terminal: the `technas` command. `technas guide` explains it all, offline.
//
// Hosted functions are open to every account. `unavailable` means hosting is stopped for the moment at Technas.
import { CallStream, Channel, Country, CountryMessage, Duration, KeysEnd, LIMITS, Media, MediaKind, MediaRefused, Receiver, Schedule, ScheduleError, Track, checkSchedule, constants, cameraChange, cameraFrame, microphoneChange, interruption, streamChange, localCallbacks, localStream, testPerson } from "./bot.mjs";
import { readFileSync } from "node:fs";

import { LIMITS as WEB_LIMITS, routeOf } from "./web.mjs";
import { resolveSecret } from "./secret.js";
import { AutoTopUp, Threshold, countriesToWire } from "./limits.js";
import { Listing } from "./listing.mjs";
export { AutoTopUp, LimitMessage, MessageDeLimite, RechargeAuto, Seuil, Threshold, TopUpMethod } from "./limits.js";
export { LimitHit, LimitNear, LimitScope, MaxCallDuration, MaxPricePerMinute, PerBot, PerUser, Period, PrixMaxParMinute } from "./limits.js";
export { Allowed, Autorises, Blocked, Country, CountryCode, CountryMessage, Interdits, MaxPricePerMessage, MessageDePays, Pays, PrixMaxParMessage, User, BurstGrouping, Regroupement } from "./limits.js";
import { LimitReached, TechnasError, errorOf } from "./whatsapp.js";

export { LimitReached, TechnasError };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.84.0";
/** The manifest file, at the root of the folder you deploy. */
export const MANIFEST = "technas.json";
/** The limits of the archive, checked before any call. */
export const MAX_ARCHIVE_BYTES = 10 * 1024 * 1024;
export const MAX_UNPACKED_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 5000;
/** Loading a bot to read its manifest, or one local run, is cut after this long (milliseconds). */
export const LOAD_TIMEOUT_MS = 15_000;
/** Installing the dependencies of package.json is cut after this long (milliseconds). */
export const INSTALL_TIMEOUT_MS = 180_000;
/** Where `run` keeps the memory of local conversations, and where installed dependencies are cached. Never in the archive. */
export const LOCAL_DIRECTORY = ".technas";
export const RUNTIMES = ["python", "node"];
/** A written message, one event per channel: what a bot with `bot.onMessage` receives (`new Bot(name, { channels: [...] })`). */
export const MESSAGE_EVENTS = ["whatsapp.message", "instagram.message", "messenger.message", "telegram.message", "technas_chat.message"];
export const EVENTS = [...MESSAGE_EVENTS, "connector.tool", "call.start", "call.speech", "call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "call.stream_state", "call.end",
  "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown", "task.due", "task.callback", "whatsapp.status", "channel.connected", "account.changed", "schedule.run", "web.request"];
/** What Technas tells a bot about its limits: the envelope of the account, a limit reached, a limit of calls nearly reached. */
/**
 * In the manifest of a bot that asks for the live stream of its calls (`bot.callStream`). No bot receives it: the
 * stream is offered in `call.start` (`call.stream`), and read by a server with `technas/stream`.
 */
export const STREAM_EVENT = "call.stream";
/**
 * An image shown in the video of a call by the bot (`bot.callShow()`, `new Say("…").show(url)`): listed in `evenements`
 * to ask for it, never received as an event. Technas then says `can_show` in each event of a call.
 */
export const SHOW_EVENT = "call.show";
/**
 * The groups of Technas Chat (`bot.groupChats()`): listed in `evenements` to ask for them, never received as an event.
 * Technas then hands over the messages written to the bot in a group, with `group` in the event.
 */
export const GROUPS_EVENT = "technas_chat.groups";
/**
 * The calls of a group of Technas Chat (`bot.groupCalls()`): listed in `evenements` to ask for them, never received as an
 * event. Technas then says `call_group`, `participants` and `speaker` in the events of a call.
 */
export const GROUP_CALLS_EVENT = "technas_chat.group_calls";
/** A payment in Telegram Stars, received or given back: what a bot with `bot.onPaid` or `bot.onRefunded` receives (`technas/sales`). */
export const SALE_EVENTS = ["sale.paid", "sale.refunded"];
export const LIMIT_EVENTS = ["envelope.threshold", "limit.reached", "limit.near"];
/** A reminder asked with `ctx.later`: what a bot with `bot.onDue` receives. */
export const DUE_EVENT = "task.due";
/**
 * A return address asked with `ctx.callback` was called, or expired: what a bot with `bot.onCallback` receives.
 */
export const CALLBACK_EVENT = "task.callback";
/** A message or a call went past a limit: what a bot with `bot.onLimit` receives. */
export const LIMIT_EVENT = "limit.reached";
/** A limit of calls crossed an alert of `bot.limits(..., { callAlerts })`: what a bot with `bot.onLimitNear` receives. */
export const LIMIT_NEAR_EVENT = "limit.near";
/** Meta tells how a tracked message went (`Reply.track(key)`): what a bot with `bot.onStatus` receives. */
export const STATUS_EVENT = "whatsapp.status";
/** A WhatsApp number, an Instagram account or a Facebook page was just connected with a link: what a bot with `bot.onChannelConnected` receives. */
export const CHANNEL_CONNECTED_EVENT = "channel.connected";
/** A conversation joined or left an account: what a bot with `bot.onAccountChange` receives. */
export const ACCOUNT_CHANGED_EVENT = "account.changed";
/** The channels an account is connected to with a link (`t.functions.channels.link`). */
export const LINK_CHANNELS = Object.freeze(["instagram", "messenger", "whatsapp"]);
/** How long a connection link may stay valid, in seconds. */
export const MIN_LINK_SECONDS = 300;
export const MAX_LINK_SECONDS = 86_400;
/** How a connection with a link ended: what your return page reads in `?result=…`. */
export const ChannelLinkResult = constants({
  /** The account is connected: the bot answers its messages. */
  Connected: "connected",
  /** The person said no on the page of Meta: nothing changed. */
  Refused: "refused",
  /** The person left out a permission the bot needs: they open a new link and leave every permission on. */
  MissingPermission: "missing_permission",
  /** The person ticked several Facebook pages: they start again with a new link and tick only one. */
  ChooseOnePage: "choose_one_page",
  /** WhatsApp: the person has several numbers and none was chosen: they open a new link and choose one. */
  ChooseOneNumber: "choose_one_number",
  /** WhatsApp: this app already has a number of its own. Disconnect it before you connect another one. */
  AlreadyHasNumber: "already_has_number",
  /** WhatsApp: the number has a two-step verification code. The person turns it off in WhatsApp Manager, then opens a new link. */
  TwoStepPin: "two_step_pin",
  /** This account already answers for another customer: it cannot be connected here. */
  Taken: "taken",
  /** The connection failed on the way: the person opens a new link. */
  Error: "error",
});
/** A scheduled task is due (`bot.onSchedule`): what a bot with `planifiees` receives. */
export const SCHEDULE_EVENT = "schedule.run";
/** The statuses Meta sends. `read` never comes when the person turned read receipts off: never wait for it. */
export const STATUSES = Object.freeze(["sent", "delivered", "read", "failed"]);
/** The event of a web app (`technas/web`): one request, answered with JSON. Never mixed with the events of a bot. */
export const WEB_EVENT = "web.request";
/** The methods a route of a web app answers. */
export const WEB_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** The port `technas run --web` listens on when none is given. */
export const WEB_PORT = 8787;
/** Putting a version in service can take a while: the deploy call waits this long (milliseconds). */
export const DEPLOY_TIMEOUT_MS = 60_000;

const MIN_TIMEOUT_S = 1;
const MAX_TIMEOUT_S = 30;
/** With tools, the AI waits for the answer: 6 seconds at most. */
const MAX_TOOLS_TIMEOUT_S = 6;
const MAX_MEMORY_MB = 128;
const MAX_TOOLS = 8;
const MAX_FALLBACK = 300;
const MAX_HOSTS = 20;
const MAX_ACTIONS = 5;
const MAX_TEXT = 3500;
const MAX_LINKS = 2;
const MAX_BUTTON = 20;
const MAX_CHOICES = 10;   // up to 3 buttons, beyond that a WhatsApp list (a title of 20 UTF-16 units always fits its 24)
const MAX_CHOICES_TEXT = 1000;
const MAX_STATE_BYTES = 4096;
/** What a bot keeps of one person (`ctx.profile`), in bytes of compact JSON. */
const MAX_PROFILE_BYTES = 4096;
const MAX_RESPONSE_BYTES = 64 * 1024;
/** A web app: its routes, its origins, the path of a route, and the body of one request. The same numbers as `LIMITS` of technas/web. */
const MAX_ROUTES = WEB_LIMITS.routes;
const MAX_ORIGINS = WEB_LIMITS.origins;
const MAX_PATH = WEB_LIMITS.pathLength;
const MAX_REQUEST_BYTES = WEB_LIMITS.requestBytes;
const ROUTE_RE = /^(\/([a-z0-9._-]+|\{[a-z][a-z0-9_]*\}))+$/;
const ORIGIN_RE = /^(https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+|http:\/\/localhost:[0-9]{1,5})$/;
/** The methods of a request that carry a body. */
const BODY_METHODS = ["POST", "PUT", "PATCH"];
/** The three headers of a request a web app reads. Never a cookie, never an address. */
const WEB_HEADERS = ["accept-language", "content-type", "user-agent"];
/** Seconds a browser keeps the answer to a preflight. */
const PREFLIGHT_MAX_AGE_S = 600;
/** A bot that answers calls, or steps in around the AI: someone waits for the answer, 6 seconds at most. */
const MAX_HOOKS_TIMEOUT_S = 6;
/** Who answers a voice call, in the manifest: the code (as when the key is left out), or our AI. */
const CALL_MODES = ["code", "ia"];
/** What a caller may press, in one go: the keys of a phone, 32 at most. */
const KEYS_RE = /^[0-9*#]*$/;
const MAX_KEYS = LIMITS.callKeys;
const MAX_SAY = 600;
const MIN_GREETING = 3;
const MAX_GREETING = 400;
const MAX_CALL_ACTIONS = 3;
const MAX_DENY = 300;
const MAX_INSTRUCTIONS = 2000;
/** Files in one answer, and what each one may hold. The same numbers as `LIMITS` of technas/bot. */
const MAX_MEDIA = LIMITS.attachments;
const MAX_CAPTION = LIMITS.captionLength;
const MAX_MEDIA_URL = LIMITS.mediaUrlLength;
const MAX_FILE_NAME = LIMITS.mediaNameLength;
const MAX_QUOTE = LIMITS.quoteLength;
/** The e-mail address of the team, in the manifest: one address, as `Team` of technas/bot checks it. */
const MAX_EMAIL = LIMITS.emailLength;

/** The `equipe` of a manifest: `{ email?, whatsapp?, avis? }`, one contact at least; `{ email }` alone stays valid. */
function teamIsValid(team) {
  if (!isObject(team)) return false;
  const keys = Object.keys(team);
  if (keys.some((key) => !["email", "whatsapp", "avis", "silence_min"].includes(key))) return false;
  if ("silence_min" in team && !(Number.isInteger(team.silence_min) && team.silence_min >= 0 && team.silence_min <= 1440)) return false;
  if (!("email" in team) && !("whatsapp" in team)) return false;
  if ("email" in team && !(typeof team.email === "string" && team.email.length <= MAX_EMAIL && EMAIL_RE.test(team.email))) return false;
  if ("whatsapp" in team && !(typeof team.whatsapp === "string" && /^[0-9]{8,15}$/.test(team.whatsapp))) return false;
  return !("avis" in team) || team.avis === "les_deux" || team.avis === "le_premier";
}
const EMAIL_RE = /^[^\s@,;:<>()"]+@[^\s@,;:<>()"]+\.[^\s@,;:<>()".]+$/;
/** The number of a person: its country code then the number, digits only, with or without a "+" in front. */
const NUMBER_RE = /^\+?[0-9]{6,15}$/;
/** The kinds of file a bot sends. */
const SENT_KINDS = [MediaKind.IMAGE, MediaKind.AUDIO, MediaKind.VIDEO, MediaKind.DOCUMENT, MediaKind.STICKER];
/** The id a message has when it is played on this machine: what `.quote(message)` quotes there. */
export const LOCAL_MESSAGE_ID = "local";
const EXTENSIONS = { node: ".mjs", python: ".py" };
const CHOICE_RE = /^[a-z0-9_]{1,40}$/;
/** The secret of a bot that `ctx.technas` connects with. */
const SDK_SECRET = "TECHNAS_SECRET";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const NAME_RE = /^[a-z][a-z0-9_]{1,31}$/;
// Never in the archive. node_modules is NOT here: your dependencies leave with your code.
const EXCLUDED_DIRS = new Set([".git", "__pycache__", ".venv", "venv", LOCAL_DIRECTORY]);
const excludedFile = (name) => name.startsWith(".env") || name === ".npmrc" || name.endsWith(".pyc") || name === ".DS_Store";
const excludedDir = (name) => EXCLUDED_DIRS.has(name) || name.startsWith(".env");

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Never quote the value received: it would end up in logs.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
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
// True when the bot answers a written message, on any channel.
const hears = (events) => MESSAGE_EVENTS.some((event) => events.includes(event));
const stringList = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
const invalid = (defects) => new TechnasError("invalid_function", `Function refused before any call: ${defects[0]}`, 0, [], defects);

/** How one run of your code ended (`log.outcome`). */
export const FunctionOutcome = Object.freeze({
  OK: "ok",
  CRASH: "crash",
  /** Slower than its `timeout`. */
  TIMEOUT: "timeout",
  MEMORY: "memory",
  INVALID_RESPONSE: "invalid_response",
  SUSPENDED: "suspended",
  UNAVAILABLE: "unavailable",
});

/** The language of a hosted code (`runtime`). */
export const Runtime = Object.freeze({
  PYTHON: "python",
  NODE: "node",
});

/** The type of a setting (`setting.type`). */
export const SettingType = Object.freeze({
  STRING: "string",
  NUMBER: "number",
  BOOLEAN: "boolean",
});

/** Where a sale in Telegram Stars stands (`sale.status`). */
export const StarSaleStatus = Object.freeze({
  PAID: "paid",
  DELIVERED: "delivered",
  COMPLETED: "completed",
  REFUNDED: "refunded",
});

/** On whose Telegram bot the Stars are (`sale.heldBy`). */
export const StarSaleHolder = Object.freeze({
  /** Yours. */
  CLIENT: "client",
  /** The shared bot. */
  TECHNAS: "technas",
});

/** Who wrote the listing last (`state.source`). */
export const ListingSource = Object.freeze({
  /** A deploy, or `listing.put`. */
  SDK: "sdk",
  CONSOLE: "console",
});

/** Where an alert of the envelope was asked (`alert.source`). */
export const AlertSource = Object.freeze({
  CONSOLE: "console",
  BOT: "bot",
  TOP_UP: "top_up",
});

/** What a hosted code receives (`function.events`, `log.event`). */
export const EventType = Object.freeze({
  WHATSAPP_MESSAGE: "whatsapp.message",
  INSTAGRAM_MESSAGE: "instagram.message",
  MESSENGER_MESSAGE: "messenger.message",
  TELEGRAM_MESSAGE: "telegram.message",
  TECHNAS_CHAT_MESSAGE: "technas_chat.message",
  /** In the manifest only: the bot also answers in the groups of Technas Chat (`bot.groupChats()`). Never received. */
  TECHNAS_CHAT_GROUPS: "technas_chat.groups",
  /** In the manifest only: the bot may be invited to the call of a group of Technas Chat (`bot.groupCalls()`). Never received. */
  TECHNAS_CHAT_GROUP_CALLS: "technas_chat.group_calls",
  CONNECTOR_TOOL: "connector.tool",
  CALL_START: "call.start",
  CALL_SPEECH: "call.speech",
  CALL_KEYS: "call.keys",
  /** An image of the caller's camera during a video call (`bot.onCallVideo`). */
  CALL_VIDEO: "call.video",
  /** The caller turned the camera off, or back on, during a video call (`bot.onCallCamera`). */
  CALL_CAMERA: "call.camera",
  /** The caller muted the microphone, or opened it again, during a call, audio or video (`bot.onCallMicrophone`). */
  CALL_MICROPHONE: "call.microphone",
  /** The caller cut the assistant off, by speaking over it or with a key (`bot.onCallInterrupted`). */
  CALL_INTERRUPTED: "call.interrupted",
  /** Your server connected to the live stream, left it, another client was refused, or a person stopped it (`bot.onCallStream`). */
  CALL_STREAM_STATE: "call.stream_state",
  /** In a manifest only: the bot asks for the live stream of its calls (`bot.callStream`). Never received. */
  CALL_STREAM: "call.stream",
  /** In the manifest only: the bot shows images in the video of its calls (`bot.callShow()`). Never received. */
  CALL_SHOW: "call.show",
  CALL_END: "call.end",
  AI_BEFORE_REPLY: "ai.before_reply",
  AI_TOOL_CALL: "ai.tool_call",
  AI_AFTER_REPLY: "ai.after_reply",
  AI_UNKNOWN: "ai.unknown",
  TASK_DUE: "task.due",
  TASK_CALLBACK: "task.callback",
  WHATSAPP_STATUS: "whatsapp.status",
  CHANNEL_CONNECTED: "channel.connected",
  LIMIT_REACHED: "limit.reached",
  SCHEDULE_RUN: "schedule.run",
  ENVELOPE_THRESHOLD: "envelope.threshold",
  LIMIT_NEAR: "limit.near",
  SALE_PAID: "sale.paid",
  SALE_REFUNDED: "sale.refunded",
  ACCOUNT_CHANGED: "account.changed",
  WEB_REQUEST: "web.request",
});

/** The category of a WhatsApp message, as Meta prices it. A bot answering a person sends `SERVICE`. */
export const MessageCategory = Object.freeze({
  SERVICE: "service",
  MARKETING: "marketing",
  UTILITY: "utility",
  AUTHENTICATION: "authentication",
});

/** Where a listing stands. Born a `DRAFT`; `PREVIEW`: Technas lets its page be seen by its link, unlisted. Nothing in the SDK changes a status. */
export const ListingStatus = Object.freeze({ DRAFT: "draft", PREVIEW: "preview" });
const statusOf = (raw) => (Object.values(ListingStatus).includes(raw) ? raw : null);
const textOf = (raw) => (typeof raw === "string" && raw ? raw : null);
const qrOf = (raw) => (Array.isArray(raw) ? raw.map(String) : []);
const botSales = (d) => ({ stars: d?.stars === true, canEnable: d?.can_enable === true, products: Array.isArray(d?.products) ? d.products.filter(isObject) : [],
  support: d?.support ?? null, terms: d?.terms ?? null });
// A payment in Telegram Stars. `amount` is a number of Stars, never euros: they are on the balance of the Telegram bot.
const starSale = (d) => ({ id: d.id, product: d.product, title: d.title, amount: d.amount, currency: d.currency ?? "XTR", status: d.status, bot: d.bot ?? null,
  reference: d.reference ?? null, chargeId: d.charge_id ?? null, heldBy: d.held_by ?? null, test: d.test === true, paidAt: d.paid_at ?? null, refundedAt: d.refunded_at ?? null });
const listingSummary = (d) => ({ slug: textOf(d.slug), name: textOf(d.name), status: statusOf(d.status), link: textOf(d.link), qr: qrOf(d.qr), page: textOf(d.page) });
const listingState = (d) => ({ listing: isObject(d?.listing) ? Listing.fromWire(d.listing) : null, status: statusOf(d?.status), source: textOf(d?.source),
  updatedAt: Number.isInteger(d?.updated_at) ? d.updated_at : null, link: textOf(d?.link), qr: qrOf(d?.qr), page: textOf(d?.page) });

/**
 * The QR code of a link (`listing.qr`) drawn for a terminal, two rows per line of text.
 * `color: true` paints it black on white with ANSI colours (any terminal theme). Without colours the blocks are the
 * LIGHT squares: right on a dark terminal, the usual case.
 */
export function qrText(rows, { color = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) return "";
  const all = rows.length % 2 ? [...rows, "0".repeat(rows[0].length)] : [...rows];
  const signs = color ? { 11: "\u2588", 10: "\u2580", "01": "\u2584", "00": " " } : { "00": "\u2588", "01": "\u2580", 10: "\u2584", 11: " " };
  const lines = [];
  for (let at = 0; at < all.length; at += 2) {
    const line = [...all[at]].map((top, column) => signs[`${top}${all[at + 1][column]}`]).join("");
    lines.push(color ? `\u001b[30;47m${line}\u001b[0m` : line);
  }
  return lines.join("\n");
}

/** The longest note of a version, in characters. */
const NOTE_MAX = 500;

// The note of a version as it is sent: "" when there is none.
function versionNote(note) {
  if (note === undefined || note === null) return "";
  if (typeof note !== "string" || [...note].length > NOTE_MAX || /[\x00-\x08\x0b-\x1f]/.test(note)) {
    throw new TechnasError("invalid_request", `note is a text of ${NOTE_MAX} characters at most: what this version changes`);
  }
  return note.trim();
}

// The tracks, and the French words read too (`technas deploy --track interne`).
const TRACKS = new Map([...Object.values(Track).map((name) => [name, name]), ["interne", Track.INTERNAL], ["externe", Track.EXTERNAL]]);
/** The numbers one call adds to the internal test, at most. */
export const MAX_TESTERS_PER_CALL = 100;

// A track as it is sent; refused when it is not one of `allowed`.
export function trackName(value, ...allowed) {
  const named = TRACKS.get(value);
  if (named === undefined || (allowed.length && !allowed.includes(named))) {
    throw new TechnasError("invalid_request", `track is ${(allowed.length ? allowed : Object.values(Track)).join(" or ")}`);
  }
  return named;
}

const wholeOr = (value, other = null) => (Number.isInteger(value) ? value : other);

// A test, internal or external: its version, its testers and its limits.
function testTrack(raw) {
  const d = isObject(raw) ? raw : {};
  const stats = isObject(d.stats) ? d.stats : {};
  const count = (value) => Math.max(0, wholeOr(value, 0));
  return { version: wholeOr(d.version),
    testers: (Array.isArray(d.testers) ? d.testers : []).filter(isObject).map((one) => ({ id: String(one.id), number: textOf(one.number), endsWith: textOf(one.ends_with), since: one.since ?? null })),
    maxTesters: d.max_testers ?? null, creditsPerDay: d.credits_per_day ?? null,
    stats: { messages: count(stats.messages), replies: count(stats.replies), failures: count(stats.failures), credits: count(stats.credits), activeTesters: count(stats.active_testers) },
    open: typeof d.open === "boolean" ? d.open : null, endsAt: d.ends_at ?? null, ended: d.ended === true, link: textOf(d.link), code: textOf(d.code) };
}

const tracksOf = (raw) => {
  const d = isObject(raw) ? raw : {};
  return { internal: testTrack(d.internal), external: testTrack(d.external), production: isObject(d.production) ? wholeOr(d.production.version) : null,
    feedback: (Array.isArray(d.feedback) ? d.feedback : []).filter(isObject).map((said) => ({ text: String(said.text ?? ""),
      track: Object.values(Track).includes(said.track) ? said.track : null, version: said.version ?? null, at: said.at ?? null })) };
};

function hostedFunction(d) {
  return {
    name: String(d.name), runtime: d.runtime ?? null, version: d.version ?? null, events: stringList(d.events),
    tools: stringList(d.tools), timeoutS: d.timeout_s ?? null, memoryMb: d.memory_mb ?? null, fallback: d.fallback ?? null,
    // Whether the bot adds instructions to those of the Technas AI. The text itself never comes back.
    instructions: Boolean(d.instructions),
    // Whether the bot reads the files people send (bot.onMedia, or { media: true }).
    media: Boolean(d.media),
    // Only when our AI leads the calls of this bot (`calls: Calls.AI`): "ia". Left out otherwise.
    ...((d.calls ?? d.appels) === "ia" ? { calls: "ia" } : {}),
    updatedAt: d.updated_at ?? null,
    versions: (Array.isArray(d.versions) ? d.versions : []).map((v) => ({ version: v.version, digest: v.digest ?? null,
      createdAt: v.created_at ?? null, active: Boolean(v.active), note: typeof v.note === "string" && v.note ? v.note : null })),
    secrets: stringList(d.secrets),
    // The settings the bot declares and the value of each now (`technas settings list`). Left out for a web app.
    ...(Array.isArray(d.settings) ? { settings: d.settings.filter(isObject).map(functionSetting) } : {}),
    // The listing of the bot in short (`technas list`). Left out without a listing.
    ...(isObject(d.listing) ? { listing: listingSummary(d.listing) } : {}),
    // The version of each track. Left out while the tests are not open for this bot.
    ...(isObject(d.tracks) ? { tracks: Object.fromEntries(Object.values(Track).map((name) => [name, wholeOr(d.tracks[name])])) } : {}),
    // A web app only: its public address, and how many routes and origins it declares.
    ...(isObject(d.web) ? { web: { url: typeof d.web.url === "string" ? d.web.url : null,
      routes: Array.isArray(d.web.routes) ? d.web.routes.length : typeof d.web.routes === "number" ? d.web.routes : null,
      origins: Array.isArray(d.web.origines ?? d.web.origins) ? (d.web.origines ?? d.web.origins).length
        : typeof (d.web.origines ?? d.web.origins) === "number" ? d.web.origines ?? d.web.origins : null } } : {}),
  };
}

/** One setting of a hosted bot, as Technas keeps it: what the bot declares, and the value now in force. */
function functionSetting(d) {
  return { name: String(d.name), type: String(d.type), default: d.default ?? null, value: d.value ?? null,
    choices: Array.isArray(d.choices) ? [...d.choices] : null, description: typeof d.description === "string" ? d.description : null,
    isSet: d.set === true };
}

// The type of a setting as the manifest says it, and the type of the values that fit it.
const SETTING_TYPES = { texte: "string", nombre: "number", booleen: "boolean" };

function settingFits(declared, value) {
  const type = SETTING_TYPES[declared.type];
  if (!type || typeof value !== type || (type === "number" && !Number.isFinite(value))) return false;
  return !Array.isArray(declared.choix) || declared.choix.includes(value);
}

/**
 * What `ctx.settings` holds in a run on this machine: the default of each setting of the manifest, replaced by
 * `given`. A setting the bot does not declare, or a value it does not allow, throws TechnasError `invalid_request`
 * (as Technas refuses it).
 *
 * @param {object} manifest
 * @param {Record<string, string | number | boolean>} [given]
 * @returns {Record<string, string | number | boolean>}
 */
export function localSettings(manifest, given = {}) {
  const declared = new Map((Array.isArray(manifest?.reglages) ? manifest.reglages : []).filter(isObject).map((x) => [String(x.nom), x]));
  const values = Object.fromEntries([...declared].map(([name, x]) => [name, x.defaut]));
  if (given !== null && given !== undefined && !isObject(given)) {
    throw new TechnasError("invalid_request", "settings is an object, e.g. { images: \"couleur\" }");
  }
  for (const [name, value] of Object.entries(given ?? {})) {
    const x = declared.get(name);
    if (!x) throw new TechnasError("invalid_request", `this bot declares no setting "${name}" (declared: ${[...declared.keys()].join(", ") || "none"})`);
    if (!settingFits(x, value)) {
      throw new TechnasError("invalid_request", `the setting "${name}" does not allow ${JSON.stringify(value)}: `
        + (Array.isArray(x.choix) ? `one of ${x.choix.map((c) => JSON.stringify(c)).join(", ")}` : `a ${({ texte: "string", nombre: "number", booleen: "boolean" })[x.type]}`));
    }
    values[name] = value;
  }
  return values;
}

// ---- The folder you deploy: its manifest, its archive ---------------------------------------------

const SCHEDULE_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

// `planifiees`: the scheduled tasks of bot.onSchedule, read as Technas reads them.
function schedulesDefects(m) {
  const events = Array.isArray(m.evenements) ? m.evenements : [];
  const example = "bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: \"morning\" }, (run, ctx) => { ... })";
  if (!("planifiees" in m)) {
    return events.includes(SCHEDULE_EVENT) ? [`\`evenements\` lists "${SCHEDULE_EVENT}" without \`planifiees\`: declare a task with ${example}`] : [];
  }
  const given = m.planifiees;
  if (!Array.isArray(given) || given.length < 1 || given.length > LIMITS.schedules) {
    return [`\`planifiees\` is a list of 1 to ${LIMITS.schedules} tasks, each { "nom", "cron", "fuseau" }: ${example}`];
  }
  const defects = [];
  const names = [];
  for (const [i, task] of given.entries()) {
    if (!isObject(task) || Object.keys(task).some((key) => !["nom", "cron", "fuseau"].includes(key))) {
      defects.push(`\`planifiees[${i}]\` is { "nom", "cron", "fuseau" }`);
      continue;
    }
    names.push(String(task.nom));
    if (typeof task.nom !== "string" || !SCHEDULE_NAME_RE.test(task.nom)) {
      defects.push(`\`planifiees[${i}].nom\` is 1 to 32 lowercase letters, digits or underscores, a letter first`);
      continue;
    }
    try {
      checkSchedule(new Schedule(task.cron, task.fuseau || m.fuseau || null), task.nom, m.fuseau ?? null);
    } catch (error) {
      if (!(error instanceof ScheduleError)) throw error;
      defects.push(`\`planifiees[${i}]\`: ${error.message}`);
    }
  }
  if (new Set(names).size !== names.length) defects.push("`planifiees`: two tasks have the same name");
  if (!events.includes(SCHEDULE_EVENT)) defects.push(`\`planifiees\` without "${SCHEDULE_EVENT}" in \`evenements\`: add ${example}`);
  return defects;
}

function manifestDefects(m) {
  if (!isObject(m)) return [`${MANIFEST} is a JSON object: { "runtime": "node", "entree": "bot.mjs" }`];
  const defects = [];
  const number = (v) => typeof v === "number" && Number.isFinite(v);
  if (typeof m.nom !== "string" || !NAME_RE.test(m.nom)) {
    defects.push("`nom` is required: a lowercase letter, then 1 to 31 lowercase letters, digits or underscores. "
      + "With a Bot object it is the name given to `new Bot(name)`: end the entry file with `export const handle = bot.handle;`");
  }
  if (!RUNTIMES.includes(m.runtime)) defects.push("`runtime` is required: \"python\" or \"node\"");
  if (typeof m.entree !== "string" || !m.entree.trim()) {
    defects.push("`entree` is required: the file that exports handle(event, ctx), e.g. \"bot.py\" or \"bot.mjs\"");
  } else if (/[\\/]/.test(m.entree) || m.entree.startsWith(".")) {
    defects.push("`entree` is a file at the root of the folder, e.g. \"bot.mjs\": move the entry file there");
  } else if (RUNTIMES.includes(m.runtime) && !m.entree.endsWith(EXTENSIONS[m.runtime])) {
    defects.push(`\`entree\` ends with ${EXTENSIONS[m.runtime]} for the ${m.runtime} runtime: rename ${m.entree}`);
  }
  if ("evenements" in m && (!Array.isArray(m.evenements) || !m.evenements.length || m.evenements.some((e) => !EVENTS.includes(e) && e !== STREAM_EVENT && e !== SHOW_EVENT && e !== GROUPS_EVENT && e !== GROUP_CALLS_EVENT && !LIMIT_EVENTS.includes(e) && !SALE_EVENTS.includes(e)))) {
    defects.push(`\`evenements\` is a list among ${[...EVENTS, STREAM_EVENT, SHOW_EVENT, ...LIMIT_EVENTS, ...SALE_EVENTS].map((e) => `"${e}"`).join(", ")}`);
  } else if (m.evenements?.includes?.(GROUPS_EVENT) && !m.evenements.includes("technas_chat.message")) {
    defects.push("`evenements` lists \"technas_chat.groups\" without \"technas_chat.message\": in a group the bot answers the messages written to it. "
      + "Declare Channel.TECHNAS_CHAT and add bot.onMessage((message, ctx) => Reply.text(\"...\"))");
  } else if (m.evenements?.includes?.(GROUP_CALLS_EVENT) && !(m.evenements.includes(GROUPS_EVENT) && m.evenements.includes("call.speech"))) {
    defects.push("`evenements` lists \"technas_chat.group_calls\" without \"technas_chat.groups\" and \"call.speech\": the bot is first a member of the group, and its own code leads the call. "
      + "Add bot.groupChats() and bot.onCallSpeech((turn, ctx) => new Say(\"...\"))");
  } else if (m.evenements?.includes?.(SHOW_EVENT) && !m.evenements.some((e) => e.startsWith("call.") && EVENTS.includes(e) && e !== "call.end")) {
    defects.push("`evenements` lists \"call.show\" and no event of a call: an image is shown with what a call handler returns. "
      + "Add bot.onCallSpeech((turn) => new Say(\"Voici le plan.\").show(url))");
  } else if (Array.isArray(m.evenements) && !m.evenements.includes("call.speech") && !(isObject(m.appels) && m.appels.mode === "ia")) {
    const alone = ["call.start", "call.keys", "call.video", "call.camera", "call.microphone", "call.interrupted", "call.stream_state", "call.end"].find((e) => m.evenements.includes(e));
    if (alone) defects.push(`\`evenements\`: "${alone}" needs "call.speech", the event that answers the caller. Without it nobody would speak`);
  }
  // camera: how often the bot receives an image of the camera (bot.onCallVideo({ every }, …)).
  if ("camera" in m) {
    const every = isObject(m.camera) ? m.camera.intervalle_s : undefined;
    if (!isObject(m.camera) || Object.keys(m.camera).join() !== "intervalle_s" || !Number.isInteger(every) || every < LIMITS.callVideoEveryMin || every > LIMITS.callVideoEveryMax) {
      defects.push(`\`camera\` is { "intervalle_s": n }, the whole seconds between two images of the camera, from ${LIMITS.callVideoEveryMin} to ${LIMITS.callVideoEveryMax}: `
        + "write bot.onCallVideo({ every: 5 }, (image, ctx) => { ... })");
    } else if (!Array.isArray(m.evenements) || !m.evenements.includes("call.video")) {
      defects.push("`camera` goes with \"call.video\" in `evenements`: add bot.onCallVideo((image, ctx) => { ... })");
    }
  }
  // flux: the live stream of each call, read by the server of the bot's owner (bot.callStream(...)).
  const streamListed = Array.isArray(m.evenements) && m.evenements.includes(STREAM_EVENT);
  if (Array.isArray(m.evenements) && m.evenements.includes("call.stream_state") && !streamListed) {
    defects.push("`evenements` lists \"call.stream_state\" without \"call.stream\": there is no live stream to follow. "
      + "Add bot.callStream({ audio: true }), or remove bot.onCallStream");
  } else if (!("flux" in m)) {
    if (streamListed) defects.push("`evenements` lists \"call.stream\" without `flux`: say what the stream carries, bot.callStream({ audio: true, video: true, fps: 5 })");
  } else if (!isObject(m.flux) || Object.keys(m.flux).some((key) => !["audio", "video", "images_par_s", "annonce", "entrant"].includes(key))
    || typeof (m.flux.audio ?? false) !== "boolean" || typeof (m.flux.video ?? false) !== "boolean") {
    defects.push("`flux` is {\"audio\": true or false, \"video\": true or false, \"images_par_s\": n, \"annonce\": \"…\", "
      + "\"entrant\": {\"audio\": true or false, \"video\": true or false, \"coupure\": true or false}}: write bot.callStream({ audio: true, video: true, fps: 5 })");
  } else if ("entrant" in m.flux && (!isObject(m.flux.entrant) || Object.keys(m.flux.entrant).some((key) => !["audio", "video", "coupure"].includes(key))
    || Object.values(m.flux.entrant).some((value) => typeof value !== "boolean"))) {
    defects.push("`flux.entrant` is {\"audio\": true or false, \"video\": true or false, \"coupure\": true or false}, what your server may send into the call: "
      + "write bot.callStream({ sendAudio: true, sendVideo: true })");
  } else {
    if (m.flux.audio === false && !m.flux.video && m.flux.entrant?.audio !== true && m.flux.entrant?.video !== true) defects.push("`flux` carries neither the sound nor the images: \"audio\" or \"video\" is true (bot.callStream({ audio: true }))");
    if (m.flux.entrant?.coupure === false && m.flux.entrant.audio !== true) {
      defects.push("`flux.entrant.coupure` false keeps the sound your server sends playing when the caller cuts in: it goes with \"audio\": true in `flux.entrant` "
        + "(bot.callStream({ sendAudio: true, interruptible: false }))");
    }
    const rate = "images_par_s" in m.flux ? m.flux.images_par_s : LIMITS.callStreamFpsMin;
    if (!Number.isInteger(rate) || rate < LIMITS.callStreamFpsMin || rate > LIMITS.callStreamFpsMax) {
      defects.push(`\`flux.images_par_s\` is the images a second, a whole number from ${LIMITS.callStreamFpsMin} to ${LIMITS.callStreamFpsMax}: write bot.callStream({ fps: 5 })`);
    }
    if ("annonce" in m.flux) {
      const length = typeof m.flux.annonce === "string" ? [...m.flux.annonce.trim().replace(/\s+/g, " ")].length : -1;
      if (length < LIMITS.callStreamAnnounceMin || length > LIMITS.callStreamAnnounceMax) {
        defects.push(`\`flux.annonce\` has ${LIMITS.callStreamAnnounceMin} to ${LIMITS.callStreamAnnounceMax} characters. It is obsolete and no longer said: Technas announces the stream itself. `
          + "Leave it out");
      }
    }
    if (!streamListed) defects.push("`flux` goes with \"call.stream\" in `evenements`: write bot.callStream(...) and let the manifest be built from the code");
  }
  if (Array.isArray(m.evenements) && m.evenements.includes(DUE_EVENT) && !hears(m.evenements)) {
    defects.push("`evenements`: \"task.due\" needs \"whatsapp.message\": a reminder follows a conversation, asked with ctx.later(...) in bot.onMessage");
  }
  if (Array.isArray(m.evenements) && m.evenements.includes(CALLBACK_EVENT) && !hears(m.evenements)) {
    defects.push("`evenements`: \"task.callback\" needs \"whatsapp.message\": a return address follows a conversation, asked with ctx.callback(...) in bot.onMessage");
  }
  if (Array.isArray(m.evenements) && m.evenements.includes(LIMIT_EVENT) && !m.evenements.some((e) => MESSAGE_EVENTS.includes(e) || /^call\./.test(String(e)))) {
    defects.push("`evenements`: \"limit.reached\" needs \"whatsapp.message\" or a call event: a limit counts the messages and the calls of a conversation");
  }
  if (Array.isArray(m.evenements) && m.evenements.includes(LIMIT_NEAR_EVENT) && !(isObject(m.limites_d_appel) && Array.isArray(m.limites_d_appel.alertes) && m.limites_d_appel.alertes.length)) {
    defects.push("`evenements`: \"limit.near\" needs `limites_d_appel.alertes`, e.g. [80, 95]: without an alert it would never be called (bot.limits(..., { callAlerts: [80, 95] }))");
  }
  if (Array.isArray(m.evenements) && m.evenements.includes(STATUS_EVENT) && !m.evenements.includes("whatsapp.message")) {
    defects.push("`evenements`: \"whatsapp.status\" needs \"whatsapp.message\": a status follows a message your bot sent with .track(key) in bot.onMessage");
  }
  if ("statuts" in m) {
    const statuses = m.statuts;
    if (!(Array.isArray(m.evenements) && m.evenements.includes(STATUS_EVENT))) {
      defects.push("`statuts` without \"whatsapp.status\" in `evenements`: add bot.onStatus((status, ctx) => { ... })");
    } else if (!Array.isArray(statuses) || !statuses.length || new Set(statuses.map(String)).size !== statuses.length
      || statuses.some((status) => !STATUSES.includes(status))) {
      defects.push(`\`statuts\` is a list among ${STATUSES.map((status) => `"${status}"`).join(", ")}, each once (none: the four)`);
    }
  }
  // Who answers a voice call. Left out, or "code": the code, by "call.speech". "ia": our AI, with the tools and the instructions.
  const byAi = isObject(m.appels) && m.appels.mode === "ia";
  if ("appels" in m && !(isObject(m.appels) && Object.keys(m.appels).length === 1 && CALL_MODES.includes(m.appels.mode))) {
    defects.push("`appels` is { \"mode\": \"ia\" } (our AI answers the phone with your tools and your instructions) or { \"mode\": \"code\" } "
      + "(your code answers each turn, by \"call.speech\"). The Bot object writes it for new Bot(name, { calls: Calls.AI })");
  } else if (byAi) {
    const tools = Array.isArray(m.outils) ? m.outils.length : 0;
    if (Array.isArray(m.evenements) && m.evenements.includes("call.speech")) {
      defects.push("`appels`: with { \"mode\": \"ia\" } our AI answers the caller: remove \"call.speech\" from `evenements` (bot.onCallSpeech in the code), or use { \"mode\": \"code\" }");
    }
    if (!tools && !(typeof m.consignes === "string" && m.consignes.trim())) {
      defects.push("`appels`: with { \"mode\": \"ia\" } declare at least one tool or instructions. Without them our AI has nothing to say on the phone");
    }
    // Since 0.13.0 a call led by our AI takes the same tools as writing: the limit of `outils` below holds for both.
  }
  defects.push(...webDefects(m));
  if ("outils" in m) {
    if (!Array.isArray(m.outils)) defects.push("`outils` is a list of { \"nom\", \"description\", \"parametres\" }");
    else {
      if (m.outils.length > MAX_TOOLS) defects.push(`\`outils\`: ${m.outils.length} tools, ${MAX_TOOLS} at most`);
      m.outils.forEach((tool, i) => {
        if (!isObject(tool) || typeof tool.nom !== "string" || !NAME_RE.test(tool.nom)) {
          defects.push(`\`outils[${i}].nom\` is a lowercase letter, then 1 to 31 lowercase letters, digits or underscores`);
          return;
        }
        const length = typeof tool.description === "string" ? tool.description.trim().length : 0;
        if (length < 10 || length > 600) {
          defects.push(`\`outils[${i}].description\` is required, 10 to 600 characters: the AI reads it to know when to call the tool`);
        }
        if ("parametres" in tool && (!isObject(tool.parametres) || tool.parametres.type !== "object")) {
          defects.push(`\`outils[${i}].parametres\` is a JSON Schema object: { "type": "object", "properties": { … } }`);
        }
      });
      if (m.outils.length && Array.isArray(m.evenements ?? ["whatsapp.message"]) && !(m.evenements ?? ["whatsapp.message"]).includes("connector.tool")) {
        defects.push("`evenements`: add \"connector.tool\", the event a tool is called with");
      }
    }
  }
  if ("delai_s" in m && !(number(m.delai_s) && m.delai_s >= MIN_TIMEOUT_S && m.delai_s <= MAX_TIMEOUT_S)) {
    defects.push(`\`delai_s\` is a number of seconds, from ${MIN_TIMEOUT_S} to ${MAX_TIMEOUT_S}`);
  } else if (m.delai_s > MAX_TOOLS_TIMEOUT_S && Array.isArray(m.outils) && m.outils.length) {
    defects.push(`\`delai_s\` is ${m.delai_s}: a bot with tools has ${MAX_TOOLS_TIMEOUT_S} seconds at most. Lower it, or put the tools in a second bot`);
  } else if (m.delai_s > MAX_HOOKS_TIMEOUT_S && Array.isArray(m.evenements) && m.evenements.some((e) => /^(call|ai)\./.test(String(e)))) {
    defects.push(`\`delai_s\` is ${m.delai_s}: a bot that answers calls or steps in around the AI has ${MAX_HOOKS_TIMEOUT_S} seconds at most. Lower it`);
  }
  if ("consignes" in m && (typeof m.consignes !== "string" || !m.consignes.trim() || m.consignes.length > MAX_INSTRUCTIONS)) {
    defects.push(`\`consignes\` is a text of 1 to ${MAX_INSTRUCTIONS} characters: the instructions added after those of the Technas AI`);
  }
  if ("medias" in m && typeof m.medias !== "boolean") {
    defects.push("`medias` is true or false: true when the bot reads the files people send (the Bot object sets it for bot.onMedia and { media: true })");
  }
  if ("equipe" in m && !teamIsValid(m.equipe)) {
    defects.push(`\`equipe\` is { "email"?: "equipe@example.com", "whatsapp"?: "22890000000", "avis"?: "les_deux" | "le_premier", "silence_min"?: 0 to 1440 }, `
      + `with an e-mail or a number at least: one address of ${MAX_EMAIL} characters at most, a number of 8 to 15 digits without +, `
      + "and nothing else (the Bot object writes it for new Bot(name, { team: new Team({ email, whatsapp }) }))");
  }
  if ("memoire_mo" in m && !(Number.isInteger(m.memoire_mo) && m.memoire_mo > 0 && m.memoire_mo <= MAX_MEMORY_MB)) {
    defects.push(`\`memoire_mo\` is a whole number, ${MAX_MEMORY_MB} at most (memory is fixed at ${MAX_MEMORY_MB} MB: leave the key out)`);
  }
  if ("reseau" in m && (!Array.isArray(m.reseau) || m.reseau.length > MAX_HOSTS || m.reseau.some((h) => typeof h !== "string" || !h.trim() || h.includes("/")))) {
    defects.push(`\`reseau\` is a list of host names, ${MAX_HOSTS} at most, e.g. ["api.example.com"]`);
  }
  if ("repli" in m && (typeof m.repli !== "string" || !m.repli.trim() || m.repli.length > MAX_FALLBACK)) {
    defects.push(`\`repli\` is a sentence of ${MAX_FALLBACK} characters at most: what the person receives when the code fails`);
  }
  if ("fuseau" in m && m.fuseau != null && !validTimezone(m.fuseau)) {
    defects.push("`fuseau` is an IANA time zone, e.g. \"Africa/Lome\" or \"Europe/Paris\"");
  }
  if ("langue" in m && m.langue != null && !(typeof m.langue === "string" && /^[a-z]{2}(-[A-Z]{2})?$/.test(m.langue))) {
    defects.push("`langue` is two letters (\"fr\", \"en\", \"pt\"), or \"fr-FR\"");
  }
  defects.push(...schedulesDefects(m));
  return defects;
}

// A web app: `web` and "web.request" go together, and never with the events of a bot.
function webDefects(m) {
  const events = Array.isArray(m.evenements) ? m.evenements : [];
  const declared = events.includes(WEB_EVENT);
  if (!("web" in m)) {
    return declared ? ["`evenements`: \"web.request\" needs `web`, the routes of the app: { \"routes\": [{ \"method\": \"GET\", \"path\": \"/api/tarifs\" }], \"origines\": [] } "
      + "(the App object of technas/web writes it)"] : [];
  }
  const defects = [];
  if (!declared) defects.push("`web` needs \"web.request\" in `evenements` (the App object of technas/web writes both)");
  else if (events.length > 1 || (Array.isArray(m.outils) && m.outils.length)) {
    defects.push("a function is EITHER a bot OR a web app: \"web.request\" does not go with another event nor with tools. Make two functions, each with its own entry file");
  }
  const web = m.web;
  const shape = `\`web\` is { "routes": [{ "method": "GET", "path": "/api/tarifs" }], "origines": ["https://example.com"] }`;
  if (!isObject(web) || Object.keys(web).some((key) => key !== "routes" && key !== "origines")) return [...defects, shape];
  const { routes, origines = [] } = web;
  if (!Array.isArray(routes) || routes.length < 1 || routes.length > MAX_ROUTES) defects.push(`\`web.routes\`: 1 to ${MAX_ROUTES} routes${Array.isArray(routes) ? `, this app has ${routes.length}` : ""}`);
  else {
    const seen = new Set();
    routes.forEach((route, i) => {
      if (!isObject(route) || !WEB_METHODS.includes(route.method) || Object.keys(route).some((key) => key !== "method" && key !== "path")) {
        defects.push(`\`web.routes[${i}]\` is { "method", "path" }, with a method among ${WEB_METHODS.join(", ")}`);
      } else if (typeof route.path !== "string" || route.path.length > MAX_PATH || !ROUTE_RE.test(route.path)
        || new Set(route.path.match(/\{[^}]+\}/g) ?? []).size !== (route.path.match(/\{[^}]+\}/g) ?? []).length) {
        defects.push(`\`web.routes[${i}].path\` starts with "/", ${MAX_PATH} characters at most: parts of lowercase letters, digits, ".", "_" and "-", `
          + "or a parameter in braces, each with its own name, e.g. \"/api/tarifs/{code}\"");
      } else if (seen.has(`${route.method} ${route.path}`)) defects.push(`\`web.routes\`: ${route.method} ${route.path} is declared twice`);
      else seen.add(`${route.method} ${route.path}`);
    });
  }
  const any = Array.isArray(origines) && origines.includes("*");
  if (!Array.isArray(origines) || origines.length > MAX_ORIGINS || (any && origines.length > 1) || new Set(origines).size !== origines.length
    || (!any && origines.some((origin) => typeof origin !== "string" || !ORIGIN_RE.test(origin)))) {
    defects.push(`\`web.origines\`: ${MAX_ORIGINS} addresses at most, each "https://host" with nothing after it (or "http://localhost:PORT" for a try), or ["*"] alone for a public API`);
  }
  return defects;
}

function validTimezone(name) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return typeof name === "string" && (name.includes("/") || name === "UTC");
  } catch {
    return false;
  }
}

function isExcluded(relative) {
  const parts = relative.split("/");
  return parts.slice(0, -1).some(excludedDir) || excludedFile(parts[parts.length - 1]);
}

// ---- Running the developer's own tools: the runtime of the bot, and npm ---------------------------

const tail = (text, lines = 6) => String(text ?? "").trim().split(/\r?\n/).filter((line) => line.trim()).slice(-lines).join(" | ");
const megabytes = (n) => `${(n / (1024 * 1024)).toFixed(1)} MB`;

async function execute(command, args, { cwd, input = "", timeoutMs }) {
  const { spawn } = await import("node:child_process");
  // The code of a bot never needs the secret of the account: it is not handed to it.
  const { TECHNAS_SECRET, TECHNAS_PAY_SECRET, NODE_TEST_CONTEXT, ...env } = process.env;
  return new Promise((resolve) => {
    let output = "";
    let timedOut = false;
    const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], shell: process.platform === "win32" && /\.cmd$/i.test(command) });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    const done = (result) => {
      clearTimeout(timer);
      resolve({ output, timedOut, ...result });
    };
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("error", (error) => done({ missing: error?.code === "ENOENT", code: null }));
    child.on("close", (code) => done({ missing: false, code }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

// Plays the entry file in the runtime of the bot, in its own folder: reads the manifest of its Bot
// object, or runs handle(event, ctx) once with a context like the hosted one. The answer comes back
// in a file, so that what the code prints stays what it is: the journal of the run.
const NODE_RUNNER = `
import { readFileSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { pathToFileURL } from "node:url";
const input = JSON.parse(readFileSync(0, "utf8"));
const out = {};
try {
  if (typeof nodeModule.register === "function") {
    nodeModule.register("data:text/javascript," + encodeURIComponent("const here = " + JSON.stringify({ "technas/bot": input.bot, "technas/pay": input.pay, "technas/web": input.web, "technas/listing": input.listing, "technas/menus": input.menus, "technas/db": input.db, "technas/files": input.files, "technas/credits": input.credits, "technas/sales": input.sales, "technas/canvas": input.canvas }) + "; export async function resolve(s, c, n) { return here[s] ? { url: here[s], shortCircuit: true } : n(s, c); }"));
  }
  const loaded = await import(pathToFileURL(input.entry).href);
  const handle = loaded.handle ?? loaded.default;
  out.handle = typeof handle === "function";
  const built = out.handle ? handle.bot ?? handle.app : null;
  const bot = built && typeof built.manifest === "function" ? built : null;
  out.sdk = Boolean(bot?.sdk);
  if (input.mode === "manifest") out.manifest = bot ? bot.manifest() : null;
  else if (input.mode === "menus") out.sentences = bot?._tree?.sentences() ?? null;
  else {
    if (!out.handle) throw new Error("the entry file does not export handle(event, ctx)");
    const ctx = { function: input.function, version: 0, secrets: { ...input.secrets }, deadline: Date.now() + input.timeout * 1000,
      log: (...parts) => console.log(...parts) };
    Object.defineProperty(ctx, "secrets", { enumerable: false });
    const { localDatabase } = await import(input.localDb);
    const database = localDatabase(input.database, String(input.event.from ?? input.event.schedule ?? ""));
    ctx.db = database.view;
    const start = performance.now();
    try {
      out.response = (await handle(input.event, ctx)) ?? {};
    } finally {
      database.keep();
    }
    out.ms = Math.round(performance.now() - start);
  }
} catch (error) {
  out.error = { name: String(error?.name ?? "Error"), message: String(error?.message ?? error) };
  if (input.mode === "run") console.error(error?.stack ?? String(error));
}
writeFileSync(input.result, JSON.stringify(out));
process.exit(0);
`;

const PYTHON_RUNNER = `
import importlib.util, inspect, json, os, sys, time, traceback
payload = json.loads(sys.stdin.read())
out = {}
try:
    sys.path.insert(0, os.path.dirname(payload["entry"]))
    spec = importlib.util.spec_from_file_location("bot", payload["entry"])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    handle = getattr(module, "handle", None)
    out["handle"] = callable(handle)
    bot = getattr(handle, "__self__", None)
    if not callable(getattr(bot, "manifest", None)):
        bot = None
    out["sdk"] = bool(getattr(bot, "sdk", False))
    if payload["mode"] == "manifest":
        out["manifest"] = bot.manifest() if bot else None
    elif payload["mode"] == "menus":
        tree = getattr(bot, "_tree", None)
        out["sentences"] = None if tree is None else [list(one) for one in tree.sentences()]
    else:
        if not out["handle"]:
            raise RuntimeError("the entry file does not define handle(event, ctx)")
        class Context:
            function = payload["function"]
            version = 0
            secrets = dict(payload["secrets"])
            deadline = time.time() + float(payload["timeout"])
            def log(self, *parts):
                print(*parts, flush=True)
            def __repr__(self):
                return "Context(function=%r, version=0, secrets=<hidden>)" % self.function
        context, database = Context(), None
        try:
            from technas._local_db import LocalDatabase
            database = LocalDatabase(payload["database"], str(payload["event"].get("from") or payload["event"].get("schedule") or ""))
            context.documents = database.view
        except ImportError:
            pass
        start = time.perf_counter()
        try:
            response = handle(payload["event"], context)
            if inspect.isawaitable(response):
                import asyncio
                response = asyncio.run(response)
        finally:
            if database is not None:
                database.keep()
        out["response"] = response or {}
        out["ms"] = round((time.perf_counter() - start) * 1000)
except BaseException as error:
    out["error"] = {"name": type(error).__name__, "message": str(error)}
    if payload["mode"] == "run":
        traceback.print_exc()
with open(payload["result"], "w", encoding="utf-8") as f:
    json.dump(out, f)
`;

const pythonCommand = () => process.env.TECHNAS_PYTHON || "python3";
const npmCommand = () => process.env.TECHNAS_NPM || (process.platform === "win32" ? "npm.cmd" : "npm");

function missingRuntime(runtime) {
  return runtime === "python"
    ? new TechnasError("runtime_missing", "Python 3 was not found on this machine, and this bot runs on python: its code is loaded here to read "
      + "its Bot object. Install Python 3 (https://www.python.org/downloads/) and `pip install \"technas>=0.6.0\"`, or run this command where python is.")
    : new TechnasError("runtime_missing", "Node.js was not found on this machine, and this bot runs on node. Install Node.js 18.19 or later (https://nodejs.org).");
}

function loadHint(runtime, message) {
  if (runtime === "node" && /Cannot find (package|module)/.test(message)) {
    return /['"]technas['"/]/.test(message)
      ? " Node 18.19 or later resolves `technas/bot` by itself: upgrade Node, or install `technas` in the project."
      : " Run `npm install` in the folder: the bot is loaded here with the packages of this machine.";
  }
  if (runtime === "python" && /No module named/.test(message)) {
    return /technas/.test(message) ? " Run `pip install \"technas>=0.6.0\"`: the bot is loaded here to read its Bot object."
      : " Install it for the python of this machine: the bot is loaded here with its packages.";
  }
  return "";
}

/** @returns {Promise<{ out: any, output: string, timedOut: boolean }>} */
async function play(root, manifest, mode, more = {}) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const box = fs.mkdtempSync(path.join(os.tmpdir(), "technas-run-"));
  const result = path.join(box, "result.json");
  try {
    const input = JSON.stringify({ mode, entry: path.resolve(root, manifest.entree), result, bot: new URL("./bot.mjs", import.meta.url).href,
      pay: new URL("./pay.js", import.meta.url).href, web: new URL("./web.mjs", import.meta.url).href, listing: new URL("./listing.mjs", import.meta.url).href, menus: new URL("./menus.mjs", import.meta.url).href, db: new URL("./db.mjs", import.meta.url).href, localDb: new URL("./local_db.mjs", import.meta.url).href,
      files: new URL("./files.mjs", import.meta.url).href, credits: new URL("./credits.mjs", import.meta.url).href, sales: new URL("./sales.mjs", import.meta.url).href, canvas: new URL("./canvas.mjs", import.meta.url).href, ...more });
    const [command, args] = manifest.runtime === "python" ? [pythonCommand(), ["-c", PYTHON_RUNNER]]
      : [process.execPath, ["--input-type=module", "-e", NODE_RUNNER]];
    const run = await execute(command, args, { cwd: path.resolve(root), input,
      timeoutMs: mode === "run" ? Math.max(LOAD_TIMEOUT_MS, ((more.timeout ?? 3) + 10) * 1000) : LOAD_TIMEOUT_MS });
    if (run.missing) throw missingRuntime(manifest.runtime);
    let out = null;
    try {
      out = JSON.parse(fs.readFileSync(result, "utf8"));
    } catch { /* the code stopped the process itself, or was cut: said by the caller */ }
    return { out, output: run.output, timedOut: run.timedOut };
  } finally {
    fs.rmSync(box, { recursive: true, force: true });
  }
}

// ---- The folder you deploy: its manifest ---------------------------------------------------------

/** The objects of a payment (Money, Customer…) live in the whole SDK: a bot that imports them is built with it. */
const PAY_MARK = /["']technas\/pay["']/;

const SOURCES = { node: [/\.(mjs|cjs|js|ts)$/, /["']technas\/(bot|web)["']/], python: [/\.py$/, /\btechnas\.(bot|web)\b|from\s+technas\s+import\s+[^\n]*\b(bot|web)\b/] };
/** A web app is written with `technas/web`, which travels next to the bot module. */
/** The listing of a bot is written with `technas/listing`, which travels next to the bot module when imported. */
const LISTING_MARK = /["']technas\/listing["']/;
/** The credits of a bot are written with `technas/credits`, which travels the same way, whatever file of the folder imports it. */
const CREDITS_MARK = /["']technas\/credits["']/;
/** What a bot sells is written with `technas/sales`: it travels when imported, and with `technas/credits`, which imports it. */
const SALES_MARK = /["']technas\/sales["']/;
/** The menus of a bot are written with `technas/menus`, which travels the same way. */
const MENUS_MARK = /["']technas\/menus["']/;
// `technas/canvas` (Canvas, ExamQuestion): the same, it imports bot.mjs and files.mjs, which always travel.
const CANVAS_MARK = /["']technas\/canvas["']/;
const WEB_MARKS = { node: /["']technas\/web["']/, python: /\btechnas\.web\b|from\s+technas\s+import\s+[^\n]*\bweb\b/ };

/** True when the code at the root of the folder is written with the App object of `technas/web`. */
function usesWeb(fs, path, root, runtime) {
  if (!(runtime in WEB_MARKS)) return false;
  return fs.readdirSync(root, { withFileTypes: true })
    .some((entry) => entry.isFile() && SOURCES[runtime][0].test(entry.name) && WEB_MARKS[runtime].test(fs.readFileSync(path.join(root, entry.name), "utf8")));
}

/** True when the code at the root of the folder is written with the Bot objects of this runtime; false for a bare handle. */
function usesBot(fs, path, root, runtime) {
  if (!(runtime in SOURCES)) return false;
  const [extension, mark] = SOURCES[runtime];
  return fs.readdirSync(root, { withFileTypes: true })
    .some((entry) => entry.isFile() && extension.test(entry.name) && mark.test(fs.readFileSync(path.join(root, entry.name), "utf8")));
}

async function load(directory) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = String(directory);
  const isFile = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
  if (!(fs.statSync(root, { throwIfNoEntry: false })?.isDirectory())) throw invalid([`${root} is not a folder`]);
  const file = path.join(root, MANIFEST);
  if (!isFile(file)) throw invalid([`${MANIFEST} is missing in ${root}: run \`technas init\` to create it`]);
  let written;
  try {
    written = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw invalid([`${MANIFEST} is not valid JSON`]);
  }
  if (!isObject(written)) throw invalid(manifestDefects(written));
  const uses = usesBot(fs, path, root, written.runtime);
  // What the file alone gets wrong is said first, all at once: the code cannot be loaded without a runtime and an entry.
  const defects = manifestDefects(uses && !("nom" in written) ? { nom: "read_from_the_bot", ...written } : written);
  if (!defects.length && !isFile(path.join(root, written.entree))) defects.push(`\`entree\`: ${written.entree} is not in the folder`);
  if (!defects.length && isExcluded(written.entree)) defects.push(`\`entree\`: ${written.entree} is in a place the archive leaves out`);
  if (defects.length) throw invalid(defects);
  if (!uses) return { manifest: written, bot: false, sdk: false };

  const { out, output, timedOut } = await play(root, written, "manifest");
  if (timedOut) {
    throw invalid([`${written.entree} took more than ${LOAD_TIMEOUT_MS / 1000} s to load: move network calls and long work inside the handlers, not at the top of the file`]);
  }
  if (!out) throw invalid([`${written.entree} stopped before its Bot object could be read: ${tail(output) || "no output"}`]);
  if (out.error) throw invalid([`${written.entree} could not be loaded: ${out.error.name}: ${out.error.message}.${loadHint(written.runtime, out.error.message)}`]);
  const web = usesWeb(fs, path, root, written.runtime);
  if (!out.manifest) {
    const one = web ? "app" : "bot";
    const line = written.runtime === "python" ? `handle = ${one}.handle` : `export const handle = ${one}.handle;`;
    throw invalid([`${written.entree} builds ${web ? "an App" : "a Bot"} but does not export its handle: end the file with \`${line}\``]);
  }
  const manifest = { ...written, ...out.manifest };
  const merged = manifestDefects(manifest);
  if (merged.length) throw invalid(merged);
  if (out.sdk && written.runtime === "python") {
    throw invalid(["this python bot is built with sdk=True: the python command packs the python SDK with it. Deploy it with that command: `pip install \"technas>=0.6.0\"`, then `technas deploy`"]);
  }
  if (!out.sdk && written.runtime === "node" && fs.readdirSync(root, { withFileTypes: true })
    .some((entry) => entry.isFile() && SOURCES.node[0].test(entry.name) && !/\.test\.[a-z]+$/.test(entry.name) && PAY_MARK.test(fs.readFileSync(path.join(root, entry.name), "utf8")))) {
    throw invalid([`the code imports \`technas/pay\`, which travels with the whole Technas SDK only: build the ${web ? "app with it, new App" : "bot with it, new Bot"}(name, { sdk: true })`]);
  }
  return { manifest, bot: true, sdk: Boolean(out.sdk) };
}

/**
 * The manifest `deploy` sends: technas.json, completed by the Bot object of the entry file (the code
 * wins). The entry file is loaded in its runtime to read it; a bare handle is not loaded. No network
 * call. A missing or wrong manifest throws TechnasError `invalid_function` with its `defects`.
 */
export async function readManifest(directory = ".") {
  return (await load(directory)).manifest;
}

// ---- The folder you deploy: its archive ----------------------------------------------------------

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

/** The dependencies of package.json, installed for the hosted machine (Linux, x64) outside the folder. Returns their node_modules. */
async function installDependencies(root, useCache) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { createHash } = await import("node:crypto");
  const carried = ["package.json", "package-lock.json", "npm-shrinkwrap.json", ".npmrc"].filter((name) => fs.existsSync(path.join(root, name)));
  const hash = createHash("sha256").update("linux-x64\0");
  for (const name of carried) hash.update(name).update("\0").update(fs.readFileSync(path.join(root, name))).update("\0");
  const home = path.join(root, LOCAL_DIRECTORY, "deps", hash.digest("hex").slice(0, 24));
  const installed = path.join(home, "node_modules");
  if (useCache && fs.existsSync(installed)) return { installed, cached: true };

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "technas-deps-"));
  try {
    for (const name of carried) fs.copyFileSync(path.join(root, name), path.join(work, name));
    const run = await execute(npmCommand(), ["install", "--omit=dev", "--ignore-scripts", "--os=linux", "--cpu=x64", "--no-audit", "--no-fund"],
      { cwd: work, timeoutMs: INSTALL_TIMEOUT_MS });
    if (run.missing) {
      throw new TechnasError("runtime_missing", "npm was not found on this machine, and package.json lists dependencies: the deploy installs them "
        + "in the archive. Install Node.js with npm (https://nodejs.org), or remove the `dependencies` of package.json.");
    }
    if (run.timedOut) throw invalid([`npm install took more than ${INSTALL_TIMEOUT_MS / 1000} s for the dependencies of package.json: check the network, then run the command again`]);
    if (run.code !== 0) throw invalid([`npm install failed for the dependencies of package.json: ${tail(run.output) || `exit code ${run.code}`}. Fix package.json, then run the command again`]);
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home, { recursive: true });
    const ignore = path.join(root, LOCAL_DIRECTORY, ".gitignore");
    if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, "*\n");
    if (fs.existsSync(path.join(work, "node_modules"))) fs.cpSync(path.join(work, "node_modules"), installed, { recursive: true, verbatimSymlinks: true });
    else fs.mkdirSync(installed);
    return { installed, cached: false };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function pythonBotModule() {
  const os = await import("node:os");
  const run = await execute(pythonCommand(), ["-c", "import technas.bot as b; print(b.__file__)"], { cwd: os.tmpdir(), timeoutMs: LOAD_TIMEOUT_MS });
  if (run.missing) throw missingRuntime("python");
  const file = run.code === 0 ? run.output.trim().split(/\r?\n/).pop() : "";
  if (!file) {
    throw invalid(["this python bot imports `technas.bot`, which is not installed for the python of this machine: run `pip install \"technas>=0.6.0\"`, or deploy with the python command"]);
  }
  return file;
}

// The whole SDK as it sits in node_modules: this package and what it depends on, without docs, types and tests.
function sdkFiles(fs, path, fileURLToPath) {
  const found = new Map();
  const home = fileURLToPath(new URL("../", import.meta.url));
  const own = JSON.parse(fs.readFileSync(path.join(home, "package.json"), "utf8"));
  found.set("node_modules/technas/package.json", Buffer.from(`${JSON.stringify({ name: own.name, version: own.version, license: own.license,
    type: own.type, main: own.main, exports: own.exports, dependencies: own.dependencies }, null, 2)}\n`));
  for (const name of fs.readdirSync(path.join(home, "src"))) {
    if (/\.m?js$/.test(name) && !["cli.js", "guide.js", "mcp.js", "menus_record.js", "tui.js"].includes(name)) found.set(`node_modules/technas/src/${name}`, path.join(home, "src", name));
  }
  const skipped = (name) => /\.(md|map)$|\.d\.m?ts$/.test(name) || name === "llms.txt";
  const add = (name, from) => {
    if (found.has(`node_modules/${name}/package.json`)) return;
    let directory = null;
    for (let at = from; ; at = path.dirname(at)) {
      const candidate = path.join(at, "node_modules", name);
      if (fs.existsSync(path.join(candidate, "package.json"))) {
        directory = candidate;
        break;
      }
      if (path.dirname(at) === at) break;
    }
    if (!directory) {
      throw invalid([`the bot is built with { sdk: true }, but ${name}, a part of the Technas SDK, is not installed next to it on this machine: run \`npm install\` where technas is installed`]);
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
    const built = typeof pkg.main === "string" && /^(\.\/)?dist\//.test(pkg.main);
    const walk = (dir, prefix) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const top = prefix === `node_modules/${name}/`;
          if (entry.name === "node_modules" || (top && ["contract", "test", "tests"].includes(entry.name)) || (top && built && entry.name === "src")) continue;
          walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
        } else if (entry.isFile() && !skipped(entry.name)) found.set(prefix + entry.name, path.join(dir, entry.name));
      }
    };
    walk(directory, `node_modules/${name}/`);
    for (const dependency of Object.keys(pkg.dependencies ?? {})) add(dependency, directory);
  };
  for (const dependency of Object.keys(own.dependencies ?? {})) add(dependency, home);
  return found;
}

// A step of `check` or `deploy`, told to who watches: onStep(name, "start" | "done" | "fail", details).
async function staged(onStep, name, details, work, told = () => ({})) {
  onStep?.(name, "start", details);
  let result;
  try {
    result = await work();
  } catch (error) {
    onStep?.(name, "fail", details);
    throw error;
  }
  onStep?.(name, "done", { ...details, ...told(result) });
  return result;
}

/** The files of the archive, in order: [{ name, data }]. `sdk`: the whole SDK instead of the bot module alone. */
async function collect(directory, { cache = true, sdk = false, onStep } = {}) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = String(directory);
  const files = new Map();
  const walk = (dir, prefix, skip = () => false) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (skip(relative)) continue;
      if (entry.isDirectory()) {
        if (!excludedDir(entry.name)) walk(path.join(dir, entry.name), `${relative}/`, skip);
      } else if (entry.isFile() && !excludedFile(entry.name)) {
        files.set(relative, path.join(dir, entry.name));
      }
    }
  };
  let pkg = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  } catch { /* no package.json, or not ours to judge */ }
  const dependencies = isObject(pkg?.dependencies) && Object.keys(pkg.dependencies).length > 0;
  // With dependencies, node_modules is the one installed for the hosted machine, not the one of this machine.
  walk(root, "", dependencies ? (relative) => relative === "node_modules" : undefined);
  if (dependencies) {
    const { installed } = await staged(onStep, "install", { packages: Object.keys(pkg.dependencies) }, () => installDependencies(root, cache), (found) => ({ cached: found.cached }));
    walk(installed, "node_modules/");
  } else onStep?.("install", "done", { packages: [] });

  let declared = null;
  try {
    declared = JSON.parse(fs.readFileSync(path.join(root, MANIFEST), "utf8"))?.runtime ?? null;
  } catch { /* said by readManifest */ }
  const uses = (RUNTIMES.includes(declared) ? [declared] : ["node", "python"]).find((runtime) => usesBot(fs, path, root, runtime)) ?? null;
  if (fs.existsSync(path.join(root, "requirements.txt")) && (declared === "python" || uses === "python")) {
    throw invalid(["requirements.txt: python packages are installed in the archive by the python command. Deploy this bot with it: `pip install \"technas>=0.6.0\"`, then `technas deploy`"]);
  }
  // The bot module is written LAST: the hosted function has no SDK, and a package named technas must not hide it.
  if (uses === "node") {
    for (const name of [...files.keys()]) if (name.startsWith("node_modules/technas/")) files.delete(name);
    if (sdk) {
      const { fileURLToPath } = await import("node:url");
      for (const [name, source] of sdkFiles(fs, path, fileURLToPath)) files.set(name, source);
    } else {
      // A web app carries `technas/web` too, next to the bot module it imports.
      const web = usesWeb(fs, path, root, "node");
      const imports = (mark) => [...files].some(([name, from]) => !name.startsWith("node_modules/") && SOURCES.node[0].test(name)
        && mark.test(Buffer.isBuffer(from) ? from.toString("utf8") : fs.readFileSync(from, "utf8")));
      const [listing, credits, menus, sales, canvas] = [LISTING_MARK, CREDITS_MARK, MENUS_MARK, SALES_MARK, CANVAS_MARK].map(imports);
      files.set("node_modules/technas/package.json", Buffer.from(`${JSON.stringify({ name: "technas", version: VERSION, type: "module",
        exports: { "./bot": "./bot.mjs", "./db": "./db.mjs", "./files": "./files.mjs", ...(web ? { "./web": "./web.mjs" } : {}), ...(listing ? { "./listing": "./listing.mjs" } : {}),
          ...(credits ? { "./credits": "./credits.mjs" } : {}), ...(sales || credits ? { "./sales": "./sales.mjs" } : {}), ...(menus ? { "./menus": "./menus.mjs" } : {}),
          ...(canvas ? { "./canvas": "./canvas.mjs" } : {}) } }, null, 2)}\n`));
      if (canvas) files.set("node_modules/technas/canvas.mjs", fs.readFileSync(new URL("./canvas.mjs", import.meta.url)));
      if (menus) files.set("node_modules/technas/menus.mjs", fs.readFileSync(new URL("./menus.mjs", import.meta.url)));
      if (credits) files.set("node_modules/technas/credits.mjs", fs.readFileSync(new URL("./credits.mjs", import.meta.url)));
      if (sales || credits) files.set("node_modules/technas/sales.mjs", fs.readFileSync(new URL("./sales.mjs", import.meta.url)));
      if (listing) files.set("node_modules/technas/listing.mjs", fs.readFileSync(new URL("./listing.mjs", import.meta.url)));
      files.set("node_modules/technas/bot.mjs", fs.readFileSync(new URL("./bot.mjs", import.meta.url)));
      // `ctx.db` and `ctx.media` travel with the bot module, which imports them: they import nothing themselves.
      files.set("node_modules/technas/db.mjs", fs.readFileSync(new URL("./db.mjs", import.meta.url)));
      files.set("node_modules/technas/files.mjs", fs.readFileSync(new URL("./files.mjs", import.meta.url)));
      if (web) files.set("node_modules/technas/web.mjs", fs.readFileSync(new URL("./web.mjs", import.meta.url)));
    }
  } else if (uses === "python") {
    if ([...files.keys()].some((name) => name.startsWith("technas/") || name === "technas.py")) {
      throw invalid(["the folder has its own `technas` module (technas/ or technas.py): rename it. The archive carries `technas.bot` under that name"]);
    }
    files.set("technas/__init__.py", Buffer.alloc(0));
    const module = await pythonBotModule();
    files.set("technas/bot.py", fs.readFileSync(module));
    if ([...files].some(([name, from]) => /^[^/]+\.py$/.test(name) && !Buffer.isBuffer(from) && /\btechnas\.menus\b/.test(fs.readFileSync(from, "utf8")))) {
      const twin = path.join(path.dirname(module), "menus.py");
      if (!fs.existsSync(twin)) {
        throw invalid(["this python bot imports `technas.menus`, which the python package of this machine does not have yet: run `pip install \"technas>=0.65.0\"`, or deploy with the python command"]);
      }
      files.set("technas/menus.py", fs.readFileSync(twin));
    }
    if ([...files].some(([name, from]) => /^[^/]+\.py$/.test(name) && !Buffer.isBuffer(from) && /\btechnas\.canvas\b/.test(fs.readFileSync(from, "utf8")))) {
      const twin = path.join(path.dirname(module), "canvas.py");
      if (!fs.existsSync(twin)) {
        throw invalid(["this python bot imports `technas.canvas`, which the python package of this machine does not have yet: run `pip install \"technas>=0.93.0\"`, or deploy with the python command"]);
      }
      files.set("technas/canvas.py", fs.readFileSync(twin));
    }
    if (usesWeb(fs, path, root, "python")) {
      const twin = path.join(path.dirname(module), "web.py");
      if (!fs.existsSync(twin)) {
        throw invalid(["this python app imports `technas.web`, which the python package of this machine does not have yet: run `pip install \"technas>=0.11.0\"`, or deploy with the python command"]);
      }
      files.set("technas/web.py", fs.readFileSync(twin));
    }
  }
  return [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, source]) => ({ name, data: Buffer.isBuffer(source) ? source : fs.readFileSync(source) }));
}

// Who weighs what: the five heaviest packages, and the code itself.
function heaviest(files) {
  const weights = new Map();
  for (const { name, data } of files) {
    const parts = name.split("/");
    const owner = parts[0] !== "node_modules" ? "your own files" : parts[1]?.startsWith("@") ? `${parts[1]}/${parts[2]}` : parts[1];
    weights.set(owner, (weights.get(owner) ?? 0) + data.length);
  }
  return [...weights].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([owner, weight]) => `${owner} ${megabytes(weight)}`).join(", ");
}

async function archiveOf(files) {
  const { deflateRawSync } = await import("node:zlib");
  const unpacked = files.reduce((sum, file) => sum + file.data.length, 0);
  const advice = (what) => `${what}. Heaviest: ${heaviest(files)}. Remove what the code does not need`;
  if (files.length > MAX_FILES) throw invalid([advice(`the archive has ${files.length} files, ${MAX_FILES} at most (node_modules included)`)]);
  if (unpacked > MAX_UNPACKED_BYTES) throw invalid([advice(`the archive weighs ${megabytes(unpacked)} unpacked, ${megabytes(MAX_UNPACKED_BYTES)} at most`)]);
  const archive = zip(files, deflateRawSync);
  if (archive.length > MAX_ARCHIVE_BYTES) throw invalid([advice(`the archive weighs ${megabytes(archive.length)}, ${megabytes(MAX_ARCHIVE_BYTES)} at most`)]);
  return { archive, unpacked };
}

/**
 * The zip archive `deploy` sends: the folder without .git, __pycache__, .venv, venv, .technas, .env*,
 * .npmrc, *.pyc and .DS_Store; links are left out. When package.json lists `dependencies`, they are
 * installed for the hosted machine (npm, outside the folder, cached in .technas/deps) and node_modules
 * is that install; otherwise the node_modules of the folder leaves as it is. A bot written with
 * `technas/bot` carries that module, or the whole SDK when it is built with `{ sdk: true }` (the
 * entry file is then loaded to know). More than 5,000 files, 50 MB unpacked or 10 MB zipped throws
 * TechnasError `invalid_function` before any call.
 *
 * @param {string} [directory]
 * @param {{ cache?: boolean, sdk?: boolean }} [options] cache: false installs the dependencies again
 * @returns {Promise<Buffer>}
 */
export async function pack(directory = ".", options = {}) {
  const sdk = options.sdk ?? await wantsSdk(directory);
  return (await archiveOf(await collect(directory, { ...options, sdk }))).archive;
}

// Only the Bot object knows whether it wants the SDK: a folder written with one is loaded to ask it.
async function wantsSdk(directory) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = String(directory);
  let runtime = null;
  try {
    runtime = JSON.parse(fs.readFileSync(path.join(root, MANIFEST), "utf8"))?.runtime ?? null;
  } catch { /* no manifest: nothing to load */ }
  return usesBot(fs, path, root, runtime) ? (await load(root)).sdk : false;
}

/**
 * Everything `deploy` does, except sending: reads the manifest (technas.json and the Bot object),
 * builds the archive, checks every limit. No network call to Technas. Throws TechnasError
 * `invalid_function` with `defects`.
 *
 * @param {string} [directory]
 * @param {{ cache?: boolean, onStep?: (step: string, state: "start" | "done" | "fail", details: Record<string, unknown>) => void }} [options]
 *   onStep: told as each step starts and ends: "read" (the bot), "install" (the packages), "pack" (the archive)
 */
/** [language, words] of each menu of `bot.menu(tree, { calls })`, or null when the bot has no such menu. */
export async function menuSentences(directory = ".") {
  const path = await import("node:path");
  const manifest = await readManifest(directory);
  const { out, output, timedOut } = await play(path.resolve(String(directory)), manifest, "menus");
  if (!out || out.error) {
    throw invalid([`${manifest.entree} could not be loaded: ${timedOut ? "it takes too long" : out?.error ? `${out.error.name}: ${out.error.message}` : output.trim().split("\n").at(-1) || "the process stopped"}`]);
  }
  return out.sentences ?? null;
}

export async function check(directory = ".", options = {}) {
  const { onStep } = options;
  const { manifest, bot, sdk } = await staged(onStep, "read", {}, () => load(directory), (found) => ({ manifest: found.manifest }));
  const files = await collect(directory, { ...options, sdk });
  const { archive, unpacked } = await staged(onStep, "pack", { files: files.length }, () => archiveOf(files), (packed) => ({ bytes: packed.archive.length }));
  return { manifest, bot, sdk, files: files.map((file) => file.name), bytes: archive.length, unpackedBytes: unpacked, archive };
}

// ---- A local run: the bot on this machine, no key, nothing sent ----------------------------------

const httpsLink = (l) => isObject(l) && typeof l.texte === "string" && Boolean(l.texte.trim()) && typeof l.bouton === "string"
  && l.bouton.length > 0 && l.bouton.length <= MAX_BUTTON && typeof l.url === "string" && /^https:\/\/\S+$/.test(l.url);

// What Technas draws for the bot: Reply.card, Reply.report.
const DRAWN = ["carte", "rapport"];

// The actions of an answer: at least `least`, at most `most`, among `kinds`. Returns the first defect, or null.
function actionDefect(actions, { least, most, kinds }) {
  if (!Array.isArray(actions) || actions.length < least || actions.length > most) return `\`actions\`: ${least} to ${most} actions`;
  let speaks = false;
  for (const [i, action] of actions.entries()) {
    if (!isObject(action) || !kinds.includes(action.type)) return `each action has a type among ${kinds.join(", ")}`;
    if ("audience" in action && (action.audience !== "prive" || action.type === "humain" || action.type === "groupe")) {
      return "`audience`: \"prive\" on an action sent to the person who wrote, in private (never on humain nor groupe); leave it out for the group";
    }
    if (action.type === "groupe") {
      if (action.ecriture !== "fermee" && action.ecriture !== "ouverte") return "groupe: { ecriture: \"fermee\" or \"ouverte\" }";
      // Closing or opening a group is an answer of its own: Technas says it in the group.
      speaks = true;
      continue;
    }
    if (action.type === "choix") {
      const options = action.options;
      // The last action, or the last before the group is opened again.
      const fine = actions.slice(i + 1).every((after) => isObject(after) && after.type === "groupe") && typeof action.texte === "string" && action.texte.trim() && action.texte.length <= MAX_CHOICES_TEXT
        && Array.isArray(options) && options.length >= 1 && options.length <= MAX_CHOICES
        && options.every((o) => isObject(o) && typeof o.id === "string" && CHOICE_RE.test(o.id) && typeof o.titre === "string"
          && o.titre.trim().length > 0 && o.titre.trim().length <= MAX_BUTTON)
        && new Set(options.map((o) => o.id)).size === options.length;
      if (!fine) return `choix: the LAST action, { texte, options: 1 to ${MAX_CHOICES} of { id in lowercase, titre of ${MAX_BUTTON} characters at most } }`;
      if ("silencieux" in action && action.silencieux !== true) return "choix: `silencieux` is true (in a group, a tap writes nothing there), or left out";
      speaks = true;
    } else if (action.type === "paiement") {
      if (typeof action.produit !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(action.produit)) return "paiement: { produit: the id of a product of bot.sell, donnees?, texte?, bouton?, url? }";
      speaks = true;
    } else if (action.type === "lien") {
      if (!httpsLink(action)) return `lien: { texte, bouton of ${MAX_BUTTON} characters at most, url in https }`;
    } else if (action.type === "media") {
      const defect = mediaDefect(action);
      if (defect) return defect;
      speaks = true;
    } else if (DRAWN.includes(action.type)) {
      if (["nom", "grand", "langue"].some((key) => typeof action[key] !== "string" || !action[key].trim())) return `${action.type}: { nom, grand, langue, … }, each a text that is not empty`;
      speaks = true;
    } else if (typeof action.texte !== "string" || !action.texte.trim() || action.texte.length > MAX_TEXT) {
      return `${action.type}: a \`texte\` that is not empty, ${MAX_TEXT} characters at most`;
    } else speaks = true;
  }
  if (actions.filter((action) => action.type === "lien").length > MAX_LINKS) return `${MAX_LINKS} links at most`;
  if (actions.filter((action) => action.type === "media" || DRAWN.includes(action.type)).length > MAX_MEDIA) return `${MAX_MEDIA} media actions at most (cards and reports included)`;
  return speaks || !least ? null : "at least one texte, media, humain or choix action: the person reads an answer";
}

// One file an answer sends: { type: "media", genre, url, legende?, nom? }. Returns its defect, or null.
function mediaDefect(action) {
  const shape = `media: { genre among ${SENT_KINDS.join(", ")}, url in https of ${MAX_MEDIA_URL} characters at most, legende of ${MAX_CAPTION} characters at most (not for audio nor sticker), nom for a document only }`;
  if (!SENT_KINDS.includes(action.genre)) return shape;
  if (typeof action.url !== "string" || !/^https:\/\/\S+$/.test(action.url) || action.url.length > MAX_MEDIA_URL) return shape;
  if ("legende" in action && (action.genre === MediaKind.AUDIO || action.genre === MediaKind.STICKER || typeof action.legende !== "string" || !action.legende.trim() || action.legende.length > MAX_CAPTION)) return shape;
  if ("nom" in action && (action.genre !== MediaKind.DOCUMENT || typeof action.nom !== "string" || !action.nom.trim() || action.nom.length > MAX_FILE_NAME)) return shape;
  return null;
}

// What an answer to a written message says for a group and for a message already posted (groups of Technas Chat, lot 2):
// `avis_prive` (the sentence left in the group), `poignee` (the handle kept on the first message), `modifier` (the
// messages replaced). Returns its defect, or null.
const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MAX_NOTICE = 200;
const MAX_UPDATES = 5;
function groupDefect(response) {
  if ("avis_prive" in response && (typeof response.avis_prive !== "string" || !response.avis_prive.trim() || response.avis_prive.length > MAX_NOTICE)) {
    return `\`avis_prive\` is the sentence left in the group, 1 to ${MAX_NOTICE} characters`;
  }
  if ("poignee" in response && (typeof response.poignee !== "string" || !HANDLE_RE.test(response.poignee))) {
    return "`poignee` is a lowercase letter or a digit, then lowercase letters, digits, _ or -, 40 characters at most";
  }
  if (!("modifier" in response)) return null;
  const shape = `\`modifier\` is 1 to ${MAX_UPDATES} of { poignee, actions: [one texte or one choix] }`;
  const asked = response.modifier;
  if (!Array.isArray(asked) || !asked.length || asked.length > MAX_UPDATES) return shape;
  for (const one of asked) {
    if (!isObject(one) || typeof one.poignee !== "string" || !HANDLE_RE.test(one.poignee) || Object.keys(one).some((key) => key !== "poignee" && key !== "actions")) return shape;
    if (!Array.isArray(one.actions) || one.actions.length !== 1 || (isObject(one.actions[0]) && "audience" in one.actions[0])) return shape;
    if (actionDefect(one.actions, { least: 1, most: 1, kinds: ["texte", "choix"] })) return shape;
  }
  return null;
}

// `citer`: the id of the message the first message of the answer quotes.
const quoteDefect = (response, allowed) => (!("citer" in response) ? null
  : !allowed ? "`citer` goes with the answer to a written message: there is no message to quote here"
    : typeof response.citer === "string" && response.citer.trim() && response.citer.length <= MAX_QUOTE ? null
      : `\`citer\` is the id of the message to quote, 1 to ${MAX_QUOTE} characters`);

// A key of plus_tard, retours and annuler: 1 to 64 characters among A-Z a-z 0-9 _ . : -
const KEY_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
// The keys of a list (plus_tard or retours): valid, and once each. Returns its defect, or null.
function keysDefect(asked, field) {
  const keys = asked.filter((one) => "cle" in one).map((one) => one.cle);
  if (keys.some((key) => typeof key !== "string" || !KEY_RE.test(key))) return `\`${field}\`: \`cle\` is 1 to ${LIMITS.key} characters among A-Z a-z 0-9 _ . : -`;
  return new Set(keys).size === keys.length ? null : `\`${field}\`: one \`cle\` once in the list`;
}

// `annuler`: what an answer cancels, { rappels: true or 1 to 20 keys, retours: true or 1 to 20 keys }. Returns its defect, or null.
function cancelDefect(response) {
  if (!("annuler" in response)) return null;
  const cancel = response.annuler;
  const shape = `\`annuler\` is { rappels: true or a list of 1 to ${LIMITS.cancelKeys} cle, retours: true or a list of 1 to ${LIMITS.cancelKeys} cle }, nothing else`;
  if (!isObject(cancel) || !Object.keys(cancel).length || Object.keys(cancel).some((key) => key !== "rappels" && key !== "retours")) return shape;
  for (const which of Object.values(cancel)) {
    if (which === true) continue;
    if (!Array.isArray(which) || !which.length || which.length > LIMITS.cancelKeys || which.some((key) => typeof key !== "string" || !KEY_RE.test(key))) return shape;
  }
  return null;
}

// `plus_tard`: the reminders an answer asks, 1 to 3 { dans_s, data, cle }. Returns its defect, or null.
function laterDefect(response) {
  if (!("plus_tard" in response)) return null;
  const asked = response.plus_tard;
  const shape = `\`plus_tard\` is a list of 1 to ${LIMITS.laterPerReply} { dans_s: ${LIMITS.laterMin} to ${LIMITS.laterMax}, data: JSON of ${LIMITS.laterDataBytes} bytes at most, `
    + "cle: optional }, nothing else";
  if (!Array.isArray(asked) || !asked.length || asked.length > LIMITS.laterPerReply) return shape;
  if (asked.some((one) => !isObject(one))) return shape;
  const keys = keysDefect(asked, "plus_tard");
  if (keys) return keys;
  for (const one of asked) {
    if (Object.keys(one).some((key) => !["dans_s", "data", "cle"].includes(key))) return shape;
    if (!Number.isInteger(one.dans_s) || one.dans_s < LIMITS.laterMin || one.dans_s > LIMITS.laterMax) return shape;
    if (Buffer.byteLength(JSON.stringify(one.data ?? null), "utf8") > LIMITS.laterDataBytes) return shape;
  }
  return null;
}

// `suivre`: the key of a reply whose last message is tracked (Reply.track). Returns its defect, or null.
function trackDefect(response) {
  if (!("suivre" in response)) return null;
  return typeof response.suivre === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(response.suivre) ? null
    : `\`suivre\` is a key of 1 to ${LIMITS.key} characters among A-Z a-z 0-9 _ . : -`;
}

function callbackDefect(response, offered) {
  if (!("retours" in response)) return null;
  const asked = response.retours;
  const shape = `\`retours\` is a list of 1 to ${LIMITS.callbackPerReply} { id: one of the callbacks of the event, expire_s: ${LIMITS.callbackMin} to `
    + `${LIMITS.callbackMax}, data: JSON of ${LIMITS.callbackDataBytes} bytes at most, cle: optional, signe: true or false }, nothing else`;
  if (!Array.isArray(asked) || !asked.length || asked.length > LIMITS.callbackPerReply) return shape;
  if (asked.some((one) => !isObject(one))) return shape;
  const keys = keysDefect(asked, "retours");
  if (keys) return keys;
  const seen = new Set();
  for (const one of asked) {
    if (Object.keys(one).some((key) => !["id", "expire_s", "data", "cle", "signe"].includes(key))) return shape;
    if ("signe" in one && typeof one.signe !== "boolean") return shape;
    if (!Number.isInteger(one.expire_s) || one.expire_s < LIMITS.callbackMin || one.expire_s > LIMITS.callbackMax) return shape;
    if (typeof one.id !== "string" || seen.has(one.id) || (offered && !offered.includes(one.id))) {
      return "`retours`: `id` is one of the callbacks of THIS event, once each";
    }
    seen.add(one.id);
    if (Buffer.byteLength(JSON.stringify(one.data ?? null), "utf8") > LIMITS.callbackDataBytes) return shape;
  }
  return null;
}

/**
 * What Technas would refuse in this answer, as sentences. Empty: the answer is fine. `offered`: the ids of the
 * return addresses the event carried (`callbacks`), when it carried some.
 */
// `montrer`: the image a call turn shows ({ url, secondes? }), the canvas Technas draws ({ canevas, secondes? }), never
// both, or false to take it away. The canvas is checked in full by Technas; here, its shape.
const CANVAS_ITEMS = ["texte", "boite", "cercle", "image", "horloge", "barre"];
function showDefect(shown) {
  if (shown === false) return null;
  const drawn = isObject(shown) && "canevas" in shown;
  const canvas = drawn && isObject(shown.canevas) && Object.keys(shown.canevas).every((key) => ["largeur", "hauteur", "fond", "elements"].includes(key))
    && Number.isInteger(shown.canevas.largeur) && Number.isInteger(shown.canevas.hauteur) && typeof shown.canevas.fond === "string"
    && Array.isArray(shown.canevas.elements) && shown.canevas.elements.every((item) => isObject(item) && CANVAS_ITEMS.includes(item.type));
  const image = isObject(shown) && typeof shown.url === "string" && /^https:\/\/\S+$/.test(shown.url) && shown.url.length <= LIMITS.showUrlLength;
  const fine = isObject(shown) && Object.keys(shown).every((key) => key === (drawn ? "canevas" : "url") || key === "secondes") && (drawn ? canvas : image)
    && (!("secondes" in shown) || (Number.isInteger(shown.secondes) && shown.secondes >= LIMITS.showSecondsMin && shown.secondes <= LIMITS.showSecondsMax));
  return fine ? null : `\`montrer\` is { url: "https://…", secondes?: ${LIMITS.showSecondsMin} to ${LIMITS.showSecondsMax} } to show an image in the call, `
    + "{ canevas: { largeur, hauteur, fond, elements }, secondes? } to show a canvas (never url and canevas together), or false to take it away";
}

export function responseDefects(eventType, response, offered = null) {
  if (!isObject(response)) return ["the answer is an object"];
  if (Buffer.byteLength(JSON.stringify(response) ?? "", "utf8") > MAX_RESPONSE_BYTES) return ["the answer weighs more than 64 KB"];
  if (eventType === WEB_EVENT) {
    const extra = Object.keys(response).find((key) => key !== "status" && key !== "json");
    if (extra) return [`a web app answers { status, json } and nothing else: \`${extra}\` is not sent${extra === "etat" ? " (a request has no conversation to remember)" : ""}`];
    if (!Number.isInteger(response.status) || response.status < 200 || response.status > 599 || response.status === 204 || response.status === 304) {
      return ["`status` is a whole number from 200 to 599, except 204 and 304: an answer always carries JSON"];
    }
    return "json" in response && response.json !== undefined ? [] : ["`json` is required: what the visitor receives (null is allowed)"];
  }
  // What the bot keeps of the person: an object, or null to forget it. Sent only when the handler changed it.
  if ("profil" in response && response.profil !== null && (!isObject(response.profil) || Array.isArray(response.profil)
    || Buffer.byteLength(JSON.stringify(response.profil), "utf8") > MAX_PROFILE_BYTES)) {
    return [`\`profil\` is an object of ${MAX_PROFILE_BYTES} bytes at most as JSON, or null (what the bot keeps of the person)`];
  }
  if (eventType === "connector.tool" || (!EVENTS.includes(eventType) && !LIMIT_EVENTS.includes(eventType) && !SALE_EVENTS.includes(eventType))) {
    if (typeof response.contenu !== "string" && (response.contenu === null || typeof response.contenu !== "object")) {
      return ["`contenu` is a text, an object or a list: what the AI reads"];
    }
    const links = response.liens ?? [];
    return Array.isArray(links) && links.length <= MAX_LINKS && links.every(httpsLink) ? []
      : [`\`liens\`: ${MAX_LINKS} at most, each { texte, bouton of ${MAX_BUTTON} characters at most, url in https }`];
  }
  if (response.etat != null && (!isObject(response.etat) || Buffer.byteLength(JSON.stringify(response.etat), "utf8") > MAX_STATE_BYTES)) {
    return [`\`etat\` is an object of ${MAX_STATE_BYTES} bytes at most as JSON (the memory of the conversation)`];
  }
  const one = (defect) => (defect ? [defect] : []);
  // A scheduled task answers nobody: nothing, or the messages to send, one per person.
  if (eventType === SCHEDULE_EVENT) {
    const extra = Object.keys(response).find((key) => key !== "envois");
    if (extra) return [`a scheduled task answers {} or { envois } and nothing else: \`${extra}\` is not sent (nobody wrote: no memory, no profile, nothing to answer)`];
    if (!("envois" in response)) return [];
    const sends = response.envois;
    if (!Array.isArray(sends) || sends.length > LIMITS.sendsPerRun) return [`\`envois\` is a list of ${LIMITS.sendsPerRun} messages at most, each { a, actions }`];
    for (const [i, send] of sends.entries()) {
      if (!isObject(send) || typeof send.a !== "string" || !/^[0-9]{6,15}$/.test(send.a) || Object.keys(send).some((key) => key !== "a" && key !== "actions")) {
        return [`\`envois[${i}]\` is { a, actions }: \`a\` is the number, digits only with the country code (6 to 15 digits)`];
      }
      const defect = actionDefect(send.actions, { least: 1, most: MAX_ACTIONS, kinds: ["texte", "lien", "media", ...DRAWN, "choix"] });
      if (defect) return [`\`envois[${i}]\`: ${defect}`];
    }
    return new Set(sends.map((send) => send.a)).size === sends.length ? [] : ["`envois`: one message per person in one run"];
  }
  // A status answers nothing: the memory, or nothing at all.
  if (eventType === STATUS_EVENT) {
    const extra = Object.keys(response).find((key) => key !== "etat" && key !== "profil");
    return extra ? [`a status answers {} or { etat } (and profil when the profile changed) and nothing else: \`${extra}\` is not sent (nothing goes to the person)`] : [];
  }
  if (eventType === ACCOUNT_CHANGED_EVENT) {
    const extra = Object.keys(response).find((key) => key !== "etat" && key !== "profil");
    return extra ? [`a change of account answers {} or { etat, profil } and nothing else: \`${extra}\` is not sent (Technas already told the person)`] : [];
  }
  if (eventType === CHANNEL_CONNECTED_EVENT) {
    const extra = Object.keys(response).find((key) => key !== "etat");
    return extra ? [`an account just connected answers {} or { etat } and nothing else: \`${extra}\` is not sent (nobody wrote)`] : [];
  }
  if (MESSAGE_EVENTS.includes(eventType)) {
    // A tap that only replaces a message (`modifier`) posts nothing new: no action at all.
    const replaces = Array.isArray(response.modifier) && response.modifier.length > 0;
    return one(actionDefect(response.actions, { least: replaces ? 0 : 1, most: MAX_ACTIONS, kinds: ["texte", "lien", "media", ...DRAWN, "humain", "choix", "paiement", "groupe"] }) ?? groupDefect(response) ?? quoteDefect(response, true)
      ?? trackDefect(response) ?? cancelDefect(response) ?? laterDefect(response) ?? callbackDefect(response, offered));
  }
  // A reminder, or a return address called back, answers as a message does, and may send nothing: empty actions, or none.
  // Played during the call (channel "call"), it may also say a sentence (`dire`, `fin`): the actions leave by message.
  // An alert (the envelope, a limit nearly reached) sends nothing to anybody.
  if (eventType === "envelope.threshold") return [];
  if (eventType === LIMIT_NEAR_EVENT) return response.passer === true ? [] : ["a limit nearly reached answers { passer: true }: nothing goes to the person"];
  // A limit reached answers as a reminder does: what is written to the person, or nothing.
  if (eventType === DUE_EVENT || eventType === CALLBACK_EVENT || eventType === LIMIT_EVENT || SALE_EVENTS.includes(eventType)) {
    if ("montrer" in response) {
      const defect = eventType === DUE_EVENT || eventType === CALLBACK_EVENT ? showDefect(response.montrer) : "`montrer` shows an image in a call: it does not go there";
      if (defect) return [defect];
    }
    if ("dire" in response || "fin" in response) {
      if (typeof response.dire !== "string" || !response.dire.trim() || response.dire.length > MAX_SAY) {
        return [`\`dire\` is what the voice says during the call, 1 to ${MAX_SAY} characters`];
      }
      if ("fin" in response && !["raccrocher", "humain"].includes(response.fin)) return ["`fin` is \"raccrocher\" or \"humain\""];
    }
    return one(actionDefect(response.actions ?? [], { least: 0, most: MAX_ACTIONS, kinds: ["texte", "lien", "media", ...DRAWN, "humain", "choix", "paiement"] })
      ?? quoteDefect(response, true) ?? trackDefect(response) ?? cancelDefect(response) ?? laterDefect(response) ?? callbackDefect(response, offered));
  }
  if (eventType.startsWith("call.") || eventType === "ai.tool_call") {
    const defect = quoteDefect(response, false);
    if (defect) return [defect];
  }
  if (eventType.startsWith("call.") && eventType !== "call.end" && "montrer" in response) {
    const defect = showDefect(response.montrer);
    if (defect) return [defect];
  }
  if (eventType.startsWith("call.") && "flux" in response && (eventType === "call.end" || response.flux !== "fermer")) {
    return [eventType === "call.end" ? "`flux` does not go in the answer of call.end: the call is over, and its live stream with it"
      : "`flux` is \"fermer\", which ends the live stream of the call (stream.close()), or left out"];
  }
  const during = { least: 0, most: MAX_CALL_ACTIONS, kinds: ["texte", "lien", "media"] };
  if (eventType === "call.start" || eventType === "call.speech" || eventType === "call.keys") {
    const start = eventType === "call.start";
    const [least, most] = start ? [MIN_GREETING, MAX_GREETING] : [1, MAX_SAY];
    if ("jouer" in response) {
      const plays = response.jouer;
      if (!Array.isArray(plays) || plays.length < 1 || plays.length > 3
        || !plays.every((play) => isObject(play) && typeof play.url === "string" && /^https:\/\/\S+$/.test(play.url)
          && play.url.length <= 2048 && (!("apres" in play) || (typeof play.apres === "string" && play.apres.trim() && play.apres.length <= MAX_SAY)))) {
        return ["`jouer` is 1 to 3 files played as they are: { url: \"https://…\", apres?: \"…\" }"];
      }
    }
    if (["silence", "sans_ligne", "sans_sons"].some((key) => key in response && response[key] !== true)) return ["`silence`, `sans_ligne` and `sans_sons` are true, or left out"];
    if (response.silence === true) {
      if (start) return ["a call starts with a greeting, not `silence`"];
      if (response.dire !== "" || "jouer" in response || "fin" in response || "direct" in response) return ["`silence` says nothing: `dire` is \"\", without `jouer`, `fin` nor `direct`"];
    }
    if ("attente_s" in response && !(response.silence === true && Number.isInteger(response.attente_s) && response.attente_s >= 1 && response.attente_s <= LIMITS.wait)) {
      return [`\`attente_s\` goes with \`silence\`: a whole number of seconds, 1 to ${LIMITS.wait}`];
    }
    if (!start && ("sans_ligne" in response || "sans_sons" in response)) return ["`sans_ligne` and `sans_sons` are chosen in call.start, for the whole call"];
    const onlyFiles = response.silence === true || (Array.isArray(response.jouer) && response.dire === "");
    if (!onlyFiles && (typeof response.dire !== "string" || response.dire.trim().length < least || response.dire.length > most)) {
      return [`\`dire\` is what the voice says, ${least} to ${most} characters: a call is never silent`];
    }
    if (start) return "fin" in response || "actions" in response ? ["call.start answers `dire` only (and `jouer`): `fin` and `actions` belong to call.speech"] : [];
    if ("fin" in response && !["raccrocher", "humain"].includes(response.fin)) return ["`fin` is \"raccrocher\" or \"humain\""];
    return "actions" in response ? one(actionDefect(response.actions, during)) : [];
  }
  // An image of the camera, the camera turned off or back on, the microphone muted or opened again, the assistant cut
  // off, a change of the live stream: nothing to say most of the time, else a sentence, then maybe the end.
  if (eventType === "call.video" || eventType === "call.camera" || eventType === "call.microphone" || eventType === "call.interrupted" || eventType === "call.stream_state") {
    const extra = Object.keys(response).find((key) => !["dire", "fin", "etat", "profil", "montrer", "flux"].includes(key));
    if (extra) return [`${eventType} answers {} or { dire, fin, montrer }: \`${extra}\` does not go there`];
    if (!("dire" in response)) return "fin" in response ? ["`fin` goes with `dire`: the voice says a sentence, then hangs up"] : [];
    if (typeof response.dire !== "string" || !response.dire.trim() || response.dire.length > MAX_SAY) return [`\`dire\` is what the voice says, 1 to ${MAX_SAY} characters`];
    return "fin" in response && response.fin !== "raccrocher" ? [`\`fin\` is "raccrocher" after ${eventType}: no hand-off there`] : [];
  }
  if (eventType === "call.end") return "actions" in response ? one(actionDefect(response.actions, during)) : [];
  if (eventType === "ai.tool_call") {
    if (response.decision === "permettre") return [];
    if (response.decision === "refuser") {
      return typeof response.raison === "string" && response.raison.trim() && response.raison.length <= MAX_DENY ? []
        : [`\`raison\` is what the AI is told, 1 to ${MAX_DENY} characters`];
    }
    if (response.decision === "modifier") return isObject(response.arguments) ? [] : ["`arguments` is an object: what the tool is called with"];
    return ["`decision` is \"permettre\", \"refuser\" or \"modifier\""];
  }
  // ai.before_reply, ai.after_reply, ai.unknown: the bot answers, or lets Technas go on.
  if (response.passer === true) return "actions" in response ? ["`passer` and `actions` do not go together: answer, or let Technas go on"] : [];
  if (!("actions" in response)) return ["answer with `actions`, or with `passer: true` to let Technas go on"];
  return one(actionDefect(response.actions, { least: 1, most: MAX_ACTIONS, kinds: ["texte", "lien", "media", "humain"] }) ?? quoteDefect(response, true));
}

/**
 * Plays the bot of this folder once ON THIS MACHINE, with this event: no key, no deploy, nothing sent
 * to anyone. The code runs in its runtime with the packages of this machine. For every event but a
 * tool of the bot, the memory of the conversation (`ctx.state`) is kept between two runs in
 * `.technas/state.json`, per sender, unless the event carries its own `state`: a call and a written
 * message of the same number share it. A code that crashes does not throw: read `ok`.
 *
 * @param {string} directory
 * @param {Record<string, unknown>} event see `messageEvent`, `toolEvent`, `callSpeechEvent`, `beforeReplyEvent`…
 * @param {{ secrets?: Record<string, string>, remember?: boolean, key?: string, settings?: Record<string, string | number | boolean>,
 *   profile?: Record<string, unknown> }} [options]
 *   key: the Technas secret `ctx.technas` connects with, for a bot built with { sdk: true } (a tps_test_ secret is the wise choice);
 *   settings: what `ctx.settings` holds for this run, over the defaults of the bot (`technas run --setting images=couleur`);
 *   profile: what `ctx.profile` holds for this run (empty when left out); a changed one comes back in `response.profil`
 */
export async function run(directory, event, { secrets = {}, remember = true, key, loaded, settings, profile } = {}) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  if (!isObject(event) || typeof event.type !== "string") {
    throw new TechnasError("invalid_request", "event is an object with a `type`: build it with messageEvent(\"42\"), toolEvent(\"etat_commande\", { numero: \"42\" }), "
      + "callSpeechEvent(\"Bonjour\"), beforeReplyEvent(\"horaires\")…");
  }
  const { manifest, sdk } = loaded ?? await load(directory);
  if (sdk && key && !("TECHNAS_SECRET" in secrets)) secrets = { ...secrets, TECHNAS_SECRET: key };
  // Every event but a tool of the bot carries the person and the memory of the conversation.
  const isWeb = event.type === WEB_EVENT;
  if (isWeb !== (Array.isArray(manifest.evenements) && manifest.evenements.includes(WEB_EVENT))) {
    throw new TechnasError("invalid_request", isWeb ? "this folder holds a bot, not a web app: play it with a message, e.g. messageEvent(\"42\") (technas run . --message \"42\")"
      : "this folder holds a web app, not a bot: play a request, e.g. webEvent(\"GET\", \"/api/tarifs\") (technas run . --get /api/tarifs, or technas run . --web)");
  }
  // A scheduled task has nobody behind it: no person, no memory, no profile.
  const isSchedule = event.type === SCHEDULE_EVENT;
  const isMessage = !isWeb && !isSchedule && event.type !== "connector.tool" && EVENTS.includes(event.type);
  const memory = path.join(String(directory), LOCAL_DIRECTORY, "state.json");
  let kept = {};
  try {
    kept = JSON.parse(fs.readFileSync(memory, "utf8"));
  } catch { /* no memory yet */ }
  if (!isObject(kept)) kept = {};
  const sender = String(event.from ?? "22890000000");
  // As the hosted bot receives it. The country is read from the number by Technas only: null here.
  const common = { from: sender, country: event.country ?? null, language: manifest.langue ?? null,
    timezone: manifest.fuseau ?? "UTC", now: Math.floor(Date.now() / 1000),
    state: isObject(event.state) ? event.state : remember && isObject(kept[sender]) ? kept[sender] : {} };
  // As Technas does: a file reaches only a bot that reads files (bot.onMedia, or { media: true }), and never above 16 MB.
  // As Technas does: a status reaches only a bot that asked for it (bot.onStatus), for a reply sent with .track(key).
  if (event.type === STATUS_EVENT && !(manifest.evenements ?? []).includes(STATUS_EVENT)) {
    throw new TechnasError("invalid_request", "this bot does not receive whatsapp.status: add bot.onStatus((status, ctx) => …) (node) or @bot.on_status "
      + "(python), then .track(key) on the replies to follow");
  }
  if (event.type === ACCOUNT_CHANGED_EVENT && !(manifest.evenements ?? []).includes(ACCOUNT_CHANGED_EVENT)) {
    throw new TechnasError("invalid_request", "this bot does not receive account.changed: add bot.onAccountChange((change, ctx) => …) (node) or @bot.on_account_change (python)");
  }
  if (event.type === CHANNEL_CONNECTED_EVENT && !(manifest.evenements ?? []).includes(CHANNEL_CONNECTED_EVENT)) {
    throw new TechnasError("invalid_request", "this bot does not receive channel.connected: add bot.onChannelConnected((connected, ctx) => …) (node) or "
      + "@bot.on_channel_connected (python)");
  }
  // As Technas does: a message of Instagram or Messenger reaches only a bot that declares the channel.
  if (MESSAGE_EVENTS.indexOf(event.type) > 0 && !(manifest.evenements ?? []).includes(event.type)) {
    const channel = event.type.slice(0, -".message".length);
    const name = channel.toUpperCase();
    throw new TechnasError("invalid_request", `this bot does not receive ${event.type}: add Channel.${name} to new Bot(name, { channels: [...] }) (node) `
      + `or Channel.${name} to Bot(…, channels=[…]) (python)`);
  }
  const sent = isObject(event.media) ? event.media : null;
  if (sent !== null && MESSAGE_EVENTS.includes(event.type) && manifest.medias !== true) {
    throw new TechnasError("invalid_request", "this bot does not receive files: add bot.onMedia((message, ctx) => …), or build it with "
      + "new Bot(name, { media: true }) to read message.media in bot.onMessage");
  }
  const received = sent !== null && manifest.medias === true;
  const tooLarge = received && Number(sent.size) > LIMITS.mediaBytes;
  const refused = tooLarge ? MediaRefused.TOO_LARGE : manifest.medias === true && typeof event.media_refused === "string" ? event.media_refused : null;
  if (!isWeb && profile !== undefined && profile !== null && (!isObject(profile) || Array.isArray(profile))) {
    throw new TechnasError("invalid_request", "profile is an object, e.g. { niveau: \"B1\" } ({} starts over)");
  }
  const played = isWeb ? webPlayed(event, manifest) : isSchedule ? schedulePlayed(event, manifest) : !isMessage ? { ...event }
    : MESSAGE_EVENTS.includes(event.type) ? { type: event.type, channel: event.type.split(".")[0], id: event.id ?? LOCAL_MESSAGE_ID, text: String(event.text ?? ""),
      choice: event.choice ?? null, name: event.name ?? "Test", media: received && !tooLarge ? sent : null, media_refused: refused,
      reply_to: isObject(event.reply_to) && typeof event.reply_to.id === "string" ? { id: event.reply_to.id } : null,
      location: isObject(event.location) ? { latitude: Number(event.location.latitude), longitude: Number(event.location.longitude) } : null, ...(isObject(event.proofs) ? { proofs: event.proofs } : {}), ...common }
      // What Technas fills in when a field is left out of a try.
      : { ...EVENT_DEFAULTS[event.type], ...event, ...common };
  // As Technas sends them with EVERY event: each setting the bot declares, its default unless `settings` says otherwise.
  if (!isWeb) played.settings = localSettings(manifest, settings);
  // As Technas sends it with every event that has a person: what the bot keeps of them (`ctx.profile`). A request has none.
  if (!isWeb && !isSchedule) played.profile = JSON.parse(JSON.stringify(profile ?? {}));
  if (played.type === STATUS_EVENT) {
    played.at = played.at || played.now;
    played.sent_at = played.sent_at || played.at;
    if (played.status === "failed" && played.error == null) played.error = { code: 131047, title: "Re-engagement message" };
  }
  if ([...MESSAGE_EVENTS, DUE_EVENT, CALLBACK_EVENT, STATUS_EVENT].includes(played.type) && !("reply_window_until" in played)) {
    // As Technas tells it: until when a free reply can still go (24 hours less 15 minutes), null once closed.
    const remains = played.type === DUE_EVENT || played.type === CALLBACK_EVENT ? played.reply_window_s ?? 85500 : 85500;
    played.reply_window_until = Number.isInteger(remains) && remains > 0 ? played.now + remains : null;
  }
  if (played.type === CALLBACK_EVENT) {
    played.expires = played.expires || played.now;
    if (!played.expired && played.received == null) played.received = played.now;
  }
  // As Technas prepares them for a bot with bot.onCallback: two return addresses, here on example.com.
  if (!isWeb && (manifest.evenements ?? []).includes(CALLBACK_EVENT)
    && [...MESSAGE_EVENTS, "call.start", "call.speech", "call.keys", DUE_EVENT, CALLBACK_EVENT].includes(played.type)
    && !("callbacks" in played)) {
    played.callbacks = localCallbacks();
  }
  // As Technas offers it when a call is answered, to a bot with bot.callStream: here an address that nothing serves.
  if (played.type === "call.start") {
    if (isObject(manifest.flux)) {
      if (!("stream" in played)) played.stream = localStream(manifest.flux);
    } else if ("stream" in played) {
      throw new TechnasError("invalid_request", "this bot declares no stream: add bot.callStream({ audio: true }) (node) or bot.call_stream(audio=True) (python), "
        + "or leave `stream` out of the event");
    }
  }
  // A local trial moves no money: the Stars are open here, whatever the switch of the bot says.
  if (isObject(manifest.ventes) && MESSAGE_EVENTS.includes(played.type)) played.sales = isObject(event.sales) ? event.sales : { stars: "open" };
  const timeout = manifest.delai_s ?? 3;
  const { out, output, timedOut } = await play(directory, manifest, "run", { event: played, secrets, function: manifest.nom, timeout,
    database: path.resolve(String(directory), LOCAL_DIRECTORY, "db.json") });
  const hide = Object.values(secrets).filter((value) => typeof value === "string" && value.length >= 4).sort((a, b) => b.length - a.length);
  let logs = hide.reduce((text, value) => text.split(value).join("***"), output);
  // `calls` is for the command only ("ia" when our AI leads the calls of this bot): never listed, never written as JSON.
  const result = (outcome, response = null, ms = null) => Object.defineProperty({ ok: outcome === "ok", outcome, version: null, ms, response, logs,
    state: isMessage ? played.state : null }, "calls", { value: isObject(manifest.appels) ? manifest.appels.mode ?? null : null });
  if (timedOut) return result("timeout");
  if (!out || out.error) {
    if (!out) logs += `${logs && !logs.endsWith("\n") ? "\n" : ""}the code stopped the process before answering\n`;
    return result("crash");
  }
  const defects = responseDefects(event.type, out.response, Array.isArray(played.callbacks) ? played.callbacks.map((offer) => offer.id) : null);
  if (defects.length) {
    logs += `${logs && !logs.endsWith("\n") ? "\n" : ""}invalid response: ${defects.join("; ")}\n`;
    return result("invalid_response", out.response, out.ms);
  }
  if (out.ms > timeout * 1000) return result("timeout", out.response, out.ms);
  // A request answered in less than a millisecond is shown as 1 ms, never as 0.
  const answer = result("ok", out.response, isWeb ? Math.max(1, out.ms) : out.ms);
  if (isMessage && "etat" in out.response) {
    answer.state = out.response.etat ?? {};
    if (remember) {
      if (Object.keys(answer.state).length) kept[sender] = answer.state;
      else delete kept[sender];
      fs.mkdirSync(path.dirname(memory), { recursive: true });
      const ignore = path.join(path.dirname(memory), ".gitignore");
      if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, "*\n");
      fs.writeFileSync(memory, `${JSON.stringify(kept, null, 2)}\n`);
    }
  }
  return answer;
}

// A run of a scheduled task as the hosted bot receives it: its time is now unless the event says otherwise, its
// time zone and its cron are those of the task. Left without a name, the only task of the bot is played.
function schedulePlayed(event, manifest) {
  if (!(manifest.evenements ?? []).includes(SCHEDULE_EVENT)) {
    throw new TechnasError("invalid_request", "this bot does not receive schedule.run: add bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: \"morning\" }, (run, ctx) => { … }) "
      + "(node) or @bot.on_schedule(…) (python)");
  }
  const tasks = (Array.isArray(manifest.planifiees) ? manifest.planifiees : []).filter(isObject);
  const names = tasks.map((task) => task.nom);
  if ((event.schedule === null || event.schedule === undefined) && tasks.length > 1) {
    throw new TechnasError("invalid_request", `this bot has ${tasks.length} scheduled tasks, ${names.join(", ")}: name one (technas run . --schedule ${names[0]})`);
  }
  const name = event.schedule ?? names[0];
  const task = tasks.find((one) => one.nom === name);
  if (!task) throw new TechnasError("invalid_request", `this bot has no scheduled task ${JSON.stringify(name)}: its tasks are ${names.join(", ") || "none"}`);
  const now = Math.floor(Date.now() / 1000);
  const played = { ...EVENT_DEFAULTS[SCHEDULE_EVENT], language: manifest.langue ?? null, timezone: manifest.fuseau ?? "UTC", now, ...event, schedule: name };
  played.scheduled = played.scheduled || played.now;
  played.cron = played.cron || (task.cron ?? "");
  played.timezone = task.fuseau || played.timezone;
  played.run = played.run || `${name}-${played.scheduled}`;
  return played;
}

// A request as the hosted app receives it: what a try leaves out is filled in, as Technas does.
function webPlayed(event, manifest) {
  const headers = isObject(event.headers) ? event.headers : {};
  return { type: WEB_EVENT, id: typeof event.id === "string" && event.id ? event.id : "local", method: String(event.method ?? "GET").toUpperCase(),
    path: String(event.path ?? "/"), query: isObject(event.query) ? Object.fromEntries(Object.entries(event.query).map(([name, value]) => [name, String(value)])) : {},
    headers: Object.fromEntries(WEB_HEADERS.filter((name) => typeof headers[name] === "string").map((name) => [name, headers[name]])),
    body: event.body ?? null, visitor: typeof event.visitor === "string" && event.visitor ? event.visitor : "v_local",
    origin: typeof event.origin === "string" ? event.origin : null, language: manifest.langue ?? null, timezone: manifest.fuseau ?? "UTC",
    now: Math.floor(Date.now() / 1000) };
}

/**
 * A `web.request` event to give to `invoke` or `run`: a visitor asks this path of a web app. The query may
 * follow the path ("/api/tarifs?jour=2026-12-20") or be given as `query`. Throws TechnasError `invalid_request`
 * for a method or a path that cannot be sent.
 *
 * @param {string} method GET, POST, PUT, PATCH or DELETE
 * @param {string} path e.g. "/api/tarifs"
 * @param {{ query?: Record<string, string>, body?: unknown, headers?: Record<string, string>, origin?: string }} [options]
 *   body: what the request carries as JSON, an object or a list (POST, PUT and PATCH only)
 */
export function webEvent(method, path, { query, body, headers, origin } = {}) {
  const verb = typeof method === "string" ? method.toUpperCase() : "";
  if (!WEB_METHODS.includes(verb)) throw new TechnasError("invalid_request", `the method of a request is one of ${WEB_METHODS.join(", ")}`);
  if (typeof path !== "string" || !path.startsWith("/") || /[\s#]/.test(path) || path.length > 2000) {
    throw new TechnasError("invalid_request", "the path of a request starts with \"/\", e.g. /api/tarifs (a query may follow: \"/api/tarifs?jour=2026-12-20\")");
  }
  const at = path.indexOf("?");
  const found = {};
  // One value per key: the last one, as Technas reads it.
  for (const [name, value] of new URLSearchParams(at < 0 ? "" : path.slice(at + 1))) found[name] = value;
  if (query != null && (!isObject(query) || Object.values(query).some((value) => typeof value !== "string"))) {
    throw new TechnasError("invalid_request", "query is an object of texts, e.g. { jour: \"2026-12-20\" }");
  }
  if (body != null && !BODY_METHODS.includes(verb)) throw new TechnasError("invalid_request", `a ${verb} request carries no body: only ${BODY_METHODS.join(", ")} do`);
  if (body != null && typeof body !== "object") throw new TechnasError("invalid_request", "body is what the request carries as JSON: an object or a list");
  if (body != null && Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_REQUEST_BYTES) {
    throw new TechnasError("invalid_request", `the body weighs more than ${MAX_REQUEST_BYTES / 1024} KB: Technas refuses it (413) before the code`);
  }
  if (origin != null && (typeof origin !== "string" || !ORIGIN_RE.test(origin))) {
    throw new TechnasError("invalid_request", "origin is the address of a site, e.g. https://example.com: what a browser sends when a page of that site calls the app");
  }
  return { type: WEB_EVENT, method: verb, path: at < 0 ? path : path.slice(0, at), query: { ...found, ...(query ?? {}) }, headers: { ...(headers ?? {}) },
    body: body ?? null, ...(origin == null ? {} : { origin }) };
}

/**
 * A `whatsapp.message` event to give to `invoke` or `run`, as your code receives it from a real person.
 * `media`: the file the person sends (see `mediaFromFile` for `run`, `mediaFromUrl` for `invoke`);
 * `replyTo`: the id of the message the person answers; `location`: the place the person shares.
 * `choiceTyped`: with `choice`, what the person wrote when Technas read it as that pick (`text` is then the title).
 * `channel`: `Channel.INSTAGRAM`, `Channel.MESSENGER`, `Channel.TELEGRAM` or `Channel.TECHNAS_CHAT` for a bot that declares it (`new Bot(name, { channels: [...] })`).
 * `receiver`: on Instagram and Messenger, the account the person wrote to (a `Receiver`).
 */
export function messageEvent(text, { from = "22890000000", name = "Test", choice, state, id, media, replyTo, location, choiceTyped, channel = "whatsapp", receiver } = {}) {
  if (!MESSAGE_EVENTS.includes(`${channel}.message`)) {
    throw new TechnasError("invalid_request", `channel is one of ${MESSAGE_EVENTS.map((event) => event.split(".")[0]).join(", ")}`);
  }
  // As Technas names a person who has no phone number there.
  if (channel !== "whatsapp" && from === "22890000000") from = testPerson(channel);
  if (media != null && !(media instanceof Media) && !isObject(media)) {
    throw new TechnasError("invalid_request", "media is a file: build it with await mediaFromFile(\"./photo.jpg\") for `run`, or mediaFromUrl(\"https://…\") for `invoke`");
  }
  if (replyTo != null && (typeof replyTo !== "string" || !replyTo.trim() || replyTo.length > MAX_QUOTE)) {
    throw new TechnasError("invalid_request", `replyTo is the id of the message the person answers, 1 to ${MAX_QUOTE} characters`);
  }
  const degrees = (value, most) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= most;
  if (location != null && !(isObject(location) && degrees(location.latitude, 90) && degrees(location.longitude, 180))) {
    throw new TechnasError("invalid_request", "location is a place: { latitude: 6.13, longitude: 1.22 } (latitude from -90 to 90, longitude from -180 to 180)");
  }
  if (receiver != null && !(receiver instanceof Receiver && (channel === "instagram" || channel === "messenger"))) {
    throw new TechnasError("invalid_request", "receiver is a Receiver, on Instagram or Messenger: { receiver: new Receiver(\"17841400000000001\", { reference: \"pro-42\" }) }");
  }
  return { type: `${channel}.message`, text, from, name, ...(receiver == null ? {} : { receiver: receiver.toWire() }), ...(choice == null ? {} : { choice }),
    ...(choice == null || !choiceTyped ? {} : { choice_typed: choiceTyped }), ...(state == null ? {} : { state }),
    ...(id == null ? {} : { id }), ...(media == null ? {} : { media: media instanceof Media ? media.toWire() : media }),
    ...(replyTo == null ? {} : { reply_to: { id: replyTo } }),
    ...(location == null ? {} : { location: { latitude: location.latitude, longitude: location.longitude } }) };
}

/**
 * A file of this machine, as the `media` of a message played with `run`: its kind and its type are read
 * from the end of its name, its link is the file itself (`media.download()` reads it). Throws TechnasError
 * `invalid_request` when there is no file at this path.
 *
 * @param {string} path e.g. "./photo.jpg"
 */
export async function mediaFromFile(path) {
  try {
    return (await Media.fromFile(path)).toWire();
  } catch (error) {
    throw new TechnasError("invalid_request", error.message);
  }
}

/**
 * A file at an https address, as the `media` of a message given to `invoke`: the hosted bot downloads
 * it from there. Its kind and its type are read from the end of the address.
 *
 * @param {string} url e.g. "https://example.com/photo.jpg"
 */
export function mediaFromUrl(url) {
  let parsed = null;
  try {
    parsed = typeof url === "string" && url.startsWith("https://") && !/\s/.test(url) ? new URL(url) : null;
  } catch { /* said below */ }
  if (!parsed || url.length > MAX_MEDIA_URL) {
    throw new TechnasError("invalid_request", `the address of a file starts with https:// (${MAX_MEDIA_URL} characters at most), e.g. https://example.com/photo.jpg`);
  }
  let name = null;
  try {
    name = decodeURIComponent(parsed.pathname.split("/").pop() ?? "") || null;
  } catch { /* a name that cannot be read: none */ }
  // The same reading of the name as for a file of this machine; the weight is not known before the download.
  const { kind, mime } = Media.typeOf(name);
  return { kind, mime, size: 0, name, url, expires: Math.floor(Date.now() / 1000) + LIMITS.mediaLinkMinutes * 60 };
}

/** A `connector.tool` event to give to `invoke`: the AI calling one of the bot's tools with these arguments. */
export function toolEvent(tool, args = {}, { from = "22890000000" } = {}) {
  return { type: "connector.tool", outil: tool, arguments: args, from };
}

// What Technas fills in when a try leaves a field out. `run` does the same on this machine.
const EVENT_DEFAULTS = {
  "call.start": { call: "essai" },
  "call.speech": { call: "essai", text: "", turn: 1, elapsed: 0 },
  "call.keys": { call: "essai", keys: "", end: KeysEnd.TERMINATOR, turn: 1, elapsed: 0 },
  "call.video": { call: "essai", image: null, at: 0, turn: 1, elapsed: 0 },
  "call.camera": { call: "essai", camera: { on: false }, at: 0, turn: 1, elapsed: 0 },
  "call.microphone": { call: "essai", microphone: { on: false }, at: 0, turn: 1, elapsed: 0 },
  "call.interrupted": { call: "essai", at: 0, turn: 1, elapsed: 0 },
  "call.stream_state": { call: "essai", stream: { state: "connected", resumed: false }, turn: 1, elapsed: 0 },
  "call.end": { call: "essai", reason: "hangup", duration: 0, turns: 0, transcript: [] },
  "ai.before_reply": { text: "" },
  "ai.tool_call": { tool: "", arguments: {}, text: "" },
  "ai.after_reply": { text: "", reply: "", tools: [] },
  "ai.unknown": { text: "", reason: "unknown" },
  // As Technas plays a try: a reminder that can reply, 24 hours less 15 minutes of window, never late.
  "task.due": { task: "essai", channel: Channel.WHATSAPP, data: null, key: null, attempt: 1, retry: 0, scheduled: 0, due: 0, late: 0, can_reply: true,
    reply_window_s: 85500, blocked: null, origin_id: null, name: "Test" },
  // The same, for a return address: called now, or expired now.
  "task.callback": { task: "essai", channel: Channel.WHATSAPP, data: null, key: null, body: null, expired: false, attempt: 1, retry: 0, scheduled: 0, expires: 0,
    received: null, can_reply: true, reply_window_s: 85500, blocked: null, origin_id: null, name: "Test" },
  // As Technas plays a try: the last message of a tracked reply, a moment ago, the window open.
  "whatsapp.status": { channel: Channel.WHATSAPP, id: "wamid.essai", key: null, status: "read", at: 0, sent_at: 0, error: null, name: "Test" },
  // As Technas plays a task on time: the first try, not late (the time and the id of the run follow `now`).
  "schedule.run": { schedule: null, run: null, scheduled: 0, cron: "", late: 0, retry: 0 },
};
const tried = (type, fields, { from = "22890000000", state, canShow } = {}) =>
  ({ type, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)), ...withShow(type, canShow), from, ...(state == null ? {} : { state }) });

// `canShow` of an event of a call: written only when true, as an older Technas says nothing.
function withShow(type, canShow) {
  if (canShow === undefined || canShow === null) return {};
  if (typeof canShow !== "boolean") {
    throw new TechnasError("invalid_request", `canShow is true for a call that can show an image (a video call on Technas Chat), false otherwise (got ${JSON.stringify(canShow)})`);
  }
  if (canShow && (!type.startsWith("call.") || type === "call.end")) {
    throw new TechnasError("invalid_request", `canShow goes with a turn of a call (callStartEvent, callSpeechEvent, callKeysEvent, callVideoEvent…), not with ${type}`);
  }
  return canShow ? { can_show: true } : {};
}

// Where a call takes place (`channel` of the four call events). An older Technas says nothing: whatsapp.
const CALL_CHANNELS = Object.freeze(["whatsapp", "phone", "technas_chat"]);
function callChannel(channel = "whatsapp") {
  if (!CALL_CHANNELS.includes(channel)) {
    throw new TechnasError("invalid_request", `channel is one of ${CALL_CHANNELS.join(", ")} (got ${JSON.stringify(channel)})`);
  }
  return channel;
}

/**
 * A `call.start` event to give to `invoke` or `run`: a person calls the number of the bot. `channel`: where the call
 * takes place, "whatsapp" (the default), "phone" (a real phone number) or "technas_chat", or a `Channel`. The same on
 * the three other call events. `stream`: the live stream the bot is offered (`call.stream`), a `CallStream` or what
 * `replay` of `technas/stream` gives with `toEvent()`; for `run` and a bot with `bot.callStream` only.
 */
export function callStartEvent(options = {}) {
  let stream;
  if (options.stream !== undefined && options.stream !== null) {
    stream = options.stream instanceof CallStream ? options.stream.toEvent() : options.stream;
    if (CallStream.fromEvent(stream) === null) {
      throw new TechnasError("invalid_request", "stream is a CallStream, or the offer of a replay: callStartEvent({ stream: played.toEvent() }), with its url and its secret");
    }
  }
  return tried("call.start", { channel: callChannel(options.channel), stream }, options);
}

/** A `call.speech` event to give to `invoke` or `run`: the caller says this. */
export function callSpeechEvent(text, options = {}) {
  return tried("call.speech", { text, turn: options.turn, elapsed: options.elapsed, channel: callChannel(options.channel) }, options);
}

/**
 * A `call.keys` event to give to `invoke` or `run`: the caller pressed these keys ("1234", without the # that
 * ends them). `end`: how they ended, a `KeysEnd` constant ("terminator" by default: the caller pressed #).
 */
export function callKeysEvent(keys, options = {}) {
  if (typeof keys !== "string" || !KEYS_RE.test(keys) || keys.length > MAX_KEYS) {
    throw new TechnasError("invalid_request", `keys are what the caller pressed, ${MAX_KEYS} at most among 0-9, * and #, e.g. callKeysEvent("1234")`);
  }
  const end = options.end ?? KeysEnd.TERMINATOR;
  if (!Object.values(KeysEnd).includes(end)) {
    throw new TechnasError("invalid_request", `end is a KeysEnd constant: ${Object.values(KeysEnd).map((value) => `"${value}"`).join(", ")}`);
  }
  return tried("call.keys", { keys, end, turn: options.turn, elapsed: options.elapsed, channel: callChannel(options.channel) }, options);
}

const refused = (said) => new TechnasError("invalid_request", said.replace(/\.$/, ""));

/**
 * A `call.video` event to give to `invoke` or `run`: an image of the camera of the caller (`bot.onCallVideo`).
 * `image`: the bytes of a JPEG, or the path of one on this machine. `at`: seconds since the call started; `width` and
 * `height`: read in the file unless you give them.
 */
export function callVideoEvent(image, options = {}) {
  let data = image;
  if (typeof image === "string") {
    try {
      data = readFileSync(image);
    } catch {
      throw refused(`${image} is not a file of this machine: give the bytes of a JPEG or the path of one, e.g. callVideoEvent("face.jpg")`);
    }
  }
  const frame = cameraFrame(data, { at: options.at, width: options.width, height: options.height, turn: options.turn, elapsed: options.elapsed }, refused,
    "callVideoEvent(readFileSync(\"face.jpg\"))");
  return tried("call.video", { image: frame.toEvent(), at: frame.at, turn: frame.turn, elapsed: frame.elapsed }, options);
}

/**
 * A `call.camera` event to give to `invoke` or `run`: the caller turned the camera off, or back on (`bot.onCallCamera`).
 * `on`: true for a camera turned back on, false for one turned off. `at`: seconds since the call started.
 */
export function callCameraEvent(on, options = {}) {
  const change = cameraChange(on, { at: options.at, turn: options.turn, elapsed: options.elapsed }, refused, "callCameraEvent(false)");
  return tried("call.camera", { camera: change.toEvent(), at: change.at, turn: change.turn, elapsed: change.elapsed }, options);
}

/**
 * A `call.microphone` event to give to `invoke` or `run`: the caller muted the microphone, or opened it again (`bot.onCallMicrophone`).
 * `on`: true for a microphone opened again, false for one muted. `at`: seconds since the call started.
 */
export function callMicrophoneEvent(on, options = {}) {
  const change = microphoneChange(on, { at: options.at, turn: options.turn, elapsed: options.elapsed }, refused, "callMicrophoneEvent(false)");
  return tried("call.microphone", { microphone: change.toEvent(), at: change.at, turn: change.turn, elapsed: change.elapsed }, options);
}

/**
 * A `call.interrupted` event to give to `invoke` or `run`: the caller cut the assistant off, by speaking over it or
 * with a key (`bot.onCallInterrupted`). `at`: seconds since the call started.
 */
export function callInterruptedEvent(options = {}) {
  if (!isObject(options)) throw refused(`the options of callInterruptedEvent are an object, e.g. callInterruptedEvent({ at: 12.5 }), received ${typeof options}.`);
  const moment = interruption({ at: options.at, turn: options.turn, elapsed: options.elapsed }, refused);
  return tried("call.interrupted", { at: moment.at, turn: moment.turn, elapsed: moment.elapsed }, options);
}

/**
 * A `call.stream_state` event to give to `invoke` or `run`: what becomes of the live stream of a call (`bot.onCallStream`).
 * `state`: `connected`, `disconnected`, `refused` or `stopped` (`CallStreamState`). `reason` and `duration` (seconds) go with
 * `disconnected` and `stopped`, `resumed` with `connected`. The memory of the conversation is `state` in the options.
 */
export function callStreamEvent(state = "connected", options = {}) {
  if (!isObject(options)) throw refused(`the options of callStreamEvent are an object, e.g. callStreamEvent("stopped", { duration: 12 }), received ${typeof options}.`);
  const change = streamChange(state, { reason: options.reason, duration: options.duration, resumed: options.resumed, turn: options.turn, elapsed: options.elapsed }, refused);
  return tried("call.stream_state", { stream: change.toEvent(), turn: change.turn, elapsed: change.elapsed }, options);
}

/**
 * A `sale.paid` event to give to `run`: a payment in Telegram Stars is received (`bot.onPaid`), or given back
 * (`{ refunded: true }`, `bot.onRefunded`). No money moves.
 */
export function saleEvent(product, options = {}) {
  const now = Math.floor(Date.now() / 1000);
  // `amount: "500"` (and `currency`): paid in money in Technas Chat, by a `sender` such as "tc-…".
  const { title = "Test", stars = 1, data = {}, id = "0".repeat(32), refunded = false, amount = null, currency = "XOF" } = options;
  const money = amount !== null;
  return tried(refunded ? "sale.refunded" : "sale.paid", { channel: money ? "technas_chat" : "telegram", payment: { id, charge_id: money ? "" : "test", product, title,
    amount: money ? amount : stars, currency: money ? currency : "XTR", method: money ? "technas_pay" : "telegram_stars", data, test: true, paid_at: now, refunded_at: refunded ? now : null } }, { ...options, from: options.from ?? options.sender ?? "telegram-7000000001" });
}

/**
 * A `task.due` event to give to `invoke` or `run`: a reminder asked with `ctx.later({ data })` is due (`bot.onDue`).
 * `attempt`: its place in the chain, 1 to 100; `key`: the key it was asked with (`due.key`). Technas plays it as a try (`task: "essai"`, `can_reply: true`):
 * nothing is sent and a reminder it asks again is not kept. To play `canReply` false, use `bot.testDue(…, { canReply: false })`.
 * `channel: "call"`: the person is still on the call that asked it (`runLocal` only: a try at Technas is always written);
 * `"instagram"` or `"messenger"`: the reminder of a conversation held there.
 */
export function dueEvent(data = null, options = {}) {
  let size;
  try {
    size = Buffer.byteLength(JSON.stringify(data ?? null), "utf8");
  } catch {
    throw new TechnasError("invalid_request", "data is plain JSON: an object, a list, a text, a number, true, false or null");
  }
  if (size > LIMITS.laterDataBytes) throw new TechnasError("invalid_request", `data weighs ${size} bytes as JSON, ${LIMITS.laterDataBytes} at most`);
  const { attempt, key } = attemptAndKey(options);
  return tried(DUE_EVENT, { data: data ?? null, key, attempt, name: options.name ?? "Test", ...onChannel(options.channel) }, options);
}

// The place in the chain (1 to 100) and the key (left out when none) of a reminder or a return address.
function attemptAndKey(options) {
  const attempt = options.attempt ?? 1;
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > LIMITS.laterChain) {
    throw new TechnasError("invalid_request", `attempt is a whole number from 1 to ${LIMITS.laterChain}, received ${JSON.stringify(attempt)}`);
  }
  const key = options.key ?? undefined;
  if (key !== undefined && (typeof key !== "string" || !/^[A-Za-z0-9_.:-]{1,64}$/.test(key))) {
    throw new TechnasError("invalid_request", `key is 1 to ${LIMITS.key} characters among A-Z a-z 0-9 _ . : -, received ${JSON.stringify(key)}`);
  }
  return { attempt, key };
}

// Where a reminder or a return address is played: written ("whatsapp", "instagram", "messenger", "telegram", "technas_chat"), or said during the call ("call").
function onChannel(channel = "whatsapp") {
  if (!["whatsapp", "instagram", "messenger", "telegram", "technas_chat", "call"].includes(channel)) {
    throw new TechnasError("invalid_request", `channel is "whatsapp", "instagram", "messenger", "telegram", "technas_chat" or "call", received ${JSON.stringify(channel)}`);
  }
  return channel === "call" ? { channel: "call", call: "essai" } : channel !== "whatsapp" ? { channel } : {};
}

/**
 * A `task.callback` event to give to `invoke` or `run`: a return address asked with `ctx.callback({ data })` was called
 * with `body` (`bot.onCallback`), or `{ expired: true }`: nobody called it in time. `body`: plain JSON, 16 KB at most.
 * `key`: the key it was asked with (`result.key`).
 * Technas plays it as a try (`task: "essai"`): nothing is sent and a return address it asks again is not kept.
 */
export function callbackEvent(body = null, options = {}) {
  const expired = options.expired ?? false;
  if (typeof expired !== "boolean") throw new TechnasError("invalid_request", `expired is true or false, received ${JSON.stringify(expired)}`);
  if (expired && body != null) throw new TechnasError("invalid_request", "an expired return address has no body: give null");
  for (const [value, what, most] of [[options.data, "data", LIMITS.callbackDataBytes], [body, "body", LIMITS.callbackBodyBytes]]) {
    let written;
    try {
      written = JSON.stringify(value ?? null, (key, inner) => {
        if (typeof inner === "number" && !Number.isFinite(inner)) throw new RangeError(String(inner));
        return inner;
      });
    } catch {
      written = undefined;
    }
    if (written === undefined) throw new TechnasError("invalid_request", `${what} is plain JSON: an object, a list, a text, a number, true, false or null`);
    const size = Buffer.byteLength(written, "utf8");
    if (size > most) throw new TechnasError("invalid_request", `${what} weighs ${size} bytes as JSON, ${most} at most`);
  }
  const { attempt, key } = attemptAndKey(options);
  return tried(CALLBACK_EVENT, { data: options.data ?? null, key, body: body ?? null, expired, attempt, name: options.name ?? "Test", ...onChannel(options.channel) },
    options);
}

/**
 * A `whatsapp.status` event to give to `invoke` or `run`: Meta says how a message sent with `.track(key)` went
 * (`bot.onStatus`). `status`: "sent", "delivered", "read" (default) or "failed" (a `StatusKind`). `at`: when Meta saw it,
 * in seconds since 1970 (now when left out). `error`: `{ code: 131047, title: "…" }`, with "failed" only.
 * `read` may never come (the person turned read receipts off): a bot never waits for it.
 *
 * @param {string} [status]
 * @param {{ key?: string, messageId?: string, at?: number, error?: { code: number, title?: string }, from?: string, state?: Record<string, unknown> }} [options]
 */
export function statusEvent(status = "read", options = {}) {
  if (!STATUSES.includes(status)) {
    throw new TechnasError("invalid_request", `status is one of ${STATUSES.join(", ")}, received ${JSON.stringify(status)}`);
  }
  const { key } = attemptAndKey({ key: options.key });
  const at = options.at;
  if (at !== undefined && at !== null && (!Number.isInteger(at) || at <= 0)) {
    throw new TechnasError("invalid_request", `at is a time in seconds since 1970, received ${JSON.stringify(at)}`);
  }
  const error = options.error;
  if (error !== undefined && error !== null && (status !== "failed" || !isObject(error))) {
    throw new TechnasError("invalid_request", "error goes with status \"failed\" only: { code: 131047, title: \"…\" }");
  }
  const messageId = options.messageId ?? "wamid.essai";
  if (typeof messageId !== "string" || !messageId || messageId.length > 200) {
    throw new TechnasError("invalid_request", "messageId is the id of the message Meta gave, 1 to 200 characters");
  }
  return tried(STATUS_EVENT, { status, id: messageId, key, ...(at == null ? {} : { at }),
    ...(error == null ? {} : { error: { code: error.code ?? null, title: error.title ?? null } }) }, options);
}

/**
 * A `channel.connected` event to give to `run`: a WhatsApp number, an Instagram account or a Facebook page was just connected to
 * the bot with a link (`bot.onChannelConnected`). `accountId`: the id Meta gives it; `accountName`: its name there. Nobody
 * wrote: the bot sends nothing back.
 */
export function channelConnectedEvent(channel = "instagram", { accountId = "17841400000000001", accountName = "salon.awa", reference } = {}) {
  const where = linkChannel(channel);
  if (typeof accountId !== "string" || !accountId.trim() || accountId.length > 200) {
    throw new TechnasError("invalid_request", "accountId is the id Meta gives the account or the page, 1 to 200 characters");
  }
  if (typeof accountName !== "string" || accountName.length > 200) {
    throw new TechnasError("invalid_request", "accountName is the name of the account or the page, 200 characters at most");
  }
  return { type: CHANNEL_CONNECTED_EVENT, channel: where, account: { id: accountId, name: accountName, ...(reference == null ? {} : { reference: referenceOf(reference) }) } };
}

// The `reference` of a connected account, or a sentence that says what it is.
function referenceOf(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw new TechnasError("invalid_request", `reference is 1 to 64 characters among A-Z a-z 0-9 _ -, received ${JSON.stringify(String(value).slice(0, 80))}`);
  }
  return value;
}

// Channel.WHATSAPP, Channel.INSTAGRAM or Channel.MESSENGER, refused with a sentence otherwise, before any call.
function linkChannel(channel) {
  if (channel === "call") {
    throw new TechnasError("invalid_request", "a voice call has no account to connect: calls come with the WhatsApp number. channel is Channel.WHATSAPP, Channel.INSTAGRAM or Channel.MESSENGER");
  }
  if (!LINK_CHANNELS.includes(channel)) {
    throw new TechnasError("invalid_request", `channel is Channel.WHATSAPP, Channel.INSTAGRAM or Channel.MESSENGER, received ${JSON.stringify(String(channel).slice(0, 40))}`);
  }
  return channel;
}

const RETURN_URL = "returnUrl is the https:// address of a page of yours (http:// for localhost only), with no ? and no #: "
  + "Technas adds ?channel=…&result=… to it, e.g. https://example.com/connected";
function returnUrlOf(url) {
  let parts = null;
  if (typeof url === "string" && url && url.length <= 2000 && !/[\s?#]/.test(url)) {
    try { parts = new URL(url); } catch { /* refused below */ }
  }
  const host = parts?.hostname ?? "";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".localhost");
  if (!host || parts.username || parts.password || !(parts.protocol === "https:" || (parts.protocol === "http:" && local))) {
    throw new TechnasError("invalid_request", RETURN_URL);
  }
  return url;
}

/**
 * What your return page received, as constants: `{ channel: Channel.INSTAGRAM, result: ChannelLinkResult.CONNECTED }`.
 *
 *   const { channel, result } = parseChannelReturn(request.url);   // …/connected?channel=instagram&result=connected
 *   if (result === ChannelLinkResult.CHOOSE_ONE_PAGE) …              // ask the person to start again, with one page
 *
 * Give the address of the page, its query, a `URL`, a `URLSearchParams` or the query as an object. A value this version
 * does not know throws a TechnasError (`invalid_request`): never guess a result. Nothing here proves who opened the
 * page: `t.functions.channels.list(name)` says what is really connected.
 */
export function parseChannelReturn(urlOrQuery) {
  let query;
  if (urlOrQuery instanceof URL) query = urlOrQuery.searchParams;
  else if (urlOrQuery instanceof URLSearchParams) query = urlOrQuery;
  else if (typeof urlOrQuery === "string") {
    const text = urlOrQuery.split("#", 1)[0];
    query = new URLSearchParams(text.includes("?") ? text.slice(text.indexOf("?") + 1) : /^\/|:\/\//.test(text) ? "" : text);
  } else if (isObject(urlOrQuery)) {
    query = { get: (key) => (Array.isArray(urlOrQuery[key]) ? urlOrQuery[key][0] : urlOrQuery[key]) };
  } else {
    throw new TechnasError("invalid_request", "parseChannelReturn takes the address of your return page, its query (\"channel=instagram&result=connected\") or the query as an object");
  }
  const shown = (value) => (value === null || value === undefined || value === "" ? "nothing" : JSON.stringify(String(value).slice(0, 40)));
  const [channel, result] = [query.get("channel"), query.get("result")];
  if (!LINK_CHANNELS.includes(channel)) {
    throw new TechnasError("invalid_request", `the return page received channel=${shown(channel)}: Technas sends ${LINK_CHANNELS.join(" or ")}. Read the address Technas opened, with its query`);
  }
  const known = Object.values(ChannelLinkResult);
  if (!known.includes(result)) {
    throw new TechnasError("invalid_request", `the return page received result=${shown(result)}: Technas sends ${known.join(", ")}. Update the technas package if Technas added one`);
  }
  return Object.freeze({ channel, result });
}

/**
 * A `schedule.run` event to give to `invoke` or `run`: a scheduled task runs now (`bot.onSchedule`). `name`: the task
 * (`run` plays the only task of the bot when it is left out; `invoke` needs it). `at`: the time it was due, in seconds
 * since 1970 (now when left out); `retry`: 0, or 1 and 2 as Technas plays it again after a failure; `late`: seconds.
 * With `invoke`, the next run in production stays where it is. Technas completes the time zone and the cron from
 * the deployed bot; `run` reads them in the bot of the folder.
 *
 * @param {string | null} [name]
 * @param {{ at?: number, retry?: number, late?: number }} [options]
 */
export function scheduleEvent(name = null, options = {}) {
  if (name !== null && (typeof name !== "string" || !SCHEDULE_NAME_RE.test(name))) {
    throw new TechnasError("invalid_request", `name is the name of a scheduled task (bot.onSchedule), e.g. scheduleEvent("morning"), received ${JSON.stringify(name)}`);
  }
  const { at, retry = 0, late = 0 } = options ?? {};
  if (at !== undefined && at !== null && (!Number.isInteger(at) || at <= 0)) {
    throw new TechnasError("invalid_request", `at is a time in seconds since 1970, received ${JSON.stringify(at)}`);
  }
  if (!Number.isInteger(retry) || retry < 0 || retry > LIMITS.retries) {
    throw new TechnasError("invalid_request", `retry is 0, or 1 to ${LIMITS.retries} as Technas plays a run again after a failure, received ${JSON.stringify(retry)}`);
  }
  if (!Number.isInteger(late) || late < 0) throw new TechnasError("invalid_request", `late is whole seconds, 0 or more, received ${JSON.stringify(late)}`);
  const moment = at ?? Math.floor(Date.now() / 1000);
  return { type: SCHEDULE_EVENT, ...(name === null ? {} : { schedule: name, run: `${name}-${moment}` }), scheduled: moment, late, retry, now: moment + late };
}

/** A `call.end` event to give to `invoke` or `run`: the call is over. `reason`: hangup (default), silence, bot, handoff, limit or error. */
export function callEndEvent(options = {}) {
  return tried("call.end", { reason: options.reason, duration: options.duration, turns: options.turns, transcript: options.transcript,
    channel: callChannel(options.channel) }, options);
}

/** An `ai.before_reply` event to give to `invoke` or `run`: a person writes this to the Technas AI. */
export function beforeReplyEvent(text, options = {}) {
  return tried("ai.before_reply", { text }, options);
}

/** An `ai.tool_call` event to give to `invoke` or `run`: the Technas AI wants to call this tool with these arguments. */
export function toolCallEvent(tool, args = {}, options = {}) {
  return tried("ai.tool_call", { tool, arguments: args, text: options.text }, options);
}

/** An `ai.after_reply` event to give to `invoke` or `run`: the Technas AI wrote this answer. `question`: what the person asked. */
export function afterReplyEvent(reply, options = {}) {
  return tried("ai.after_reply", { text: options.question, reply, tools: options.tools }, options);
}

/** An `ai.unknown` event to give to `invoke` or `run`: the Technas AI does not answer this. `reason`: unknown (default), unavailable, no_credits or off. */
export function unknownEvent(text, options = {}) {
  return tried("ai.unknown", { text, reason: options.reason }, options);
}

// ---- A web app on this machine: a local server that answers as Technas would ----------------------

/** What Technas answers by itself, before the code of the app: `{ "error", "message" }`, word for word. */
const WEB_REFUSALS = Object.freeze({
  notFound: [404, "not_found", "Not found"],
  methodNotAllowed: [405, "method_not_allowed", "Method not allowed"],
  tooLarge: [413, "payload_too_large", `The body is too large (${MAX_REQUEST_BYTES / 1024} KB at most)`],
  badRequest: [400, "bad_request", "The request is not valid"],
  unavailable: [502, "unavailable", "The service is temporarily unavailable"],
});
/** What Technas reads of a request: a longer path is not found, a heavier query is not valid. */
const WEB_RECEIVED = Object.freeze({ path: 2000, queryKeys: 50, queryKey: 100, queryValue: 2000, header: 300 });

// The body of a request, read up to the limit: its text, or null when it weighs more.
function readBody(request) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size <= MAX_REQUEST_BYTES) chunks.push(chunk);
    });
    request.on("end", () => resolve(size > MAX_REQUEST_BYTES ? null : Buffer.concat(chunks).toString("utf8")));
    request.on("error", () => resolve(""));
  });
}

/**
 * Serves the web app of this folder ON THIS MACHINE (127.0.0.1 only): no key, no deploy, nothing sent to
 * anyone. Each request is answered as Technas would: a preflight (OPTIONS) gets 204 and the CORS headers when
 * its origin is one of the app, a path outside the routes 404 (405 when the path answers another method), a
 * body over 16 KB 413, a body that is not JSON 400, a code that fails 502; everything else goes to the code,
 * which is read again at each request: change a file, ask again. The limits per visitor and per account are
 * not played here. Throws TechnasError `invalid_request` when the folder holds a bot, or the port is taken.
 *
 * @param {string} [directory]
 * @param {{ port?: number, secrets?: Record<string, string>, key?: string,
 *   onRequest?: (served: { method: string, path: string, route: string | null, status: number, ms: number, outcome: string | null, note: string | null, logs: string }) => void }} [options]
 *   port: 8787 by default, 0 for a free one; onRequest: told after each answer
 * @returns {Promise<{ port: number, url: string, name: string, routes: Array<{ method: string, path: string }>, origins: string[], close: () => Promise<void> }>}
 */
export async function serve(directory = ".", { port = WEB_PORT, secrets = {}, key, onRequest } = {}) {
  const http = await import("node:http");
  const { createHash, randomBytes } = await import("node:crypto");
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TechnasError("invalid_request", "port is a whole number from 1 to 65535, e.g. 8787");
  const first = await load(directory);
  if (!isObject(first.manifest.web)) {
    throw new TechnasError("invalid_request", "this folder holds a bot, not a web app: a web app is written with technas/web (technas init --web). Play a bot with technas run . --message \"42\"");
  }
  // Opaque, and the same for one day: never the address.
  const visitor = () => `v_${createHash("sha256").update(`127.0.0.1\0${new Date().toISOString().slice(0, 10)}`).digest("hex").slice(0, 24)}`;

  async function answer(request) {
    const method = String(request.method ?? "").toUpperCase();
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const asked = typeof request.headers.origin === "string" ? request.headers.origin : null;
    const refuse = ([status, error, message], more = {}) => ({ status, json: { error, message }, ...more });
    let path = url.pathname;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      await readBody(request);
      return { method, path, ...refuse(WEB_REFUSALS.badRequest) };
    }
    let loaded;
    try {
      loaded = await load(directory);
    } catch (error) {
      if (!(error instanceof TechnasError)) throw error;
      await readBody(request);
      return { method, path, ...refuse(WEB_REFUSALS.unavailable), outcome: "crash", logs: (error.defects?.length ? error.defects : [error.message]).join("\n") };
    }
    const web = isObject(loaded.manifest.web) ? loaded.manifest.web : { routes: [], origines: [] };
    const origins = stringList(web.origines);
    const any = origins.length === 1 && origins[0] === "*";
    // As Technas compares it: trimmed, in lowercase. `*` answers every site that names itself.
    const named = asked !== null && asked.trim() ? asked.trim().toLowerCase() : null;
    const origin = named !== null && (any || origins.includes(named)) ? named : null;
    const cors = { ...(any ? {} : { Vary: "Origin" }), ...(origin === null ? {} : { "Access-Control-Allow-Origin": any ? "*" : origin }) };
    const base = { method, path, cors, origins: any ? "*" : origins };
    // The order of Technas: the preflight, the path, the route (405 before 404), the body, the query.
    if (method === "OPTIONS") {
      await readBody(request);
      const methods = [...new Set(web.routes.map((route) => route.method))].sort();
      return { ...base, status: 204, json: undefined,
        cors: origin === null ? cors : { ...cors, "Access-Control-Allow-Methods": methods.join(", "), "Access-Control-Allow-Headers": "content-type",
          "Access-Control-Max-Age": String(PREFLIGHT_MAX_AGE_S) },
        note: origin !== null ? "preflight" : named === null ? "preflight without an origin" : "preflight refused: this origin is not one of the app" };
    }
    const text = await readBody(request);
    if (path.length > WEB_RECEIVED.path) return { ...base, ...refuse(WEB_REFUSALS.notFound) };
    const { route, allowed } = routeOf(web.routes, method, path);
    if (!route) {
      return allowed.length ? { ...base, ...refuse(WEB_REFUSALS.methodNotAllowed), cors: { ...cors, Allow: [...allowed].sort().join(", ") } } : { ...base, ...refuse(WEB_REFUSALS.notFound) };
    }
    // A body too heavy is refused on every method; on GET and DELETE a lighter one is not read.
    if (text === null) return { ...base, route: route.path, ...refuse(WEB_REFUSALS.tooLarge) };
    let body = null;
    if (BODY_METHODS.includes(method) && text.trim()) {
      try {
        body = JSON.parse(text);
      } catch { /* said below */ }
      if (body === null || typeof body !== "object") return { ...base, route: route.path, ...refuse(WEB_REFUSALS.badRequest) };
    }
    const query = {};
    for (const [name, value] of url.searchParams) query[name] = value;
    if (Object.keys(query).length > WEB_RECEIVED.queryKeys || Object.entries(query).some(([name, value]) => name.length > WEB_RECEIVED.queryKey || value.length > WEB_RECEIVED.queryValue)) {
      return { ...base, route: route.path, ...refuse(WEB_REFUSALS.badRequest) };
    }
    const headers = Object.fromEntries(WEB_HEADERS.filter((name) => typeof request.headers[name] === "string" && request.headers[name].trim())
      .map((name) => [name, request.headers[name].trim().slice(0, WEB_RECEIVED.header)]));
    const event = { type: WEB_EVENT, id: randomBytes(12).toString("hex"), method, path, query, headers, body, visitor: visitor(), origin };
    const result = await run(directory, event, { secrets, key, loaded });
    return result.ok ? { ...base, route: route.path, status: result.response.status, json: result.response.json, outcome: result.outcome, logs: result.logs, runMs: result.ms }
      : { ...base, route: route.path, ...refuse(WEB_REFUSALS.unavailable), outcome: result.outcome, logs: result.logs, runMs: result.ms };
  }

  const server = http.createServer((request, response) => {
    const start = performance.now();
    answer(request).catch((error) => ({ method: String(request.method ?? ""), path: String(request.url ?? ""), status: WEB_REFUSALS.unavailable[0],
      json: { error: WEB_REFUSALS.unavailable[1], message: WEB_REFUSALS.unavailable[2] }, outcome: "crash", logs: String(error?.message ?? error) }))
      .then((served) => {
        const payload = served.status === 204 ? null : Buffer.from(JSON.stringify(served.json ?? null), "utf8");
        response.writeHead(served.status, { ...(payload ? { "Content-Type": "application/json; charset=utf-8", "Content-Length": payload.length } : {}),
          "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(served.cors ?? {}) });
        response.end(payload ?? undefined);
        onRequest?.({ method: served.method, path: served.path, route: served.route ?? null, status: served.status, ms: Math.round(performance.now() - start),
          outcome: served.outcome ?? null, note: served.note ?? null, logs: served.logs ?? "" });
      });
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  } catch (error) {
    throw new TechnasError("invalid_request", error?.code === "EADDRINUSE" ? `port ${port} is already taken on this machine: choose another one with --port, e.g. --port ${port + 1}`
      : `the local server could not start on port ${port} (${error?.code ?? "error"})`);
  }
  const listening = server.address().port;
  return { port: listening, url: `http://127.0.0.1:${listening}`, name: first.manifest.nom, routes: first.manifest.web.routes.map(({ method, path }) => ({ method, path })),
    origins: stringList(first.manifest.web.origines),
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    }) };
}

// ---- Hand-offs: who is with your team, and giving a conversation back -----------------------------

/**
 * Who handed a conversation over: `handoff.by === HandoffBy.BOT`. `BOT`: your code (`Reply.handoff`); `AI`: the
 * Technas AI that had no answer; `CALL`: a voice call (`say.handoff()`); `FAILURE`: your code crashed or was too
 * slow (the team is told, the bot keeps answering).
 */
export const HandoffBy = constants({ Bot: "bot", AI: "ai", Call: "call", Failure: "failure" });

const dateOf = (epoch) => new Date((typeof epoch === "number" && Number.isFinite(epoch) ? epoch : 0) * 1000);

function priceOf(d) {
  const w = isObject(d) ? d : {};
  return Object.freeze({ country: w.country ?? null, name: w.name ?? "", callingCode: w.calling_code ?? null, market: w.market ?? "",
    byCategory: Object.freeze({ ...(isObject(w.price_eur) ? w.price_eur : {}) }) });
}

function ownNumberOf(d) {
  const w = isObject(d) ? d : {};
  return Object.freeze({ monthlyEur: w.monthly_eur ?? null, per1000MessagesEur: w.per_1000_messages_eur ?? null });
}

function envelopeOf(d) {
  const w = isObject(d) ? d : {};
  const day = isObject(w.day) ? w.day : {}, month = isObject(w.month) ? w.month : {}, credits = isObject(w.credits) ? w.credits : {};
  return Object.freeze({
    day: Object.freeze({ used: day.used ?? 0, cap: day.cap ?? 0, remaining: day.remaining ?? 0 }),
    dailySetByYou: day.set_by_you === true, dailyDefault: day.default_cap ?? 0,
    included: month.included ?? 0, includedRemaining: month.included_remaining ?? 0,
    monthUsed: month.used ?? 0, monthPaid: month.paid ?? 0, monthSpentEur: month.spent_eur ?? 0, remaining: month.remaining ?? null,
    credits: credits.balance ?? null, referencePriceEur: credits.reference_price_eur ?? null,
    alerts: Object.freeze((w.alerts ?? []).map(Threshold.parse).filter(Boolean)),
    autoTopUp: AutoTopUp.parse(w.auto_top_up),
    recentAlerts: Object.freeze((w.recent_alerts ?? []).map((a) => Object.freeze({ at: a.at, source: a.source, threshold: Threshold.parse(a.threshold),
      remaining: a.remaining, total: a.total, topUp: a.top_up ?? null }))),
    ownNumber: ownNumberOf(w.own_number),
    toWire: () => structuredClone(w),
  });
}

/** One person handed to your team: what `functions.handoffs()` lists. Never changes once built. */
export class Handoff {
  #wire;

  /** @param {object} wire one entry of GET /v1/handoffs */
  constructor(wire) {
    const d = isObject(wire) ? wire : {};
    this.#wire = d;
    /** The number of the person, digits only: what `handBack` takes. */
    this.number = String(d.number ?? "");
    /** When the conversation was handed over. */
    this.at = dateOf(d.at);
    /** Who handed it over: a `HandoffBy` constant. */
    this.by = String(d.by ?? "");
    /** What the person wrote when the conversation was handed over. */
    this.said = String(d.said ?? "");
    /** Seconds the bot stays silent for this person. 0: the bot answers again. */
    this.silentFor = typeof d.silent_s === "number" && d.silent_s > 0 ? d.silent_s : 0;
    /** True while the bot stays silent for this person: your team has the conversation. */
    this.waiting = this.silentFor > 0;
    /** What the person wrote since, oldest first: objects with `.at` (a Date) and `.said`. */
    this.since = Object.freeze((Array.isArray(d.since) ? d.since : []).filter(isObject)
      .map((one) => Object.freeze({ at: dateOf(one.at), said: String(one.said ?? "") })));
    Object.freeze(this);
  }

  /** The entry as Technas sent it. */
  toWire() {
    return structuredClone(this.#wire);
  }
}

// The number as it goes in the address of a call: digits only. Refused before any call, as the server would (422).
// A person who writes on another channel has no number there: Technas gives them an id (`instagram-1784…`), and on
// Technas Chat their account (`tc-` then a UUID).
// A tester of the internal test: a phone number as a person writes it, or the account of a person of Technas Chat.
const TESTER_NUMBER = /^\+?[0-9][0-9 ().-]{5,24}$/;
const TECHNAS_CHAT_PERSON = /^tc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHANNEL_PERSON = /^(?:(?:instagram|messenger|telegram)-[0-9]{5,30}|tc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
function numberOf(number) {
  if (typeof number === "string" && CHANNEL_PERSON.test(number)) return number;
  if (typeof number !== "string" || !NUMBER_RE.test(number)) {
    throw new TechnasError("invalid_request", "a number is 6 to 15 digits, with its country code, with or without the +: +22890000001 (or the id of a person on another channel: instagram-17841400000000000, tc- then a UUID on Technas Chat)");
  }
  return number.replace(/^\+/, "");
}

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
const PROFILE_NUMBER = /^\+?[0-9]{6,15}$/;

/**
 * A phone number as the routes of profiles take it: spaces, dots, dashes and brackets removed, then 6 to 15 digits
 * (a `+` ahead is allowed), sent WITHOUT the `+`. Anything else throws TechnasError `invalid_request`, before any call.
 */
function profileNumber(number) {
  if (typeof number === "string" && CHANNEL_PERSON.test(number)) return number;
  const written = String(number ?? "").replace(/[\s().-]/g, "");
  if (!PROFILE_NUMBER.test(written)) {
    throw new TechnasError("invalid_request", "number is a phone number with its country code, e.g. +22890000000, or the id of a person on another channel, e.g. instagram-17841400000000000 (tc- then a UUID on Technas Chat)");
  }
  return written.replace(/^\+/, "");
}

export function createTechnasFunctions(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // The secret is read at the first call: importing without environment variables breaks nothing.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, { body, timeoutMs, bytes = false } = {}) {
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
    if (bytes && response.ok) return new Uint8Array(await response.arrayBuffer());
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw errorOf(response, data);
    }
    return data;
  }

  const pathOf = (name, suffix = "") => `/v1/functions/${nameOf(name)}${suffix}`;

  const settingsList = (d) => (Array.isArray(d?.settings) ? d.settings : []).filter(isObject).map(functionSetting);
  async function settingsPut(name, values) {
    const path = pathOf(name, "/settings");
    if (!isObject(values) || !Object.keys(values).length) {
      throw new TechnasError("invalid_request", "values is an object, e.g. { images: \"couleur\" } (null gives the default back)");
    }
    for (const [key, value] of Object.entries(values)) {
      if (!key.trim()) throw new TechnasError("invalid_request", "a setting name is a string, e.g. images");
      if (value !== null && !["string", "boolean"].includes(typeof value) && !(typeof value === "number" && Number.isFinite(value))) {
        throw new TechnasError("invalid_request", `the value of ${key} is a text, a number, true or false (null gives the default back)`);
      }
    }
    return settingsList(await call("PUT", path, { body: { values } }));
  }
  /**
   * What your code reads in `ctx.settings`: values changed WITHOUT deploying again. The next event carries them.
   * Each method returns every setting of the bot: `{ name, type, choices, default, value, isSet }`.
   */
  const settingsClient = Object.freeze({
    /** Each setting the bot declares: its type, its choices, its default, and the value in force now. */
    async list(name) {
      return settingsList(await call("GET", pathOf(name, "/settings")));
    },
    /**
     * Sets several at once (`{ images: "couleur" }`); null gives a setting back its default. Technas checks each value
     * against what the bot in service declares: an unknown setting or a value not allowed is refused (TechnasError
     * `invalid_function`, and nothing changes).
     */
    put: settingsPut,
    /** `t.functions.settings.set("anglais", "images", "couleur")`: the next event of the bot carries it. */
    async set(name, setting, value) {
      if (value === null || value === undefined) {
        throw new TechnasError("invalid_request", "a value to set: use settings.unset(...) to go back to the default");
      }
      return settingsPut(name, { [setting]: value });
    },
    /** Goes back to the default the bot declares. */
    async unset(name, setting) {
      return settingsPut(name, { [setting]: null });
    },
  });

  const LINK_ERRORS = {
    return_url_not_allowed: "this return URL is not on the list of your app: add this return URL in the Technas Console: app › API access › return URLs",
    channel_link_unavailable: "connecting an account with a link is not open yet for this channel: Technas opens it account by account",
  };
  async function askChannels(method, path, body) {
    try {
      return await call(method, path, body === undefined ? undefined : { body });
    } catch (error) {
      if (error instanceof TechnasError && Object.hasOwn(LINK_ERRORS, error.code)) error.message = LINK_ERRORS[error.code];
      throw error;
    }
  }
  const whole = (value) => (typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null);
  const accountOf = (x) => Object.freeze({ channel: String(x?.channel ?? ""), account: String(x?.account ?? ""),
    name: typeof x?.name === "string" && x.name ? x.name : null, function: String(x?.function ?? ""), open: x?.open === true,
    connectedAt: whole(x?.connected_at), quietAfterTeamReplyMin: whole(x?.quiet_after_team_reply_min),
    reference: typeof x?.reference === "string" && x.reference ? x.reference : null });
  const accountId = (account) => {
    if (typeof account !== "string" || !/^[0-9]{5,25}$/.test(account)) {
      throw new TechnasError("invalid_request", `account is the id Meta gives the account, digits only, as channels.list(name) gives it, received ${JSON.stringify(String(account).slice(0, 40))}`);
    }
    return account;
  };
  const quietMinutes = (quiet, channel) => {
    if (!(quiet instanceof Duration) || quiet.seconds > 24 * 3600 || quiet.seconds % 60) {
      throw new TechnasError("invalid_request", `quietAfterTeamReply is a Duration from 0 to 24 hours, counted to the minute: Duration.minutes(60), received ${String(quiet).slice(0, 40)}`);
    }
    if (linkChannel(channel) === "whatsapp") throw new TechnasError("invalid_request", "quietAfterTeamReply is for Instagram and Messenger");
    return quiet.minutes;
  };
  /**
   * Connect a WhatsApp number, an Instagram account or a Facebook page to a bot with a link, and list the accounts connected. Technas opens
   * this account by account. Until Meta has approved it, only the accounts that have a role on the app can accept.
   */
  const channelsClient = Object.freeze({
    /**
     * A link the owner of a WhatsApp number, of an Instagram account or of a Facebook page opens to connect it to the bot `name`.
     *
     *   const link = await t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: "https://example.com/connected" });
     *   link.url                                                  // send it to the owner of the account: they open it
     *
     * `returnUrl`: the page of yours the person lands on afterwards (`parseChannelReturn` reads what it receives). It must
     * be on the list of your app in the Technas Console (`return_url_not_allowed` otherwise). `expiresIn`: seconds, 300 to
     * 86,400. `channel_link_unavailable`: connecting with a link is not open yet for this channel.
     *
     * `reference` (Instagram and Messenger): whose account it is on your side, when one bot answers for many customers
     * of yours: `{ reference: "pro-42" }`, 1 to 64 characters among A-Z a-z 0-9 _ -. It comes back in
     * `message.receiver.reference`, in `bot.onChannelConnected` and in `list(name)`, never in an address. An account
     * already connected with another reference is refused (`ChannelLinkResult.TAKEN`) and nothing changes: `disconnect`
     * it first. Give an id of yours, never a name or a phone number.
     *
     * `quietAfterTeamReply` (Instagram and Messenger): when the owner answers a person themselves, in the inbox of
     * Instagram or Facebook, the bot stays silent for THIS person that long: `Duration.minutes(60)`, 0 to 24 hours.
     * Left out: a new account has 0 (the bot is never silent), an account connected again keeps its own.
     */
    async link(name, channel, { returnUrl, expiresIn, reference, quietAfterTeamReply } = {}) {
      const path = pathOf(name, `/channels/${linkChannel(channel)}/link`);
      const body = { return_url: returnUrlOf(returnUrl) };
      if (expiresIn !== undefined) {
        if (!Number.isInteger(expiresIn) || expiresIn < MIN_LINK_SECONDS || expiresIn > MAX_LINK_SECONDS) {
          throw new TechnasError("invalid_request", `expiresIn is a whole number of seconds from ${MIN_LINK_SECONDS} to ${MAX_LINK_SECONDS.toLocaleString("en-US")}, received ${String(expiresIn).slice(0, 40)}`);
        }
        body.expires_in = expiresIn;
      }
      if (reference !== undefined && reference !== null) {
        body.reference = referenceOf(reference);
        if (channel === "whatsapp") throw new TechnasError("invalid_request", "reference is for Instagram and Messenger: an app has one WhatsApp number, it needs none");
      }
      if (quietAfterTeamReply !== undefined && quietAfterTeamReply !== null) body.quiet_after_team_reply_min = quietMinutes(quietAfterTeamReply, channel);
      const d = await askChannels("POST", path, body);
      return Object.freeze({ url: String(d?.url ?? ""), expiresIn: whole(d?.expires_in) ?? 0, channel: String(d?.channel ?? ""), function: String(d?.function ?? "") });
    },
    /** The WhatsApp numbers, Instagram accounts and Facebook pages connected to the bot `name`. */
    async list(name) {
      const d = await askChannels("GET", pathOf(name, "/channels"));
      return (Array.isArray(d?.accounts) ? d.accounts : []).filter(isObject).map(accountOf);
    },
    /**
     * How long the bot `name` stays silent for a person after the owner of this connected account answered them:
     * `Duration.ZERO` to 24 hours. Instagram and Messenger. Returns the account as it is now; TechnasError `not_found`:
     * it is not connected to this bot.
     *
     *   await t.functions.channels.setQuietAfterTeamReply("accueil", Channel.INSTAGRAM, "17841400000000001", Duration.minutes(60));
     */
    async setQuietAfterTeamReply(name, channel, account, quiet) {
      const path = pathOf(name, `/channels/${linkChannel(channel)}/${accountId(account)}`);
      return accountOf(await askChannels("PUT", path, { quiet_after_team_reply_min: quietMinutes(quiet, channel) }));
    },
    /**
     * Disconnects one account from the bot `name`: it answers nothing there any more, and Technas forgets the access its
     * owner gave. `account`: the `account` of `list(name)`, or `message.receiver.id`.
     *
     *   await t.functions.channels.disconnect("accueil", Channel.INSTAGRAM, "17841400000000001");
     *
     * True when it was connected to THIS bot, false otherwise (nothing changes). The owner connects it again with a new
     * link; with another `reference`, nothing the bot kept of its conversations follows.
     */
    async disconnect(name, channel, account) {
      const where = linkChannel(channel);
      const id = accountId(account);
      try {
        return (await askChannels("DELETE", pathOf(name, `/channels/${where}/${id}`)))?.disconnected === true;
      } catch (error) {
        if (error instanceof TechnasError && error.status === 404) return false;
        throw error;
      }
    },
  });

  return {
    /** Connect a WhatsApp number, an Instagram account or a Facebook page to a bot with a link; list the accounts connected. */
    channels: channelsClient,

    /** True with a tps_test_ secret. */
    get testMode() {
      return secret().mode === "test";
    },

    /**
     * Puts the code of this folder in service, as a new version of the function named in technas.json.
     * The manifest is read from technas.json and from the Bot object, the dependencies of package.json
     * are installed in the archive, and the limits (10 MB, 5,000 files) are checked first: a wrong folder throws
     * TechnasError `invalid_function` with `defects` and nothing is sent. Can take up to a minute.
     * A bot built with `{ sdk: true }` reads `ctx.technas`: the secret of this client is then stored as
     * its secret TECHNAS_SECRET (when it is not there yet, or has changed), and `keyStored` says so.
     * `key: false` leaves that to you.
     * `note` says what this version changes (500 characters at most), for you and your team, never for the people who
     * write to the bot: `versions[].note` gives it back, and the Console shows it.
     * `track: Track.INTERNAL` or `Track.EXTERNAL` gives the version to the people of that test only: production does not
     * move, and `promote` then moves the same version up. Without `track`: production.
     */
    async deploy(directory = ".", { cache = true, key = true, note, track, onStep } = {}) {
      const named = track == null ? null : trackName(track);
      const said = versionNote(note);                       // before the packages are installed: a long note costs nothing
      const checked = await check(directory, { cache, onStep });
      const { manifest } = checked;
      const archive = checked.archive.toString("base64");
      const fn = hostedFunction(await staged(onStep, "send", { bytes: checked.bytes },
        () => call("PUT", pathOf(manifest.nom), { body: { manifest, archive, ...(said ? { note: said } : {}), ...(named ? { track: named } : {}) }, timeoutMs: DEPLOY_TIMEOUT_MS })));
      onStep?.("serve", "done", { version: fn.version });
      if (!checked.sdk) return fn;
      if (!key) return { ...fn, keyStored: false };
      // The bot uses ctx.technas: it connects with the key of this account, kept as one of its secrets.
      const fs = await import("node:fs");
      const path = await import("node:path");
      const { createHash } = await import("node:crypto");
      const value = resolveSecret(options.secret);
      const print = createHash("sha256").update(`${baseUrl}\0${fn.name}\0${value}`).digest("hex").slice(0, 32);
      const stamp = path.join(String(directory), LOCAL_DIRECTORY, "key");
      let known = "";
      try {
        known = fs.readFileSync(stamp, "utf8").trim();
      } catch { /* never stored from this folder */ }
      if (fn.secrets.includes(SDK_SECRET) && known === print) return { ...fn, keyStored: false };
      const d = await staged(onStep, "key", {}, () => call("PUT", pathOf(fn.name, "/secrets"), { body: { values: { [SDK_SECRET]: value } } }));
      try {
        fs.mkdirSync(path.dirname(stamp), { recursive: true });
        if (!fs.existsSync(path.join(path.dirname(stamp), ".gitignore"))) fs.writeFileSync(path.join(path.dirname(stamp), ".gitignore"), "*\n");
        fs.writeFileSync(stamp, `${print}\n`);   // a fingerprint, to know next time that the key has not changed: never the key
      } catch { /* a folder that cannot be written: the key is simply stored again next time */ }
      return { ...fn, secrets: stringList(d?.secrets).length ? stringList(d.secrets) : [...fn.secrets, SDK_SECRET], keyStored: true };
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

    /**
     * The tests of a bot: the version, the testers and the last 30 days of each, the link to share, and what the testers
     * wrote. TechnasError `tracks_closed` while Technas has not opened them for this bot.
     */
    async tracks(name) {
      return tracksOf(await call("GET", pathOf(name, "/tracks")));
    },

    /**
     * Moves the version of a test up, as it was tested: `promote("my_bot", Track.INTERNAL, Track.EXTERNAL)`, then
     * `promote("my_bot", Track.EXTERNAL, Track.PRODUCTION)`. No new deploy; `rollback` still goes back.
     */
    async promote(name, from, to) {
      const path = pathOf(name, "/promote");
      const [start, end] = [trackName(from, Track.INTERNAL, Track.EXTERNAL), trackName(to, Track.EXTERNAL, Track.PRODUCTION)];
      if (start === end) throw new TechnasError("invalid_request", "a version moves up: internal, external, production");
      return tracksOf(await call("POST", path, { body: { from: start, to: end }, timeoutMs: DEPLOY_TIMEOUT_MS }));
    },

    /**
     * Gives the internal test to these people (100 per call): a phone number with the country code, or the account of a
     * person of Technas Chat (`tc-` then a UUID, what `message.sender` gives there).
     */
    async addTesters(name, numbers) {
      const path = pathOf(name, "/tracks/internal/testers");
      const given = typeof numbers === "string" ? [numbers] : Array.isArray(numbers) ? [...numbers] : [];
      if (!given.length || given.length > MAX_TESTERS_PER_CALL || !given.every((one) => typeof one === "string" && (TESTER_NUMBER.test(one) || TECHNAS_CHAT_PERSON.test(one)))) {
        // The numbers are not echoed: they are people's.
        throw new TechnasError("invalid_request", `numbers is a list of 1 to ${MAX_TESTERS_PER_CALL} phone numbers with their country code, e.g. ["22890000000"], `
          + "or accounts of Technas Chat (tc- then a UUID)");
      }
      return tracksOf(await call("POST", path, { body: { numbers: given } }));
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

    settings: settingsClient,

    /** Payments taken in your bots (`technas/sales`): the switch of the Stars, the history, the receipts, refunds. */
    sales: Object.freeze({
      /** What the bot sells, and whether its Stars are on. */
      async get(name) {
        return botSales(await call("GET", pathOf(name, "/sales")));
      },
      /** Start selling in Telegram Stars in this bot. `stars_not_available`: Technas has not opened it yet. */
      async open(name) {
        return botSales(await call("PUT", pathOf(name, "/sales"), { body: { stars: true } }));
      },
      /** Stop: no new invoice, open ones are refused. What is already paid is still delivered. */
      async close(name) {
        return botSales(await call("PUT", pathOf(name, "/sales"), { body: { stars: false } }));
      },
      /**
       * Give the Stars of one sale back to the person: `sale.id` in `bot.onPaid`, `reference` in the history. Asked
       * twice, the person is refunded once. The bot receives `bot.onRefunded`.
       */
      async refund(name, sale) {
        const path = pathOf(name, "/sales");
        if (typeof sale !== "string" || !/^[0-9a-f]{32}$/.test(sale)) throw new TechnasError("sale_not_found", "a sale is named by the 32 characters of sale.id");
        return starSale(await call("POST", `${path}/${sale}/refund`, { body: {}, timeoutMs: 30_000 }));
      },
      /** The sales in Stars of this account, the latest first. `status`: "completed" or "refunded". */
      async history({ bot, status, limit = 50, cursor } = {}) {
        const query = new URLSearchParams(Object.entries({ bot, status, limit, cursor }).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)]));
        const d = await call("GET", `/v1/star-sales?${query}`);
        return { items: (Array.isArray(d?.items) ? d.items : []).filter(isObject).map(starSale), nextCursor: d?.next_cursor ?? null };
      },
      /** The receipt of one sale (its `id` in the history), the bytes of a PDF. It says Stars, never euros. */
      async receipt(sale, { language = "fr" } = {}) {
        if (typeof sale !== "string" || !/^[0-9a-f-]{36}$/.test(sale)) throw new TechnasError("star_sale_not_found", "a receipt is asked with the id of a sale of the history");
        return call("GET", `/v1/star-sales/${sale}/receipt.pdf?${new URLSearchParams({ lang: language })}`, { bytes: true });
      },
    }),

    /** The listing of a bot (`technas/listing`): what a store shows of it. Written here without deploying. */
    listing: Object.freeze({
      /** The listing Technas keeps for the bot (`listing` is null when it has none), its status, its wa.me link, the QR code of the link, and its page when Technas shows it. */
      async get(name) {
        return listingState(await call("GET", pathOf(name, "/listing")));
      },
      /** `t.functions.listing.put("anglais", new Listing({...}))`: replaces the one kept; its status does not change (a new listing is a draft). */
      async put(name, listing) {
        const path = pathOf(name, "/listing");
        if (!(listing instanceof Listing)) {
          throw new TechnasError("invalid_request", 'listing is a Listing: import { Listing } from "technas/listing", then t.functions.listing.put(name, new Listing({ slug, name, ... }))');
        }
        return listingState(await call("PUT", path, { body: { listing: listing.toWire() } }));
      },
      /** Remove the listing of the bot: its slug is free again. True when there was one. */
      async remove(name) {
        return Boolean((await call("DELETE", pathOf(name, "/listing")))?.removed);
      },
    }),

    /**
     * What your bots keep of ONE person (`ctx.profile`), by phone number: never a list of everyone. A person asks what
     * you keep of them (`export`), or to forget it (`erase`). The number is written with its country code; spaces, dots,
     * dashes and brackets are ignored, the `+` too.
     */
    profiles: Object.freeze({
      /** What the bot `name` keeps of this person: `{}` when it keeps nothing. */
      async get(name, number) {
        const path = pathOf(name, `/profiles/${profileNumber(number)}`);
        const d = await call("GET", path);
        return isObject(d?.profile) && !Array.isArray(d.profile) ? { ...d.profile } : {};
      },
      /** Forgets what the bot `name` keeps of this person. True when there was something. */
      async delete(name, number) {
        const path = pathOf(name, `/profiles/${profileNumber(number)}`);
        return (await call("DELETE", path))?.deleted === true;
      },
      /** What EACH bot of the app keeps of this person, `{ bot: profile }`: the answer to « what do you keep of me ». */
      async export(number) {
        const d = await call("GET", `/v1/profiles/${profileNumber(number)}`);
        return Object.fromEntries(Object.entries(isObject(d?.profiles) ? d.profiles : {})
          .filter(([, one]) => isObject(one) && !Array.isArray(one)).map(([bot, one]) => [String(bot), { ...one }]));
      },
      /** Forgets this person in every bot of the app. Returns the bots that kept something. */
      async erase(number) {
        const d = await call("DELETE", `/v1/profiles/${profileNumber(number)}`);
        return Array.isArray(d?.deleted) ? d.deleted.map(String) : [];
      },
    }),

    /** The last runs, most recent first: outcome, duration, and what the code logged. */
    async logs(name, { limit = 20 } = {}) {
      const path = pathOf(name, "/logs");
      if (!Number.isInteger(limit) || limit < 1) throw new TechnasError("invalid_request", "limit is a whole number, 1 or more");
      const d = await call("GET", `${path}?limit=${limit}`);
      return (d.logs ?? []).map((l) => ({ at: l.at ?? null, version: l.version ?? null, event: l.event ?? null,
        outcome: l.outcome ?? null, ms: l.ms ?? null, lines: String(l.lines ?? ""),
        // A request of a web app: its method, the route as declared (never the values of its parameters), the status answered.
        ...(typeof l.method === "string" ? { method: l.method, path: typeof l.path === "string" ? l.path : null, status: typeof l.status === "number" ? l.status : null } : {}) }));
    },

    /**
     * Runs the function once with this event, as WhatsApp would, and returns its answer. Sends nothing
     * to anyone. A code that crashes does not throw: read `ok` and `outcome`.
     * `track`: run the version of a test (`Track.INTERNAL`), not production.
     */
    async invoke(name, event, { track } = {}) {
      const path = pathOf(name, "/invoke");
      const named = track == null ? null : trackName(track);
      if (!isObject(event) || typeof event.type !== "string") {
        throw new TechnasError("invalid_request", "event is an object with a `type`: build it with messageEvent(\"42\"), toolEvent(...), callSpeechEvent(\"Bonjour\"), beforeReplyEvent(\"horaires\")…");
      }
      const d = await call("POST", path, { body: { event, ...(named ? { track: named } : {}) } });
      return { ok: Boolean(d.ok), outcome: d.outcome ?? null, version: d.version ?? null, ms: d.ms ?? null,
        response: d.response ?? null, logs: String(d.logs ?? "") };
    },

    /**
     * The messages your hosted bots may still answer and your credits: 20 included a month, then each message is paid
     * at the price of the country of the person (Meta's rate × 2). `toWire()` is the answer as Technas sent it.
     */
    async envelope() {
      return envelopeOf(await call("GET", "/v1/envelope"));
    },

    /** The countries the bot `name` serves, as they are in force: `{ allowed, blocked, maxPriceEur, message, setByYou }`. */
    async countries(name) {
      return countryRulesOf(await call("GET", pathOf(name, "/countries")));
    },

    /**
     * The countries the bot `name` serves, without deploying:
     * `setCountries("shop", new Allowed(Country.TG), new MaxPricePerMessage({ eur: 0.01 }))`. No rule: back to the code.
     * `{ refusalMessage: new CountryMessage("…{country}…") }` or `CountryMessage.silent()`: what a refused country gets.
     */
    async setCountries(name, ...rules) {
      const last = rules[rules.length - 1];
      const options = last && last.constructor === Object ? rules.pop() : {};
      if (!rules.length) return countryRulesOf(await call("PUT", pathOf(name, "/countries"), { body: { countries: null } }));
      const wire = countriesToWire(rules, options.refusalMessage ?? options.messageDeRefus ?? options.message);
      const body = {
        ...(wire.autorises ? { allowed: wire.autorises } : {}),
        ...(wire.interdits ? { blocked: wire.interdits } : {}),
        ...(wire.prix_max_ueur ? { max_price_per_message_eur: wire.prix_max_ueur / 1_000_000 } : {}),
        ...(wire.mot ? { message: wire.mot.silence ? { silent: true } : { text: wire.mot.texte, times: wire.mot.fois } } : {}),
      };
      return countryRulesOf(await call("PUT", pathOf(name, "/countries"), { body: { countries: body } }));
    },

    /** The most messages your bots answer in one day (1 to 1,000,000); null: back to 20. */
    async setDailyCap(messages) {
      if (messages !== null && !(Number.isInteger(messages) && messages >= 1 && messages <= 1_000_000)) {
        throw new RangeError("setDailyCap(messages) is a whole number from 1 to 1,000,000, or null.");
      }
      return envelopeOf(await call("PUT", "/v1/envelope", { body: { daily_cap: messages } }));
    },

    /** The thresholds where the Console, the e-mail and the WhatsApp of your team tell you: `setAlerts(Threshold.percent(20))`. */
    async setAlerts(...thresholds) {
      if (thresholds.length > 5 || !thresholds.every((t) => t instanceof Threshold)) {
        throw new TypeError("setAlerts(Threshold.percent(20), ...): up to five Threshold objects, never a number or a plain object.");
      }
      return envelopeOf(await call("PUT", "/v1/envelope", { body: { alerts: thresholds.length ? thresholds.map((t) => t.toApi()) : null } }));
    },

    /** The automatic top-up (`new AutoTopUp({ threshold, amountEur, monthlyCapEur })`), or null to stop it. */
    async setAutoTopUp(topUp) {
      if (topUp !== null && !(topUp instanceof AutoTopUp)) throw new TypeError("setAutoTopUp(new AutoTopUp({ threshold, amountEur, monthlyCapEur })) or null.");
      return envelopeOf(await call("PUT", "/v1/envelope", { body: { auto_top_up: topUp ? topUp.toApi() : null } }));
    },

    /** What ONE message costs to a country: `messagePrice({ country: "TG" })` or `{ number: "+228…" }`, `category` (service by default). */
    async messagePrice({ country, number, category = "service" } = {}) {
      if (!country === !number) throw new TypeError("messagePrice({ country: \"TG\" }) or messagePrice({ number: \"+228…\" }): one of the two.");
      const q = new URLSearchParams({ category, ...(country ? { country } : { number }) });
      const d = await call("GET", `/v1/envelope/prices?${q}`);
      return Object.freeze({ ...priceOf(d), category: d?.category ?? category, priceEur: d?.price_eur_per_message ?? null });
    },

    /** The price of one message for every country (Meta's rate × 2). */
    async messagePrices() {
      const raw = await call("GET", "/v1/envelope/prices");
      const d = isObject(raw) ? raw : {};
      return Object.freeze({ rateCard: d.rate_card ?? null, nextRateCard: d.next_rate_card ?? null, multiplier: d.multiplier ?? null,
        countries: Object.freeze((d.countries ?? []).map(priceOf)), ownNumber: ownNumberOf(d.own_number) });
    },

    /**
     * Gone: packs of messages by zone no longer exist. Each message past the 20 included a month is paid from your
     * credits at the price of its country (`messagePrice`). Always throws TechnasError `gone`; nothing is called nor paid.
     */
    async buyPack(_zone, _reference) {
      throw new TechnasError("gone", "Packs are gone: each message past the 20 included a month is paid from your credits at "
        + "the price of its country (t.functions.messagePrice({ country: \"TG\" })).");
    },

    /**
     * Who was handed to your team, one entry per person, most recent first: `Handoff` objects (`.number`, `.at`,
     * `.by`, `.said`, `.silentFor`, `.waiting`, `.since`). With them: `pauseS`, how long the bot stays silent after
     * a hand-off, in seconds, and `team`, true when an e-mail address is declared on the account (false: nobody
     * is told). `toWire()` is the answer as Technas sent it.
     */
    async handoffs() {
      const d = await call("GET", "/v1/handoffs");
      const wire = isObject(d) ? d : {};
      return Object.freeze({
        handoffs: Object.freeze((Array.isArray(wire.handoffs) ? wire.handoffs : []).map((one) => new Handoff(one))),
        pauseS: typeof wire.pause_s === "number" ? wire.pause_s : null,
        team: Boolean(wire.team),
        toWire: () => structuredClone(wire),
      });
    },

    /**
     * Gives the conversation of this person back to the bot: it answers again. `number`: with or without "+".
     * True when the bot was silent for this person; false when it was already answering.
     */
    async handBack(number) {
      const d = await call("DELETE", `/v1/handoffs/${numberOf(number)}`);
      return d?.returned === true;
    },

    /** Gives every conversation back to the bot. Returns how many people it answers again. */
    async handBackAll() {
      const d = await call("DELETE", "/v1/handoffs");
      return typeof d?.returned === "number" ? d.returned : 0;
    },
  };
}


function countryRulesOf(raw) {
  const force = raw?.in_force ?? {};
  return Object.freeze({
    allowed: Object.freeze((force.allowed ?? []).filter((c) => Country[c]).map((c) => Country[c])),
    blocked: Object.freeze((force.blocked ?? []).filter((c) => Country[c]).map((c) => Country[c])),
    maxPriceEur: typeof force.max_price_per_message_eur === "number" ? force.max_price_per_message_eur : null,
    // A CountryMessage, CountryMessage.silent(), or null: the apology of Technas.
    message: force.message?.silent === true ? CountryMessage.silent()
      : force.message?.text ? new CountryMessage(force.message.text, { times: force.message.times ?? 1 }) : null,
    setByYou: raw?.set != null,
  });
}
