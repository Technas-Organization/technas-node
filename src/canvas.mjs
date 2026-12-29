// `technas/canvas`: draw the screen of a video call from your code. You describe it, Technas draws it.
//
//   import { Bot, Channel, Keypad, Say } from "technas/bot";
//   import { ExamQuestion, Shown } from "technas/canvas";
//
//   const bot = new Bot("examen", { channels: [Channel.TECHNAS_CHAT] });
//   bot.keypad(new Keypad({ maxKeys: 1 }));
//   bot.callShow();
//
//   bot.onCallKeys((entry, ctx) => {
//     /** @type {ExamQuestion} */
//     const question = new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?",
//       choices: ["Lomé", "Accra", "Cotonou"], shown: Shown.TEXT, seconds: 20, elapsed: 34 });
//     return new Say("Question 3. Quelle est la capitale du Togo ?").show(question);
//   });
//
// Three levels, from the simplest to the freest:
//
// 1. the templates of Technas, nothing to draw: `new ExamQuestion({ … })` and `new ExamPanel(title, lines)`;
// 2. a `Canvas`: you place `Text`, `Box`, `Circle`, `Image`, `Clock` and `Bar` yourself;
// 3. an image you made: `new Say("…").show("https://…")`, as before.
//
// `new Say("…").show(…)` takes any of the three. Technas draws a canvas with its own fonts (the same picture whether the
// bot is written in Node or in Python) and shows it in the video of the call, in place of the face of the assistant. A
// `Clock` and a `Bar` then move at Technas, second by second: your code is not called again, and sends no other image.
// Time starts when the picture arrives in the call.
//
//   import { Align, Bar, Box, Canvas, Circle, Clock, Text, Weight } from "technas/canvas";
//
//   /** @returns {Canvas} */
//   function myScreen() {
//     return new Canvas({ width: 720, height: 720, background: "#0F1B2D", items: [
//       new Text("Question 3 sur 10", { x: 36, y: 30, size: 34, color: "#F2B441", weight: Weight.BOLD }),
//       Clock.elapsed({ start: 34, x: 684, y: 34, size: 26, color: "#9FB3CC", align: Align.RIGHT }),
//       new Box({ x: 36, y: 240, width: 648, height: 94, color: "#1B2B45", radius: 20 }),
//       new Circle({ x: 86, y: 287, radius: 31, color: "#F2B441" }),
//       new Text("1", { x: 86, y: 268, size: 38, color: "#0F1B2D", weight: Weight.BOLD, align: Align.CENTER }),
//       new Text("Lomé", { x: 140, y: 270, size: 34, width: 520 }),
//       Clock.remaining(20, { x: 36, y: 610, size: 44, color: "#F2B441", alertBelow: 7, alertColor: "#F26D5B" }),
//       Bar.remaining(20, { x: 36, y: 668, width: 648, height: 22, color: "#F2B441", track: "#1B2B45", radius: 11,
//         alertBelow: 7, alertColor: "#F26D5B" }),
//     ] });
//   }
//
// Positions and sizes are whole numbers, in points of the canvas, from its top left corner. Colors are "#RRGGBB".
// Everything else is an object or a constant (`Align`, `Weight`, `Fit`, `ClockFormat`, `Shown`): never a plain object,
// never a free string. Technas has the fonts, this module has none: it cannot measure a text. Give a text a `width`,
// `maxLines` and `minSize`, and Technas cuts it at the words, shrinks it down to `minSize`, then ends it with « … ».
// Never put two texts side by side on one line by guessing a width.
//
// The templates are written here with the canvas itself: `new ExamQuestion({ … }).canvas()` returns the `Canvas` it
// draws. Read it, copy it, change a color, add your logo, and show yours.
//
// Everything is checked when it is built: a `ReplyError` says what to write. A canvas is shown only where `canShow` is
// true (a video call on Technas Chat), for a bot with `bot.callShow()`.
//
// THIS FILE TRAVELS WITH YOUR CODE, next to bot.mjs, when the bot imports it. It imports bot.mjs and files.mjs.

import { LIMITS, ReplyError, constants, namesOf } from "./bot.mjs";
import { StoredFile } from "./files.mjs";

export { ReplyError };

/** A side of a canvas, in points: an even number from MIN_CANVAS_SIDE to MAX_CANVAS_SIDE. */
export const MIN_CANVAS_SIDE = 240;
export const MAX_CANVAS_SIDE = 720;
/** What a canvas holds at most: objects, images among them, and objects that move (clocks and bars). */
export const MIN_CANVAS_ITEMS = 1;
export const MAX_CANVAS_ITEMS = 80;
export const MAX_CANVAS_IMAGES = 4;
export const MAX_CANVAS_MOVING = 6;
/** The whole description of a canvas, written as compact JSON in UTF-8, holds in this many bytes. */
export const MAX_CANVAS_BYTES = 16_000;
/** Characters of one `Text`. */
export const MAX_CANVAS_TEXT = 300;
/** The size of a text, in points; and the lines a `Text` with a `width` may take. */
export const MIN_TEXT_SIZE = 10;
export const MAX_TEXT_SIZE = 200;
export const MAX_TEXT_LINES = 12;
/** The longest radius: of a `Circle`, and of the corners of a `Box`, an `Image` or a `Bar`. */
/** The corners of a Box, an Image and a Bar go from 0 to MAX_RADIUS; a circle has a radius of MIN_CIRCLE_RADIUS at least. */
export const MIN_CIRCLE_RADIUS = 1;
export const MAX_RADIUS = 360;
/** Seconds a clock counts down from and a bar lasts; `start` and `elapsed` go from 0 to MAX_CLOCK_START. */
export const MIN_CLOCK_SECONDS = 1;
export const MAX_CLOCK_SECONDS = 3600;
export const MAX_CLOCK_START = 35_999;
/** The answers of an `ExamQuestion`: one key each, from 1. */
export const MIN_EXAM_CHOICES = 2;
export const MAX_EXAM_CHOICES = 4;
/** The highest `number` and `total` of an `ExamQuestion`, and the lines of an `ExamPanel`. */
export const MAX_EXAM_NUMBER = 999;
export const MAX_PANEL_LINES = 6;
/** Under this many seconds left, the clock and the bar of an `ExamQuestion` take the color `ExamStyle.alert`. */
export const EXAM_ALERT_BELOW = 7;

