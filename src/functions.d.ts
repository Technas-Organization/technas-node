import type { LimitReached, TechnasError } from "./whatsapp.js";
import type { Allowed, AutoTopUp, Blocked, CountryCode, CountryMessage, LimitMessage, MaxPricePerMessage, Threshold } from "./limits.js";

import type { Duration, TrackName } from "./bot.mjs";

export { LimitReached, TechnasError };
export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;
/** The manifest file, at the root of the folder you deploy: `technas.json`. */
export declare const MANIFEST: string;
/** The limits of the archive, checked before any call: 10 MB zipped, 50 MB unpacked, 5,000 files. */
export declare const MAX_ARCHIVE_BYTES: number;
export declare const MAX_UNPACKED_BYTES: number;
export declare const MAX_FILES: number;
/** Loading a bot to read its manifest, or one local run, is cut after this long (milliseconds). */
export declare const LOAD_TIMEOUT_MS: number;
/** Installing the dependencies of package.json is cut after this long (milliseconds). */
export declare const INSTALL_TIMEOUT_MS: number;
/** `.technas`: where `run` keeps the memory of local conversations and where installed dependencies are cached. Never in the archive. */
export declare const LOCAL_DIRECTORY: string;
export declare const RUNTIMES: readonly ["python", "node"];
/** A written message, one event per channel: what a bot with `bot.onMessage` receives (`new Bot(name, { channels: [...] })`). */
export declare const MESSAGE_EVENTS: readonly ["whatsapp.message", "instagram.message", "messenger.message", "telegram.message", "technas_chat.message"];
export declare const EVENTS: readonly ["whatsapp.message", "instagram.message", "messenger.message", "telegram.message", "technas_chat.message", "connector.tool", "call.start", "call.speech", "call.keys", "call.end",
  "ai.before_reply", "ai.tool_call", "ai.after_reply", "ai.unknown", "task.due", "task.callback", "whatsapp.status", "channel.connected", "account.changed", "schedule.run", "web.request"];
/** A reminder asked with `ctx.later`: what a bot with `bot.onDue` receives. */
export declare const DUE_EVENT: "task.due";
/** A return address asked with `ctx.callback` was called, or expired: what a bot with `bot.onCallback` receives. */
export declare const CALLBACK_EVENT: "task.callback";
/** Meta tells how a tracked message went (`Reply.track(key)`): what a bot with `bot.onStatus` receives. */
export declare const STATUS_EVENT: "whatsapp.status";
/** A scheduled task is due (`bot.onSchedule`): what a bot with `planifiees` receives. */
export declare const SCHEDULE_EVENT: "schedule.run";
/** The statuses Meta sends. `read` never comes when the person turned read receipts off: never wait for it. */
export declare const STATUSES: readonly ["sent", "delivered", "read", "failed"];
/** An event Technas sends to a function. A function receives only the events its manifest declares. */
export type FunctionEventType = (typeof EVENTS)[number];
/** What Technas tells a bot about its limits: the envelope of the account, a limit reached, a limit of calls nearly reached. */
export declare const LIMIT_EVENTS: readonly ["envelope.threshold", "limit.reached", "limit.near"];
/** A payment in Telegram Stars, received or given back: what a bot with `bot.onPaid` or `bot.onRefunded` receives. */
export declare const SALE_EVENTS: readonly ["sale.paid", "sale.refunded"];
export declare const LIMIT_EVENT: "limit.reached";
export declare const LIMIT_NEAR_EVENT: "limit.near";
/** The event of a web app (`technas/web`): one request, answered with JSON. Never mixed with the events of a bot. */
export declare const WEB_EVENT: "web.request";
/** In the manifest of a bot that asks for the live stream of its calls (`bot.callStream`). No bot receives it. */
export declare const STREAM_EVENT: "call.stream";
/** An image shown in the video of a call by the bot (`bot.callShow()`): listed in `evenements` to ask for it, never received as an event. */
export declare const SHOW_EVENT: "call.show";
/** The groups of Technas Chat (`bot.groupChats()`): listed in `evenements` to ask for them, never received as an event. */
export declare const GROUPS_EVENT: "technas_chat.groups";
/** The calls of a group of Technas Chat (`bot.groupCalls()`): listed in `evenements` to ask for them, never received as an event. */
export declare const GROUP_CALLS_EVENT: "technas_chat.group_calls";
/** The methods a route of a web app answers. */
export declare const WEB_METHODS: readonly ["GET", "POST", "PUT", "PATCH", "DELETE"];
export type WebMethod = (typeof WEB_METHODS)[number];
/** The port `technas run --web` listens on when none is given: 8787. */
export declare const WEB_PORT: number;
export declare const DEPLOY_TIMEOUT_MS: number;

// ---- The wire format ---------------------------------------------------------------------------------
// With the objects of `technas/bot` you write none of this: the Bot object reads and writes it. These
// types describe what travels, for a bare `handle(event, ctx)` and a complete technas.json (0.5.0 style).

/** A tool the AI of a flow may call. It reaches your code as a `connector.tool` event. */
export interface FunctionTool {
  /** A lowercase letter, then 1 to 31 lowercase letters, digits or underscores. The model sees `fn__<nom>`. */
  nom: string;
  /** The AI reads it to know when to call the tool. */
  description: string;
  /** A JSON Schema object describing the arguments. */
  parametres?: Record<string, unknown>;
}

/**
 * The manifest `deploy` sends. Keys in French, like the flows. With a Bot object, `technas.json` holds
 * only `runtime` and `entree`: the rest is read from the object. Without one, `nom` is required too.
 */
export interface FunctionManifest {
  /** A lowercase letter, then 1 to 31 lowercase letters, digits or underscores. */
  nom: string;
  runtime: "python" | "node";
  /** The file that exports `handle`, at the root of the folder: `bot.py` or `bot.mjs`. */
  entree: string;
  /** Default: `["whatsapp.message"]`. `call.start`, `call.keys` and `call.end` need `call.speech`, unless `appels` is `{ "mode": "ia" }`. */
  evenements?: FunctionEventType[];
  outils?: FunctionTool[];
  /** Seconds, 1 to 30, and 6 at most with `outils` or with a `call.*` or `ai.*` event. Default 3. */
  delai_s?: number;
  /** Fixed at 128: leave it out. */
  memoire_mo?: number;
  /** IANA time zone of the conversations, e.g. `Africa/Lome`. Default: read from the person's number, else UTC. */
  fuseau?: string | null;
  /** `fr` or `fr-FR`. */
  langue?: string | null;
  /** The hosts your code calls, e.g. `["api.example.com"]`. Outbound network is open: declare them all the same. */
  reseau?: string[];
  /** The sentence sent when the code crashes, is too slow or answers wrong: the bot never stays silent. */
  repli?: string;
  /** 1 to 2,000 characters, added AFTER the instructions of the Technas AI, never in their place. Kept secret like ours. */
  consignes?: string;
  /** `true`: the bot reads the files people send. Without it no file is kept nor sent to the code. */
  medias?: boolean;
  /**
   * Who is told at each hand-off: an e-mail address (254 characters at most) and/or a WhatsApp number (8 to 15
   * digits, no `+`), one at least; `avis`: "le_premier" (WhatsApp first, else the e-mail), left out for "les_deux".
   * `silence_min`: the minutes the bot stays silent after a hand-off (0 to 1440; 0: never), left out for the default.
   * `{ email }` alone stays valid. Without it the owner of the account is told by e-mail.
   */
  equipe?: { email?: string; whatsapp?: string; avis?: "les_deux" | "le_premier"; silence_min?: number };
  /**
   * A web app (written by the App object of `technas/web`): 1 to 20 routes, and the sites whose pages may read
   * the answers from a browser (5 addresses at most, or `["*"]` alone). Goes with `evenements: ["web.request"]`
   * and with nothing of a bot: no other event, no tool.
   */
  web?: { routes: Array<{ method: WebMethod; path: string }>; origines?: string[] };
}

/** A `web.request` event: one request of a visitor, as a web app receives it. */
export interface WebRequestEvent {
  type: "web.request";
  /** A random id for this request. */
  id?: string;
  method: WebMethod;
  path: string;
  /** One text per key (the last one wins). */
  query?: Record<string, string>;
  /** Three headers, no more: accept-language, content-type, user-agent. */
  headers?: Record<string, string>;
  /** The JSON already read (an object or a list), or null. */
  body?: unknown;
  /** An opaque id, the same for one visitor during one day. Never an address. */
  visitor?: string;
  /** The site the request comes from when it is one of the origins of the app, else null. */
  origin?: string | null;
  language?: string | null;
  timezone?: string;
  now?: number;
}

/** What a web app answers: a status from 200 to 599 (never 204 nor 304) and JSON (null allowed), 64 KB at most. Nothing else. */
export interface WebReply {
  status: number;
  json: unknown;
}

/** A file a person sent, as it travels. `url`: a signed link that lives until `expires` (epoch seconds). */
export interface MediaWire {
  kind: "image" | "audio" | "video" | "document" | "sticker";
  mime: string;
  /** Bytes. */
  size: number;
  name: string | null;
  url: string;
  expires: number | null;
}

