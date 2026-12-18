// A choice TYPED is read as a choice PICKED, without AI: the rule Technas applies on WhatsApp, played here too.
//
// The bot offered buttons or a list (« Changer de langue »). The person writes « changer de langue », « changer
// langue » or « Changer de lange » instead of tapping it. On WhatsApp, Technas compares that text with the titles it
// just sent, by plain string comparison, and when one option is clearly meant the bot receives the TAP on it: the
// same `message.choice`, the title as `message.text`, and what was written in `message.choiceTyped`. Otherwise the
// text arrives as it is. `technas chat` and `bot.testMessage(…, { after })` play the same rule.
//
// Never matched: a question asked with `.choices(…, { freeText: true })`; a long text (a sentence is not a pick); a
// negation that is not in the title; two options as close as each other (no guess); and a choice about a payment or
// a purchase (its id or title says so) unless its title is written exactly.
//
// A copy of the rule of the Technas hub (Python): same steps, same thresholds, same table of cases
// (test/typed_choice_cases.json, copied as it is). `ratio` is Python's difflib.SequenceMatcher.ratio, written again.

/** Beyond this many words the text is a sentence, not a pick. */
export const MAX_WORDS = 10;
/** Words MORE than the title, when the title is inside the text (« je veux changer de langue »). */
export const MAX_EXTRA_WORDS = 4;
/** For a short one-word title (« Oui », « OK »): one word more at most. */
export const MAX_EXTRA_WORDS_SHORT = 1;
/** A "short" title: one word of 4 letters at most. Never matched by likeness. */
export const SHORT_TITLE = 4;
/** Likeness (0 to 1) from which a text is taken for a title. */
export const THRESHOLD = 0.87;
/** The same when the person QUOTES the message of the options. */
export const THRESHOLD_QUOTED = 0.8;
/** The lead the best option needs over the second one. */
export const GAP = 0.08;

const SMALL_WORDS = new Set("de du des d la le les l un une a au aux en et ou the to of an my mon ma mes ton ta tes son sa ses".split(" "));
const NEGATIONS = new Set("ne n pas non jamais aucun aucune not no dont never nicht kein keine".split(" "));
const PAYMENT = /\b(?:pay(?!s\b)|paie|achat|achet|buy|purchase|checkout|commande|recharg|abonn|subscri|credit|pack|paquet|caisse|tarif|prix|kauf|zahl|bezahl)/;
// « 2 · Sobre noir », « 2) … », « 2 - … », « 3️⃣ … »: a NUMBERED title, read on its own (a list may end with an option
// without a number, « Autres styles »). « A) went »: a LETTERED list, only when all its titles are, in order.
const NUMBER = /^\s*(\d{1,2})(?:\ufe0f?\u20e3|\s*[.):·•\-–—])\s*/;
const LETTER = /^\s*([A-Za-z])\s*[.):\-–—]\s*/;
const MARK_TYPED = /^(?:(?:option|choix|numero|num|no|n|le|la|style|reponse|answer|nummer)\s+)?(\d{1,2}|[a-z])$/;

/** Lowercase, no accents, no punctuation nor emoji, spaces squeezed. */
export function normalize(text) {
  const flat = String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replaceAll("œ", "oe").replaceAll("æ", "ae").replaceAll("ß", "ss");
  return flat.replace(/[^0-9a-z]+/g, " ").trim().split(/\s+/).filter(Boolean).join(" ");
}

/** Python's difflib.SequenceMatcher(None, a, b).ratio(), for short texts (no automatic junk under 200 characters). */
export function ratio(a, b) {
  if (!a.length && !b.length) return 1;
  const b2j = new Map();
  for (let j = 0; j < b.length; j++) {
    if (!b2j.has(b[j])) b2j.set(b[j], []);
    b2j.get(b[j]).push(j);
  }
  const longest = (alo, ahi, blo, bhi) => {
    let besti = alo, bestj = blo, size = 0, lengths = new Map();
    for (let i = alo; i < ahi; i++) {
      const next = new Map();
      for (const j of b2j.get(a[i]) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (lengths.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > size) [besti, bestj, size] = [i - k + 1, j - k + 1, k];
      }
      lengths = next;
    }
    return [besti, bestj, size];
  };
  let matched = 0;
  const queue = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      matched += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  return (2 * matched) / (a.length + b.length);
}

const core = (words) => {
  const rest = words.filter((w) => !SMALL_WORDS.has(w));
  return rest.length ? rest : words;
};
const same = (x, y) => x.length === y.length && x.every((w, i) => w === y[i]);
const contains = (words, run) => run.length > 0 && words.some((_, i) => i + run.length <= words.length && same(words.slice(i, i + run.length), run));
const isPayment = (option) => PAYMENT.test(normalize(option.id)) || PAYMENT.test(normalize(option.title));

