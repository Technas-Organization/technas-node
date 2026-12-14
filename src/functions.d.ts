import type { TechnasError } from "./whatsapp.js";

export { TechnasError };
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
export declare const EVENTS: readonly ["whatsapp.message", "connector.tool"];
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
  /** Default: `["whatsapp.message"]`. */
  evenements?: Array<"whatsapp.message" | "connector.tool">;
  outils?: FunctionTool[];
  /** Seconds, 1 to 30, and 6 at most with `outils`. Default 3. */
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
}

/** A person wrote to the bot. Your code answers with `MessageReply`. */
export interface MessageEvent {
  type: "whatsapp.message";
  /** The id WhatsApp gave to the message, or null. */
  id?: string | null;
  text: string;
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

export type FunctionEvent = MessageEvent | ToolEvent;

export type ReplyAction =
  | { type: "texte"; texte: string }
  /** 2 links at most per reply. `bouton`: 20 characters at most. `url`: https:// only. */
  | { type: "lien"; texte: string; bouton: string; url: string }
  /** Hands the conversation to a person of your team. */
  | { type: "humain"; texte: string }
  /** 1 to 3 buttons, always the last action. `id`: 1 to 40 lowercase letters, digits or underscores. `titre`: 20 characters at most. */
  | { type: "choix"; texte: string; options: Array<{ id: string; titre: string }> };

/** 1 to 5 actions. */
export interface MessageReply {
  actions: ReplyAction[];
  /** Replaces the memory of the conversation (4,096 bytes as JSON, kept one day). `null` forgets it; absent leaves it. */
  etat?: Record<string, unknown> | null;
}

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
}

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
  /** Epoch seconds. */
  updatedAt: number | null;
  /** The versions kept (10 at most), for `rollback`. */
  versions: FunctionVersion[];
  /** The NAMES of the secrets set. Their values never come back. */
  secrets: string[];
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
}

export interface Invocation {
  ok: boolean;
  outcome: FunctionOutcome | null;
  version: number | null;
  ms: number | null;
  /** What `handle` returned. */
  response: MessageReply | ToolReply | Record<string, unknown> | null;
  logs: string;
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
  /** For a message: the memory of the conversation after the run (`{}` when forgotten). Null for a tool. */
  state: Record<string, unknown> | null;
}

export interface RunOptions {
  /** What `ctx.secret(name)` reads during this run. */
  secrets?: Record<string, string>;
  /** Keep the memory of the conversation in `.technas/state.json` between two runs. Default true. */
  remember?: boolean;
  /** The Technas secret `ctx.technas` connects with, for a bot built with `{ sdk: true }`. A `tps_test_` secret is the wise choice. */
  key?: string;
}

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
export declare function responseDefects(eventType: FunctionEvent["type"] | (string & {}), response: unknown): string[];
/** A `whatsapp.message` event to give to `invoke` or `run`. */
export declare function messageEvent(text: string, options?: { from?: string; name?: string; choice?: string; state?: Record<string, unknown> }): MessageEvent;
/** A `connector.tool` event to give to `invoke` or `run`: the AI calling one of the bot's tools. */
export declare function toolEvent(tool: string, args?: Record<string, unknown>, options?: { from?: string }): ToolEvent;

export interface TechnasFunctionsOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

/**
 * Hosted functions are a pilot: access opens on request. TechnasError `unavailable` means the account
 * is not in it yet.
 */
export interface TechnasFunctions {
  readonly testMode: boolean;
  /**
   * Throws TechnasError `invalid_function` (with `defects`), before any call when the folder is wrong. Waits up to 60 s.
   * A bot built with `{ sdk: true }`: the secret of this client is stored as its secret TECHNAS_SECRET, so
   * that `ctx.technas` works (`keyStored` says whether it was sent). `key: false` leaves that to you.
   */
  deploy(directory?: string, options?: PackOptions & { key?: boolean }): Promise<HostedFunction & { keyStored?: boolean }>;
  list(): Promise<HostedFunction[]>;
  /** Throws TechnasError `not_found`. */
  get(name: string): Promise<HostedFunction>;
  /** Without `version`: the previous one. */
  rollback(name: string, version?: number): Promise<HostedFunction>;
  remove(name: string): Promise<{ removed: boolean }>;
  secrets: {
    /** `null` removes a secret. Returns the names now set, never the values. */
    put(name: string, values: Record<string, string | null>): Promise<string[]>;
  };
  logs(name: string, options?: { limit?: number }): Promise<FunctionLog[]>;
  /** Never throws because the code failed: read `ok` and `outcome`. */
  invoke(name: string, event: FunctionEvent | Record<string, unknown>): Promise<Invocation>;
}

export declare function createTechnasFunctions(options?: TechnasFunctionsOptions): TechnasFunctions;