/** A person wrote to the bot. Your code answers with `MessageReply`. */
export interface MessageEvent {
  /** `instagram.message` and `messenger.message`: only for a bot that declares the channel. `from` is then an id (`instagram-…`), never a phone number. */
  type: (typeof MESSAGE_EVENTS)[number];
  /** Where the message comes from. */
  channel?: "whatsapp" | (string & {});
  /** The id of the message, or null. */
  id?: string | null;
  /** What the person wrote. With a file: its caption, or "". */
  text: string;
  /** The file the person sent, or null. Only for a bot whose manifest says `medias: true`. */
  media?: MediaWire | null;
  /** Why the file is not in `media`; null when there was no file, or when it came. */
  media_refused?: "too_large" | "unavailable" | null;
  /** The message the person answers, or null. */
  reply_to?: { id: string } | null;
  /** The place the person shared, or null. */
  location?: { latitude: number; longitude: number } | null;
  /** The id of the choice the person picked, or null. */
  choice?: string | null;
  /** The person's number, digits only. */
  from: string;
  name?: string;
  /** The country of the number, two letters (`TG`), or null. */
  country?: string | null;
  /** The language of the manifest, or null. */
  language?: string | null;
  /** IANA: the manifest's, else read from the number, else `UTC`. */
  timezone?: string;
  /** Epoch seconds. */
  now?: number;
  /** Until when a free message may still go to this person (24 hours less 15 minutes), epoch seconds; null once closed. */
  reply_window_until?: number | null;
  /** The memory of the conversation: `{}` at the start. */
  state?: Record<string, unknown>;
}

/** The AI of the flow calls one of your tools. Your code answers with `ToolReply`. */
export interface ToolEvent {
  type: "connector.tool";
  outil: string;
  arguments: Record<string, unknown>;
  from: string;
}

/** What every event of a conversation carries, beside its own fields. Technas fills them in. */
export interface EventCommon {
  /** The person's number, digits only. */
  from: string;
  country?: string | null;
  language?: string | null;
  timezone?: string;
  /** Epoch seconds. */
  now?: number;
  /**
   * In an event of a call, for a bot whose manifest lists "call.show" (`bot.callShow()`): true when this call can show
   * an image (a video call on Technas Chat). The answer may then carry `montrer`.
   */
  can_show?: boolean;
  /** The memory of the conversation: the same for written messages, calls and the steps around the AI. */
  state?: Record<string, unknown>;
}

/** A person calls the number. Your code answers with `{ dire }`: the greeting, 3 to 400 characters. */
export interface CallStartEvent extends EventCommon {
  type: "call.start";
  /** Where the call takes place. Left out by an older Technas: "whatsapp". On "phone", `from` is the number in digits, or "tel-anonyme-…" when it is hidden. */
  channel?: "whatsapp" | "phone" | "technas_chat" | (string & {});
  /** The id of the call, opaque. */
  call?: string;
  /**
   * For a bot that declares `flux` (`bot.callStream`): the live stream of this call. The bot gives `url` and `secret`
   * to its server, which opens the WebSocket with `Authorization: Bearer <secret>`. Never log the secret.
   */
  stream?: CallStreamOffer;
}

/** The live stream of a call, as `call.start` offers it. */
export interface CallStreamOffer {
  id: string;
  url: string;
  secret: string;
  audio: boolean;
  video: boolean;
  images_par_s: number;
  /**
   * What the server of the bot may send into this call, for a bot whose manifest carries `flux.entrant`
   * (`bot.callStream({ sendAudio, sendVideo })`). Left out for a bot that declares neither: read it as false and false.
   */
  send?: { audio: boolean; video: boolean };
}

/** The caller said something. Your code answers with `CallSpeechReply`. */
export interface CallSpeechEvent extends EventCommon {
  type: "call.speech";
  /** Where the call takes place. Left out by an older Technas: "whatsapp". On "phone", `from` is the number in digits, or "tel-anonyme-…" when it is hidden. */
  channel?: "whatsapp" | "phone" | "technas_chat" | (string & {});
  call?: string;
  /** What the caller just said, 1,000 characters at most. */
  text: string;
  turn?: number;
  /** Seconds since the call started. */
  elapsed?: number;
}

/** The caller pressed keys on the phone. Your code answers with `CallSpeechReply`, as for `call.speech`. */
export interface CallKeysEvent extends EventCommon {
  type: "call.keys";
  /** Where the call takes place. Left out by an older Technas: "whatsapp". On "phone", `from` is the number in digits, or "tel-anonyme-…" when it is hidden. */
  channel?: "whatsapp" | "phone" | "technas_chat" | (string & {});
  call?: string;
  /** The keys pressed, among 0-9, * and #, without the # that ends them ("" for a # alone). 32 at most. */
  keys: string;
  /** How they ended: "terminator" (the caller pressed #), "timeout" (3 seconds without a key) or "max" (32 keys). */
  end?: "terminator" | "timeout" | "max";
  /** The same counter as `call.speech`: a spoken turn and keys are one turn each. */
  turn?: number;
  elapsed?: number;
}

/**
 * A reminder asked with `plus_tard` (`ctx.later`) is due. Your code answers as to a message, and `actions` may be
 * empty: nothing is sent. `etat` is kept even when `can_reply` is false.
 */
export interface DueEvent extends EventCommon {
  type: "task.due";
  channel?: string;
  task?: string;
  /** What the reminder carried: plain JSON, 4,096 bytes at most. */
  data?: unknown;
  /** The key it was asked with (`cle`), or absent. */
  key?: string | null;
  /** Its place in the chain, 1 to 100. */
  attempt?: number;
  /** 0, then 1 and 2 when Technas plays it again after the code failed. */
  retry?: number;
  scheduled?: number;
  due?: number;
  late?: number;
  can_reply?: boolean;
  reply_window_s?: number;
  /** Until when a free message may still go to this person, epoch seconds; null once closed. */
  reply_window_until?: number | null;
  blocked?: "window_closed" | "handed_over" | null;
  origin_id?: string | null;
  name?: string;
}

/**
 * A return address claimed with `retours` (`ctx.callback`) was called by a server, or expired. Your code answers as
 * to `task.due`. `body` and `received` are null when `expired` is true.
 */
export interface CallbackEvent extends EventCommon {
  type: "task.callback";
  channel?: string;
  task?: string;
  /** What `ctx.callback({ data })` gave: plain JSON, 4,096 bytes at most. */
  data?: unknown;
  /** The JSON body the server sent, 16 KB at most, or null. */
  body?: unknown;
  expired?: boolean;
  expires?: number;
  received?: number | null;
  /** The key it was asked with (`cle`), or absent. */
  key?: string | null;
  /** Its place in the chain of reminders and return addresses, 1 to 100. */
  attempt?: number;
  /** 0, then 1 and 2 when Technas plays it again after the code failed. */
  retry?: number;
  scheduled?: number;
  can_reply?: boolean;
  reply_window_s?: number;
  /** Until when a free message may still go to this person, epoch seconds; null once closed. */
  reply_window_until?: number | null;
  blocked?: "window_closed" | "handed_over" | null;
  origin_id?: string | null;
  name?: string;
}

/**
 * Meta says what became of the LAST message of a reply sent with `.track(key)`. Your code answers `{}` or `{ etat }`:
 * nothing is sent to the person. `read` may never come (read receipts off): never wait for it.
 */
/** A WhatsApp number, an Instagram account or a Facebook page was just connected with a link. Nobody wrote. */
export interface AccountChangedEvent {
  type: "account.changed";
  change: "linked" | "unlinked" | "cancelled";
  channel: string;
  account_id: string;
  /** What this conversation has now. */
  account?: { id: string | null; linked: boolean; channels: string[] };
  from: string;
  state?: Record<string, unknown>;
  profile?: Record<string, unknown> | null;
}
export interface ChannelConnectedEvent {
  type: "channel.connected";
  channel: "instagram" | "messenger";
  account: { id: string; name: string };
}

export interface StatusEvent extends EventCommon {
  type: "whatsapp.status";
  channel?: "whatsapp";
  /** The id Meta gave the message (`wamid.…`). */
  id?: string;
  /** What `.track(key)` gave. */
  key?: string | null;
  status?: "sent" | "delivered" | "read" | "failed";
  /** When Meta saw it, epoch seconds. */
  at?: number;
  /** When Technas sent the message, epoch seconds. */
  sent_at?: number;
  /** With "failed" only: Meta's code and title (131047: the 24 hours were over). */
  error?: { code: number | null; title: string | null } | null;
  reply_window_until?: number | null;
  name?: string;
}

/**
 * An image of the camera of the caller, during a video call. Your code answers {} (nothing to say, the usual case) or
 * `{ dire, fin? }`: `dire` is 1 to 600 characters, `fin` is "raccrocher" only.
 */
export interface CallVideoEvent extends EventCommon {
  type: "call.video";
  call?: string;
  /** One JPEG of the camera: `data` in base64. */
  image: { data: string; mime: string; width: number; height: number } | null;
  /** Seconds since the call started when the image was taken. */
  at?: number;
  turn?: number;
  elapsed?: number;
}

