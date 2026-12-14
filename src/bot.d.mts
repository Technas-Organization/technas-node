// `technas/bot`: write the code of your WhatsApp bot with objects. No JSON, no magic string.
//
//   import { Bot, Reply, t } from "technas/bot";
//   const bot = new Bot("suivi_commande", { fallback: "Un conseiller vous répond dans un instant." });
//   bot.onMessage((message, ctx) => Reply.text(`Commande ${message.text} : en préparation.`));
//   export const handle = bot.handle;
//
// Voice calls: bot.onCallStart, bot.onCallSpeech, bot.onCallEnd, with Say.
// Around the Technas AI: bot.beforeReply, bot.onToolCall, bot.afterReply, bot.onUnknown, bot.instructions.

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
  /** Choices under one question: 3. */
  choices: number;
  /** Characters of the question above the choices: 1,000. */
  choicesTextLength: number;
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
  /** Hosts declared in `network`: 20. */
  hosts: number;
  /** Bytes of the conversation state, as JSON: 4,096. Kept one day. */
  stateBytes: number;
  /** Bytes of one answer, as JSON: 65,536. */
  responseBytes: number;
  /** Characters of what the voice says in one turn of a call: 600. */
  sayLength: number;
  /** Characters of the greeting of a call: 3 to 400. */
  greetingMin: number;
  greetingLength: number;
  /** WhatsApp messages (texts and links) sent during a call turn, or after the call: 3. */
  callActions: number;
  /** Characters of the reason given to the AI when a tool call is denied: 300. */
  denyLength: number;
  /** Characters of the instructions added to those of the Technas AI: 2,000. */
  instructionsLength: number;
  /** Seconds one run may take, at most, for a bot that answers calls or steps in around the AI: 6. */
  hooksTimeoutMax: number;
}>;

// ---- Errors --------------------------------------------------------------------------------------

export type BotErrorCode = "invalid_bot" | "invalid_event" | "no_handler" | "invalid_reply" | "invalid_tool" | "invalid_state" | "missing_secret"
  | "sdk_off" | "sdk_missing";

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

/** What a person wrote to the bot. Read only. */
export declare class Message {
  /** The id WhatsApp gave to this message, or null. */
  readonly id: string | null;
  /** What the person wrote. With a choice: the title of the button. */
  readonly text: string;
  /** The id of the choice the person picked (see `Reply.choices`), or null. */
  readonly choice: string | null;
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
    country?: string | null; language?: string | null; reason?: UnknownReason | null });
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

/** A person calls the number of the bot. Read only. `bot.onCallStart` receives one. */
export declare class CallStart {
  /** The id of the call: the same in every event of this call. */
  readonly id: string;
  /** The caller's number, digits only: "22890000000". */
  readonly sender: string;
  /** The country of the number, two letters ("TG"), or null when unknown. */
  readonly country: string | null;
  /** The language of the bot, or null. */
  readonly language: string | null;
  constructor(fields?: { id?: string; sender?: string; country?: string | null; language?: string | null });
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
  constructor(fields?: { id?: string; text?: string; turn?: number; elapsed?: number; sender?: string; country?: string | null;
    language?: string | null });
}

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
  constructor(fields?: { id?: string; reason?: string; duration?: number; turns?: number;
    transcript?: ReadonlyArray<Line | { who: string; text: string }>; sender?: string });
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
export declare class Context {
  /**
   * The Technas SDK, already connected: `ctx.technas.pay.payments.create(...)`, `ctx.technas.llm.chat(...)`,
   * `ctx.technas.whatsapp…`, the same client as `createTechnas()` on your machine. Needs a bot built with
   * `{ sdk: true }` (else throws BotError `sdk_off`). It connects with the secret TECHNAS_SECRET of the bot,
   * which `technas deploy` stores by itself (else throws `MissingSecret`). Its calls stop when the run does,
   * and count as calls of your account: same quotas, same credits.
   */
  readonly technas: import("./index.js").Technas;
  /** The name of the bot. */
  readonly function: string;
  /** The version in service (0 in a local run). */
  readonly version: number;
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
  /** Built by the bot for each event. You never build one. */
  constructor(raw?: { function?: string; version?: number; secrets?: Record<string, string>; deadline?: number; log?: (...values: unknown[]) => void },
    more?: { timezone?: string; language?: string; now?: number; state?: State; technas?: object | null;
      connect?: ((options: { secret: string; fetch: typeof fetch }) => object) | null });
  /** Forgets the memory of this conversation. */
  clearState(): void;
  /** The value of a secret. Throws `MissingSecret`, which names the command to run, when it is not set. */
  secret(name: string): string;
  /** Writes a line in the journal of the run: `technas logs` shows it. Never log a secret. */
  log(...values: unknown[]): void;
  /** Seconds left before the run is cut. Give a little less to your own network calls. */
  remaining(): number;
  /** The current moment in the time zone of the conversation: `ctx.now().hour`, `ctx.now().format()`. */
  now(): LocalTime;
}

