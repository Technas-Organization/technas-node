// The screen of a video call, described in typed objects and drawn by Technas. See canvas.mjs.
import type { ReplyError } from "./bot.mjs";
import type { StoredFile } from "./files.mjs";

export { ReplyError };

/** A side of a canvas, in points: an even number from MIN_CANVAS_SIDE to MAX_CANVAS_SIDE. */
export declare const MIN_CANVAS_SIDE: 240;
export declare const MAX_CANVAS_SIDE: 720;
/** What a canvas holds at most: objects, images among them, and objects that move (clocks and bars). */
export declare const MIN_CANVAS_ITEMS: 1;
export declare const MAX_CANVAS_ITEMS: 80;
export declare const MAX_CANVAS_IMAGES: 4;
export declare const MAX_CANVAS_MOVING: 6;
/** The whole description of a canvas, written as compact JSON in UTF-8, holds in this many bytes. */
export declare const MAX_CANVAS_BYTES: 16000;
/** Characters of one `Text`. */
export declare const MAX_CANVAS_TEXT: 300;
/** The size of a text, in points; and the lines a `Text` with a `width` may take. */
export declare const MIN_TEXT_SIZE: 10;
export declare const MAX_TEXT_SIZE: 200;
export declare const MAX_TEXT_LINES: 12;
/** The longest radius: of a `Circle`, and of the corners of a `Box`, an `Image` or a `Bar`. */
export declare const MIN_CIRCLE_RADIUS: 1;
export declare const MAX_RADIUS: 360;
/** Seconds a clock counts down from and a bar lasts; `start` and `elapsed` go from 0 to MAX_CLOCK_START. */
export declare const MIN_CLOCK_SECONDS: 1;
export declare const MAX_CLOCK_SECONDS: 3600;
export declare const MAX_CLOCK_START: 35999;
/** The answers of an `ExamQuestion`: one key each, from 1. */
export declare const MIN_EXAM_CHOICES: 2;
export declare const MAX_EXAM_CHOICES: 4;
/** The highest `number` and `total` of an `ExamQuestion`, and the lines of an `ExamPanel`. */
export declare const MAX_EXAM_NUMBER: 999;
export declare const MAX_PANEL_LINES: 6;
/** Under this many seconds left, the clock and the bar of an `ExamQuestion` take the color `ExamStyle.alert`. */
export declare const EXAM_ALERT_BELOW: 7;

/** Where `x` is in a `Text` or a `Clock`: its left edge, its center or its right edge. */
export declare const Align: {
  readonly LEFT: "gauche";
  readonly CENTER: "centre";
  readonly RIGHT: "droite";
  readonly Left: "gauche";
  readonly Center: "centre";
  readonly Right: "droite";
};
export type AlignName = (typeof Align)[keyof typeof Align];

/** How heavy a text is: Inter Regular, Inter SemiBold or Inter ExtraBold. */
export declare const Weight: {
  readonly REGULAR: "normal";
  readonly SEMIBOLD: "demi";
  readonly BOLD: "gras";
  readonly Regular: "normal";
  readonly Semibold: "demi";
  readonly Bold: "gras";
};
export type WeightName = (typeof Weight)[keyof typeof Weight];

/** How an `Image` fills its frame. `CONTAIN`: the whole image, with margins. `COVER`: the whole frame, cut. */
export declare const Fit: {
  readonly CONTAIN: "contenir";
  readonly COVER: "couvrir";
  readonly Contain: "contenir";
  readonly Cover: "couvrir";
};
export type FitName = (typeof Fit)[keyof typeof Fit];

/** What a `Clock` writes. `MINUTES`: `00:05`. `SECONDS`: `5 s`, Technas draws the unit next to the number. `NUMBER`: `5`, the number alone. */
export declare const ClockFormat: {
  readonly MINUTES: "mm:ss";
  readonly SECONDS: "s";
  readonly NUMBER: "n";
  readonly Minutes: "mm:ss";
  readonly Seconds: "s";
  readonly Number: "n";
};
export type ClockFormatName = (typeof ClockFormat)[keyof typeof ClockFormat];