/** The caller turned the camera off, or back on, during a video call. Your code answers as for `call.video`. */
export interface CallCameraEvent extends EventCommon {
  type: "call.camera";
  call?: string;
  /** `on`: false when the caller turned the camera off, true when it is back on. */
  camera: { on: boolean };
  /** Seconds since the call started when the camera changed. */
  at?: number;
  turn?: number;
  elapsed?: number;
}

/** The caller muted the microphone, or opened it again, during a call, audio or video. Your code answers as for `call.camera`. */
export interface CallMicrophoneEvent extends EventCommon {
  type: "call.microphone";
  call?: string;
  /** `on`: false when the caller muted the microphone, true when it is back on. */
  microphone: { on: boolean };
  /** Seconds since the call started when the microphone changed. */
  at?: number;
  turn?: number;
  elapsed?: number;
}

/** The caller cut the assistant off, by speaking over it or with a key. Your code answers as for `call.microphone`. */
export interface CallInterruptedEvent extends EventCommon {
  type: "call.interrupted";
  call?: string;
  /** Seconds since the call started when the caller cut the assistant off. */
  at?: number;
  turn?: number;
  elapsed?: number;
}

/** What becomes of the live stream of a call. Your code answers as for `call.interrupted`. */
export interface CallStreamStateEvent extends EventCommon {
  type: "call.stream_state";
  call?: string;
  /** `reason` and `duration` (seconds) go with `disconnected` and `stopped`, `resumed` with `connected`. */
  stream: { state: "connected" | "disconnected" | "refused" | "stopped"; reason?: "closed" | "lost" | "too_large" | "stopped" | "closed_by_bot"; duration?: number; resumed?: boolean };
  turn?: number;
  elapsed?: number;
}

/** The call is over. Your code answers with `CallEndReply` (an empty object is fine). */
export interface CallEndEvent extends EventCommon {
  type: "call.end";
  /** Where the call takes place. Left out by an older Technas: "whatsapp". On "phone", `from` is the number in digits, or "tel-anonyme-…" when it is hidden. */
  channel?: "whatsapp" | "phone" | "technas_chat" | (string & {});
  call?: string;
  reason?: "hangup" | "silence" | "bot" | "handoff" | "limit" | "error";
  duration?: number;
  turns?: number;
  /** The last 40 lines, 300 characters each. */
  transcript?: Array<{ who: "caller" | "bot"; text: string }>;
}

/** Before the Technas AI answers. Your code answers with `HookReply`. */
export interface BeforeReplyEvent extends EventCommon {
  type: "ai.before_reply";
  text: string;
}

/** The Technas AI is about to call a tool. Your code answers with `ToolCallReply`. */
export interface ToolCallEvent extends EventCommon {
  type: "ai.tool_call";
  /** The name of your tool without prefix, or the full name of a tool of a Technas connector. */
  tool: string;
  arguments?: Record<string, unknown>;
  /** What the person asked. */
  text?: string;
}

/** The Technas AI wrote its answer. Your code answers with `HookReply`. */
export interface AfterReplyEvent extends EventCommon {
  type: "ai.after_reply";
  /** What the person asked. */
  text?: string;
  /** The answer of the AI. */
  reply: string;
  tools?: string[];
}

/** The Technas AI does not answer. Your code answers with `HookReply`. */
export interface UnknownEvent extends EventCommon {
  type: "ai.unknown";
  text: string;
  reason?: "unknown" | "unavailable" | "no_credits" | "off";
}

/**
 * A scheduled task runs (`bot.onSchedule`). Nobody wrote: no `from`, no `state`, no `profile`. Your code answers `{}`
 * or `{ envois: [{ a: "<number>", actions: [...] }] }`: 50 people at most, each once, never a hand-off.
 */
export interface ScheduleEvent {
  type: "schedule.run";
  /** The name of the task. */
  schedule?: string;
  /** The same for the tries of one run: "morning-1797321600". */
  run?: string;
  /** The time it was due, epoch seconds. */
  scheduled?: number;
  /** The cron expression of the task. */
  cron?: string;
  /** Seconds it is played late. */
  late?: number;
  /** 0, then 1 and 2 when Technas plays it again after a failure. */
  retry?: number;
  language?: string | null;
  /** The time zone of the task. */
  timezone?: string;
  /** Epoch seconds. */
  now?: number;
}

export type FunctionEvent = WebRequestEvent | MessageEvent | ToolEvent | CallStartEvent | CallSpeechEvent | CallKeysEvent | CallVideoEvent | CallCameraEvent | CallMicrophoneEvent | CallInterruptedEvent | CallStreamStateEvent | CallEndEvent
  | BeforeReplyEvent | ToolCallEvent | AfterReplyEvent | UnknownEvent | DueEvent | CallbackEvent | StatusEvent | ScheduleEvent | ChannelConnectedEvent | AccountChangedEvent;

type MemoryKey = {
  /** Replaces the memory of the conversation. `null` forgets it; absent leaves it. */
  etat?: Record<string, unknown> | null;
};
type CallAction = Extract<ReplyAction, { type: "texte" | "lien" | "media" }>;
type QuoteKey = {
  /** The id of the message the first message of the reply quotes. 200 characters at most. */
  citer?: string;
};

/** `dire`: what the voice says, 1 to 600 characters. `fin`: hang up, or end the call and tell the team. `actions`: 3 texts, links or media at most. */
export type CallSpeechReply = MemoryKey & ShowKey & CloseStreamKey & { dire: string; fin?: "raccrocher" | "humain"; actions?: CallAction[] };
export type CallStartReply = MemoryKey & ShowKey & CloseStreamKey & { dire: string };
/** `flux: "fermer"` ends the live stream of the call (`stream.close()`). On every answer of a call but the one of `call.end`. */
export type CloseStreamKey = { flux?: "fermer" };
/**
 * `montrer`: for a bot whose manifest lists "call.show", the image shown in the video of the call (`secondes`: 1 to 600,
 * left out: until the next one), the canvas Technas draws there (`canevas`, built by `technas/canvas`; never with `url`),
 * or false to take it away. On every answer of a call but the one of `call.end`.
 */
export type ShowKey = { montrer?: { url: string; secondes?: number } | { canevas: { largeur: number; hauteur: number; fond: string; elements: Array<{ type: string } & Record<string, unknown>> }; secondes?: number } | false };
export type CallEndReply = MemoryKey & { actions?: CallAction[] };
/** `passer: true` lets Technas go on; `actions` (1 to 5, no `choix`) answers in its place. */
export type HookReply = MemoryKey & ({ passer: true } | ({ actions: Array<Exclude<ReplyAction, { type: "choix" }>> } & QuoteKey));
export type ToolCallReply = MemoryKey & ({ decision: "permettre" } | { decision: "refuser"; raison: string } | { decision: "modifier"; arguments: Record<string, unknown> });

export type ReplyAction =
  | { type: "texte"; texte: string }
  /** 2 links at most per reply. `bouton`: 20 characters at most. `url`: https:// only. */
  | { type: "lien"; texte: string; bouton: string; url: string }
  /** A file sent by its https address. 3 at most per reply. `legende`: 1,000 characters at most, not for an audio. `nom`: for a document. */
  | { type: "media"; genre: "image" | "audio" | "video" | "document" | "sticker"; url: string; legende?: string; nom?: string }
  /** Hands the conversation to a person of your team. */
  | { type: "humain"; texte: string }
  /** 1 to 3 buttons, always the last action. `id`: 1 to 40 lowercase letters, digits or underscores. `titre`: 20 characters at most. */
  | { type: "choix"; texte: string; options: Array<{ id: string; titre: string }> };

/** 1 to 5 actions. */
export interface MessageReply {
  actions: ReplyAction[];
  /** Replaces the memory of the conversation (4,096 bytes as JSON, kept one day). `null` forgets it; absent leaves it. */
  etat?: Record<string, unknown> | null;
  /** The id of the message the first message of the reply quotes. */
  citer?: string;
  /** `.track(key)`: Meta's statuses of the LAST message of this reply reach `whatsapp.status` with this key. 1 to 64 characters among A-Z a-z 0-9 _ . : - */
  suivre?: string;
}

/** The answer to `whatsapp.status`: the memory only, nothing is sent to the person. */
export type StatusReply = MemoryKey;

export interface ToolReply {
  contenu: string | Record<string, unknown> | unknown[];
  liens?: Array<{ texte: string; bouton: string; url: string }>;
}

/** The second argument of a bare `handle`. A Bot object wraps it in the `Context` of `technas/bot`. */
export interface FunctionContext {
  /** What `secrets.put` (or `technas secrets set`) stored. */
  secrets: Record<string, string>;
  /** Shown by `logs` and `invoke`. */
  log(...values: unknown[]): void;
  /** Milliseconds since 1970 (node). */
  deadline: number;
  function: string;
  version: number;
}

// ---- Responses ----------------------------------------------------------------------------------

