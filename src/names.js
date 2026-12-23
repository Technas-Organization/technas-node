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
