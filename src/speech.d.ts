import { LimitReached, TechnasError } from "./whatsapp.js";
import { AudioFormat, Voice } from "./names.js";
import type { VoiceName } from "./names.js";

/**
 * The same class as `technas/whatsapp` and `technas/llm`. Codes of this module: `invalid_secret` (0),
 * `invalid_request` (0 before any call, or 422), `audio_too_large` (0 or 413), `audio_too_long` (422),
 * `unknown_voice` (422), `insufficient_credits` (402: never retryable), `ai_not_available` (404),
 * `too_many_sessions`, `session_expired`, `idle_timeout` (voice to voice), `rate_limited` (429),
 * `realtime_not_available` (0: no WebSocket), `unavailable` (503 or 0).
 */
export { AudioFormat, LimitReached, TechnasError, Voice };
export type { VoiceName };

export declare const DEFAULT_BASE_URL: string;
export declare const VERSION: string;
export declare const MAX_AUDIO_BYTES: number;
export declare const MAX_TEXT: number;
/** The most pieces one audio is made of. */
export declare const MAX_PARTS: number;

/** A piece of text and the language it is said in ("fr", "en"…), in a list given to `synthesize`. */
export declare class SpokenPart {
  constructor(text: string, language: string);
  readonly text: string;
  readonly language: string;
}
/**
 * A fixed recording put in the audio as it is, between `SpokenPart` pieces: a proper name the voice cannot say. WAV
 * bytes, mono, 16-bit, 24 kHz, 6 seconds at most. Not charged.
 */
export declare class RecordedPart {
  constructor(wav: Uint8Array | ArrayBuffer);
  /** Not enumerable: logging the object does not print the sound. */
  readonly wav: Uint8Array;
  static fromFile(path: string): Promise<RecordedPart>;
}

export type SpeechFormat = "mp3" | "wav" | "opus" | "pcm";

export interface TranscribeRequest {
  /** 25 MB and 10 minutes at most. A Buffer is a Uint8Array. */
  audio: Uint8Array | ArrayBuffer | Blob;
  filename?: string;
  contentType?: string;
  /** Two letters, e.g. `"fr"`. */
  language?: string;
  /** Words to expect (names, jargon), 500 characters at most. */
  prompt?: string;
}

export interface Transcription {
  text: string;
  language: string | null;
  durationSeconds: number;
  /** The AI credits taken from your balance: charged per minute of audio. */
  creditsCharged: number;
}

export interface SynthesizeRequest {
  /**
   * 1 to 4,000 characters; or a list of 1 to 40 `SpokenPart` and `RecordedPart` (one `SpokenPart` at least, 4,000
   * characters in all), said by the same voice and given back as one audio (not in "opus").
   */
  text: string | ReadonlyArray<SpokenPart | RecordedPart>;
  /** A `Voice` constant (`Voice.NINA`…). Left out: Technas uses its default (`Voice.ALBA`). */
  voice?: VoiceName;
  /** Defaults to `"mp3"`. */
  format?: SpeechFormat;
  /** The language of a text that is a string, two or three letters: "fr". In a list, each `SpokenPart` has its own. */
  language?: string;
  /** The tone, 500 characters at most, e.g. "Ton calme et souriant.". */
  instructions?: string;
}

export interface SpokenAudio {
  audio: Uint8Array;
  contentType: string;
  /** The AI credits taken from your balance: charged per 1,000 characters. */
  creditsCharged: number;
  requestId: string | null;
}

/** An OpenAI Realtime event, unchanged. */
export type RealtimeEvent = { type: string; [key: string]: unknown };

/**
 * A voice-to-voice session. `for await (const event of session)` ends when the session closes and
 * throws a TechnasError when Technas refuses (`insufficient_credits`, `idle_timeout`, `unavailable`…).
 * Each turn is charged when its `response.done` arrives.
 */
export interface RealtimeSession extends AsyncIterable<RealtimeEvent> {
  send(event: RealtimeEvent): void;
  close(): void;
}

/** `apiKey` and `headers` are secrets and are not enumerable: logging the object does not show them. */
export interface RealtimeEndpoint {
  url: string;
  /** For a tool that appends `/realtime` itself. */
  baseUrl: string;
  readonly apiKey: string;
  readonly headers: { Authorization: string };
}

export interface TechnasSpeechOptions {
  /** Defaults to the TECHNAS_SECRET (then TECHNAS_PAY_SECRET) environment variable. */
  secret?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** A WebSocket class that accepts `(url, { headers })`: Node 22's own, or the `ws` package. */
  WebSocket?: unknown;
}

export interface TechnasSpeech {
  readonly testMode: boolean;
  voices(): Promise<{ voices: Array<{ id: string }>; default: string | null }>;
  transcribe(request: TranscribeRequest): Promise<Transcription>;
  synthesize(request: SynthesizeRequest): Promise<SpokenAudio>;
  realtime(): Promise<RealtimeSession>;
  realtimeEndpoint(): RealtimeEndpoint;
}

export declare function createTechnasSpeech(options?: TechnasSpeechOptions): TechnasSpeech;