export interface FunctionVersion {
  version: number;
  digest: string | null;
  /** Epoch seconds. */
  createdAt: number | null;
  /** The one in service. */
  active: boolean;
  /** What this version changes, as written with `deploy(dir, { note })` or in the Console. Never sent to a person. */
  note: string | null;
}

/** The numbers one call adds to the internal test, at most: 100. */
export declare const MAX_TESTERS_PER_CALL: number;

/** A person of a test. */
export interface Tester {
  id: string;
  /** Only for the internal test, whose numbers you wrote. */
  number: string | null;
  /** The last two digits of a person who came by the link. */
  endsWith: string | null;
  /** Epoch seconds. */
  since: number | null;
}

/** A test, internal or external: its version, its testers and its limits. */
export interface TestTrack {
  version: number | null;
  testers: Tester[];
  maxTesters: number | null;
  creditsPerDay: number | null;
  /** The last 30 days. */
  stats: { messages: number; replies: number; failures: number; credits: number; activeTesters: number };
  /** External only: whether the link still takes new people. */
  open: boolean | null;
  /** External only: when the test ends, in epoch seconds. */
  endsAt: number | null;
  ended: boolean;
  /** External only: the link to share, or null when the bot has none; a person may also write `test <code>`. */
  link: string | null;
  code: string | null;
}

/** What a tester wrote to you with « feedback: … ». Never says who. */
export interface Feedback {
  text: string;
  track: TrackName | null;
  version: number | null;
  /** Epoch seconds. */
  at: number | null;
}

/** The tests of a bot and its production (`t.functions.tracks(name)`). */
export interface Tracks {
  internal: TestTrack;
  external: TestTrack;
  /** The version everyone else gets. Null: only testers can use the bot. */
  production: number | null;
  feedback: Feedback[];
}

/** The version each track serves. Null: no version there. */
export type FunctionTracks = Record<TrackName, number | null>;

/** Where a listing stands. Born a `DRAFT`; `PREVIEW`: Technas lets its page be seen by its link, unlisted. Nothing in the SDK changes a status. */
export declare const ListingStatus: { readonly DRAFT: "draft"; readonly PREVIEW: "preview" };
export type ListingStatus = (typeof ListingStatus)[keyof typeof ListingStatus];

/** What a hosted bot sells, and whether its Telegram Stars are on. `canEnable` false: Technas has not opened them yet. */
export interface BotSales {
  stars: boolean;
  canEnable: boolean;
  products: Array<{ id: string; name: string; description: string; kind: "digital" | "object" | "appointment"; stars: number | null; photo: string | null }>;
  support: string | null;
  terms: string | null;
}

/** A payment in Telegram Stars. `amount` is a number of Stars, never euros: they are on the balance of the Telegram bot. */
export interface StarSale {
  id: string;
  product: string;
  title: string;
  amount: number;
  currency: "XTR";
  status: "completed" | "delivered" | "paid" | "refunded" | (string & {});
  bot: string | null;
  /** The id `bot.onPaid` received (`sale.id`): what `refund` takes. */
  reference: string | null;
  chargeId: string | null;
  /** "client": your own Telegram bot; "technas": the shared one. */
  heldBy: "client" | "technas" | null;
  test: boolean;
  paidAt: string | number | null;
  refundedAt: string | number | null;
}

/** The listing of a bot in short, as `t.functions.list()` gives it. */
export interface ListingSummary {
  slug: string | null;
  name: string | null;
  status: ListingStatus | null;
  /** The wa.me link that opens the bot, or null when it has none yet. */
  link: string | null;
  /** The QR code of `link`: one string of `0` and `1` per row (`qrText` draws it). Empty without a link. */
  qr: string[];
  /** The address of its page, only when Technas shows it. Null for a draft. */
  page: string | null;
}

/** The listing Technas keeps for a bot (`t.functions.listing.get`), and what Technas knows of it. */
export interface ListingState {
  listing: import("./listing.mjs").Listing | null;
  status: ListingStatus | null;
  /** "sdk" (a deploy, or `listing.put`) or "console": who wrote it last. */
  source: string | null;
  /** Epoch seconds. */
  updatedAt: number | null;
  link: string | null;
  qr: string[];
  page: string | null;
}

/** The QR code of a link (`listing.qr`) drawn for a terminal, two rows per line of text. */
export declare function qrText(rows: string[], options?: { color?: boolean }): string;

export interface HostedFunction {
  name: string;
  runtime: "python" | "node" | (string & {}) | null;
  /** The version in service. */
  version: number | null;
  events: string[];
  /** The names of the tools the AI of a flow may call. */
  tools: string[];
  timeoutS: number | null;
  memoryMb: number | null;
  fallback: string | null;
  /** True when the function adds instructions to those of the Technas AI (`bot.instructions`). The text never comes back. */
  instructions: boolean;
  /** True when the function reads the files people send (`bot.onMedia`, or `{ media: true }`). */
  media: boolean;
  /** Present, and "ia", only when our AI leads the voice calls of this bot (`calls: Calls.AI`). */
  calls?: "ia";
  /** Epoch seconds. */
  updatedAt: number | null;
  /** The versions kept (10 at most), for `rollback`. */
  versions: FunctionVersion[];
  /** The NAMES of the secrets set. Their values never come back. */
  secrets: string[];
  /** The settings the bot declares and the value of each now (`technas settings list`). Absent for a web app. */
  settings?: FunctionSetting[];
  /** A web app only: its public address (no key needed), and how many routes and origins it declares. */
  web?: { url: string | null; routes: number | null; origins: number | null };
  /** The listing of the bot in short (`technas list`). Left out without a listing. */
  listing?: ListingSummary;
  /** The version of each track. Left out while the tests are not open for this bot. */
  tracks?: FunctionTracks;
}

/** One setting of a hosted bot, as Technas keeps it: what the bot declares, and the value now in force. */
export interface FunctionSetting {
  name: string;
  type: "string" | "number" | "boolean" | (string & {});
  default: string | number | boolean | null;
  /** The value the next event carries: the one set, else the default. */
  value: string | number | boolean | null;
  /** The values allowed, or null for any value of its type. */
  choices: (string | number)[] | null;
  description: string | null;
  /** True when someone set it (`technas settings set`); false when it is the default. */
  isSet: boolean;
}

export type FunctionOutcome = "ok" | "crash" | "timeout" | "memory" | "invalid_response" | "suspended" | "unavailable" | (string & {});

/** One run of the function. */
export interface FunctionLog {
  /** Epoch seconds. */
  at: number | null;
  version: number | null;
  event: string | null;
  outcome: FunctionOutcome | null;
  ms: number | null;
  /** What the code wrote with `ctx.log` (text). */
  lines: string;
  /** A request of a web app only: its method, the route as declared (never the values of its parameters), the status answered. */
  method?: string;
  path?: string | null;
  status?: number | null;
}

export interface Invocation {
  ok: boolean;
  outcome: FunctionOutcome | null;
  version: number | null;
  ms: number | null;
  /** What `handle` returned. */
  response: WebReply | MessageReply | ToolReply | CallStartReply | CallSpeechReply | CallEndReply | HookReply | ToolCallReply | Record<string, unknown> | null;
  logs: string;
}

/** How one run of your code ended (`log.outcome`). */
export declare const FunctionOutcome: {
  readonly OK: "ok";
  readonly CRASH: "crash";
  /** Slower than its `timeout`. */
  readonly TIMEOUT: "timeout";
  readonly MEMORY: "memory";
  readonly INVALID_RESPONSE: "invalid_response";
  readonly SUSPENDED: "suspended";
  readonly UNAVAILABLE: "unavailable";
};

/** The language of a hosted code (`runtime`). */
export declare const Runtime: {
  readonly PYTHON: "python";
  readonly NODE: "node";
};
export type Runtime = (typeof Runtime)[keyof typeof Runtime];

/** The type of a setting (`setting.type`). */
export declare const SettingType: {
  readonly STRING: "string";
  readonly NUMBER: "number";
  readonly BOOLEAN: "boolean";
};
export type SettingType = (typeof SettingType)[keyof typeof SettingType];

/** Where a sale in Telegram Stars stands (`sale.status`). */
export declare const StarSaleStatus: {
  readonly PAID: "paid";
  readonly DELIVERED: "delivered";
  readonly COMPLETED: "completed";
  readonly REFUNDED: "refunded";
};
export type StarSaleStatus = (typeof StarSaleStatus)[keyof typeof StarSaleStatus];

/** On whose Telegram bot the Stars are (`sale.heldBy`). */
export declare const StarSaleHolder: {
  /** Yours. */
  readonly CLIENT: "client";
  /** The shared bot. */
  readonly TECHNAS: "technas";
};
export type StarSaleHolder = (typeof StarSaleHolder)[keyof typeof StarSaleHolder];

/** Who wrote the listing last (`state.source`). */
export declare const ListingSource: {
  /** A deploy, or `listing.put`. */
  readonly SDK: "sdk";
  readonly CONSOLE: "console";
};
export type ListingSource = (typeof ListingSource)[keyof typeof ListingSource];