function numberOf(option) {
  const m = NUMBER.exec(option.title);
  return m ? Number(m[1]) : null;
}

function letters(options) {
  const seen = [];
  for (const o of options) {
    const m = LETTER.exec(o.title);
    if (!m) return null;
    seen.push(m[1].toLowerCase());
  }
  return seen.every((v, i) => v === String.fromCharCode(97 + i)) ? seen : null;
}

/**
 * The option `text` designates, or null (nothing, or two possible options).
 * @param {string} text what the person wrote
 * @param {Array<{ id: string, title: string }>} options the buttons or lines just offered
 * @param {{ quoted?: boolean }} [how] quoted: the person answers by quoting the message of the options
 * @returns {{ option: { id: string, title: string }, how: string } | null}
 */
export function match(text, options, { quoted = false } = {}) {
  const words = normalize(text).split(" ").filter(Boolean);
  if (!words.length || !options?.length || words.length > MAX_WORDS) return null;
  const lettered = letters(options);
  const cards = [];
  for (const o of options) {
    const bare = o.title.replace(NUMBER, ""); // « sobre noir » is « 2 · Sobre noir »
    const t = normalize(lettered ? bare.replace(LETTER, "") : bare).split(" ").filter(Boolean);
    if (t.length) cards.push({ o, t, pay: isPayment(o) });
  }
  if (!cards.length) return null;
  const phrase = words.join(" ");

  const equal = new Map(cards.filter(({ t, pay }) => phrase === t.join(" ") || (!pay && same(core(words), core(t)))).map(({ o }) => [o.id, o]));
  if (equal.size === 1) return { option: [...equal.values()][0], how: "equal" };
  if (equal.size > 1) return null;

  // A number alone is the ONE title that opens with that exact number (« 1 » is neither « 10 » nor « 12 »); two titles
  // with it, or a payment: nothing. A letter only in a lettered list.
  const m = MARK_TYPED.exec(phrase);
  if (m) {
    const mark = m[1];
    if (/^\d+$/.test(mark)) {
      const numbered = options.filter((o) => numberOf(o) !== null);
      if (numbered.length) {
        const carriers = numbered.filter((o) => numberOf(o) === Number(mark));
        return carriers.length === 1 && !isPayment(carriers[0]) ? { option: carriers[0], how: "mark" } : null;
      }
    } else if (lettered && lettered.includes(mark)) {
      const picked = options[lettered.indexOf(mark)];
      return isPayment(picked) ? null : { option: picked, how: "mark" };
    }
  }

  const denies = (t) => words.some((w) => NEGATIONS.has(w) && !t.includes(w));
  let inside = cards.filter(({ t, pay }) => {
    if (pay) return false;
    const short = t.length === 1 && t[0].length <= SHORT_TITLE;
    return (contains(words, t) || contains(core(words), core(t))) && words.length - t.length <= (short ? MAX_EXTRA_WORDS_SHORT : MAX_EXTRA_WORDS);
  });
  inside = inside.filter(({ t }) => !inside.some(({ t: t2 }) => t2.length > t.length && contains(t2, t)));
  if (inside.length === 1 && !denies(inside[0].t)) return { option: inside[0].o, how: "inside" };
  if (inside.length) return null;

  const starts = cards.filter(({ t, pay }) => {
    const c = core(words), ct = core(t);
    return !pay && !denies(t) && c.length < ct.length && c[0] === ct[0] && c.every((w) => ct.includes(w));
  });
  if (starts.length === 1) return { option: starts[0].o, how: "start" };
  if (starts.length > 1) return null;

  const scores = cards.map(({ o, t, pay }) => {
    if (pay || denies(t) || (t.length === 1 && t[0].length <= SHORT_TITLE)) return [0, o];
    const title = t.join(" ");
    let score = Math.max(ratio(phrase, title), ratio(core(words).join(" "), core(t).join(" ")));
    for (const n of new Set([t.length - 1, t.length, t.length + 1])) {
      if (n > 0 && n < words.length && words.length - n <= MAX_EXTRA_WORDS) {
        for (let i = 0; i + n <= words.length; i++) score = Math.max(score, ratio(words.slice(i, i + n).join(" "), title));
      }
    }
    return [score, o];
  });
  scores.sort((x, y) => y[0] - x[0]);
  const [best, option] = scores[0];
  const second = scores.length > 1 ? scores[1][0] : 0;
  return best >= (quoted ? THRESHOLD_QUOTED : THRESHOLD) && best - second >= GAP ? { option, how: "close" } : null;
}
