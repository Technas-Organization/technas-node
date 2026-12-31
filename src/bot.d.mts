// `technas/bot`: write the code of your bot with objects. No JSON, no magic string.
//
//   import { Bot, Language, Reply, Team, Timezone, t } from "technas/bot";
//   const bot = new Bot("suivi_commande", { fallback: "Un conseiller vous répond dans un instant.", team: new Team({ email: "equipe@example.com" }), timezone: Timezone.AFRICA_LOME, language: Language.FR });
//   bot.onMessage((message, ctx) => Reply.text(`Commande ${message.text} : en préparation.`));
//   export const handle = bot.handle;
//
// Files people send: bot.onMedia, with message.media. Files sent: Reply.image, Reply.document, Reply.audio, Reply.video.
// One message answered in particular: reply.quote(message). A place: message.location. The channel: message.channel.
// Voice calls: bot.onCallStart, bot.onCallSpeech, bot.onCallKeys (the keys pressed), bot.onCallVideo (the camera of a
// video call), bot.onCallCamera (the camera turned off or back on), bot.onCallMicrophone (the microphone muted or
// opened again, in any call), bot.onCallInterrupted (the caller cut the assistant off), bot.onCallStream (what becomes
// of the live stream of the call), bot.onCallEnd, with Say.
// Come back later: ctx.later({ after, data }) then bot.onDue((due, ctx) => …).
// A server that calls back: ctx.callback({ expires, data }) then bot.onCallback((result, ctx) => …).
// A key names what waits: ctx.later({ after, key }), ctx.callback({ key }), then ctx.cancel(key) or ctx.cancel().
// Both during a call too: while the person is still on the line, due.onCall is true and the voice says the answer.
// Around the Technas AI: bot.beforeReply, bot.onToolCall, bot.afterReply, bot.onUnknown, bot.instructions.
// What became of a message: Reply.text("…").track("q1"), then bot.onStatus([StatusKind.READ], (status, ctx) => …).
// `read` may never come (read receipts off): never wait for it. Until when a free message may go: ctx.replyWindowUntil.
// On a schedule, with nobody behind it: bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: "morning" }, (run, ctx) => …),
// and ctx.send(number, Reply.text("…")) to write from it. Try it: await bot.testSchedule("morning").

import type { Database, Document, History, MemoryDatabase } from "./db.mjs";
import type { Files, MemoryFiles, StoredFile } from "./files.mjs";
import type { CallSettings, MenuTree, Opening } from "./menus.mjs";
import type { Canvas, CanvasWire, ExamPanel, ExamQuestion } from "./canvas.mjs";

/** What Technas accepts. Checked when you build the object, so a mistake never leaves your machine. */
export declare const LIMITS: Readonly<{
  /** Actions in one reply: 5. */
  actions: number;
  /** Characters of one text, of the text of a link, or of a handoff: 3,500. */
  textLength: number;
  /** Links in one reply, or in one tool result: 2. */
  links: number;
  /** Characters of the button of a link, or of the title of a choice: 20. */
  buttonLength: number;
  /** Choices under one question: 10 (up to `buttons` as buttons, beyond that a WhatsApp list). */
  choices: number;
  /** Choices shown as buttons: 3. */
  buttons: number;
  /** Characters of the question above the choices: 1,000. */
  choicesTextLength: number;
  /** Characters of the grey line under a choice of a list: 72. */
  listDescription: number;
  /** Characters of the button that opens a list, when the bot names it: 20. */
  listButton: number;
  /** Tools on one bot: 8. */
  tools: number;
  /** Characters of a tool description: 10 to 600. */
  descriptionMin: number;
  descriptionMax: number;
  /** Characters of the JSON Schema of one tool's parameters: 4,000. */
  schemaLength: number;
  /** Seconds one run may take: 1 to 30, and 6 at most for a bot that has tools. */
  timeoutMin: number;
  timeoutMax: number;
  toolsTimeoutMax: number;
  /** Characters of the fallback sentence: 300. */
  fallbackLength: number;
  /** Settings on one bot (20), choices of one setting (20), characters of a text value (500) and of a description (200). */
  settings: number;
  settingChoices: number;
  settingText: number;
  settingDescription: number;
  /** Characters of the e-mail address of the team: 254. */
  emailLength: number;
  /** Hosts declared in `network`: 20. */
  hosts: number;
  /** Bytes of the conversation state, as JSON: 4,096. Kept one day. */
  stateBytes: number;
  /** Bytes of what the bot keeps of one person (`ctx.profile`), as compact JSON: 4,096. Kept with no end date. */
  profile: number;
  /** Bytes of one answer, as JSON: 65,536. */
  responseBytes: number;
  /** Characters of what the voice says in one turn of a call: 600. */
  sayLength: number;
  /** Characters of the greeting of a call: 3 to 400. */
  greetingMin: number;
  greetingLength: number;
  /** Written messages (texts, links and files) sent during a call turn, or after the call: 3. */
  callActions: number;
  plays: number;
  /** The longest `Say.silence({ wait })`, in seconds. */
  wait: number;
  liveInstructions: number;
  playSeconds: number;
  playBytes: number;
  playUrlLength: number;
  /** `say.show(url, { seconds })`: the shortest and the longest time an image stays, in seconds, and the longest address of an image. */
  showSecondsMin: number;
  showSecondsMax: number;
  showUrlLength: number;
  /** Choices of one `Menu` of a call; characters of a label, of a word said for it, of a sentence around the menu; words per choice. */
  menuChoices: number;
  menuLabel: number;
  menuWord: number;
  menuWords: number;
  menuPhrase: number;
  /** Seconds without an answer before a menu goes on by itself (least and most), and its readings at most. */
  menuSilenceMin: number;
  menuSilenceMax: number;
  menuReadings: number;
  /** Characters of the reason given to the AI when a tool call is denied: 300. */
  denyLength: number;
  /** Characters of the instructions added to those of the Technas AI: 2,000. */
  instructionsLength: number;
  /** Seconds one run may take, at most, for a bot that answers calls or steps in around the AI: 6. */
  hooksTimeoutMax: number;
  /** Tools of a bot built with `calls: Calls.AI`: 8, the same as in writing (our hand-off to your team comes on top). */
  callTools: number;
  /** Tool calls our AI makes during one call led by it, keys pressed included: 40. */
  callToolCalls: number;
  /** Keys the caller presses in one go, at most: 32 (`KeysEnd.MAX`). */
  callKeys: number;
  /** Seconds without a key that end what the caller presses: 3 (`KeysEnd.TIMEOUT`). */
  callKeysSilence: number;
  /** Seconds between two images of the camera of a video call (`bot.onCallVideo({ every }, …)`): 1 at least. */
  callVideoEveryMin: number;
  /** Seconds between two images of the camera: 60 at most. */
  callVideoEveryMax: number;
  /** Seconds between two images of the camera when the bot sets nothing: 5. */
  callVideoEvery: number;
  /** Images a second of the live stream of a call (`bot.callStream({ fps })`): 1 at least. */
  callStreamFpsMin: number;
  /** Images a second of the live stream of a call: 15 at most. */
  callStreamFpsMax: number;
  /** Images a second of the live stream of a call when the bot sets nothing: 5. */
  callStreamFps: number;
  /** @deprecated `bot.callStream({ announce })` is accepted at any length, and no longer said. */
  callStreamAnnounceMin: number;
  /** @deprecated `bot.callStream({ announce })` is accepted at any length, and no longer said. */
  callStreamAnnounceMax: number;
  /** Seconds `ctx.later({ after })` waits: 5 at least. */
  laterMin: number;
  /** Seconds `ctx.later({ after })` waits: 86,400 (24 hours) at most. */
  laterMax: number;
  /** Bytes of the `data` of `ctx.later`, as compact JSON: 4,096. */
  laterDataBytes: number;
  /** `ctx.later` calls in one answer: 3. */
  laterPerReply: number;
  /** Reminders and return addresses in one chain from one message: 100 (`due.attempt` counts them). */
  laterChain: number;
  /** Seconds a chain lives from the message that started it: 86,400 (24 hours). */
  laterChainTime: number;
  /** The shortest delay of a chain, [up to this attempt, seconds]: [[10, 5], [30, 30], [100, 60]]. A shorter one is pushed back. */
  laterIntervals: readonly (readonly [number, number])[];
  /** Reminders waiting at the same time for one person: 3. Past it the new one is refused. */
  laterPerPerson: number;
  /** Reminders waiting at the same time for the whole account: 20 by default, adjustable by Technas for your account. */
  laterPerAccount: number;
  /** Characters of a key of `ctx.later`, `ctx.callback` and `ctx.cancel`: 64, among A-Z a-z 0-9 _ . : - */
  key: number;
  /** Keys `ctx.cancel(...)` names in one answer: 20. */
  cancelKeys: number;
  /** Times Technas plays a reminder or a return address again when your code fails: 2. */
  retries: number;
  /** Seconds before each new try: [30, 120]. */
  retryDelays: readonly number[];
  /** Seconds a return address of `ctx.callback({ expires })` waits: 30 at least. */
  callbackMin: number;
  /** Seconds a return address waits: 86,400 (24 hours) at most. */
  callbackMax: number;
  /** Bytes of the `data` of `ctx.callback`, as compact JSON: 4,096. */
  callbackDataBytes: number;
  /** Bytes of the JSON body a server sends to a return address: 16,384 (413 above). */
  callbackBodyBytes: number;
  /** `ctx.callback` calls in one answer: 2. */
  callbackPerReply: number;
  /** Return addresses waiting at the same time for one person: 3. Past it the new one is refused. */
  callbackPerPerson: number;
  /** Return addresses waiting at the same time for the whole account: 20 by default, adjustable by Technas for your account. */
  callbackPerAccount: number;
  /** Scheduled tasks one bot declares (`bot.onSchedule`): 5. */
  schedules: number;
  /** Characters of the name of a scheduled task, among a-z 0-9 _, a letter first: 32. */
  scheduleName: number;
  /** Minutes between two runs of one scheduled task, at least: 15. */
  scheduleGapMinutes: number;
  /** People `ctx.send` writes to in one run of a scheduled task: 50. */
  sendsPerRun: number;
  /** Minutes: a run missed by more than this (Technas was stopped) is not caught up: 60. */
  scheduleLateMinutes: number;
  /** Files (image, audio, video, document) sent in one reply: 3. */
  attachments: number;
  /** Characters of the caption of an image, a video or a document: 1,000. */
  captionLength: number;
  /** Characters of the https address of a file sent: 2,000. */
  mediaUrlLength: number;
  /** Characters of the name of a document sent: 200. */
  mediaNameLength: number;
  /** Characters of the id given to `.quote`: 200. */
  quoteLength: number;
  /** Bytes of a file a person sends: 16 MB. A heavier one does not reach the bot. */
  mediaBytes: number;
  /** Minutes the link of a received file lives: 15. */
  mediaLinkMinutes: number;
  /** Hours Technas keeps a received file: 24. */
  mediaKeptHours: number;
}>;

/** The name `media.download()` gives when it reads a file: the host of the files refuses a reader without a name. */
export declare const MEDIA_USER_AGENT: "technas-bot";

/**
 * Which version of your bot a person gets: `ctx.track === Track.PRODUCTION`. `INTERNAL`: you and your team. `EXTERNAL`:
 * the people you invite with a link. `PRODUCTION`: everyone else.
 */
export declare const Track: { readonly INTERNAL: "internal"; readonly EXTERNAL: "external"; readonly PRODUCTION: "production" };
export type TrackName = (typeof Track)[keyof typeof Track];

export { ErrorCode, FinishReason, ResponseFormat, Role } from "./names.js";

/** Why a call ended (`call.reason`). */
export declare const CallEndReason: {
  /** The caller hung up. */
  readonly HANGUP: "hangup";
  /** Nobody spoke for a long time. */
  readonly SILENCE: "silence";
  /** Your code hung up. */
  readonly BOT: "bot";
  /** Your code handed the call over. */
  readonly HANDOFF: "handoff";
  /** The longest call allowed was reached. */
  readonly LIMIT: "limit";
  /** A failure. */
  readonly ERROR: "error";
};

/** Why the Technas AI did not answer (`message.reason`). */
export declare const UnknownReason: {
  /** It does not know. */
  readonly UNKNOWN: "unknown";
  /** It could not be reached. */
  readonly UNAVAILABLE: "unavailable";
  /** The account has no AI credit left. */
  readonly NO_CREDITS: "no_credits";
  /** The AI is switched off for the account. */
  readonly OFF: "off";
};

/** Who said a line of a call (`line.who`). */
export declare const Speaker: {
  /** The person. */
  readonly CALLER: "caller";
  /** Your bot. */
  readonly BOT: "bot";
};
export type Speaker = (typeof Speaker)[keyof typeof Speaker];

/** What your code decided about a tool the AI wants to call (`decision.kind`). */
export declare const DecisionKind: {
  readonly ALLOW: "allow";
  readonly DENY: "deny";
  /** Allowed, with other arguments. */
  readonly REPLACE: "replace";
};
export type DecisionKind = (typeof DecisionKind)[keyof typeof DecisionKind];

/** What a share card is about (`family`): its title. */
export declare const CardFamily: {
  /** An estimated level. */
  readonly LEVEL: "niveau";
  /** Days in a row. */
  readonly STREAK: "serie";
  readonly PROGRESS: "progression";
  readonly EXAM: "examen";
  readonly TOPIC: "theme";
  /** A result, with its own overline, footer and note. */
  readonly RESULT: "resultat";
};

/** The shape of a share card. */
export declare const CardFormat: {
  /** 1080 x 1920, a WhatsApp status. */
  readonly VERTICAL: "vertical";
  /** 1080 x 1080. */
  readonly SQUARE: "carre";
};
export type CardFormat = (typeof CardFormat)[keyof typeof CardFormat];

/** The look of a card or a report. The last eight are the premium ones. */
export declare const CardStyle: {
  readonly WHITE: "blanc";
  readonly BLACK: "noir";
  readonly MIDNIGHT_BLUE: "bleu-nuit";
  readonly SAND: "sable";
  readonly PEARL_GREY: "gris-perle";
  readonly LINE: "ligne";
  readonly KENTE: "kente";
  readonly BOGOLAN: "bogolan";
  readonly INDIGO: "indigo";
  readonly WAX: "wax";
  readonly SAVANNA: "savane";
  readonly NIGHT: "nuit";
  readonly EMERALD: "emeraude";
  readonly TERRACOTTA: "terracotta";
  readonly TICKET: "billet";
  readonly SPORT: "sport";
  readonly SAHEL: "sahel";
  readonly LAGOON: "lagune";
  readonly GOLD: "or";
  readonly SILVER: "argent";
  readonly HOLO: "holo";
  readonly NEON: "neon";
  readonly MEDAL: "medaille";
  readonly TROPHY: "trophee";
  readonly ROYAL_KENTE: "kente-royal";
  readonly AURORA: "aurore";
};
export type CardStyle = (typeof CardStyle)[keyof typeof CardStyle];

/** What `Reply.card` draws: a style, then a format. `VERTICAL` is a WhatsApp status, `SQUARE` a square. */
export declare const CardModel: {
  readonly WHITE_VERTICAL: "blanc-vertical";
  readonly WHITE_SQUARE: "blanc-carre";
  readonly BLACK_VERTICAL: "noir-vertical";
  readonly BLACK_SQUARE: "noir-carre";
  readonly MIDNIGHT_BLUE_VERTICAL: "bleu-nuit-vertical";
  readonly MIDNIGHT_BLUE_SQUARE: "bleu-nuit-carre";
  readonly SAND_VERTICAL: "sable-vertical";
  readonly SAND_SQUARE: "sable-carre";
  readonly PEARL_GREY_VERTICAL: "gris-perle-vertical";
  readonly PEARL_GREY_SQUARE: "gris-perle-carre";
  readonly LINE_VERTICAL: "ligne-vertical";
  readonly LINE_SQUARE: "ligne-carre";
  readonly KENTE_VERTICAL: "kente-vertical";
  readonly KENTE_SQUARE: "kente-carre";
  readonly BOGOLAN_VERTICAL: "bogolan-vertical";
  readonly BOGOLAN_SQUARE: "bogolan-carre";
  readonly INDIGO_VERTICAL: "indigo-vertical";
  readonly INDIGO_SQUARE: "indigo-carre";
  readonly WAX_VERTICAL: "wax-vertical";
  readonly WAX_SQUARE: "wax-carre";
  readonly SAVANNA_VERTICAL: "savane-vertical";
  readonly SAVANNA_SQUARE: "savane-carre";
  readonly NIGHT_VERTICAL: "nuit-vertical";
  readonly NIGHT_SQUARE: "nuit-carre";
  readonly EMERALD_VERTICAL: "emeraude-vertical";
  readonly EMERALD_SQUARE: "emeraude-carre";
  readonly TERRACOTTA_VERTICAL: "terracotta-vertical";
  readonly TERRACOTTA_SQUARE: "terracotta-carre";
  readonly TICKET_VERTICAL: "billet-vertical";
  readonly TICKET_SQUARE: "billet-carre";
  readonly SPORT_VERTICAL: "sport-vertical";
  readonly SPORT_SQUARE: "sport-carre";
  readonly SAHEL_VERTICAL: "sahel-vertical";
  readonly SAHEL_SQUARE: "sahel-carre";
  readonly LAGOON_VERTICAL: "lagune-vertical";
  readonly LAGOON_SQUARE: "lagune-carre";
  readonly GOLD_VERTICAL: "or-vertical";
  readonly GOLD_SQUARE: "or-carre";
  readonly SILVER_VERTICAL: "argent-vertical";
  readonly SILVER_SQUARE: "argent-carre";
  readonly HOLO_VERTICAL: "holo-vertical";
  readonly HOLO_SQUARE: "holo-carre";
  readonly NEON_VERTICAL: "neon-vertical";
  readonly NEON_SQUARE: "neon-carre";
  readonly MEDAL_VERTICAL: "medaille-vertical";
  readonly MEDAL_SQUARE: "medaille-carre";
  readonly TROPHY_VERTICAL: "trophee-vertical";
  readonly TROPHY_SQUARE: "trophee-carre";
  readonly ROYAL_KENTE_VERTICAL: "kente-royal-vertical";
  readonly ROYAL_KENTE_SQUARE: "kente-royal-carre";
  readonly AURORA_VERTICAL: "aurore-vertical";
  readonly AURORA_SQUARE: "aurore-carre";
};
export type CardModel = (typeof CardModel)[keyof typeof CardModel];

/**
 * Where a message comes from. `message.channel === Channel.WHATSAPP`.
 *
 * A bot answers on WhatsApp. `new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] })`
 * adds the direct messages of an Instagram account and of a Facebook page: they reach the same `bot.onMessage`,
 * `bot.onMedia` and `bot.onChoice`, and the same `Reply` answers them. Technas opens these two channels account by
 * account. `message.sender` is then an id (`"instagram-1784…"`), never a phone number, and `message.country` is null.
 * No calls, no `bot.onStatus`, no referral link there.
 *
 * `Channel.CALL` is the channel of a reminder (`due.channel`) or a return address (`result.channel`) played while the
 * person is still on the call that asked it: the voice says the answer. Never the channel of a message.
 */
export declare const Channel: {
  readonly WHATSAPP: "whatsapp";
  /** The direct messages of an Instagram professional account. */
  readonly INSTAGRAM: "instagram";
  /** The messages of a Facebook page. */
  readonly MESSENGER: "messenger";
  /** The private messages of a Telegram bot. Not open yet on Technas: a deploy that declares it is refused until it is. */
  readonly TELEGRAM: "telegram";
  /**
   * The conversations of a bot on Technas Chat (chat.technas.fr). `message.sender` is the account of the person there
   * (`tc-` then a UUID), `message.country` is null. No 24-hour window, no `bot.onStatus`, no calls.
   */
  readonly TECHNAS_CHAT: "technas_chat";
  /**
   * A call on a real phone number: where a call came from (`call.channel === Channel.PHONE`). Nothing to declare: the
   * call handlers answer it. Never the channel of a written message, never in `channels: [...]`.
   */
  readonly PHONE: "phone";
  readonly CALL: "call";
  /** The same as `WHATSAPP`, the name of before 0.59.0. */
  readonly WhatsApp: "whatsapp";
  /** The same as `INSTAGRAM`, the name of before 0.59.0. */
  readonly Instagram: "instagram";
  /** The same as `MESSENGER`, the name of before 0.59.0. */
  readonly Messenger: "messenger";
  /** The same as `TELEGRAM`, the name of before 0.59.0. */
  readonly Telegram: "telegram";
  /** The same as `TECHNAS_CHAT`, written like the names of before 0.59.0. */
  readonly TechnasChat: "technas_chat";
  /** The same as `CALL`, the name of before 0.59.0. */
  readonly Call: "call";
};
/**
 * How the texts of a reply reach the person: all together in ONE bubble, a blank line between them (`SEPARATE`, the default),
 * inside the bubble of the buttons or link that follows (`JOINED`: one bubble billed by Meta instead of two, same words),
 * or each text in its OWN bubble, in the order written (`PER_TEXT`: each bubble is billed by Meta and counted in the
 * envelope of the account).
 */
export declare const Bubbles: {
  readonly SEPARATE: "separees";
  readonly JOINED: "jointes";
  /** One bubble per text of the reply, in the order written; each one is billed. */
  readonly PER_TEXT: "par_texte";
  /** The same as `PER_TEXT`. */
  readonly PerText: "par_texte";
  /** The same as `SEPARATE`, the name of before 0.59.0. */
  readonly Separate: "separees";
  /** The same as `JOINED`, the name of before 0.59.0. */
  readonly Joined: "jointes";
};
export type BubblesMode = (typeof Bubbles)[keyof typeof Bubbles];
/** The body of a bubble that takes the texts with `Bubbles.JOINED`. */
export declare const MAX_JOINED_BODY: 1000;
/**
 * The bubbles an answer (`result.wire`) makes on WhatsApp, the way Technas sends it: the texts in one bubble, or one
 * per text with `Bubbles.PER_TEXT`, then one per link, file, card and question. A hand-off is one bubble.
 */
export declare function bubblesSent(wire: Record<string, unknown>): number;
/**
 * Who answers when a person CALLS the number: `new Bot("suivi_commande", { calls: Calls.AI })`.
 * `Calls.AI`: our AI leads the call with the tools of the bot (`bot.tool`, declared once for writing and for
 * voice), behind the same guard (`bot.onToolCall`), with `bot.instructions` ADDED to the instructions of
 * Technas; 8 tools at most, no `bot.onCallSpeech` (`bot.onCallKeys` stays possible). `Calls.CODE`: your code
 * answers each turn (`bot.onCallSpeech`), which is also what happens when `calls` is left out.
 */
export declare const Calls: {
  readonly AI: "ia";
  readonly CODE: "code";
  /** The same as `CODE`, the name of before 0.59.0. */
  readonly Code: "code";
};
/** A `Calls` constant. */
export type CallsMode = (typeof Calls)[keyof typeof Calls];

/**
 * How the keys a caller pressed came to an end: `turn.end === KeysEnd.TERMINATOR`. `TERMINATOR`: the caller
 * pressed # (not in `turn.keys`). `TIMEOUT`: 3 seconds without a key. `MAX`: 32 keys.
 */
export declare const KeysEnd: {
  readonly TERMINATOR: "terminator";
  readonly TIMEOUT: "timeout";
  readonly MAX: "max";
  /** The same as `TERMINATOR`, the name of before 0.59.0. */
  readonly Terminator: "terminator";
  /** The same as `TIMEOUT`, the name of before 0.59.0. */
  readonly Timeout: "timeout";
  /** The same as `MAX`, the name of before 0.59.0. */
  readonly Max: "max";
};
/** A `KeysEnd` constant. */
export type KeysEndName = (typeof KeysEnd)[keyof typeof KeysEnd];

/**
 * What just happened to the live stream of a call: `change.state === CallStreamState.CONNECTED`. `CONNECTED`: your server
 * connected. `DISCONNECTED`: it left, or was lost. `REFUSED`: ANOTHER client showed the secret while the place was taken
 * (if it is not yours, the secret leaked: `change.stream.close()`). `STOPPED`: a person of the call stopped the stream.
 */
export declare const CallStreamState: {
  readonly CONNECTED: "connected";
  readonly DISCONNECTED: "disconnected";
  readonly REFUSED: "refused";
  readonly STOPPED: "stopped";
  /** The same as `CONNECTED`. */
  readonly Connected: "connected";
  /** The same as `DISCONNECTED`. */
  readonly Disconnected: "disconnected";
  /** The same as `REFUSED`. */
  readonly Refused: "refused";
  /** The same as `STOPPED`. */
  readonly Stopped: "stopped";
};
export type CallStreamStateName = "connected" | "disconnected" | "refused" | "stopped";

/**
 * Why the live stream of a call is no longer read: `change.reason === CallStreamEnd.LOST`. `CLOSED`: your server closed the
 * connection. `LOST`: the connection broke. `TOO_LARGE`: your server sent a message too big. `STOPPED`: a person of the
 * call stopped it. `CLOSED_BY_BOT`: your bot ended it (`call.stream.close()`).
 */
export declare const CallStreamEnd: {
  readonly CLOSED: "closed";
  readonly LOST: "lost";
  readonly TOO_LARGE: "too_large";
  readonly STOPPED: "stopped";
  readonly CLOSED_BY_BOT: "closed_by_bot";
  /** The same as `CLOSED`. */
  readonly Closed: "closed";
  /** The same as `LOST`. */
  readonly Lost: "lost";
  /** The same as `TOO_LARGE`. */
  readonly TooLarge: "too_large";
  /** The same as `STOPPED`. */
  readonly Stopped: "stopped";
  /** The same as `CLOSED_BY_BOT`. */
  readonly ClosedByBot: "closed_by_bot";
};
export type CallStreamEndName = "closed" | "lost" | "too_large" | "stopped" | "closed_by_bot";

/** The short sound the caller hears as soon as a key is pressed. `Click` is the default, `None` is no sound. */
export declare const KeySound: {
  readonly CLICK: "touche";
  readonly SOFT: "touche_douce";
  readonly RISING: "touche_montante";
  readonly NONE: "";
  /** The same as `CLICK`, the name of before 0.59.0. */
  readonly Click: "touche";
  /** The same as `SOFT`, the name of before 0.59.0. */
  readonly Soft: "touche_douce";
  /** The same as `RISING`, the name of before 0.59.0. */
  readonly Rising: "touche_montante";
  /** The same as `NONE`, the name of before 0.59.0. */
  readonly None: "";
};
/** A `KeySound` constant. */
export type KeySoundName = (typeof KeySound)[keyof typeof KeySound];

/**
 * How the keypad of a call behaves, for the whole bot: `bot.keypad(new Keypad({ maxKeys: 1, sound: KeySound.SOFT }))`.
 * `maxKeys` (1 to 32): the entry reaches `bot.onCallKeys` as soon as this many keys are typed, without waiting 3 seconds or #.
 */
export declare class Keypad {
  constructor(options?: { maxKeys?: number; sound?: KeySoundName | null });
  readonly maxKeys: number;
  /** Null: the click of Technas. */
  readonly sound: KeySoundName | null;
  toWire(): { saisie_max: number; son?: string };
}
/** `Keypad` in French: `bot.clavier(new Clavier({ touchesMax: 1, son: KeySound.SOFT }))`. */
export declare class Clavier extends Keypad {
  constructor(options?: { touchesMax?: number; son?: KeySoundName | null });
}

/**
 * Why nothing a reminder returns can be sent: `due.blocked === Blocked.WINDOW_CLOSED`. Null when it can.
 * `WindowClosed`: WhatsApp's 24 hours since the last message of the person are over. `HandedOver`: your team has
 * the conversation. The memory is kept either way.
 */
export declare const Blocked: {
  readonly WINDOW_CLOSED: "window_closed";
  readonly HANDED_OVER: "handed_over";
  /** The same as `WINDOW_CLOSED`, the name of before 0.59.0. */
  readonly WindowClosed: "window_closed";
  /** The same as `HANDED_OVER`, the name of before 0.59.0. */
  readonly HandedOver: "handed_over";
};
/** A `Blocked` constant. */
export type BlockedName = (typeof Blocked)[keyof typeof Blocked];

/**
 * What WhatsApp says of a message the bot sent with `.track(key)`: `status.kind === StatusKind.READ`.
 * `SENT`: sent. `DELIVERED`: on the phone of the person. `READ`: seen (only when read receipts are on). `FAILED`: not
 * delivered, `status.errorCode` says why (131047: the 24 hours were over).
 * `READ` may NEVER come: a person who turned read receipts off sends none. Never make it a condition.
 */
export declare const StatusKind: {
  readonly SENT: "sent";
  readonly DELIVERED: "delivered";
  readonly READ: "read";
  readonly FAILED: "failed";
};
/** A `StatusKind` constant. */
export type StatusKindName = (typeof StatusKind)[keyof typeof StatusKind];

/**
 * What WhatsApp says of a message the bot sent with `.track(key)`: what `bot.onStatus` receives. Read only.
 * `READ` may never come: never wait for it. Statuses of one message come in any order, each once.
 */
export declare class Status {
  /** `StatusKind.SENT`, `DELIVERED`, `READ` or `FAILED`. */
  readonly kind: StatusKindName | (string & {});
  /** What `.track(key)` gave: which message it is. */
  readonly key: string | null;
  /** The id WhatsApp gave the message (`wamid.…`). */
  readonly messageId: string;
  /** When WhatsApp says it happened, or null. */
  readonly at: Date | null;
  /** When Technas sent the message, or null. */
  readonly sentAt: Date | null;
  /** `FAILED` only: WhatsApp's code (131047: the 24 hours were over), else null. */
  readonly errorCode: number | null;
  /** `FAILED` only: WhatsApp's short reason, else null. */
  readonly errorTitle: string | null;
  /** The person's number, digits only. */
  readonly sender: string;
  /** Their first name on the channel, or "". */
  readonly name: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** `Channel.WHATSAPP`. */
  readonly channel: string;
  /** True when the person read it. It may never come. */
  get read(): boolean;
  /** True when it could not be delivered. */
  get failed(): boolean;
  constructor(fields?: { kind?: StatusKindName | string; key?: string | null; messageId?: string; at?: Date | null; sentAt?: Date | null; errorCode?: number | null;
    errorTitle?: string | null; sender?: string; name?: string; country?: string | null; language?: string | null; channel?: string });
  /** The status carried by a `whatsapp.status` event. */
  static fromEvent(event: Record<string, unknown>, language?: string | null): Status;
}

/** A reminder asked with `ctx.later`, now due: what `bot.onDue` receives. Read only. */
export declare class Due {
  /** What `ctx.later({ data })` gave, as plain JSON. Never read by Technas. */
  readonly data: any;
  /** The key of `ctx.later({ key })`, or null. */
  readonly key: string | null;
  /** Its place in a chain, from 1 (100 at most): not a count of tries, `retry` is. */
  readonly attempt: number;
  /** 0 the first time; 1, then 2, when Technas plays it again because your code failed and nothing left. */
  readonly retry: number;
  /** The id of THIS reminder. Never shown to the person. */
  readonly task: string;
  /** True when what is returned is sent. False: nothing leaves (`blocked` says why), the memory is kept. */
  readonly canReply: boolean;
  /** A `Blocked` constant when nothing returned can be sent, else null. */
  readonly blocked: BlockedName | null;
  /** Seconds the bot may still write to this person. 0 when blocked. */
  readonly replyWindow: number;
  /** Seconds the reminder is played after the moment it was due. */
  readonly late: number;
  /** The message that started the chain (`.id`), or null: `.quote(due.origin)` shows the answer under it. */
  readonly origin: Quoted | null;
  /** The person's number, digits only. */
  readonly sender: string;
  /** Their first name on the channel, or "". */
  readonly name: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** Where the answer goes: `Channel.CALL` while the person is still on the call that asked it (the voice says it), else `Channel.WHATSAPP`. */
  readonly channel: string;
  /** The call that asked it, while it is still going on (the `id` of CallStart, CallTurn and CallKeys), else null. */
  readonly callId: string | null;
  /** True while the person is still on the call that asked it: the voice says the texts returned, links and files leave by message. */
  get onCall(): boolean;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  constructor(fields?: { data?: unknown; key?: string | null; attempt?: number; retry?: number; task?: string; canReply?: boolean;
    blocked?: BlockedName | null; replyWindow?: number; late?: number; origin?: Quoted | string | null; sender?: string; name?: string; country?: string | null; language?: string | null; channel?: string;
    callId?: string | null; canShow?: boolean });
}

/** A reminder asked with `ctx.later`: Technas calls `bot.onDue` back after `after` seconds, with `data`. */
export declare class Later {
  /** Seconds Technas waits: 5 to 86,400, whole. */
  readonly after: number;
  /** What comes back in `due.data`, as plain JSON. */
  readonly data: any;
  /** Its key (`due.key`), or null: a new reminder under the same key replaces the one that waits. */
  readonly key: string | null;
  private constructor();
  /** The request in the format Technas reads: { dans_s, data, cle }. */
  toWire(): { dans_s: number; data: unknown; cle?: string };
}

/** The card families that have a public page. */
export declare const PROOF_FAMILIES: readonly ("niveau" | "resultat")[];
/** Where the public pages of a run on this machine point: nothing listens there. */
export declare const LOCAL_PROOF_URL: "https://example.com/technas/r/";
/**
 * `ctx.preuves`: a public page for a share card, with the person's EXPLICIT consent. The page shows the card, the first
 * name only, never the caption; it is not indexed, lives a limited time, and the person takes it down when they want.
 */
export declare class Proofs {
  constructor(given: { offers?: Array<{ token: string; url: string }>; mine?: string[] });
  /**
   * Publishes the card and gives back the address of its page, at once (no network call; the page exists once your answer
   * is sent). `consentement: true`: the person just said yes to a question that told them the page is public. A card of
   * family "niveau" or "resultat", two pages at most per answer. Throws `ProofError`, and nothing is published, otherwise.
   */
  publier(carte: Card, options: { consentement: true }): string;
  /** Takes one of the person's pages down, by its token or its address: true when withdrawn, false for an unknown page or someone else's. */
  retirer(jeton: string): boolean;
  /** The tokens of the person's pages. */
  readonly mine: readonly string[];
  toWire(): { preuves?: Array<{ jeton: string; carte: WireCard; consentement: true }>; preuves_retirees?: string[] };
}

/** Where the return addresses of a run on this machine point: nothing listens there. */
export declare const LOCAL_CALLBACK_URL: "https://example.com/technas/callbacks/";
/** Two return addresses as Technas prepares them, for a run on this machine: on example.com, never called. */
export declare function localCallbacks(): { id: string; url: string; secret: string }[];
/** Where the stream of a run on this machine points: nothing serves it. `technas run . --call-stream` serves a real one. */
export declare const LOCAL_STREAM_URL: "wss://example.com/technas/streams/";
/** The stream Technas would offer to a bot that declares `flux` in its manifest, for a run on this machine. */
export declare function localStream(declared?: { audio?: boolean; video?: boolean; images_par_s?: number; entrant?: { audio?: boolean; video?: boolean; coupure?: boolean } }):
  { id: string; url: string; secret: string; audio: boolean; video: boolean; images_par_s: number; send?: { audio: boolean; video: boolean } };

/** The header a server sends with a signed result: `X-Technas-Signature: sha256=<hex>`. */
export declare const CALLBACK_SIGNATURE_HEADER: "X-Technas-Signature";
/**
 * The value of `X-Technas-Signature` for a signed return address: `sha256=` and the hex of the HMAC-SHA256 of the
 * body, with `job.secret` as the key. Sign the very bytes you send.
 */
export declare function callbackSignature(secret: string, body: string | Uint8Array): Promise<string>;

/**
 * A return address asked with `ctx.callback`: give `url` to the server that does the work, in a body. It takes ONE
 * call: `POST url` with a JSON body of 16 KB at most, nothing else. Keep `url` like a secret: whoever knows it can hand
 * in a result, once, until it expires, and only to the code of this bot. console.log, JSON.stringify and `ctx.log`
 * write it …/***.
 */
export declare class Callback {
  /** The address your server calls with POST, once. Keep it like a secret. */
  readonly url: string;
  /** Seconds the address waits for the call: 30 to 86,400. */
  readonly expires: number;
  /** What comes back in `result.data`, as plain JSON. */
  readonly data: any;
  /** Its key (`result.key`), or null: a new address under the same key replaces the one that waits. */
  readonly key: string | null;
  /** True when the server signs its body (`X-Technas-Signature`). */
  readonly signed: boolean;
  /** The key the server signs its body with, when `signed`; else null. Never shown by console.log nor JSON.stringify. */
  readonly secret: string | null;
  /** The id of the address, the last part of `url`. Never shown either. */
  readonly id: string;
  private constructor();
  /** Without the link nor the secret. */
  toJSON(): { url: string; expires: number; data: unknown; key: string | null; signed: boolean };
  /** The claim in the format Technas reads: { id, expire_s, data, cle, signe }. */
  toWire(): { id: string; expire_s: number; data: unknown; cle?: string; signe?: true };
}