/** Where an alert of the envelope was asked (`alert.source`). */
export declare const AlertSource: {
  readonly CONSOLE: "console";
  readonly BOT: "bot";
  readonly TOP_UP: "top_up";
};
export type AlertSource = (typeof AlertSource)[keyof typeof AlertSource];

/** What a hosted code receives (`function.events`, `log.event`). */
export declare const EventType: {
  readonly WHATSAPP_MESSAGE: "whatsapp.message";
  readonly INSTAGRAM_MESSAGE: "instagram.message";
  readonly MESSENGER_MESSAGE: "messenger.message";
  readonly TELEGRAM_MESSAGE: "telegram.message";
  readonly TECHNAS_CHAT_MESSAGE: "technas_chat.message";
  /** In the manifest only: the bot also answers in the groups of Technas Chat (`bot.groupChats()`). Never received. */
  readonly TECHNAS_CHAT_GROUPS: "technas_chat.groups";
  /** In the manifest only: the bot may be invited to the call of a group of Technas Chat (`bot.groupCalls()`). Never received. */
  readonly TECHNAS_CHAT_GROUP_CALLS: "technas_chat.group_calls";
  readonly CONNECTOR_TOOL: "connector.tool";
  readonly CALL_START: "call.start";
  readonly CALL_SPEECH: "call.speech";
  readonly CALL_KEYS: "call.keys";
  /** An image of the caller's camera during a video call (`bot.onCallVideo`). */
  readonly CALL_VIDEO: "call.video";
  /** The caller turned the camera off, or back on, during a video call (`bot.onCallCamera`). */
  readonly CALL_CAMERA: "call.camera";
  /** The caller muted the microphone, or opened it again, during a call, audio or video (`bot.onCallMicrophone`). */
  readonly CALL_MICROPHONE: "call.microphone";
  /** The caller cut the assistant off, by speaking over it or with a key (`bot.onCallInterrupted`). */
  readonly CALL_INTERRUPTED: "call.interrupted";
  /** Your server connected to the live stream, left it, another client was refused, or a person stopped it (`bot.onCallStream`). */
  readonly CALL_STREAM_STATE: "call.stream_state";
  /** In a manifest only: the bot asks for the live stream of its calls (`bot.callStream`). Never received. */
  readonly CALL_STREAM: "call.stream";
  /** In a manifest only: the bot shows images in the video of its calls (`bot.callShow()`). Never received. */
  readonly CALL_SHOW: "call.show";
  readonly CALL_END: "call.end";
  readonly AI_BEFORE_REPLY: "ai.before_reply";
  readonly AI_TOOL_CALL: "ai.tool_call";
  readonly AI_AFTER_REPLY: "ai.after_reply";
  readonly AI_UNKNOWN: "ai.unknown";
  readonly TASK_DUE: "task.due";
  readonly TASK_CALLBACK: "task.callback";
  readonly WHATSAPP_STATUS: "whatsapp.status";
  readonly CHANNEL_CONNECTED: "channel.connected";
  readonly LIMIT_REACHED: "limit.reached";
  readonly SCHEDULE_RUN: "schedule.run";
  readonly ENVELOPE_THRESHOLD: "envelope.threshold";
  readonly LIMIT_NEAR: "limit.near";
  readonly SALE_PAID: "sale.paid";
  readonly SALE_REFUNDED: "sale.refunded";
  readonly ACCOUNT_CHANGED: "account.changed";
  readonly WEB_REQUEST: "web.request";
};
export type EventType = (typeof EventType)[keyof typeof EventType];

/** The category of a WhatsApp message, as Meta prices it. A bot answering a person sends `SERVICE`. */
export declare const MessageCategory: {
  readonly SERVICE: "service";
  readonly MARKETING: "marketing";
  readonly UTILITY: "utility";
  readonly AUTHENTICATION: "authentication";
};

/** Who handed a conversation over. `handoff.by === HandoffBy.BOT`. */
export declare const HandoffBy: {
  /** Your code: `Reply.handoff`. */
  readonly BOT: "bot";
  /** The Technas AI, which had no answer. */
  readonly AI: "ai";
  /** A voice call: `say.handoff()`. */
  readonly CALL: "call";
  /** Your code crashed or was too slow: the team is told, the bot keeps answering. */
  readonly FAILURE: "failure";
  /** The same as `BOT`, the name of before 0.59.0. */
  readonly Bot: "bot";
  /** The same as `CALL`, the name of before 0.59.0. */
  readonly Call: "call";
  /** The same as `FAILURE`, the name of before 0.59.0. */
  readonly Failure: "failure";
};
export type HandoffByName = (typeof HandoffBy)[keyof typeof HandoffBy];

/** One entry of GET /v1/handoffs, as it travels. */
export interface HandoffWire {
  number: string;
  /** Epoch seconds. */
  at: number;
  by: HandoffByName;
  said: string;
  silent_s: number;
  since: Array<{ at: number; said: string }>;
}

/** What the person wrote after the hand-off. */
export interface HandoffMessage {
  readonly at: Date;
  readonly said: string;
}

/** One person handed to your team: what `functions.handoffs()` lists. Never changes once built. */
export declare class Handoff {
  /** The number of the person, digits only: what `handBack` takes. */
  readonly number: string;
  /** When the conversation was handed over. */
  readonly at: Date;
  /** Who handed it over: a `HandoffBy` constant. */
  readonly by: HandoffByName;
  /** What the person wrote when the conversation was handed over. */
  readonly said: string;
  /** Seconds the bot stays silent for this person. 0: the bot answers again. */
  readonly silentFor: number;
  /** True while the bot stays silent for this person: your team has the conversation. */
  readonly waiting: boolean;
  /** What the person wrote since, oldest first. */
  readonly since: readonly HandoffMessage[];
  constructor(wire: HandoffWire);
  /** The entry as Technas sent it. */
  toWire(): HandoffWire;
}

/** What `functions.handoffs()` returns. */
export interface HandoffList {
  /** One per person, most recent first. */
  readonly handoffs: readonly Handoff[];
  /** How long the bot stays silent for a person after a hand-off, in seconds. Null when Technas did not say. */
  readonly pauseS: number | null;
  /** True when someone is told at a hand-off: the team, or else the owner of the account. False: nobody can be told, and the bot does not hand over. */
  readonly team: boolean;
  /** The answer as Technas sent it. */
  toWire(): { handoffs: HandoffWire[]; pause_s: number; team: boolean };
}

export interface PackOptions {
  /** `false` installs the dependencies of package.json again instead of reusing `.technas/deps`. Default true. */
  cache?: boolean;
  /**
   * Told as each step of `check` or `deploy` starts and ends, to show progress: "read" (the bot), "install"
   * (the packages), "pack" (the archive), then for a deploy "send", "serve" and "key".
   */
  onStep?: (step: "read" | "install" | "pack" | "send" | "serve" | "key", state: "start" | "done" | "fail", details: Record<string, unknown>) => void;
}

/** What `check` found: what `deploy` would send. */
export interface CheckResult {
  /** `technas.json` completed by the Bot object (the code wins). */
  manifest: FunctionManifest;
  /** True when the entry file is written with a Bot object; false for a bare `handle`. */
  bot: boolean;
  /** True when the bot is built with `{ sdk: true }`: the whole SDK is in the archive. */
  sdk: boolean;
  /** The files of the archive, in order. */
  files: string[];
  /** The weight of the zip. */
  bytes: number;
  unpackedBytes: number;
  archive: Buffer;
}

/** One run on this machine. `version` is always null. */
export interface LocalRun extends Invocation {
  version: null;
  /** The memory of the conversation after the run (`{}` when forgotten). Null for a tool of the bot (`connector.tool`). */
  state: Record<string, unknown> | null;
}

export interface RunOptions {
  /** What `ctx.secret(name)` reads during this run. */
  secrets?: Record<string, string>;
  /** Keep the memory of the conversation in `.technas/state.json` between two runs. Default true. */
  remember?: boolean;
  /** The Technas secret `ctx.technas` connects with, for a bot built with `{ sdk: true }`. A `tps_test_` secret is the wise choice. */
  key?: string;
  /** What `ctx.settings` holds for this run, over the defaults of the bot (`technas run --setting images=couleur`). */
  settings?: Record<string, string | number | boolean>;
  /** What `ctx.profile` holds for this run (`{}` when left out; `technas run --profile '{…}'`). A changed one comes back in `response.profil`. */
  profile?: Record<string, unknown>;
}

/**
 * What `ctx.settings` holds in a run on this machine: the default of each setting of the manifest (`reglages`), replaced
 * by `given`. A setting the bot does not declare, or a value it does not allow, throws TechnasError `invalid_request`.
 */
export declare function localSettings(manifest: Record<string, unknown>, given?: Record<string, string | number | boolean> | null): Record<string, string | number | boolean>;

/**
 * The manifest `deploy` sends: `technas.json`, completed by the Bot object of the entry file, which is
 * loaded in its runtime to read it. No call to Technas. Throws TechnasError `invalid_function` with
 * `defects`, or `runtime_missing` when the runtime of the bot is not on this machine.
 */