/** Where `x` is in a `Text` or a `Clock`: its left edge, its center or its right edge. */
export const Align = constants({ Left: "gauche", Center: "centre", Right: "droite" });
/** How heavy a text is: Inter Regular, Inter SemiBold or Inter ExtraBold. */
export const Weight = constants({ Regular: "normal", Semibold: "demi", Bold: "gras" });
/** How an `Image` fills its frame. `CONTAIN`: the whole image, with margins. `COVER`: the whole frame, cut. */
export const Fit = constants({ Contain: "contenir", Cover: "couvrir" });
/** What a `Clock` writes. `MINUTES`: `00:05`. `SECONDS`: `5 s`, Technas draws the unit next to the number. `NUMBER`: `5`, the number alone. */
export const ClockFormat = constants({ Minutes: "mm:ss", Seconds: "s", Number: "n" });
/**
 * What an `ExamQuestion` shows of the question. `TEXT`: the question and each answer with its key. `LISTEN`:
 * « Écoute attentivement » and the keys, nothing of what is said is written. `PICTURE`: a picture and the keys.
 */
export const Shown = constants({ Text: "texte", Listen: "ecoute", Picture: "photo" });

// Which way a clock or a bar goes, as Technas reads it.
const DOWN = "descend";
const UP = "monte";
// What `say.show(…)` of bot.mjs asks an object for its canvas with. bot.mjs never imports this file: it travels alone.
const DRAWN = Symbol.for("technas.canvas");
const BUILD = Symbol("built by Clock.remaining, Clock.elapsed, Bar.remaining or Bar.elapsed");
const COLOR = /^#[0-9A-Fa-f]{6}$/;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isPlain = (value) => isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const show = (value) => {
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "a function";
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text.length > 60 ? `${text.slice(0, 57)}...` : text;
  } catch {
    return Object.prototype.toString.call(value);
  }
};
const kindOf = (value) => (value === null ? "null" : Array.isArray(value) ? "an array" : isPlain(value) ? "a plain object" : typeof value === "object" ? value.constructor?.name ?? "an object" : `a ${typeof value}`);
const named = (kind, values) => {
  const names = namesOf(values).map((name) => `${kind}.${name}`);
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
};

function optionsOf(where, given, known, example) {
  if (given === undefined) return {};
  if (!isPlain(given)) throw new ReplyError(`${where}: the options are a plain object, e.g. ${example}, received ${show(given)}.`);
  const unknown = Object.keys(given).find((key) => !known.includes(key));
  if (unknown) throw new ReplyError(`${where} takes { ${known.join(", ")} }: \`${unknown}\` is not one of them. E.g. ${example}.`);
  return given;
}

function whole(value, what, low, high, example) {
  if (!Number.isInteger(value) || value < low || value > high) {
    throw new ReplyError(`${what}: a whole number from ${low} to ${high}, received ${show(value)}. E.g. ${example}.`);
  }
  return value;
}

function point(value, what, example) {
  if (!Number.isInteger(value)) {
    throw new ReplyError(`${what}: a whole number of points from the top left corner of the canvas, received ${show(value)}. E.g. ${example}.`);
  }
  return value;
}

function colorOf(value, what) {
  if (typeof value !== "string" || !COLOR.test(value)) {
    throw new ReplyError(`${what}: a color is "#RRGGBB", six hexadecimal digits after the #, e.g. "#F2B441", received ${show(value)}.`);
  }
  return value.toUpperCase();
}

function constantOf(value, kind, values, what) {
  if (typeof value !== "string" || !namesOf(values).some((name) => values[name] === value)) {
    throw new ReplyError(`${what}: ${named(kind, values)}, received ${show(value)}. A constant, never a free string.`);
  }
  return value;
}

function words(value, what, example) {
  if (typeof value !== "string") throw new ReplyError(`${what}: a string, received ${show(value)}. E.g. ${example}.`);
  if (!value.trim()) throw new ReplyError(`${what}: a text that is not empty. E.g. ${example}.`);
  const length = [...value].length;
  if (length > MAX_CANVAS_TEXT) {
    throw new ReplyError(`${what}: the text has ${length} characters, ${MAX_CANVAS_TEXT} at most. Shorten it, or write it in two Text.`);
  }
  return value;
}

function alertOf(below, color, what) {
  if (below === null && color === null) return [null, null];
  if (below === null || color === null) {
    throw new ReplyError(`${what}: alertBelow and alertColor go together, e.g. alertBelow: 7, alertColor: "#F26D5B". Leave both out for no alert.`);
  }
  return [whole(below, `${what}, alertBelow`, MIN_CLOCK_SECONDS, MAX_CLOCK_SECONDS, "alertBelow: 7"), colorOf(color, `${what}, alertColor`)];
}

const alertWire = (below, color) => (below === null ? {} : { alerte: { sous: below, couleur: color } });

/**
 * A text. `x` is its left edge, its center or its right edge (`align`); `y` is the top of its first line.
 *
 *   new Text("Question 3 sur 10", { x: 36, y: 30, size: 34, color: "#F2B441", weight: Weight.BOLD })
 *   new Text("Quelle est la capitale du Togo ?", { x: 36, y: 96, size: 38, width: 648, maxLines: 3, minSize: 24 })
 *
 * `size`: MIN_TEXT_SIZE to MAX_TEXT_SIZE points. `width`: the room the text has, in points. With it, Technas cuts the
 * text at the words over `maxLines` lines (1 to MAX_TEXT_LINES), shrinks it down to `minSize` when it does not fit,
 * then ends it with « … ». Without `width` the text is one line, as long as it is. MAX_CANVAS_TEXT characters at most.
 */