/**
 * What an `ExamQuestion` shows of the question. `TEXT`: the question and each answer with its key. `LISTEN`:
 * « Écoute attentivement » and the keys, nothing of what is said is written. `PICTURE`: a picture and the keys.
 */
export declare const Shown: {
  readonly TEXT: "texte";
  readonly LISTEN: "ecoute";
  readonly PICTURE: "photo";
  readonly Text: "texte";
  readonly Listen: "ecoute";
  readonly Picture: "photo";
};
export type ShownName = (typeof Shown)[keyof typeof Shown];

/** `alertBelow` and `alertColor`, together: under this many seconds, a clock or a bar takes this color. */
export interface AlertOptions {
  /** Seconds, 1 to 3600. Goes with `alertColor`. */
  alertBelow?: number | null;
  /** "#RRGGBB". Goes with `alertBelow`. */
  alertColor?: string | null;
}
/** `alerte` on the wire. */
export type AlertWire = { sous: number; couleur: string };

export interface TextOptions {
  /** Its left edge, its center or its right edge (`align`), in points from the left of the canvas. */
  x: number;
  /** The top of its first line, in points from the top of the canvas. */
  y: number;
  /** 10 to 200 points. 32 left out. */
  size?: number;
  /** "#RRGGBB". "#FFFFFF" left out. */
  color?: string;
  /** `Weight.SEMIBOLD` left out. */
  weight?: WeightName;
  /** `Align.LEFT` left out. */
  align?: AlignName;
  /** The room the text has, in points: Technas cuts it at the words. Left out: one line, as long as it is. */
  width?: number | null;
  /** Lines the text may take inside `width`: 1 to 12. 1 left out. */
  maxLines?: number;
  /** The smallest size Technas may shrink the text to inside `width`: 10 to `size`. Left out: never shrunk. */
  minSize?: number | null;
}
export type TextWire = { type: "texte"; texte: string; x: number; y: number; taille: number; couleur: string; poids: WeightName; ancre: AlignName; largeur?: number; lignes: number; taille_min?: number };

/** A text. `x` is its left edge, its center or its right edge (`align`); `y` is the top of its first line. 300 characters at most. */
export declare class Text {
  constructor(text: string, options: TextOptions);
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly color: string;
  readonly weight: WeightName;
  readonly align: AlignName;
  readonly width: number | null;
  readonly maxLines: number;
  readonly minSize: number | null;
  /** The text as Technas receives it. You never need to call it. */
  toWire(): TextWire;
}

export interface BoxOptions { x: number; y: number; width: number; height: number; color: string; radius?: number }
export type BoxWire = { type: "boite"; x: number; y: number; largeur: number; hauteur: number; couleur: string; rayon: number };

/** A rectangle, with round corners or not. `x` and `y` are its top left corner. */
export declare class Box {
  constructor(options: BoxOptions);
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly radius: number;
  /** The rectangle as Technas receives it. You never need to call it. */
  toWire(): BoxWire;
}

export interface CircleOptions { x: number; y: number; radius: number; color: string }
export type CircleWire = { type: "cercle"; x: number; y: number; rayon: number; couleur: string };

/** A disc. `x` and `y` are its center. */
export declare class Circle {
  constructor(options: CircleOptions);
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: string;
  /** The disc as Technas receives it. You never need to call it. */
  toWire(): CircleWire;
}

export interface ImageOptions { x: number; y: number; width: number; height: number; fit?: FitName; radius?: number }
export type ImageWire = { type: "image"; url: string; x: number; y: number; largeur: number; hauteur: number; ajustement: FitName; rayon: number };

