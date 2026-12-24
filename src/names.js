// Les noms que Technas donne à ses modèles et à ses voix. Tout appel passe par Technas : jamais de clé d'un fournisseur.
//
//   import { createTechnas, Model, Voice } from "technas";
//   await t.llm.chat({ model: Model.BALANCED, messages });
//   await t.speech.synthesize({ text: "Bonjour", voice: Voice.NINA });
//
// Deux sortes de noms : `FAST`, `BALANCED`, `EXPERT` disent votre besoin, et Technas peut changer le modèle derrière ;
// `CLAUDE_SONNET_4_6` nomme UN modèle : il répond, ou vous recevez l'erreur `model_unavailable`, jamais un remplaçant.
// Le prix en crédits IA est attaché au nom (`llm.models()` le donne). Sans `model` ni `voice`, Technas prend son défaut
// (`Model.FAST`, `Voice.ALBA`).

/** The text models of `technas/llm`. */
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

/** The image providers of `technas/images`. Only FLUX today (on Technas' own graphics card, open by default);
 * others will be added here, off by default until your environment opens them in the Technas Console. */
export const ImageProvider = Object.freeze({
  FLUX: "flux",
});

/** The voices of `technas/speech` (`synthesize` and voice to voice). `ALBA` is the default. */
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

/** The file `t.speech.synthesize` gives (`format`). */
export const AudioFormat = Object.freeze({
  /** The default. */
  MP3: "mp3",
  WAV: "wav",
  /** The format of a WhatsApp voice note. */
  OPUS: "opus",
  /** Raw sound, without a header. */
  PCM: "pcm",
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
