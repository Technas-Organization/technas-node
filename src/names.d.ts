/**
 * The text models of `technas/llm`, by their Technas name: every call goes through Technas, without a provider's key.
 * `FAST`, `BALANCED` and `EXPERT` say what you need; `CLAUDE_SONNET_4_6` names one exact model. The price in AI
 * credits belongs to the name (`llm.models()` gives it).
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
/** A `Model` constant, or an id from `llm.models()`. */
export type ModelName = (typeof Model)[keyof typeof Model] | (string & {});

/** The voices of `technas/speech` (`synthesize` and voice to voice). `ALBA` is the default. */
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
/** A `Voice` constant, or an id from `speech.voices()`. */
export type VoiceName = (typeof Voice)[keyof typeof Voice] | (string & {});

/** The image providers of `technas/images`. Only FLUX today, open by default; others will be added, off by default. */
export declare const ImageProvider: {
  readonly FLUX: "flux";
};

/** The form of an answer of `t.llm.chat` (`responseFormat`). */
export declare const ResponseFormat: {
  /** Plain text. The default. */
  readonly TEXT: "text";
  /** One JSON object, alone, ready for your JSON parser. Say in the message which fields you want. */
  readonly JSON: "json_object";
};
export type ResponseFormat = (typeof ResponseFormat)[keyof typeof ResponseFormat];

/** Who says a message given to `t.llm`. */
export declare const Role: {
  /** Your instructions to the model. */
  readonly SYSTEM: "system";
  /** The person. */
  readonly USER: "user";
  /** An earlier answer of the model. */
  readonly ASSISTANT: "assistant";
};
export type Role = (typeof Role)[keyof typeof Role];

/** Why an answer of `t.llm` stopped (`finishReason`). A model may give another text: compare, never assume. */
export declare const FinishReason: {
  /** The answer is complete. */
  readonly STOP: "stop";
  /** Cut at `maxTokens`: ask for more, or for a shorter answer. */
  readonly LENGTH: "length";
  /** The model refused to go on. */
  readonly CONTENT_FILTER: "content_filter";
};
export type FinishReason = (typeof FinishReason)[keyof typeof FinishReason];

/** The file `t.speech.synthesize` gives (`format`). */
export declare const AudioFormat: {
  /** The default. */
  readonly MP3: "mp3";
  readonly WAV: "wav";
  /** The format of a WhatsApp voice note. */
  readonly OPUS: "opus";
  /** Raw sound, without a header. */
  readonly PCM: "pcm";
};
export type AudioFormat = (typeof AudioFormat)[keyof typeof AudioFormat];

/** What went wrong (`error.code`), the same in every product. The server may send a newer code: it stays a text, handle it like any other error. */
export declare const ErrorCode: {
  /** No AI credits left: nothing was called nor charged. Never retry in a loop. */
  readonly INSUFFICIENT_CREDITS: "insufficient_credits";
  /** No AI credits left: nothing was called nor charged. Never retry in a loop. */
  readonly NO_CREDITS: "no_credits";
  /** This model does not exist: use a `Model` constant. */
  readonly UNKNOWN_MODEL: "unknown_model";
  /** The exact model you named does not answer. Nothing is charged, no other one answers for it. */
  readonly MODEL_UNAVAILABLE: "model_unavailable";
  /** This voice does not exist: use a `Voice` constant. */
  readonly UNKNOWN_VOICE: "unknown_voice";
  /** Your key is not attached to an app that may use the AI. */
  readonly AI_NOT_AVAILABLE: "ai_not_available";
  /** The key is missing or refused. */
  readonly MISSING_API_KEY: "missing_api_key";
  /** The key is missing or refused. */
  readonly INVALID_API_KEY: "invalid_api_key";
  /** The key is missing or refused. */
  readonly INVALID_SECRET: "invalid_secret";
  /** The key is missing or refused. */
  readonly UNAUTHORIZED: "unauthorized";
  /** A field is wrong: read `error.errors`. Checked before any call when the status is 0. */
  readonly INVALID_REQUEST: "invalid_request";
  /** Too many calls: slow down, then try again. */
  readonly RATE_LIMITED: "rate_limited";
  /** A limit of your account is reached. */
  readonly LIMIT_REACHED: "limit_reached";
  /** A limit of your account is reached. */
  readonly QUOTA_EXCEEDED: "quota_exceeded";
  /** A passing failure: make the same call again, a little later. */
  readonly UNAVAILABLE: "unavailable";
  /** A passing failure: make the same call again, a little later. */
  readonly TIMEOUT: "timeout";
  readonly SALE_NOT_FOUND: "sale_not_found";
  readonly STAR_SALE_NOT_FOUND: "star_sale_not_found";
  readonly NOT_FOUND: "not_found";
  readonly NOT_AVAILABLE: "not_available";
  readonly FORBIDDEN: "forbidden";
  readonly CONFLICT: "conflict";
  /** The code or its manifest is refused: read `error.defects`. */
  readonly INVALID_FUNCTION: "invalid_function";
  /** WhatsApp flows (`t.whatsapp`). */
  readonly INVALID_FLOW: "invalid_flow";
  /** WhatsApp flows (`t.whatsapp`). */
  readonly INVALID_CONNECTOR: "invalid_connector";
  /** WhatsApp flows (`t.whatsapp`). */
  readonly LINE_TAKEN: "line_taken";
  /** WhatsApp flows (`t.whatsapp`). */
  readonly REQUEST_REFUSED: "request_refused";
  /** Too big, or of a kind Technas does not take. */
  readonly TOO_LARGE: "too_large";
  /** Too big, or of a kind Technas does not take. */
  readonly FILE_TOO_LARGE: "file_too_large";
  /** Too big, or of a kind Technas does not take. */
  readonly DOCUMENT_TOO_LARGE: "document_too_large";
  /** Too big, or of a kind Technas does not take. */
  readonly REQUEST_TOO_LARGE: "request_too_large";
  /** Too big, or of a kind Technas does not take. */
  readonly AUDIO_TOO_LARGE: "audio_too_large";
  /** Too big, or of a kind Technas does not take. */
  readonly UNSUPPORTED_TYPE: "unsupported_type";
  /** A file sent by a person cannot be read any more, or not now. */
  readonly MEDIA_EXPIRED: "media_expired";
  /** A file sent by a person cannot be read any more, or not now. */
  readonly MEDIA_UNAVAILABLE: "media_unavailable";
  /** Technas Identity. */
  readonly IDENTITY_NOT_AVAILABLE: "identity_not_available";
  /** Technas Identity. */
  readonly IDENTITY_DISABLED: "identity_disabled";
  /** Technas Identity. */
  readonly IDENTITY_UNAVAILABLE: "identity_unavailable";
  /** Technas Identity. */
  readonly LIVE_NOT_OPEN: "live_not_open";
  /** Technas Identity. */
  readonly SERVICE_DISABLED: "service_disabled";
};
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