/** An image read at a public `https://` address (what `ctx.media.put` returns works), drawn in this frame. 4 per canvas. */
export declare class Image {
  constructor(url: string | StoredFile, options: ImageOptions);
  readonly url: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fit: FitName;
  readonly radius: number;
  /** The image as Technas receives it. You never need to call it. */
  toWire(): ImageWire;
}

export interface ClockOptions extends AlertOptions {
  x: number;
  y: number;
  size?: number;
  color?: string;
  weight?: WeightName;
  align?: AlignName;
  /** `ClockFormat.MINUTES` left out. */
  format?: ClockFormatName;
}
export type ClockWire = { type: "horloge"; sens: "descend" | "monte"; secondes: number; x: number; y: number; taille: number; couleur: string; poids: WeightName; ancre: AlignName;
  forme: ClockFormatName; alerte?: AlertWire };

/**
 * A time that moves by itself in the call: `Clock.remaining(20, { x, y })` goes down to zero and stays there,
 * `Clock.elapsed({ start: 34, x, y })` goes up. Time starts when the picture arrives in the call.
 */
export declare class Clock {
  private constructor(token: symbol, rising: boolean, seconds: number, options: ClockOptions);
  /** The time that is left: from `seconds` (1 to 3600) down to zero. */
  static remaining(seconds: number, options: ClockOptions): Clock;
  /** The time that passes: up from `start` seconds (0 to 35999; 0 left out). */
  static elapsed(options: ClockOptions & { start?: number }): Clock;
  /** false: the clock goes down to zero. true: it goes up. */
  readonly rising: boolean;
  /** The seconds it starts from: those left (`Clock.remaining`), or `start` (`Clock.elapsed`). */
  readonly seconds: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly color: string;
  readonly weight: WeightName;
  readonly align: AlignName;
  readonly format: ClockFormatName;
  readonly alertBelow: number | null;
  readonly alertColor: string | null;
  /** The clock as Technas receives it. You never need to call it. */
  toWire(): ClockWire;
}

export interface BarOptions extends AlertOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  /** The bar, "#RRGGBB". */
  color: string;
  /** What is behind the bar, "#RRGGBB". */
  track: string;
  radius?: number;
  /** The seconds already gone when the picture is shown: 0 to 35999. 0 left out. */
  elapsed?: number;
}
export type BarWire = { type: "barre"; sens: "descend" | "monte"; secondes: number; ecoule: number; x: number; y: number; largeur: number; hauteur: number; couleur: string; fond: string;
  rayon: number; alerte?: AlertWire };

/** A bar of time that moves by itself in the call: `Bar.remaining(20, { … })` empties in 20 seconds, `Bar.elapsed(20, { … })` fills. */
export declare class Bar {
  private constructor(token: symbol, filling: boolean, seconds: number, options: BarOptions);
  /** A full bar that empties in `seconds` (1 to 3600). */
  static remaining(seconds: number, options: BarOptions): Bar;
  /** An empty bar that fills in `seconds` (1 to 3600). */
  static elapsed(seconds: number, options: BarOptions): Bar;
  /** false: the bar empties. true: it fills. */
  readonly filling: boolean;
  readonly seconds: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly track: string;
  readonly radius: number;
  /** The seconds already gone when the picture is shown: the option `elapsed`. */
  readonly spent: number;
  readonly alertBelow: number | null;
  readonly alertColor: string | null;
  /** The bar as Technas receives it. You never need to call it. */
  toWire(): BarWire;
}

/** What a `Canvas` holds. */
export type Item = Text | Box | Circle | Image | Clock | Bar;
export type ItemWire = TextWire | BoxWire | CircleWire | ImageWire | ClockWire | BarWire;
export type CanvasWire = { largeur: number; hauteur: number; fond: string; elements: ItemWire[] };

export interface CanvasOptions {
  /** An even number from 240 to 720 points. 720 left out. */
  width?: number;
  /** An even number from 240 to 720 points. 720 left out. */
  height?: number;
  /** "#RRGGBB". "#000000" left out. */
  background?: string;
  /** Drawn in this order: 80 at most, of which 4 images and 6 clocks and bars. */
  items?: readonly Item[];
}

