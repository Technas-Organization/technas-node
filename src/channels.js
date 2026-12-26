// What changes when the same reply leaves on Instagram, Messenger, Telegram or Technas Chat instead of WhatsApp.
//
// The bot is written once. Technas renders each reply for the channel of the person; what the channel does not have
// is replaced, never dropped in silence. `result.fallbacks` (after `bot.testMessage(…, { channel: Channel.INSTAGRAM })`)
// and `technas run . --message "…" --channel instagram` list these replacements before anyone sees them.
//
//   import { fallbacks } from "technas/channels";
//   fallbacks(result.wire, "instagram");      // ["Instagram has no list: the 5 choices are quick replies, …"]
//
// This module is read on your machine only: it does not travel with the bot.

import { readFileSync } from "node:fs";

const frozen = (value) => {
  if (typeof value === "object" && value !== null) Object.values(value).forEach(frozen);
  return Object.freeze(value);
};
/**
 * One sheet per channel ("whatsapp", "instagram", "messenger", "telegram", "technas_chat"): the size of a text, buttons, lists,
 * captions, quotes, documents. The very file Technas reads when it sends (`channel_sheets.json`); nothing about a
 * channel is written anywhere else in this module.
 */
export const SHEETS = frozen(JSON.parse(readFileSync(new URL("./channel_sheets.json", import.meta.url), "utf8")).canaux);

/** The text above the buttons, on Instagram and Messenger (a title of 20 characters at most fits everywhere). */
export const MAX_BUTTON_BODY = SHEETS.instagram.boutons.corps;
/** One message on Instagram, counted in bytes (an accented letter is two). Longer: several messages. */
export const MAX_INSTAGRAM_BYTES = SHEETS.instagram.texte.max;
/** One message on Messenger, counted in characters. Longer: several messages. */
export const MAX_MESSENGER_TEXT = SHEETS.messenger.texte.max;
const MARK = /(?<![\p{L}\p{N}_])([*_~])(?=\S)([^\n]+?)(?<=\S)\1(?![\p{L}\p{N}_])/u;
const ADDRESS = /https?:\/\/\S+/g;
// How a sheet counts a text (`texte.unite`), and the word for it. Telegram counts an emoji as two.
const MEASURES = {
  octets: [(text) => new TextEncoder().encode(text).length, "bytes"],
  signes: [(text) => [...text].length, "characters"],
  utf16: [(text) => text.length, "characters"],
};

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
  if (!Object.hasOwn(SHEETS, where) || where === "whatsapp" || !isObject(wire)) return Object.freeze([]);
  const sheet = SHEETS[where];
  const name = sheet.nom;
  const [measure, unit] = MEASURES[sheet.texte.unite];
  const said = [];
  const say = (sentence) => {
    if (!said.includes(sentence)) said.push(sentence);
  };
  for (const action of (Array.isArray(wire.actions) ? wire.actions : []).filter(isObject)) {
    const kind = action.type;
    const written = [textOf(action), textOf(action, "legende")];
    if (sheet.marques === "retirees" && written.some((text) => MARK.test(text.replace(ADDRESS, " ")))) {
      say(`${name} has no bold or italic: the marks *, _ and ~ are removed.`);
    }
    for (const text of written) {
      if (measure(text) > sheet.texte.max) {
        say(`${name} takes ${thousands(sheet.texte.max)} ${unit} a message: the text leaves in several messages, cut between paragraphs.`);
      }
    }
    if (kind === "choix") {
      const options = (Array.isArray(action.options) ? action.options : []).filter(isObject);
      if (options.length > sheet.boutons.max) {
        if (sheet.liste.mode === "reponses_rapides") {
          say(`${name} has no list: the ${options.length} choices are quick replies`
            + (sheet.liste.ecrire_les_choix ? `, also written in the text (${name} on a computer does not show quick replies).` : "."));
        } else if (sheet.liste.mode === "boutons") {
          say(`${name} has no list: the ${options.length} choices are buttons under the message, one a line.`);
        }
      } else if (sheet.liste.mode === "reponses_rapides" && [...textOf(action)].length > sheet.boutons.corps) {
        say(`${name} takes ${sheet.boutons.corps} characters above buttons: the choices are quick replies.`);
      }
    } else if (kind === "lien" && [...textOf(action)].length > sheet.lien.corps) {
      say(`${name} takes ${thousands(sheet.lien.corps)} characters above a link button: the start of the text leaves before, in a message of its own.`);
    } else if (kind === "media" || kind === "carte") {
      const caption = textOf(action, "legende");
      if (caption && sheet.legende.mode === "a_part") {
        say(`${name} has no caption: it is a message of its own, right after the file.`);
      } else if (caption && measure(caption) > sheet.legende.max) {
        say(`${name} takes ${thousands(sheet.legende.max)} ${unit} in a caption: a longer one is a message of its own, right after the file.`);
      }
      const address = textOf(action, "url").split("?", 1)[0].toLowerCase();
      if (kind === "media" && action.genre === "document" && sheet.documents === "pdf" && !address.endsWith(".pdf")) {
        say(`${name} only takes PDF documents: the address of the file is written in a text.`);
      }
      if (kind === "media" && action.genre === "sticker" && sheet.stickers === "image") {
        say(`${name} has no sticker of your own: the file leaves as an image, or as its address when ${name} does not take it.`);
      }
    }
  }
  if (wire.citer && !sheet.citation) say(`${name} cannot quote a message: the reply leaves without the quote.`);
  if (wire.suivre && !sheet.accuses) say(`${name} sends no status: bot.onStatus is not called for this reply.`);
  return Object.freeze(said);
}