// ---- What your code returns ----------------------------------------------------------------------

/** The button of a link (20 characters at most) and its https address. */
export interface LinkOptions {
  button: string;
  url: string;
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
  /** @param id 1 to 40 lowercase letters, digits or underscores  @param title 20 characters at most */
  constructor(id: string, title: string);
  toWire(): { id: string; titre: string };
}

export type ReplyAction =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly button: string; readonly url: string }
  | { readonly kind: "handoff"; readonly text: string }
  | { readonly kind: "choices"; readonly text: string; readonly choices: readonly Choice[] };

export type WireAction =
  | { type: "texte"; texte: string }
  | { type: "lien"; texte: string; bouton: string; url: string }
  | { type: "humain"; texte: string }
  | { type: "choix"; texte: string; options: Array<{ id: string; titre: string }> };

/** Choices as `{ id: "Title" }`, or as `Choice` objects. */
export type Choices = Choice | Readonly<Record<string, string>>;

/**
 * What the bot answers: 1 to 5 actions. Start with `Reply.text(...)`, `Reply.handoff(...)` or
 * `Reply.choices(...)`, then chain. Each call returns a NEW reply and checks the limits at once
 * (throws `ReplyError`).
 */
export declare class Reply {
  private constructor();
  /** One message, 3,500 characters at most. */
  static text(text: string): Reply;
  /** A text and a link. */
  static link(text: string, options: LinkOptions): Reply;
  static link(link: Link): Reply;
  /** Hands the conversation to a person of your team, with this sentence. Ends the reply. */
  static handoff(text: string): Reply;
  /** A question (1,000 characters at most) and 1 to 3 buttons. Ends the reply. */
  static choices(text: string, ...choices: Choices[]): Reply;
  /** What a handler may return, as a Reply: a Reply, or a string. */
  static from(value: unknown, where?: string): Reply;

  /** Adds a message, 3,500 characters at most. */
  text(text: string): Reply;
  /** Adds a link, sent as a button. 2 links at most per reply. */
  link(text: string, options: LinkOptions): Reply;
  link(link: Link): Reply;
  /** Hands the conversation to a person of your team. Ends the reply: nothing can follow. */
  handoff(text: string): Reply;
  /**
   * Asks a question with 1 to 3 buttons. Ends the reply: nothing can follow. The person's pick reaches
   * `bot.onChoice(id, …)`, or `message.choice` in `onMessage`.
   */
  choices(text: string, ...choices: Choices[]): Reply;

  /** The actions, in order. */
  readonly actions: readonly ReplyAction[];
  /** The texts the person reads, in order. */
  readonly texts: string[];
  /** The links of the reply. */
  readonly links: Link[];
  /** The choices offered, or an empty list. */
  readonly options: readonly Choice[];
  /** True when the reply hands the conversation to a person. */
  readonly handsOff: boolean;
  /** The reply as Technas receives it. You never need to call it. */
  toWire(): { actions: WireAction[] };
}

// ---- Voice calls ---------------------------------------------------------------------------------

export type SayAction =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly button: string; readonly url: string };

/** A call turn as Technas receives it. */
export interface SayWire {
  dire: string;
  fin?: "raccrocher" | "humain";
  actions?: Array<Extract<WireAction, { type: "texte" | "lien" }>>;
}

/**
 * What the voice says in one turn of a call: `new Say("Votre commande part demain.")` or `Say.text("...")`.
 * Chain `.text(...)` and `.link(...)` to send WhatsApp messages to the caller during the call (3 at most,
 * 2 links at most), `.hangup()` or `.handoff()` to end it. Each call returns a NEW Say and checks the
 * limits at once (throws `ReplyError`). The voice is a model that says what you return: it may rephrase a word.
 */
export declare class Say {
  /** @param text what the voice says, 1 to 600 characters (3 to 400 for the greeting of `onCallStart`) */
  constructor(text: string);
  /** The same as `new Say(text)`. */
  static text(text: string): Say;
  /** What a call handler may return, as a Say: a Say, or a string. */
  static from(value: unknown, where?: string): Say;

  /** What the voice says. */
  readonly sentence: string;
  /** How the turn ends: "hangup", "handoff", or null when the call goes on. */
  readonly ending: "hangup" | "handoff" | null;
  /** The WhatsApp messages sent during the call, in order. */
  readonly actions: readonly SayAction[];
  /** The texts of the WhatsApp messages sent during the call, in order. */
  readonly texts: string[];
  /** The links sent during the call. */
  readonly links: Link[];
  /** True when the voice hangs up after the sentence. */
  readonly hangsUp: boolean;
  /** True when the call ends and your team is told. */
  readonly handsOff: boolean;

