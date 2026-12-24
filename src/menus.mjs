// A menu with sub-menus, declared ONCE, for writing and for calls. You write what each choice does.
//
//   import { Bot } from "technas/bot";
//   import { MenuTree, Option } from "technas/menus";
//
//   const bot = new Bot("boutique");
//   bot.menu(new MenuTree("Que voulez-vous faire ?", [
//     new Option("Nos horaires", () => "Nous ouvrons de 8 h à 18 h."),
//     new Option("Mes commandes", new MenuTree("Laquelle ?", [
//       new Option("La dernière", () => "Elle part demain.", { afterSilence: 5 }),
//       new Option("La précédente", () => "Elle est livrée."),
//     ])),
//   ]), { calls: true });
//   export const handle = bot.handle;
//
// In writing: buttons, or a list beyond 3 choices, on every channel of the bot, with a way back in each sub-menu. On a
// call: one key per option, the choice announced at once, `*` to hear the menu again, `0` to go back, a goodbye when
// nobody answers. Everything is a setting: `calls: new CallSettings({ spoken: true, silence: 15 })`.
//
// Your function receives a `Pick` (and the context) and returns: a string (said or written, then the way back to the
// menu), nothing (the same menu), a `MenuTree` of the bot (it opens), a `Reply` in writing or a `Say` on a call.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { BotError, Choice, LIMITS, Menu, MenuChoice, MenuPhrases, READY_PHRASES, Reply, Say } from "./bot.mjs";

/** A menu holds this many options: the keys 1 to 9 of a call. In writing, the way back is the tenth line of the list. */
export const MAX_OPTIONS = 9;
/** Menus inside menus, the first one included. */
export const MAX_DEPTH = 6;

const STATE = "_menu";
const ID = /^menu_[0-9a-f]{12}$/;
const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const fail = (message) => new BotError("invalid_bot", message);
const sha = (text, length) => createHash("sha256").update(text, "utf8").digest("hex").slice(0, length);
const squeezed = (text) => text.split(/\s+/).filter(Boolean).join(" ");
const codeOf = (language) => (typeof language === "string" ? language.slice(0, 2).toLowerCase() : "");
const isText = (value) => typeof value === "string" && value.trim() !== "";

// A text checked once: a string, or one string per language ({ fr: "…", en: "…" }).
function wordsOf(value, what) {
  if (isText(value)) return value;
  if (isPlain(value) && Object.keys(value).length && Object.values(value).every(isText)) {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([language, text]) => [codeOf(language), text])));
  }
  throw fail(`${what} is a text, or one text per language: { fr: "…", en: "…" }.`);
}

// The text in this language, else in the language of the bot, else the first one written.
const inLanguage = (value, language, fallback) => (value === null || value === undefined ? ""
  : typeof value === "string" ? value : value[language] ?? value[fallback] ?? Object.values(value)[0]);

function only(given, known, what) {
  if (!isPlain(given)) throw fail(`${what} takes its options in an object.`);
  const stranger = Object.keys(given).find((name) => !known.includes(name));
  if (stranger) throw fail(`${what} does not know \`${stranger}\`: it takes ${known.join(", ")}.`);
}

function slug(text) {
  const plain = text.normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return plain || `o${sha(text, 12)}`;
}

/**
 * One choice of a `MenuTree`: what it is called, and where it leads.
 *
 *   new Option("Nos horaires", openingHours)                               // your function: (pick, ctx) => "…"
 *   new Option("Mes commandes", new MenuTree("Laquelle ?", [...]))         // a sub-menu
 *   new Option("Facile", play, { value: "easy", afterSilence: 4 })         // chosen by itself after 4 s of silence, on a call
 */
