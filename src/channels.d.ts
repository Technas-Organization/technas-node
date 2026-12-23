// What changes when the same reply leaves on Instagram or Messenger instead of WhatsApp.
// Read on your machine only: it does not travel with the bot.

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
