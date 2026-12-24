// A menu with sub-menus, declared once, for writing and for calls. See menus.mjs.
import type { CallKeys, Context, MenuPhrases, Message, Reply, Say } from "./bot.mjs";

export declare const MAX_OPTIONS: 9;
export declare const MAX_DEPTH: 6;

/** A text, or one text per language: `{ fr: "Nos horaires", en: "Opening hours" }`. */
export type Words = string | Readonly<Record<string, string>>;

/** What your function returns: a string (then the way back to the menu), nothing (the same menu), a MenuTree of the bot, a Reply in writing, a Say on a call. */
export type Picked = string | null | undefined | void | MenuTree | Opening | Reply | Say;
export type PickHandler = (pick: Pick, ctx: Context) => Picked | Promise<Picked>;

export interface OptionOptions {
  /** How the voice reads it, when the title is too short for that. */
  said?: Words;
  /** More words the caller may SAY for it, with `new CallSettings({ spoken: true })`. */
  words?: readonly string[] | Readonly<Record<string, readonly string[]>>;
  /** Anything of yours, back in `pick.option.value`. */
  value?: unknown;
  /** Its key on a call, "1" to "9". Left out: its place in the menu. */
  key?: string;
  /** On a call, chosen by itself after this many seconds without an answer (3 to 120). One option per menu. */
  afterSilence?: number;
  /** Its name, stable from one version to the next. Left out: made from the title. */
  id?: string;
}

/** One choice of a `MenuTree`: its title (20 characters at most), and your function or a sub-menu. */
export declare class Option {
  constructor(title: Words, leadsTo: PickHandler | MenuTree, options?: OptionOptions);
  readonly title: Words;
  readonly leadsTo: PickHandler | MenuTree;
  readonly said: Words | null;
  readonly words: readonly string[] | Readonly<Record<string, readonly string[]>>;
  readonly value: any;
  readonly key: string | null;
  readonly afterSilence: number | null;
  readonly id: string;
}

/** A menu, after a sentence: what `TREE.after("…")` gives. Return it from a handler. */
export interface Opening {
  readonly tree: MenuTree;
  readonly before: Words;
}

/** A menu: a question and its options (or a function that gives those of this person). */
export declare class MenuTree {
  constructor(text: Words, options: readonly Option[] | ((ctx: Context) => readonly Option[] | Promise<readonly Option[]>), more?: { welcome?: Words });
  readonly text: Words;
  readonly welcome: Words | null;
  readonly options: readonly Option[];
  readonly build: ((ctx: Context) => readonly Option[] | Promise<readonly Option[]>) | null;
  /** This menu, after a sentence: `return TREE.after("Test fini : 8 sur 10.")`. */
  after(sentence: Words): Opening;
}

/** What the person chose: what your function receives. */
export declare class Pick {
  readonly option: Option;
  /** The options that led there, from the first menu to this one (included). */
  readonly path: readonly Option[];
  readonly language: string;
  readonly sender: string;
  /** The message, in writing. null on a call. */
  readonly message: Message | null;
  /** The key pressed, on a call. null in writing. */
  readonly entry: CallKeys | null;
  readonly onCall: boolean;
  /** True when the caller SAID the choice. */
  readonly spoken: boolean;
  /** True when nobody answered and `afterSilence` made the choice. */
  readonly silent: boolean;
}

/** The menus recorded with `technas menus record`, played as they are: no AI is spent to read them. */
export declare class Recordings {
  constructor(baseUrl?: string, files?: Readonly<Record<string, string>>, voice?: string);
  readonly baseUrl: string;
  readonly files: Readonly<Record<string, string>>;
  readonly voice: string;
  /** Reads `menus.json`. No file yet: no recording, the voice reads the menus. */
  static load(path: string | URL): Recordings;
  static nameOf(sentence: string): string;
  url(sentence: string): string | null;
}

export interface CallSettingsOptions {
  /** true: the caller may also SAY the choice. Default: false, the keys only. */
  spoken?: boolean;
  /** With `spoken`: a short word that is no choice is heard a second time. Default: false. */
  secondListen?: boolean;
  /** With `spoken`: the menu invites the caller to say the NAME of an option. Keys and numbers are accepted as before. Default: false. */
  sayLabels?: boolean;
  /** Seconds without an answer before a goodbye and the end of the call, 3 to 120. Default: 20. null: never. */
  silence?: number | null;
  /** A menu is read this many times at most, 1 to 10. Default: 3. null: no limit. */
  readings?: number | null;
  /** The key that reads the menu again. Default: "*". null: none. */
  repeat?: "0" | "*" | null;
  /** The key that goes back to the menu before. Default: "0". null: none. */
  back?: "0" | "*" | null;
  /** Your sentences instead of the ready ones, or one set per language. */
  phrases?: MenuPhrases | Readonly<Record<string, MenuPhrases>> | null;
  recordings?: Recordings;
  /** false: no jingle when the call starts, no waiting music. Default: true. */
  sounds?: boolean;
  /** false: no voice model during the call. Default: true. */
  voiceLine?: boolean;
}

/** How the menu behaves on a call. `calls: true` is `new CallSettings()`. */
export declare class CallSettings {
  constructor(given?: CallSettingsOptions);
  readonly spoken: boolean;
  readonly secondListen: boolean;
  readonly sayLabels: boolean;
  readonly silence: number | null;
  readonly readings: number | null;
  readonly repeat: string | null;
  readonly back: string | null;
  readonly phrases: MenuPhrases | Readonly<Record<string, MenuPhrases>> | null;
  readonly recordings: Recordings;
  readonly sounds: boolean;
  readonly voiceLine: boolean;
  phrasesIn(language: string): MenuPhrases | null;
}