export class Option {
  /**
   * @param {string | Record<string, string>} title on the button, 20 characters at most
   * @param {Function | MenuTree} leadsTo your function, or a sub-menu
   * @param {{ said?: string | Record<string, string>, words?: string[] | Record<string, string[]>, value?: unknown, key?: string,
   *   afterSilence?: number, id?: string }} [options]
   */
  constructor(title, leadsTo, options = {}) {
    this.title = wordsOf(title, "new Option(title)");
    const first = typeof this.title === "string" ? this.title : Object.values(this.title)[0];
    const what = `new Option("${first}")`;
    if (typeof leadsTo !== "function" && !(leadsTo instanceof MenuTree)) {
      throw fail(`${what} leads to a function of yours, or to a MenuTree (a sub-menu): new Option("${first}", myFunction), without parentheses after its name.`);
    }
    only(options, ["said", "words", "value", "key", "afterSilence", "id"], what);
    const { said = null, words = [], value = null, key = null, afterSilence = null, id = null } = options;
    this.leadsTo = leadsTo;
    /** How the voice reads it, when the title is too short for that. */
    this.said = said === null ? null : wordsOf(said, `${what}: \`said\``);
    if (!Array.isArray(words) && !(isPlain(words) && Object.values(words).every(Array.isArray))) {
      throw fail(`${what}: \`words\` is a list of words, or one list per language.`);
    }
    /** More words the caller may SAY for it, with `new CallSettings({ spoken: true })`. */
    this.words = Array.isArray(words) ? Object.freeze([...words])
      : Object.freeze(Object.fromEntries(Object.entries(words).map(([language, list]) => [codeOf(language), Object.freeze([...list])])));
    /** Anything of yours, back in `pick.option.value`: one function then serves several options. */
    this.value = value;
    if (key !== null && !/^[1-9]$/.test(String(key))) throw fail(`${what}: \`key\` is "1" to "9". 0 and * go back and read again.`);
    /** Its key on a call. null: its place in the menu. */
    this.key = key === null ? null : String(key);
    if (afterSilence !== null && !(Number.isInteger(afterSilence) && afterSilence >= LIMITS.menuSilenceMin && afterSilence <= LIMITS.menuSilenceMax)) {
      throw fail(`${what}: \`afterSilence\` is whole seconds, ${LIMITS.menuSilenceMin} to ${LIMITS.menuSilenceMax}.`);
    }
    /** On a call, chosen by itself after this many seconds without an answer. One option per menu. */
    this.afterSilence = afterSilence;
    if (id !== null && !(typeof id === "string" && /^[a-z0-9_]{1,40}$/.test(id))) throw fail(`${what}: \`id\` is 1 to 40 lowercase letters, digits or underscores.`);
    /** Its name, stable from one version to the next: the old buttons of a chat keep working when you change the title. */
    this.id = id ?? slug(first);
    Object.freeze(this);
  }
}

function checked(options) {
  if (!Array.isArray(options) || options.some((option) => !(option instanceof Option))) {
    throw fail("The options of a MenuTree are a list of Option: new MenuTree(\"…\", [new Option(\"Nos horaires\", openingHours)]).");
  }
  if (!options.length) {
    throw fail("A MenuTree needs at least one option, and this one has none. When options: (ctx) => [...] finds nothing to offer, return one Option that "
      + "says so, e.g. [new Option(\"Tell me when\", notify)].");
  }
  if (options.length > MAX_OPTIONS) {
    throw fail(`A MenuTree has 1 to ${MAX_OPTIONS} options (the keys of a phone); this one has ${options.length}. Put some of them in a sub-menu.`);
  }
  for (const name of ["id", "key"]) {
    const given = options.map((option) => option[name]).filter((one) => one !== null);
    const twice = given.find((one, i) => given.indexOf(one) !== i);
    if (twice !== undefined) throw fail(`Two options of a MenuTree have the ${name} "${twice}": give each its own.`);
  }
  if (options.filter((option) => option.afterSilence !== null).length > 1) throw fail("One option at most is chosen by itself: keep one afterSilence in this MenuTree.");
  return Object.freeze([...options]);
}

class Opening {
  constructor(tree, before) {
    this.tree = tree;
    this.before = before;
    Object.freeze(this);
  }
}

/**
 * A menu: a question and its options, each leading to a function of yours or to another `MenuTree`.
 *
 *   new MenuTree("Que voulez-vous faire ?", [new Option("Nos horaires", openingHours)], { welcome: "Bienvenue." })
 *   new MenuTree("Quel thème ?", (ctx) => themesOf(ctx))      // the options of THIS person
 *
 * A function of options is called again to understand the answer: it only reads, and gives the same list to the same
 * person. Declare the menu with `bot.menu(TREE)`. `return TREE` from any handler opens it.
 */
