import type { TechnasError } from "./whatsapp.js";

export { TechnasError };
export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;
/** The manifest file, at the root of the folder you deploy: `technas.json`. */
export declare const MANIFEST: string;
/** The limits of the archive, checked before any call: 1 MB and 200 files. */
export declare const MAX_ARCHIVE_BYTES: number;
export declare const MAX_FILES: number;
export declare const RUNTIMES: readonly ["python", "node"];
export declare const EVENTS: readonly ["whatsapp.message", "connector.tool"];
export declare const DEPLOY_TIMEOUT_MS: number;

// ---- What you write: technas.json, and the code next to it -----------------------------------------

/** A tool the AI of a flow may call. It reaches your code as a `connector.tool` event. */
export interface FunctionTool {
  /** A lowercase letter, then 1 to 31 lowercase letters, digits or underscores. The model sees `fn__<nom>`. */
  nom: string;
  /** The AI reads it to know when to call the tool. */
  description: string;
  /** A JSON Schema object describing the arguments. */
  parametres?: Record<string, unknown>;
}

/** `technas.json`. Keys in French, like the flows. Only `nom`, `runtime` and `entree` are required. */
export interface FunctionManifest {
  /** A lowercase letter, then 1 to 31 lowercase letters, digits or underscores. */
  nom: string;
  runtime: "python" | "node";
  /** The file that exports `handle(event, ctx)`: `bot.py` or `bot.mjs`. */
  entree: string;
  /** Default: `["whatsapp.message"]`. */
  evenements?: Array<"whatsapp.message" | "connector.tool">;
  outils?: FunctionTool[];
  /** Seconds. Default 3, 6 at most. */
  delai_s?: number;
  /** Default and maximum: 128. */
  memoire_mo?: number;
  /** The hosts your code calls, e.g. `["api.example.com"]`. Outbound network is open: declare them all the same. */
  reseau?: string[];
  /** The sentence sent when the code crashes, is too slow or answers wrong: the bot never stays silent. */
  repli?: string;
}

/** A person wrote to the bot. Your code answers with `MessageReply`. */
export interface MessageEvent {
  type: "whatsapp.message";
  text: string;
  /** The person's number, digits only. */
  from: string;
  name?: string;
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
  | { type: "humain"; texte?: string };

/** 1 to 5 actions. */
export interface MessageReply {
  actions: ReplyAction[];
}

export interface ToolReply {
  contenu: string | Record<string, unknown>;
  liens?: Array<{ texte: string; bouton: string; url: string }>;
}

/** The second argument of `handle`. */
export interface FunctionContext {
  /** What `secrets.put` (or `technas secrets set`) stored. */
  secrets: Record<string, string>;
  /** Shown by `logs` and `invoke`. */
  log(...values: unknown[]): void;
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

/** Reads and checks `technas.json`. No call. Throws TechnasError `invalid_function` with `defects`. */
export declare function readManifest(directory?: string): Promise<FunctionManifest>;
/** The zip `deploy` sends. No call. Throws TechnasError `invalid_function` over 200 files or 1 MB. */
export declare function pack(directory?: string): Promise<Buffer>;
/** A `whatsapp.message` event to give to `invoke`. */
export declare function messageEvent(text: string, options?: { from?: string; name?: string }): MessageEvent;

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
  /** Throws TechnasError `invalid_function` (with `defects`), before any call when the folder is wrong. Waits up to 60 s. */
  deploy(directory?: string): Promise<HostedFunction>;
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