export class Text {
  /**
   * @param {string} text what is written
   * @param {{ x: number, y: number, size?: number, color?: string, weight?: string, align?: string, width?: number | null, maxLines?: number, minSize?: number | null }} options
   */
  constructor(text, options) {
    const example = "new Text(\"Lomé\", { x: 140, y: 270, size: 34 })";
    words(text, "new Text(text, { … })", example);
    const { x, y, size = 32, color = "#FFFFFF", weight = Weight.SEMIBOLD, align = Align.LEFT, width = null, maxLines = 1, minSize = null }
      = optionsOf("new Text(text, { … })", options, ["x", "y", "size", "color", "weight", "align", "width", "maxLines", "minSize"], example);
    /** What is written. */
    this.text = text;
    this.x = point(x, "new Text(text, { x })", example);
    this.y = point(y, "new Text(text, { y })", example);
    this.size = whole(size, "new Text(text, { size })", MIN_TEXT_SIZE, MAX_TEXT_SIZE, "size: 34");
    this.color = colorOf(color, "new Text(text, { color })");
    this.weight = constantOf(weight, "Weight", Weight, "new Text(text, { weight })");
    this.align = constantOf(align, "Align", Align, "new Text(text, { align })");
    this.maxLines = whole(maxLines, "new Text(text, { maxLines })", 1, MAX_TEXT_LINES, "maxLines: 3");
    if (width === null) {
      if (maxLines !== 1 || minSize !== null) {
        throw new ReplyError("new Text(text, { maxLines, minSize }): a text is cut into lines and shrunk inside a width. Give it one, "
          + "e.g. new Text(\"…\", { x: 36, y: 96, width: 648, maxLines: 3, minSize: 24 }).");
      }
    } else whole(width, "new Text(text, { width })", 1, MAX_CANVAS_SIDE, "width: 648");
    /** The room the text has, in points, or null: one line, as long as it is. */
    this.width = width;
    /** The smallest size Technas may shrink the text to, or null: it is never shrunk. */
    this.minSize = minSize === null ? null : whole(minSize, "new Text(text, { minSize }), which goes up to size", MIN_TEXT_SIZE, size, "minSize: 24");
    Object.freeze(this);
  }

  /** The text as Technas receives it. You never need to call it. */
  toWire() {
    return { type: "texte", texte: this.text, x: this.x, y: this.y, taille: this.size, couleur: this.color, poids: this.weight, ancre: this.align,
      ...(this.width === null ? {} : { largeur: this.width }), lignes: this.maxLines, ...(this.minSize === null ? {} : { taille_min: this.minSize }) };
  }
}

/**
 * A rectangle, with round corners or not. `x` and `y` are its top left corner.
 *
 *   new Box({ x: 36, y: 240, width: 648, height: 94, color: "#1B2B45", radius: 20 })
 */
export class Box {
  /** @param {{ x: number, y: number, width: number, height: number, color: string, radius?: number }} options */
  constructor(options) {
    const example = "new Box({ x: 36, y: 240, width: 648, height: 94, color: \"#1B2B45\", radius: 20 })";
    if (options === undefined) throw new ReplyError(`new Box({ … }) needs where it is and its color, e.g. ${example}.`);
    const { x, y, width, height, color, radius = 0 } = optionsOf("new Box({ … })", options, ["x", "y", "width", "height", "color", "radius"], example);
    this.x = point(x, "new Box({ x })", example);
    this.y = point(y, "new Box({ y })", example);
    this.width = whole(width, "new Box({ width })", 1, MAX_CANVAS_SIDE, "width: 648");
    this.height = whole(height, "new Box({ height })", 1, MAX_CANVAS_SIDE, "height: 94");
    this.color = colorOf(color, "new Box({ color })");
    this.radius = whole(radius, "new Box({ radius })", 0, MAX_RADIUS, "radius: 20");
    Object.freeze(this);
  }

  /** The rectangle as Technas receives it. You never need to call it. */
  toWire() {
    return { type: "boite", x: this.x, y: this.y, largeur: this.width, hauteur: this.height, couleur: this.color, rayon: this.radius };
  }
}

/**
 * A disc. `x` and `y` are its center.
 *
 *   new Circle({ x: 86, y: 287, radius: 31, color: "#F2B441" })
 */
export class Circle {
  /** @param {{ x: number, y: number, radius: number, color: string }} options */
  constructor(options) {
    const example = "new Circle({ x: 86, y: 287, radius: 31, color: \"#F2B441\" })";
    if (options === undefined) throw new ReplyError(`new Circle({ … }) needs where it is and its color, e.g. ${example}.`);
    const { x, y, radius, color } = optionsOf("new Circle({ … })", options, ["x", "y", "radius", "color"], example);
    this.x = point(x, "new Circle({ x })", example);
    this.y = point(y, "new Circle({ y })", example);
    this.radius = whole(radius, "new Circle({ radius })", MIN_CIRCLE_RADIUS, MAX_RADIUS, "radius: 31");
    this.color = colorOf(color, "new Circle({ color })");
    Object.freeze(this);
  }

  /** The disc as Technas receives it. You never need to call it. */
  toWire() {
    return { type: "cercle", x: this.x, y: this.y, rayon: this.radius, couleur: this.color };
  }
}

/**
 * An image read at a public `https://` address, drawn in this frame. `x` and `y`: its top left corner.
 *
 *   new Image("https://example.com/horloge.png", { x: 36, y: 92, width: 648, height: 364, fit: Fit.CONTAIN, radius: 20 })
 *
 * JPEG, PNG, WebP or GIF (its first image); what `ctx.media.put` returns works. `Fit.CONTAIN` shows the whole image,
 * `Fit.COVER` fills the frame and cuts what goes beyond. MAX_CANVAS_IMAGES images per canvas. An address Technas cannot
 * read leaves its frame empty: the rest of the canvas is shown.
 */
export class Image {
  /**
   * @param {string | StoredFile} url a public https address (a signed link works, e.g. what ctx.media.put returns)
   * @param {{ x: number, y: number, width: number, height: number, fit?: string, radius?: number }} options
   */
  constructor(url, options) {
    const example = "new Image(\"https://example.com/horloge.png\", { x: 36, y: 92, width: 648, height: 364 })";
    const address = url instanceof StoredFile ? url.url : url;
    if (typeof address !== "string") throw new ReplyError(`new Image(url, { … }): the url is a string, received ${show(address)}. E.g. ${example}.`);
    if (!address.startsWith("https://") || /\s/.test(address)) {
      throw new ReplyError(`new Image(url, { … }): the image is read from an https:// address without spaces, e.g. ${example}. `
        + "Upload it, then give its link (a signed link works, e.g. what ctx.media.put returns).");
    }
    if (address.length > LIMITS.showUrlLength) {
      throw new ReplyError(`new Image(url, { … }): the address has ${address.length} characters, ${LIMITS.showUrlLength} at most.`);
    }
    const { x, y, width, height, fit = Fit.CONTAIN, radius = 0 } = optionsOf("new Image(url, { … })", options, ["x", "y", "width", "height", "fit", "radius"], example);
    /** The https address of the image. */
    this.url = address;
    this.x = point(x, "new Image(url, { x })", example);
    this.y = point(y, "new Image(url, { y })", example);
    this.width = whole(width, "new Image(url, { width })", 1, MAX_CANVAS_SIDE, "width: 648");
    this.height = whole(height, "new Image(url, { height })", 1, MAX_CANVAS_SIDE, "height: 364");
    this.fit = constantOf(fit, "Fit", Fit, "new Image(url, { fit })");
    this.radius = whole(radius, "new Image(url, { radius })", 0, MAX_RADIUS, "radius: 20");
    Object.freeze(this);
  }

