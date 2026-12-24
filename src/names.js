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
