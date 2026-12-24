import { LimitReached, TechnasError } from "./whatsapp.js";
import { ErrorCode, FinishReason, Model, ResponseFormat, Role } from "./names.js";
import type { ModelName } from "./names.js";

/**
 * The same class as `technas/whatsapp`. Codes of this module: `invalid_secret` (0), `invalid_request`
 * (0 before any call, or 422 with `errors`), `missing_api_key`/`invalid_api_key` (401),
 * `insufficient_credits` (402: never retryable, tell the user), `ai_not_available` (404),
 * `unknown_model` (422), `rate_limited` (429), `unavailable` (503 or 0).
 */
export { ErrorCode, FinishReason, LimitReached, Model, ResponseFormat, Role, TechnasError };
export type { ModelName };

export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type LlmResponseFormat = "text" | "json_object";

export interface LlmChatRequest {
  /**
   * `Model.FAST`, `Model.BALANCED`, `Model.EXPERT`, or one exact model: `Model.CLAUDE_SONNET_4_6`. Left out: the one of
   * `new Bot(name, { model })` or `createTechnas({ model })`, else `Model.FAST`.
   */
  model?: ModelName;
  /** 1 to 100 messages. */
  messages: LlmMessage[];
  /** 1 to 4096. The server defaults to 1024. */
  maxTokens?: number;
  /** 0 to 2. */
  temperature?: number;
  /** `"json_object"` asks for a JSON answer. `{ type }` is accepted too. */
  responseFormat?: LlmResponseFormat | { type: LlmResponseFormat };
  /**
   * What this call is for (`"answer correction"`), shown on the movement of your AI credits in the Console; without
   * it, the Console says "AI by the API". Never sent to the model. In a bot, `ctx.technas` adds the bot, the person
   * and the message by itself. One line, 80 characters at most.
   */
  label?: string;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmChatResult {
  id: string | null;
  /** The name the answer was served under (the default's name when you left `model` out). */
  model: string | null;
  /** The assistant's answer. */
  content: string;
  finishReason: string | null;
  usage: LlmUsage;
  /** The AI credits taken from your balance for this call. */
  creditsCharged: number;
  /** The server's answer, unchanged. */
  raw: unknown;
}

export interface LlmModel {
  id: ModelName;
  /** AI credits per 1,000 tokens you send. Credits are not money. */
  creditsPer1kInput: number;
  /** AI credits per 1,000 tokens of the answer. */
  creditsPer1kOutput: number;
}

/** A model of `llm.catalog()`: its price, and whether Technas uses it when you leave `model` out. */
export interface LlmModelPrice extends LlmModel {
  readonly default: boolean;
}

export interface LlmBalance {
  /** In AI credits. Can be negative. */
  balance: number;
  unit: "ai_tokens" | (string & {});
}

/** A piece of a streamed answer. The LAST chunk has `usage` and `creditsCharged`, and no content. */
export interface LlmChatChunk {
  content: string;
  finishReason: string | null;
  usage?: LlmUsage;
  creditsCharged?: number;
}

/** The checked request, as sent to the Technas API (snake_case). */
export interface LlmChatBody {
  model?: string;
  messages: LlmMessage[];
  max_tokens?: number;
  temperature?: number;
  response_format?: { type: LlmResponseFormat };
}

export interface TechnasLlmOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** The model of every `chat` and `stream` that names none. Left out: `Model.FAST`. */
  model?: ModelName;
}

export interface TechnasLlm {
  readonly testMode: boolean;
  /** The models your key may use and their price in AI credits per 1,000 tokens read and written. */
  models(): Promise<{ models: LlmModel[]; default: string | null }>;
  /** The same models as a list, each with `default`: true for the one Technas uses when you leave `model` out. */
  catalog(): Promise<LlmModelPrice[]>;
  balance(): Promise<LlmBalance>;
  /**
   * One answer. Throws TechnasError `invalid_request` (status 0) before any call when the
   * request is wrong, and `insufficient_credits` (402) when the balance is too low: nothing is charged.
   * `model_unavailable` (503): the exact model you named does not answer; nothing is charged, no other one answers for it.
   */
  chat(request: LlmChatRequest): Promise<LlmChatResult>;
  /**
   * The answer piece by piece. Checked now (throws `invalid_request`), called when you iterate. Credits
   * are charged at the end of the stream: the last chunk has `usage` and `creditsCharged`.
   */
  stream(request: LlmChatRequest): AsyncIterable<LlmChatChunk>;
}

export declare function createTechnasLlm(options?: TechnasLlmOptions): TechnasLlm;