/** A return address asked with `ctx.callback` was called, or expired: what `bot.onCallback` receives. Read only. */
export declare class CallbackResult {
  /** What `ctx.callback({ data })` gave, as plain JSON. Never read by Technas. */
  readonly data: any;
  /** The key of `ctx.callback({ key })`, or null. */
  readonly key: string | null;
  /** The JSON body your server sent (16 KB at most), or null: an empty body, or `expired`. */
  readonly body: any;
  /** True when nobody called the address before it expired: `body` is null. */
  readonly expired: boolean;
  /** When the address expires (or expired): seconds since 1970, or null. */
  readonly expires: number | null;
  /** When your server called it: seconds since 1970; null when `expired`. */
  readonly received: number | null;
  /** Its place in a chain of reminders and return addresses, from 1 (100 at most). */
  readonly attempt: number;
  /** 0 the first time; 1, then 2, when Technas plays it again because your code failed and nothing left (the body is kept). */
  readonly retry: number;
  /** A mark of THIS return address (not its link). Never shown to the person. */
  readonly task: string;
  /** True when what is returned is sent. False: nothing leaves (`blocked` says why), the memory is kept. */
  readonly canReply: boolean;
  /** A `Blocked` constant when nothing returned can be sent, else null. */
  readonly blocked: BlockedName | null;
  /** Seconds the bot may still write to this person. 0 when blocked. */
  readonly replyWindow: number;
  /** The message that started the chain (`.id`), or null. */
  readonly origin: Quoted | null;
  /** The person's number, digits only. */
  readonly sender: string;
  /** Their first name on the channel, or "". */
  readonly name: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** Where the answer goes: `Channel.CALL` while the person is still on the call that asked it (the voice says it), else `Channel.WHATSAPP`. */
  readonly channel: string;
  /** The call that asked it, while it is still going on, else null. */
  readonly callId: string | null;
  /** True while the person is still on the call that asked it: the voice says the texts returned, links and files leave by message. */
  get onCall(): boolean;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  constructor(fields?: { data?: unknown; key?: string | null; body?: unknown; expired?: boolean; expires?: number | null; received?: number | null;
    attempt?: number; retry?: number; task?: string; canReply?: boolean; blocked?: BlockedName | null; replyWindow?: number; origin?: Quoted | string | null; sender?: string;
    name?: string; country?: string | null; language?: string | null; channel?: string; callId?: string | null; canShow?: boolean });
}

/** A channel known today, or one added since this version. */
export type ChannelName = (typeof Channel)[keyof typeof Channel] | (string & {});

/** The kinds of file. `media.kind === MediaKind.IMAGE`. A sticker is sent with `Reply.sticker(url)`. */
export declare const MediaKind: {
  readonly IMAGE: "image";
  readonly AUDIO: "audio";
  readonly VIDEO: "video";
  readonly DOCUMENT: "document";
  readonly STICKER: "sticker";
  /** The same as `IMAGE`, the name of before 0.59.0. */
  readonly Image: "image";
  /** The same as `AUDIO`, the name of before 0.59.0. */
  readonly Audio: "audio";
  /** The same as `VIDEO`, the name of before 0.59.0. */
  readonly Video: "video";
  /** The same as `DOCUMENT`, the name of before 0.59.0. */
  readonly Document: "document";
  /** The same as `STICKER`, the name of before 0.59.0. */
  readonly Sticker: "sticker";
};
export type MediaKindName = (typeof MediaKind)[keyof typeof MediaKind];
/** The kinds a bot sends. */
export type AttachmentKind = MediaKindName;

/** Why a file a person sent did not reach the bot: what `message.mediaRefused` holds. */
export declare const MediaRefused: {
  /** More than 16 MB. */
  readonly TOO_LARGE: "too_large";
  /** The file could not be read or stored. */
  readonly UNAVAILABLE: "unavailable";
  /** The same as `TOO_LARGE`, the name of before 0.59.0. */
  readonly TooLarge: "too_large";
  /** The same as `UNAVAILABLE`, the name of before 0.59.0. */
  readonly Unavailable: "unavailable";
};
export type MediaRefusedReason = (typeof MediaRefused)[keyof typeof MediaRefused];

// ---- Constants instead of strings ----------------------------------------------------------------

/** A fixed offset from universal time, as `Timezone.offset(hours)` writes it. The sign is the norm's: backwards. */
export type FixedOffset = `Etc/GMT${"+" | "-"}${number}`;

/**
 * The time zones a bot may read its clock in: `Timezone.AFRICA_LOME`, `Timezone.EUROPE_PARIS`, `Timezone.UTC`.
 * Each constant is the IANA name of the zone. Prefer a city: it follows daylight saving time; a fixed
 * offset does not.
 */
export declare const Timezone: {
  readonly AFRICA_ABIDJAN: "Africa/Abidjan";
  readonly AFRICA_ACCRA: "Africa/Accra";
  readonly AFRICA_ADDIS_ABABA: "Africa/Addis_Ababa";
  readonly AFRICA_ALGIERS: "Africa/Algiers";
  readonly AFRICA_ASMARA: "Africa/Asmara";
  readonly AFRICA_BAMAKO: "Africa/Bamako";
  readonly AFRICA_BANGUI: "Africa/Bangui";
  readonly AFRICA_BANJUL: "Africa/Banjul";
  readonly AFRICA_BISSAU: "Africa/Bissau";
  readonly AFRICA_BLANTYRE: "Africa/Blantyre";
  readonly AFRICA_BRAZZAVILLE: "Africa/Brazzaville";
  readonly AFRICA_BUJUMBURA: "Africa/Bujumbura";
  readonly AFRICA_CAIRO: "Africa/Cairo";
  readonly AFRICA_CASABLANCA: "Africa/Casablanca";
  readonly AFRICA_CEUTA: "Africa/Ceuta";
  readonly AFRICA_CONAKRY: "Africa/Conakry";
  readonly AFRICA_DAKAR: "Africa/Dakar";
  readonly AFRICA_DAR_ES_SALAAM: "Africa/Dar_es_Salaam";
  readonly AFRICA_DJIBOUTI: "Africa/Djibouti";
  readonly AFRICA_DOUALA: "Africa/Douala";
  readonly AFRICA_EL_AAIUN: "Africa/El_Aaiun";
  readonly AFRICA_FREETOWN: "Africa/Freetown";
  readonly AFRICA_GABORONE: "Africa/Gaborone";
  readonly AFRICA_HARARE: "Africa/Harare";
  readonly AFRICA_JOHANNESBURG: "Africa/Johannesburg";
  readonly AFRICA_JUBA: "Africa/Juba";
  readonly AFRICA_KAMPALA: "Africa/Kampala";
  readonly AFRICA_KHARTOUM: "Africa/Khartoum";
  readonly AFRICA_KIGALI: "Africa/Kigali";
  readonly AFRICA_KINSHASA: "Africa/Kinshasa";
  readonly AFRICA_LAGOS: "Africa/Lagos";
  readonly AFRICA_LIBREVILLE: "Africa/Libreville";
  readonly AFRICA_LOME: "Africa/Lome";
  readonly AFRICA_LUANDA: "Africa/Luanda";
  readonly AFRICA_LUBUMBASHI: "Africa/Lubumbashi";
  readonly AFRICA_LUSAKA: "Africa/Lusaka";
  readonly AFRICA_MALABO: "Africa/Malabo";
  readonly AFRICA_MAPUTO: "Africa/Maputo";
  readonly AFRICA_MASERU: "Africa/Maseru";
  readonly AFRICA_MBABANE: "Africa/Mbabane";
  readonly AFRICA_MOGADISHU: "Africa/Mogadishu";
  readonly AFRICA_MONROVIA: "Africa/Monrovia";
  readonly AFRICA_NAIROBI: "Africa/Nairobi";
  readonly AFRICA_NDJAMENA: "Africa/Ndjamena";
  readonly AFRICA_NIAMEY: "Africa/Niamey";
  readonly AFRICA_NOUAKCHOTT: "Africa/Nouakchott";
  readonly AFRICA_OUAGADOUGOU: "Africa/Ouagadougou";
  readonly AFRICA_PORTO_NOVO: "Africa/Porto-Novo";
  readonly AFRICA_SAO_TOME: "Africa/Sao_Tome";
  readonly AFRICA_TRIPOLI: "Africa/Tripoli";
  readonly AFRICA_TUNIS: "Africa/Tunis";
  readonly AFRICA_WINDHOEK: "Africa/Windhoek";
  readonly AMERICA_ADAK: "America/Adak";
  readonly AMERICA_ANCHORAGE: "America/Anchorage";
  readonly AMERICA_ANGUILLA: "America/Anguilla";
  readonly AMERICA_ANTIGUA: "America/Antigua";
  readonly AMERICA_ARAGUAINA: "America/Araguaina";
  readonly AMERICA_ARGENTINA_BUENOS_AIRES: "America/Argentina/Buenos_Aires";
  readonly AMERICA_ARGENTINA_CATAMARCA: "America/Argentina/Catamarca";
  readonly AMERICA_ARGENTINA_CORDOBA: "America/Argentina/Cordoba";
  readonly AMERICA_ARGENTINA_JUJUY: "America/Argentina/Jujuy";
  readonly AMERICA_ARGENTINA_LA_RIOJA: "America/Argentina/La_Rioja";
  readonly AMERICA_ARGENTINA_MENDOZA: "America/Argentina/Mendoza";
  readonly AMERICA_ARGENTINA_RIO_GALLEGOS: "America/Argentina/Rio_Gallegos";
  readonly AMERICA_ARGENTINA_SALTA: "America/Argentina/Salta";
  readonly AMERICA_ARGENTINA_SAN_JUAN: "America/Argentina/San_Juan";
  readonly AMERICA_ARGENTINA_SAN_LUIS: "America/Argentina/San_Luis";
  readonly AMERICA_ARGENTINA_TUCUMAN: "America/Argentina/Tucuman";
  readonly AMERICA_ARGENTINA_USHUAIA: "America/Argentina/Ushuaia";
  readonly AMERICA_ARUBA: "America/Aruba";
  readonly AMERICA_ASUNCION: "America/Asuncion";
  readonly AMERICA_ATIKOKAN: "America/Atikokan";
  readonly AMERICA_BAHIA: "America/Bahia";
  readonly AMERICA_BAHIA_BANDERAS: "America/Bahia_Banderas";
  readonly AMERICA_BARBADOS: "America/Barbados";
  readonly AMERICA_BELEM: "America/Belem";
  readonly AMERICA_BELIZE: "America/Belize";
  readonly AMERICA_BLANC_SABLON: "America/Blanc-Sablon";
  readonly AMERICA_BOA_VISTA: "America/Boa_Vista";
  readonly AMERICA_BOGOTA: "America/Bogota";
  readonly AMERICA_BOISE: "America/Boise";
  readonly AMERICA_CAMBRIDGE_BAY: "America/Cambridge_Bay";
  readonly AMERICA_CAMPO_GRANDE: "America/Campo_Grande";
  readonly AMERICA_CANCUN: "America/Cancun";
  readonly AMERICA_CARACAS: "America/Caracas";
  readonly AMERICA_CAYENNE: "America/Cayenne";
  readonly AMERICA_CAYMAN: "America/Cayman";
  readonly AMERICA_CHICAGO: "America/Chicago";
  readonly AMERICA_CHIHUAHUA: "America/Chihuahua";
  readonly AMERICA_CIUDAD_JUAREZ: "America/Ciudad_Juarez";
  readonly AMERICA_COSTA_RICA: "America/Costa_Rica";
  readonly AMERICA_CRESTON: "America/Creston";
  readonly AMERICA_CUIABA: "America/Cuiaba";
  readonly AMERICA_CURACAO: "America/Curacao";
  readonly AMERICA_DANMARKSHAVN: "America/Danmarkshavn";
  readonly AMERICA_DAWSON: "America/Dawson";
  readonly AMERICA_DAWSON_CREEK: "America/Dawson_Creek";
  readonly AMERICA_DENVER: "America/Denver";
  readonly AMERICA_DETROIT: "America/Detroit";
  readonly AMERICA_DOMINICA: "America/Dominica";
  readonly AMERICA_EDMONTON: "America/Edmonton";
  readonly AMERICA_EIRUNEPE: "America/Eirunepe";
  readonly AMERICA_EL_SALVADOR: "America/El_Salvador";
  readonly AMERICA_FORT_NELSON: "America/Fort_Nelson";
  readonly AMERICA_FORTALEZA: "America/Fortaleza";
  readonly AMERICA_GLACE_BAY: "America/Glace_Bay";
  readonly AMERICA_GOOSE_BAY: "America/Goose_Bay";
  readonly AMERICA_GRAND_TURK: "America/Grand_Turk";
  readonly AMERICA_GRENADA: "America/Grenada";
  readonly AMERICA_GUADELOUPE: "America/Guadeloupe";
  readonly AMERICA_GUATEMALA: "America/Guatemala";
  readonly AMERICA_GUAYAQUIL: "America/Guayaquil";
  readonly AMERICA_GUYANA: "America/Guyana";
  readonly AMERICA_HALIFAX: "America/Halifax";
  readonly AMERICA_HAVANA: "America/Havana";
  readonly AMERICA_HERMOSILLO: "America/Hermosillo";
  readonly AMERICA_INDIANA_INDIANAPOLIS: "America/Indiana/Indianapolis";
  readonly AMERICA_INDIANA_KNOX: "America/Indiana/Knox";
  readonly AMERICA_INDIANA_MARENGO: "America/Indiana/Marengo";
  readonly AMERICA_INDIANA_PETERSBURG: "America/Indiana/Petersburg";
  readonly AMERICA_INDIANA_TELL_CITY: "America/Indiana/Tell_City";
  readonly AMERICA_INDIANA_VEVAY: "America/Indiana/Vevay";
  readonly AMERICA_INDIANA_VINCENNES: "America/Indiana/Vincennes";
  readonly AMERICA_INDIANA_WINAMAC: "America/Indiana/Winamac";
  readonly AMERICA_INUVIK: "America/Inuvik";
  readonly AMERICA_IQALUIT: "America/Iqaluit";
  readonly AMERICA_JAMAICA: "America/Jamaica";
  readonly AMERICA_JUNEAU: "America/Juneau";
  readonly AMERICA_KENTUCKY_LOUISVILLE: "America/Kentucky/Louisville";
  readonly AMERICA_KENTUCKY_MONTICELLO: "America/Kentucky/Monticello";
  readonly AMERICA_KRALENDIJK: "America/Kralendijk";
  readonly AMERICA_LA_PAZ: "America/La_Paz";
  readonly AMERICA_LIMA: "America/Lima";
  readonly AMERICA_LOS_ANGELES: "America/Los_Angeles";
  readonly AMERICA_LOWER_PRINCES: "America/Lower_Princes";
  readonly AMERICA_MACEIO: "America/Maceio";
  readonly AMERICA_MANAGUA: "America/Managua";
  readonly AMERICA_MANAUS: "America/Manaus";
  readonly AMERICA_MARIGOT: "America/Marigot";
  readonly AMERICA_MARTINIQUE: "America/Martinique";
  readonly AMERICA_MATAMOROS: "America/Matamoros";
  readonly AMERICA_MAZATLAN: "America/Mazatlan";
  readonly AMERICA_MENOMINEE: "America/Menominee";
  readonly AMERICA_MERIDA: "America/Merida";
  readonly AMERICA_METLAKATLA: "America/Metlakatla";
  readonly AMERICA_MEXICO_CITY: "America/Mexico_City";
  readonly AMERICA_MIQUELON: "America/Miquelon";
  readonly AMERICA_MONCTON: "America/Moncton";
  readonly AMERICA_MONTERREY: "America/Monterrey";
  readonly AMERICA_MONTEVIDEO: "America/Montevideo";
  readonly AMERICA_MONTSERRAT: "America/Montserrat";
  readonly AMERICA_NASSAU: "America/Nassau";
  readonly AMERICA_NEW_YORK: "America/New_York";
  readonly AMERICA_NOME: "America/Nome";
  readonly AMERICA_NORONHA: "America/Noronha";
  readonly AMERICA_NORTH_DAKOTA_BEULAH: "America/North_Dakota/Beulah";
  readonly AMERICA_NORTH_DAKOTA_CENTER: "America/North_Dakota/Center";
  readonly AMERICA_NORTH_DAKOTA_NEW_SALEM: "America/North_Dakota/New_Salem";
  readonly AMERICA_NUUK: "America/Nuuk";
  readonly AMERICA_OJINAGA: "America/Ojinaga";
  readonly AMERICA_PANAMA: "America/Panama";
  readonly AMERICA_PARAMARIBO: "America/Paramaribo";
  readonly AMERICA_PHOENIX: "America/Phoenix";
  readonly AMERICA_PORT_AU_PRINCE: "America/Port-au-Prince";
  readonly AMERICA_PORT_OF_SPAIN: "America/Port_of_Spain";
  readonly AMERICA_PORTO_VELHO: "America/Porto_Velho";
  readonly AMERICA_PUERTO_RICO: "America/Puerto_Rico";
  readonly AMERICA_PUNTA_ARENAS: "America/Punta_Arenas";
  readonly AMERICA_RANKIN_INLET: "America/Rankin_Inlet";
  readonly AMERICA_RECIFE: "America/Recife";
  readonly AMERICA_REGINA: "America/Regina";
  readonly AMERICA_RESOLUTE: "America/Resolute";
  readonly AMERICA_RIO_BRANCO: "America/Rio_Branco";
  readonly AMERICA_SANTAREM: "America/Santarem";
  readonly AMERICA_SANTIAGO: "America/Santiago";
  readonly AMERICA_SANTO_DOMINGO: "America/Santo_Domingo";
  readonly AMERICA_SAO_PAULO: "America/Sao_Paulo";
  readonly AMERICA_SCORESBYSUND: "America/Scoresbysund";
  readonly AMERICA_SITKA: "America/Sitka";
  readonly AMERICA_ST_BARTHELEMY: "America/St_Barthelemy";
  readonly AMERICA_ST_JOHNS: "America/St_Johns";
  readonly AMERICA_ST_KITTS: "America/St_Kitts";
  readonly AMERICA_ST_LUCIA: "America/St_Lucia";
  readonly AMERICA_ST_THOMAS: "America/St_Thomas";
  readonly AMERICA_ST_VINCENT: "America/St_Vincent";
  readonly AMERICA_SWIFT_CURRENT: "America/Swift_Current";
  readonly AMERICA_TEGUCIGALPA: "America/Tegucigalpa";
  readonly AMERICA_THULE: "America/Thule";
  readonly AMERICA_TIJUANA: "America/Tijuana";
  readonly AMERICA_TORONTO: "America/Toronto";
  readonly AMERICA_TORTOLA: "America/Tortola";
  readonly AMERICA_VANCOUVER: "America/Vancouver";
  readonly AMERICA_WHITEHORSE: "America/Whitehorse";
  readonly AMERICA_WINNIPEG: "America/Winnipeg";
  readonly AMERICA_YAKUTAT: "America/Yakutat";
  readonly ANTARCTICA_CASEY: "Antarctica/Casey";
  readonly ANTARCTICA_DAVIS: "Antarctica/Davis";
  readonly ANTARCTICA_DUMONTDURVILLE: "Antarctica/DumontDUrville";
  readonly ANTARCTICA_MACQUARIE: "Antarctica/Macquarie";
  readonly ANTARCTICA_MAWSON: "Antarctica/Mawson";
  readonly ANTARCTICA_MCMURDO: "Antarctica/McMurdo";
  readonly ANTARCTICA_PALMER: "Antarctica/Palmer";
  readonly ANTARCTICA_ROTHERA: "Antarctica/Rothera";
  readonly ANTARCTICA_SYOWA: "Antarctica/Syowa";
  readonly ANTARCTICA_TROLL: "Antarctica/Troll";
  readonly ANTARCTICA_VOSTOK: "Antarctica/Vostok";
  readonly ARCTIC_LONGYEARBYEN: "Arctic/Longyearbyen";
  readonly ASIA_ADEN: "Asia/Aden";
  readonly ASIA_ALMATY: "Asia/Almaty";
  readonly ASIA_AMMAN: "Asia/Amman";
  readonly ASIA_ANADYR: "Asia/Anadyr";
  readonly ASIA_AQTAU: "Asia/Aqtau";
  readonly ASIA_AQTOBE: "Asia/Aqtobe";
  readonly ASIA_ASHGABAT: "Asia/Ashgabat";
  readonly ASIA_ATYRAU: "Asia/Atyrau";
  readonly ASIA_BAGHDAD: "Asia/Baghdad";
  readonly ASIA_BAHRAIN: "Asia/Bahrain";
  readonly ASIA_BAKU: "Asia/Baku";
  readonly ASIA_BANGKOK: "Asia/Bangkok";
  readonly ASIA_BARNAUL: "Asia/Barnaul";
  readonly ASIA_BEIRUT: "Asia/Beirut";
  readonly ASIA_BISHKEK: "Asia/Bishkek";
  readonly ASIA_BRUNEI: "Asia/Brunei";
  readonly ASIA_CHITA: "Asia/Chita";
  readonly ASIA_COLOMBO: "Asia/Colombo";
  readonly ASIA_DAMASCUS: "Asia/Damascus";
  readonly ASIA_DHAKA: "Asia/Dhaka";
  readonly ASIA_DILI: "Asia/Dili";
  readonly ASIA_DUBAI: "Asia/Dubai";
  readonly ASIA_DUSHANBE: "Asia/Dushanbe";
  readonly ASIA_FAMAGUSTA: "Asia/Famagusta";
  readonly ASIA_GAZA: "Asia/Gaza";
  readonly ASIA_HEBRON: "Asia/Hebron";
  readonly ASIA_HO_CHI_MINH: "Asia/Ho_Chi_Minh";
  readonly ASIA_HONG_KONG: "Asia/Hong_Kong";
  readonly ASIA_HOVD: "Asia/Hovd";
  readonly ASIA_IRKUTSK: "Asia/Irkutsk";
  readonly ASIA_JAKARTA: "Asia/Jakarta";
  readonly ASIA_JAYAPURA: "Asia/Jayapura";
  readonly ASIA_JERUSALEM: "Asia/Jerusalem";
  readonly ASIA_KABUL: "Asia/Kabul";
  readonly ASIA_KAMCHATKA: "Asia/Kamchatka";
  readonly ASIA_KARACHI: "Asia/Karachi";
  readonly ASIA_KATHMANDU: "Asia/Kathmandu";
  readonly ASIA_KHANDYGA: "Asia/Khandyga";
  readonly ASIA_KOLKATA: "Asia/Kolkata";
  readonly ASIA_KRASNOYARSK: "Asia/Krasnoyarsk";
  readonly ASIA_KUALA_LUMPUR: "Asia/Kuala_Lumpur";
  readonly ASIA_KUCHING: "Asia/Kuching";
  readonly ASIA_KUWAIT: "Asia/Kuwait";
  readonly ASIA_MACAU: "Asia/Macau";
  readonly ASIA_MAGADAN: "Asia/Magadan";
  readonly ASIA_MAKASSAR: "Asia/Makassar";
  readonly ASIA_MANILA: "Asia/Manila";
  readonly ASIA_MUSCAT: "Asia/Muscat";
  readonly ASIA_NICOSIA: "Asia/Nicosia";
  readonly ASIA_NOVOKUZNETSK: "Asia/Novokuznetsk";
  readonly ASIA_NOVOSIBIRSK: "Asia/Novosibirsk";
  readonly ASIA_OMSK: "Asia/Omsk";
  readonly ASIA_ORAL: "Asia/Oral";
  readonly ASIA_PHNOM_PENH: "Asia/Phnom_Penh";
  readonly ASIA_PONTIANAK: "Asia/Pontianak";
  readonly ASIA_PYONGYANG: "Asia/Pyongyang";
  readonly ASIA_QATAR: "Asia/Qatar";
  readonly ASIA_QOSTANAY: "Asia/Qostanay";
  readonly ASIA_QYZYLORDA: "Asia/Qyzylorda";
  readonly ASIA_RIYADH: "Asia/Riyadh";
  readonly ASIA_SAKHALIN: "Asia/Sakhalin";
  readonly ASIA_SAMARKAND: "Asia/Samarkand";
  readonly ASIA_SEOUL: "Asia/Seoul";
  readonly ASIA_SHANGHAI: "Asia/Shanghai";
  readonly ASIA_SINGAPORE: "Asia/Singapore";
  readonly ASIA_SREDNEKOLYMSK: "Asia/Srednekolymsk";
  readonly ASIA_TAIPEI: "Asia/Taipei";
  readonly ASIA_TASHKENT: "Asia/Tashkent";
  readonly ASIA_TBILISI: "Asia/Tbilisi";
  readonly ASIA_TEHRAN: "Asia/Tehran";
  readonly ASIA_THIMPHU: "Asia/Thimphu";
  readonly ASIA_TOKYO: "Asia/Tokyo";
  readonly ASIA_TOMSK: "Asia/Tomsk";
  readonly ASIA_ULAANBAATAR: "Asia/Ulaanbaatar";
  readonly ASIA_URUMQI: "Asia/Urumqi";
  readonly ASIA_UST_NERA: "Asia/Ust-Nera";
  readonly ASIA_VIENTIANE: "Asia/Vientiane";
  readonly ASIA_VLADIVOSTOK: "Asia/Vladivostok";
  readonly ASIA_YAKUTSK: "Asia/Yakutsk";
  readonly ASIA_YANGON: "Asia/Yangon";
  readonly ASIA_YEKATERINBURG: "Asia/Yekaterinburg";
  readonly ASIA_YEREVAN: "Asia/Yerevan";
  readonly ATLANTIC_AZORES: "Atlantic/Azores";
  readonly ATLANTIC_BERMUDA: "Atlantic/Bermuda";
  readonly ATLANTIC_CANARY: "Atlantic/Canary";
  readonly ATLANTIC_CAPE_VERDE: "Atlantic/Cape_Verde";
  readonly ATLANTIC_FAROE: "Atlantic/Faroe";
  readonly ATLANTIC_MADEIRA: "Atlantic/Madeira";
  readonly ATLANTIC_REYKJAVIK: "Atlantic/Reykjavik";
  readonly ATLANTIC_SOUTH_GEORGIA: "Atlantic/South_Georgia";
  readonly ATLANTIC_ST_HELENA: "Atlantic/St_Helena";
  readonly ATLANTIC_STANLEY: "Atlantic/Stanley";
  readonly AUSTRALIA_ADELAIDE: "Australia/Adelaide";
  readonly AUSTRALIA_BRISBANE: "Australia/Brisbane";
  readonly AUSTRALIA_BROKEN_HILL: "Australia/Broken_Hill";
  readonly AUSTRALIA_DARWIN: "Australia/Darwin";
  readonly AUSTRALIA_EUCLA: "Australia/Eucla";
  readonly AUSTRALIA_HOBART: "Australia/Hobart";
  readonly AUSTRALIA_LINDEMAN: "Australia/Lindeman";
  readonly AUSTRALIA_LORD_HOWE: "Australia/Lord_Howe";
  readonly AUSTRALIA_MELBOURNE: "Australia/Melbourne";
  readonly AUSTRALIA_PERTH: "Australia/Perth";
  readonly AUSTRALIA_SYDNEY: "Australia/Sydney";
  readonly EUROPE_AMSTERDAM: "Europe/Amsterdam";
  readonly EUROPE_ANDORRA: "Europe/Andorra";
  readonly EUROPE_ASTRAKHAN: "Europe/Astrakhan";
  readonly EUROPE_ATHENS: "Europe/Athens";
  readonly EUROPE_BELGRADE: "Europe/Belgrade";
  readonly EUROPE_BERLIN: "Europe/Berlin";
  readonly EUROPE_BRATISLAVA: "Europe/Bratislava";
  readonly EUROPE_BRUSSELS: "Europe/Brussels";
  readonly EUROPE_BUCHAREST: "Europe/Bucharest";
  readonly EUROPE_BUDAPEST: "Europe/Budapest";
  readonly EUROPE_BUSINGEN: "Europe/Busingen";
  readonly EUROPE_CHISINAU: "Europe/Chisinau";
  readonly EUROPE_COPENHAGEN: "Europe/Copenhagen";
  readonly EUROPE_DUBLIN: "Europe/Dublin";
  readonly EUROPE_GIBRALTAR: "Europe/Gibraltar";
  readonly EUROPE_GUERNSEY: "Europe/Guernsey";
  readonly EUROPE_HELSINKI: "Europe/Helsinki";
  readonly EUROPE_ISLE_OF_MAN: "Europe/Isle_of_Man";
  readonly EUROPE_ISTANBUL: "Europe/Istanbul";
  readonly EUROPE_JERSEY: "Europe/Jersey";
  readonly EUROPE_KALININGRAD: "Europe/Kaliningrad";
  readonly EUROPE_KIROV: "Europe/Kirov";
  readonly EUROPE_KYIV: "Europe/Kyiv";
  readonly EUROPE_LISBON: "Europe/Lisbon";
  readonly EUROPE_LJUBLJANA: "Europe/Ljubljana";
  readonly EUROPE_LONDON: "Europe/London";
  readonly EUROPE_LUXEMBOURG: "Europe/Luxembourg";
  readonly EUROPE_MADRID: "Europe/Madrid";
  readonly EUROPE_MALTA: "Europe/Malta";
  readonly EUROPE_MARIEHAMN: "Europe/Mariehamn";
  readonly EUROPE_MINSK: "Europe/Minsk";
  readonly EUROPE_MONACO: "Europe/Monaco";
  readonly EUROPE_MOSCOW: "Europe/Moscow";
  readonly EUROPE_OSLO: "Europe/Oslo";
  readonly EUROPE_PARIS: "Europe/Paris";
  readonly EUROPE_PODGORICA: "Europe/Podgorica";
  readonly EUROPE_PRAGUE: "Europe/Prague";
  readonly EUROPE_RIGA: "Europe/Riga";
  readonly EUROPE_ROME: "Europe/Rome";
  readonly EUROPE_SAMARA: "Europe/Samara";
  readonly EUROPE_SAN_MARINO: "Europe/San_Marino";
  readonly EUROPE_SARAJEVO: "Europe/Sarajevo";
  readonly EUROPE_SARATOV: "Europe/Saratov";
  readonly EUROPE_SIMFEROPOL: "Europe/Simferopol";
  readonly EUROPE_SKOPJE: "Europe/Skopje";
  readonly EUROPE_SOFIA: "Europe/Sofia";
  readonly EUROPE_STOCKHOLM: "Europe/Stockholm";
  readonly EUROPE_TALLINN: "Europe/Tallinn";
  readonly EUROPE_TIRANE: "Europe/Tirane";
  readonly EUROPE_ULYANOVSK: "Europe/Ulyanovsk";
  readonly EUROPE_VADUZ: "Europe/Vaduz";
  readonly EUROPE_VATICAN: "Europe/Vatican";
  readonly EUROPE_VIENNA: "Europe/Vienna";
  readonly EUROPE_VILNIUS: "Europe/Vilnius";
  readonly EUROPE_VOLGOGRAD: "Europe/Volgograd";
  readonly EUROPE_WARSAW: "Europe/Warsaw";
  readonly EUROPE_ZAGREB: "Europe/Zagreb";
  readonly EUROPE_ZURICH: "Europe/Zurich";
  readonly INDIAN_ANTANANARIVO: "Indian/Antananarivo";
  readonly INDIAN_CHAGOS: "Indian/Chagos";
  readonly INDIAN_CHRISTMAS: "Indian/Christmas";
  readonly INDIAN_COCOS: "Indian/Cocos";
  readonly INDIAN_COMORO: "Indian/Comoro";
  readonly INDIAN_KERGUELEN: "Indian/Kerguelen";
  readonly INDIAN_MAHE: "Indian/Mahe";
  readonly INDIAN_MALDIVES: "Indian/Maldives";
  readonly INDIAN_MAURITIUS: "Indian/Mauritius";
  readonly INDIAN_MAYOTTE: "Indian/Mayotte";
  readonly INDIAN_REUNION: "Indian/Reunion";
  readonly PACIFIC_APIA: "Pacific/Apia";
  readonly PACIFIC_AUCKLAND: "Pacific/Auckland";
  readonly PACIFIC_BOUGAINVILLE: "Pacific/Bougainville";
  readonly PACIFIC_CHATHAM: "Pacific/Chatham";
  readonly PACIFIC_CHUUK: "Pacific/Chuuk";
  readonly PACIFIC_EASTER: "Pacific/Easter";
  readonly PACIFIC_EFATE: "Pacific/Efate";
  readonly PACIFIC_FAKAOFO: "Pacific/Fakaofo";
  readonly PACIFIC_FIJI: "Pacific/Fiji";
  readonly PACIFIC_FUNAFUTI: "Pacific/Funafuti";
  readonly PACIFIC_GALAPAGOS: "Pacific/Galapagos";
  readonly PACIFIC_GAMBIER: "Pacific/Gambier";
  readonly PACIFIC_GUADALCANAL: "Pacific/Guadalcanal";
  readonly PACIFIC_GUAM: "Pacific/Guam";
  readonly PACIFIC_HONOLULU: "Pacific/Honolulu";
  readonly PACIFIC_KANTON: "Pacific/Kanton";
  readonly PACIFIC_KIRITIMATI: "Pacific/Kiritimati";
  readonly PACIFIC_KOSRAE: "Pacific/Kosrae";
  readonly PACIFIC_KWAJALEIN: "Pacific/Kwajalein";
  readonly PACIFIC_MAJURO: "Pacific/Majuro";
  readonly PACIFIC_MARQUESAS: "Pacific/Marquesas";
  readonly PACIFIC_MIDWAY: "Pacific/Midway";
  readonly PACIFIC_NAURU: "Pacific/Nauru";
  readonly PACIFIC_NIUE: "Pacific/Niue";
  readonly PACIFIC_NORFOLK: "Pacific/Norfolk";
  readonly PACIFIC_NOUMEA: "Pacific/Noumea";
  readonly PACIFIC_PAGO_PAGO: "Pacific/Pago_Pago";
  readonly PACIFIC_PALAU: "Pacific/Palau";
  readonly PACIFIC_PITCAIRN: "Pacific/Pitcairn";
  readonly PACIFIC_POHNPEI: "Pacific/Pohnpei";
  readonly PACIFIC_PORT_MORESBY: "Pacific/Port_Moresby";
  readonly PACIFIC_RAROTONGA: "Pacific/Rarotonga";
  readonly PACIFIC_SAIPAN: "Pacific/Saipan";
  readonly PACIFIC_TAHITI: "Pacific/Tahiti";
  readonly PACIFIC_TARAWA: "Pacific/Tarawa";
  readonly PACIFIC_TONGATAPU: "Pacific/Tongatapu";
  readonly PACIFIC_WAKE: "Pacific/Wake";
  readonly PACIFIC_WALLIS: "Pacific/Wallis";
  readonly UTC_MINUS_12: "Etc/GMT+12";
  readonly UTC_MINUS_11: "Etc/GMT+11";
  readonly UTC_MINUS_10: "Etc/GMT+10";
  readonly UTC_MINUS_9: "Etc/GMT+9";
  readonly UTC_MINUS_8: "Etc/GMT+8";
  readonly UTC_MINUS_7: "Etc/GMT+7";
  readonly UTC_MINUS_6: "Etc/GMT+6";
  readonly UTC_MINUS_5: "Etc/GMT+5";
  readonly UTC_MINUS_4: "Etc/GMT+4";
  readonly UTC_MINUS_3: "Etc/GMT+3";
  readonly UTC_MINUS_2: "Etc/GMT+2";
  readonly UTC_MINUS_1: "Etc/GMT+1";
  readonly UTC_PLUS_1: "Etc/GMT-1";
  readonly UTC_PLUS_2: "Etc/GMT-2";
  readonly UTC_PLUS_3: "Etc/GMT-3";
  readonly UTC_PLUS_4: "Etc/GMT-4";
  readonly UTC_PLUS_5: "Etc/GMT-5";
  readonly UTC_PLUS_6: "Etc/GMT-6";
  readonly UTC_PLUS_7: "Etc/GMT-7";
  readonly UTC_PLUS_8: "Etc/GMT-8";
  readonly UTC_PLUS_9: "Etc/GMT-9";
  readonly UTC_PLUS_10: "Etc/GMT-10";
  readonly UTC_PLUS_11: "Etc/GMT-11";
  readonly UTC_PLUS_12: "Etc/GMT-12";
  readonly UTC_PLUS_13: "Etc/GMT-13";
  readonly UTC_PLUS_14: "Etc/GMT-14";
  // The same, under their names of before 0.59.0.
  readonly AfricaAbidjan: "Africa/Abidjan";
  readonly AfricaAccra: "Africa/Accra";
  readonly AfricaAddisAbaba: "Africa/Addis_Ababa";
  readonly AfricaAlgiers: "Africa/Algiers";
  readonly AfricaAsmara: "Africa/Asmara";
  readonly AfricaBamako: "Africa/Bamako";
  readonly AfricaBangui: "Africa/Bangui";
  readonly AfricaBanjul: "Africa/Banjul";
  readonly AfricaBissau: "Africa/Bissau";
  readonly AfricaBlantyre: "Africa/Blantyre";
  readonly AfricaBrazzaville: "Africa/Brazzaville";
  readonly AfricaBujumbura: "Africa/Bujumbura";
  readonly AfricaCairo: "Africa/Cairo";
  readonly AfricaCasablanca: "Africa/Casablanca";
  readonly AfricaCeuta: "Africa/Ceuta";
  readonly AfricaConakry: "Africa/Conakry";
  readonly AfricaDakar: "Africa/Dakar";
  readonly AfricaDarEsSalaam: "Africa/Dar_es_Salaam";
  readonly AfricaDjibouti: "Africa/Djibouti";
  readonly AfricaDouala: "Africa/Douala";
  readonly AfricaElAaiun: "Africa/El_Aaiun";
  readonly AfricaFreetown: "Africa/Freetown";
  readonly AfricaGaborone: "Africa/Gaborone";
  readonly AfricaHarare: "Africa/Harare";
  readonly AfricaJohannesburg: "Africa/Johannesburg";
  readonly AfricaJuba: "Africa/Juba";
  readonly AfricaKampala: "Africa/Kampala";
  readonly AfricaKhartoum: "Africa/Khartoum";
  readonly AfricaKigali: "Africa/Kigali";
  readonly AfricaKinshasa: "Africa/Kinshasa";
  readonly AfricaLagos: "Africa/Lagos";
  readonly AfricaLibreville: "Africa/Libreville";
  readonly AfricaLome: "Africa/Lome";
  readonly AfricaLuanda: "Africa/Luanda";
  readonly AfricaLubumbashi: "Africa/Lubumbashi";
  readonly AfricaLusaka: "Africa/Lusaka";
  readonly AfricaMalabo: "Africa/Malabo";
  readonly AfricaMaputo: "Africa/Maputo";
  readonly AfricaMaseru: "Africa/Maseru";
  readonly AfricaMbabane: "Africa/Mbabane";
  readonly AfricaMogadishu: "Africa/Mogadishu";
  readonly AfricaMonrovia: "Africa/Monrovia";
  readonly AfricaNairobi: "Africa/Nairobi";
  readonly AfricaNdjamena: "Africa/Ndjamena";
  readonly AfricaNiamey: "Africa/Niamey";
  readonly AfricaNouakchott: "Africa/Nouakchott";
  readonly AfricaOuagadougou: "Africa/Ouagadougou";
  readonly AfricaPortoNovo: "Africa/Porto-Novo";
  readonly AfricaSaoTome: "Africa/Sao_Tome";
  readonly AfricaTripoli: "Africa/Tripoli";
  readonly AfricaTunis: "Africa/Tunis";
  readonly AfricaWindhoek: "Africa/Windhoek";
  readonly AmericaAdak: "America/Adak";
  readonly AmericaAnchorage: "America/Anchorage";
  readonly AmericaAnguilla: "America/Anguilla";
  readonly AmericaAntigua: "America/Antigua";
  readonly AmericaAraguaina: "America/Araguaina";
  readonly AmericaArgentinaBuenosAires: "America/Argentina/Buenos_Aires";
  readonly AmericaArgentinaCatamarca: "America/Argentina/Catamarca";
  readonly AmericaArgentinaCordoba: "America/Argentina/Cordoba";
  readonly AmericaArgentinaJujuy: "America/Argentina/Jujuy";
  readonly AmericaArgentinaLaRioja: "America/Argentina/La_Rioja";
  readonly AmericaArgentinaMendoza: "America/Argentina/Mendoza";
  readonly AmericaArgentinaRioGallegos: "America/Argentina/Rio_Gallegos";
  readonly AmericaArgentinaSalta: "America/Argentina/Salta";
  readonly AmericaArgentinaSanJuan: "America/Argentina/San_Juan";
  readonly AmericaArgentinaSanLuis: "America/Argentina/San_Luis";
  readonly AmericaArgentinaTucuman: "America/Argentina/Tucuman";
  readonly AmericaArgentinaUshuaia: "America/Argentina/Ushuaia";
  readonly AmericaAruba: "America/Aruba";
  readonly AmericaAsuncion: "America/Asuncion";
  readonly AmericaAtikokan: "America/Atikokan";
  readonly AmericaBahia: "America/Bahia";
  readonly AmericaBahiaBanderas: "America/Bahia_Banderas";
  readonly AmericaBarbados: "America/Barbados";
  readonly AmericaBelem: "America/Belem";
  readonly AmericaBelize: "America/Belize";
  readonly AmericaBlancSablon: "America/Blanc-Sablon";
  readonly AmericaBoaVista: "America/Boa_Vista";
  readonly AmericaBogota: "America/Bogota";
  readonly AmericaBoise: "America/Boise";
  readonly AmericaCambridgeBay: "America/Cambridge_Bay";
  readonly AmericaCampoGrande: "America/Campo_Grande";
  readonly AmericaCancun: "America/Cancun";
  readonly AmericaCaracas: "America/Caracas";
  readonly AmericaCayenne: "America/Cayenne";
  readonly AmericaCayman: "America/Cayman";
  readonly AmericaChicago: "America/Chicago";
  readonly AmericaChihuahua: "America/Chihuahua";
  readonly AmericaCiudadJuarez: "America/Ciudad_Juarez";
  readonly AmericaCostaRica: "America/Costa_Rica";
  readonly AmericaCreston: "America/Creston";
  readonly AmericaCuiaba: "America/Cuiaba";
  readonly AmericaCuracao: "America/Curacao";
  readonly AmericaDanmarkshavn: "America/Danmarkshavn";
  readonly AmericaDawson: "America/Dawson";
  readonly AmericaDawsonCreek: "America/Dawson_Creek";
  readonly AmericaDenver: "America/Denver";
  readonly AmericaDetroit: "America/Detroit";
  readonly AmericaDominica: "America/Dominica";
  readonly AmericaEdmonton: "America/Edmonton";
  readonly AmericaEirunepe: "America/Eirunepe";
  readonly AmericaElSalvador: "America/El_Salvador";
  readonly AmericaFortNelson: "America/Fort_Nelson";
  readonly AmericaFortaleza: "America/Fortaleza";
  readonly AmericaGlaceBay: "America/Glace_Bay";
  readonly AmericaGooseBay: "America/Goose_Bay";
  readonly AmericaGrandTurk: "America/Grand_Turk";
  readonly AmericaGrenada: "America/Grenada";
  readonly AmericaGuadeloupe: "America/Guadeloupe";
  readonly AmericaGuatemala: "America/Guatemala";
  readonly AmericaGuayaquil: "America/Guayaquil";
  readonly AmericaGuyana: "America/Guyana";
  readonly AmericaHalifax: "America/Halifax";
  readonly AmericaHavana: "America/Havana";
  readonly AmericaHermosillo: "America/Hermosillo";
  readonly AmericaIndianaIndianapolis: "America/Indiana/Indianapolis";
  readonly AmericaIndianaKnox: "America/Indiana/Knox";
  readonly AmericaIndianaMarengo: "America/Indiana/Marengo";
  readonly AmericaIndianaPetersburg: "America/Indiana/Petersburg";
  readonly AmericaIndianaTellCity: "America/Indiana/Tell_City";
  readonly AmericaIndianaVevay: "America/Indiana/Vevay";
  readonly AmericaIndianaVincennes: "America/Indiana/Vincennes";
  readonly AmericaIndianaWinamac: "America/Indiana/Winamac";
  readonly AmericaInuvik: "America/Inuvik";
  readonly AmericaIqaluit: "America/Iqaluit";
  readonly AmericaJamaica: "America/Jamaica";
  readonly AmericaJuneau: "America/Juneau";
  readonly AmericaKentuckyLouisville: "America/Kentucky/Louisville";
  readonly AmericaKentuckyMonticello: "America/Kentucky/Monticello";
  readonly AmericaKralendijk: "America/Kralendijk";
  readonly AmericaLaPaz: "America/La_Paz";
  readonly AmericaLima: "America/Lima";
  readonly AmericaLosAngeles: "America/Los_Angeles";
  readonly AmericaLowerPrinces: "America/Lower_Princes";
  readonly AmericaMaceio: "America/Maceio";
  readonly AmericaManagua: "America/Managua";
  readonly AmericaManaus: "America/Manaus";
  readonly AmericaMarigot: "America/Marigot";
  readonly AmericaMartinique: "America/Martinique";
  readonly AmericaMatamoros: "America/Matamoros";
  readonly AmericaMazatlan: "America/Mazatlan";
  readonly AmericaMenominee: "America/Menominee";
  readonly AmericaMerida: "America/Merida";
  readonly AmericaMetlakatla: "America/Metlakatla";
  readonly AmericaMexicoCity: "America/Mexico_City";
  readonly AmericaMiquelon: "America/Miquelon";
  readonly AmericaMoncton: "America/Moncton";
  readonly AmericaMonterrey: "America/Monterrey";
  readonly AmericaMontevideo: "America/Montevideo";
  readonly AmericaMontserrat: "America/Montserrat";
  readonly AmericaNassau: "America/Nassau";
  readonly AmericaNewYork: "America/New_York";
  readonly AmericaNome: "America/Nome";
  readonly AmericaNoronha: "America/Noronha";
  readonly AmericaNorthDakotaBeulah: "America/North_Dakota/Beulah";
  readonly AmericaNorthDakotaCenter: "America/North_Dakota/Center";
  readonly AmericaNorthDakotaNewSalem: "America/North_Dakota/New_Salem";
  readonly AmericaNuuk: "America/Nuuk";
  readonly AmericaOjinaga: "America/Ojinaga";
  readonly AmericaPanama: "America/Panama";
  readonly AmericaParamaribo: "America/Paramaribo";
  readonly AmericaPhoenix: "America/Phoenix";
  readonly AmericaPortAuPrince: "America/Port-au-Prince";
  readonly AmericaPortOfSpain: "America/Port_of_Spain";
  readonly AmericaPortoVelho: "America/Porto_Velho";
  readonly AmericaPuertoRico: "America/Puerto_Rico";
  readonly AmericaPuntaArenas: "America/Punta_Arenas";
  readonly AmericaRankinInlet: "America/Rankin_Inlet";
  readonly AmericaRecife: "America/Recife";
  readonly AmericaRegina: "America/Regina";
  readonly AmericaResolute: "America/Resolute";
  readonly AmericaRioBranco: "America/Rio_Branco";
  readonly AmericaSantarem: "America/Santarem";
  readonly AmericaSantiago: "America/Santiago";
  readonly AmericaSantoDomingo: "America/Santo_Domingo";
  readonly AmericaSaoPaulo: "America/Sao_Paulo";
  readonly AmericaScoresbysund: "America/Scoresbysund";
  readonly AmericaSitka: "America/Sitka";
  readonly AmericaStBarthelemy: "America/St_Barthelemy";
  readonly AmericaStJohns: "America/St_Johns";
  readonly AmericaStKitts: "America/St_Kitts";
  readonly AmericaStLucia: "America/St_Lucia";
  readonly AmericaStThomas: "America/St_Thomas";
  readonly AmericaStVincent: "America/St_Vincent";
  readonly AmericaSwiftCurrent: "America/Swift_Current";
  readonly AmericaTegucigalpa: "America/Tegucigalpa";
  readonly AmericaThule: "America/Thule";
  readonly AmericaTijuana: "America/Tijuana";
  readonly AmericaToronto: "America/Toronto";
  readonly AmericaTortola: "America/Tortola";
  readonly AmericaVancouver: "America/Vancouver";
  readonly AmericaWhitehorse: "America/Whitehorse";
  readonly AmericaWinnipeg: "America/Winnipeg";
  readonly AmericaYakutat: "America/Yakutat";
  readonly AntarcticaCasey: "Antarctica/Casey";
  readonly AntarcticaDavis: "Antarctica/Davis";
  readonly AntarcticaDumontDUrville: "Antarctica/DumontDUrville";
  readonly AntarcticaMacquarie: "Antarctica/Macquarie";
  readonly AntarcticaMawson: "Antarctica/Mawson";
  readonly AntarcticaMcMurdo: "Antarctica/McMurdo";
  readonly AntarcticaPalmer: "Antarctica/Palmer";
  readonly AntarcticaRothera: "Antarctica/Rothera";
  readonly AntarcticaSyowa: "Antarctica/Syowa";
  readonly AntarcticaTroll: "Antarctica/Troll";
  readonly AntarcticaVostok: "Antarctica/Vostok";
  readonly ArcticLongyearbyen: "Arctic/Longyearbyen";
  readonly AsiaAden: "Asia/Aden";
  readonly AsiaAlmaty: "Asia/Almaty";
  readonly AsiaAmman: "Asia/Amman";
  readonly AsiaAnadyr: "Asia/Anadyr";
  readonly AsiaAqtau: "Asia/Aqtau";
  readonly AsiaAqtobe: "Asia/Aqtobe";
  readonly AsiaAshgabat: "Asia/Ashgabat";
  readonly AsiaAtyrau: "Asia/Atyrau";
  readonly AsiaBaghdad: "Asia/Baghdad";
  readonly AsiaBahrain: "Asia/Bahrain";
  readonly AsiaBaku: "Asia/Baku";
  readonly AsiaBangkok: "Asia/Bangkok";
  readonly AsiaBarnaul: "Asia/Barnaul";
  readonly AsiaBeirut: "Asia/Beirut";
  readonly AsiaBishkek: "Asia/Bishkek";
  readonly AsiaBrunei: "Asia/Brunei";
  readonly AsiaChita: "Asia/Chita";
  readonly AsiaColombo: "Asia/Colombo";
  readonly AsiaDamascus: "Asia/Damascus";
  readonly AsiaDhaka: "Asia/Dhaka";
  readonly AsiaDili: "Asia/Dili";
  readonly AsiaDubai: "Asia/Dubai";
  readonly AsiaDushanbe: "Asia/Dushanbe";
  readonly AsiaFamagusta: "Asia/Famagusta";
  readonly AsiaGaza: "Asia/Gaza";
  readonly AsiaHebron: "Asia/Hebron";
  readonly AsiaHoChiMinh: "Asia/Ho_Chi_Minh";
  readonly AsiaHongKong: "Asia/Hong_Kong";
  readonly AsiaHovd: "Asia/Hovd";
  readonly AsiaIrkutsk: "Asia/Irkutsk";
  readonly AsiaJakarta: "Asia/Jakarta";
  readonly AsiaJayapura: "Asia/Jayapura";
  readonly AsiaJerusalem: "Asia/Jerusalem";
  readonly AsiaKabul: "Asia/Kabul";
  readonly AsiaKamchatka: "Asia/Kamchatka";
  readonly AsiaKarachi: "Asia/Karachi";
  readonly AsiaKathmandu: "Asia/Kathmandu";
  readonly AsiaKhandyga: "Asia/Khandyga";
  readonly AsiaKolkata: "Asia/Kolkata";
  readonly AsiaKrasnoyarsk: "Asia/Krasnoyarsk";
  readonly AsiaKualaLumpur: "Asia/Kuala_Lumpur";
  readonly AsiaKuching: "Asia/Kuching";
  readonly AsiaKuwait: "Asia/Kuwait";
  readonly AsiaMacau: "Asia/Macau";
  readonly AsiaMagadan: "Asia/Magadan";
  readonly AsiaMakassar: "Asia/Makassar";
  readonly AsiaManila: "Asia/Manila";
  readonly AsiaMuscat: "Asia/Muscat";
  readonly AsiaNicosia: "Asia/Nicosia";
  readonly AsiaNovokuznetsk: "Asia/Novokuznetsk";
  readonly AsiaNovosibirsk: "Asia/Novosibirsk";
  readonly AsiaOmsk: "Asia/Omsk";
  readonly AsiaOral: "Asia/Oral";
  readonly AsiaPhnomPenh: "Asia/Phnom_Penh";
  readonly AsiaPontianak: "Asia/Pontianak";
  readonly AsiaPyongyang: "Asia/Pyongyang";
  readonly AsiaQatar: "Asia/Qatar";
  readonly AsiaQostanay: "Asia/Qostanay";
  readonly AsiaQyzylorda: "Asia/Qyzylorda";
  readonly AsiaRiyadh: "Asia/Riyadh";
  readonly AsiaSakhalin: "Asia/Sakhalin";
  readonly AsiaSamarkand: "Asia/Samarkand";
  readonly AsiaSeoul: "Asia/Seoul";
  readonly AsiaShanghai: "Asia/Shanghai";
  readonly AsiaSingapore: "Asia/Singapore";
  readonly AsiaSrednekolymsk: "Asia/Srednekolymsk";
  readonly AsiaTaipei: "Asia/Taipei";
  readonly AsiaTashkent: "Asia/Tashkent";
  readonly AsiaTbilisi: "Asia/Tbilisi";
  readonly AsiaTehran: "Asia/Tehran";
  readonly AsiaThimphu: "Asia/Thimphu";
  readonly AsiaTokyo: "Asia/Tokyo";
  readonly AsiaTomsk: "Asia/Tomsk";
  readonly AsiaUlaanbaatar: "Asia/Ulaanbaatar";
  readonly AsiaUrumqi: "Asia/Urumqi";
  readonly AsiaUstNera: "Asia/Ust-Nera";
  readonly AsiaVientiane: "Asia/Vientiane";
  readonly AsiaVladivostok: "Asia/Vladivostok";
  readonly AsiaYakutsk: "Asia/Yakutsk";
  readonly AsiaYangon: "Asia/Yangon";
  readonly AsiaYekaterinburg: "Asia/Yekaterinburg";
  readonly AsiaYerevan: "Asia/Yerevan";
  readonly AtlanticAzores: "Atlantic/Azores";
  readonly AtlanticBermuda: "Atlantic/Bermuda";
  readonly AtlanticCanary: "Atlantic/Canary";
  readonly AtlanticCapeVerde: "Atlantic/Cape_Verde";
  readonly AtlanticFaroe: "Atlantic/Faroe";
  readonly AtlanticMadeira: "Atlantic/Madeira";
  readonly AtlanticReykjavik: "Atlantic/Reykjavik";
  readonly AtlanticSouthGeorgia: "Atlantic/South_Georgia";
  readonly AtlanticStHelena: "Atlantic/St_Helena";
  readonly AtlanticStanley: "Atlantic/Stanley";
  readonly AustraliaAdelaide: "Australia/Adelaide";
  readonly AustraliaBrisbane: "Australia/Brisbane";
  readonly AustraliaBrokenHill: "Australia/Broken_Hill";
  readonly AustraliaDarwin: "Australia/Darwin";
  readonly AustraliaEucla: "Australia/Eucla";
  readonly AustraliaHobart: "Australia/Hobart";
  readonly AustraliaLindeman: "Australia/Lindeman";
  readonly AustraliaLordHowe: "Australia/Lord_Howe";
  readonly AustraliaMelbourne: "Australia/Melbourne";
  readonly AustraliaPerth: "Australia/Perth";
  readonly AustraliaSydney: "Australia/Sydney";
  readonly EuropeAmsterdam: "Europe/Amsterdam";
  readonly EuropeAndorra: "Europe/Andorra";
  readonly EuropeAstrakhan: "Europe/Astrakhan";
  readonly EuropeAthens: "Europe/Athens";
  readonly EuropeBelgrade: "Europe/Belgrade";
  readonly EuropeBerlin: "Europe/Berlin";
  readonly EuropeBratislava: "Europe/Bratislava";
  readonly EuropeBrussels: "Europe/Brussels";
  readonly EuropeBucharest: "Europe/Bucharest";
  readonly EuropeBudapest: "Europe/Budapest";
  readonly EuropeBusingen: "Europe/Busingen";
  readonly EuropeChisinau: "Europe/Chisinau";
  readonly EuropeCopenhagen: "Europe/Copenhagen";
  readonly EuropeDublin: "Europe/Dublin";
  readonly EuropeGibraltar: "Europe/Gibraltar";
  readonly EuropeGuernsey: "Europe/Guernsey";
  readonly EuropeHelsinki: "Europe/Helsinki";
  readonly EuropeIsleOfMan: "Europe/Isle_of_Man";
  readonly EuropeIstanbul: "Europe/Istanbul";
  readonly EuropeJersey: "Europe/Jersey";
  readonly EuropeKaliningrad: "Europe/Kaliningrad";
  readonly EuropeKirov: "Europe/Kirov";
  readonly EuropeKyiv: "Europe/Kyiv";
  readonly EuropeLisbon: "Europe/Lisbon";
  readonly EuropeLjubljana: "Europe/Ljubljana";
  readonly EuropeLondon: "Europe/London";
  readonly EuropeLuxembourg: "Europe/Luxembourg";
  readonly EuropeMadrid: "Europe/Madrid";
  readonly EuropeMalta: "Europe/Malta";
  readonly EuropeMariehamn: "Europe/Mariehamn";
  readonly EuropeMinsk: "Europe/Minsk";
  readonly EuropeMonaco: "Europe/Monaco";
  readonly EuropeMoscow: "Europe/Moscow";
  readonly EuropeOslo: "Europe/Oslo";
  readonly EuropeParis: "Europe/Paris";
  readonly EuropePodgorica: "Europe/Podgorica";
  readonly EuropePrague: "Europe/Prague";
  readonly EuropeRiga: "Europe/Riga";
  readonly EuropeRome: "Europe/Rome";
  readonly EuropeSamara: "Europe/Samara";
  readonly EuropeSanMarino: "Europe/San_Marino";
  readonly EuropeSarajevo: "Europe/Sarajevo";
  readonly EuropeSaratov: "Europe/Saratov";
  readonly EuropeSimferopol: "Europe/Simferopol";
  readonly EuropeSkopje: "Europe/Skopje";
  readonly EuropeSofia: "Europe/Sofia";
  readonly EuropeStockholm: "Europe/Stockholm";
  readonly EuropeTallinn: "Europe/Tallinn";
  readonly EuropeTirane: "Europe/Tirane";
  readonly EuropeUlyanovsk: "Europe/Ulyanovsk";
  readonly EuropeVaduz: "Europe/Vaduz";
  readonly EuropeVatican: "Europe/Vatican";
  readonly EuropeVienna: "Europe/Vienna";
  readonly EuropeVilnius: "Europe/Vilnius";
  readonly EuropeVolgograd: "Europe/Volgograd";
  readonly EuropeWarsaw: "Europe/Warsaw";
  readonly EuropeZagreb: "Europe/Zagreb";
  readonly EuropeZurich: "Europe/Zurich";
  readonly IndianAntananarivo: "Indian/Antananarivo";
  readonly IndianChagos: "Indian/Chagos";
  readonly IndianChristmas: "Indian/Christmas";
  readonly IndianCocos: "Indian/Cocos";
  readonly IndianComoro: "Indian/Comoro";
  readonly IndianKerguelen: "Indian/Kerguelen";
  readonly IndianMahe: "Indian/Mahe";
  readonly IndianMaldives: "Indian/Maldives";
  readonly IndianMauritius: "Indian/Mauritius";
  readonly IndianMayotte: "Indian/Mayotte";
  readonly IndianReunion: "Indian/Reunion";
  readonly PacificApia: "Pacific/Apia";
  readonly PacificAuckland: "Pacific/Auckland";
  readonly PacificBougainville: "Pacific/Bougainville";
  readonly PacificChatham: "Pacific/Chatham";
  readonly PacificChuuk: "Pacific/Chuuk";
  readonly PacificEaster: "Pacific/Easter";
  readonly PacificEfate: "Pacific/Efate";
  readonly PacificFakaofo: "Pacific/Fakaofo";
  readonly PacificFiji: "Pacific/Fiji";
  readonly PacificFunafuti: "Pacific/Funafuti";
  readonly PacificGalapagos: "Pacific/Galapagos";
  readonly PacificGambier: "Pacific/Gambier";
  readonly PacificGuadalcanal: "Pacific/Guadalcanal";
  readonly PacificGuam: "Pacific/Guam";
  readonly PacificHonolulu: "Pacific/Honolulu";
  readonly PacificKanton: "Pacific/Kanton";
  readonly PacificKiritimati: "Pacific/Kiritimati";
  readonly PacificKosrae: "Pacific/Kosrae";
  readonly PacificKwajalein: "Pacific/Kwajalein";
  readonly PacificMajuro: "Pacific/Majuro";
  readonly PacificMarquesas: "Pacific/Marquesas";
  readonly PacificMidway: "Pacific/Midway";
  readonly PacificNauru: "Pacific/Nauru";
  readonly PacificNiue: "Pacific/Niue";
  readonly PacificNorfolk: "Pacific/Norfolk";
  readonly PacificNoumea: "Pacific/Noumea";
  readonly PacificPagoPago: "Pacific/Pago_Pago";
  readonly PacificPalau: "Pacific/Palau";
  readonly PacificPitcairn: "Pacific/Pitcairn";
  readonly PacificPohnpei: "Pacific/Pohnpei";
  readonly PacificPortMoresby: "Pacific/Port_Moresby";
  readonly PacificRarotonga: "Pacific/Rarotonga";
  readonly PacificSaipan: "Pacific/Saipan";
  readonly PacificTahiti: "Pacific/Tahiti";
  readonly PacificTarawa: "Pacific/Tarawa";
  readonly PacificTongatapu: "Pacific/Tongatapu";
  readonly PacificWake: "Pacific/Wake";
  readonly PacificWallis: "Pacific/Wallis";
  /** Universal time. */
  readonly UTC: "UTC";
  /**
   * A fixed offset: `Timezone.offset(1)` is one hour AHEAD of universal time all year, `Timezone.offset(-5)` five
   * hours behind. Whole hours, from -12 to 14 (throws `BotError` otherwise). It does not follow daylight saving
   * time: prefer a city when there is one.
   */
  offset(hours: number): FixedOffset | "UTC";
};