export class MenuTree {
  /**
   * @param {string | Record<string, string>} text the question, read before the options
   * @param {Option[] | Function} options
   * @param {{ welcome?: string | Record<string, string> }} [more] welcome: said or written before it when the person arrives; first menu only
   */
  constructor(text, options, more = {}) {
    this.text = wordsOf(text, "new MenuTree(text)");
    only(more, ["welcome"], "new MenuTree(...)");
    this.welcome = more.welcome === undefined || more.welcome === null ? null : wordsOf(more.welcome, "new MenuTree(...): `welcome`");
    this.build = typeof options === "function" ? options : null;
    this.options = this.build ? Object.freeze([]) : checked(options);
    Object.freeze(this);
  }

  /** This menu, after a sentence: `return TREE.after("Test fini : 8 sur 10.")`. */
  after(sentence) {
    return new Opening(this, wordsOf(sentence, "MenuTree.after(sentence)"));
  }

  /** @internal Called by `bot.menu(...)`. */
  _navigation(bot, options) {
    return new Navigation(bot, this, options);
  }
}

/** What the person chose: what your function receives. Read only. */
export class Pick {
  constructor({ option, path = [], language = "fr", sender = "", message = null, entry = null }) {
    /** The option chosen: `.value`, `.id`. */
    this.option = option;
    /** The options that led there, from the first menu to this one (included). */
    this.path = Object.freeze([...path]);
    /** The language the menu speaks to this person. */
    this.language = language;
    /** The person: a phone number, or an id on Instagram, Messenger and Telegram. */
    this.sender = sender;
    /** The message, in writing. null on a call. */
    this.message = message;
    /** The key pressed, on a call. null in writing. */
    this.entry = entry;
    Object.freeze(this);
  }

  /** True on a call: return a `Say` there for more than a sentence, a `Reply` in writing. */
  get onCall() { return this.entry !== null; }

  /** True when the caller SAID the choice. */
  get spoken() { return this.entry?.spoken === true; }

  /** True when nobody answered and `afterSilence` made the choice. */
  get silent() { return this.entry?.silent === true; }
}

/**
 * The menus recorded once, played as they are on a call: no AI is spent to read them.
 *
 *   calls: new CallSettings({ recordings: Recordings.load(new URL("./menus.json", import.meta.url)) })
 *
 * `technas menus record` makes the files and `menus.json`. A recording is found by the exact words of the menu: change a
 * word, and the voice reads that menu itself until you record again. Never the old words by mistake.
 */
export class Recordings {
  constructor(baseUrl = "", files = {}, voice = "") {
    this.baseUrl = String(baseUrl ?? "").replace(/\/+$/, "");
    this.files = Object.freeze({ ...files });
    this.voice = String(voice ?? "");
    if (Object.keys(this.files).length && !this.baseUrl.startsWith("https://")) {
      throw fail("new Recordings(baseUrl): the public https address of the folder that holds the files.");
    }
    Object.freeze(this);
  }

  /** Reads the file `technas menus record` wrote. No file yet: no recording, the voice reads the menus. */
  static load(path) {
    let written;
    try {
      written = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT") return new Recordings();
      throw fail(`${path} cannot be read: make it again with \`technas menus record\`.`);
    }
    if (!isPlain(written) || !isPlain(written.files ?? {})) throw fail(`${path} is not a file of \`technas menus record\`: make it again.`);
    return new Recordings(written.base_url, written.files, written.voice);
  }

  /** The name of the recording of these words. */
  static nameOf(sentence) {
    return sha(squeezed(sentence), 20);
  }

  /** The address of the recording of exactly these words, or null. */
  url(sentence) {
    const file = this.files[Recordings.nameOf(sentence)];
    return file ? `${this.baseUrl}/${file}` : null;
  }
}

const SETTINGS = ["spoken", "secondListen", "sayLabels", "silence", "readings", "repeat", "back", "phrases", "recordings", "sounds", "voiceLine"];

