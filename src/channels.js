// What changes when the same reply leaves on Instagram or Messenger instead of WhatsApp.
//
// The bot is written once. Technas renders each reply for the channel of the person; what the channel does not have
// is replaced, never dropped in silence. `result.fallbacks` (after `bot.testMessage(…, { channel: Channel.Instagram })`)
// and `technas run . --message "…" --channel instagram` list these replacements before anyone sees them.
//
//   import { fallbacks } from "technas/channels";
//   fallbacks(result.wire, "instagram");      // ["Instagram has no list: the 5 choices are quick replies, …"]
//
// This module is read on your machine only: it does not travel with the bot.

/** The text above the buttons, on Instagram and Messenger (a title of 20 characters at most fits everywhere). */
export const MAX_BUTTON_BODY = 640;
/** One message on Instagram, counted in bytes (an accented letter is two). Longer: several messages. */
export const MAX_INSTAGRAM_BYTES = 1000;
/** One message on Messenger, counted in characters. Longer: several messages. */
export const MAX_MESSENGER_TEXT = 2000;
const BUTTONS = 3;
const MARK = /(?<![\p{L}\p{N}_])([*_~])(?=\S)([^\n]+?)(?<=\S)\1(?![\p{L}\p{N}_])/u;
const ADDRESS = /https?:\/\/\S+/g;
const NAMES = { instagram: "Instagram", messenger: "Messenger" };

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (action, key = "texte") => String(action[key] || "");
const thousands = (count) => count.toLocaleString("en-US");

/**
 * What Technas replaces when it sends the answer `wire` (`result.wire`) on `channel`, one sentence each.
 * Empty on WhatsApp, and when the reply leaves as written.
 *
 * @param {Record<string, unknown>} wire
 * @param {string} channel a `Channel` constant
 * @returns {readonly string[]}
 */
export function fallbacks(wire, channel) {
  const where = String(channel);
  const name = Object.hasOwn(NAMES, where) ? NAMES[where] : undefined;
  if (name === undefined || !isObject(wire)) return Object.freeze([]);
  const said = [];
  const say = (sentence) => {
    if (!said.includes(sentence)) said.push(sentence);
  };
  const onInstagram = where === "instagram";
  for (const action of (Array.isArray(wire.actions) ? wire.actions : []).filter(isObject)) {
    const kind = action.type;
    const written = [textOf(action), textOf(action, "legende")];
    if (written.some((text) => MARK.test(text.replace(ADDRESS, " ")))) {
      say(`${name} has no bold or italic: the marks *, _ and ~ are removed.`);
    }
    for (const text of written) {
      const size = onInstagram ? new TextEncoder().encode(text).length : [...text].length;
      if (size > (onInstagram ? MAX_INSTAGRAM_BYTES : MAX_MESSENGER_TEXT)) {
        const limit = onInstagram ? `${thousands(MAX_INSTAGRAM_BYTES)} bytes` : `${thousands(MAX_MESSENGER_TEXT)} characters`;
        say(`${name} takes ${limit} a message: the text leaves in several messages, cut between paragraphs.`);
      }
    }
    if (kind === "choix") {
      const options = (Array.isArray(action.options) ? action.options : []).filter(isObject);
      if (options.length > BUTTONS) {
        say(`${name} has no list: the ${options.length} choices are quick replies`
          + (onInstagram ? ", also written in the text (Instagram on a computer does not show quick replies)." : "."));
      } else if ([...textOf(action)].length > MAX_BUTTON_BODY) {
        say(`${name} takes ${MAX_BUTTON_BODY} characters above buttons: the choices are quick replies.`);
      }
    } else if (kind === "lien" && [...textOf(action)].length > MAX_BUTTON_BODY) {
      say(`${name} takes ${MAX_BUTTON_BODY} characters above a link button: the start of the text leaves before, in a message of its own.`);
    } else if (kind === "media" || kind === "carte") {
      if (textOf(action, "legende")) say(`${name} has no caption: it is a message of its own, right after the file.`);
      const address = textOf(action, "url").split("?", 1)[0].toLowerCase();
      if (kind === "media" && action.genre === "document" && onInstagram && !address.endsWith(".pdf")) {
        say("Instagram only takes PDF documents: the address of the file is written in a text.");
      }
    }
  }
  if (wire.citer && where === "messenger") say("Messenger cannot quote a message: the reply leaves without the quote.");
  if (wire.suivre) say(`${name} sends no status: bot.onStatus is not called for this reply.`);
  return Object.freeze(said);
}