  /** The image as Technas receives it. You never need to call it. */
  toWire() {
    return { type: "image", url: this.url, x: this.x, y: this.y, largeur: this.width, hauteur: this.height, ajustement: this.fit, rayon: this.radius };
  }
}

/**
 * A time that moves by itself in the call. Build it with `Clock.remaining(…)` or `Clock.elapsed(…)`.
 *
 *   Clock.remaining(20, { x: 36, y: 610, size: 44, color: "#F2B441", alertBelow: 7, alertColor: "#F26D5B" })
 *   Clock.elapsed({ start: 34, x: 684, y: 34, size: 26, color: "#9FB3CC", align: Align.RIGHT })
 *
 * `Clock.remaining(seconds)` goes down to zero and stays there. `Clock.elapsed({ start })` goes up from `start`. Time
 * starts when the picture arrives in the call; your code is not called again. `format`: `ClockFormat.MINUTES` (`00:20`),
 * `ClockFormat.SECONDS` (`20 s`) or `ClockFormat.NUMBER` (`20`). `alertBelow` and `alertColor`, together: under this many seconds, the clock takes
 * this color. `x` and `y` are read as those of a `Text`. A clock is always drawn over what does not move.
 * MAX_CANVAS_MOVING clocks and bars per canvas.
 */
export class Clock {
  constructor(token, rising, seconds, options) {
    if (token !== BUILD) {
      throw new ReplyError("A clock is built with Clock.remaining(20, { x: 36, y: 610 }) or Clock.elapsed({ start: 34, x: 684, y: 34 }).");
    }
    const name = rising ? "Clock.elapsed({ … })" : "Clock.remaining(seconds, { … })";
    const example = rising ? "Clock.elapsed({ start: 34, x: 684, y: 34 })" : "Clock.remaining(20, { x: 36, y: 610 })";
    const { x, y, size = 32, color = "#FFFFFF", weight = Weight.SEMIBOLD, align = Align.LEFT, format = ClockFormat.MINUTES, alertBelow = null, alertColor = null } = options;
    /** false: the clock goes down to zero (`Clock.remaining`). true: it goes up (`Clock.elapsed`). */
    this.rising = rising;
    /** The seconds it starts from: those left (`Clock.remaining`), or `start` (`Clock.elapsed`). */
    this.seconds = rising ? whole(seconds, "Clock.elapsed({ start })", 0, MAX_CLOCK_START, "start: 34")
      : whole(seconds, name, MIN_CLOCK_SECONDS, MAX_CLOCK_SECONDS, example);
    this.x = point(x, `${name}, x`, example);
    this.y = point(y, `${name}, y`, example);
    this.size = whole(size, `${name}, size`, MIN_TEXT_SIZE, MAX_TEXT_SIZE, "size: 44");
    this.color = colorOf(color, `${name}, color`);
    this.weight = constantOf(weight, "Weight", Weight, `${name}, weight`);
    this.align = constantOf(align, "Align", Align, `${name}, align`);
    this.format = constantOf(format, "ClockFormat", ClockFormat, `${name}, format`);
    [this.alertBelow, this.alertColor] = alertOf(alertBelow, alertColor, name);
    Object.freeze(this);
  }

  /**
   * The time that is left: from `seconds` (1 to MAX_CLOCK_SECONDS) down to zero, where it stays.
   *
   * @param {number} seconds
   * @param {{ x: number, y: number, size?: number, color?: string, weight?: string, align?: string, format?: string, alertBelow?: number | null, alertColor?: string | null }} options
   * @returns {Clock}
   */
  static remaining(seconds, options) {
    const example = "Clock.remaining(20, { x: 36, y: 610 })";
    if (options === undefined) throw new ReplyError(`Clock.remaining(seconds, { … }) needs where it is, e.g. ${example}.`);
    return new Clock(BUILD, false, seconds, optionsOf("Clock.remaining(seconds, { … })", options, ["x", "y", "size", "color", "weight", "align", "format", "alertBelow", "alertColor"], example));
  }

  /**
   * The time that passes: up from `start` seconds (0 to MAX_CLOCK_START; 0 left out), e.g. since the exam began.
   *
   * @param {{ start?: number, x: number, y: number, size?: number, color?: string, weight?: string, align?: string, format?: string, alertBelow?: number | null, alertColor?: string | null }} options
   * @returns {Clock}
   */
  static elapsed(options) {
    const example = "Clock.elapsed({ start: 34, x: 684, y: 34 })";
    if (options === undefined) throw new ReplyError(`Clock.elapsed({ … }) needs where it is, e.g. ${example}.`);
    const { start = 0, ...rest } = optionsOf("Clock.elapsed({ … })", options, ["start", "x", "y", "size", "color", "weight", "align", "format", "alertBelow", "alertColor"], example);
    return new Clock(BUILD, true, start, rest);
  }

  /** The clock as Technas receives it. You never need to call it. */
  toWire() {
    return { type: "horloge", sens: this.rising ? UP : DOWN, secondes: this.seconds, x: this.x, y: this.y, taille: this.size, couleur: this.color,
      poids: this.weight, ancre: this.align, forme: this.format, ...alertWire(this.alertBelow, this.alertColor) };
  }
}

/**
 * A bar of time that moves by itself in the call. Build it with `Bar.remaining(…)` or `Bar.elapsed(…)`.
 *
 *   Bar.remaining(20, { x: 36, y: 668, width: 648, height: 22, color: "#F2B441", track: "#1B2B45", radius: 11,
 *     alertBelow: 7, alertColor: "#F26D5B" })
 *
 * `Bar.remaining(seconds)` is full and empties in `seconds`; `Bar.elapsed(seconds)` is empty and fills in `seconds`
 * (1 to MAX_CLOCK_SECONDS). `elapsed`: the seconds already gone when the picture is shown (0 to MAX_CLOCK_START; read
 * as `bar.spent`). `color`: the bar; `track`: what is behind it. `alertBelow` and `alertColor`, together: under this
 * many seconds left, the bar takes this color. `x` and `y`: its top left corner. A bar is always drawn over what does
 * not move.
 */