/** A `Timezone` constant, or what `Timezone.offset(hours)` returns. */
export type TimezoneName = (typeof Timezone)[Exclude<keyof typeof Timezone, "offset">] | FixedOffset;

/**
 * The languages a bot may speak: `Language.FR`, `Language.EN`, `Language.FR_FR`… Each constant is the code of
 * the language, with the country when dates and numbers differ.
 */
export declare const Language: {
  readonly FR: "fr";
  readonly EN: "en";
  readonly PT: "pt";
  readonly ES: "es";
  readonly AR: "ar";
  readonly DE: "de";
  readonly IT: "it";
  readonly NL: "nl";
  readonly TR: "tr";
  readonly RU: "ru";
  readonly ZH: "zh";
  readonly HI: "hi";
  readonly JA: "ja";
  readonly KO: "ko";
  readonly ID: "id";
  readonly VI: "vi";
  readonly PL: "pl";
  readonly UK: "uk";
  readonly RO: "ro";
  readonly EL: "el";
  readonly HE: "he";
  readonly FA: "fa";
  readonly UR: "ur";
  readonly BN: "bn";
  readonly TH: "th";
  readonly MS: "ms";
  readonly EE: "ee";
  readonly YO: "yo";
  readonly HA: "ha";
  readonly IG: "ig";
  readonly SW: "sw";
  readonly WO: "wo";
  readonly BM: "bm";
  readonly FF: "ff";
  readonly LN: "ln";
  readonly AM: "am";
  readonly SO: "so";
  readonly RW: "rw";
  readonly MG: "mg";
  readonly ZU: "zu";
  readonly XH: "xh";
  readonly AF: "af";
  readonly TW: "tw";
  readonly KG: "kg";
  readonly SN: "sn";
  readonly FR_FR: "fr-FR";
  readonly FR_TG: "fr-TG";
  readonly FR_BJ: "fr-BJ";
  readonly FR_CI: "fr-CI";
  readonly FR_SN: "fr-SN";
  readonly FR_BF: "fr-BF";
  readonly FR_ML: "fr-ML";
  readonly FR_NE: "fr-NE";
  readonly FR_CM: "fr-CM";
  readonly FR_GA: "fr-GA";
  readonly FR_CD: "fr-CD";
  readonly FR_MA: "fr-MA";
  readonly FR_BE: "fr-BE";
  readonly FR_CH: "fr-CH";
  readonly FR_CA: "fr-CA";
  readonly EN_US: "en-US";
  readonly EN_GB: "en-GB";
  readonly EN_NG: "en-NG";
  readonly EN_GH: "en-GH";
  readonly EN_KE: "en-KE";
  readonly EN_ZA: "en-ZA";
  readonly PT_PT: "pt-PT";
  readonly PT_BR: "pt-BR";
  readonly ES_ES: "es-ES";
  readonly ES_MX: "es-MX";
  readonly AR_MA: "ar-MA";
  readonly AR_EG: "ar-EG";
  readonly DE_DE: "de-DE";
  readonly IT_IT: "it-IT";
  readonly AA: "aa";
  readonly AB: "ab";
  readonly AE: "ae";
  readonly AK: "ak";
  readonly AN: "an";
  readonly AS: "as";
  readonly AV: "av";
  readonly AY: "ay";
  readonly AZ: "az";
  readonly BA: "ba";
  readonly BE: "be";
  readonly BG: "bg";
  readonly BI: "bi";
  readonly BO: "bo";
  readonly BR: "br";
  readonly BS: "bs";
  readonly CA: "ca";
  readonly CE: "ce";
  readonly CH: "ch";
  readonly CO: "co";
  readonly CR: "cr";
  readonly CS: "cs";
  readonly CU: "cu";
  readonly CV: "cv";
  readonly CY: "cy";
  readonly DA: "da";
  readonly DV: "dv";
  readonly DZ: "dz";
  readonly EO: "eo";
  readonly ET: "et";
  readonly EU: "eu";
  readonly FI: "fi";
  readonly FJ: "fj";
  readonly FO: "fo";
  readonly FY: "fy";
  readonly GA: "ga";
  readonly GD: "gd";
  readonly GL: "gl";
  readonly GN: "gn";
  readonly GU: "gu";
  readonly GV: "gv";
  readonly HO: "ho";
  readonly HR: "hr";
  readonly HT: "ht";
  readonly HU: "hu";
  readonly HY: "hy";
  readonly HZ: "hz";
  readonly IA: "ia";
  readonly IE: "ie";
  readonly II: "ii";
  readonly IK: "ik";
  readonly IO: "io";
  readonly IS: "is";
  readonly IU: "iu";
  readonly JV: "jv";
  readonly KA: "ka";
  readonly KI: "ki";
  readonly KJ: "kj";
  readonly KK: "kk";
  readonly KL: "kl";
  readonly KM: "km";
  readonly KN: "kn";
  readonly KR: "kr";
  readonly KS: "ks";
  readonly KU: "ku";
  readonly KV: "kv";
  readonly KW: "kw";
  readonly KY: "ky";
  readonly LA: "la";
  readonly LB: "lb";
  readonly LG: "lg";
  readonly LI: "li";
  readonly LO: "lo";
  readonly LT: "lt";
  readonly LU: "lu";
  readonly LV: "lv";
  readonly MH: "mh";
  readonly MI: "mi";
  readonly MK: "mk";
  readonly ML: "ml";
  readonly MN: "mn";
  readonly MR: "mr";
  readonly MT: "mt";
  readonly MY: "my";
  readonly NA: "na";
  readonly NB: "nb";
  readonly ND: "nd";
  readonly NE: "ne";
  readonly NG: "ng";
  readonly NN: "nn";
  readonly NO: "no";
  readonly NR: "nr";
  readonly NV: "nv";
  readonly NY: "ny";
  readonly OC: "oc";
  readonly OJ: "oj";
  readonly OM: "om";
  readonly OR: "or";
  readonly OS: "os";
  readonly PA: "pa";
  readonly PI: "pi";
  readonly PS: "ps";
  readonly QU: "qu";
  readonly RM: "rm";
  readonly RN: "rn";
  readonly SA: "sa";
  readonly SC: "sc";
  readonly SD: "sd";
  readonly SE: "se";
  readonly SG: "sg";
  readonly SI: "si";
  readonly SK: "sk";
  readonly SL: "sl";
  readonly SM: "sm";
  readonly SQ: "sq";
  readonly SR: "sr";
  readonly SS: "ss";
  readonly ST: "st";
  readonly SU: "su";
  readonly SV: "sv";
  readonly TA: "ta";
  readonly TE: "te";
  readonly TG: "tg";
  readonly TI: "ti";
  readonly TK: "tk";
  readonly TL: "tl";
  readonly TN: "tn";
  readonly TO: "to";
  readonly TS: "ts";
  readonly TT: "tt";
  readonly TY: "ty";
  readonly UG: "ug";
  readonly UZ: "uz";
  readonly VE: "ve";
  readonly VO: "vo";
  readonly WA: "wa";
  readonly YI: "yi";
  readonly ZA: "za";
  readonly FR_CG: "fr-CG";
  readonly FR_GN: "fr-GN";
  readonly FR_MG: "fr-MG";
  readonly EN_CA: "en-CA";
  readonly EN_AU: "en-AU";
  readonly EN_IN: "en-IN";
  readonly PT_AO: "pt-AO";
  readonly PT_MZ: "pt-MZ";
  readonly ES_AR: "es-AR";
  readonly ES_CO: "es-CO";
  readonly DE_AT: "de-AT";
  readonly DE_CH: "de-CH";
  readonly NL_NL: "nl-NL";
  readonly NL_BE: "nl-BE";
  readonly AR_DZ: "ar-DZ";
  readonly AR_TN: "ar-TN";
  readonly AR_SA: "ar-SA";
  readonly SW_KE: "sw-KE";
  readonly SW_TZ: "sw-TZ";
  readonly ZH_CN: "zh-CN";
  readonly ZH_TW: "zh-TW";
  // The same, under their names of before 0.59.0.
  readonly Fr: "fr";
  readonly En: "en";
  readonly Pt: "pt";
  readonly Es: "es";
  readonly Ar: "ar";
  readonly De: "de";
  readonly It: "it";
  readonly Nl: "nl";
  readonly Tr: "tr";
  readonly Ru: "ru";
  readonly Zh: "zh";
  readonly Hi: "hi";
  readonly Ja: "ja";
  readonly Ko: "ko";
  readonly Id: "id";
  readonly Vi: "vi";
  readonly Pl: "pl";
  readonly Uk: "uk";
  readonly Ro: "ro";
  readonly El: "el";
  readonly He: "he";
  readonly Fa: "fa";
  readonly Ur: "ur";
  readonly Bn: "bn";
  readonly Th: "th";
  readonly Ms: "ms";
  readonly Ee: "ee";
  readonly Yo: "yo";
  readonly Ha: "ha";
  readonly Ig: "ig";
  readonly Sw: "sw";
  readonly Wo: "wo";
  readonly Bm: "bm";
  readonly Ff: "ff";
  readonly Ln: "ln";
  readonly Am: "am";
  readonly So: "so";
  readonly Rw: "rw";
  readonly Mg: "mg";
  readonly Zu: "zu";
  readonly Xh: "xh";
  readonly Af: "af";
  readonly Tw: "tw";
  readonly Kg: "kg";
  readonly Sn: "sn";
  readonly FrFR: "fr-FR";
  readonly FrTG: "fr-TG";
  readonly FrBJ: "fr-BJ";
  readonly FrCI: "fr-CI";
  readonly FrSN: "fr-SN";
  readonly FrBF: "fr-BF";
  readonly FrML: "fr-ML";
  readonly FrNE: "fr-NE";
  readonly FrCM: "fr-CM";
  readonly FrGA: "fr-GA";
  readonly FrCD: "fr-CD";
  readonly FrMA: "fr-MA";
  readonly FrBE: "fr-BE";
  readonly FrCH: "fr-CH";
  readonly FrCA: "fr-CA";
  readonly EnUS: "en-US";
  readonly EnGB: "en-GB";
  readonly EnNG: "en-NG";
  readonly EnGH: "en-GH";
  readonly EnKE: "en-KE";
  readonly EnZA: "en-ZA";
  readonly PtPT: "pt-PT";
  readonly PtBR: "pt-BR";
  readonly EsES: "es-ES";
  readonly EsMX: "es-MX";
  readonly ArMA: "ar-MA";
  readonly ArEG: "ar-EG";
  readonly DeDE: "de-DE";
  readonly ItIT: "it-IT";
};

/** A `Language` constant. */
export type LanguageCode = (typeof Language)[keyof typeof Language];

/**
 * The AI models of Technas, for `ctx.technas.llm.chat({ model: Model.FAST, … })` in a bot built with
 * `{ sdk: true }`. The same names as `Model` of the `technas` package.
 */
export declare const Model: {
  /** Short answers, classification, extraction: the quickest and the cheapest. The default. */
  readonly FAST: "technas-fast";
  /** Writing, summaries, conversations that need judgement. */
  readonly BALANCED: "technas-balanced";
  /** Hard reasoning and long, careful work. The most credits. */
  readonly EXPERT: "technas-expert";
  /** One exact model, served by Technas: this one answers, or the error `model_unavailable`, never another one. */
  readonly CLAUDE_HAIKU_4_5: "technas/claude-haiku-4-5";
  readonly CLAUDE_SONNET_4_6: "technas/claude-sonnet-4-6";
  readonly CLAUDE_OPUS_4_7: "technas/claude-opus-4-7";
  /** These two think before they answer: their thinking is counted in the tokens of the answer. */
  readonly CLAUDE_HAIKU_5_5: "technas/claude-haiku-5-5";
  readonly CLAUDE_SONNET_5_6: "technas/claude-sonnet-5-6";
};

/** The voices of Technas, for `new Persona(id, name, { voice: Voice.CEDAR })`. The same names as `Voice` of the `technas` package. */
export declare const Voice: {
  readonly ALBA: "alba";
  readonly ELIOTT: "eliott";
  readonly FLORE: "flore";
  readonly NINA: "nina";
  readonly OSCAR: "oscar";
  readonly SOPHIE: "sophie";
  /** The voice of the calls. */
  readonly MARIN: "marin";
  readonly CEDAR: "cedar";
  /** The voice Technas answers a call with: the same as `MARIN`. */
  readonly CALL: "marin";
};

// ---- Personas ------------------------------------------------------------------------------------

/** At most this many collections preloaded when a call is answered. */
export declare const MAX_PRELOADS: 3;
/** At most this many personas per bot. */
export declare const MAX_PERSONAS: 8;
/** The `tone` of a persona, in characters. */
export declare const MAX_PERSONA_TONE: 600;
/** The `manner` of a persona, in characters. */
export declare const MAX_PERSONA_MANNER: 300;
/** The `pace` of a persona: from slow to fast. */
export declare const PERSONA_PACE: readonly [0.5, 1.5];

