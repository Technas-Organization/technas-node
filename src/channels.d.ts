// What changes when the same reply leaves on Instagram, Messenger, Telegram or Technas Chat instead of WhatsApp.
// Read on your machine only: it does not travel with the bot.

/** What one channel takes, as Technas reads it when it sends. */
export interface ChannelSheet {
  readonly nom: string;
  readonly texte: { readonly max: number; readonly unite: "signes" | "octets" | "utf16" };
  readonly marques: "gardees" | "retirees" | "traduites";
  readonly boutons: { readonly max: number; readonly titre: number; readonly corps: number };
  readonly liste: { readonly mode: "liste" | "reponses_rapides" | "boutons"; readonly max: number; readonly ecrire_les_choix: boolean };
  readonly lien: { readonly mode: "bouton"; readonly corps: number };
  readonly legende: { readonly mode: "jointe" | "a_part"; readonly max: number };
  readonly citation: boolean;
  readonly documents: "tous" | "pdf";
  readonly accuses: boolean;
  readonly appels: boolean;
  /** Hours to answer after the last message of the person; null: no window. */
  readonly fenetre_h: number | null;
}
/** One sheet per channel. */
export declare const SHEETS: Readonly<Record<"whatsapp" | "instagram" | "messenger" | "telegram" | "technas_chat", ChannelSheet>>;

/** The text above the buttons, on Instagram and Messenger. */
export declare const MAX_BUTTON_BODY: 640;
/** One message on Instagram, counted in bytes (an accented letter is two). Longer: several messages. */
export declare const MAX_INSTAGRAM_BYTES: 1000;
/** One message on Messenger, counted in characters. Longer: several messages. */
export declare const MAX_MESSENGER_TEXT: 2000;

/**
 * What Technas replaces when it sends the answer `wire` (`result.wire`) on `channel`, one sentence each.
 * Empty on WhatsApp, and when the reply leaves as written.
 */
export declare function fallbacks(wire: Record<string, unknown>, channel: string): readonly string[];
