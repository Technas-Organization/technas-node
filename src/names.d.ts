/**
 * The text models of `technas/llm`, by their Technas name. Never a provider's identifier: Technas
 * resolves the name, and the price in AI credits belongs to the name (`llm.models()` gives it).
 */
export declare const Model: {
  /** Short answers, classification, extraction: the quickest and the cheapest. The default. */
  readonly FAST: "technas-fast";
  /** Writing, summaries, conversations that need judgement. */
  readonly BALANCED: "technas-balanced";
  /** Hard reasoning and long, careful work. The most credits. */
  readonly EXPERT: "technas-expert";
};
/** `Model.FAST | Model.BALANCED | Model.EXPERT`, or an id from `llm.models()`. */
export type ModelName = (typeof Model)[keyof typeof Model] | (string & {});

/** The voices of `technas/speech` (`synthesize` and voice to voice). `ALBA` is the default. */
export declare const Voice: {
  readonly ALBA: "alba";
  readonly ELIOTT: "eliott";
  readonly FLORE: "flore";
  readonly NINA: "nina";
  readonly OSCAR: "oscar";
  readonly SOPHIE: "sophie";
};
/** A `Voice` constant, or an id from `speech.voices()`. */
export type VoiceName = (typeof Voice)[keyof typeof Voice] | (string & {});

/**
 * The twelve keys of the phone keypad a caller can press during a WhatsApp call (`whatsapp.calls`).
 * The value is the sign itself. There is no other key (`A` to `D` exist on no phone keypad).
 */
export declare const Key: {
  readonly ZERO: "0";
  readonly ONE: "1";
  readonly TWO: "2";
  readonly THREE: "3";
  readonly FOUR: "4";
  readonly FIVE: "5";
  readonly SIX: "6";
  readonly SEVEN: "7";
  readonly EIGHT: "8";
  readonly NINE: "9";
  readonly STAR: "*";
  readonly HASH: "#";
};
/** A `Key` constant. */
export type KeyName = (typeof Key)[keyof typeof Key];