/** How warm a `Persona` sounds on a call. */
export declare const Warmth: { readonly CALM: "calm"; readonly WARM: "warm"; readonly LIVELY: "lively" };

export interface PersonaOptions {
  /** Added to the instructions of the AI, in writing and on a call. 600 characters at most. */
  tone?: string;
  /** The voice of the call: a `Voice`, `Voice.CALL` by default. `FLORE`, `NINA` and `OSCAR` keep the voice of the calls. */
  voice?: (typeof Voice)[keyof typeof Voice];
  /** 0.5 (slow) to 1.5 (fast), 0.9 by default. */
  pace?: number;
  /** Its way of speaking on a call: a `Warmth`, `Warmth.CALM` by default. */
  warmth?: (typeof Warmth)[keyof typeof Warmth];
  /** Its way of speaking in your own words, in place of `warmth`. 300 characters at most. */
  manner?: string;
}

/** A personality of the bot that the person picks: a tone, a voice, a way of speaking. See `bot.personas`. */
export declare class Persona {
  /** `id`: 1 to 32 lowercase letters, digits or underscores. `name`: what the person reads on a button, 20 characters at most. */
  constructor(id: string, name: string, options?: PersonaOptions);
  readonly id: string;
  readonly name: string;
  readonly tone: string;
  readonly voice: (typeof Voice)[keyof typeof Voice];
  readonly pace: number;
  readonly warmth: (typeof Warmth)[keyof typeof Warmth];
  readonly manner: string;
  /** The button of this persona in a written question: `new Choice("persona_<id>", name)`. */
  choice(): Choice;
  toWire(): { id: string; nom: string; ton: string; voix: string; debit: number; chaleur: string; maniere?: string };
}

/**
 * A collection of `ctx.db` that Technas reads as soon as it answers a call, for the caller. `by`: the field of your
 * documents that holds the phone of the person. Read with `ctx.preloaded(collection)`.
 */
export declare class Preload {
  constructor(collection: string, options: { by: string });
  readonly collection: string;
  readonly by: string;
  toWire(): { collection: string; champ: string };
}

// ---- Errors --------------------------------------------------------------------------------------

export type BotErrorCode = "invalid_bot" | "invalid_event" | "no_handler" | "invalid_reply" | "invalid_tool" | "invalid_state" | "missing_secret"
  | "sdk_off" | "sdk_missing" | "media_expired" | "media_unavailable" | "invalid_credits" | "invalid_sale" | "invalid_proof"
  | "invalid_profile" | "invalid_setting" | "invalid_later" | "invalid_callback" | "invalid_send" | "invalid_schedule" | IdentityErrorCode | "invalid_handle" | "invalid_update";
/**
 * The codes of an `IdentityError`: refused before the network (`invalid_request`), or what Technas answered
 * (`not_available`, `identity_not_available`, `service_disabled`, `unavailable`, `insufficient_credits`…).
 */
export type IdentityErrorCode = "identity_error" | "invalid_request" | "not_available" | "identity_not_available" | "identity_disabled"
  | "live_not_open" | "service_disabled" | "unauthorized" | "identity_unavailable" | "unavailable" | "insufficient_credits";

/** The parent of every error of this module. `code` is stable: test it, not the message. */
export declare class BotError extends Error {
  readonly code: BotErrorCode;
  constructor(code: BotErrorCode, message: string);
}

/** A reply Technas would refuse: too long, too many actions, a link that is not https… */
export declare class ReplyError extends BotError {
  readonly code: "invalid_reply";
  constructor(message: string);
}

/** A tool declared wrong, called with wrong arguments, or returning something that cannot be sent. */
export declare class ToolError extends BotError {
  readonly code: "invalid_tool";
  constructor(message: string);
}

/** The conversation state cannot be kept: not plain data, or more than 4,096 bytes. */
export declare class StateError extends BotError {
  readonly code: "invalid_state";
  constructor(message: string);
}

/** `ctx.profile` cannot be kept: not JSON, more than 4,096 bytes (the message gives the size and the limit), or a key named `get` or `clear`. */
export declare class ProfileError extends BotError {
  readonly code: "invalid_profile";
  constructor(message: string);
}
/** `ctx.preuves.publier` refused: no explicit consent, a card that has no public page, or no page left in this answer. */
export declare class ProofError extends BotError {
  readonly code: "invalid_proof";
  constructor(message: string);
}

/**
 * `ctx.profile`: what the bot keeps of one person, plain data changed in place. `get` and `clear` are methods that
 * `JSON.stringify` and `Object.keys` leave out; a key of that name throws `ProfileError`.
 */
export type Profile = Record<string, any> & {
  /** The value kept under `key`, or `fallback` when there is none. */
  get(key: string, fallback?: unknown): any;
  /** Forgets everything kept of this person. */
  clear(): void;
};

/** A setting declared wrong, or a value it does not allow (in a test on your machine). */
export declare class SettingError extends BotError {
  readonly code: "invalid_setting";
  constructor(message: string);
}

/** The value of a setting: a text, a number, or true/false. */
export type SettingValue = string | number | boolean;

/**
 * A value the owner of the bot changes WITHOUT deploying again: `new Bot(name, { settings: [new Setting(...)] })`.
 * Change it with `technas settings set anglais images couleur` (or `t.functions.settings.set`, or the Console): the next
 * event carries it, defaults included. The type is the one of `default`; `choices` lists the values allowed. Not a secret.
 *
 *   new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc" })
 */
export declare class Setting {
  /** A lowercase letter, then up to 39 lowercase letters, digits or underscores; not get, has nor constructor. */
  readonly name: string;
  readonly default: SettingValue;
  /** The values allowed, or null for any value of its type. */
  readonly choices: readonly (string | number)[] | null;
  readonly description: string | null;
  /** The type of `default`. */
  readonly type: "string" | "number" | "boolean";
  constructor(name: string, options: { default: SettingValue; choices?: (string | number)[] | null; description?: string | null });
  /** Whether `value` may be set: its type, then its choices. */
  allows(value: unknown): boolean;
  /** `value` when allowed, else a `SettingError` that says what is. */
  check<T extends SettingValue>(value: T): T;
  toWire(): { nom: string; type: "texte" | "nombre" | "booleen"; defaut: SettingValue; choix?: (string | number)[]; description?: string };
}

/**
 * `ctx.settings`: the settings of the bot, as they are set now (the default when nobody set one). Frozen: change them
 * with `technas settings set`, never from the code. `ctx.settings.images`, or `ctx.settings.get("images", "noir_et_blanc")`.
 */
export declare class Settings {
  readonly [name: string]: SettingValue | ((...args: any[]) => unknown);
  constructor(values?: Record<string, SettingValue>);
  /** The value of a setting, or `fallback` when the bot declares none of that name. */
  get<T = SettingValue>(name: string, fallback?: T): SettingValue | T;
  /** Whether the bot declares the setting `name`. */
  has(name: string): boolean;
}

/**
 * A file a person sent cannot be read. "media_expired": its link lived its 15 minutes, download the file as
 * soon as the message arrives. "media_unavailable": the file could not be reached.
 */
export declare class MediaError extends BotError {
  readonly code: "media_expired" | "media_unavailable";
  constructor(code: "media_expired" | "media_unavailable", message: string);
}

/** `ctx.secret(name)` found nothing. */
export declare class MissingSecret extends BotError {
  readonly code: "missing_secret";
  /** The name that was asked. */
  readonly secret: string;
  /** What to run to set it: `technas secrets set <bot> <NAME>`. */
  readonly command: string;
  constructor(secret: string, botName: string);
}

// ---- What your code receives ---------------------------------------------------------------------

/**
 * A file a person sent: a photo, a voice note, a video, a document, a sticker. Read its bytes with
 * `await media.download()` while its link lives (15 minutes after the message). Technas keeps the file
 * 24 hours, then erases it. Never write `media.url` in the journal: it is signed.
 */
export declare class Media {
  /** What kind of file: a `MediaKind` constant. */
  readonly kind: MediaKindName;
  /** Its MIME type: "image/jpeg", "audio/ogg", "application/pdf"… */
  readonly mime: string;
  /** Its weight, in bytes. */
  readonly size: number;
  /** The name of the file ("facture.pdf"), or null: a photo has none. */
  readonly name: string | null;
  /** Where the file is read: a signed link, for your code only. `download()` reads it for you. */
  readonly url: string;
  /** When the link stops working, or null when unknown. */
  readonly expiresAt: Date | null;
  /** True once the link has stopped working: `download()` would throw. */
  readonly expired: boolean;
  /** @param fields `expires`: seconds since 1970, as Technas sends it */
  constructor(fields?: { kind?: MediaKindName; mime?: string; size?: number; name?: string | null; url?: string; expires?: number | null; expiresAt?: Date | null });
  /**
   * The bytes of the file.
   *
   * @throws MediaError "media_expired" past `expiresAt`, "media_unavailable" when the file cannot be reached
   */
  download(): Promise<Uint8Array>;
  /** A file of THIS machine as a Media, to try a bot. `bot.testMedia(path)` calls it for you. */
  static fromFile(path: string, options?: { kind?: MediaKindName; mime?: string; name?: string }): Promise<Media>;
  /** What the end of a file name tells: `Media.typeOf("photo.JPG")` is `{ kind: "image", mime: "image/jpeg" }`. */
  static typeOf(name: string | null): { kind: MediaKindName; mime: string };
  /** The file as Technas sends it. You never need to call it. */
  toWire(): { kind: MediaKindName; mime: string; size: number; name: string | null; url: string; expires: number | null };
}

/** A place a person shared. */
export declare class Location {
  /** Degrees north of the equator (south: negative). */
  readonly latitude: number;
  /** Degrees east of Greenwich (west: negative). */
  readonly longitude: number;
  constructor(fields?: { latitude?: number; longitude?: number });
}

/** The Instagram account or the Facebook page that received a message: `message.receiver`. */
export declare class Receiver {
  /** @param id The id Meta gives the account or the page. */
  constructor(id: string, options?: { reference?: string | null });
  static fromEvent(raw: unknown): Receiver | null;
  /** The id Meta gives the account or the page: the `account` of `t.functions.channels.list`. */
  readonly id: string;
  /** Yours: the `reference` of the link that connected it (whose account it is on your side), or null. */
  readonly reference: string | null;
  toWire(): { id: string; reference: string | null };
}

/** The message a person answers, when they answer one in particular. */
export declare class Quoted {
  /** The id of the message answered: the `id` of an earlier message. */
  readonly id: string;
  constructor(id: string);
}

/**
 * How a message of a group was written TO the bot: `message.group.addressed`. `MENTION`: the person named the bot.
 * `REPLY`: they answered one of its messages. `CHOICE`: they tapped a button of one of its messages.
 */
export declare const Addressed: {
  readonly MENTION: "mention";
  readonly REPLY: "reply";
  readonly CHOICE: "choice";
  readonly Mention: "mention";
  readonly Reply: "reply";
  readonly Choice: "choice";
};
export type AddressedBy = (typeof Addressed)[keyof typeof Addressed];

/**
 * Who reads one part of a reply written in a group: `Audience.GROUP` (everybody, the default) or `Audience.PRIVATE`
 * (the person who just wrote, in their private conversation with the bot: `reply.privately()`). Each part of a reply
 * says it (`reply.actions[0].audience`); outside a group it changes nothing. `Audience.SENDER`: the person who just
 * wrote, IN the group, where nobody else receives it (`reply.onlyToSender()`).
 */
export declare const Audience: {
  readonly GROUP: "groupe";
  readonly PRIVATE: "prive";
  readonly SENDER: "auteur";
  readonly Group: "groupe";
  readonly Private: "prive";
  readonly Sender: "auteur";
};
export type AudienceName = (typeof Audience)[keyof typeof Audience];
/** The longest sentence `reply.privately({ notice })` leaves in the group. */
export declare const MAX_NOTICE: 200;
/** How many messages one answer replaces with `ctx.update(handle, reply)`. */
export declare const MAX_UPDATES: 5;
/** The longest name of a `Handle`. */
export declare const MAX_HANDLE: 40;

/**
 * The name YOUR code gives to a message the bot posts, to replace it later: `new Handle("question-3")`, given to
 * `reply.keep(handle)` then to `ctx.update(handle, reply)`. A lowercase letter or a digit, then lowercase letters,
 * digits, `_` or `-`: 40 characters at most (throws `BotError`, code `invalid_handle`). Technas keeps which message it
 * names (20 handles per conversation, 24 hours); the code never sees the id of the message.
 */
export declare class Handle {
  /** The name of the handle: "question-3". */
  readonly name: string;
  constructor(name: string);
  toString(): string;
}

/** One message replaced in a turn: what `ctx.update(handle, reply)` asked, read back in `turn.updates`. */
export declare class Update {
  /** The name the message was kept under (`reply.keep(handle)`). */
  readonly handle: Handle;
  /** What replaces it: ONE text, or one question with its buttons. */
  readonly reply: Reply;
  /** Throws `BotError` (code `invalid_update`) for a handle that is not a `Handle`, `ReplyError` for a reply that is more than one text or one question. */
  constructor(handle: Handle, reply: Reply | string);
  /** As Technas reads it, in `modifier`. */
  toWire(): { poignee: string; actions: WireAction[] };
}
/** A group has two people at least, the bot aside. */
export declare const MIN_GROUP_SIZE: 2;
/** The name of a group has 80 characters at most. */
export declare const MAX_GROUP_NAME: 80;

/**
 * The group a message was written in, on Technas Chat: `message.group`, for a bot with `bot.groupChats()`. Null in a
 * private conversation. `message.sender` and `message.name` are the person who wrote; the answer goes to the group.
 */
export declare class GroupChat {
  /** The id of the group, the same at each message: "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c". */
  readonly id: string;
  /** The name the group gave itself, "" when it has none. */
  readonly name: string;
  /** How many people are in the group, the bot aside. */
  readonly size: number;
  /** How this message was written to the bot: an `Addressed` constant. */
  readonly addressed: AddressedBy;
  /**
   * True when the person who wrote is an admin of the group (who created it, or whom an admin named). Technas says it;
   * false when it says nothing. Only an admin's turn closes or opens the group (`Reply.closeGroup()`).
   */
  readonly senderIsAdmin: boolean;
  /**
   * True when the person who wrote already has a private conversation with this bot: what `reply.privately()` sends
   * arrives there at once. False: Technas leaves a « Recevoir en privé » button in the group, for that person only.
   */
  readonly canReachPrivately: boolean;
  /**
   * True when `reply.onlyToSender()` shows its message in the group to the person who wrote, and to nobody else. False:
   * not for this person (an older app, the bot blocked). null: this Technas does not do it yet. When it is not true,
   * that message leaves in private, never to the group.
   */
  readonly canShowToSender: boolean | null;
  constructor(fields?: { id?: string; name?: string; size?: number; addressed?: AddressedBy; senderIsAdmin?: boolean; canReachPrivately?: boolean; canShowToSender?: boolean | null });
  /** The group carried by a message event, or null. */
  static fromEvent(raw: unknown): GroupChat | null;
  toWire(): { id: string; name: string; size: number; addressed: AddressedBy; sender_is_admin: boolean; can_reach_privately: boolean; can_show_to_sender?: boolean };
}

/** What a person sent to the bot. Read only. */
export declare class Message {
  /** The group this message was written in, for a bot with `bot.groupChats()`. Null in a private conversation. */
  readonly group: GroupChat | null;
  /** The Instagram account or the Facebook page that received this message, when one bot answers for several. Null on the other channels. */
  readonly receiver: Receiver | null;
  /** The id of this message, or null. Give the message to `.quote(…)` to answer it in particular. */
  readonly id: string | null;
  /** What the person wrote. With a choice: the title of the button. With a file: its caption, or "". */
  readonly text: string;
  /** Where the message comes from: a `Channel` constant. */
  readonly channel: ChannelName;
  /** The file the person sent, or null. Only for a bot with `onMedia`, or built with `{ media: true }`. */
  readonly media: Media | null;
  /** Why the file is not in `media`: a `MediaRefused` constant. Null when there was no file, or when it came. */
  readonly mediaRefused: MediaRefusedReason | null;
  /** The message the person answers, when they answer one in particular. Null otherwise. */
  readonly replyTo: Quoted | null;
  /** The place the person shared, or null. */
  readonly location: Location | null;
  /** The id of the choice the person picked (see `Reply.choices`), or null. */
  readonly choice: string | null;
  /**
   * What the person WROTE when Technas read it as a pick (« changer langue » for « Changer de langue »): `choice` is
   * that option and `text` its title, as for a tap. Null for a tap and any other message, and never for a question
   * asked with `.choices(…, { freeText: true })`.
   */
  readonly choiceTyped: string | null;
  /**
   * Every text of a burst, in order (see `bot.groupBursts`): three bubbles in a row, or photos forwarded with captions.
   * One text for a message alone, none for a file without a caption.
   */
  readonly texts: readonly string[];
  /** Every file of a burst, in order (`media` is the first). Same rule as `media`: a bot that reads files. */
  readonly medias: readonly Media[];
  /** The person's number, digits only: "22890000000". */
  readonly sender: string;
  /** The person's first name on WhatsApp, or "". */
  readonly name: string;
  /** The country of the number, two letters ("TG"), or null when unknown. */
  readonly country: string | null;
  /** The language of the bot ("fr", "fr-FR"), or null. */
  readonly language: string | null;
  /**
   * In `bot.onUnknown` only: why the Technas AI did not answer. "unknown" (it does not know), "unavailable"
   * (it could not be reached), "no_credits" (no AI credit left) or "off" (the AI is off). Null everywhere else.
   */
  readonly reason: UnknownReason | null;
  constructor(fields?: { text?: string; sender?: string; name?: string; id?: string | null; choice?: string | null;
    country?: string | null; language?: string | null; reason?: UnknownReason | null; channel?: ChannelName; media?: Media | null;
    mediaRefused?: MediaRefusedReason | null; replyTo?: Quoted | null; location?: Location | null; choiceTyped?: string | null;
    texts?: string[]; medias?: Array<Media | object>; group?: GroupChat | null });
}

/** Why the Technas AI did not answer (`message.reason` in `bot.onUnknown`). */
export type UnknownReason = "unknown" | "unavailable" | "no_credits" | "off";

/**
 * Why a call ended (`call.reason` in `bot.onCallEnd`): the caller hung up, nobody spoke for a long time,
 * your code hung up (`.hangup()`), your code handed over (`.handoff()`), the longest call allowed, a failure.
 */
export type CallEndReason = "hangup" | "silence" | "bot" | "handoff" | "limit" | "error";

/** One line of the transcript of a call. */
export declare class Line {
  readonly who: "caller" | "bot";
  /** What was said (300 characters at most). */
  readonly text: string;
  constructor(who: "caller" | "bot", text: string);
}

/**
 * The live stream of the call an event belongs to: `turn.stream`, `change.stream`… in a bot that declared
 * `bot.callStream(...)`. It holds neither the address nor the secret: those come once, in `bot.onCallStart`.
 */
export declare class CallStreamLink {
  /** Given by Technas: your code never builds one. */
  private constructor();
  /**
   * Ends the stream, once this handler returns: your server is disconnected (`stream.stoppedBy` is `"bot"`), the caller
   * hears that the call is no longer sent out, and nobody can read it again in this call.
   */
  close(): void;
  toString(): string;
}

/**
 * The live stream of a call, offered when the call is answered: `call.stream` in `bot.onCallStart`, for a bot that
 * declared `bot.callStream(...)`. Your code gives `url` and `secret` to your server, which reads the stream with
 * `connect(url, secret)` of `technas/stream`. console.log, String, JSON.stringify and `ctx.log` write the secret `***`.
 */
export declare class CallStream {
  /** The address of the stream, `wss://…`: a WebSocket. It holds no secret. */
  readonly url: string;
  /** What opens the stream: it goes in `Authorization: Bearer <secret>`, never in an address. Never log it. */
  readonly secret: string;
  /** The stream carries the sound of the caller: 16-bit PCM, mono, 16,000 Hz. */
  readonly audio: boolean;
  /** The stream carries the images of the camera: a video call whose caller agreed that the bot sees the camera. */
  readonly video: boolean;
  /** Images a second, when the stream carries images. */
  readonly fps: number;
  /** The public name of the stream: the end of its address. */
  readonly id: string;
  /**
   * What your server may SEND into this call: `send.audio` (its sound is played as the voice of the assistant),
   * `send.video` (its images are shown as the video of the assistant; a video call on Technas Chat only). Both false
   * unless the bot declared `bot.callStream({ sendAudio: true })` or `sendVideo`, and Technas grants it for this call.
   */
  readonly send: { readonly audio: boolean; readonly video: boolean };
  constructor(fields?: { url?: string; secret?: string; audio?: boolean; video?: boolean; fps?: number; id?: string; sendAudio?: boolean; sendVideo?: boolean });
  /**
   * No stream for this call: nobody will be able to read it, and the caller is not told of one. The call goes on. Works in
   * `bot.onCallStart`; during the call, the same gesture is `turn.stream.close()`.
   */
  close(): void;
  /** The offer of a `call.start` event, or null when it holds no stream. */
  static fromEvent(raw: unknown): CallStream | null;
  /** As Technas writes it in `call.start`, WITH the secret: for `callStartEvent({ stream })`, never for a journal. */
  toEvent(): { id: string; url: string; secret: string; audio: boolean; video: boolean; images_par_s: number; send?: { audio: boolean; video: boolean } };
  /** Without the secret. */
  toJSON(): { url: string; secret: "***"; audio: boolean; video: boolean; fps: number; send?: { audio: boolean; video: boolean } };
  toString(): string;
}

/**
 * A person in the call of a group, on Technas Chat: `call.participants`, `turn.speaker`. Read only. Technas says who is
 * there and who spoke: the code never does.
 */
export declare class Participant {
  /** The id of the person on Technas Chat, the same in every call and every message: "tc-3f2a9c1e-…". */
  readonly id: string;
  /** The name the person shows, "" when Technas does not say it. */
  readonly name: string;
  /** True when the person agreed to show their camera to the bot in this call. */
  readonly camera: boolean;
  /** In `CallEnd` only: how many turns (speech or keys) were theirs in this call. 0 before the end. */
  readonly turns: number;
  constructor(fields?: { id?: string; name?: string; camera?: boolean; turns?: number });
  /** The person carried by a call event, or null. */
  static fromEvent(raw: unknown): Participant | null;
}

/** The group whose call the bot was invited to, on Technas Chat: `call.group`, for a bot with `bot.groupCalls()`. */
export declare class CallGroup {
  /** The id of the group, the same as `message.group.id`: "tcg-3f2a9c1e-7b4d-4e8a-9c2f-5d6e7f8a9b0c". */
  readonly id: string;
  /** The name the group gave itself, "" when it has none. */
  readonly name: string;
  /** How many people are in the group, the bot aside (those in the call are `call.participants`). */
  readonly size: number;
  constructor(fields?: { id?: string; name?: string; size?: number });
  /** The group carried by a call event (`call_group`), or null. */
  static fromEvent(raw: unknown): CallGroup | null;
}

/** A person calls the number of the bot. Read only. `bot.onCallStart` receives one. */
export declare class CallStart {
  /** The live stream of this call, for a bot with `bot.callStream(...)`; null otherwise. */
  readonly stream: CallStream | null;
  /** The id of the call: the same in every event of this call. */
  readonly id: string;
  /** The caller's number, digits only: "22890000000". */
  readonly sender: string;
  /** The country of the number, two letters ("TG"), or null when unknown. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /**
   * Where the call takes place: `Channel.WHATSAPP` (also what an older Technas means when it says nothing),
   * `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT`.
   */
  readonly channel: ChannelName;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The group whose call this is, for a bot with `bot.groupCalls()`. Null in a call with one person, and on every channel but Technas Chat. */
  readonly group: CallGroup | null;
  /** The people in the call right now, the bot aside. Empty outside the call of a group. */
  readonly participants: readonly Participant[];
  constructor(fields?: { id?: string; sender?: string; country?: string | null; language?: string | null; channel?: ChannelName; stream?: CallStream | null; group?: CallGroup | null; participants?: readonly Participant[]; canShow?: boolean });
}

/**
 * What the voice of a call has used SO FAR: tokens by kind (`audio_out`, `text_in`…) and the model. The difference between
 * two events is what the part of the call between them cost: `turn.usage?.total ?? 0`.
 */
export declare class CallUsage {
  constructor(fields?: { tokens?: Record<string, number>; model?: string });
  readonly tokens: Readonly<Record<string, number>>;
  /** The model of the voice, "" when it is not said. */
  readonly model: string;
  /** All the tokens, every kind. */
  readonly total: number;
  static fromEvent(raw: unknown): CallUsage | null;
}

/** What the caller just said, in one turn of a call. Read only. `bot.onCallSpeech` receives one. */
export declare class CallTurn {
  /** The id of the call. */
  readonly id: string;
  /** What the caller just said, as text (1,000 characters at most). */
  readonly text: string;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** The number of this turn in the call, from 1. */
  readonly turn: number;
  /** Seconds since the call started. */
  readonly elapsed: number;
  /** The caller's number, digits only. */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /**
   * Where the call takes place: `Channel.WHATSAPP` (also what an older Technas means when it says nothing),
   * `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT`.
   */
  readonly channel: ChannelName;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The group whose call this is, for a bot with `bot.groupCalls()`. Null in a call with one person, and on every channel but Technas Chat. */
  readonly group: CallGroup | null;
  /** The people in the call right now, the bot aside. Empty outside the call of a group. */
  readonly participants: readonly Participant[];
  /** Who just spoke or typed, said by Technas. Null outside the call of a group. */
  readonly speaker: Participant | null;
  /** Who comes after `speaker` among `participants`, back to the first after the last. Null when nobody else is in the call. */
  nextParticipant(): Participant | null;
  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. */
  readonly stream: CallStreamLink | null;
  constructor(fields?: { id?: string; text?: string; turn?: number; elapsed?: number; sender?: string; country?: string | null;
    language?: string | null; usage?: CallUsage | null; channel?: ChannelName; group?: CallGroup | null; participants?: readonly Participant[]; speaker?: Participant | null; canShow?: boolean });
}

/** The keys a caller pressed on the phone during a call. Read only. `bot.onCallKeys` receives one. */
export declare class CallKeys {
  /** The id of the call. */
  readonly id: string;
  /** The keys pressed, in order, among 0-9, * and #, without the # that ends them ("" for a # alone). 32 at most. */
  readonly keys: string;
  /** How the keys came to an end: a `KeysEnd` constant. */
  readonly end: KeysEndName;
  /** The digits only, without * and #: "12*3" gives "123". */
  readonly digits: string;
  /** The number of this turn in the call, from 1: spoken turns and keys count together. */
  readonly turn: number;
  /** Seconds since the call started. */
  readonly elapsed: number;
  /** The caller's number, digits only. */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The group whose call this is, for a bot with `bot.groupCalls()`. Null in a call with one person, and on every channel but Technas Chat. */
  readonly group: CallGroup | null;
  /** The people in the call right now, the bot aside. Empty outside the call of a group. */
  readonly participants: readonly Participant[];
  /** Who just spoke or typed, said by Technas. Null outside the call of a group. */
  readonly speaker: Participant | null;
  /** Who comes after `speaker` among `participants`, back to the first after the last. Null when nobody else is in the call. */
  nextParticipant(): Participant | null;
  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. */
  readonly stream: CallStreamLink | null;
  constructor(fields?: { id?: string; keys?: string; end?: KeysEndName; turn?: number; elapsed?: number; sender?: string; country?: string | null;
    language?: string | null; usage?: CallUsage | null; spoken?: boolean; silent?: boolean; channel?: ChannelName; group?: CallGroup | null; participants?: readonly Participant[]; speaker?: Participant | null; canShow?: boolean });
  /**
   * Where the call takes place: `Channel.WHATSAPP` (also what an older Technas means when it says nothing),
   * `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT`.
   */
  readonly channel: ChannelName;
  /** True when the caller SAID a choice of the `Menu` being read, instead of pressing its key. */
  readonly spoken: boolean;
  /** True when nobody answered: the `Menu` made its `default` choice after `silence` seconds. */
  readonly silent: boolean;
}

/**
 * An image of the camera of the caller, during a video call. Read only. `bot.onCallVideo` receives one.
 * The image is personal data: never log it, never keep it in `ctx.state`. `console.log(image)`, `String(image)` and
 * `JSON.stringify(image)` never show it.
 */
export declare class CallVideo {
  /** The image, as the bytes of a JPEG. Empty when Technas sent none that could be read. */
  readonly data: Uint8Array;
  /** Its MIME type: "image/jpeg". */
  readonly mime: string;
  /** Its width, in pixels. */
  readonly width: number;
  /** Its height, in pixels. */
  readonly height: number;
  /** Seconds since the call started when the image was taken: 12.4. */
  readonly at: number;
  /** The id of the call: the same as in CallStart and CallEnd. */
  readonly id: string;
  /** The turn of the call the image was taken in, from 1. */
  readonly turn: number;
  /** Seconds since the call started, whole. */
  readonly elapsed: number;
  /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. */
  readonly stream: CallStreamLink | null;
  constructor(fields?: { data?: Uint8Array; mime?: string; width?: number; height?: number; at?: number; id?: string; turn?: number; elapsed?: number;
    sender?: string; country?: string | null; language?: string | null; usage?: CallUsage | null; canShow?: boolean });
  /** What a `call.video` event says. You never need to call it. */
  static fromEvent(event: Record<string, unknown>): CallVideo;
  /** The `image` of a `call.video` event, as Technas sends it. */
  toEvent(): { data: string; mime: string; width: number; height: number };
  /** Never the image: its weight, its size and when it was taken. */
  toJSON(): Record<string, unknown>;
  toString(): string;
}

/** The caller turned the camera off, or back on, during a video call. Read only. `bot.onCallCamera` receives one. */
export declare class CallCamera {
  /** true when the camera is on again, false when the caller turned it off. */
  readonly on: boolean;
  /** Seconds since the call started when the camera changed: 12.4. */
  readonly at: number;
  /** The id of the call: the same as in CallStart and CallEnd. */
  readonly id: string;
  /** The turn of the call the camera changed in, from 1. */
  readonly turn: number;
  /** Seconds since the call started, whole. */
  readonly elapsed: number;
  /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. */
  readonly stream: CallStreamLink | null;
  constructor(fields?: { on?: boolean; at?: number; id?: string; turn?: number; elapsed?: number; sender?: string; country?: string | null;
    language?: string | null; usage?: CallUsage | null; canShow?: boolean });
  /** What a `call.camera` event says. You never need to call it. */
  static fromEvent(event: Record<string, unknown>): CallCamera;
  /** The `camera` of a `call.camera` event, as Technas sends it. */
  toEvent(): { on: boolean };
}

/** The caller muted the microphone, or opened it again, during a call, audio or video. Read only. `bot.onCallMicrophone` receives one. */
export declare class CallMicrophone {
  /** true when the microphone is open again, false when the caller muted it. */
  readonly on: boolean;
  /** Seconds since the call started when the microphone changed: 12.4. */
  readonly at: number;
  /** The id of the call: the same as in CallStart and CallEnd. */
  readonly id: string;
  /** The turn of the call the microphone changed in, from 1. */
  readonly turn: number;
  /** Seconds since the call started, whole. */
  readonly elapsed: number;
  /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. */
  readonly stream: CallStreamLink | null;
  constructor(fields?: { on?: boolean; at?: number; id?: string; turn?: number; elapsed?: number; sender?: string; country?: string | null;
    language?: string | null; usage?: CallUsage | null; canShow?: boolean });
  /** What a `call.microphone` event says. You never need to call it. */
  static fromEvent(event: Record<string, unknown>): CallMicrophone;
  /** The `microphone` of a `call.microphone` event, as Technas sends it. */
  toEvent(): { on: boolean };
}

/** The caller cut the assistant off during a call, by speaking over it or with a key. Read only. `bot.onCallInterrupted` receives one. */
export declare class CallInterrupted {
  /** Seconds since the call started when the caller cut the assistant off: 12.4. */
  readonly at: number;
  /** The id of the call: the same as in CallStart and CallEnd. */
  readonly id: string;
  /** The turn of the call the assistant was cut off in, from 1. */
  readonly turn: number;
  /** Seconds since the call started, whole. */
  readonly elapsed: number;
  /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /** true when this call can show an image (`new Say("…").show(url)`): a video call on Technas Chat, for a bot with `bot.callShow()`. false anywhere else: `.show(…)` is then ignored, without an error. */
  readonly canShow: boolean;
  /** The live stream of this call, to end it with `stream.close()`; null for a bot without `bot.callStream(...)`. */
  readonly stream: CallStreamLink | null;
  constructor(fields?: { at?: number; id?: string; turn?: number; elapsed?: number; sender?: string; country?: string | null;
    language?: string | null; usage?: CallUsage | null; canShow?: boolean });
  /** What a `call.interrupted` event says. You never need to call it. */
  static fromEvent(event: Record<string, unknown>): CallInterrupted;
}

/** What becomes of the live stream of a call. Read only. `bot.onCallStream` receives one. */
export declare class CallStreamChange {
  /** What happened: a `CallStreamState` constant. A word this version does not know arrives as it is. */
  readonly state: CallStreamStateName | (string & {});
  /** Why it is no longer read, a `CallStreamEnd` constant; null for `CONNECTED` and `REFUSED`. */
  readonly reason: CallStreamEndName | (string & {}) | null;
  /** How long your server read, in seconds; null for `CONNECTED` and `REFUSED`. */
  readonly duration: number | null;
  /** true when your server came back after a cut. The caller, already told, does not hear it again. */
  readonly resumed: boolean;
  /** The id of the call: the same as in CallStart and CallEnd. */
  readonly id: string;
  /** The turn of the call it happened in. */
  readonly turn: number;
  /** Seconds since the call started, whole. */
  readonly elapsed: number;
  /** The caller: a number, digits only, or the id of the person on Technas Chat ("tc-…"). */
  readonly sender: string;
  /** The country of the number, two letters, or null. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  /** What the voice of the call has used so far, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /** true when this call can show an image (`new Say("…").show(url)`). */
  readonly canShow: boolean;
  /** The live stream of this call, to end it with `stream.close()`. Always there in `bot.onCallStream`; null on an object you build. */
  readonly stream: CallStreamLink;
  constructor(fields?: { state?: string; reason?: string | null; duration?: number | null; resumed?: boolean; id?: string; turn?: number; elapsed?: number;
    sender?: string; country?: string | null; language?: string | null; usage?: CallUsage | null; canShow?: boolean });
  /** What a `call.stream_state` event says. You never need to call it. */
  static fromEvent(event: Record<string, unknown>): CallStreamChange;
  /** The `stream` of a `call.stream_state` event, as Technas sends it. */
  toEvent(): { state: string; resumed?: boolean; reason?: string; duration?: number };
}

/** The image a try plays, checked. Shared with `callVideoEvent`: you never need to call it. */
export declare function cameraFrame(data: Uint8Array, options: { at?: number; width?: number; height?: number; turn?: number; elapsed?: number; sender?: string;
  country?: string | null; call?: string; language?: string | null } | undefined, refuse: (said: string) => Error, example: string): CallVideo;
/** The change of camera a try plays, checked. Shared with `callCameraEvent`: you never need to call it. */
export declare function cameraChange(on: boolean, options: { at?: number; turn?: number; elapsed?: number; sender?: string; country?: string | null; call?: string;
  language?: string | null } | undefined, refuse: (said: string) => Error, example: string): CallCamera;
/** The change of microphone a try plays, checked. Shared with `callMicrophoneEvent`: you never need to call it. */
export declare function microphoneChange(on: boolean, options: { at?: number; turn?: number; elapsed?: number; sender?: string; country?: string | null; call?: string;
  language?: string | null } | undefined, refuse: (said: string) => Error, example: string): CallMicrophone;
/** The moment the caller cuts the assistant off, as a try plays it, checked. Shared with `callInterruptedEvent`: you never need to call it. */
export declare function interruption(options: { at?: number; turn?: number; elapsed?: number; sender?: string; country?: string | null; call?: string;
  language?: string | null } | undefined, refuse: (said: string) => Error): CallInterrupted;
/** The change of the live stream a try plays, checked. Shared with `callStreamEvent`: you never need to call it. */
export declare function streamChange(state: CallStreamStateName, options: { reason?: CallStreamEndName | null; duration?: number | null; resumed?: boolean; turn?: number; elapsed?: number;
  sender?: string; country?: string | null; call?: string; language?: string | null } | undefined, refuse: (said: string) => Error): CallStreamChange;

/** A call is over. Read only. `bot.onCallEnd` receives one. */
export declare class CallEnd {
  /** The id of the call. */
  readonly id: string;
  /** Why the call ended. A long silence ends the call: it arrives here as "silence", never during the call. */
  readonly reason: CallEndReason | (string & {});
  /** Seconds the call lasted. */
  readonly duration: number;
  /** How many turns the caller spoke. */
  readonly turns: number;
  /** The last 40 lines of the call, oldest first. */
  readonly transcript: readonly Line[];
  /** The caller's number, digits only. */
  readonly sender: string;
  /** What the voice of the whole call has used, or null when Technas does not say it. */
  readonly usage: CallUsage | null;
  /**
   * Where the call takes place: `Channel.WHATSAPP` (also what an older Technas means when it says nothing),
   * `Channel.PHONE` (a real phone number) or `Channel.TECHNAS_CHAT`.
   */
  readonly channel: ChannelName;
  /** The group whose call this is, for a bot with `bot.groupCalls()`. Null in a call with one person, and on every channel but Technas Chat. */
  readonly group: CallGroup | null;
  /** The people still in the call at its end, each with their `turns`. Empty outside the call of a group. */
  readonly participants: readonly Participant[];
  constructor(fields?: { id?: string; reason?: string; duration?: number; turns?: number;
    transcript?: ReadonlyArray<Line | { who: string; text: string }>; sender?: string; usage?: CallUsage | null; channel?: ChannelName; group?: CallGroup | null; participants?: readonly Participant[] });
}