/** How the menu behaves on a call. Every field has a value that suits most bots: `calls: true` is `new CallSettings()`. */
export class CallSettings {
  /**
   * @param {{ spoken?: boolean, secondListen?: boolean, sayLabels?: boolean, silence?: number | null, readings?: number | null, repeat?: string | null,
   *   back?: string | null, phrases?: MenuPhrases | Record<string, MenuPhrases> | null, recordings?: Recordings, sounds?: boolean, voiceLine?: boolean }} [given]
   */
  constructor(given = {}) {
    only(given, SETTINGS, "new CallSettings(...)");
    const { spoken = false, secondListen = false, sayLabels = false, silence = 20, readings = 3, repeat = "*", back = "0", phrases = null,
      recordings = new Recordings(), sounds = true, voiceLine = true } = given;
    for (const [name, value] of Object.entries({ spoken, secondListen, sayLabels, sounds, voiceLine })) {
      if (typeof value !== "boolean") throw fail(`CallSettings({ ${name} }) is true or false.`);
    }
    if (secondListen && !spoken) throw fail("CallSettings({ secondListen: true }) listens again to a choice SAID: add spoken: true.");
    if (sayLabels && !spoken) throw fail("CallSettings({ sayLabels: true }) invites the caller to SAY an option: add spoken: true.");
    for (const [name, value] of [["repeat", repeat], ["back", back]]) {
      if (value !== null && value !== "0" && value !== "*") throw fail(`CallSettings({ ${name} }) is "0", "*" or null: 1 to 9 are the options.`);
    }
    if (repeat !== null && repeat === back) throw fail("CallSettings({ repeat, back }): two different keys.");
    const perLanguage = isPlain(phrases);
    if (phrases !== null && !(phrases instanceof MenuPhrases) && !(perLanguage && Object.values(phrases).every((one) => one instanceof MenuPhrases))) {
      throw fail("CallSettings({ phrases }) is a MenuPhrases, or one per language: { fr: new MenuPhrases({ option: \"Pour {label}, tape {key}.\" }) }.");
    }
    if (!(recordings instanceof Recordings)) throw fail("CallSettings({ recordings }) is Recordings.load(new URL(\"./menus.json\", import.meta.url)).");
    /** true: the caller may also SAY the choice. false: the keys only. */
    this.spoken = spoken;
    /** With `spoken`: a short word that is no choice is heard a second time, in the language of the menu. */
    this.secondListen = secondListen;
    /** With `spoken`: the menu invites the caller to say the NAME of an option (« Dites « mes commandes », ou faites le 2. »). */
    this.sayLabels = sayLabels;
    /** Seconds without an answer before a goodbye and the end of the call (3 to 120). null: never. */
    this.silence = silence;
    /** A menu is read this many times at most, then goodbye (1 to 10). null: no limit. */
    this.readings = readings;
    /** The key that reads the menu again, or null. */
    this.repeat = repeat;
    /** The key that goes back to the menu before, or null. */
    this.back = back;
    /** Your sentences instead of the ready ones. */
    this.phrases = perLanguage ? Object.freeze(Object.fromEntries(Object.entries(phrases).map(([language, one]) => [codeOf(language), one]))) : phrases;
    /** The menus recorded with `technas menus record`: played instead of read. */
    this.recordings = recordings;
    /** false: no jingle when the call starts, no waiting music. */
    this.sounds = sounds;
    /** false: no voice model during the call; the sentences are read by speech synthesis. */
    this.voiceLine = voiceLine;
    Object.freeze(this);
  }

  /** Your sentences for this language, or null: the ready ones. */
  phrasesIn(language) {
    return this.phrases instanceof MenuPhrases || this.phrases === null ? this.phrases : this.phrases[language] ?? null;
  }
}

// What `bot.menu(...)` builds: it opens the menus and calls your functions.
class Navigation {
  constructor(bot, tree, options = {}) {
    only(options, ["written", "calls", "words"], "bot.menu(tree, options)");
    const { written = true, calls = false, words = ["menu"] } = options;
    if (typeof written !== "boolean") throw fail("bot.menu(tree, { written }) is true or false.");
    if (typeof calls !== "boolean" && !(calls instanceof CallSettings)) throw fail("bot.menu(tree, { calls }) is true, false or new CallSettings({ ... }).");
    if (!written && calls === false) throw fail("bot.menu(tree, { written: false }) needs calls: true: a menu is for writing, for calls, or for both.");
    if (!Array.isArray(words) || !words.every(isText)) throw fail("bot.menu(tree, { words }) is a list of words: { words: [\"menu\"] }.");
    this.bot = bot;
    this.tree = tree;
    this.written = written;
    this.calls = calls === true ? new CallSettings() : calls || null;
    this.settings = this.calls ?? new CallSettings();
    this.words = new Set(words.map((word) => squeezed(word).toLowerCase()));
    this.default = codeOf(bot.language) || "fr";
    this.places = [...this.#walk([], tree)];
    this.#check();
  }

  // ---- The tree ----

  * #walk(path, tree) {
    if (path.length >= MAX_DEPTH) throw fail(`A MenuTree goes ${MAX_DEPTH} menus deep at most: nobody follows further.`);
    if (path.length && tree.welcome !== null) throw fail("welcome is said by the first menu only: put this sentence in the text of the sub-menu.");
    yield { path, tree };
    for (const option of tree.options) if (option.leadsTo instanceof MenuTree) yield* this.#walk([...path, option], option.leadsTo);
  }