export class Bar {
  constructor(token, filling, seconds, options) {
    const kind = filling ? "Bar.elapsed" : "Bar.remaining";
    const example = `${kind}(20, { x: 36, y: 668, width: 648, height: 22, color: "#F2B441", track: "#1B2B45" })`;
    if (token !== BUILD) throw new ReplyError(`A bar is built with ${example} or Bar.elapsed(…).`);
    const name = `${kind}(seconds, { … })`;
    if (options === undefined) throw new ReplyError(`${name} needs where it is and its colors, e.g. ${example}.`);
    const { x, y, width, height, color, track, radius = 0, elapsed = 0, alertBelow = null, alertColor = null }
      = optionsOf(name, options, ["x", "y", "width", "height", "color", "track", "radius", "elapsed", "alertBelow", "alertColor"], example);
    /** false: the bar empties (`Bar.remaining`). true: it fills (`Bar.elapsed`). */
    this.filling = filling;
    /** The seconds the bar lasts. */
    this.seconds = whole(seconds, name, MIN_CLOCK_SECONDS, MAX_CLOCK_SECONDS, example);
    this.x = point(x, `${name}, x`, example);
    this.y = point(y, `${name}, y`, example);
    this.width = whole(width, `${name}, width`, 1, MAX_CANVAS_SIDE, "width: 648");
    this.height = whole(height, `${name}, height`, 1, MAX_CANVAS_SIDE, "height: 22");
    this.color = colorOf(color, `${name}, color`);
    this.track = colorOf(track, `${name}, track`);
    this.radius = whole(radius, `${name}, radius`, 0, MAX_RADIUS, "radius: 11");
    /** The seconds already gone when the picture is shown: the option `elapsed`. */
    this.spent = whole(elapsed, `${name}, elapsed`, 0, MAX_CLOCK_START, "elapsed: 7");
    [this.alertBelow, this.alertColor] = alertOf(alertBelow, alertColor, name);
    Object.freeze(this);
  }

  /**
   * A full bar that empties in `seconds`.
   *
   * @param {number} seconds
   * @param {{ x: number, y: number, width: number, height: number, color: string, track: string, radius?: number, elapsed?: number, alertBelow?: number | null, alertColor?: string | null }} options
   * @returns {Bar}
   */
  static remaining(seconds, options) {
    return new Bar(BUILD, false, seconds, options);
  }

  /**
   * An empty bar that fills in `seconds`.
   *
   * @param {number} seconds
   * @param {{ x: number, y: number, width: number, height: number, color: string, track: string, radius?: number, elapsed?: number, alertBelow?: number | null, alertColor?: string | null }} options
   * @returns {Bar}
   */
  static elapsed(seconds, options) {
    return new Bar(BUILD, true, seconds, options);
  }

  /** The bar as Technas receives it. You never need to call it. */
  toWire() {
    return { type: "barre", sens: this.filling ? UP : DOWN, secondes: this.seconds, ecoule: this.spent, x: this.x, y: this.y, largeur: this.width,
      hauteur: this.height, couleur: this.color, fond: this.track, rayon: this.radius, ...alertWire(this.alertBelow, this.alertColor) };
  }
}

const ITEMS = [Text, Box, Circle, Image, Clock, Bar];
const bytesOf = (text) => new TextEncoder().encode(text).length;

/**
 * The screen of a video call: a background and objects, drawn in the order of the list.
 *
 *   new Canvas({ width: 720, height: 720, background: "#0F1B2D", items: [
 *     new Text("Question 3 sur 10", { x: 36, y: 30, size: 34, color: "#F2B441", weight: Weight.BOLD }),
 *     Clock.remaining(20, { x: 36, y: 610, size: 44, color: "#F2B441" }),
 *   ] })
 *
 * `width` and `height`: even numbers from MIN_CANVAS_SIDE to MAX_CANVAS_SIDE points (720 left out). `items`: an array of
 * `Text`, `Box`, `Circle`, `Image`, `Clock` and `Bar`; MIN_CANVAS_ITEMS at least, MAX_CANVAS_ITEMS at most, of which MAX_CANVAS_IMAGES images and
 * MAX_CANVAS_MOVING clocks and bars. What comes later in the array is drawn over what comes before; clocks and bars are
 * always drawn over the rest. The `x` of each object is inside the width, its `y` inside the height. The whole
 * description holds in MAX_CANVAS_BYTES bytes.
 *
 * Show it with `new Say("…").show(canvas)`, in a call where `canShow` is true.
 */
export class Canvas {
  /** @param {{ width?: number, height?: number, background?: string, items?: ReadonlyArray<Text | Box | Circle | Image | Clock | Bar> }} [options] */
  constructor(options) {
    const example = "new Canvas({ width: 720, height: 720, background: \"#0F1B2D\", items: [new Text(\"Bonjour\", { x: 36, y: 30 })] })";
    const { width = 720, height = 720, background = "#000000", items = [] } = optionsOf("new Canvas({ … })", options, ["width", "height", "background", "items"], example);
    for (const [name, side] of [["width", width], ["height", height]]) {
      if (!Number.isInteger(side) || side < MIN_CANVAS_SIDE || side > MAX_CANVAS_SIDE || side % 2) {
        throw new ReplyError(`new Canvas({ ${name} }): an even number of points from ${MIN_CANVAS_SIDE} to ${MAX_CANVAS_SIDE}, received ${show(side)}. E.g. ${example}.`);
      }
    }
    this.width = width;
    this.height = height;
    this.background = colorOf(background, "new Canvas({ background })");
    if (!Array.isArray(items)) {
      throw new ReplyError(`new Canvas({ items }): an array of Text, Box, Circle, Image, Clock and Bar, e.g. items: [new Text("Bonjour", { x: 36, y: 30 })], received ${kindOf(items)}.`);
    }
    items.forEach((item, index) => {
      if (!ITEMS.some((Kind) => item instanceof Kind)) {
        throw new ReplyError(`new Canvas({ items }): the object number ${index + 1} is ${kindOf(item)}. A canvas holds Text, Box, Circle, Image, Clock and Bar objects, `
          + "never a plain object nor a string: new Text(\"Bonjour\", { x: 36, y: 30 }).");
      }
      if (item.x < 0 || item.x > width || item.y < 0 || item.y > height) {
        throw new ReplyError(`new Canvas({ items }): the object number ${index + 1} (${item.constructor.name}) is at x=${item.x}, y=${item.y}, outside the canvas. `
          + `x goes from 0 to ${width}, y from 0 to ${height}.`);
      }
    });
    if (items.length < MIN_CANVAS_ITEMS) {
      throw new ReplyError("new Canvas({ items }): a canvas holds at least one object. For a plain screen, write one Box of the size of the canvas: "
        + "new Canvas({ items: [new Box({ x: 0, y: 0, width: 720, height: 720, color: \"#0F1B2D\" })] }).");
    }
    if (items.length > MAX_CANVAS_ITEMS) {
      throw new ReplyError(`new Canvas({ items }): ${items.length} objects, ${MAX_CANVAS_ITEMS} at most. Draw what does not change in one image, and place it with new Image(…).`);
    }
    const images = items.filter((item) => item instanceof Image).length;
    if (images > MAX_CANVAS_IMAGES) throw new ReplyError(`new Canvas({ items }): ${images} images, ${MAX_CANVAS_IMAGES} at most. Join them into one image.`);
    const moving = items.filter((item) => item instanceof Clock || item instanceof Bar).length;
    if (moving > MAX_CANVAS_MOVING) throw new ReplyError(`new Canvas({ items }): ${moving} clocks and bars, ${MAX_CANVAS_MOVING} at most. Keep the ones the caller reads.`);
    /** What is drawn, in order. */
    this.items = Object.freeze([...items]);
    Object.freeze(this);
    const size = bytesOf(JSON.stringify(this.toWire()));
    if (size > MAX_CANVAS_BYTES) {
      throw new ReplyError(`new Canvas({ … }): its description weighs ${size} bytes, ${MAX_CANVAS_BYTES} at most. Shorten the texts and the addresses, or draw fewer objects.`);
    }
  }