/** A moment, read in a time zone. `ctx.now()` gives one. */
export declare class LocalTime {
  /** The instant itself. Its own getters read universal time: prefer the fields below. */
  readonly date: Date;
  /** The IANA time zone the fields below are read in. */
  readonly timezone: string;
  /** The language `format` writes in. */
  readonly language: string;
  /** 0 to 23, in the time zone. */
  readonly hour: number;
  /** 0 to 59, in the time zone. */
  readonly minute: number;
  /** 1 (Monday) to 7 (Sunday), in the time zone. */
  readonly weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** The day in the time zone: "2026-12-14". */
  readonly isoDate: string;
  constructor(date: Date, timezone: string, language?: string);
  /** The moment as text, in the time zone and the language of the bot. Without options: the date and the time. */
  format(options?: Intl.DateTimeFormatOptions): string;
  toString(): string;
}

/** The memory of a conversation: plain data (texts, numbers, booleans, lists, objects). */
export type State = Record<string, any>;

/** The second argument of your handlers: secrets, log, time, the memory of the conversation, and the SDK. */
/** One country: it IS its ISO code (`String(Country.TG) === "TG"`). Never built with new. */
export declare class CountryCode extends String {
  private constructor();
  /** The two letters. */
  readonly code: string;
  /** The name for a person: `Country.BR.nameIn(Language.FR)` is "Brésil" (fr, en, de, es, pt, it; English otherwise). */
  nameIn(language: string): string;
  /** `nameIn` in French. */
  nomEn(langue: string): string;
  /** The time zones of the country, as Timezone constants. */
  readonly timezones: readonly string[];
  /** `timezones` in French. */
  readonly fuseaux: readonly string[];
  /** The calling code, without "+": "228". */
  readonly callingCode: string;
  /** `callingCode` in French. */
  readonly indicatif: string;
  toJSON(): string;
}
/** The countries: `Country.TG`; `Country.fromPhone("+22890000000")` is `Country.TG` (null when unknown). */
export declare const Country: { readonly [code: string]: CountryCode } & {
  fromPhone(number: string): CountryCode | null;
  depuisLeNumero(numero: string): CountryCode | null;
};
/** `Country` in French. */
export declare const Pays: typeof Country;
/** What a person of a refused country gets: `{country}` is the name of their country in their language. */
export declare class CountryMessage {
  constructor(text: string, options?: { times?: number });
  readonly text: string | null;
  readonly times: number;
  readonly isSilent: boolean;
  /** No answer to a refused country. */
  static silent(): CountryMessage;
  toWire(): { texte: string; fois: number } | { silence: true };
}
/** `CountryMessage` in French: `{pays}` in the text. */
export declare class MessageDePays extends CountryMessage {
  constructor(texte: string, options?: { fois?: number });
  static silence(): MessageDePays;
}
/** The period of a limit. A limit of a bot takes `Period.DAY` or `Period.MONTH`. */
export declare const Period: { readonly MINUTE: "minute"; readonly HOUR: "hour"; readonly DAY: "day"; readonly MONTH: "month" };
export type PeriodCode = (typeof Period)[keyof typeof Period];
/** Who a limit counts: each person (`LimitScope.USER`) or everybody together (`LimitScope.BOT`). */
export declare const LimitScope: { readonly USER: "user"; readonly BOT: "bot" };
export type LimitScopeCode = (typeof LimitScope)[keyof typeof LimitScope];
type LimitPeriod = typeof Period.DAY | typeof Period.MONTH;
type PerPeriod = Readonly<Record<LimitPeriod, number>>;
/** The most a limit may say, by scope, measure and period: the caps Technas keeps against abuse. */
export declare const LIMIT_CAPS: {
  readonly user: { readonly messages: PerPeriod; readonly calls: PerPeriod; readonly callMinutes: PerPeriod };
  readonly bot: { readonly calls: PerPeriod; readonly callMinutes: PerPeriod };
};
export declare const MAX_CALL_DURATION_MIN: number;
export declare const MAX_CALL_ALERTS: number;
export declare const MAX_GRANT: number;
export declare const MAX_GRANTS: number;
/**
 * A limit YOU put on each person: `new PerUser({ messages: 50, per: Period.DAY })`, `new PerUser({ calls: 3, per: Period.DAY })`,
 * `new PerUser({ callMinutes: 60, per: Period.MONTH })`. One measure per object; `per` is `Period.DAY` without it.
 * Calls: 20 a day, 200 a month at most; call minutes: 120 a day, 1,200 a month at most.
 */
export declare class PerUser {
  constructor(options: { messages: number; per?: LimitPeriod; adjustable?: boolean; setting?: string } | { calls: number; per?: LimitPeriod } | { callMinutes: number; per?: LimitPeriod });
  /** True for a limit of messages that is also a setting of the bot; `adjustable: false` fixes it in the code. */
  readonly adjustable: boolean;
  /** The name of that setting (`messages_per_day`, `messages_per_month`, or yours), or null. */
  readonly setting: string | null;
  readonly messages: number | null;
  readonly calls: number | null;
  readonly callMinutes: number | null;
  readonly per: LimitPeriod;
  readonly scope: typeof LimitScope.USER;
  toWire(): Record<string, unknown>;
}
/**
 * A limit on ALL the calls of the bot: `new PerBot({ calls: 500, per: Period.DAY })`, `new PerBot({ callMinutes: 2000, per: Period.MONTH })`.
 * Calls: 2,000 a day, 30,000 a month at most; call minutes: 6,000 a day, 100,000 a month at most.
 */
export declare class PerBot {
  constructor(options: { calls: number; per?: LimitPeriod } | { callMinutes: number; per?: LimitPeriod });
  readonly messages: null;
  readonly calls: number | null;
  readonly callMinutes: number | null;
  readonly per: LimitPeriod;
  readonly scope: typeof LimitScope.BOT;
  toWire(): Record<string, unknown>;
}
/** The longest one call lasts: `new MaxCallDuration({ minutes: 10 })`, from 1 to 30. */
export declare class MaxCallDuration {
  constructor(options: { minutes: number });
  readonly minutes: number;
}
/** The languages a `LimitMessage` may be written in: fr, en, de, es, pt, it. */
export type LimitMessageLanguage = typeof Language.FR | typeof Language.EN | typeof Language.DE | typeof Language.ES | typeof Language.PT | typeof Language.IT;
export declare const LIMIT_MESSAGE_LANGUAGES: readonly LimitMessageLanguage[];
/**
 * What a person gets past a limit: `new LimitMessage("See you {reprise}.", { times: 1 })`; `times` from 1 to 5. The
 * text is sent AS IT IS to everybody: only `{reprise}` is written in the language of the person. One text per language:
 * `LimitMessage.perLanguage(new Map([[Language.FR, "…"], [Language.EN, "…"]]), { default: "…", times: 1 })`, for
 * `message` and `callMessage` of `bot.limits` only.
 */
export declare class LimitMessage {
  constructor(text: string, o?: { times?: number });
  /**
   * One text per language of the person (profile, else the country of the number, else the bot). `default`: the text
   * of the languages not written; without it they get the sentence of Technas, translated.
   */
  static perLanguage(texts: ReadonlyMap<LimitMessageLanguage, string>, o?: { default?: string; times?: number }): LimitMessage;
  /** The text; with `perLanguage`, the default one, or null without a default. */
  readonly text: string | null;
  /** The texts by language code with `perLanguage`, else null. */
  readonly texts: Readonly<Partial<Record<LimitMessageLanguage, string>>> | null;
  readonly times: number;
  readonly isPerLanguage: boolean;
  toWire(): { texte?: string; textes?: Partial<Record<LimitMessageLanguage, string>>; fois: number };
}
export declare class MessageDeLimite extends LimitMessage {
  constructor(texte: string, o?: { fois?: number });
  /** `perLanguage` in French. */
  static parLangue(textes: ReadonlyMap<LimitMessageLanguage, string>, o?: { defaut?: string; fois?: number }): MessageDeLimite;
  readonly estParLangue: boolean;
}
/** What `bot.onLimit` receives: a message or a call went past a limit and was not served. */
export declare class LimitHit {
  /** `Channel.WHATSAPP` (a message) or `Channel.CALL` (a call refused before it was answered). */
  readonly channel: (typeof Channel)[keyof typeof Channel];
  /** `LimitScope.USER` (the limit of this person) or `LimitScope.BOT` (the limit of the whole bot). */
  readonly scope: LimitScopeCode;
  readonly period: LimitPeriod;
  /** The limit reached, under its measure; the two others are null. */
  readonly messages: number | null;
  readonly calls: number | null;
  readonly callMinutes: number | null;
  /** The limit reached, whatever its measure. */
  readonly value: number;
  /** What was counted in the period. */
  readonly count: number;
  /** When the period starts again. */
  readonly resetsAt: Date;
  /** True for the first refusal of the period. */
  readonly first: boolean;
  /** When the person may come back, at their time and in their language, ready to send; null when Technas did not say. */
  readonly reprise: string | null;
  /** What the person wrote; null for a call. */
  readonly message: Message | null;
  readonly sender: string;
  /** The call refused; null for a message. */
  readonly callId: string | null;
  readonly onCall: boolean;
  /** `reprise`, or the UTC time without it. */
  localResume(): string;
  repriseLocale(): string;
}
/** What `bot.onLimitNear` receives: a limit of calls crossed an alert of `bot.limits(..., { callAlerts: [80, 95] })`. */
export declare class LimitNear {
  /** The limit itself, also under its measure in `calls` or `callMinutes`. */
  readonly limit: number;
  /** The alert crossed, in percent. */
  readonly percent: number;
  readonly used: number;
  readonly remaining: number;
  readonly resetsAt: Date;
  readonly channel: (typeof Channel)[keyof typeof Channel];
  readonly scope: LimitScopeCode;
  readonly period: LimitPeriod;
  readonly messages: number | null;
  readonly calls: number | null;
  readonly callMinutes: number | null;
  readonly sender: string;
}
/** One period of a person's limit, as Technas counted it with the message being answered: `ctx.limits.usage(Period.DAY)`. */
export declare class Usage {
  /** This message included. */
  readonly used: number;
  readonly limit: number;
  readonly remaining: number;
  readonly resetsAt: Date;
  constructor(o: { used: number; limit: number; remaining: number; resetsAt: Date });
}
/** One thing `ctx.limits.grant(person, grant)` gives: exactly one key. */
export type LimitGrant = { messages: number } | { unlimited: boolean } | { revoke: true } | { calls: number } | { callMinutes: number }
  | { unlimitedCalls: boolean } | { revokeCalls: true };
/**
 * `ctx.limits`: lift your limits for one person, from a handler of a conversation.
 * `ctx.limits.grant(hit.sender, { calls: 2 })`, `{ callMinutes: 30 }`, `{ unlimitedCalls: true }`, `{ messages: 100 }`.
 */
export declare class Limits {
  /**
   * What the person who writes used of the limit of messages of `per` (default `Period.DAY`), this message included;
   * null when no limit of that period applies, or outside `bot.onMessage`.
   */
  usage(per?: LimitPeriod): Usage | null;
  grant(person: string | { readonly sender: string } | User, grant: LimitGrant): void;
  /** Back to the limits of messages for this person. */
  revoke(person: string | { readonly sender: string } | User): void;
  /** Back to the limits of calls for this person. */
  revokeCalls(person: string | { readonly sender: string } | User): void;
  /** What this handler asked, as Technas receives it. */
  readonly granted: ReadonlyArray<Readonly<Record<string, unknown>>>;
}
export type LimitHandler = (hit: LimitHit, ctx: Context) => Reply | string | null | undefined | void | Promise<Reply | string | null | undefined | void>;
export type LimitNearHandler = (near: LimitNear, ctx: Context) => void | Promise<void>;
/** The person who wrote: `ctx.user`. */
export declare class User {
  constructor(phone: string, country?: CountryCode | null);
  readonly phone: string;
  readonly country: CountryCode | null;
  readonly pays: CountryCode | null;
  readonly telephone: string;
  static fromEvent(event: { from?: string; country?: string | null }): User | null;
}

export declare class Context {
  /** The person who wrote: `ctx.user.phone`, `ctx.user.country`; null when nobody wrote (a web request). */
  readonly user: User | null;
  /** `ctx.user` in French. */
  readonly utilisateur: User | null;
  /**
   * The Technas SDK, already connected: `ctx.technas.pay.payments.create(...)`, `ctx.technas.llm.chat(...)`,
   * `ctx.technas.whatsapp…`, the same client as `createTechnas()` on your machine. Needs a bot built with
   * `{ sdk: true }` (else throws BotError `sdk_off`). It connects with the secret TECHNAS_SECRET of the bot,
   * which `technas deploy` stores by itself (else throws `MissingSecret`). Its calls stop when the run does,
   * and count as calls of your account: same quotas, same credits.
   */
  readonly technas: import("./index.js").Technas;
  /** The AI model of this run: the one of the bot, or the value its `Setting` has now. Null: the bot names none (`Model.FAST`). */
  readonly model: string | null;
  /** The name of the bot. */
  readonly function: string;
  /** The version in service (0 in a local run). */
  readonly version: number;
  /** The track this run serves: `Track.PRODUCTION`, or `Track.INTERNAL` / `Track.EXTERNAL` for a tester. */
  readonly track: TrackName | (string & {});
  /** When the run must be over: milliseconds since 1970, like `Date.now()`. See `remaining()`. */
  readonly deadline: number;
  /** The time zone of the conversation (IANA). */
  readonly timezone: string;
  /** The language of the bot. */
  readonly language: string;
  /**
   * The memory of this conversation: a plain object you read and change. What it holds when your handler
   * returns is kept for the next message of the same person (one day, 4,096 bytes of JSON).
   */
  state: State;
  /** The names and values `technas secrets set` stored. Read only. Prefer `secret(name)`. */
  readonly secrets: Readonly<Record<string, string>>;
  /**
   * The settings of the bot as they are set now (`technas settings set`, without deploying), defaults included:
   * `ctx.settings.images`, `ctx.settings.get("images", "noir_et_blanc")`. Read only.
   */
  readonly settings: Settings;
  /** How the texts of THIS run's replies reach the person, or null: the bot's choice. A reply's `.withBubbles(...)` wins. */
  bubbles: BubblesMode | null;
  /**
   * What the bot keeps of THIS person, from one message to the next, with no end date: `ctx.profile.niveau = "B1"`,
   * `ctx.profile.get("langue", "fr")`, `ctx.profile.clear()`. 4,096 bytes of JSON at most (`ProfileError` beyond); kept
   * only when it changed. Not for sensitive data. Empty, and never kept, when the event has no person (a web request).
   * Assigning an object replaces everything it holds.
   */
  get profile(): Profile;
  /** Lift your limits for one person: `ctx.limits.grant(message.sender, { messages: 100 })`, `{ calls: 2 }`, `{ callMinutes: 30 }`. */
  readonly limits: Limits;
  /** This person's referral link (`ctx.referral.link()`) and the milestone of this turn (`ctx.referral.reach(...)`). */
  get referral(): ReferralLink;
  /** The account that gathers the channels this person linked themselves. Declare it first: `bot.linkAccounts()`. */
  get account(): AccountLink;
  /**
   * Technas Identity for the person who wrote: `await ctx.identity.start("Kossi Agbeko")` gives the link to send,
   * `await ctx.identity.status()` says `verified`, the name read on the document and since when. Opened account by
   * account (`IdentityNotAvailable` elsewhere), paid in Technas credits at the verdict. In your tests: `bot.testIdentity`.
   */
  get identity(): PersonIdentity;
  /**
   * The documents of the bot, kept by Technas: `await ctx.db.collection("sessions").insert({…}, { ttlDays: 7 })`,
   * `.find(new Where({ student: message.sender }), { sort: new Desc("created_at") })` (see `technas/db`). Also
   * `ctx.db.cache`, `ctx.db.sql` and `ctx.db.graph`, opened account by account. In your tests: `bot.testDb`.
   */
  get db(): Database;
  /**
   * The conversation with the person of this turn, kept by Technas: `await ctx.history.add(Entry.user(message.text),
   * Entry.assistant(answer))`, `await ctx.history.read({ limit: 20 })` (see `technas/db`). A sliding window: the 50
   * last entries, 7 days after the last write. In your tests: `bot.testDb.historyOf("22890000000")`.
   */
  get history(): History;
  /** The id of the persona of this person: their pick, else the default; null when the bot declares none. */
  get persona(): string | null;
  /** Keeps a new pick in their profile; null forgets it. */
  set persona(value: string | Persona | null | undefined);
  /** Keeps the persona picked from `bot.personaQuestion(…)`: true when the choice was a persona, false otherwise. */
  choosePersona(choice: string | null | undefined): boolean;
  /** The documents of the caller read when the call was answered (`bot.preload`), or null: then read `ctx.db` as before. */
  preloaded(collection: string): Document[] | null;
  /**
   * The files the bot makes, kept by Technas: `await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 })`
   * gives the link `Reply.audio(link)` sends (see `technas/files`). Charged in AI credits. In your tests: `bot.testFiles`.
   */
  get media(): Files;
  /**
   * Public pages of share cards, or null where Technas does not offer them (elsewhere than in the answer to a written
   * message, or on an account where they are not opened): `if (ctx.preuves) ctx.preuves.publier(card, { consentement: true })`.
   */
  get preuves(): Proofs | null;
  /**
   * The credits of the person of this turn (`technas/credits`): `ctx.credits.charge("exam")`, `ctx.credits.balance`,
   * `ctx.credits.packsReply()`. Declare them first with `bot.credits(new Credits({ … }))`: it throws otherwise.
   */
  get credits(): import("./credits.mjs").CreditsView;
  /** What the person of this turn may buy here (`technas/sales`): `ctx.sales.request("exam").reply`. Declare the products first with `bot.sell([…])`. */
  get sales(): import("./sales.mjs").SalesView;
  set profile(value: Record<string, unknown>);
  /** Built by the bot for each event. You never build one. */
  constructor(raw?: { function?: string; version?: number; secrets?: Record<string, string>; deadline?: number; log?: (...values: unknown[]) => void },
    more?: { timezone?: string; language?: string; now?: number; state?: State; technas?: object | null;
      connect?: ((options: { secret: string; fetch: typeof fetch }) => object) | null; replyWindowUntil?: number | null;
      settings?: Settings | Record<string, SettingValue> | null; profile?: Record<string, unknown> | null;
      proofs?: { offers?: Array<{ token: string; url: string }>; mine?: string[] } | null });
  /** Forgets the memory of this conversation. */
  clearState(): void;
  /** The value of a secret. Throws `MissingSecret`, which names the command to run, when it is not set. */
  secret(name: string): string;
  /** Writes a line in the journal of the run: `technas logs` shows it. Never log a secret. The link of a return address is written …/***, its secret ***. */
  log(...values: unknown[]): void;
  /** Seconds left before the run is cut. Give a little less to your own network calls. */
  remaining(): number;
  /** The current moment in the time zone of the conversation: `ctx.now().hour`, `ctx.now().format()`. */
  now(): LocalTime;
  /**
   * Until when the bot may still write freely to this person (WhatsApp's 24 hours after their last message, less 15
   * minutes Technas keeps), or null once that time is over. Known in `onMessage`, `onMedia`, `onChoice`, `onDue`,
   * `onCallback` and `onStatus`; null in a tool or a call.
   */
  readonly replyWindowUntil: Date | null;
  /**
   * Asks Technas to call this bot back after `after` seconds (5 to 86,400, whole), in `bot.onDue`, with `data`
   * (4,096 bytes of JSON at most). 3 per answer. In `onMessage`, `onMedia`, `onChoice`, the turns of a call
   * (`onCallStart`, `onCallSpeech`, `onCallKeys`), `onDue` and `onCallback`, once the bot has `onDue`; a mistake throws
   * here. `key`: a short text (1 to 64 characters among A-Z a-z 0-9 _ . : -); a new reminder under the same key
   * replaces the one that waits for this person. When the code fails, Technas plays it again 2 times at most, after
   * 30 s then 2 min (`due.retry`), only when nothing left: never the same message twice; after 3 failures it is lost,
   * so write work that can be done again without harm. A chain lives 24 hours and 100 reminders at most. Nothing is
   * sent while WhatsApp's 24 hours are over or your team has the conversation, and the memory is kept. Asked during a
   * call: said by the voice if the person is still on the line (`due.onCall`), written otherwise; say "restez en
   * ligne" yourself.
   */
  later(request: { after: number; data?: unknown; key?: string }): Later;
  /**
   * Writes to `to` (the number, digits only, with the country code) from a scheduled task (`bot.onSchedule`):
   * `ctx.send(student.number, Reply.text("Le mot du jour : …"))`. Technas sends it only to a person who wrote to this
   * account less than 24 hours ago (WhatsApp forbids a free message outside them); the others receive nothing and
   * `technas logs` counts them. 50 people per run, one message each, never a hand-off. A mistake throws HERE;
   * elsewhere than in a scheduled task it throws too: return the Reply.
   */
  send(to: string, reply: Reply | string): Send;
  /**
   * A return address for a server of yours that knows how to call back: `const job = ctx.callback({ expires: 3600, data })`.
   * Give `job.url` to that server, in a body; it sends `POST job.url` with a JSON body (16 KB at most), once, and
   * nothing else, and `bot.onCallback` receives it. Keep `job.url` like a secret: whoever knows it can hand in a result,
   * once, until it expires, and only to the code of this bot. `signed: true` also gives `job.secret`: the server adds
   * `X-Technas-Signature` (`callbackSignature`). `expires`: 30 to 86,400 whole seconds (3600 when left out); `data`:
   * 4,096 bytes of JSON at most; `key` as for `ctx.later`; 2 per answer. In `onMessage`, `onMedia`, `onChoice`, the
   * turns of a call, `onDue` and `onCallback`, once the bot has `onCallback`; a mistake throws here. Asked during a
   * call: said by the voice if the person is still on the line (`result.onCall`).
   */
  callback(request?: { expires?: number; data?: unknown; key?: string; signed?: boolean }): Callback;
  /**
   * Cancels what waits for this person: the reminders and return addresses asked under these keys; with no key, all
   * of them. This bot only; 20 keys per answer. The cancellation comes first: a `ctx.later` of the same answer is kept.
   * Works where `ctx.later` works.
   */
  cancel(...keys: string[]): void;
  /**
   * True when Technas can REPLACE a message the bot already posted in this conversation (`ctx.update`): on Technas
   * Chat. False on WhatsApp, Telegram, Instagram, Messenger, on an older Technas, and wherever nobody wrote.
   */
  readonly canUpdate: boolean;
  /**
   * Replaces a message the bot posted earlier and kept with `reply.keep(handle)`: a counter, a question that freezes,
   * a ranking that moves. `reply`: ONE text or ONE question with its buttons, or a string. 5 messages per answer; a
   * handler that calls it may return nothing. In a handler that answers a person: `onMessage`, `onChoice`, `onMedia`,
   * `onDue`, `onCallback`, `onLimit`.
   *
   *   if (ctx.canUpdate) ctx.update(QUESTION, Reply.text("Question 3 : 6 sur 8 ont répondu."));
   *
   * Where `ctx.canUpdate` is false no message can be replaced: in service nothing is sent and the turn goes on (the
   * journal says `modification_impossible`); played on this machine (`bot.testMessage`, `bot.testDue`…), it throws a `BotError` (`invalid_update`)
   * whose sentence says what to write.
   */
  update(handle: Handle, reply: Reply | string): void;
}

// ---- What your code returns ----------------------------------------------------------------------

/** The button of a link (20 characters at most) and its https address. */
export interface LinkOptions {
  button: string;
  url: string | StoredFile;
}

/** A link sent as a button. */
export declare class Link {
  readonly text: string;
  readonly button: string;
  readonly url: string;
  /** Throws `ReplyError` when the text is empty, the button longer than 20 characters or the url not https. */
  constructor(text: string, options: LinkOptions);
  toWire(): { texte: string; bouton: string; url: string };
}

/** One button under a question: its id (what your code receives) and its title (what the person reads). */
export declare class Choice {
  readonly id: string;
  readonly title: string;
  /** The grey line under the title in a list, or null. */
  readonly description: string | null;
  /**
   * @param id 1 to 40 lowercase letters, digits or underscores  @param title 20 characters at most
   * @param description a grey line under the title, 72 characters at most. Only a list shows it: with a description
   *   on any choice, the choices are sent as a list, even 3 or fewer.
   */
  constructor(id: string, title: string, description?: string | null);
  toWire(): { id: string; titre: string; description?: string };
}

/** What a file sent may carry. `caption`: the text under it, 1,000 characters at most. */
export interface CaptionOptions {
  caption?: string;
}
/** `name`: the file name the person sees ("facture.pdf"), 200 characters at most. */
export interface DocumentOptions extends CaptionOptions {
  name?: string;
}

// ── Technas Identity (ctx.identity; t.identity gives the same objects) ─────────────────────────────────────

/** The longest name `start` takes: 200 characters. */
export declare const MAX_DECLARED_NAME: number;

/**
 * Where a verification stands: `status.state === IdentityState.VERIFIED`. `TO_REVIEW`: a person of your team decides
 * in the Console. `REJECTED`: another name was on the document. `WITHDRAWN`: erased on request.
 */
export declare const IdentityState: {
  readonly OPEN: "ouverte";
  readonly IN_PROGRESS: "en_cours";
  readonly VERIFIED: "verifiee";
  readonly TO_REVIEW: "a_revoir";
  readonly REJECTED: "refusee";
  readonly EXPIRED: "expiree";
  readonly CANCELED: "annulee";
  readonly WITHDRAWN: "retiree";
};
export type IdentityStateValue = (typeof IdentityState)[keyof typeof IdentityState];

/** Something Technas refused or could not do about an identity. `code` is stable. */
export declare class IdentityError extends BotError {
  static readonly code: IdentityErrorCode;
  constructor(message: string, code?: IdentityErrorCode | null);
}
/** `ctx.identity` is not offered here: outside a turn of a hosted bot, or not opened for this account. */
export declare class IdentityNotAvailable extends IdentityError {}
/** Technas could not answer for now: try again. Nothing was charged. */
export declare class IdentityUnavailable extends IdentityError {}
/** The account has too few Technas credits for a verification: nothing was opened. */
export declare class NoCreditsForIdentity extends IdentityError {}

/** The document Technas read. */
export declare class IdentityDocument {
  constructor(type?: string | null, country?: string | null);
  /** `passport`, `id_card` or `driving_license`. */
  readonly type: string | null;
  /** The issuing country, two letters (`TG`). */
  readonly country: string | null;
}

/** Is the name verified, and when it is: `name` (as written on the document), `since`, `document`. */
export declare class IdentityStatus {
  protected constructor();
  readonly verified: boolean;
  /** Null: nothing was ever asked for this person. */
  readonly state: IdentityStateValue | null;
  readonly verificationId: string | null;
  /** The name READ on the document (not the one declared). Only when `verified`. */
  readonly name: string | null;
  readonly since: Date | null;
  readonly document: IdentityDocument | null;
  readonly assurance: string | null;
  /** A verification is under way: do not start another one. */
  readonly pending: boolean;
  /** What Technas answers, as an object. */
  static parse(raw: unknown): IdentityStatus;
}

/** What `start` gives: the status, plus the link to send when there is one. */
export declare class IdentityVerification extends IdentityStatus {
  /** The Technas link to send to the person; null when already verified or being reviewed. Not enumerable (kept out of logs). */
  readonly url: string | null;
  readonly expiresAt: Date | null;
  static parse(raw: unknown): IdentityVerification;
}

export interface PersonIdentityStartOptions {
  /** The issuing country, two letters, when you know it. */
  country?: string | CountryCode;
  /** Where to send the person afterwards, https:// only. */
  returnUrl?: string;
}

/** `ctx.identity`: the identity of the person who wrote. In your tests: `bot.testIdentity`. */
export declare class PersonIdentity {
  protected constructor();
  /** Opens the verification of this person (or gives the one under way, or the verified one). Send `.url` when there is one. */
  start(declaredName: string, options?: PersonIdentityStartOptions): Promise<IdentityVerification>;
  /** Is this person's name verified, and since when. */
  status(): Promise<IdentityStatus>;
}

/** The same `ctx.identity`, in memory, for your tests: same refusals, no network, no credits. */
export declare class MemoryIdentity extends PersonIdentity {
  static readonly LINK: string;
  constructor();
  /** The names declared with `start`, in order. */
  readonly started: string[];
  /** True: every call throws `IdentityNotAvailable`, as on an account Technas has not opened. */
  closed: boolean;
  verify(name: string, since?: Date): void;
  review(): void;
  reject(): void;
  withdraw(): void;
  clear(): void;
}

// ── The level report (Reply.report) ─────────────────────────────────────────────────────────────────────────

/** The styles Technas draws a report or a share card in; the last eight are premium. */
export declare const CARD_STYLES: readonly string[];
/** The premium styles: the last eight of CARD_STYLES. */
export declare const CARD_PREMIUM_STYLES: readonly string[];
/** The formats of a share card: "vertical" (1080 x 1920, a WhatsApp status), "carre" (1080 x 1080). */
export declare const CARD_FORMATS: readonly ("vertical" | "carre")[];
/** What a share card is about: its title. */
export declare const CARD_FAMILIES: readonly CardFamily[];
/** Every model of a share card: a style, then a format ("kente-vertical"). */
export declare function cardModels(): readonly string[];
/** The languages of the words Technas adds (`uiLanguage`): fr, en, es, de, pt, it. Null: French. */
export declare const CARD_UI_LANGUAGES: readonly ("fr" | "en" | "es" | "de" | "pt" | "it")[];
export declare const MAX_REPORT_QUESTIONS: number;
export declare const MAX_REPORT_SKILL: number;
export declare const MAX_REPORT_FILE_NAME: number;

/** How a test was taken: in writing, during a voice call, or listening questions (audios sent, answers written). */
export declare const TestMode: {
  readonly WRITTEN: "ecrit";
  readonly CALL: "appel";
  readonly LISTENING: "oreille";
  /** The same as `WRITTEN`, the name of before 0.59.0. */
  readonly Written: "ecrit";
  /** The same as `CALL`, the name of before 0.59.0. */
  readonly Call: "appel";
  /** The same as `LISTENING`, the name of before 0.59.0. */
  readonly Listening: "oreille";
};
export type TestModeValue = (typeof TestMode)[keyof typeof TestMode];
export declare const MAX_RUN_QUESTIONS: number;
export declare const MAX_RUN_SKILLS: number;
export declare const MAX_RUN_SKILL: number;

/** The score of one skill in a test run: `new SkillScore("Écoute", 7, 10)` (7 right out of 10 asked). */
export declare class SkillScore {
  /** `name` 40 characters, `correct` 0 to `asked`, `asked` 1 or more. */
  constructor(name: string, correct: number, asked: number);
  readonly name: string;
  readonly correct: number;
  readonly asked: number;
  toWire(): [string, number, number];
}

export interface TestRunFields {
  mode: TestModeValue;
  /** 1 to 200. */
  questions: number;
  /** The total time in seconds, rounded to the whole second (to the even one on a half); null: not measured. Counted from
   * reading when read receipts are on, from sending otherwise. */
  totalSeconds?: number | null;
  /** 8 at most. */
  skills?: SkillScore[];
  /** True/false: the person's WhatsApp read receipts were on/off; null: not known. */
  readReceipts?: boolean | null;
}

/** How the test went, shown on the page that confirms a report: mode, questions, total time, score per skill, read
 * receipts. Never a question, an option or an answer. */
export declare class TestRun {
  constructor(fields: TestRunFields);
  readonly mode: TestModeValue;
  readonly questions: number;
  readonly totalSeconds: number | null;
  readonly skills: readonly SkillScore[];
  readonly readReceipts: boolean | null;
  toWire(): WireTestRun;
}

/** A test run as Technas receives it (`deroule`). */
export type WireTestRun = {
  mode: "ecrit" | "appel" | "oreille"; questions: number; temps_total_s: number | null;
  competences: Array<[string, number, number]>; lecture: boolean | null;
};

/** One line of a report: number, skill measured, right or wrong, seconds. Never the question, options, answer or correction. */
export declare class ReportQuestion {
  /** `number` 1 to 999, `skill` 40 characters, `seconds` 0 to 86,400 or null (not measured). */
  constructor(number: number, skill: string, correct: boolean, seconds?: number | null, options?: { topic?: string | null });
  readonly number: number;
  readonly skill: string;
  readonly correct: boolean;
  readonly seconds: number | null;
  /** The topic shown in its own column (« Logement »), 40 characters; null: none. */
  readonly topic: string | null;
  toWire(): [number, string, boolean, number | null] | [number, string, boolean, number | null, string];
}

export interface ReportFields {
  /** The name the person confirmed, 120 characters. */
  name: string;
  /** The level, e.g. "B1", 24 characters. */
  big: string;
  /** e.g. "Anglais", 30 characters. */
  language: string;
  /** 1 to 200 lines. */
  questions: ReportQuestion[];
  overline?: string | null;
  detail?: string | null;
  /** 3 pairs at most, e.g. [["Score", "14/20"]]. */
  figures?: Array<[string, string]>;
  /** The date written on the report: a Date (its calendar day) or "YYYY-MM-DD". */
  on?: Date | string | null;
  /** Null: the sum of the measured times. */
  totalSeconds?: number | null;
  /** True (default): « niveau estimé »; false: « résultat d'entraînement ». */
  estimate?: boolean;
  note?: string | null;
  caption?: string | null;
  /** The name the person sees, ends with .pdf ("niveau-anglais.pdf"); null: chosen by Technas. */
  fileName?: string | null;
  /** One of CARD_UI_LANGUAGES; null: French. */
  uiLanguage?: "fr" | "en" | "es" | "de" | "pt" | "it" | null;
  /** True (default): a QR code to the public page that confirms the report. */
  verifiable?: boolean;
  /** How the test went, shown on the page that confirms the report; null: nothing said. */
  run?: TestRun | null;
}

/** A level report: a PDF Technas draws and sends as a document. Built by `Reply.report(...)`. */
export declare class Report {
  constructor(style: string, fields: ReportFields);
  readonly style: string;
  readonly name: string;
  readonly big: string;
  readonly language: string;
  readonly questions: readonly ReportQuestion[];
  readonly overline: string | null;
  readonly detail: string | null;
  readonly figures: readonly (readonly [string, string])[];
  /** "YYYY-MM-DD", or null. */
  readonly on: string | null;
  readonly totalSeconds: number | null;
  readonly estimate: boolean;
  readonly note: string | null;
  readonly caption: string | null;
  readonly fileName: string | null;
  readonly uiLanguage: string | null;
  readonly verifiable: boolean;
  readonly run: TestRun | null;
  /** The total time written on page 1, in seconds. */
  readonly total: number;
  toWire(): WireReport;
}

/** A report as Technas receives it. */
export type WireReport = {
  type: "rapport"; style: string; nom: string; grand: string; langue: string; questions: Array<[number, string, boolean, number | null]>;
  temps_total_s: number; estime: boolean; verifiable: boolean; surtitre?: string; detail?: string; note?: string; legende?: string;
  fichier?: string; langue_interface?: string; chiffres?: Array<[string, string]>; date?: string; deroule?: WireTestRun;
};

export type CardFamily = "niveau" | "serie" | "progression" | "examen" | "theme" | "resultat";

export interface CardFields {
  family: CardFamily;
  /** The name written on the card, as the person gave it, 120 characters. */
  name: string;
  /** The big text: "B2", "30", "A2 → B1", 24 characters. */
  big: string;
  /** e.g. "Anglais", 30 characters. */
  language: string;
  /** One line under the big text, 60 characters. */
  detail?: string | null;
  /** 3 pairs at most, e.g. [["Écoute", "78 %"]]. */
  figures?: ReadonlyArray<readonly [string, string]>;
  /** The date written on the card: a Date (its calendar day) or "YYYY-MM-DD"; null: the day it is drawn. */
  on?: Date | string | null;
  /** The sentence under the image, 1,000 characters. */
  caption?: string | null;
  /** family "resultat" only: the title above the big text, 30 characters; null: « RÉSULTAT ». */
  overline?: string | null;
  /** family "resultat" only: the foot, 40 characters. Null: « niveau estimé »; "": the date alone. */
  footer?: string | null;
  /** family "resultat" only: one short line, 60 characters. */
  note?: string | null;
  /** True: a QR code to a public page that confirms the card, and the verified name and its seal only when Technas Identity verified this person. False by default. */
  verifiable?: boolean;
  /** One of CARD_UI_LANGUAGES; null: French. */
  uiLanguage?: "fr" | "en" | "es" | "de" | "pt" | "it" | null;
  /** How the test went, shown on the page that confirms the card. */
  run?: TestRun | null;
}

/** A share card: an image Technas draws and sends. Built by `Reply.card(...)`. Opened account by account. */
export declare class Card {
  constructor(model: string, fields: CardFields);
  readonly model: string;
  readonly family: CardFamily;
  readonly name: string;
  readonly big: string;
  readonly language: string;
  readonly detail: string | null;
  readonly figures: readonly (readonly [string, string])[];
  /** "YYYY-MM-DD", or null. */
  readonly on: string | null;
  readonly caption: string | null;
  readonly overline: string | null;
  readonly footer: string | null;
  readonly note: string | null;
  readonly verifiable: boolean;
  readonly uiLanguage: string | null;
  readonly run: TestRun | null;
  toWire(): WireCard;
}