export declare function readManifest(directory?: string): Promise<FunctionManifest>;
/**
 * The zip `deploy` sends. The `dependencies` of package.json are installed in it for the hosted machine
 * (Linux x64), outside your folder. No call to Technas. Throws TechnasError `invalid_function` over
 * 5,000 files, 50 MB unpacked or 10 MB zipped.
 */
export declare function pack(directory?: string, options?: PackOptions & { sdk?: boolean }): Promise<Buffer>;
/** Everything `deploy` does, except sending. Throws TechnasError `invalid_function` with `defects`. */
export declare function check(directory?: string, options?: PackOptions): Promise<CheckResult>;
/**
 * Plays the bot of a folder once on this machine: no key, no deploy, nothing sent. Uses the packages
 * of this machine. Never throws because the code failed: read `ok` and `outcome`.
 */
export declare function run(directory: string, event: FunctionEvent | Record<string, unknown>, options?: RunOptions): Promise<LocalRun>;
/** What Technas would refuse in this answer, as sentences. Empty: the answer is fine. */
export declare function responseDefects(eventType: FunctionEventType | (string & {}), response: unknown, offered?: string[] | null): string[];
/**
 * A `whatsapp.message` event to give to `invoke` or `run`. `media`: what `mediaFromFile` or `mediaFromUrl` gives;
 * `replyTo`: the id of the message the person answers; `location`: the place the person shares;
 * `choiceTyped`: with `choice`, what the person wrote when Technas read it as that pick;
 * `channel`: `"instagram"` or `"messenger"` for a bot that declares it (default `"whatsapp"`).
 */
export declare function messageEvent(text: string, options?: { from?: string; name?: string; choice?: string; state?: Record<string, unknown>;
  id?: string; media?: MediaWire; replyTo?: string; location?: { latitude: number; longitude: number }; choiceTyped?: string; receiver?: import("./bot.mjs").Receiver;
  channel?: "whatsapp" | "instagram" | "messenger" | "telegram" | "technas_chat" }): MessageEvent;
/** A file of this machine as the `media` of a message, for `run`: its kind and type are read from the end of its name. */
/**
 * A `web.request` event to give to `invoke` or `run`: a visitor asks this path of a web app. The query may
 * follow the path ("/api/tarifs?jour=2026-12-20") or be given as `query`. `body`: an object or a list, with
 * POST, PUT and PATCH only. Throws TechnasError `invalid_request` for a method or a path that cannot be sent.
 */
export declare function webEvent(method: WebMethod | Lowercase<WebMethod>, path: string,
  options?: { query?: Record<string, string>; body?: unknown; headers?: Record<string, string>; origin?: string }): WebRequestEvent;

/** One request answered by `serve`: what `onRequest` is told. */
export interface ServedRequest {
  method: string;
  path: string;
  /** The route that answered, as declared; null when Technas answers by itself (404, a preflight…). */
  route: string | null;
  status: number;
  ms: number;
  /** The outcome of the code, when it was called. */
  outcome: FunctionOutcome | null;
  /** What happened, when it is not the code that answered: "preflight", "preflight refused: this origin is not one of the app"… */
  note: string | null;
  /** What the code wrote with `ctx.log`. */
  logs: string;
}

export interface ServeOptions {
  /** 8787 by default; 0 for a free port. */
  port?: number;
  /** What `ctx.secret(name)` reads. */
  secrets?: Record<string, string>;
  /** The Technas secret `ctx.technas` connects with, for an app built with `{ sdk: true }`. */
  key?: string;
  /** Told after each answer. */
  onRequest?: (served: ServedRequest) => void;
}

/** The local server of a web app: where it listens, what it serves, and how to stop it. */
export interface LocalServer {
  port: number;
  /** "http://127.0.0.1:8787". */
  url: string;
  name: string;
  routes: Array<{ method: WebMethod; path: string }>;
  origins: string[];
  close(): Promise<void>;
}

/**
 * Serves the web app of this folder ON THIS MACHINE (127.0.0.1 only): no key, no deploy, nothing sent. Each
 * request is answered as Technas would: a preflight gets 204 and the CORS headers when its origin is one of the
 * app, a path outside the routes 404 (405 when the path answers another method), a body over 16 KB 413, a body
 * that is not JSON 400, a code that fails 502. The code is read again at each request. The limits per visitor
 * and per account are not played. Throws TechnasError `invalid_request` when the folder holds a bot, or the port is taken.
 */
export declare function serve(directory?: string, options?: ServeOptions): Promise<LocalServer>;

export declare function mediaFromFile(path: string): Promise<MediaWire>;
/** A file at an https address as the `media` of a message, for `invoke`: the hosted bot downloads it from there. */
export declare function mediaFromUrl(url: string): MediaWire;
/** The id `run` gives to the message it plays when the event has none: what `.quote(message)` then quotes. */
export declare const LOCAL_MESSAGE_ID: "local";
/** A `connector.tool` event to give to `invoke` or `run`: the AI calling one of the bot's tools. */
export declare function toolEvent(tool: string, args?: Record<string, unknown>, options?: { from?: string }): ToolEvent;

/** What every event below accepts: the number of the person (default "22890000000") and the memory to start from. */
export interface TryOptions {
  from?: string;
  state?: Record<string, unknown>;
  /** On an event of a call but `call.end`: true for a call that can show an image (`can_show`), as a video call on Technas Chat for a bot with `bot.callShow()`. */
  canShow?: boolean;
}
/** Where a call takes place: "whatsapp" (the default), "phone" (a real phone number) or "technas_chat". */
export type CallChannel = "whatsapp" | "phone" | "technas_chat";
/** A `call.start` event to give to `invoke` or `run`: a person calls the number of the bot. `channel`: where, "whatsapp" by default. */
export declare function callStartEvent(options?: TryOptions & { channel?: CallChannel; stream?: import("./bot.mjs").CallStream | CallStreamOffer }): CallStartEvent;
/** A `call.speech` event: the caller says this. */
export declare function callSpeechEvent(text: string, options?: TryOptions & { turn?: number; elapsed?: number; channel?: CallChannel }): CallSpeechEvent;
/** A `call.keys` event: the caller pressed these keys ("1234", without the # that ends them). `end` defaults to "terminator". */
export declare function callKeysEvent(keys: string, options?: TryOptions & { end?: CallKeysEvent["end"]; turn?: number; elapsed?: number; channel?: CallChannel }): CallKeysEvent;
/**
 * A `call.video` event: an image of the camera of the caller (`bot.onCallVideo`). `image`: the bytes of a JPEG, or the path of one
 * on this machine. `at`: seconds since the call started; `width` and `height`: read in the file unless you give them.
 */
export declare function callVideoEvent(image: Uint8Array | string, options?: TryOptions & { at?: number; turn?: number; elapsed?: number; width?: number; height?: number }): CallVideoEvent;
/** A `call.camera` event: the caller turned the camera off (`false`) or back on (`true`) (`bot.onCallCamera`). `at`: seconds since the call started. */
export declare function callCameraEvent(on: boolean, options?: TryOptions & { at?: number; turn?: number; elapsed?: number }): CallCameraEvent;
/** A `call.microphone` event: the caller muted the microphone (`false`) or opened it again (`true`) (`bot.onCallMicrophone`). `at`: seconds since the call started. */
export declare function callMicrophoneEvent(on: boolean, options?: TryOptions & { at?: number; turn?: number; elapsed?: number }): CallMicrophoneEvent;
/** A `call.interrupted` event: the caller cut the assistant off, by speaking over it or with a key (`bot.onCallInterrupted`). `at`: seconds since the call started. */
export declare function callInterruptedEvent(options?: TryOptions & { at?: number; turn?: number; elapsed?: number }): CallInterruptedEvent;
/**
 * A `call.stream_state` event: what becomes of the live stream of a call (`bot.onCallStream`). `state`: `"connected"` when you
 * set nothing. `reason` and `duration` (seconds) go with `"disconnected"` and `"stopped"`, `resumed` with `"connected"`.
 */
export declare function callStreamEvent(state?: CallStreamStateEvent["stream"]["state"], options?: TryOptions & { reason?: CallStreamStateEvent["stream"]["reason"] | null;
  duration?: number | null; resumed?: boolean; turn?: number; elapsed?: number }): CallStreamStateEvent;
/** A `task.due` event to give to `invoke` or `run`: a reminder asked with `ctx.later({ data })` is due. `attempt`: 1 to 100. */
export declare function dueEvent(data?: unknown, options?: TryOptions & { attempt?: number; key?: string; name?: string; channel?: "whatsapp" | "instagram" | "messenger" | "telegram" | "technas_chat" | "call" }): DueEvent;
/** A `sale.paid` (or `sale.refunded`) event to give to `run`. No money moves. */
export declare function saleEvent(product: string, options?: TryOptions & { title?: string; stars?: number; data?: Record<string, unknown>; id?: string; refunded?: boolean; amount?: string; currency?: string }): Record<string, unknown>;
/**
 * A `task.callback` event to give to `invoke` or `run`: a return address asked with `ctx.callback({ data })` was called
 * with `body`, or `{ expired: true }` (no body). `body`: plain JSON, 16 KB at most. `attempt`: 1 to 100.
 */