  /** This canvas: what `.canvas()` of a template returns too. */
  canvas() {
    return this;
  }

  [DRAWN]() {
    return this;
  }

  /** The canvas as Technas receives it. You never need to call it. */
  toWire() {
    return { largeur: this.width, hauteur: this.height, fond: this.background, elements: this.items.map((item) => item.toWire()) };
  }
}

// ---- The templates of Technas, written with the canvas above: copy them, change them, show yours ----

const STYLE = ["background", "card", "ink", "soft", "accent", "alert"];
const LABELS = ["number", "since", "remaining", "answer", "listen", "once"];

/**
 * The six colors of an exam: `new ExamQuestion({ …, style: new ExamStyle({ accent: "#3DDC97" }) })`.
 *
 * `background`: the screen. `card`: the frame of an answer and the track of the bar. `ink`: the question and the
 * answers. `soft`: the small phrases. `accent`: the number, the keys, the clock and the bar. `alert`: the clock and the
 * bar under EXAM_ALERT_BELOW seconds.
 */
export class ExamStyle {
  /** @param {{ background?: string, card?: string, ink?: string, soft?: string, accent?: string, alert?: string }} [colors] */
  constructor(colors) {
    const given = optionsOf("new ExamStyle({ … })", colors, STYLE, "new ExamStyle({ accent: \"#3DDC97\" })");
    const { background = "#0F1B2D", card = "#1B2B45", ink = "#FFFFFF", soft = "#9FB3CC", accent = "#F2B441", alert = "#F26D5B" } = given;
    for (const [name, value] of Object.entries({ background, card, ink, soft, accent, alert })) this[name] = colorOf(value, `new ExamStyle({ ${name} })`);
    Object.freeze(this);
  }
}

/**
 * The six phrases of the frame of an exam: `ExamLabels.FRENCH`, `ExamLabels.ENGLISH`, or yours.
 *
 *   new ExamLabels({ number: "Frage {number} von {total}", since: "Seit Beginn", remaining: "Noch",
 *     answer: "Antworte mit einer Taste", listen: "Hör gut zu", once: "Die Frage wird nur einmal gesagt" })
 *
 * `number`: `{number}` and `{total}` are replaced by those of the question. `since`: over the time since the start.
 * `remaining`: over the time left (« Il reste », then « 5 s »). `answer`: how to answer. `listen` and `once`: what `Shown.LISTEN` writes in place
 * of the question. A phrase left out is the French one.
 */
export class ExamLabels {
  /** @param {{ number?: string, since?: string, remaining?: string, answer?: string, listen?: string, once?: string }} [phrases] */
  constructor(phrases) {
    const example = "new ExamLabels({ answer: \"Tape ta réponse\" })";
    const given = optionsOf("new ExamLabels({ … })", phrases, LABELS, example);
    const { number = "Question {number} sur {total}", since = "Depuis le début", remaining = "Il reste", answer = "Réponds par une touche",
      listen = "Écoute attentivement", once = "La question est dite une seule fois" } = given;
    for (const [name, value] of Object.entries({ number, since, remaining, answer, listen, once })) this[name] = words(value, `new ExamLabels({ ${name} })`, example);
    Object.freeze(this);
  }

  /**
   * The phrase of the number, for this question: « Question 3 sur 10 ».
   *
   * @param {number} number
   * @param {number} total
   * @returns {string}
   */
  numbered(number, total) {
    return this.number.replaceAll("{number}", String(number)).replaceAll("{total}", String(total));
  }

  /** @type {ExamLabels} */
  static FRENCH = new ExamLabels();

  /** @type {ExamLabels} */
  static ENGLISH = new ExamLabels({ number: "Question {number} of {total}", since: "Since the start", remaining: "Time left", answer: "Answer with a key",
    listen: "Listen carefully", once: "The question is said only once" });
}

// The frame a picture given as an address takes in an ExamQuestion: alone, then over written answers.
const PICTURE_ALONE = { x: 36, y: 92, width: 648, height: 364 };
const PICTURE_OVER_ANSWERS = { x: 36, y: 92, width: 648, height: 200 };

function styleOf(value, where) {
  if (!(value instanceof ExamStyle)) throw new ReplyError(`${where}: style is an ExamStyle, e.g. style: new ExamStyle({ accent: "#3DDC97" }), received ${show(value)}.`);
  return value;
}

// One frame per answer: its key in a disc, then its text.
function answerRows(choices, style, { top, height, step, radius, digit, size }) {
  return choices.flatMap((choice, index) => {
    const y = top + index * step;
    const middle = y + Math.floor(height / 2);
    return [new Box({ x: 36, y, width: 648, height, color: style.card, radius: 20 }),
      new Circle({ x: 86, y: middle, radius, color: style.accent }),
      new Text(String(index + 1), { x: 86, y: middle - Math.floor(digit / 2), size: digit, color: style.background, weight: Weight.BOLD, align: Align.CENTER }),
      new Text(choice, { x: 140, y: middle - Math.floor(size / 2), size, color: style.ink, width: 520, maxLines: 1, minSize: 20 })];
  });
}