/** A share card as Technas receives it. */
export type WireCard = {
  type: "carte"; modele: string; famille: CardFamily; nom: string; grand: string; langue: string; detail?: string;
  chiffres?: Array<[string, string]>; date?: string; legende?: string; surtitre?: string; mention?: string; note?: string;
  verifiable?: true; langue_interface?: string; deroule?: WireTestRun;
};

/** One file a reply sends: what `reply.attachments` lists. */
export declare class Attachment {
  private constructor();
  readonly kind: AttachmentKind;
  readonly url: string;
  readonly caption: string | null;
  readonly name: string | null;
}

export type MediaAction = { readonly kind: AttachmentKind; readonly url: string; readonly caption: string | null; readonly name: string | null };
/** A file as Technas receives it. `legende`: not for an audio nor a sticker. `nom`: for a document. */
export type WireMedia = { type: "media"; genre: AttachmentKind; url: string; legende?: string; nom?: string };

/** One part of a reply. `audience`: who reads it in a group, `Audience.GROUP` unless `reply.privately()` took it. */
export type ReplyAction = (
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly button: string; readonly url: string }
  | MediaAction
  | { readonly kind: "handoff"; readonly text: string }
  | { readonly kind: "choices"; readonly text: string; readonly choices: readonly Choice[]; readonly silent: boolean }
  | { readonly kind: "report"; readonly report: Report }
  | { readonly kind: "card"; readonly card: Card }
) & { readonly audience: AudienceName };

/**
 * One action as Technas receives it. In a turn of a group only: `audience: "prive"` (`reply.privately()`),
 * `silencieux` on a question (`{ silent: true }`), and the action that closes or opens the group.
 */
export type WireAction =
  | ((
    | { type: "texte"; texte: string }
    | { type: "lien"; texte: string; bouton: string; url: string }
    | WireMedia
    | { type: "humain"; texte: string }
    | { type: "choix"; texte: string; options: Array<{ id: string; titre: string; description?: string }>; libre?: true; bouton?: string; silencieux?: true }
    | WireReport
    | WireCard
  ) & { audience?: "prive" })
  | { type: "groupe"; ecriture: "fermee" | "ouverte" };

/** Choices as `{ id: "Title" }`, or as `Choice` objects. */
export type Choices = Choice | Readonly<Record<string, string>>;
/**
 * Given once among the choices: `{ freeText: true }` says the answer to this question is WRITTEN (a conversation, a
 * dictation), so a text is never read as a typed pick of a button.
 */
export interface ChoicesOptions {
  freeText?: boolean;
  /**
   * In a group of Technas Chat: a tap on a button goes to the bot and writes NOTHING in the group (an exam answered in
   * silence). Outside a group the buttons are ordinary ones. Never with `freeText`.
   */
  silent?: boolean;
  /** What the button that opens the list says, 20 characters at most. Without it: « Choisir », in the language of the bot. */
  listButton?: string;
}

/**
 * What the bot answers: 1 to 5 actions. Start with `Reply.text(...)`, `Reply.image(...)`, `Reply.handoff(...)` or
 * `Reply.choices(...)`, then chain. Each call returns a NEW reply and checks the limits at once
 * (throws `ReplyError`).
 */
export declare class Reply {
  private constructor();
  /**
   * Closes the group this turn was written in: only the bot writes in it, until a reply opens it again. Then chain what
   * the group reads: `Reply.closeGroup().text("L'examen commence.")`. See the instance method.
   */
  static closeGroup(): Reply;
  /** Opens the group again: everybody writes. Then chain: `Reply.openGroup().text("C'est fini, bravo !")`. */
  static openGroup(): Reply;
  /**
   * Says nothing, on purpose: nothing is sent, not even the `fallback`, and in a private conversation the message is
   * not counted in your envelope (the compute of the run is). A handler that returns nothing by mistake is still an
   * error. Nothing can be chained after it. Not for `bot.beforeReply`, nor on a call (`Say.silence()`).
   */
  static silence(): Reply;
  /** One text, 3,500 characters at most. */
  static text(text: string): Reply;
  /** A text and a link. */
  static link(text: string, options: LinkOptions): Reply;
  static link(link: Link): Reply;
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
  static handoff(text: string): Reply;
  /** A question (1,000 characters at most) and 1 to 10 choices: up to 3 buttons, then a WhatsApp list. Ends the reply. */
  static choices(text: string, ...choices: (Choices | ChoicesOptions)[]): Reply;
  /** An image, by its https address. `caption`: the text under it. 3 files at most per reply. */
  static image(url: string | StoredFile, options?: CaptionOptions): Reply;
  /** A document (a PDF, any file), by its https address. `name`: the file name the person sees. */
  static document(url: string | StoredFile, options?: DocumentOptions): Reply;
  /** A sound, by its https address. It has no caption. */
  static audio(url: string | StoredFile): Reply;
  /** A video, by its https address. */
  static video(url: string | StoredFile, options?: CaptionOptions): Reply;
  /** A sticker, by its https address: a WebP of 512 × 512, 100 KB at most, 500 KB when it moves. No caption. */
  static sticker(url: string | StoredFile): Reply;
  /** A level report, as a PDF Technas draws. Counts as a file (3 at most per reply). See the instance method. */
  static report(style: string, fields: ReportFields): Reply;
  static report(report: Report): Reply;
  /** A share card Technas draws. Counts as a file (3 at most per reply). See the instance method. */
  static card(model: string, fields: CardFields): Reply;
  static card(card: Card): Reply;
  /**
   * A reply shown as the answer to one message in particular: its first message quotes that one.
   * Give the message itself, or an id (`message.id`, `message.replyTo.id`). Then chain: `Reply.quote(message).text("Reçu.")`.
   */
  static quote(message: Message | Quoted | string): Reply;
  /** What a handler may return, as a Reply: a Reply, or a string. */
  static from(value: unknown, where?: string): Reply;

  /**
   * Adds a text, 3,500 characters at most. The texts of a reply reach the person in ONE message, a blank line between
   * them; with `.withBubbles(Bubbles.PER_TEXT)`, one message per text, each one billed.
   */
  text(text: string): Reply;
  /** Adds a link, sent as a button. 2 links at most per reply. */
  link(text: string, options: LinkOptions): Reply;
  link(link: Link): Reply;
  /** Adds an image, by its https address. 3 files at most per reply, each one a separate message. */
  image(url: string | StoredFile, options?: CaptionOptions): Reply;
  /** Adds a document, by its https address. */
  document(url: string | StoredFile, options?: DocumentOptions): Reply;
  /** Adds a sound, by its https address. It has no caption. */
  audio(url: string | StoredFile): Reply;
  /** Adds a video, by its https address. */
  video(url: string | StoredFile, options?: CaptionOptions): Reply;
  /** Adds a sticker, by its https address: a WebP of 512 × 512, 100 KB at most, 500 KB when it moves. No caption. */
  sticker(url: string | StoredFile): Reply;
  /**
   * Adds a level report as a PDF Technas draws: page 1 the result and the total time, then one line per question
   * (number, skill, right or wrong, time), then the signature, the identity line and a QR code to the page that
   * confirms it (`verifiable`). The name read on the document and « Identité vérifiée » appear only when Technas
   * Identity verified this person. Counts as a file (3 at most per reply). Never a question, option, answer or correction.
   */
  report(style: string, fields: ReportFields): Reply;
  report(report: Report): Reply;
  /**
   * Adds a share card Technas draws once your code answered: `.card("kente-vertical", { family: "niveau", name, big: "B2",
   * language: "Anglais" })`. `overline`, `footer` and `note` go with family "resultat" only. Never « certifié ». Counts as a
   * file (3 at most per reply). Opened account by account: elsewhere it is not sent, and your journal says so. Not after a call.
   */
  card(model: string, fields: CardFields): Reply;
  card(card: Card): Reply;
  /** The first message of the reply quotes this message. Once per reply. A message without an id quotes nothing. */
  quote(message: Message | Quoted | string): Reply;
  /**
   * Follows the LAST message of this reply: WhatsApp's statuses reach `bot.onStatus` with `status.key === key`. `key`: 1 to
   * 64 characters among A-Z a-z 0-9 _ . : -. Once per reply; the bot needs `bot.onStatus`, or the answer throws.
   * `READ` may never come: never wait for it.
   */
  track(key: string): Reply;
  /** This reply only: `Bubbles.SEPARATE`, `Bubbles.JOINED` or `Bubbles.PER_TEXT` (one bubble per text, each one billed). Wins over `ctx.bubbles` and `new Bot(name, { bubbles })`. */
  withBubbles(bubbles: BubblesMode): Reply;
  /** `Bubbles.SEPARATE`, `Bubbles.JOINED`, `Bubbles.PER_TEXT`, or null: the run's or the bot's choice. */
  readonly bubbles: BubblesMode | null;
  /**
   * In a group, sends this reply to the person who just wrote, in their PRIVATE conversation with the bot, and to
   * nobody else: a certificate, a result, a mark.
   *
   *   return message.group === null ? certificate : certificate.privately({ notice: "Awa, je te l'ai envoyée en privé." });
   *
   * `notice`: the sentence left in the group (200 characters at most); without it Technas writes a short one, never a
   * silent private message. The code never says WHO receives it: Technas knows who wrote. A person who never wrote to
   * the bot in private gets a « Recevoir en privé » button in the group (`message.group.canReachPrivately`).
   *
   * Everything the reply holds WHEN `.privately()` is called goes in private; what is chained after it goes to the
   * group: `Reply.text("Tes erreurs : …").privately().text("Le podium : …")`. Call it last to send the whole reply in
   * private. Once per reply; a hand-off is never private. Outside a group it changes nothing: the same code answers a
   * private conversation, WhatsApp or Telegram. Try it: `turn.reply.private` and `turn.reply.group`.
   */
  privately(options?: { notice?: string }): Reply;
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
   */
  onlyToSender(options?: { notice?: string }): Reply;
  /**
   * Closes the group this turn was written in: only the bot writes in it, until a reply opens it again. Technas does
   * it only in a turn of a group whose author is an admin (`message.group.senderIsAdmin`), and opens the group again
   * by itself if the bot fails; anywhere else it is ignored, without an error. Technas closes the group BEFORE what
   * the reply posts, and opens it AFTER; this counts as one of its 5 actions, and a reply may do only that. Once per reply.
   */
  closeGroup(): Reply;
  /** Opens the group again: everybody writes. Same rules as `.closeGroup()`. */
  openGroup(): Reply;
  /**
   * Keeps a handle on the FIRST message of this reply, to replace it later with `ctx.update(handle, reply)`. Where a
   * message cannot be replaced (`ctx.canUpdate` is false) nothing is kept and the reply leaves as written. Once per reply.
   */
  keep(handle: Handle): Reply;
  /** Hands the conversation to a person of your team, with this sentence. Ends the reply. See `Reply.handoff`. */
  handoff(text: string): Reply;
  /**
   * Asks a question with 1 to 10 choices (up to 3 buttons, then a WhatsApp list). Ends the reply: nothing can follow. The person's pick reaches
   * `bot.onChoice(id, …)`, or `message.choice` in `onMessage`.
   */
  choices(text: string, ...choices: (Choices | ChoicesOptions)[]): Reply;

  /** The actions, in order. */
  readonly actions: readonly ReplyAction[];
  /** The texts the person reads, in order (captions included). */
  readonly texts: string[];
  /** The links of the reply. */
  readonly links: Link[];
  /** The files the reply sends, in order. */
  readonly attachments: Attachment[];
  /** The PDF reports Technas draws and sends, in order (`Reply.report`). */
  readonly reports: Report[];
  /** The share cards Technas draws and sends, in order (`Reply.card`). */
  readonly cards: Card[];
  /** The payment this reply asks (`ctx.sales.request(…).reply`), or null. */
  readonly payment: PaymentAsked | null;
  /** The id of the message the reply quotes, or null. */
  readonly quoted: string | null;
  /** The key given to `.track(key)`, or null: not tracked. */
  readonly tracked: string | null;
  /** True when the question that ends the reply was asked with `{ freeText: true }`. */
  readonly freeText: boolean;
  /** True when the question that ends the reply was asked with `{ silent: true }`. */
  readonly silent: boolean;
  /** What `.privately()` sends to the person who wrote, in private: a Reply of those parts only (empty when there is none). */
  readonly private: Reply;
  /** What `.onlyToSender()` shows in the group to the person who wrote only: a Reply of those parts (empty when there is none). */
  readonly toSender: Reply;
  /** What the group reads: a Reply of the parts that everyone receives (empty when there is none). */
  readonly group: Reply;
  /** Who reads each part, in order: `Audience.GROUP`, `Audience.PRIVATE` or `Audience.SENDER`, one per action. */
  readonly audiences: readonly AudienceName[];
  /** The sentence `.privately({ notice })` leaves in the group, or null: Technas writes its own. */
  readonly notice: string | null;
  /** True when the reply closes the group (`.closeGroup()`). */
  readonly closesGroup: boolean;
  /** True when the reply opens the group again (`.openGroup()`). */
  readonly opensGroup: boolean;
  /** The handle `.keep(handle)` put on the first message of this reply, or null. */
  readonly kept: Handle | null;
  /** The choices offered, or an empty list. */
  readonly options: readonly Choice[];
  /** True for `Reply.silence()`. */
  readonly saysNothing: boolean;
  /** True when the reply hands the conversation to a person. */
  readonly handsOff: boolean;
  /**
   * The reply as Technas receives it outside a group. You never need to call it. What only a group reads (`.privately`,
   * `.closeGroup`, `{ silent: true }`) and the handle of `.keep` are written by the turn that can carry them: read
   * `turn.wire` after `bot.testMessage(…, { group })`.
   */
  toWire(): { actions: WireAction[]; citer?: string; suivre?: string; silence?: true };
}

// ---- Voice calls ---------------------------------------------------------------------------------

export type SayAction =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly button: string; readonly url: string }
  | MediaAction;

/** A call turn as Technas receives it. */
export interface SayWire {
  dire: string;
  /** `Say.silence()`: `dire` is then "". */
  silence?: true;
  /** `.withoutVoiceLine()`, in call.start. */
  sans_ligne?: true;
  /** `.withoutSounds()`, in call.start. */
  sans_sons?: true;
  /** `.listenTo(participant)`: the id of the person; `.listenToNobody()`: "". */
  ecouter?: string;
  /** `Say.silence({ wait })`. */
  attente_s?: number;
  fin?: "raccrocher" | "humain";
  actions?: Array<Extract<WireAction, { type: "texte" | "lien" | "media" }>>;
}

/**
 * What the voice says in one turn of a call: `new Say("Votre commande part demain.")` or `Say.text("...")`.
 * Chain `.text(...)`, `.link(...)` and `.image(...)` to send written messages to the caller during the call (3 at most,
 * 2 links at most), `.hangup()` or `.handoff()` to end it. Each call returns a NEW Say and checks the
 * limits at once (throws `ReplyError`). The voice is a model that says what you return: it may rephrase a word.
 */
export interface MenuPhrasesGiven {
  /** How one choice is read: "Pour {label}, faites le {key}." */
  option?: string | null;
  /** Said at once when a choice is made: "Choix {key} : {label}." */
  announce?: string | null;
  /** Said when your code is still working after the announcement. */
  wait?: string | null;
  /** Said before the menu is read again, on a key or a word that is no choice. */
  unknown?: string | null;
  /** How the key that reads the menu again is read: "Pour réécouter, faites le {key}." */
  repeat?: string | null;
  /** Said before the call ends, when nobody answers or after too many readings. */
  goodbye?: string | null;
  /** What the menu before is called, on a call and on a button (`MenuTree`). */
  back?: string | null;
  backTitle?: string | null;
  /** How one choice is read with `Menu({ sayLabels: true })`: "Dites « {label} », ou faites le {key}." */
  sayOption?: string | null;
}

/** The sentences the voice says around a `Menu`. One left out keeps the ready one (French, English, German, Spanish). */
export declare class MenuPhrases {
  constructor(given?: MenuPhrasesGiven);
  readonly option: string | null;
  readonly announce: string | null;
  readonly wait: string | null;
  readonly unknown: string | null;
  readonly repeat: string | null;
  readonly goodbye: string | null;
  readonly back: string | null;
  readonly backTitle: string | null;
  readonly sayOption: string | null;
}

/** One choice of a `Menu`: a key (0-9 or *), what it is called, and the words the caller may say for it. */
export declare class MenuChoice {
  constructor(key: string | number, label: string, options?: { words?: readonly string[] });
  readonly key: string;
  readonly label: string;
  readonly words: readonly string[];
  heard(): string[];
}

export interface MenuOptions {
  /** The key that reads the menu again. */
  repeat?: string | null;
  language?: string;
  phrases?: MenuPhrases | null;
  /** false: keys only. Default: true, the caller may SAY the choice. */
  voice?: boolean;
  /** The menu recorded once, played as it is instead of read by the voice. */
  audio?: string | null;
  /** true: a short word that is no choice is heard a second time, in the language of the menu. */
  secondListen?: boolean;
  /** true: the menu invites the caller to SAY the name of a choice; keys and numbers are accepted as before. Default: false. */
  sayLabels?: boolean;
  /** Seconds without an answer, from the end of the last reading (3 to 120): then `default`, or `goodbye` and the end of the call. */
  silence?: number | null;
  /** The key of the choice made when nobody answers: `entry.silent` is then true. */
  default?: string | null;
  goodbye?: string | null;
  /** The menu is read this many times at most (1 to 10), then `goodbye`. */
  maxReadings?: number | null;
}

/** The menu of a call: choices picked with one key, or said. With sub-menus and for writing too: `MenuTree` in `technas/menus`. */
export declare class Menu {
  constructor(intro: string, choices: readonly MenuChoice[], options?: MenuOptions);
  readonly intro: string;
  readonly choices: readonly MenuChoice[];
  readonly repeat: string | null;
  readonly language: string;
  readonly phrases: MenuPhrases;
  readonly voice: boolean;
  readonly audio: string | null;
  readonly secondListen: boolean;
  readonly sayLabels: boolean;
  readonly silence: number | null;
  readonly default: string | null;
  readonly goodbye: string | null;
  readonly maxReadings: number | null;
  /** The menu as the voice reads it. */
  readonly sentence: string;
  /** What the voice says at once when this choice is made. */
  announcement(choice: MenuChoice): string;
  /** The Say that reads this menu, after an optional sentence. Return it from a call handler. */
  say(before?: string): Say;
  /** The choice made in `bot.onCallKeys`, pressed or said, or null when the entry is not one key of this menu. */
  choice(entry: CallKeys | string): MenuChoice | null;
  toWire(): Record<string, unknown>;
}

export declare class Say {
  /** @param text what the voice says, 1 to 600 characters (3 to 400 for the greeting of `onCallStart`) */
  constructor(text: string);
  /** The same as `new Say(text)`. */
  /**
   * Plays an audio file AS IT IS in the call, without the voice model: no AI is spent for it.
   * `https://` only, mp3, wav, flac or ogg, 180 s at most (cut beyond), 10 MB (not played beyond), 3 per Say.
   * `after`: a short sentence the voice says once the file has played.
   */
  static play(url: string | StoredFile, after?: string): Say;
  /** After the sentence, plays an audio file as it is, without the voice model (see `Say.play`). */
  play(url: string | StoredFile, after?: string): Say;
  /**
   * Shows an image in the video of the call, in place of the face of the assistant; `null` takes it away. The image
   * stays until another `.show(url)`, `.show(null)`, the end of its `seconds` (1 to 600) or the end of the call.
   * `url`: a public `https://` address (JPEG, PNG, WebP or GIF; what `ctx.media.put` returns works). Ignored, without
   * an error, where `canShow` is false. On every answer of a call but `bot.onCallEnd`. Needs `bot.callShow()`.
   * In place of an address, a screen Technas draws (`technas/canvas`): a `Canvas`, or a template, `ExamQuestion` and
   * `ExamPanel`: `new Say("Question 3.").show(new ExamQuestion({ … }))`. Its clocks and bars move by themselves.
   */
  show(url: string | StoredFile | Show | Canvas | ExamQuestion | ExamPanel | null, options?: { seconds?: number | null }): Say;
  /** Only the image or the canvas: nothing is said this turn (the same as `Say.silence().show(url)`). */
  static show(url: string | StoredFile | Show | Canvas | ExamQuestion | ExamPanel | null, options?: { seconds?: number | null }): Say;
  /** null (the image of the call does not change), a `Show` after `.show(…)` (its `url`, or its `canvas`), or false after `.show(null)`. */
  readonly shown: Show | false | null;
  /** The files played as they are, in order. */
  readonly plays: ReadonlyArray<{ readonly url: string; readonly after: string | null }>;
  static text(text: string): Say;
  /** What a call handler may return, as a Say: a Say, or a string. */
  static from(value: unknown, where?: string): Say;
  /**
   * Says nothing this turn: the caller goes on, no AI is spent. Written messages may follow it, not `.play`, `.hangup`,
   * `.handoff` nor `.live`. `wait` (1 to 900 whole seconds): in a call `.withoutVoiceLine()`, how long the call waits for an
   * answer WRITTEN on WhatsApp before the usual silence rule. Not in `bot.onCallStart`.
   */
  static silence(options?: { wait?: number | null }): Say;
  /**
   * In `bot.onCallStart` only: this whole call runs without the voice model. Your sentences are read by speech synthesis, word
   * for word; what the caller says reaches `bot.onCallSpeech` through transcription only.
   */
  withoutVoiceLine(): Say;
  /** In `bot.onCallStart` only: no opening jingle and no waiting music in this whole call. */
  withoutSounds(): Say;
  /**
   * In the call of a group: after this sentence, listen to this person (`call.participants`, `turn.nextParticipant()`).
   * The keys of everyone always reach `bot.onCallKeys`. `null` changes nothing. Ignored outside the call of a group.
   * Throws `ReplyError` for anything but a `Participant`.
   */
  listenTo(participant: Participant | null | undefined): Say;
  /** In the call of a group: after this sentence, listen to nobody. The keys of everyone still reach `bot.onCallKeys`. */
  listenToNobody(): Say;
  /** The id of the person of `.listenTo(participant)`, "" after `.listenToNobody()`, or null: nothing changes. */
  readonly listeningTo: string | null;
  /** True for `Say.silence()`. */
  readonly silent: boolean;
  /** The seconds of `Say.silence({ wait })`, or null. */
  readonly wait: number | null;
  /** True after `.withoutVoiceLine()`. */
  readonly noVoiceLine: boolean;
  /** True after `.withoutSounds()`. */
  readonly noSounds: boolean;

  /** What the voice says. */
  readonly sentence: string;
  /** How the turn ends: "hangup", "handoff", or null when the call goes on. */
  readonly ending: "hangup" | "handoff" | null;
  /** The written messages sent during the call, in order. */
  readonly actions: readonly SayAction[];
  /** The texts of the written messages sent during the call, in order. */
  readonly texts: string[];
  /** The links sent during the call. */
  readonly links: Link[];
  /** The files sent during the call, in order. */
  readonly attachments: Attachment[];
  /** True when the voice hangs up after the sentence. */
  readonly hangsUp: boolean;
  /** True when the call ends and your team is told. */
  readonly handsOff: boolean;

  /** The `Menu` this sentence reads (`MENU.say()`), or null. */
  readonly menu: Menu | null;

  /** Sends a written message to the caller during the call, 3,500 characters at most. */
  text(text: string): Say;
  /** Sends a link to the caller during the call, as a button. 2 links at most. */
  link(text: string, options: LinkOptions): Say;
  link(link: Link): Say;
  /** Sends an image to the caller during the call. Each file counts among the 3 messages of the turn. */
  image(url: string | StoredFile, options?: CaptionOptions): Say;
  /** Sends a document to the caller during the call. */
  document(url: string | StoredFile, options?: DocumentOptions): Say;
  /** Sends a sound to the caller during the call. */
  audio(url: string | StoredFile): Say;
  /** Sends a video to the caller during the call. */
  video(url: string | StoredFile, options?: CaptionOptions): Say;
  /** The voice says the sentence, then hangs up. Ends the turn: nothing can follow. */
  /**
   * From this turn on, the voice leads the call on its own (a real-time conversation): `bot.onCallSpeech` is not
   * called meanwhile. `instructions` (4,000 characters at most) are added to the rules of Technas; `tools`: the names
   * of the tools of the bot the voice may call (all of them when left out). The keypad still reaches `bot.onCallKeys`.
   * Not in `bot.onCallStart`. `maxSeconds` (15 to 3600, from the start of the live part): the voice then says `goodbye`
   * if you give one, and hangs up by itself, without asking your code; another `.live(...)` or `.endLive()` cancels it.
   */
  live(instructions: string, options?: { tools?: string[]; maxSeconds?: number; goodbye?: string }): Say;
  /** After `.live(...)`: the voice says the sentence and your code leads the call again. */
  endLive(): Say;
  /** null (nothing changes), what the voice follows after `.live(...)`, or false after `.endLive()`. */
  readonly direct: { readonly instructions: string; readonly tools: ReadonlyArray<string> | null; readonly maxSeconds: number | null; readonly goodbye: string | null } | false | null;
  hangup(): Say;
  /**
   * The voice says the sentence, the call ends, and what a written hand-off does happens (see `Reply.handoff`):
   * your team is told by e-mail at the address of `new Bot(name, { team: new Team({ email }) })` (without `team`,
   * the owner of the account is told), and the bot stops answering the WRITTEN messages of this person for `silence` (2 hours by default), or until your
   * team gives the conversation back (`technas handback <number>`). Voice calls are still answered meanwhile.
   * The call is NOT transferred to a phone. Ends the turn: nothing can follow.
   */
  handoff(): Say;
  /** The turn as Technas receives it. You never need to call it. */
  toWire(): SayWire;
}

// ---- Around the Technas AI -----------------------------------------------------------------------

/** What `bot.onToolCall` decides. Build it with `call.allow()`, `call.deny("...")` or `call.replace({ ... })`. */
export declare class Decision {
  private constructor();
  readonly decision: "allow" | "deny" | "replace";
  /** With "deny": what the AI is told. Null otherwise. */
  readonly reason: string | null;
  /** With "replace": the arguments the tool is called with. Null otherwise. */
  readonly arguments: Readonly<Record<string, unknown>> | null;
  /** The decision as Technas receives it. You never need to call it. */
  toWire(): { decision: "permettre" } | { decision: "refuser"; raison: string } | { decision: "modifier"; arguments: Record<string, unknown> };
}

/** The Technas AI is about to call a tool. Read only. `bot.onToolCall` receives one, and decides. */
export declare class ToolCall<A extends Record<string, unknown> = Record<string, any>> {
  /** The tool: the name of your own tool ("etat_commande"), or the full name of a tool of a Technas connector ("agenda__creer"). */
  readonly tool: string;
  /** The arguments the AI chose. Read only: change them with `replace`. */
  readonly arguments: Readonly<A>;
  /** What the person asked. */
  readonly text: string;
  /** The person's number, digits only. */
  readonly sender: string;
  constructor(fields?: { tool?: string; arguments?: A; text?: string; sender?: string });
  /** The tool is called as the AI asked. Returning nothing from the handler means the same. */
  allow(): Decision;
  /** The tool is NOT called. The AI reads this reason (300 characters at most) and answers with it in mind. */
  deny(reason: string): Decision;
  /** The tool is called with other arguments: the ones you give replace those of the same name, the others stay. */
  replace(args: Partial<A> & Record<string, unknown>): Decision;
}

/** What the Technas AI is about to answer. Read only. `bot.afterReply` receives one. */
export declare class AiReply {
  /** The answer of the AI. */
  readonly text: string;
  /** What the person asked. */
  readonly question: string;
  /** The tools the AI called to answer, in order. */
  readonly tools: readonly string[];
  /** The person's number, digits only. */
  readonly sender: string;
  constructor(fields?: { text?: string; question?: string; tools?: readonly string[]; sender?: string });
}

/**
 * What a tool may give back: a text, a list, or an object. The object may be one of your own classes: it is
 * written with its own fields, each converted in turn (see `Plain`). The wire stays JSON.
 */
export type ToolContent = string | object;

/**
 * A value as the plain data it is written as, by the one rule of `new ToolResult(content)` and of
 * `new Json(value)` (technas/web): a text, a number, true, false and null stay as they are; an object with
 * `toJSON` (a `Date` gives its ISO text, a `Currency` its code) is what `toJSON` gives; a list keeps its
 * items; any other object, of your own class or not, keeps its own enumerable fields (a `Money` is
 * `{ amount, currency }`): no method, nothing inherited. A function, a symbol, a bigint or an object that
 * contains itself is refused when the result is built, with the place where it sits.
 */
export type Plain<T> =
  unknown extends T ? unknown
    : T extends string | number | boolean | null | undefined ? T
      : T extends bigint | symbol | ((...args: never[]) => unknown) ? never
        : T extends { toJSON(...args: never[]): infer R } ? Plain<R>
          : T extends ReadonlyArray<infer Item> ? Array<Plain<Item>>
            : object extends T ? Record<string, unknown> | unknown[]
              : T extends object ? { [K in keyof T as K extends string ? (T[K] extends (...args: never[]) => unknown ? never : K) : never]: Plain<T[K]> }
                : never;

/** What a tool result holds once built: a text, an object or a list, as plain data. */
export type PlainContent = string | Record<string, unknown> | unknown[];

/**
 * What a tool gives back when it needs more than plain data: the content the AI reads, and up to 2 links.
 * `new ToolResult(content)`: a text, a list or an object; an object of your own class is written with its
 * fields. What cannot be written as JSON (a function, a symbol, a bigint, an object that contains itself)
 * is refused when the result is built, with a `ToolError` that names the place.
 */
export interface ToolResult<P = PlainContent> {
  /** The content as plain data: what the AI reads. An object of your own class is here with its fields. */
  readonly content: P;
  readonly links: readonly Link[];
  /** Adds a link sent to the person as a button. Returns a NEW result. */
  link(text: string, options: LinkOptions): ToolResult<P>;
  link(link: Link): ToolResult<P>;
  toWire(): { contenu: P; liens?: Array<{ texte: string; bouton: string; url: string }> };
}
export declare const ToolResult: {
  new <C extends ToolContent>(content: C, options?: { links?: Link[] }): ToolResult<Plain<C>>;
  readonly prototype: ToolResult;
  /** What a tool handler may return, as a ToolResult. */
  from(value: unknown, tool?: string): ToolResult;
};

// ---- Tool parameters -----------------------------------------------------------------------------

/** One parameter of a tool, carrying the type your handler receives. Build it with `t.string(...)`, never with `new`. */
export declare class Param<T = unknown> {
  private constructor();
  private readonly type: T;
  /** False after `.optional()` or `.default(...)`. */
  readonly required: boolean;
  /** What the AI reads to fill the parameter. */
  readonly description: string | undefined;
  /** The AI may leave this parameter out: your handler then receives `undefined`. */
  optional(): Param<T | undefined>;
  /** The AI may leave this parameter out: your handler then receives this value. */
  default(value: NonNullable<T>): Param<NonNullable<T>>;
  /** The parameter as JSON Schema. */
  toSchema(): { type: "string" | "number" | "integer" | "boolean"; description?: string; enum?: string[]; default?: unknown };
}

/**
 * The parameters of a tool, typed: `{ numero: t.string("Le numéro"), detail: t.enum(["court", "complet"]).optional() }`.
 * The description is what the AI reads to fill the parameter.
 */
export declare const t: Readonly<{
  /** A text. */
  string(description?: string): Param<string>;
  /** A number, whole or not. */
  number(description?: string): Param<number>;
  /** A whole number. */
  integer(description?: string): Param<number>;
  /** true or false. */
  boolean(description?: string): Param<boolean>;
  /** One text among these. */
  enum<V extends string>(values: readonly V[], description?: string): Param<V>;
}>;

/** The parameters of a tool: a name, then `t.string(...)`, `t.integer(...)`… */
export type Params = Record<string, Param<any>>;

/** What the handler of a tool receives for these parameters. */
export type Args<P extends Params> = { [K in keyof P]: P[K] extends Param<infer T> ? T : never };

// ---- The bot -------------------------------------------------------------------------------------

export interface BotOptions {
  /** What the person receives when the code crashes or is too slow. 300 characters at most. Default: the sentence of Technas. */
  fallback?: string;
  /**
   * How long one answer may take, in seconds: you choose, from 1 to 30. Past it, the person gets the fallback.
   * If this bot has at least one tool called by our AI (`bot.tool`), the most you can choose is 6, for the whole
   * bot (messages included): the AI is waiting for the tool during a live conversation. The same when the bot
   * answers calls (`bot.onCallSpeech`…) or steps in around the AI (`bot.beforeReply`…). Default 3.
   */
  timeout?: number;
  /**
   * The time zone `ctx.now()` reads in: a `Timezone` constant. Prefer a city (`Timezone.EUROPE_PARIS`), it follows
   * daylight saving time; `Timezone.offset(1)` is a fixed offset and does not. Default `Timezone.AFRICA_LOME`.
   * A zone the constants do not list is still read when the code runs: cast it (`"US/Eastern" as TimezoneName`).
   */
  timezone?: TimezoneName;
  /** The language of the bot: a `Language` constant, e.g. `Language.FR` or `Language.FR_FR`. Default `Language.FR`. */
  language?: LanguageCode;
  /** The hosts your code calls, names only: `["api.example.com"]`. 20 at most. */
  network?: readonly string[];
  /**
   * `true`: the whole Technas SDK travels with the code and `ctx.technas` is its client (payments, AI,
   * WhatsApp…). `technas deploy` then stores the key of your account as the secret TECHNAS_SECRET of the bot.
   * Default false: only this light module travels.
   */
  sdk?: boolean;
  /**
   * `true`: the files people send reach `onMessage`, in `message.media`. Not needed with `bot.onMedia`,
   * which asks for them by itself. Default false: no file reaches the bot, and Technas keeps none for it.
   */
  media?: boolean;
  /**
   * Who is told when the bot hands a conversation over: `new Team({ email: "equipe@example.com", whatsapp: "+228…" })`.
   * Default: no team, and the owner of the account is told by e-mail (`technas handoffs` lists who waits).
   */
  team?: Team | null;
  /**
   * Who answers a voice call: `Calls.AI` (our AI, with the tools and the instructions of this bot: 8 tools at
   * most, no `onCallSpeech`) or `Calls.CODE` (your code, with `onCallSpeech`). Left out: as `Calls.CODE`.
   */
  calls?: CallsMode | null;
  /**
   * What the owner changes WITHOUT deploying (`technas settings set`, the Console), read with `ctx.settings`:
   * `[new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc" })]`. 20 at most.
   */
  settings?: Setting[];
  /** How the texts of every reply reach the person (`Bubbles.JOINED`: inside the next bubble; `Bubbles.PER_TEXT`: one bubble per text). Null: `Bubbles.SEPARATE`, the texts together in one bubble. */
  bubbles?: BubblesMode | null;
  /**
   * Where people write to this bot: `[Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER]`. Without it, WhatsApp only.
   * Nothing else changes in the code; `result.fallbacks` says what a channel renders differently.
   */
  channels?: WrittenChannel[];
  /**
   * The AI model of every `ctx.technas.llm.chat` and `stream` of this bot: `Model.CLAUDE_SONNET_4_6`. A `model` on one call
   * wins. To change it without deploying, a `Setting`: `new Setting("model", { default: Model.FAST, choices: [Model.FAST,
   * Model.CLAUDE_SONNET_4_6] })`. Needs `sdk: true`. The AI that calls your tools and the voice of the calls stay the
   * ones of Technas. A larger model is slower: give it time with `timeout`. Default: `Model.FAST`.
   */
  model?: import("./names.js").ModelName | Setting | null;
}

/** A channel people write on. */
export type WrittenChannel = "whatsapp" | "instagram" | "messenger" | "telegram" | "technas_chat";

/**
 * The people behind the bot: who is told when it hands a conversation over.
 *
 *   new Bot("suivi_commande", { team: new Team({ email: "equipe@example.com" }) })
 *
 * At each hand-off Technas writes to this address: the first name of the person, the number, what the person
 * wrote, a link to answer on WhatsApp, and how to give the conversation back to the bot. The address is checked
 * when the object is built (`BotError` "invalid_bot") and is never shown to the people who write.
 */
/**
 * A length of time, as an object: `Duration.minutes(30)`, `Duration.hours(2)`, `Duration.ZERO`. Never a bare number.
 */
export declare class Duration {
  /** @param seconds whole seconds, 0 or more. Prefer `Duration.seconds`, `Duration.minutes`, `Duration.hours`. */
  constructor(seconds: number);
  static seconds(count: number): Duration;
  static minutes(count: number): Duration;
  static hours(count: number): Duration;
  /** No time at all: `silence: Duration.ZERO`, a bot that is never silent after a hand-off. */
  static readonly ZERO: Duration;
  /** The whole seconds of this duration. */
  readonly seconds: number;
  /** The minutes of this duration. */
  readonly minutes: number;
  /** `30 min`, `2 h`, `90 s`. */
  toString(): string;
}

/**
 * How a team with two contacts is told at a hand-off: `Notify.BOTH` (the default: a WhatsApp message when its
 * 24 h window is open, and an e-mail) or `Notify.FIRST` (the first that works: WhatsApp first, else the e-mail).
 */