export declare function callbackEvent(body?: unknown, options?: TryOptions & { data?: unknown; expired?: boolean; attempt?: number; key?: string; name?: string; channel?: "whatsapp" | "instagram" | "messenger" | "telegram" | "technas_chat" | "call" }): CallbackEvent;
/**
 * A `whatsapp.status` event: Meta says how a message sent with `.track(key)` went (`bot.onStatus`). `status`: "read" by
 * default. `at`: seconds since 1970 (now when left out). `error`: with "failed" only. `read` may never come: never wait for it.
 */
export declare const CHANNEL_CONNECTED_EVENT: "channel.connected";
export declare const ACCOUNT_CHANGED_EVENT: "account.changed";
export declare const LINK_CHANNELS: readonly ["instagram", "messenger", "whatsapp"];
export declare const MIN_LINK_SECONDS: 300;
export declare const MAX_LINK_SECONDS: 86400;
/** How a connection with a link ended: what your return page reads in `?result=…`. */
export declare const ChannelLinkResult: {
  readonly CONNECTED: "connected";
  readonly REFUSED: "refused";
  readonly MISSING_PERMISSION: "missing_permission";
  readonly CHOOSE_ONE_PAGE: "choose_one_page";
  readonly CHOOSE_ONE_NUMBER: "choose_one_number";
  readonly ALREADY_HAS_NUMBER: "already_has_number";
  readonly TWO_STEP_PIN: "two_step_pin";
  readonly TAKEN: "taken";
  readonly ERROR: "error";
  /** The same as `CONNECTED`, the name of before 0.59.0. */
  readonly Connected: "connected";
  /** The same as `REFUSED`, the name of before 0.59.0. */
  readonly Refused: "refused";
  /** The same as `MISSING_PERMISSION`, the name of before 0.59.0. */
  readonly MissingPermission: "missing_permission";
  /** The same as `CHOOSE_ONE_PAGE`, the name of before 0.59.0. */
  readonly ChooseOnePage: "choose_one_page";
  readonly ChooseOneNumber: "choose_one_number";
  readonly AlreadyHasNumber: "already_has_number";
  readonly TwoStepPin: "two_step_pin";
  /** The same as `TAKEN`, the name of before 0.59.0. */
  readonly Taken: "taken";
  /** The same as `ERROR`, the name of before 0.59.0. */
  readonly Error: "error";
};
export type ChannelLinkResultValue = (typeof ChannelLinkResult)[keyof typeof ChannelLinkResult];
/** What your return page received. An unknown value throws a TechnasError (`invalid_request`). */
export declare function parseChannelReturn(urlOrQuery: string | URL | URLSearchParams | Record<string, unknown>): { readonly channel: "instagram" | "messenger" | "whatsapp"; readonly result: ChannelLinkResultValue };
/** A `channel.connected` event to give to `run`. */
export declare function channelConnectedEvent(channel?: "instagram" | "messenger" | "whatsapp", options?: { accountId?: string; accountName?: string; reference?: string }): ChannelConnectedEvent;
/** A link that connects a WhatsApp number, an Instagram account or a Facebook page to a bot. It works once, until `expiresIn` (seconds) is over. */
export interface ChannelLink { readonly url: string; readonly expiresIn: number; readonly channel: string; readonly function: string }
/** One account connected to a bot. `open`: the bot answers its messages. `quietAfterTeamReplyMin`: how long it stays silent after your team answers there. */
export interface ConnectedAccount { readonly channel: string; readonly account: string; readonly name: string | null; readonly function: string; readonly open: boolean;
  readonly connectedAt: number | null; readonly quietAfterTeamReplyMin: number | null;
  /** Yours: the `reference` of the link that connected it (whose account it is on your side), or null. */
  readonly reference: string | null }

export declare function statusEvent(status?: "sent" | "delivered" | "read" | "failed", options?: TryOptions & { key?: string; messageId?: string; at?: number;
  error?: { code: number; title?: string } }): StatusEvent;
/**
 * A `schedule.run` event: a scheduled task runs now (`bot.onSchedule`). `name`: the task (`run` plays the only task of
 * the bot when it is left out; `invoke` needs it). `at`: the time it was due, seconds since 1970 (now when left out);
 * `retry`: 0 to 2; `late`: seconds. With `invoke`, the next run in production stays where it is.
 */
export declare function scheduleEvent(name?: string | null, options?: { at?: number; retry?: number; late?: number }): ScheduleEvent;
/** A `call.end` event: the call is over. `reason` defaults to "hangup". */
export declare function callEndEvent(options?: TryOptions & { channel?: CallChannel } & Pick<CallEndEvent, "reason" | "duration" | "turns" | "transcript">): CallEndEvent;
/** An `ai.before_reply` event: a person writes this to the Technas AI. */
export declare function beforeReplyEvent(text: string, options?: TryOptions): BeforeReplyEvent;
/** An `ai.tool_call` event: the Technas AI wants to call this tool. `text`: what the person asked. */
export declare function toolCallEvent(tool: string, args?: Record<string, unknown>, options?: TryOptions & { text?: string }): ToolCallEvent;
/** An `ai.after_reply` event: the Technas AI wrote this answer. `question`: what the person asked. */
export declare function afterReplyEvent(reply: string, options?: TryOptions & { question?: string; tools?: string[] }): AfterReplyEvent;
/** An `ai.unknown` event: the Technas AI does not answer this. `reason` defaults to "unknown". */
export declare function unknownEvent(text: string, options?: TryOptions & { reason?: UnknownEvent["reason"] }): UnknownEvent;

/** The options of `setCountries`: the text a refused person gets. In French: `messageDeRefus`. */
export interface SetCountriesOptions { refusalMessage?: CountryMessage; messageDeRefus?: CountryMessage; message?: LimitMessage }

export interface TechnasFunctionsOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

/** The category of a WhatsApp message, as Meta prices it. A bot answering a person sends "service". */
export type MessageCategory = "service" | "marketing" | "utility" | "authentication";

/** The messages your hosted bots may still answer, and your credits: `t.functions.envelope()`. */
export interface Envelope {
  readonly day: { readonly used: number; readonly cap: number; readonly remaining: number };
  /** True when the cap of the day is yours (`setDailyCap`), not the default of Technas (`dailyDefault`). */
  readonly dailySetByYou: boolean;
  readonly dailyDefault: number;
  /** The messages included each month, and what is left of them. */
  readonly included: number;
  readonly includedRemaining: number;
  readonly monthUsed: number;
  /** The messages of the month paid from your credits, and what they cost. */
  readonly monthPaid: number;
  readonly monthSpentEur: number;
  /** What your bots may still answer: the included ones, then what your credits pay at the reference price. */
  readonly remaining: number | null;
  readonly credits: number | null;
  readonly referencePriceEur: number | null;
  readonly alerts: readonly Threshold[];
  readonly autoTopUp: AutoTopUp | null;
  readonly recentAlerts: ReadonlyArray<{ readonly at: number; readonly source: string; readonly threshold: Threshold | null;
    readonly remaining: number; readonly total: number; readonly topUp: string | null }>;
  readonly ownNumber: OwnNumberPrice;
  /** The answer as Technas sent it. */
  toWire(): Record<string, unknown>;
}
/** What a phone number of your own costs. */
export interface OwnNumberPrice { readonly monthlyEur: number | null; readonly per1000MessagesEur: number | null }
/** The countries a bot serves, as they are in force. `message`: what a refused person gets; null: the apology of Technas. */
export interface CountryRules {
  readonly allowed: readonly CountryCode[];
  readonly blocked: readonly CountryCode[];
  readonly maxPriceEur: number | null;
  readonly message: CountryMessage | null;
  /** True when set with `setCountries` or in the Console; false: what the code of the bot says. */
  readonly setByYou: boolean;
}
/** The price of one message to a country, in euros, by category. */
export interface CountryPrice {
  readonly country: string | null;
  readonly name: string;
  readonly callingCode: string | null;
  readonly market: string;
  readonly byCategory: Readonly<Partial<Record<MessageCategory, number>>>;
}
/** `t.functions.messagePrice({ country: "TG" })`: `priceEur` is the price in the `category` asked. */
export interface MessagePrice extends CountryPrice { readonly category: MessageCategory; readonly priceEur: number | null }
/** The price of one message for every country (Meta's rate × 2). */
export interface RateCard {
  readonly rateCard: string | null;
  readonly nextRateCard: string | null;
  readonly multiplier: number | null;
  readonly countries: readonly CountryPrice[];
  readonly ownNumber: OwnNumberPrice;
}

/**
 * Hosted functions are open to every account. TechnasError `unavailable` means hosting is stopped for the
 * moment at Technas.
 */