// The keys alone, in a row: nothing of the answers is written.
function keys(count, style) {
  const apart = count < MAX_EXAM_CHOICES ? 168 : 150;
  return Array.from({ length: count }, (_, index) => {
    const x = 360 + ((2 * index - (count - 1)) * apart) / 2;
    return [new Circle({ x, y: 526, radius: 50, color: style.accent }),
      new Text(String(index + 1), { x, y: 500, size: 52, color: style.background, weight: Weight.BOLD, align: Align.CENTER })];
  }).flat();
}

/**
 * The screen of one question of an exam, drawn by Technas. Nothing to draw.
 *
 *   const question = new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?",
 *     choices: ["Lomé", "Accra", "Cotonou"], shown: Shown.TEXT, seconds: 20, elapsed: 34 });
 *   return new Say("Question 3. Quelle est la capitale du Togo ?").show(question);
 *
 * At the top, the number (« Question 3 sur 10 ») and the time since the start; in the middle, the content; at the
 * bottom, the seconds left, their bar, and « Réponds par une touche ».
 *
 * - `Shown.TEXT`: the question and each answer with its key.
 * - `Shown.LISTEN`: « Écoute attentivement » and the keys WITHOUT the answers. Nothing of what is said is written:
 *   `text` and `choices` only count the keys, they never leave your code. `writeChoices: true` is refused there.
 * - `Shown.PICTURE`: the picture and the keys without the answers; `writeChoices: true` writes the answers under the
 *   picture. `picture`: an `Image` you place yourself, or an `https://` address, placed for you.
 *
 * `choices`: MIN_EXAM_CHOICES to MAX_EXAM_CHOICES answers, the keys 1 to 4 in this order. `seconds`: the time to answer
 * (the clock and the bar start when the picture arrives in the call); left out: no clock and no bar. `elapsed`: the
 * seconds since the exam began; left out: that clock is not drawn. `style`: the colors (`ExamStyle`). `labels`: the
 * phrases of the frame (`ExamLabels.FRENCH`, `ExamLabels.ENGLISH` or yours).
 *
 * Technas does not hold the time to answer: ask to be called back (`ctx.later`) to go to the next question.
 * `.canvas()` returns the `Canvas` this draws: copy it to make your own.
 */
export class ExamQuestion {
  /**
   * @param {{ number: number, total: number, text: string, choices: ReadonlyArray<string>, shown?: string, seconds?: number | null, elapsed?: number | null,
   *   picture?: Image | string | StoredFile | null, writeChoices?: boolean, style?: ExamStyle, labels?: ExamLabels }} fields
   */
  constructor(fields) {
    const example = "new ExamQuestion({ number: 3, total: 10, text: \"Quelle est la capitale du Togo ?\", choices: [\"Lomé\", \"Accra\", \"Cotonou\"] })";
    if (fields === undefined) throw new ReplyError(`new ExamQuestion({ … }) needs the question, e.g. ${example}.`);
    const { number, total, text, choices, shown = Shown.TEXT, seconds = null, elapsed = null, picture = null, writeChoices = false, style = new ExamStyle(),
      labels = ExamLabels.FRENCH } = optionsOf("new ExamQuestion({ … })", fields,
      ["number", "total", "text", "choices", "shown", "seconds", "elapsed", "picture", "writeChoices", "style", "labels"], example);
    this.total = whole(total, "new ExamQuestion({ total })", 1, MAX_EXAM_NUMBER, "total: 10");
    this.number = whole(number, "new ExamQuestion({ number }), which goes up to total", 1, total, "number: 3, total: 10");
    this.text = words(text, "new ExamQuestion({ text })", example);
    if (!Array.isArray(choices)) {
      throw new ReplyError(`new ExamQuestion({ choices }): an array of answers, e.g. choices: ["Lomé", "Accra", "Cotonou"], received ${kindOf(choices)}.`);
    }
    if (choices.length < MIN_EXAM_CHOICES || choices.length > MAX_EXAM_CHOICES) {
      throw new ReplyError(`new ExamQuestion({ choices }): ${MIN_EXAM_CHOICES} to ${MAX_EXAM_CHOICES} answers, one per key from 1 to ${MAX_EXAM_CHOICES}; this question has ${choices.length}.`);
    }
    choices.forEach((choice, index) => words(choice, `new ExamQuestion({ choices }), answer ${index + 1}`, example));
    this.choices = Object.freeze([...choices]);
    this.shown = constantOf(shown, "Shown", Shown, "new ExamQuestion({ shown })");
    this.seconds = seconds === null ? null : whole(seconds, "new ExamQuestion({ seconds })", MIN_CLOCK_SECONDS, MAX_CLOCK_SECONDS, "seconds: 20");
    this.elapsed = elapsed === null ? null : whole(elapsed, "new ExamQuestion({ elapsed })", 0, MAX_CLOCK_START, "elapsed: 34");
    if (typeof writeChoices !== "boolean") throw new ReplyError(`new ExamQuestion({ writeChoices }): true or false, received ${show(writeChoices)}.`);
    if (shown === Shown.LISTEN && writeChoices) {
      throw new ReplyError("new ExamQuestion({ shown: Shown.LISTEN, writeChoices: true }): a question to listen to writes nothing of what is said. "
        + "Leave writeChoices out, or show the answers with shown: Shown.TEXT.");
    }
    this.writeChoices = writeChoices;
    if (shown === Shown.PICTURE) {
      if (typeof picture === "string" || picture instanceof StoredFile) this.picture = new Image(picture, writeChoices ? PICTURE_OVER_ANSWERS : PICTURE_ALONE);
      else if (picture instanceof Image) this.picture = picture;
      else {
        throw new ReplyError("new ExamQuestion({ shown: Shown.PICTURE }) needs its picture: picture: \"https://example.com/horloge.png\", or an Image you place yourself, "
          + `picture: new Image("https://example.com/horloge.png", { x: 36, y: 92, width: 648, height: 364 }); received ${show(picture)}.`);
      }
    } else if (picture !== null) {
      throw new ReplyError(`new ExamQuestion({ picture }): a picture goes with shown: Shown.PICTURE, and this question is shown: Shown.${namesOf(Shown).find((name) => Shown[name] === shown)}.`);
    } else this.picture = null;
    this.style = styleOf(style, "new ExamQuestion({ … })");
    if (!(labels instanceof ExamLabels)) {
      throw new ReplyError(`new ExamQuestion({ labels }): ExamLabels.FRENCH, ExamLabels.ENGLISH, or yours, e.g. labels: new ExamLabels({ answer: "Tape ta réponse" }), received ${show(labels)}.`);
    }
    this.labels = labels;
    words(labels.numbered(number, total), "new ExamLabels({ number }), once the numbers are written", "new ExamLabels({ number: \"Question {number} sur {total}\" })");
    Object.freeze(this);
    this.canvas();
  }