export declare const Notify: {
  readonly BOTH: "les_deux";
  readonly FIRST: "le_premier";
  /** The same as `BOTH`, the name of before 0.59.0. */
  readonly Both: "les_deux";
  /** The same as `FIRST`, the name of before 0.59.0. */
  readonly First: "le_premier";
};
/** A `Notify` constant. */
export type NotifyMode = (typeof Notify)[keyof typeof Notify];

/** A schedule that cannot run: the sentence says what to write instead. `code` is "invalid_schedule". */
export declare class ScheduleError extends BotError {
  constructor(message: string);
}

/** A day of the week, as cron counts it: `Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) })`. */
export declare const Weekday: {
  readonly SUNDAY: 0;
  readonly MONDAY: 1;
  readonly TUESDAY: 2;
  readonly WEDNESDAY: 3;
  readonly THURSDAY: 4;
  readonly FRIDAY: 5;
  readonly SATURDAY: 6;
  /** The same as `SUNDAY`, the name of before 0.59.0. */
  readonly Sunday: 0;
  /** The same as `MONDAY`, the name of before 0.59.0. */
  readonly Monday: 1;
  /** The same as `TUESDAY`, the name of before 0.59.0. */
  readonly Tuesday: 2;
  /** The same as `WEDNESDAY`, the name of before 0.59.0. */
  readonly Wednesday: 3;
  /** The same as `THURSDAY`, the name of before 0.59.0. */
  readonly Thursday: 4;
  /** The same as `FRIDAY`, the name of before 0.59.0. */
  readonly Friday: 5;
  /** The same as `SATURDAY`, the name of before 0.59.0. */
  readonly Saturday: 6;
};
/** A `Weekday` constant. */
export type WeekdayNumber = (typeof Weekday)[keyof typeof Weekday];

/**
 * A time of the day, on the minute, without a date or a time zone: `TimeOfDay.at(8)` is 8:00, `TimeOfDay.at(8, 30)`
 * is 8:30. What `Schedule.daily({ at })` takes; the time zone goes in `timezone`.
 */
export declare class TimeOfDay {
  /** 0 to 23. */
  readonly hour: number;
  /** 0 to 59. */
  readonly minute: number;
  constructor(hour: number, minute?: number);
  static at(hour: number, minute?: number): TimeOfDay;
  /** `08:30`. */
  toString(): string;
}

/**
 * When a task runs: a cron expression read in a time zone. Build it with the static methods.
 *
 *   Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME })     // every day at 8:00, Lomé time
 *   Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) })                   // every Monday at 9:00
 *   Schedule.monthly(1, { at: TimeOfDay.at(7) })                               // the 1st of each month at 7:00
 *   Schedule.hourly({ minute: 30 })                                            // every hour at :30
 *   Schedule.cron("0 8 * * 1-5", { timezone: Timezone.AFRICA_LOME })            // weekdays at 8:00
 *
 * `timezone`: left out, the one of the bot. Two runs of one task are 15 minutes apart at least. A mistake throws a
 * `ScheduleError` when the object is built.
 */
export declare class Schedule {
  /** Five fields: minute, hour, day of the month, month, day of the week (0 or 7 = Sunday). */
  readonly expression: string;
  /** An IANA time zone, or null for the one of the bot. */
  readonly timezone: string | null;
  constructor(expression: string, timezone?: TimezoneName | null);
  /** Any cron expression of five fields, numbers only: `Schedule.cron("0 8 * * 1")`. */
  static cron(expression: string, options?: { timezone?: TimezoneName }): Schedule;
  /** Every day at `at`. `at` also takes a `LocalTime` (its hour and its minute). */
  static daily(options: { at: TimeOfDay | LocalTime; timezone?: TimezoneName }): Schedule;
  /** Every week, on `day` (a `Weekday`), at `at`. */
  static weekly(day: WeekdayNumber, options: { at: TimeOfDay | LocalTime; timezone?: TimezoneName }): Schedule;
  /** Every month, on `day` (1 to 28: every month has it), at `at`. */
  static monthly(day: number, options: { at: TimeOfDay | LocalTime; timezone?: TimezoneName }): Schedule;
  /** Every hour, at `minute` (0 by default). */
  static hourly(options?: { minute?: number; timezone?: TimezoneName }): Schedule;
  /**
   * The next `count` runs (3 by default) after `after` (now by default), each a `LocalTime` in the time zone of the
   * schedule. `timezone`: the one to use when the schedule has none, as the bot gives it; else UTC.
   */
  nextRuns(options?: { after?: Date | LocalTime; count?: number; timezone?: TimezoneName }): LocalTime[];
  /** The task in the format Technas reads: `{ nom, cron, fuseau }`. */
  toWire(name: string, timezone?: string | null): { nom: string; cron: string; fuseau: string };
}

/** @internal Throws a `ScheduleError` when a schedule never comes, or runs more often than every 15 minutes. */
export declare function checkSchedule(schedule: Schedule, name: string, timezone?: string | null): void;

/**
 * One run of a scheduled task: what `bot.onSchedule` receives. Read only. There is nobody behind a run: no
 * `ctx.state`, no `ctx.profile`; `ctx.db` works, and `ctx.send(number, reply)` writes to people whose 24 hours of
 * WhatsApp are open with this account.
 */
export declare class ScheduledRun {
  /** The name of the task (the name of the function, or `name` of `bot.onSchedule`). */
  readonly name: string;
  /** The time this run was due, a `LocalTime` in the time zone of the task (`.hour`, `.isoDate`, `.date`). */
  readonly scheduled: LocalTime;
  /** The same for the tries of one run, e.g. "morning-1797310800": write the work so that doing it again does no harm. */
  readonly id: string;
  /** The cron expression of the task. */
  readonly expression: string;
  /** 0 the first time; 1, then 2: Technas plays it again because your code failed. After 3 failures the run is lost. */
  readonly retry: number;
  /** How late it is played, after the moment it was due. */
  readonly late: Duration;
  /** The IANA time zone of the task. */
  readonly timezone: string;
  constructor(fields?: { name?: string; scheduled?: LocalTime; id?: string; expression?: string; retry?: number; late?: Duration; timezone?: string });
  /** The run carried by a `schedule.run` event. */
  static fromEvent(event: Record<string, unknown>, language?: string | null): ScheduledRun;
}

/**
 * A message a scheduled task writes to someone: `ctx.send("22890000000", Reply.text("…"))` makes it. It leaves only
 * if the 24 hours of WhatsApp of that person with this account are open; otherwise nothing leaves, and `technas logs`
 * counts it.
 */
export declare class Send {
  /** The number, digits only, with the country code: "22890000000". */
  readonly to: string;
  /** What is written: texts, links, files, choices. Never a hand-off. */
  readonly reply: Reply;
  constructor(to: string, reply: Reply | string);
  /** `{ a: "22890000000", actions: [...] }`. */
  toWire(): { a: string; actions: Array<Record<string, unknown>> };
}

/** What `bot.testSchedule` gives back: one run of a scheduled task, played as Technas would play it. */
export declare class ScheduleResult {
  /** The run the handler received. */
  readonly run: ScheduledRun;
  /** The messages it asked to send (`ctx.send`), in order. Technas sends those whose 24 hours are open. */
  readonly sends: readonly Send[];
  /** What the handler logged, one line per `ctx.log`. */
  readonly logs: readonly string[];
  /** The exact answer sent to Technas: `{}`, or `{ envois: [...] }`. */
  readonly wire: { envois?: Array<{ a: string; actions: Array<Record<string, unknown>> }> };
  constructor(run: ScheduledRun, sends?: readonly Send[], logs?: readonly string[], wire?: Record<string, unknown>);
}

/** What `bot.onSchedule` takes: it returns nothing (nobody wrote, there is nobody to answer). */
export type ScheduleHandler = (run: ScheduledRun, ctx: Context) => void | Promise<void>;

export interface TestScheduleOptions {
  /** The time the run was due (default: the next run of the task). */
  at?: Date | LocalTime;
  /** 0, or 1 and 2 as Technas plays it again after a failure. */
  retry?: number;
  /** How late it is played: a `Duration`, or whole seconds. */
  late?: Duration | number;
  secrets?: Record<string, string>;
  log?: (...values: unknown[]) => void;
  /** What `ctx.technas` is during the test, e.g. a fake client. */
  technas?: object;
  settings?: Record<string, string | number | boolean>;
}

/** The contacts of a team: one at least. */
export type TeamFields =
  | { email: string; whatsapp?: string; notify?: NotifyMode; silence?: Duration }
  | { email?: string; whatsapp: string; notify?: NotifyMode; silence?: Duration };

export declare class Team {
  /** The address Technas writes to at each hand-off, or null. */
  readonly email: string | null;
  /** The WhatsApp number of the team, digits only (no `+`), or null. WhatsApp goes out when its 24 h window is open. */
  readonly whatsapp: string | null;
  /** `Notify.BOTH` (the default) or `Notify.FIRST`. */
  readonly notify: NotifyMode;
  /** How long the bot stays silent after a hand-off (0 to 24 h, to the minute), or null: the default of Technas (2 hours). */
  readonly silence: Duration | null;
  /**
   * @param fields email: ONE e-mail address, 254 characters at most; whatsapp: digits only, 8 to 15, a `+` in front
   *   if you like; notify: `Notify.BOTH` or `Notify.FIRST`. One contact at least.
   */
  constructor(fields: TeamFields);
  /** The team as it travels in the manifest (`avis` left out for `Notify.BOTH`). */
  toWire(): { email?: string; whatsapp?: string; avis?: "le_premier"; silence_min?: number };
}

/** What a message or choice handler may return. A string is the same as `Reply.text(string)`. */
export type MessageHandler = (message: Message, ctx: Context) => MaybePromise<Reply | string | MenuTree | Opening>;

type MaybePromise<T> = T | Promise<T>;

/**
 * What is shown in the video of a call, in place of the face of the assistant: what `say.show(…)` adds, in `say.shown`.
 * An image (`url`) or a canvas of `technas/canvas` that Technas draws (`canvas`), never both. Read only.
 */
export declare class Show {
  /** The https address of the image, or null when a canvas is shown. */
  readonly url: string | null;
  /** How long the image stays, in whole seconds, or null: until the next image, `.show(null)` or the end of the call. */
  readonly seconds: number | null;
  /** The Canvas that Technas draws (the one of `.show(canvas)`, or of a template), or null when an image is shown. */
  readonly canvas: Canvas | null;
  constructor(url: string | StoredFile | Canvas | ExamQuestion | ExamPanel, options?: { seconds?: number | null });
  /** What is shown as Technas receives it: an image or a canvas, never both. You never need to call it. */
  toWire(): { url: string; secondes?: number } | { canevas: CanvasWire; secondes?: number };
}

/** What `onCallStart` and `onCallSpeech` return: a Say, or a string (the same as `new Say(string)`). Never nothing. */
export type CallStartHandler = (call: CallStart, ctx: Context) => MaybePromise<Say | string | MenuTree | Opening>;
export type CallSpeechHandler = (turn: CallTurn, ctx: Context) => MaybePromise<Say | string | MenuTree | Opening>;
/** What `onCallKeys` returns: the same as `onCallSpeech`, a Say or a string. Never nothing. */
export type CallKeysHandler = (turn: CallKeys, ctx: Context) => MaybePromise<Say | string | MenuTree | Opening>;
/**
 * What `onCallVideo` returns: nothing (the usual case), a Say or a string (the voice says it), or `new Say("…").hangup()`.
 * Nothing else: no hand-off, menu, live talk, file, silence or written message.
 */
export type CallVideoHandler = (image: CallVideo, ctx: Context) => MaybePromise<Say | string | void | null>;
/** What `onCallCamera` returns: the same as `onCallVideo`. */
export type CallCameraHandler = (camera: CallCamera, ctx: Context) => MaybePromise<Say | string | void | null>;
/** What `onCallMicrophone` returns: the same as `onCallCamera`. */
export type CallMicrophoneHandler = (microphone: CallMicrophone, ctx: Context) => MaybePromise<Say | string | void | null>;
/** What `onCallInterrupted` returns: the same as `onCallMicrophone`. */
export type CallInterruptedHandler = (interrupted: CallInterrupted, ctx: Context) => MaybePromise<Say | string | void | null>;
/** What `onCallStream` returns: the same as `onCallInterrupted`. */
export type CallStreamHandler = (change: CallStreamChange, ctx: Context) => MaybePromise<Say | string | void | null>;
/** What `onDue` returns: a Reply or a string, as for a message, or nothing to send nothing. */
/** A referral declared or used the wrong way: the message says how to write it. */
export declare class ReferralError extends Error {}
/** What the friend must reach for the rewards to fall, named by you: `new Milestone("test_done")`. */
export declare class Milestone {
  constructor(name: string);
  readonly name: string;
}
/** The cap: rewards for ONE referrer per calendar month (UTC), 1 to 100. Over it, only the friend is rewarded. */
export declare class PerMonth {
  constructor(rewards: number);
  readonly rewards: number;
}
/** The programme of a bot: `new Referral({ reward: "one free lesson", when: new Milestone("test_done"), cap: new PerMonth(5) })`. */
export declare class Referral<R = unknown> {
  constructor(options: { reward: R; when: Milestone; cap?: PerMonth });
  readonly reward: R;
  readonly when: Milestone;
  readonly cap: PerMonth;
}
/** Who is rewarded in this run: the person who shared the link, or the friend who came by it. */
export declare const ReferralRole: { readonly REFERRER: "referrer"; readonly REFERRED: "referred" };
export type ReferralRole = (typeof ReferralRole)[keyof typeof ReferralRole];
/** Given to `bot.onReferralReward`: one reward, for the person of this run (`ctx.profile` is theirs). */
export declare class ReferralReward<R = unknown> {
  readonly role: ReferralRole;
  readonly milestone: Milestone;
  /** The friend was rewarded but the referrer had reached the cap of the month. */
  readonly capped: boolean;
  /** What `new Referral({ reward })` declared. */
  readonly reward: R;
  /** False outside WhatsApp's 24 hours: give the reward anyway, only the message waits. */
  readonly canReply: boolean;
}
/** Account linking used the wrong way: the message says how to write it. */
export declare class LinkingError extends Error {}
/**
 * `ctx.account`: the account that gathers the channels this person linked themselves. `ctx.profile` and `ctx.state`
 * stay those of each channel; the credits of `bot.credits` become one balance 24 hours after the link (`technas/credits`).
 */
export declare class AccountLink {
  constructor(given?: unknown, declared?: boolean);
  /**
   * True when Technas opened linking for this bot and knows about this person. False does NOT mean « not linked »: linking
   * is closed, or could not be read just now. Say nothing about accounts.
   */
  readonly available: boolean;
  /** True when this person linked this channel with at least one other. */
  readonly linked: boolean;
  /**
   * The account (`"acc_…"`), the same on every linked channel and stable: a key for your own database. null before the
   * first link. It can stay when `linked` is false: the other channel left, this one kept the account.
   */
  readonly id: string | null;
  /** The channels of the account, empty without an account. Never the number or the id of the other one. */
  readonly channels: readonly ChannelName[];
  /**
   * Technas sends this person a code to write on another channel, right after your answer. True when it will; false when
   * linking is not open. Only in an answer to a written message (`LinkingError` elsewhere).
   */
  proposeLink(): boolean;
  /** Technas shows its own screen, right after your answer: the linked channels, « link another », « unlink » for each. */
  manage(): boolean;
  /**
   * Without argument, THIS channel leaves the account, now. `unlink(Channel.INSTAGRAM)`: that one leaves, this one keeps the
   * account; Technas asks to confirm first. False when linking is not open, or when that channel is not in the account.
   */
  unlink(channel?: ChannelName): boolean;
  /** Every OTHER channel leaves the account, after a confirmation; this one keeps it. */
  unlinkAll(): boolean;
}
/** What happened to a conversation: `change.kind === AccountChangeKind.LINKED`. */
export declare const AccountChangeKind: {
  readonly LINKED: "linked";
  readonly UNLINKED: "unlinked";
  readonly CANCELLED: "cancelled";
  /** The same as `LINKED`, the name of before 0.59.0. */
  readonly Linked: "linked";
  /** The same as `UNLINKED`, the name of before 0.59.0. */
  readonly Unlinked: "unlinked";
  /** The same as `CANCELLED`, the name of before 0.59.0. */
  readonly Cancelled: "cancelled";
};
export type AccountChangeKind = (typeof AccountChangeKind)[keyof typeof AccountChangeKind];
/** ONE conversation joined or left an account: what `bot.onAccountChange` receives. `ctx.account` is its account AFTER the change. */
export declare class AccountChange {
  constructor(fields?: { kind?: AccountChangeKind; channel?: ChannelName; accountId?: string; sender?: string });
  static fromEvent(event: unknown): AccountChange;
  readonly kind: AccountChangeKind;
  /** The channel of this conversation. */
  readonly channel: ChannelName;
  /** The account it joined, or the one it left: the key of your own database. */
  readonly accountId: string;
  /** This conversation, as in `message.sender`. Never the others. */
  readonly sender: string;
}
/** What `bot.testAccountChange` gives back. Nothing is ever sent to the person. */
export declare class AccountChangeResult {
  readonly change: AccountChange;
  readonly state: State;
  readonly logs: readonly string[];
  readonly wire: Record<string, unknown>;
  readonly profile: State;
}
/** `ctx.referral`: this person's own link and code, and the milestone this turn reaches. */
export declare class ReferralLink {
  /** This person's code (`K7F2`), or null (no person, e.g. a web request). */
  readonly code: string | null;
  /** This person's link to share (`https://wa.me/…?text=…%20K7F2`), or null. */
  link(): string | null;
  /** This person reached `milestone` in this turn: the friend who came by a link and the referrer are rewarded, once. */
  reach(milestone: Milestone | string): void;
}
export type ReferralRewardHandler = (reward: ReferralReward, ctx: Context) => MaybePromise<Reply | Say | string | null | undefined | void>;

export type DueHandler = (due: Due, ctx: Context) => MaybePromise<Reply | Say | string | null | undefined | void>;
/** What `onCallback` returns: a Reply or a string, as for a message, or nothing to send nothing. */
export type CallbackHandler = (result: CallbackResult, ctx: Context) => MaybePromise<Reply | Say | string | null | undefined | void>;
/** Receives what became of a tracked message. Returns nothing: a status sends nothing. */
export type StatusHandler = (status: Status, ctx: Context) => MaybePromise<null | undefined | void>;
/** Returns up to 3 texts, links and files sent after the call, or nothing. */
export type CallEndHandler = (call: CallEnd, ctx: Context) => MaybePromise<Reply | string | void | null>;
/** Returns the reply of the bot (texts, links, files, handoff; no choices), or nothing to let Technas go on. */
export type BeforeReplyHandler = (message: Message, ctx: Context) => MaybePromise<Reply | string | void | null>;
export type AfterReplyHandler = (reply: AiReply, ctx: Context) => MaybePromise<Reply | string | void | null>;
export type UnknownHandler = (message: Message & { readonly reason: UnknownReason }, ctx: Context) => MaybePromise<Reply | string | void | null>;
/** Returns `call.allow()`, `call.deny("...")` or `call.replace({ ... })`. Nothing: the tool is called as asked. */
export type ToolCallHandler = (call: ToolCall, ctx: Context) => MaybePromise<Decision | void | null>;

/** An event Technas sends to a bot. `manifest().evenements` lists the ones this bot declared. Any other type that ends with ".message" is handled as a message. */
export type BotEvent = "whatsapp.message" | "connector.tool" | "call.start" | "call.speech" | "call.keys" | "call.end"
  | "ai.before_reply" | "ai.tool_call" | "ai.after_reply" | "ai.unknown";

export interface ToolDefinition<P extends Params> {
  /** 10 to 600 characters: the AI reads it to know when to call the tool. */
  description: string;
  /** `{ numero: t.string("Le numéro de la commande") }`. Leave out for a tool without arguments. */
  params?: P;
}

/** What `deploy` sends with the code, read from the Bot object. */
export interface BotManifest {
  nom: string;
  evenements: BotEvent[];
  outils: Array<{ nom: string; description: string; parametres: { type: "object"; properties: Record<string, unknown>; required?: string[] } }>;
  delai_s: number;
  fuseau: string;
  langue: string;
  reseau: string[];
  repli?: string;
  /** What `bot.instructions(...)` set: added after the rules of the Technas AI. */
  consignes?: string;
  /** True when the bot reads the files people send (`bot.onMedia`, or `{ media: true }`). Absent otherwise. */
  medias?: true;
  /** Who is told at each hand-off (`new Bot(name, { team })`): `avis` left out for `Notify.BOTH`. Absent without a team. */
  equipe?: { email?: string; whatsapp?: string; avis?: "le_premier"; silence_min?: number };
  /** What `bot.keypad(...)` set. Absent without it. */
  clavier?: { saisie_max: number; son?: string };
}

/** What `bot.testMessage` gives back. */
export declare class MessageResult {
  /**
   * What the bot answered. In a group: `reply.private` is what goes to the person who wrote, `reply.group` what the
   * group reads. Empty (no action) when the handler only replaced a message (`ctx.update`) and returned nothing.
   */
  readonly reply: Reply;
  /** The messages the handler replaced with `ctx.update(handle, reply)`, in order. */
  readonly updates: readonly Update[];
  /** The exact answer sent to Technas. */
  readonly wire: Record<string, unknown>;
  /** How many WhatsApp bubbles this answer makes, as Technas sends them. */
  readonly bubblesSent: number;
  /** The memory after the handler: give it to the next `testMessage` to play the next turn. */
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  /** The reminders the handler asked with `ctx.later`, in order: play one with `bot.testDue(later.data)`. */
  readonly later: readonly Later[];
  /** The return addresses the handler asked with `ctx.callback`: play one with `bot.testCallback(body, { data: callback.data })`. */
  readonly callbacks: readonly Callback[];
  /** The keys the handler cancelled with `ctx.cancel(key)`. */
  readonly cancelled: readonly string[];
  /** True when the handler cancelled everything with `ctx.cancel()`. */
  readonly cancelledAll: boolean;
  /** The channel the message was played on: `Channel.WHATSAPP` unless `testMessage(…, { channel })` says otherwise. */
  readonly channel: ChannelName;
  /**
   * What Technas replaces to send this answer on `channel`, one sentence each: a list that becomes quick replies, a
   * caption that becomes a message… Empty when it leaves as written, and always on WhatsApp.
   */
  readonly fallbacks: readonly string[];
  constructor(reply: Reply, state: State, later?: readonly Later[], callbacks?: readonly Callback[], cancel?: { keys: string[]; all: boolean },
    profile?: State, wire?: Record<string, unknown> | null, channel?: ChannelName, fallbacks?: readonly string[], updates?: readonly Update[]);
}

/** The payment a reply asks (`reply.payment`). */
export interface PaymentAsked {
  readonly kind: "payment";
  readonly product: string;
  readonly data: Record<string, unknown> | null;
  readonly text: string | null;
  readonly button: string | null;
  readonly url: string | null;
}

export interface TestSaleOptions {
  data?: Record<string, unknown>;
  /** "sale-test" by default: the same id is the same payment. */
  id?: string;
  state?: Record<string, unknown>;
  profile?: Record<string, unknown>;
  /** "telegram-7000000001" by default. */
  sender?: string;
  name?: string;
  secrets?: Record<string, string>;
  settings?: Record<string, unknown>;
  now?: Date;
  log?: (...said: unknown[]) => void;
  technas?: unknown;
}

/** What `bot.testDue` gives back: one reminder, played as Technas would play it. */
export declare class DueResult {
  /** What is written to the person, or null. During the call: the links, files and choices sent by message while the voice speaks. */
  readonly reply: Reply | null;
  /** What the voice says, when played with `channel: Channel.CALL`, else null. */
  readonly say: Say | null;
  /** True when the person would receive it: a reply (or a sentence said on the call), and `due.canReply`. */
  readonly sent: boolean;
  /** The memory after the reminder: kept even when nothing is sent. */
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  /** The reminders asked again with `ctx.later`. */
  readonly later: readonly Later[];
  /** The return addresses asked with `ctx.callback`. */
  readonly callbacks: readonly Callback[];
  /** The keys the handler cancelled with `ctx.cancel(key)`. */
  readonly cancelled: readonly string[];
  /** True when the handler cancelled everything with `ctx.cancel()`. */
  readonly cancelledAll: boolean;
  constructor(reply: Reply | null, canReply: boolean, state: State, later: readonly Later[], callbacks?: readonly Callback[], say?: Say | null,
    cancel?: { keys: string[]; all: boolean });
}

/** What `bot.testCallback` gives back: one return address called (or expired), played as Technas would. */
export declare class CallbackTurn {
  /** What is written to the person, or null. During the call: the links, files and choices sent by message while the voice speaks. */
  readonly reply: Reply | null;
  /** What the voice says, when played with `channel: Channel.CALL`, else null. */
  readonly say: Say | null;
  /** True when the person would receive it: a reply (or a sentence said on the call), and `result.canReply`. */
  readonly sent: boolean;
  /** The memory afterwards: kept even when nothing is sent. */
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  /** The reminders asked with `ctx.later`. */
  readonly later: readonly Later[];
  /** The return addresses asked again with `ctx.callback`. */
  readonly callbacks: readonly Callback[];
  /** The keys the handler cancelled with `ctx.cancel(key)`. */
  readonly cancelled: readonly string[];
  /** True when the handler cancelled everything with `ctx.cancel()`. */
  readonly cancelledAll: boolean;
  constructor(reply: Reply | null, canReply: boolean, state: State, later: readonly Later[], callbacks: readonly Callback[], say?: Say | null,
    cancel?: { keys: string[]; all: boolean });
}

/** A WhatsApp number, an Instagram account or a Facebook page was just connected to the bot with a link: what `bot.onChannelConnected` receives. */
export declare class ChannelConnected {
  constructor(fields?: { channel?: string; accountId?: string; accountName?: string; reference?: string | null });
  static fromEvent(event: unknown): ChannelConnected;
  /** `Channel.WHATSAPP`, `Channel.INSTAGRAM` or `Channel.MESSENGER`. */
  readonly channel: "instagram" | "messenger" | "whatsapp" | (string & {});
  /** The id Meta gives the account or the page. */
  readonly accountId: string;
  /** Its name there ("salon.awa"), "" when Technas does not know it. */
  readonly accountName: string;
  /** The `reference` given to `t.functions.channels.link(…, { reference })`, or null. */
  readonly reference: string | null;
}

/** What `bot.testChannelConnected` gives back: one account just connected, played as Technas would play it. */
export declare class ChannelConnectedResult {
  readonly connected: ChannelConnected;
  readonly state: State;
  readonly logs: readonly string[];
  /** The exact answer sent to Technas: `{}`, or `{ etat: … }`. Nothing is ever sent to anyone. */
  readonly wire: Record<string, unknown>;
}

/** What `bot.testLimit` and `bot.testCallLimit` give back: a message or a call past a limit, played as Technas would play it. */
export declare class LimitTurn {
  /** What the person gets, or null (the handler returned nothing). */
  readonly reply: Reply | null;
  /** True when something is sent. */
  readonly sent: boolean;
  readonly state: State;
  /** What the handler logged, one line per `ctx.log`. */
  readonly logs: readonly string[];
  /** The exact answer sent to Technas. */
  readonly wire: Record<string, unknown>;
  /** What `ctx.limits.grant` asked, as Technas receives it. */
  readonly granted: ReadonlyArray<Readonly<Record<string, unknown>>>;
  readonly profile: State;
}
/** What `bot.testLimitNear` gives back: one alert before a limit of calls. Nothing is sent to anyone. */
export declare class LimitNearTurn {
  readonly state: State;
  readonly logs: readonly string[];
  readonly wire: Record<string, unknown>;
  readonly granted: ReadonlyArray<Readonly<Record<string, unknown>>>;
  readonly profile: State;
}

/** What `bot.testStatus` gives back: one status of a tracked message, played as Technas would play it. */
export declare class StatusResult {
  /** What the handler received. */
  readonly status: Status;
  /** The memory after it: `bot.onStatus` keeps what it learns there. */
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  /** What the handler logged, one line per `ctx.log`. */
  readonly logs: readonly string[];
  /** The exact answer sent to Technas: `{}` or `{ etat }`. Nothing is ever sent to the person. */
  readonly wire: { etat?: State | null };
  constructor(status: Status, state: State, logs: readonly string[], wire: { etat?: State | null });
}

export interface TestMessageOptions {
  /** On `Channel.INSTAGRAM` or `Channel.MESSENGER`: the account the person wrote to, when one bot answers for several. */
  receiver?: Receiver | null;
  /** What `ctx.track` gives. Default `Track.PRODUCTION`. */
  track?: TrackName;
  /** The memory of the conversation before this message. Default `{}`. */
  state?: State;
  /** The id of the choice the person picks. */
  choice?: string;
  /** The person's number. Default "22890000000". */
  sender?: string;
  /** The person's first name. Default "Test". */
  name?: string;
  /** The country of the number, two letters. Default null. */
  country?: string | CountryCode;
  /** What `ctx.secret(name)` reads. */
  secrets?: Record<string, string>;
  /** What `ctx.now()` reads. Default: now. */
  now?: Date;
  /** Receives what the handler logs. Default: nothing is printed. */
  log?: (...values: unknown[]) => void;
  /** What `ctx.technas` is during the test: a fake client, so that nothing is called. */
  technas?: object;
  /** What `ctx.settings` holds, over the defaults of the bot: `{ images: "couleur" }`. An unknown setting or a value not allowed throws `SettingError`. */
  settings?: Record<string, SettingValue>;
  /** What `ctx.profile` holds: what the bot keeps of this person. Default `{}`. Not an object, or a key `get` or `clear`: `ProfileError`. */
  profile?: State;
  /** The id of this message: what `.quote(message)` quotes. Default null. */
  id?: string | null;
  /** The id of the message the person answers: read in `message.replyTo.id`. */
  replyTo?: string;
  /**
   * The group the message is written in, for a bot with `bot.groupChats()`, with `channel: Channel.TECHNAS_CHAT`:
   * `new GroupChat({ name: "Classe B1", size: 12, senderIsAdmin: true, canReachPrivately: true })`. `state` is then
   * the state of the group. Left out: private. On Technas Chat `ctx.canUpdate` is true; on the other channels
   * `ctx.update` throws here.
   */
  group?: GroupChat | null;
  /**
   * The result this message answers. When it ended with buttons and the text names one (« changer langue » for
   * « Changer de langue »), the message arrives as the tap, as on WhatsApp: `message.choice` set, `message.choiceTyped` the text.
   */
  after?: MessageResult;
  /**
   * True, or the tokens of the person's pages: offers `ctx.preuves`, as on an account where Technas opened public card pages.
   * Read what was claimed in `result.wire.preuves` and `result.wire.preuves_retirees`.
   */
  /**
   * What `ctx.account` says, when the bot has `bot.linkAccounts()`: true (linking is open, this person linked nothing) or
   * the channels they linked, `[Channel.WHATSAPP, Channel.TELEGRAM]`. Left out: linking is not open.
   */
  account?: true | readonly ChannelName[] | Record<string, unknown>;
  proofs?: boolean | string[];
  /** The place the person shares: read in `message.location`. */
  location?: { latitude: number; longitude: number };
  /** A file that could not come: `message.media` is null and `message.mediaRefused` holds this. */
  mediaRefused?: MediaRefusedReason;
  /** The file the person sends, as a Media. For a file of this machine, `bot.testMedia(path)` is shorter. */
  media?: Media;
  /**
   * Where the message comes from. Default `Channel.WHATSAPP`. `Channel.INSTAGRAM` or `Channel.MESSENGER`, when the bot
   * declares it: `result.fallbacks` then says what the person sees differently there.
   */
  channel?: ChannelName;
}

/** What `bot.testMedia` accepts: the options of `testMessage` (but `media`), and what to say about the file. */
export interface TestMediaOptions extends Omit<TestMessageOptions, "media" | "mediaRefused" | "choice"> {
  /** What the person wrote under the file: read in `message.text`. Default "". */
  caption?: string;
  /** The kind of the file, to say it yourself: `MediaKind.STICKER`. Default: read from the end of its name. */
  kind?: MediaKindName;
  /** Its MIME type, to say it yourself. */
  mime?: string;
  /** The name the bot reads in `media.name`. Default: the name of the file. */
  fileName?: string;
}

/** What `bot.testCallStart`, `bot.testCallSpeech` and `bot.testCallKeys` give back. */
export declare class Spoken {
  /** What the voice says, the messages sent meanwhile, and how the turn ends. */
  readonly say: Say;
  /** The memory after the handler: the same memory as the written messages of this person. */
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  /** The reminders the handler asked with `ctx.later`: play one on the call with `bot.testDue(later.data, { channel: Channel.CALL })`. */
  readonly later: readonly Later[];
  /** The return addresses the handler asked with `ctx.callback`. */
  readonly callbacks: readonly Callback[];
  /** The keys the handler cancelled with `ctx.cancel(key)`. */
  readonly cancelled: readonly string[];
  /** True when the handler cancelled everything with `ctx.cancel()`. */
  readonly cancelledAll: boolean;
  /** True when the handler ended the live stream of the call (`stream.close()`). */
  readonly closesStream: boolean;
  constructor(say: Say, state: State, later?: readonly Later[], callbacks?: readonly Callback[], cancel?: { keys: string[]; all: boolean }, profile?: State, closesStream?: boolean);
}

/** What `bot.testCallVideo`, `bot.testCallCamera`, `bot.testCallMicrophone`, `bot.testCallInterrupted` and `bot.testCallStream` give back. */
export declare class Watched {
  /** What the voice says, or null when the bot only looked (the usual case). `.say.hangsUp` ends the call. */
  readonly say: Say | null;
  /** The memory after the handler: give it to the next test as `{ state }`. */
  readonly state: State;
  /** The exact answer sent to Technas: {} when the bot says nothing. */
  readonly wire: Record<string, unknown>;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  /** True when the handler ended the live stream of the call (`stream.close()`). */
  readonly closesStream: boolean;
  constructor(say: Say | null, state: State, wire?: Record<string, unknown>, profile?: State);
}

/** What `bot.testCallEnd` gives back. */
export declare class AfterCall {
  /** The WhatsApp messages sent after the call, or null when the handler sends nothing. */
  readonly reply: Reply | null;
  /** True when nothing is sent. */
  readonly passed: boolean;
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  constructor(reply: Reply | null, state: State);
}

/** What `bot.testBeforeReply`, `bot.testAfterReply` and `bot.testUnknown` give back. */
export declare class Hooked {
  /** What the bot answers in place of Technas, or null when it lets Technas go on. */
  readonly reply: Reply | null;
  /** True when the handler returned nothing: the AI answers, its answer leaves as it is, or the handoff of Technas is sent. */
  readonly passed: boolean;
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  constructor(reply: Reply | null, state: State);
}

/** What `bot.testToolCall` gives back. */
export declare class Guarded {
  readonly decision: "allow" | "deny" | "replace";
  /** With "deny": what the AI is told. Null otherwise. */
  readonly reason: string | null;
  /** With "replace": the arguments the tool is called with. Null otherwise. */
  readonly arguments: Readonly<Record<string, unknown>> | null;
  /** True when the tool is called as the AI asked. */
  readonly passed: boolean;
  readonly state: State;
  /** What the bot keeps of the person after the handler (`ctx.profile`): give it to the next test as `{ profile }`. */
  readonly profile: State;
  constructor(decision: Decision, state: State);
}

/** What every local try of a call or of a step around the AI accepts. */
export interface TestHookOptions {
  /** What `ctx.track` gives. Default `Track.PRODUCTION`. */
  track?: TrackName;
  /** The memory of the conversation before this event. Default `{}`. */
  state?: State;
  /** The person's number. Default "22890000000". */
  sender?: string;
  /** The person's first name. Default "Test". */
  name?: string;
  /** The country of the number, two letters. Default null. */
  country?: string | CountryCode;
  /** What `ctx.secret(name)` reads. */
  secrets?: Record<string, string>;
  /** What `ctx.now()` reads. Default: now. */
  now?: Date;
  /** Receives what the handler logs. Default: nothing is printed. */
  log?: (...values: unknown[]) => void;
  /** What `ctx.technas` is during the test: a fake client, so that nothing is called. */
  technas?: object;
  /** What `ctx.settings` holds, over the defaults of the bot: `{ images: "couleur" }`. An unknown setting or a value not allowed throws `SettingError`. */
  settings?: Record<string, SettingValue>;
  /** What `ctx.profile` holds: what the bot keeps of this person. Default `{}`. Not an object, or a key `get` or `clear`: `ProfileError`. */
  profile?: State;
}

export interface TestCallOptions extends TestHookOptions {
  /** true plays a call that can show an image (`call.canShow`, `turn.canShow`…): a video call on Technas Chat. Default false. */
  canShow?: boolean;
  /** The id of the call. Default "essai". */
  call?: string;
  /** Where the call takes place: `Channel.PHONE` plays a call on a real phone number. Default `Channel.WHATSAPP`. */
  channel?: "whatsapp" | "phone" | "technas_chat";
}

export interface TestCallSpeechOptions extends TestCallOptions {
  /** The number of the turn. Default 1. */
  turn?: number;
  /** Seconds since the call started. Default 0. */
  elapsed?: number;
}

export interface TestCallCameraOptions extends TestHookOptions {
  /** true plays a call that can show an image (`call.canShow`, `turn.canShow`…): a video call on Technas Chat. Default false. */
  canShow?: boolean;
  /** The id of the call. Default "essai". */
  call?: string;
  /** Seconds since the call started (`camera.at`, `microphone.at`, `interrupted.at`, `image.at`). Default 0. */
  at?: number;
  /** The number of the turn. Default 1. */
  turn?: number;
  /** Seconds since the call started, whole. Default: `at`, rounded down. */
  elapsed?: number;
}