  /** The languages the texts are written in; the one of the bot when they are plain texts. */
  languages() {
    const found = new Set([this.default]);
    for (const { tree } of this.places) {
      for (const words of [tree.text, tree.welcome, ...tree.options.flatMap((option) => [option.title, option.said])]) {
        if (isPlain(words)) Object.keys(words).forEach((language) => found.add(language));
      }
    }
    return [...found];
  }

  // Every menu, in every language, built here: a mistake is told when the file loads, never to a caller.
  #check() {
    for (const language of this.languages()) {
      for (const place of this.places.filter(({ tree }) => !tree.build)) {
        const first = !place.path.length;
        if (this.written) this.#question(place, place.tree.options, language, { welcome: first });
        if (!this.calls) continue;
        const menu = this.#menu(place, place.tree.options, language, first);
        const most = first ? LIMITS.greetingLength : LIMITS.sayLength;
        if (menu.audio === null && menu.sentence.length > most) {
          throw fail(`The menu "${inLanguage(place.tree.text, language, this.default)}" takes ${menu.sentence.length} characters to read, ${most} at most `
            + `${first ? "(it is the greeting of the call)" : "on a call"}: fewer options, shorter titles, or a sub-menu.`);
        }
      }
    }
  }

  /** [language, words] of every menu the voice reads: what `technas menus record` records. */
  sentences() {
    const found = new Map();
    for (const language of this.calls ? this.languages() : []) {
      for (const place of this.places.filter(({ tree }) => !tree.build)) {
        for (const welcome of place.tree.welcome !== null ? [true, false] : [false]) {
          const { sentence } = this.#menu(place, place.tree.options, language, welcome);
          found.set(`${language} ${sentence}`, [language, sentence]);
        }
      }
    }
    return [...found.values()];
  }

  async #options(tree, ctx) {
    return tree.build ? checked(await tree.build(ctx)) : tree.options;
  }

  // The menu these options lead to, or null when the tree changed since.
  async #place(ids, ctx) {
    let place = { path: [], tree: this.tree };
    for (const id of ids) {
      const option = (await this.#options(place.tree, ctx)).find((one) => one.id === id);
      if (!(option?.leadsTo instanceof MenuTree)) return null;
      place = { path: [...place.path, option], tree: option.leadsTo };
    }
    return place;
  }

  #placeOf(tree) {
    const place = this.places.find((one) => one.tree === tree);
    if (!place) throw fail("The handler returned a MenuTree that is not in the menu of this bot: return the one given to bot.menu(...), or one of its sub-menus.");
    return place;
  }

  /** The language of this person: the one of their profile (`langue` or `language`) when the menu is written in it, else the one of the bot. */
  languageOf(ctx) {
    const known = this.languages();
    return [ctx.profile?.langue, ctx.profile?.language].map(codeOf).find((language) => language && known.includes(language)) ?? this.default;
  }

  #back(language, name) {
    return this.settings.phrasesIn(language)?.[name] ?? (READY_PHRASES[language] ?? READY_PHRASES.en)[name];
  }

  // ---- In writing ----

  #id(path) {
    return `menu_${sha(path.map((option) => option.id).join("/"), 12)}`;
  }

  #question(place, options, language, { welcome = false, before = "" } = {}) {
    let text = squeezed(inLanguage(place.tree.text, language, this.default));
    if (welcome && place.tree.welcome !== null) text = `${inLanguage(place.tree.welcome, language, this.default)}\n\n${text}`;
    const choices = options.map((option) => new Choice(this.#id([...place.path, option]), inLanguage(option.title, language, this.default)));
    if (place.path.length) choices.push(new Choice(this.#id(place.path.slice(0, -1)), this.#back(language, "backTitle")));
    return before ? Reply.text(before).choices(text, ...choices) : Reply.choices(text, ...choices);
  }

  /** Why this message is for the menu: "choice", "open", or null when it is not. */
  reads(message) {
    if (!this.written) return null;
    if (message.choice !== null) {
      if (ID.test(message.choice)) return "choice";
    } else if (this.words.has(squeezed(message.text ?? "").toLowerCase())) return "open";
    return this.bot.hears() ? null : "open";
  }

  /** What the menu answers to this message: a value a handler may return. */
  async answer(why, message, ctx) {
    const language = this.languageOf(ctx);
    let place = { path: [], tree: this.tree };
    if (why === "choice") {
      const path = await this.#pathOf(message.choice, ctx);
      const last = path?.at(-1);
      if (last && !(last.leadsTo instanceof MenuTree)) {
        const value = await last.leadsTo(new Pick({ option: last, path, language, sender: message.sender, message }), ctx);
        const here = { path: path.slice(0, -1), tree: path.length > 1 ? path.at(-2).leadsTo : this.tree };
        if (value === undefined || value === null) return this.#question(here, await this.#options(here.tree, ctx), language);
        if (typeof value !== "string") return value;
        return value.length <= LIMITS.choicesTextLength
          ? Reply.choices(value, new Choice(this.#id(here.path), this.#back(language, "backTitle"))) : Reply.text(value);
      }
      if (path) place = { path, tree: last ? last.leadsTo : this.tree };
    }
    return this.#question(place, await this.#options(place.tree, ctx), language, { welcome: why === "open" });
  }

  // The options behind the id of a button: the fixed menus first, then those a function gives.
  async #pathOf(chosen, ctx) {
    const look = async (path, tree, functions) => {
      if (this.#id(path) === chosen) return path;
      if (tree.build && !functions) return null;
      for (const option of await this.#options(tree, ctx)) {
        const here = [...path, option];
        const found = option.leadsTo instanceof MenuTree ? await look(here, option.leadsTo, functions) : this.#id(here) === chosen ? here : null;
        if (found) return found;
      }
      return null;
    };
    return await look([], this.tree, false) ?? look([], this.tree, true);
  }

  /** A `MenuTree` returned by a handler becomes its question; anything else stays as it is. */
  async writtenReply(value, ctx) {
    if (!(value instanceof MenuTree) && !(value instanceof Opening)) return value;
    if (!this.written) throw fail("The handler returned a MenuTree in writing, and bot.menu(tree, { written: false }) keeps it for calls.");
    const { tree, before } = value instanceof Opening ? value : { tree: value, before: null };
    const language = this.languageOf(ctx);
    return this.#question(this.#placeOf(tree), await this.#options(tree, ctx), language, { before: inLanguage(before, language, this.default) });
  }

  // ---- On a call ----

  #keys(options) {
    const taken = new Set(options.map((option) => option.key));
    const free = [..."123456789"].filter((key) => !taken.has(key));
    return new Map(options.map((option) => [option.key ?? free.shift(), option]));
  }

  #ending(language, silence, chosen) {
    const { readings, repeat, spoken, secondListen, sayLabels } = this.settings;
    return { silence, default: chosen, maxReadings: readings, repeat, language, phrases: this.settings.phrasesIn(language), voice: spoken, secondListen, sayLabels };
  }

  // The `Menu` of a call for this place: its options on 1 to 9, the way back on 0.
  #menu(place, options, language, welcome = false) {
    const keys = this.#keys(options);
    const choices = [...keys].map(([key, option]) => this.#spokenChoice(key, option, language)).sort((a, b) => (a.key < b.key ? -1 : 1));
    if (place.path.length && this.settings.back !== null) choices.push(new MenuChoice(this.settings.back, this.#back(language, "back")));
    const [chosen, option] = [...keys].find(([, one]) => one.afterSilence !== null) ?? [null, null];
    const intro = [welcome ? inLanguage(place.tree.welcome, language, this.default) : "", inLanguage(place.tree.text, language, this.default)].filter(Boolean).join(" ");
    const ending = this.#ending(language, option ? option.afterSilence : this.settings.silence, chosen);
    const menu = new Menu(intro, choices, ending);
    const recorded = this.settings.recordings.url(menu.sentence);
    return recorded === null ? menu : new Menu(intro, choices, { ...ending, audio: recorded });
  }

  #spokenChoice(key, option, language) {
    const title = inLanguage(option.title, language, this.default);
    const label = inLanguage(option.said, language, this.default) || title;
    const words = Array.isArray(option.words) ? option.words : option.words[language] ?? [];
    return new MenuChoice(key, label, { words: [...new Set([...(title === label ? [] : [title]), ...words])] });
  }

  async #open(place, ctx, { before = "", welcome = false, read = 1 } = {}) {
    ctx.state[STATE] = { at: place.path.map((option) => option.id), read };
    return this.#menu(place, await this.#options(place.tree, ctx), this.languageOf(ctx), welcome).say(before);
  }

  // A sentence of yours, then the way back to the menu it was chosen in.
  #answered(place, ctx, sentence) {
    const language = this.languageOf(ctx);
    ctx.state[STATE] = { at: place.path.map((option) => option.id), read: 1, said: true };
    const key = this.settings.back ?? "0";
    const ending = this.#ending(language, this.settings.silence, null);
    return new Menu("", [new MenuChoice(key, this.#back(language, "back"))], { ...ending, repeat: ending.repeat === key ? null : ending.repeat }).say(sentence);
  }

  /** What this turn of a call says: the menu, your function, or the handler you declared. */
  async speak(event, received, ctx) {
    const at = isPlain(ctx.state[STATE]) ? ctx.state[STATE] : null;
    if (event === "call.keys" && at) {
      const place = await this.#place(at.at ?? [], ctx);
      const chosen = place && await this.#chosen(place, at.said === true, received, ctx);
      if (chosen) return this.#said(chosen.value, place, ctx);
    }
    const own = this.bot.hook(event);
    if (own) return this.#said(await own(received, ctx), { path: [], tree: this.tree }, ctx, true);
    if (event === "call.start") {
      const say = await this.#open({ path: [], tree: this.tree }, ctx, { welcome: true });
      const quiet = this.calls.sounds ? say : say.withoutSounds();
      return this.calls.voiceLine ? quiet : quiet.withoutVoiceLine();
    }
    return this.#again(at, ctx);
  }

  // { value }: what the choice of this key gives; null when the key is no choice of the menu being read.
  async #chosen(place, said, entry, ctx) {
    const { back } = this.settings;
    if (said) return entry.keys === (back ?? "0") ? { value: await this.#open(place, ctx) } : null;      // the only choice is the way back
    if (place.path.length && entry.keys === back) {
      const parent = place.path.slice(0, -1);
      return { value: await this.#open({ path: parent, tree: parent.at(-1)?.leadsTo ?? this.tree }, ctx) };
    }
    const option = this.#keys(await this.#options(place.tree, ctx)).get(entry.keys);
    if (!option) return null;
    const path = [...place.path, option];
    if (option.leadsTo instanceof MenuTree) return { value: await this.#open({ path, tree: option.leadsTo }, ctx) };
    return { value: await option.leadsTo(new Pick({ option, path, language: this.languageOf(ctx), sender: entry.sender, entry }), ctx) };
  }

  async #said(value, place, ctx, own = false) {
    if (value instanceof MenuTree || value instanceof Opening) {
      const { tree, before } = value instanceof Opening ? value : { tree: value, before: null };
      return this.#open(this.#placeOf(tree), ctx, { before: inLanguage(before, this.languageOf(ctx), this.default) });
    }
    if (own) {                                                          // a handler of yours leads: the menu lets go
      delete ctx.state[STATE];
      return value;
    }
    if (value === undefined || value === null) return this.#open(place, ctx);
    if (typeof value === "string") return this.#answered(place, ctx, value);
    if (value instanceof Say && value.menu === null) delete ctx.state[STATE];
    return value;
  }

  // Something that is no choice reached the bot: the menu again, a limited number of times, then goodbye.
  async #again(at, ctx) {
    const language = this.languageOf(ctx);
    const place = await this.#place(at?.at ?? [], ctx) ?? { path: [], tree: this.tree };
    const read = (Number(at?.read) || 0) + 1;
    if (this.settings.readings !== null && read > this.settings.readings) {
      delete ctx.state[STATE];
      return new Say(this.#back(language, "goodbye")).hangup();
    }
    return this.#open(place, ctx, { before: at ? this.#back(language, "unknown") : "", read });
  }
}