  /**
   * The `Canvas` this question draws, 720 by 720 points. Copy what follows to make your own.
   *
   * @returns {Canvas}
   */
  canvas() {
    const { style, labels } = this;
    const count = this.choices.length;
    const compact = count === MAX_EXAM_CHOICES;                 // four answers: thinner frames
    const items = [new Text(labels.numbered(this.number, this.total), { x: 36, y: 30, size: 34, color: style.accent, weight: Weight.BOLD, width: 410, maxLines: 1, minSize: 22 })];
    if (this.elapsed !== null) {
      // The phrase over its clock, both from the right edge: no width is guessed.
      items.push(new Text(labels.since, { x: 684, y: 20, size: 18, color: style.soft, align: Align.RIGHT, width: 230, maxLines: 1, minSize: 12 }),
        Clock.elapsed({ start: this.elapsed, x: 684, y: 44, size: 26, color: style.soft, align: Align.RIGHT }));
    }
    if (this.shown === Shown.TEXT) {
      items.push(new Text(this.text, { x: 36, y: 96, size: 38, color: style.ink, weight: Weight.BOLD, width: 648, maxLines: 3, minSize: 24 }));
      items.push(...answerRows(this.choices, style, compact ? { top: 240, height: 76, step: 88, radius: 26, digit: 32, size: 30 }
        : { top: 240, height: 94, step: 112, radius: 31, digit: 38, size: 34 }));
    } else if (this.shown === Shown.LISTEN) {
      // Neither this.text nor this.choices is read here: what is said is never written.
      items.push(new Text(labels.listen, { x: 360, y: 210, size: 52, color: style.ink, weight: Weight.BOLD, align: Align.CENTER, width: 648, maxLines: 1, minSize: 30 }),
        new Text(labels.once, { x: 360, y: 293, size: 27, color: style.soft, align: Align.CENTER, width: 648, maxLines: 1, minSize: 16 }),
        ...keys(count, style));
    } else {
      items.push(this.picture);
      if (!this.writeChoices) items.push(...keys(count, style));
      else {
        items.push(...answerRows(this.choices, style, compact ? { top: 304, height: 62, step: 72, radius: 22, digit: 28, size: 26 }
          : { top: 304, height: 80, step: 92, radius: 27, digit: 34, size: 30 }));
      }
    }
    items.push(new Text(labels.answer, { x: 684, y: 632, size: 22, color: style.soft, align: Align.RIGHT, width: 400, maxLines: 1, minSize: 14 }));
    if (this.seconds !== null) {
      // The phrase over the seconds left, then the bar under them.
      items.push(new Text(labels.remaining, { x: 36, y: 586, size: 20, color: style.soft, width: 240, maxLines: 1, minSize: 12 }),
        Clock.remaining(this.seconds, { x: 36, y: 610, size: 44, color: style.accent, weight: Weight.BOLD, format: ClockFormat.SECONDS,
          alertBelow: EXAM_ALERT_BELOW, alertColor: style.alert }),
        Bar.remaining(this.seconds, { x: 36, y: 668, width: 648, height: 22, color: style.accent, track: style.card, radius: 11,
          alertBelow: EXAM_ALERT_BELOW, alertColor: style.alert }));
    }
    return new Canvas({ width: 720, height: 720, background: style.background, items });
  }

  [DRAWN]() {
    return this.canvas();
  }
}

/**
 * A title and a few lines, centered: the welcome and the end of an exam.
 *
 *   const panel = new ExamPanel("Examen fini", ["8 sur 10", "Durée 03:12"]);
 *   return new Say("L'examen est fini. Tu as 8 bonnes réponses sur 10.").show(panel).hangup();
 *
 * `lines`: MAX_PANEL_LINES at most. Up to 4, a long line goes on two lines; beyond, each line stays on one. `style`: the
 * colors (`ExamStyle`). `.canvas()` returns the `Canvas` this draws.
 */
export class ExamPanel {
  /**
   * @param {string} title
   * @param {ReadonlyArray<string>} [lines]
   * @param {{ style?: ExamStyle }} [options]
   */
  constructor(title, lines = [], options) {
    const example = "new ExamPanel(\"Examen fini\", [\"8 sur 10\", \"Durée 03:12\"])";
    this.title = words(title, "new ExamPanel(title, lines)", example);
    if (!Array.isArray(lines)) throw new ReplyError(`new ExamPanel(title, lines): lines is an array of texts, e.g. ${example}, received ${kindOf(lines)}.`);
    if (lines.length > MAX_PANEL_LINES) {
      throw new ReplyError(`new ExamPanel(title, lines): ${lines.length} lines, ${MAX_PANEL_LINES} at most. Say the rest, or write it in the conversation.`);
    }
    lines.forEach((line, index) => words(line, `new ExamPanel(title, lines), line ${index + 1}`, example));
    this.lines = Object.freeze([...lines]);
    const { style = new ExamStyle() } = optionsOf("new ExamPanel(title, lines, { style })", options, ["style"], "new ExamPanel(\"Examen fini\", [\"8 sur 10\"], { style: new ExamStyle({ accent: \"#3DDC97\" }) })");
    this.style = styleOf(style, "new ExamPanel(title, lines, { style })");
    Object.freeze(this);
    this.canvas();
  }

  /**
   * The `Canvas` this panel draws, 720 by 720 points. Copy what follows to make your own.
   *
   * @returns {Canvas}
   */
  canvas() {
    const { style } = this;
    const roomy = this.lines.length <= 4;
    return new Canvas({ width: 720, height: 720, background: style.background, items: [
      new Text(this.title, { x: 360, y: 130, size: 50, color: style.accent, weight: Weight.BOLD, align: Align.CENTER, width: 648, maxLines: 2, minSize: 30 }),
      ...this.lines.map((line, index) => new Text(line, { x: 360, y: 280 + index * (roomy ? 100 : 66), size: 34, color: style.ink, align: Align.CENTER, width: 632,
        maxLines: roomy ? 2 : 1, minSize: 22 })),
    ] });
  }

  [DRAWN]() {
    return this.canvas();
  }
}
