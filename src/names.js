// Les noms que Technas donne à ses modèles et à ses voix. Écrivez ceux-ci, jamais l'identifiant d'un fournisseur.
//
//   import { createTechnas, Model, Voice } from "technas";
//   await t.llm.chat({ model: Model.BALANCED, messages });
//   await t.speech.synthesize({ text: "Bonjour", voice: Voice.NINA });
//
// Un nom est résolu par Technas : le modèle derrière peut changer sans toucher à votre code, et le prix en
// crédits IA est attaché au nom (`llm.models()` le donne). Sans `model` ni `voice`, Technas prend son défaut
// (`Model.FAST`, `Voice.ALBA`).

/** The text models of `technas/llm`. */
export const Model = Object.freeze({
  /** Short answers, classification, extraction: the quickest and the cheapest. The default. */
  FAST: "technas-fast",
  /** Writing, summaries, conversations that need judgement. */
  BALANCED: "technas-balanced",
  /** Hard reasoning and long, careful work. The most credits. */
  EXPERT: "technas-expert",
});

/** The voices of `technas/speech` (`synthesize` and voice to voice). `ALBA` is the default. */
export const Voice = Object.freeze({
  ALBA: "alba",
  ELIOTT: "eliott",
  FLORE: "flore",
  NINA: "nina",
  OSCAR: "oscar",
  SOPHIE: "sophie",
});

/**
 * The twelve keys of the phone keypad a caller can press during a WhatsApp call (`whatsapp.calls`).
 * The value is the sign itself: `Key.ONE === "1"`, `Key.STAR === "*"`, `Key.HASH === "#"`.
 */
export const Key = Object.freeze({
  ZERO: "0",
  ONE: "1",
  TWO: "2",
  THREE: "3",
  FOUR: "4",
  FIVE: "5",
  SIX: "6",
  SEVEN: "7",
  EIGHT: "8",
  NINE: "9",
  STAR: "*",
  HASH: "#",
});