  /** Sends a WhatsApp message to the caller during the call, 3,500 characters at most. */
  text(text: string): Say;
  /** Sends a link to the caller on WhatsApp during the call, as a button. 2 links at most. */
  link(text: string, options: LinkOptions): Say;
  link(link: Link): Say;
  /** The voice says the sentence, then hangs up. Ends the turn: nothing can follow. */
  hangup(): Say;
  /**
   * The voice says the sentence, the call ends, and your team is told, as for a written handoff.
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

/** What a tool may give back: a text, an object or a list. */
export type ToolContent = string | Record<string, unknown> | unknown[];

/** What a tool gives back when it needs more than plain data: the content the AI reads, and up to 2 links. */
export declare class ToolResult<C extends ToolContent = ToolContent> {
  readonly content: C;
  readonly links: readonly Link[];
  constructor(content: C, options?: { links?: Link[] });
  /** Adds a link sent to the person as a button. Returns a NEW result. */
  link(text: string, options: LinkOptions): ToolResult<C>;
  link(link: Link): ToolResult<C>;
  /** What a tool handler may return, as a ToolResult. */
  static from(value: unknown, tool?: string): ToolResult;
  toWire(): { contenu: C; liens?: Array<{ texte: string; bouton: string; url: string }> };
}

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
   * Seconds one run may take: 1 to 30, and 6 at most when the bot has tools (`bot.tool`), answers calls
   * (`bot.onCallSpeech`…) or steps in around the AI (`bot.beforeReply`…). Default 3.
   */
  timeout?: number;
  /** IANA time zone `ctx.now()` reads in. Default "Africa/Lome". */
  timezone?: string;
  /** "fr", "en", "pt"… or "fr-FR". Default "fr". */
  language?: string;
  /** The hosts your code calls, names only: `["api.example.com"]`. 20 at most. */
  network?: readonly string[];
  /**
   * `true`: the whole Technas SDK travels with the code and `ctx.technas` is its client (payments, AI,
   * WhatsApp…). `technas deploy` then stores the key of your account as the secret TECHNAS_SECRET of the bot.
   * Default false: only this light module travels.
   */
  sdk?: boolean;
}

/** What a message or choice handler may return. A string is the same as `Reply.text(string)`. */
export type MessageHandler = (message: Message, ctx: Context) => Reply | string | Promise<Reply | string>;

type MaybePromise<T> = T | Promise<T>;

/** What `onCallStart` and `onCallSpeech` return: a Say, or a string (the same as `new Say(string)`). Never nothing. */
export type CallStartHandler = (call: CallStart, ctx: Context) => MaybePromise<Say | string>;
export type CallSpeechHandler = (turn: CallTurn, ctx: Context) => MaybePromise<Say | string>;
/** Returns up to 3 texts and links sent on WhatsApp after the call, or nothing. */
export type CallEndHandler = (call: CallEnd, ctx: Context) => MaybePromise<Reply | string | void | null>;
/** Returns the reply of the bot (texts, links, handoff; no choices), or nothing to let Technas go on. */
export type BeforeReplyHandler = (message: Message, ctx: Context) => MaybePromise<Reply | string | void | null>;
export type AfterReplyHandler = (reply: AiReply, ctx: Context) => MaybePromise<Reply | string | void | null>;
export type UnknownHandler = (message: Message & { readonly reason: UnknownReason }, ctx: Context) => MaybePromise<Reply | string | void | null>;
/** Returns `call.allow()`, `call.deny("...")` or `call.replace({ ... })`. Nothing: the tool is called as asked. */
export type ToolCallHandler = (call: ToolCall, ctx: Context) => MaybePromise<Decision | void | null>;

/** An event Technas sends to a bot. `manifest().evenements` lists the ones this bot declared. */
export type BotEvent = "whatsapp.message" | "connector.tool" | "call.start" | "call.speech" | "call.end"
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
}

/** What `bot.testMessage` gives back. */
export declare class MessageResult {
  /** What the bot answered. */
  readonly reply: Reply;
  /** The memory after the handler: give it to the next `testMessage` to play the next turn. */
  readonly state: State;
  constructor(reply: Reply, state: State);
}

export interface TestMessageOptions {
  /** The memory of the conversation before this message. Default `{}`. */
  state?: State;
  /** The id of the choice the person picks. */
  choice?: string;
  /** The person's number. Default "22890000000". */
  sender?: string;
  /** The person's first name. Default "Test". */
  name?: string;
  /** The country of the number, two letters. Default null. */
  country?: string;
  /** What `ctx.secret(name)` reads. */
  secrets?: Record<string, string>;
  /** What `ctx.now()` reads. Default: now. */
  now?: Date;
  /** Receives what the handler logs. Default: nothing is printed. */
  log?: (...values: unknown[]) => void;
  /** What `ctx.technas` is during the test: a fake client, so that nothing is called. */
  technas?: object;
}