/** The screen of a video call: a background and objects, drawn in the order of the list. Show it with `new Say("…").show(canvas)`. */
export declare class Canvas {
  constructor(options?: CanvasOptions);
  readonly width: number;
  readonly height: number;
  readonly background: string;
  readonly items: readonly Item[];
  /** This canvas: what `.canvas()` of a template returns too. */
  canvas(): Canvas;
  /** The canvas as Technas receives it. You never need to call it. */
  toWire(): CanvasWire;
}

/** The six colors of an exam, each "#RRGGBB". */
export declare class ExamStyle {
  constructor(colors?: { background?: string; card?: string; ink?: string; soft?: string; accent?: string; alert?: string });
  readonly background: string;
  readonly card: string;
  readonly ink: string;
  readonly soft: string;
  readonly accent: string;
  readonly alert: string;
}

/** The six phrases of the frame of an exam: `ExamLabels.FRENCH`, `ExamLabels.ENGLISH`, or yours. A phrase left out is the French one. */
export declare class ExamLabels {
  constructor(phrases?: { number?: string; since?: string; remaining?: string; answer?: string; listen?: string; once?: string });
  static readonly FRENCH: ExamLabels;
  static readonly ENGLISH: ExamLabels;
  /** `{number}` and `{total}` are replaced by those of the question. */
  readonly number: string;
  readonly since: string;
  readonly remaining: string;
  readonly answer: string;
  readonly listen: string;
  readonly once: string;
  /** The phrase of the number, for this question: « Question 3 sur 10 ». */
  numbered(number: number, total: number): string;
}

export interface ExamQuestionFields {
  /** The number of this question, 1 to `total`. */
  number: number;
  /** How many questions the exam has, 1 to 999. */
  total: number;
  /** The question. Written with `Shown.TEXT` only. */
  text: string;
  /** 2 to 4 answers, the keys 1 to 4 in this order. Written with `Shown.TEXT`, and with `Shown.PICTURE` and `writeChoices`. */
  choices: readonly string[];
  /** `Shown.TEXT` left out. */
  shown?: ShownName;
  /** The time to answer, 1 to 3600 seconds. Left out: no clock and no bar. */
  seconds?: number | null;
  /** The seconds since the exam began, 0 to 35999. Left out: that clock is not drawn. */
  elapsed?: number | null;
  /** With `Shown.PICTURE`: an `Image` you place yourself, or an https address, placed for you. */
  picture?: Image | string | StoredFile | null;
  /** With `Shown.PICTURE`: write the answers under the picture. Refused with `Shown.LISTEN`. */
  writeChoices?: boolean;
  style?: ExamStyle;
  labels?: ExamLabels;
}

/** The screen of one question of an exam, drawn by Technas: `new Say("…").show(new ExamQuestion({ … }))`. */
export declare class ExamQuestion {
  constructor(fields: ExamQuestionFields);
  readonly number: number;
  readonly total: number;
  readonly text: string;
  readonly choices: readonly string[];
  readonly shown: ShownName;
  readonly seconds: number | null;
  readonly elapsed: number | null;
  readonly picture: Image | null;
  readonly writeChoices: boolean;
  readonly style: ExamStyle;
  readonly labels: ExamLabels;
  /** The `Canvas` this question draws, 720 by 720 points. Copy it to make your own. */
  canvas(): Canvas;
}

/** A title and up to 6 lines, centered: the welcome and the end of an exam. */
export declare class ExamPanel {
  constructor(title: string, lines?: readonly string[], options?: { style?: ExamStyle });
  readonly title: string;
  readonly lines: readonly string[];
  readonly style: ExamStyle;
  /** The `Canvas` this panel draws, 720 by 720 points. Copy it to make your own. */
  canvas(): Canvas;
}
