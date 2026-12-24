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