/** What `bot.testCallStart` and `bot.testCallSpeech` give back. */
export declare class Spoken {
  /** What the voice says, the messages sent meanwhile, and how the turn ends. */
  readonly say: Say;
  /** The memory after the handler: the same memory as the written messages of this person. */
  readonly state: State;
  constructor(say: Say, state: State);
}

/** What `bot.testCallEnd` gives back. */
export declare class AfterCall {
  /** The WhatsApp messages sent after the call, or null when the handler sends nothing. */
  readonly reply: Reply | null;
  /** True when nothing is sent. */
  readonly passed: boolean;
  readonly state: State;
  constructor(reply: Reply | null, state: State);
}

/** What `bot.testBeforeReply`, `bot.testAfterReply` and `bot.testUnknown` give back. */
export declare class Hooked {
  /** What the bot answers in place of Technas, or null when it lets Technas go on. */
  readonly reply: Reply | null;
  /** True when the handler returned nothing: the AI answers, its answer leaves as it is, or the handoff of Technas is sent. */
  readonly passed: boolean;
  readonly state: State;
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
  constructor(decision: Decision, state: State);
}

/** What every local try of a call or of a step around the AI accepts. */
export interface TestHookOptions {
  /** The memory of the conversation before this event. Default `{}`. */
  state?: State;
  /** The person's number. Default "22890000000". */
  sender?: string;
  /** The person's first name. Default "Test". */
  name?: string;
  /** The country of the number, two letters. Default null. */
  country?: string;
  /** What `ctx.secret(name)` reads. */
  secrets?: Record<string, string>;
  /** What `ctx.now()` reads. Default: now. */
  now?: Date;
  /** Receives what the handler logs. Default: nothing is printed. */
  log?: (...values: unknown[]) => void;
  /** What `ctx.technas` is during the test: a fake client, so that nothing is called. */
  technas?: object;
}

export interface TestCallOptions extends TestHookOptions {
  /** The id of the call. Default "essai". */
  call?: string;
}

export interface TestCallSpeechOptions extends TestCallOptions {
  /** The number of the turn. Default 1. */
  turn?: number;
  /** Seconds since the call started. Default 0. */
  elapsed?: number;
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
  /** What `ctx.technas` is during the test: a fake client, so that nothing is called. */
  technas?: object;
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
 * The code of a WhatsApp bot hosted by Technas. Declare what it does with `onMessage`, `onChoice` and
 * `tool`, voice calls with `onCallStart`, `onCallSpeech` and `onCallEnd`, the steps around the Technas AI
 * with `beforeReply`, `onToolCall`, `afterReply`, `onUnknown` and `instructions`, then end the file with
 * `export const handle = bot.handle;`.
 */
export declare class Bot {
  /** The name of the bot: what `technas deploy` puts in service, and what a flow names. */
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
  /** The names of the tools declared, in order. */
  readonly tools: string[];
  /** True when `bot.instructions(...)` was called. */
  readonly hasInstructions: boolean;

  /**
   * @param name a lowercase letter, then 1 to 31 lowercase letters, digits or underscores
   * @throws BotError `invalid_bot` when the name or an option is wrong
   */
  constructor(name: string, options?: BotOptions);

  /** What the bot does when a person writes. One handler per bot. */
  onMessage(handler: MessageHandler): this;
  /** What the bot does when the person picks this choice. A choice without a handler reaches `onMessage`. */
  onChoice(id: string, handler: MessageHandler): this;
  /**
   * A tool the AI of a flow may call. The handler receives the arguments, checked and typed, then ctx.
   * It returns a text, an object, a list, or a `ToolResult`. 8 tools at most.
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
   * @throws BotError `invalid_bot` when the bot does nothing, or has `onCallStart` or `onCallEnd` without `onCallSpeech`
   */
  manifest(): BotManifest;
  /** Plays a message on this machine, as WhatsApp would: no network, no key, nothing sent. */
  testMessage(text?: string, options?: TestMessageOptions): Promise<MessageResult>;
  /** Calls a tool on this machine, as the AI would. Wrong arguments throw `ToolError`. */
  testTool(name: string, args?: Record<string, unknown>, options?: TestToolOptions): Promise<ToolResult>;
  /** Plays the start of a call on this machine: no network, no key, no call. `.say` is the greeting. */
  testCallStart(options?: TestCallOptions): Promise<Spoken>;
  /** Plays one turn of a call: the caller says `text`. `.say` is what the voice answers; pass `.state` to the next turn. */
  testCallSpeech(text?: string, options?: TestCallSpeechOptions): Promise<Spoken>;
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