export interface TechnasFunctions {
  readonly testMode: boolean;
  /** Connect a WhatsApp number, an Instagram account or a Facebook page to a bot with a link. Opened account by account (`channel_link_unavailable` before). */
  channels: {
    /** `reference` (Instagram and Messenger): whose account it is on your side, when one bot answers for many customers: 1 to 64 characters among A-Z a-z 0-9 _ -. */
    link(name: string, channel: "instagram" | "messenger" | "whatsapp", options: { returnUrl: string; expiresIn?: number; reference?: string;
      /** The silence of the bot for a person after the owner answered them (Instagram and Messenger): 0 to 24 hours. */
      quietAfterTeamReply?: Duration }): Promise<ChannelLink>;
    list(name: string): Promise<ConnectedAccount[]>;
    /** The silence of the bot for a person after the owner of this connected account answered them: `Duration.ZERO` to 24 hours. */
    setQuietAfterTeamReply(name: string, channel: "instagram" | "messenger", account: string, quiet: Duration): Promise<ConnectedAccount>;
    /** The bot answers nothing on this account any more. False when it was not connected to this bot. */
    disconnect(name: string, channel: "instagram" | "messenger" | "whatsapp", account: string): Promise<boolean>;
  };
  /**
   * Throws TechnasError `invalid_function` (with `defects`), before any call when the folder is wrong. Waits up to 60 s.
   * A bot built with `{ sdk: true }`: the secret of this client is stored as its secret TECHNAS_SECRET, so
   * that `ctx.technas` works (`keyStored` says whether it was sent). `key: false` leaves that to you.
   * `note`: what this version changes, for you and your team, 500 characters at most (`versions[].note`).
   * `track`: `Track.INTERNAL` or `Track.EXTERNAL` gives the version to the people of that test only. Default: production.
   */
  deploy(directory?: string, options?: PackOptions & { key?: boolean; note?: string; track?: TrackName }): Promise<HostedFunction & { keyStored?: boolean }>;
  list(): Promise<HostedFunction[]>;
  /** Throws TechnasError `not_found`. */
  get(name: string): Promise<HostedFunction>;
  /** The tests of a bot. Throws TechnasError `tracks_closed` while Technas has not opened them for it. */
  tracks(name: string): Promise<Tracks>;
  /** Moves the version of a test up, without a new deploy: `promote("my_bot", Track.INTERNAL, Track.EXTERNAL)`. */
  promote(name: string, from: "internal" | "external", to: "external" | "production"): Promise<Tracks>;
  /** Gives the internal test to these people, by phone number with the country code (100 per call). */
  addTesters(name: string, numbers: string | readonly string[]): Promise<Tracks>;
  /** Without `version`: the previous one. */
  rollback(name: string, version?: number): Promise<HostedFunction>;
  remove(name: string): Promise<{ removed: boolean }>;
  secrets: {
    /** `null` removes a secret. Returns the names now set, never the values. */
    put(name: string, values: Record<string, string | null>): Promise<string[]>;
  };
  /**
   * What the code reads in `ctx.settings`: values changed WITHOUT deploying again; the next event carries them. Technas
   * checks each value against the bot in service: an unknown setting or a value not allowed throws TechnasError
   * `invalid_function`, and nothing changes. Each method returns every setting of the bot.
   */
  /** Payments taken in your bots (`technas/sales`): the switch of the Stars, the history, the receipts, refunds. */
  sales: {
    get(name: string): Promise<BotSales>;
    /** Start selling in Telegram Stars in this bot. `stars_not_available`: Technas has not opened it yet. */
    open(name: string): Promise<BotSales>;
    /** Stop: no new invoice. What is already paid is still delivered. */
    close(name: string): Promise<BotSales>;
    /** Give the Stars of one sale back: `sale.id` in `bot.onPaid`, `reference` in the history. Asked twice, refunded once. */
    refund(name: string, sale: string): Promise<StarSale>;
    history(options?: { bot?: string; status?: "completed" | "refunded"; limit?: number; cursor?: string }): Promise<{ items: StarSale[]; nextCursor: string | null }>;
    /** The bytes of a PDF. */
    receipt(sale: string, options?: { language?: string }): Promise<Uint8Array>;
  };
  /** The listing of a bot (`technas/listing`): what a store shows of it. Written here without deploying. */
  listing: {
    get(name: string): Promise<ListingState>;
    /** Replaces the one kept; its status does not change (a new listing is a draft). A slug another bot holds is refused. */
    put(name: string, listing: import("./listing.mjs").Listing): Promise<ListingState>;
    /** Its slug is free again. True when there was one. */
    remove(name: string): Promise<boolean>;
  };
  settings: {
    list(name: string): Promise<FunctionSetting[]>;
    /** Several at once; `null` gives a setting back its default. */
    put(name: string, values: Record<string, string | number | boolean | null>): Promise<FunctionSetting[]>;
    /** `t.functions.settings.set("anglais", "images", "couleur")`. */
    set(name: string, setting: string, value: string | number | boolean): Promise<FunctionSetting[]>;
    /** Back to the default the bot declares. */
    unset(name: string, setting: string): Promise<FunctionSetting[]>;
  };
  /**
   * What your bots keep of ONE person (`ctx.profile`), by phone number: never a list of everyone. The number has its
   * country code; spaces, dots, dashes, brackets and the `+` are taken away; anything but 6 to 15 digits throws
   * TechnasError `invalid_request` before any call.
   */
  profiles: {
    /** What the bot `name` keeps of this person: `{}` when nothing. `GET /v1/functions/{name}/profiles/{number}`. */
    get(name: string, number: string): Promise<Record<string, unknown>>;
    /** Forgets it. True when there was something. `DELETE /v1/functions/{name}/profiles/{number}`. */
    delete(name: string, number: string): Promise<boolean>;
    /** What EACH bot of the app keeps of this person, `{ bot: profile }`: the answer to « what do you keep of me ». `GET /v1/profiles/{number}`. */
    export(number: string): Promise<Record<string, Record<string, unknown>>>;
    /** Forgets this person in every bot of the app. The bots that kept something. `DELETE /v1/profiles/{number}`. */
    erase(number: string): Promise<string[]>;
  };
  logs(name: string, options?: { limit?: number }): Promise<FunctionLog[]>;
  /** Never throws because the code failed: read `ok` and `outcome`. `track`: run the version of a test, not production. */
  invoke(name: string, event: FunctionEvent | Record<string, unknown>, options?: { track?: TrackName }): Promise<Invocation>;
  /** The messages your hosted bots may still answer, and your credits. */
  envelope(): Promise<Envelope>;
  /** The countries the bot `name` serves, as they are in force. */
  countries(name: string): Promise<CountryRules>;
  /**
   * The countries the bot `name` serves, without deploying: `setCountries("shop", new Allowed(Country.TG), new
   * MaxPricePerMessage({ eur: 0.01 }))`, the options last. No rule: back to what the code of the bot says.
   */
  setCountries(name: string, ...rules: Array<Allowed | Blocked | MaxPricePerMessage | SetCountriesOptions>): Promise<CountryRules>;
  /** The most messages your bots answer in one day (1 to 1,000,000); null: back to the default. */
  setDailyCap(messages: number | null): Promise<Envelope>;
  /** The thresholds where the Console, the e-mail and the WhatsApp of your team tell you, five at most; none: no alert. */
  setAlerts(...thresholds: Threshold[]): Promise<Envelope>;
  /** The automatic top-up of your credits, or null to stop it. */
  setAutoTopUp(topUp: AutoTopUp | null): Promise<Envelope>;
  /** What ONE message costs, by the country of the person or their number. `category`: "service" by default. */
  messagePrice(request: { country: string | CountryCode; number?: undefined; category?: MessageCategory }
    | { number: string; country?: undefined; category?: MessageCategory }): Promise<MessagePrice>;
  /** The price of one message for every country. */
  messagePrices(): Promise<RateCard>;
  /**
   * Always throws TechnasError `gone`, without a call: packs no longer exist, each message past the included ones is
   * paid from your credits at the price of its country (`messagePrice`).
   * @deprecated
   */
  buyPack(zone?: string, reference?: string): Promise<never>;
  /** Who was handed to your team, one entry per person, most recent first. */
  handoffs(): Promise<HandoffList>;
  /**
   * Gives the conversation of this person back to the bot. `number`: with or without "+". True when the bot was
   * silent for this person; false when it was already answering. Throws TechnasError `invalid_request` for a
   * malformed number.
   */
  handBack(number: string): Promise<boolean>;
  /** Gives every conversation back to the bot. Returns how many people it answers again. */
  handBackAll(): Promise<number>;
}

export declare function createTechnasFunctions(options?: TechnasFunctionsOptions): TechnasFunctions;
export { AutoTopUp, LimitMessage, MessageDeLimite, RechargeAuto, Seuil, Threshold, TopUpMethod } from "./limits.js";
export { LimitHit, LimitNear, LimitScope, MaxCallDuration, MaxPricePerMinute, PerBot, PerUser, Period, PrixMaxParMinute } from "./limits.js";
export { Allowed, Autorises, Blocked, Country, CountryCode, CountryMessage, Interdits, MaxPricePerMessage, MessageDePays, Pays, PrixMaxParMessage, User, BurstGrouping, Regroupement } from "./limits.js";