/** The options of `bot.testCallMicrophone`: the same as for the camera. */
export type TestCallMicrophoneOptions = TestCallCameraOptions;

/** The options of `bot.testCallInterrupted`: the same as for the camera. */
export type TestCallInterruptedOptions = TestCallCameraOptions;
/** The options of `bot.testCallStream`. `state` is the memory of the conversation, as in every try. */
export type TestCallStreamOptions = Omit<TestCallCameraOptions, "at"> & {
  /** With `DISCONNECTED` and `STOPPED` only: why, a `CallStreamEnd` constant. */
  reason?: CallStreamEndName | null;
  /** With `DISCONNECTED` and `STOPPED` only: how many seconds your server read. 0 when you set nothing. */
  duration?: number | null;
  /** With `CONNECTED` only: your server came back after a cut. */
  resumed?: boolean;
};

export interface TestCallVideoOptions extends TestCallCameraOptions {
  /** The width of the image in pixels. Default: read in the file. */
  width?: number;
  /** The height of the image in pixels. Default: read in the file. */
  height?: number;
}

export interface TestDueOptions extends TestHookOptions {
  /** true plays a reminder in a call that can show an image (`due.canShow`): a video call on Technas Chat. Default false. */
  canShow?: boolean;
  /** Its place in the chain, 1 to 100. Default 1. */
  attempt?: number;
  /** The key it was asked with (`due.key`). Default null. */
  key?: string | null;
  /** 0, or 1 and 2 to play it as Technas plays it again after a failure (`due.retry`). Default 0. */
  retry?: number;
  /** False plays it as WhatsApp's 24 hours over: the handler runs, nothing is sent, `.state` is kept. Default true. */
  canReply?: boolean;
  /** Why it cannot reply: a `Blocked` constant (sets `canReply` false). Default null, or `Blocked.WINDOW_CLOSED` with `canReply: false`. */
  blocked?: BlockedName | null;
  /** Seconds it is played after its moment. Default 0. */
  late?: number;
  /** The id of the message that started the chain (`due.origin`), or null. Default "essai". */
  origin?: string | null;
  /** The id of the reminder. Default "essai". */
  task?: string;
  /** `Channel.CALL`: the person is still on the call that asked it (`due.onCall`). Default `Channel.WHATSAPP`. */
  channel?: WrittenChannel | "call";
  /** The id of that call (`due.callId`), with `channel: Channel.CALL`. Default "essai". */
  call?: string;
}

export interface TestCallbackOptions extends TestHookOptions {
  /** true plays a return address in a call that can show an image (`result.canShow`): a video call on Technas Chat. Default false. */
  canShow?: boolean;
  /** What `ctx.callback({ data })` gave. Default null. */
  data?: unknown;
  /** True plays an address nobody called in time: give a null body. Default false. */
  expired?: boolean;
  /** Its place in the chain, 1 to 100. Default 1. */
  attempt?: number;
  /** The key it was asked with (`result.key`). Default null. */
  key?: string | null;
  /** 0, or 1 and 2 to play it as Technas plays it again after a failure (`result.retry`). Default 0. */
  retry?: number;
  /** False plays it as WhatsApp's 24 hours over: the handler runs, nothing is sent, `.state` is kept. Default true. */
  canReply?: boolean;
  /** Why it cannot reply: a `Blocked` constant (sets `canReply` false). */
  blocked?: BlockedName | null;
  /** The id of the message that started the chain (`result.origin`), or null. Default "essai". */
  origin?: string | null;
  /** The id of the return address. Default "essai". */
  task?: string;
  /** `Channel.CALL`: the person is still on the call that asked it (`result.onCall`). Default `Channel.WHATSAPP`. */
  channel?: WrittenChannel | "call";
  /** The id of that call (`result.callId`), with `channel: Channel.CALL`. Default "essai". */
  call?: string;
}

export interface TestLimitOptions extends TestHookOptions {
  /** The id of the choice the person picked. Default null. */
  choice?: string | null;
  /** The limit past which the message is. Default `Period.DAY`. */
  per?: LimitPeriod;
  /** The messages counted in the period. Default: the limit. */
  count?: number | null;
  /** The first refusal of the period. Default true. */
  first?: boolean;
}
export interface TestLimitNearOptions extends TestCallOptions {
  /** The limit of calls (`calls: true`) or of minutes (`callMinutes: true`). Default: the first one declared. */
  calls?: boolean;
  callMinutes?: boolean;
  /** Default `Period.DAY`. */
  per?: LimitPeriod;
  /** Default `LimitScope.USER`; `LimitScope.BOT` for a `PerBot`. */
  scope?: LimitScopeCode;
}
export interface TestCallLimitOptions extends TestLimitNearOptions {
  /** What was counted in the period. Default: the limit. */
  count?: number | null;
  /** The first refusal of the period. Default true. */
  first?: boolean;
  /** False plays it as WhatsApp's 24 hours over: the handler runs, `.sent` is false. Default true. */
  window?: boolean;
}

export interface TestStatusOptions extends TestHookOptions {
  /** What `.track(key)` gave (`status.key`). Default null. */
  key?: string | null;
  /** When WhatsApp saw it: a Date, or seconds since 1970. Default: `now`. */
  at?: Date | number;
  /** When Technas sent the message: a Date, or seconds since 1970. Default: `now`. */
  sentAt?: Date | number;
  /** The id WhatsApp gave the message. Default "wamid.test". */
  messageId?: string;
  /** With `StatusKind.FAILED` only: WhatsApp's code, e.g. 131047. */
  errorCode?: number | null;
  /** With `StatusKind.FAILED` only: WhatsApp's short reason. */
  errorTitle?: string | null;
}

export interface TestCallKeysOptions extends TestCallSpeechOptions {
  /** The caller SAID a choice of the menu. */
  spoken?: boolean;
  /** Nobody answered: the menu made its default choice. */
  silent?: boolean;
  /** How the keys came to an end. Default `KeysEnd.TERMINATOR` (the caller pressed #). */
  end?: KeysEndName;
}

export interface TestCallEndOptions extends TestCallOptions {
  /** Default "hangup". */
  reason?: CallEndReason;
  /** Seconds the call lasted. Default 0. */
  duration?: number;
  /** Default 0. */
  turns?: number;
  /** Default `[]`. */
  transcript?: ReadonlyArray<Line | { who: "caller" | "bot"; text: string }>;
}

export interface TestToolCallOptions extends TestHookOptions {
  /** What the person asked. Default "". */
  text?: string;
}

export interface TestAfterReplyOptions extends TestHookOptions {
  /** What the person asked. Default "". */
  question?: string;
  /** The tools the AI called. Default `[]`. */
  tools?: string[];
}

export interface TestUnknownOptions extends TestHookOptions {
  /** Default "unknown". */
  reason?: UnknownReason;
}

export interface TestToolOptions {
  /** What `ctx.track` gives. Default `Track.PRODUCTION`. */
  track?: TrackName;
  /** What `ctx.technas` is during the test: a fake client, so that nothing is called. */
  technas?: object;
  /** What `ctx.settings` holds, over the defaults of the bot: `{ images: "couleur" }`. An unknown setting or a value not allowed throws `SettingError`. */
  settings?: Record<string, SettingValue>;
  /** What `ctx.profile` holds: what the bot keeps of this person. Default `{}`. Not an object, or a key `get` or `clear`: `ProfileError`. */
  profile?: State;
  secrets?: Record<string, string>;
  sender?: string;
  log?: (...values: unknown[]) => void;
}

/** The function Technas calls for each event. It also knows its bot. */
export interface Handle {
  (event: Record<string, unknown>, ctx?: object): Promise<Record<string, unknown>>;
  readonly bot: Bot;
}

/**
 * The code of a bot hosted by Technas. Declare what it does with `onMessage`, `onMedia`, `onChoice` and
 * `tool`, voice calls with `onCallStart`, `onCallSpeech` and `onCallEnd`, the steps around the Technas AI
 * with `beforeReply`, `onToolCall`, `afterReply`, `onUnknown` and `instructions`, then end the file with
 * `export const handle = bot.handle;`.
 */
export declare class Bot {
  /** The identifier of the bot on your account: what `technas deploy` puts in service, and what a flow names. Never shown to people. */
  readonly name: string;
  readonly fallback: string | undefined;
  readonly timeout: number;
  readonly timezone: string;
  readonly language: string;
  readonly network: readonly string[];
  /** True when the whole SDK travels with the code and `ctx.technas` is there. */
  readonly sdk: boolean;
  /** The function Technas calls for each event. Already bound: `export const handle = bot.handle;`. */
  readonly handle: Handle;
  /** True when the bot was built with `{ media: true }`. */
  readonly media: boolean;
  /** Who is told when the bot hands a conversation over, or null: the owner of the account is told. */
  readonly team: Team | null;
  /** Who answers a voice call: a `Calls` constant, or null when `calls` was left out. */
  readonly calls: CallsMode | null;
  /** The settings the bot declares: what `ctx.settings` reads, changed with `technas settings set`. */
  readonly settings: readonly Setting[];
  /** The AI model of the bot: its name, the `Setting` that holds it, or null. */
  readonly model: string | Setting | null;
  /** Where people write to this bot (`new Bot(name, { channels: [...] })`): `[Channel.WHATSAPP]` unless you say otherwise. */
  readonly channels: readonly WrittenChannel[];
  /** True when files reach this bot: it has `onMedia`, or it was built with `{ media: true }`. */
  readonly receivesMedia: boolean;
  /** The names of the tools declared, in order. */
  readonly tools: string[];
  /** True when `bot.instructions(...)` was called. */
  readonly hasInstructions: boolean;

  /**
   * @param name the identifier of the bot on your account: a lowercase letter, then 1 to 31 lowercase letters,
   *   digits or underscores. It is the name of `technas deploy/invoke/logs/remove <name>` and the one a flow names
   *   (`"fonction": "<name>"`); the people who write never see it. Changing it then deploying creates ANOTHER
   *   bot: the old one stays in service, with its secrets and its memory.
   * @throws BotError `invalid_bot` when the name or an option is wrong
   */
  constructor(name: string, options?: BotOptions);

  /** What the bot does when a person writes. One handler per bot. */
  onMessage(handler: MessageHandler): this;
  /**
   * What the bot does when a person sends a file: a photo, a voice note, a video, a document, a sticker.
   * `message.media` is the file, `message.text` its caption. A file that could not come arrives in
   * `onMessage`: `message.media` is null and `message.mediaRefused` says why. Without it, a file reaches `onMessage`
   * only when the bot is built with `{ media: true }`.
   */
  onMedia(handler: MessageHandler): this;
  /**
   * A reminder asked with `ctx.later` is due. Answers like `onMessage`, or returns nothing to send nothing; may call
   * `ctx.later` again. One per bot; needs `onMessage`. Asked during a call and the person is still on the line
   * (`due.onCall`): the voice says the texts returned (a Say works too), links, files and choices leave by message.
   */
  onDue(handler: DueHandler): this;
  /** Declare the referral programme of this bot (one per bot): each person gets a link, the milestone rewards both. */
  referral(programme: Referral): Referral;
  /**
   * Let a person link the channels they write on into one account: your code proposes it (`ctx.account.proposeLink()`) and
   * recognises the person everywhere (`ctx.account.id`). Technas writes the messages and checks the code. Needs two
   * channels and `onMessage`. Opened bot by bot: until then `ctx.account.available` is false.
   */
  linkAccounts(): this;
  /** People who link their channels, played here with no network: `const play = await bot.testLinking()`. */
  testLinking(): Promise<import("./linking.mjs").LinkingRehearsal>;
  /**
   * Declare the credits of this bot (`technas/credits`): what each activity costs, the packs sold, the free uses. Each
   * turn then reads `ctx.credits`. Declares the setting of the prices (`credits_prix`). Once per bot.
   */
  credits(declared: import("./credits.mjs").Credits): import("./credits.mjs").Credits;
  /** Declare what this bot sells (`technas/sales`). `support` and `terms` are required for Telegram Stars. Once per bot. */
  sell(products: readonly import("./sales.mjs").Product[], options?: { support?: string | null; terms?: string | null }): this;
  /** A payment in Telegram Stars is received: deliver here, once per `sale.id`. Answers like `onMessage`, or returns nothing. */
  onPaid(handler: (sale: import("./sales.mjs").Sale, ctx: Context) => MaybePromise<Reply | string | null | undefined | void>): this;
  /** A payment in Telegram Stars was given back: take back what `onPaid` gave. */
  onRefunded(handler: (sale: import("./sales.mjs").Sale, ctx: Context) => MaybePromise<Reply | string | null | undefined | void>): this;
  /** Play a payment in Telegram Stars, without money: `bot.testPaid("exam", { data })`, or `bot.testPaid(asked.reply.payment)`. */
  testPaid(product: string | PaymentAsked, options?: TestSaleOptions): Promise<DueResult>;
  testRefunded(product: string | PaymentAsked, options?: TestSaleOptions): Promise<DueResult>;
  /** Declare the listing of this bot (`technas/listing`): what a store shows of it. Once per bot. A listing is born a draft. */
  listing(declared: import("./listing.mjs").Listing): import("./listing.mjs").Listing;
  /** `listing`, in French. */
  fiche(declared: import("./listing.mjs").Listing): import("./listing.mjs").Listing;
  /** A reward of the referral programme falls, for the person of this run; its reply is their message. Needs `referral` and `onMessage`. */
  onReferralReward(handler: ReferralRewardHandler): this;
  /**
   * A return address asked with `ctx.callback` was called by your server, or expired (`result.expired`). Answers like
   * `onDue`, or returns nothing to send nothing; may call `ctx.later` and `ctx.callback` again. One per bot; needs
   * `onMessage`. Asked during a call: said while the person is still on the line (`result.onCall`), as for `onDue`.
   */
  onCallback(handler: CallbackHandler): this;
  /**
   * Runs this function on a schedule, with nobody behind it:
   * `bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: "morning" }, async (run, ctx) => { … })`.
   * It receives a `ScheduledRun` and returns nothing; `ctx.db`, `ctx.settings` and the secrets work, `ctx.state` does
   * not (nobody); `ctx.send(number, reply)` writes to people whose 24 hours of WhatsApp are open. `name`: 1 to 32 of
   * a-z 0-9 _, the name of the function when it has one. 5 tasks per bot, each 15 minutes apart at least. Technas plays
   * each run once, again twice after a failure (`run.retry`), and does not catch up a run missed by more than an hour.
   */
  onSchedule(schedule: Schedule, handler: ScheduleHandler): this;
  onSchedule(schedule: Schedule, options: { name?: string }, handler: ScheduleHandler): this;
  /** The scheduled tasks of this bot, by name: `{ morning: Schedule }`. */
  readonly schedules: Readonly<Record<string, Schedule>>;
  /**
   * WhatsApp says what became of a message sent with `.track(key)`: `bot.onStatus(handler)` receives the four kinds,
   * `bot.onStatus([StatusKind.READ, StatusKind.FAILED], handler)` only those (fewer runs). The handler returns nothing:
   * nothing is sent; keep what you learn in `ctx.state`. `READ` may never come (read receipts off): never wait for it.
   * One per bot; needs `onMessage`.
   */
  onStatus(handler: StatusHandler): this;
  /**
   * A WhatsApp number, an Instagram account or a Facebook page was just connected to this bot with a link (`t.functions.channels.link`).
   * The handler returns nothing: nobody wrote. Needs `Channel.INSTAGRAM` or `Channel.MESSENGER` in `channels`. One per bot.
   */
  /** A conversation joined or left an account (`bot.linkAccounts()`): update your database here, return nothing. */
  onAccountChange(handler: (change: AccountChange, ctx: Context) => void | Promise<void>): this;
  /** Play one change here. `account`: what `ctx.account` says after it, as in `testMessage`. */
  testAccountChange(kind?: AccountChangeKind, options?: { channel?: ChannelName; accountId?: string; account?: true | readonly ChannelName[] | object; sender?: string;
    state?: State; profile?: Record<string, unknown>; secrets?: Record<string, string>; now?: Date; log?: (...values: unknown[]) => void; technas?: object;
    settings?: Record<string, unknown> }): Promise<AccountChangeResult>;
  onChannelConnected(handler: (connected: ChannelConnected, ctx: Context) => void | Promise<void>): this;
  /** Plays an account that was just connected with a link, here. Nothing is connected, nothing is sent. */
  testChannelConnected(channel?: "instagram" | "messenger" | "whatsapp", options?: { accountId?: string; accountName?: string; reference?: string | null; state?: State;
    secrets?: Record<string, string>; now?: Date; log?: (...values: unknown[]) => void; technas?: object; settings?: Record<string, unknown> }): Promise<ChannelConnectedResult>;
  /**
   * How long Technas waits for the person to stop typing, then hands the bot their messages ONCE (`message.texts`,
   * `message.medias`): `bot.groupBursts(new BurstGrouping({ waitS: 3 }))`. Without the call, 2.5 seconds.
   */
  groupBursts(grouping: { readonly waitS: number }): this;
  /**
   * The countries the bot serves: `bot.countries(new Allowed(Country.TG), { refusalMessage: new CountryMessage("…{country}…") })`.
   * A refused country gets the apology of Technas (its name in the person's language, once a day) unless you give yours,
   * or `CountryMessage.silent()`.
   */
  countries(...rules: Array<{ readonly countries?: readonly string[]; readonly eur?: number } | { refusalMessage?: CountryMessage; message?: { toWire(): object } }>): this;
  /** `bot.countries` in French: `bot.pays(new Autorises(Pays.TG), { messageDeRefus: new MessageDePays("…{pays}…") })`. */
  pays(...regles: Array<{ readonly countries?: readonly string[]; readonly euros?: number } | { messageDeRefus?: CountryMessage; message?: { toWire(): object } }>): this;
  /**
   * The limits you put on the bot, rules first, options last: `bot.limits(new PerUser({ calls: 3, per: Period.DAY }),
   * new PerBot({ callMinutes: 2000, per: Period.MONTH }), new MaxCallDuration({ minutes: 10 }), { callAlerts: [80, 95],
   * callMessage: new LimitMessage("See you {reprise}.") })`. `{ message }`: the text past a limit of messages.
   */
  limits(...rules: Array<PerUser | PerBot | MaxCallDuration | { message?: LimitMessage; abuseMessage?: LimitMessage; messageAntiAbus?: LimitMessage;
    callAlerts?: readonly number[]; callMessage?: LimitMessage }>): this;
  /** A message or a call went past a limit: return what the person gets (a `Reply`), or nothing. One per bot. */
  onLimit(handler: LimitHandler): this;
  /** A limit of calls crossed an alert of `bot.limits(..., { callAlerts })`. Nothing is sent to anybody. Needs `callAlerts`. */
  onLimitNear(handler: LimitNearHandler): this;
  /** `bot.groupBursts` in French: `bot.regrouper(new Regroupement({ attenteS: 3 }))`. */
  regrouper(regroupement: { readonly waitS: number }): this;
  /**
   * How a keypad entry ends during a call, and the sound of a key: `bot.keypad(new Keypad({ maxKeys: 1 }))` for a menu or a
   * quiz (one key is the answer, at once). Without it: #, 3 seconds without a key or 32 keys. Once per bot.
   */
  keypad(keypad: Keypad): this;
  /** `bot.keypad` in French: `bot.clavier(new Clavier({ touchesMax: 1 }))`. */
  clavier(clavier: Keypad): this;
  /**
   * The personalities a person can pick (1 to 8 `Persona`). `default`: the one used before any pick (the first when left
   * out). `live`: a pick made during a call changes the way of speaking at once. Once per bot.
   */
  personas(...given: [Persona, ...Persona[]]): this;
  personas(...given: [Persona, ...Persona[], { default?: string | Persona; live?: boolean }]): this;
  /** The `Persona` of the person of `ctx`: their pick, else the default; null without personas. */
  personaOf(ctx: Context): Persona | null;
  /** A written question with one button per persona (a list beyond 3). Keep the pick with `ctx.choosePersona(message.choice)`. */
  personaQuestion(text: string): Reply;
  /**
   * The same choice on a call: a `Menu` with one key per persona, read with `return bot.personaMenu("…").say()`.
   * `options`: those of a `Menu`, whose ready sentences are French by default (`{ language: Language.EN }`).
   */
  personaMenu(intro?: string, options?: MenuOptions): Menu;
  /** The persona of the key typed on a call after `bot.personaMenu` (1, 2, 3…), or null. */
  personaForKey(keys: string): Persona | null;
  /** What Technas reads from `ctx.db` as soon as it answers a call (1 to 3 `Preload`). Once per bot. */
  preload(...preloads: [Preload, ...Preload[]]): this;
  onStatus(kinds: readonly StatusKindName[], handler: StatusHandler): this;
  /** The kinds `bot.onStatus([...], …)` named; empty when it receives all four. */
  readonly statusKinds: readonly StatusKindName[];
  /** What the bot does when the person picks this choice. A choice without a handler reaches `onMessage`. */
  onChoice(id: string, handler: MessageHandler): this;
  /**
   * A tool the AI of a flow may call. The handler receives the arguments, checked and typed, then ctx.
   * It returns a text, an object (one of your own classes is written with its fields), a list, or a `ToolResult`. 8 tools at most.
   *
   * @throws ToolError when the name, the description or a parameter is wrong
   */
  tool<P extends Params = {}>(name: string, definition: ToolDefinition<P>,
    handler: (args: Args<P>, ctx: Context) => ToolContent | number | boolean | ToolResult | Promise<ToolContent | number | boolean | ToolResult>): this;

  /**
   * A person calls the number: what the voice says first. A Say (or a string) of 3 to 400 characters,
   * nothing else. Without it the voice says the greeting of Technas. Needs `onCallSpeech`.
   * Voice calls are opened account by account by Technas.
   *
   * @throws BotError `invalid_bot` when set twice, or when the timeout of the bot is over 6 seconds
   */
  onCallStart(handler: CallStartHandler): this;
  /**
   * The caller just said something: what the voice answers. Return a Say (or a string) on every path:
   * a call is never silent. `ctx.state` is the same memory as the written messages of this person.
   */
  onCallSpeech(handler: CallSpeechHandler): this;
  /**
   * The caller pressed keys on the phone: what the voice answers. `turn.keys` ("1234", without the # that
   * ends it), `turn.end` (a `KeysEnd` constant), `turn.digits`. Return a Say (or a string) on every path.
   * With `calls: Calls.AI` your code answers the keys and our AI says your sentence; otherwise it needs
   * `onCallSpeech`. Without it, the keys are not asked for.
   */
  onCallKeys(handler: CallKeysHandler): this;
  /**
   * An image of the camera of the caller, during a VIDEO call: `bot.onCallVideo({ every: 5 }, (image, ctx) => { ... })`,
   * or `bot.onCallVideo(handler)` for an image every 5 seconds. `every`: whole seconds between two images, 1 to 60.
   * A video call only, on a channel that carries the camera (Technas Chat today), when the person agreed before the
   * call that the bot sees their camera. One image at a time: the next one is skipped while your function has not
   * returned. Return nothing, a Say (the voice says it) or `new Say("…").hangup()`. The image is personal data: never
   * log it, never keep it in `ctx.state`. Needs `onCallSpeech`, or `calls: Calls.AI`.
   */
  onCallVideo(handler: CallVideoHandler): this;
  onCallVideo(options: { every?: number }, handler: CallVideoHandler): this;
  /**
   * The caller turned the camera off (`camera.on` is false) or back on (true) during a VIDEO call; `camera.at`: seconds
   * since the call started. It is not a turn of the conversation. Return nothing, a Say (the voice says it) or
   * `new Say("…").hangup()`. Needs `onCallSpeech`, or `calls: Calls.AI`; it does not need `onCallVideo`.
   */
  onCallCamera(handler: CallCameraHandler): this;
  /**
   * The caller muted the microphone (`microphone.on` is false) or opened it again (true), during any call, audio or
   * video; `microphone.at`: seconds since the call started. It is not a turn of the conversation, and while the
   * microphone is muted no `onCallSpeech` comes. Return nothing, a Say (the voice says it) or `new Say("…").hangup()`.
   * Needs `onCallSpeech`, or `calls: Calls.AI`; it needs nothing of the camera.
   */
  onCallMicrophone(handler: CallMicrophoneHandler): this;
  /**
   * The caller cut the assistant off, by speaking over it or with a key (its voice, a sentence of the bot, or the sound
   * your server sends on the live stream); `interrupted.at`: seconds since the call started. Never during the
   * announcement. It is not a turn of the conversation: what the caller says next comes to `onCallSpeech`. Return
   * nothing, a Say (the voice says it) or `new Say("…").hangup()`. Needs `onCallSpeech`, or `calls: Calls.AI`; it
   * needs neither the live stream nor the camera.
   */
  onCallInterrupted(handler: CallInterruptedHandler): this;
  /**
   * Your server connected to the live stream of the call, left it, another client was refused, or a person stopped it:
   * `change.state` (`CallStreamState`), `change.reason` (`CallStreamEnd`), `change.duration`, `change.resumed`;
   * `change.stream.close()` ends the stream. Technas has already told the caller, with its own sentence: what you return
   * comes after, it neither replaces it nor delays it. Return nothing, a Say (the voice says it) or
   * `new Say("…").hangup()`. Needs `callStream`.
   */
  onCallStream(handler: CallStreamHandler): this;
  /**
   * Asks for the live stream of each call, read by YOUR server while the call is on: the sound of the caller
   * (`audio`, true when you set nothing) and, in a video call on Technas Chat whose caller agreed, the images of the
   * camera (`video`, false; `fps` a second, 1 to 15, 5 when you set nothing). At least one of the two. `bot.onCallStart`
   * then receives `call.stream` (`url`, `secret`), which your code gives to your server (`technas/stream`).
   * The caller is always told, by Technas: when your server connects, a short sound, then a sentence in the language of the
   * call; no byte leaves before its end. The announcement is mandatory. `announce` is obsolete: accepted
   * with a warning, never said; your bot can speak in its greeting. Called once. Needs `onCallStart`.
   *
   * `sendAudio`, `sendVideo` (false): your server may also SEND on the same connection, sound played as the voice of
   * the assistant (`stream.sendAudio`, `stream.flush`) and images shown as its video (`stream.sendVideo`, in a video
   * call on Technas Chat); `call.stream.send` says what Technas grants for each call.
   *
   * `audio` is true when you leave it out, with `sendAudio` too: the bot then listens, and the caller hears the
   * announcement. A bot whose server only talks writes `{ audio: false, sendAudio: true }`, in full.
   *
   * `interruptible` (true), with `sendAudio`: when the caller cuts in, Technas drops the sound your server sent that was
   * not played yet and your reader receives an `Interrupted` frame. `interruptible: false` keeps that sound playing;
   * the frame still comes, and `stream.flush()` still works. Refused without `sendAudio: true`.
   */
  /**
   * Says that this bot shows images in its video calls: `new Say("…").show(url)` then works, without a server and
   * without a stream. Technas says `canShow` in each event of a call: true in a video call on Technas Chat, false in
   * an audio call, on WhatsApp and on a phone number, where `.show(…)` is ignored without an error. Needs a handler of
   * a call. Not open on every Technas yet: where it is not, the deploy is refused.
   */
  callShow(): this;
  /**
   * Says that this bot also answers in the groups of Technas Chat. In a group it receives only what is written to it
   * (a mention, an answer to one of its messages, a tap on one of its buttons), and `message.group` says where. Needs
   * `Channel.TECHNAS_CHAT` in `channels` and a handler of messages. Off without this line. Not open on every Technas
   * yet: where it is not, the deploy is refused.
   */
  groupChats(): this;
  /**
   * Says that an admin of a group may invite this bot to the call of the group, on Technas Chat. `call.group`,
   * `call.participants` and `turn.speaker` then say where and who; `say.listenTo(participant)` gives the turn. Needs
   * `bot.groupChats()` and `bot.onCallSpeech`. Off without this line. Not open on every Technas yet: where it is not,
   * the deploy is refused.
   */
  groupCalls(): this;
  callStream(options?: { audio?: boolean; video?: boolean; fps?: number; /** @deprecated Accepted with a warning, never said: your bot can speak in its greeting. */ announce?: string; sendAudio?: boolean; sendVideo?: boolean; interruptible?: boolean }): this;
  /**
   * Declares the menu of this bot, with its sub-menus, once, for writing and for calls (`technas/menus`).
   * `written` (true): any message opens it without `onMessage`, else only the `words` (["menu"]). `calls` (false): true, or a `CallSettings`.
   */
  menu(tree: MenuTree, options?: { written?: boolean; calls?: boolean | CallSettings; words?: readonly string[] }): this;
  /**
   * The call is over: `call.reason` says why ("silence" after a long silence). Return a Reply (or a string)
   * to send up to 3 texts and links on WhatsApp, or nothing. Needs `onCallSpeech`.
   */
  onCallEnd(handler: CallEndHandler): this;
  /**
   * Before the Technas AI answers a message. Return a Reply (or a string) and the bot answers: the AI is
   * not called, no AI credit is spent. Return nothing and the AI answers.
   */
  beforeReply(handler: BeforeReplyHandler): this;
  /**
   * The Technas AI is about to call a tool: yours, or one of a Technas connector. Return `call.allow()`,
   * `call.deny("...")` or `call.replace({ ... })`; nothing allows. When this code fails, the tool is NOT called.
   */
  onToolCall(handler: ToolCallHandler): this;
  /** The Technas AI has written its answer. Return a Reply (or a string) to send in its place, or nothing. */
  afterReply(handler: AfterReplyHandler): this;
  /**
   * The Technas AI does not answer (`message.reason`). Return a Reply (or a string) and the bot takes over,
   * or nothing and the handoff of Technas is sent.
   */
  onUnknown(handler: UnknownHandler): this;
  /**
   * Instructions for the Technas AI, ADDED after the rules of Technas: tone, what to say, what never to say.
   * They never replace the rules of Technas, which are not shown and cannot be changed. Once per bot,
   * 1 to 2,000 characters.
   *
   * @throws BotError `invalid_bot` when empty, too long, or set twice
   */
  instructions(text: string): this;

  /**
   * What `technas deploy` sends with the code. Built from this object: you write none of it by hand.
   *
   * @throws BotError `invalid_bot` when the bot does nothing, or has `onCallStart`, `onCallKeys`, `onCallVideo`, `onCallCamera`, `onCallMicrophone`, `onCallInterrupted`, `onCallStream` or `onCallEnd` without `onCallSpeech`
   *   (and without `calls: Calls.AI`), or `onCallStream` without `callStream`
   */
  manifest(): BotManifest;
  /**
   * What `ctx.identity` answers in the turns you play here (in memory): nobody is verified until you say so.
   * `bot.testIdentity.verify("KPODAR Akossiwa")`, `.review()`, `.reject()`, `.withdraw()`; `.started`; `.closed = true`.
   */
  readonly testIdentity: MemoryIdentity;
  /**
   * The database the turns you play here share (`ctx.db`), in memory, with the rules and the limits of Technas:
   * `await bot.testDb.collection("sessions").find()`, `bot.testDb.clear()`, `bot.testDb.now` moves its clock.
   */
  readonly testDb: MemoryDatabase;
  /**
   * What the turns you play here keep with `ctx.media.put`: `bot.testFiles.stored`, `bot.testFiles.dataOf(link)`,
   * `bot.testFiles.clear()`.
   */
  readonly testFiles: MemoryFiles;
  /** Plays a message on this machine, as the channel would: no network, no key, nothing sent. */
  testMessage(text?: string, options?: TestMessageOptions): Promise<MessageResult>;
  /**
   * Plays a message that carries a file of this machine: `await bot.testMedia("./photo.jpg", { caption: "Ma facture" })`.
   * Nothing is downloaded: `message.media.download()` reads the file itself.
   */
  testMedia(path: string, options?: TestMediaOptions): Promise<MessageResult>;
  /** Calls a tool on this machine, as the AI would. Wrong arguments throw `ToolError`. */
  testTool(name: string, args?: Record<string, unknown>, options?: TestToolOptions): Promise<ToolResult & { readonly profile: State }>;
  /** Plays the start of a call on this machine: no network, no key, no call. `.say` is the greeting. */
  testCallStart(options?: TestCallOptions & { stream?: CallStream }): Promise<Spoken>;
  /** Plays one turn of a call: the caller says `text`. `.say` is what the voice answers; pass `.state` to the next turn. */
  testCallSpeech(text?: string, options?: TestCallSpeechOptions): Promise<Spoken>;
  /** Plays keys the caller pressed: `bot.testCallKeys("1234", { end: KeysEnd.TERMINATOR })`. `.say` is what the voice answers. */
  testCallKeys(keys?: string, options?: TestCallKeysOptions): Promise<Spoken>;
  /**
   * Plays one image of the camera of the caller: `await bot.testCallVideo(readFileSync("face.jpg"), { at: 12.5 })`, or the path
   * of a JPEG of this machine. `.say` is null when the bot only looked. No call is placed and no camera is opened.
   */
  testCallVideo(image: Uint8Array | string, options?: TestCallVideoOptions): Promise<Watched>;
  /** Plays the caller turning the camera off (`false`) or back on (`true`): `await bot.testCallCamera(false, { at: 12.5 })`. `.say` is null when the bot says nothing. */
  testCallCamera(on: boolean, options?: TestCallCameraOptions): Promise<Watched>;
  /** Plays the caller muting the microphone (`false`) or opening it again (`true`): `await bot.testCallMicrophone(false, { at: 12.5 })`. `.say` is null when the bot says nothing. */
  testCallMicrophone(on: boolean, options?: TestCallMicrophoneOptions): Promise<Watched>;
  /** Plays the caller cutting the assistant off: `await bot.testCallInterrupted({ at: 12.5 })`. `.say` is null when the bot says nothing. */
  testCallInterrupted(options?: TestCallInterruptedOptions): Promise<Watched>;
  /** Plays a change of the live stream: `await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 })`. `.say` is null when the bot says nothing, `.closesStream` true when it ended the stream. */
  testCallStream(state?: CallStreamStateName, options?: TestCallStreamOptions): Promise<Watched>;
  /** Plays a reminder asked with `ctx.later`, without waiting: `bot.testDue({ job: "a1" }, { attempt: 2, key: "report", retry: 1, canReply: false })`. */
  testDue(data?: unknown, options?: TestDueOptions): Promise<DueResult>;
  /** Plays a return address called by your server, without a server: `bot.testCallback({ ok: true }, { data: { job: "a1" } })`, or `bot.testCallback(null, { expired: true })`. */
  testCallback(body?: unknown, options?: TestCallbackOptions): Promise<CallbackTurn>;
  /** Plays a message past a limit of messages: `bot.testLimit("encore", { per: Period.DAY, first: false })`. `.reply`, `.sent`, `.granted`. */
  testLimit(text?: string, options?: TestLimitOptions): Promise<LimitTurn>;
  /** Plays a call refused by a limit of calls: `bot.testCallLimit({ callMinutes: true, per: Period.MONTH })`. */
  testCallLimit(options?: TestCallLimitOptions): Promise<LimitTurn>;
  /** Plays an alert before a limit of calls: `bot.testLimitNear(80, { per: Period.MONTH })`, one of `callAlerts` (the first by default). */
  testLimitNear(percent?: number | null, options?: TestLimitNearOptions): Promise<LimitNearTurn>;
  testLimitNear(options: TestLimitNearOptions): Promise<LimitNearTurn>;
  /** Plays a status of a tracked message: `bot.testStatus(StatusKind.READ, { key: "q1" })`. A kind `onStatus` does not name throws. `.state`, `.logs`, `.wire`. */
  testStatus(kind?: StatusKindName, options?: TestStatusOptions): Promise<StatusResult>;
  /**
   * Plays a run of a scheduled task: `await bot.testSchedule("morning")` (the only task when the name is left out),
   * `{ at, retry, late }`. `.run`, `.sends` (what `ctx.send` asked), `.logs`, `.wire`. `ctx.db` is `bot.testDb`.
   */
  testSchedule(name?: string | null, options?: TestScheduleOptions): Promise<ScheduleResult>;
  testSchedule(options: TestScheduleOptions): Promise<ScheduleResult>;
  /** Plays the end of a call. `.reply` is what is sent after it, or null. */
  testCallEnd(options?: TestCallEndOptions): Promise<AfterCall>;
  /** Plays `beforeReply`: a person writes `text` to the AI. `.passed` is true when the AI would answer. */
  testBeforeReply(text?: string, options?: TestHookOptions): Promise<Hooked>;
  /** Plays `onToolCall`: the AI wants to call `tool` with `args`. `.decision` is "allow", "deny" or "replace". */
  testToolCall(tool: string, args?: Record<string, unknown>, options?: TestToolCallOptions): Promise<Guarded>;
  /** Plays `afterReply`: the AI wrote `reply`. `.passed` is true when its answer leaves as it is. */
  testAfterReply(reply?: string, options?: TestAfterReplyOptions): Promise<Hooked>;
  /** Plays `onUnknown`: the AI does not answer `text`. `.passed` is true when the handoff of Technas is sent. */
  testUnknown(text?: string, options?: TestUnknownOptions): Promise<Hooked>;
}

/** `Language` in French. */
export declare const Langue: typeof Language;
/** `Period` in French. */
export declare const Periode: typeof Period;
/** `LimitScope` in French. */
export declare const Portee: typeof LimitScope;
