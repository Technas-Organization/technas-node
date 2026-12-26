// technas/linking: account linking, the whole journey played on your machine (`await bot.testLinking()`).
//
// People write to your bot on several channels, and Technas is played here, in memory: the code, the tries, the
// confirmation, « it wasn't me », unlinking. The rules are those of Technas; the same cases are played in technas-python.
//
//   import { LinkAnswer } from "technas/linking";
//
//   const play = await bot.testLinking();
//   const { code } = await play.write("link my accounts", { on: Channel.WHATSAPP });
//   (await play.write(code, { on: Channel.TELEGRAM })).answer === LinkAnswer.ASKED;
//   (await play.confirm({ on: Channel.TELEGRAM })).answer === LinkAnswer.LINKED;
//   play.account({ on: Channel.WHATSAPP }).id === play.account({ on: Channel.TELEGRAM }).id;

import { randomBytes, randomInt } from "node:crypto";

import { AccountChange, AccountChangeKind, AccountLink, Channel, LinkingError, constants, testPerson } from "./bot.mjs";

/** What Technas said to the person at this step. */
export const LinkAnswer = constants({
  CodeSent: "code_sent",
  /** Technas asks to confirm, here: the code was right, or another channel is about to leave. */
  Asked: "asked",
  Linked: "linked",
  Refused: "refused",
  /** Unknown, already used, too old, or written on the channel that gave it: always the same answer. */
  InvalidCode: "invalid_code",
  TooManyTries: "too_many_tries",
  /** The account already has another conversation on that channel. */
  ChannelTaken: "channel_taken",
  /** Each side already has its own account: accounts never merge. */
  TwoAccounts: "two_accounts",
  AlreadyLinked: "already_linked",
  /** The button is no longer worth anything (used, too old, or not for this person). */
  Expired: "expired",
  Unlinked: "unlinked",
  NotLinked: "not_linked",
  /** This channel joined the account less than 24 hours ago: until then it can only remove itself. */
  TooRecent: "too_recent",
  Cancelled: "cancelled",
  /** The screen of `ctx.account.manage()`: `step.channels` are those it lists. */
  Menu: "menu",
});

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE = new RegExp(`^([${ALPHABET}]{4})\\s*([-\\u2010-\\u2015 ]?)\\s*([${ALPHABET}]{4})$`, "u");
const IN_A_SENTENCE = new RegExp(`(?<![A-Z0-9])([${ALPHABET}]{4})[-\\u2010-\\u2015]([${ALPHABET}]{4})(?![A-Z0-9])`, "u");
/** After 90 days without a word from a channel, its link sleeps: a new code brings it back. */
const LINK_SLEEPS = 90 * 86_400;
const CODE_SECONDS = 600;
const CANCEL_SECONDS = 86_400;
const TRIES_SECONDS = 3_600;
const TRIES = 5;
const ORDER = Object.values(Channel).filter((one) => one !== Channel.CALL);
const mixed = (code) => /[0-9]/.test(code) && /[A-Z]/.test(code);
const step = ({ turn = null, answer = null, code = null, changes = [], channels = [] }) =>
  Object.freeze({ turn, answer, code, changes: Object.freeze([...changes]), channels: Object.freeze([...channels]) });

/** What `await bot.testLinking()` gives. `person: "someone else"` on any method is another person. */
export class LinkingRehearsal {
  #bot;
  #now = 0;
  #people = [];
  #memory = new Map();
  #codes = new Map();
  #waiting = new Map();
  #leaving = new Map();
  #accountOf = new Map();
  #manages = new Map();      // from when it may remove another channel
  #seen = new Map();
  #entries = [];             // every link made: who joined, through whom, who may cancel
  #tries = new Map();

  constructor(bot) {
    this.#bot = bot;
  }

  /**
   * The person writes. A link code is read by Technas (`turn` is null); anything else goes to your bot. Each
   * conversation keeps its own `ctx.state` and `ctx.profile` from one message to the next, as in production.
   */
  async write(text, { on = "whatsapp", person = "me" } = {}) {
    const who = this.#who(person, on);
    if (this.#asleep(who)) this.#accountOf.delete(who.key);
    this.#seen.set(who.key, this.#now);
    const clean = String(text ?? "").trim().replace(/^\*+|\*+$/g, "").toUpperCase();
    const read = CODE.exec(clean);
    const inside = !read && [...clean].length <= 80 ? IN_A_SENTENCE.exec(clean) : null;
    const written = read ? read[1] + read[3] : inside ? inside[1] + inside[2] : "";
    if (mixed(written)) {
      const answer = this.#try(who, written, Boolean(read) && !["", " "].includes(read[2]));
      if (answer) return step({ answer });
    }
    const { state, profile } = this.#memory.get(who.key) ?? {};
    const turn = await this.#bot.testMessage(text, { channel: who.channel, sender: this.#sender(who), state, profile, account: this.#wire(who) });
    this.#memory.set(who.key, { state: turn.state, profile: turn.profile });
    const asked = turn.wire?.liaison;
    if (asked === "proposer") return step({ turn, answer: LinkAnswer.CODE_SENT, code: this.#newCode(who) });
    if (asked === "gerer") return step({ turn, answer: LinkAnswer.MENU, channels: this.#wire(who).channels });
    if (asked === "delier_tout") return this.#askToLeave(who, null, turn);
    if (asked?.startsWith("delier")) {
      const channel = asked.split(":")[1] ?? who.channel;
      return channel === who.channel ? this.#leave(who, turn) : this.#askToLeave(who, channel, turn);
    }
    return step({ turn });
  }

  /** « Link another », in the screen of `ctx.account.manage()`. */
  async linkAnother({ on, person = "me" }) {
    return step({ answer: LinkAnswer.CODE_SENT, code: this.#newCode(this.#who(person, on)) });
  }

  /** « Unlink » in front of `channel`, in the screen: Technas asks to confirm, even for the channel you are on. */
  async unlink(channel, { on, person = "me" }) {
    return this.#askToLeave(this.#who(person, on), channel);
  }

  /** « Unlink all », in the screen: every other channel. */
  async unlinkAll({ on, person = "me" }) {
    return this.#askToLeave(this.#who(person, on), null);
  }

  /** The person accepts what Technas just asked on this channel: to link, or to unlink. */
  async confirm({ on, person = "me" }) {
    const who = this.#who(person, on);
    if (this.#leaving.has(who.key)) return this.#letGo(who);
    const waiting = this.#take(this.#waiting, who.key);
    if (!waiting) return step({ answer: LinkAnswer.EXPIRED });
    const { first } = waiting;
    const [a, b] = [this.#accountOf.get(first.key), this.#accountOf.get(who.key)];
    if (a && b) return step({ answer: a === b ? LinkAnswer.ALREADY_LINKED : LinkAnswer.TWO_ACCOUNTS });
    if (waiting.way !== this.#way(first, who)) return step({ answer: LinkAnswer.EXPIRED });      // who joins whom changed since the question
    const account = a ?? b ?? `acc_${randomBytes(12).toString("hex")}`;
    const [joining, through] = a || !b ? [who, first] : [first, who];
    if (this.#channelsOf(account).includes(joining.channel)) return step({ answer: LinkAnswer.CHANNEL_TAKEN });
    const joined = [first, who].filter((one) => !this.#accountOf.has(one.key));
    this.#accountOf.set(first.key, account);
    this.#accountOf.set(who.key, account);
    for (const one of [first, who]) this.#seen.set(one.key, this.#now);
    if (!a && !b) this.#manages.set(first.key, this.#now);
    this.#manages.set(joining.key, this.#now + CANCEL_SECONDS);
    const may = new Set([...this.#accountOf].filter(([key, its]) => its === account && this.#manages.get(key) <= this.#now).map(([key]) => key));
    may.add(through.key);
    if (joining === first) may.add(first.key);
    this.#entries.push({ account, who: joining, through, at: this.#now, open: true, may });
    return step({ answer: LinkAnswer.LINKED, changes: await this.#tell(AccountChangeKind.LINKED, account, joined) });
  }

  /** The person refuses what Technas just asked on this channel: nothing changes, a code no longer works. */
  async refuse({ on, person = "me" }) {
    const { key } = this.#who(person, on);
    return step({ answer: this.#take(this.#leaving.has(key) ? this.#leaving : this.#waiting, key) ? LinkAnswer.REFUSED : LinkAnswer.EXPIRED });
  }

  /**
   * « It wasn't me », on a channel Technas told: the link is undone, for 24 hours after it was made, with everything that came
   * in through it. `joined`: the channel that joined (each one has its own button), else the last one.
   */
  async notMe({ on, person = "me", joined = null }) {
    const who = this.#who(person, on);
    const at = this.#entries.findLastIndex((one) => one.open && one.may.has(who.key) && one.at + CANCEL_SECONDS > this.#now && (!joined || one.who.channel === joined));
    if (at < 0) return step({ answer: LinkAnswer.EXPIRED });
    const entry = this.#entries[at];
    entry.open = false;
    const { account } = entry;
    const out = new Map([[entry.who.key, entry.who]]);
    for (const later of this.#entries.slice(at + 1)) {
      if (later.account === account && out.has(later.through.key) && later.who.key !== who.key) out.set(later.who.key, later.who);
    }
    const gone = [...out.values()].filter((one) => this.#accountOf.get(one.key) === account);
    for (const one of gone) this.#accountOf.delete(one.key);
    const changes = await this.#tell(AccountChangeKind.CANCELLED, account, gone);
    if (!out.has(who.key) && !this.#accountOf.has(who.key) && !this.#channelsOf(account).includes(who.channel)) {      // it had left: its account is back
      this.#accountOf.set(who.key, account);
      this.#manages.set(who.key, this.#now);
      this.#seen.set(who.key, this.#now);
      changes.push(...(await this.#tell(AccountChangeKind.LINKED, account, [who])));
    }
    return step({ answer: changes.length ? LinkAnswer.CANCELLED : LinkAnswer.EXPIRED, changes });
  }

  /** Time passes, in seconds: a code lives 600, the tries are counted for 3,600, a link can be undone for 86,400. */
  wait(seconds) {
    this.#now += seconds;
  }

  /** What `ctx.account` says to your bot at the next message of this person on this channel. */
  account({ on, person = "me" }) {
    return new AccountLink(this.#wire(this.#who(person, on)), true);
  }

  #who(person, on) {
    const channel = String(on);
    if (!this.#bot.channels.includes(channel)) {
      throw new LinkingError(`The bot ${this.#bot.name} does not answer on "${channel}": add it to new Bot("${this.#bot.name}", { channels: [...] }).`);
    }
    if (!this.#people.includes(person)) this.#people.push(person);
    return { person, channel, key: JSON.stringify([person, channel]) };
  }

  #sender({ person, channel }) {
    const n = String(this.#people.indexOf(person)).padStart(4, "0");
    return channel === "whatsapp" ? `2289000${n}` : testPerson(channel, `1784000000${n}`);
  }

  // What was waiting for this person, once: null when nothing was, or when it is too old.
  #take(from, key) {
    const found = from.get(key);
    from.delete(key);
    return found && found.until > this.#now ? found : null;
  }

  #asleep(who) {
    return this.#now - (this.#seen.get(who.key) ?? this.#now) > LINK_SLEEPS;
  }

  #way(first, who) {
    const [a, b] = [this.#accountOf.has(first.key), this.#accountOf.has(who.key)];
    return a && b ? "both" : b ? "first" : a ? "who" : "new";
  }

  #channelsOf(account) {
    const present = [...this.#accountOf].filter(([, its]) => its === account).map(([key]) => JSON.parse(key)[1]);
    return ORDER.filter((one) => present.includes(one));
  }

  #wire(who) {
    const id = (this.#asleep(who) ? null : this.#accountOf.get(who.key)) ?? null;
    const channels = id ? this.#channelsOf(id) : [];
    return { id, linked: channels.length > 1, channels };
  }

  async #leave(who, turn = null) {
    const account = this.#accountOf.get(who.key);
    if (!this.#accountOf.delete(who.key)) return step({ turn, answer: LinkAnswer.NOT_LINKED });
    return step({ turn, answer: LinkAnswer.UNLINKED, changes: await this.#tell(AccountChangeKind.UNLINKED, account, [who]) });
  }

  #askToLeave(who, channel, turn = null) {
    const there = this.#wire(who);
    const channels = there.channels.filter((one) => (channel === null ? one !== who.channel : one === channel));
    if (!channels.length) return step({ turn, answer: LinkAnswer.NOT_LINKED });
    const itself = channels.length === 1 && channels[0] === who.channel;
    if (!itself && (this.#manages.get(who.key) ?? 0) > this.#now) return step({ turn, answer: LinkAnswer.TOO_RECENT });
    this.#waiting.delete(who.key);
    this.#leaving.set(who.key, { account: there.id, channels, until: this.#now + CODE_SECONDS });
    return step({ turn, answer: LinkAnswer.ASKED, channels });
  }

  async #letGo(who) {
    const asked = this.#take(this.#leaving, who.key);
    if (!asked) return step({ answer: LinkAnswer.EXPIRED });
    if (asked.channels.length === 1 && asked.channels[0] === who.channel) return this.#leave(who);
    const people = [...this.#accountOf].filter(([, its]) => its === asked.account).map(([key]) => key);
    const gone = asked.channels.flatMap((channel) => people.map((key) => [key, JSON.parse(key)]).filter(([, [, its]]) => its === channel)
      .map(([key, [person]]) => ({ person, channel, key })));
    if (this.#accountOf.get(who.key) !== asked.account || !gone.length) return step({ answer: LinkAnswer.NOT_LINKED });      // it changed since the question
    for (const one of gone) this.#accountOf.delete(one.key);
    return step({ answer: LinkAnswer.UNLINKED, changes: await this.#tell(AccountChangeKind.UNLINKED, asked.account, gone) });
  }

  // Each conversation that joined or left, given to the bot when it has bot.onAccountChange, with its own memory.
  async #tell(kind, account, people) {
    const changes = people.map((who) => new AccountChange({ kind, channel: who.channel, accountId: account, sender: this.#sender(who) }));
    if (this.#bot.manifest().evenements.includes("account.changed")) {
      for (const [index, who] of people.entries()) {
        const { state, profile } = this.#memory.get(who.key) ?? {};
        const turn = await this.#bot.testAccountChange(kind, { channel: who.channel, accountId: account, sender: changes[index].sender, account: this.#wire(who), state, profile });
        this.#memory.set(who.key, { state: turn.state, profile: turn.profile });
      }
    }
    return changes;
  }

  #newCode(who) {
    for (const [code, kept] of this.#codes) if (kept.first.key === who.key) this.#codes.delete(code);      // the previous one is dead
    for (const [key, asked] of this.#waiting) if (asked.first.key === who.key) this.#waiting.delete(key);
    let code = "";
    while (!mixed(code)) code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    this.#codes.set(code, { first: who, until: this.#now + CODE_SECONDS });
    return `${code.slice(0, 4)}-${code.slice(4)}`;
  }

  #count(who) {
    let tries = this.#tries.get(who.key);
    if (!tries || tries.until <= this.#now) tries = { count: 0, until: this.#now + TRIES_SECONDS };
    tries.count += 1;
    this.#tries.set(who.key, tries);
    return tries.count;
  }

  #try(who, code, dashed) {
    if (dashed && this.#count(who) > TRIES) return LinkAnswer.TOO_MANY_TRIES;
    const kept = this.#codes.get(code);
    if (!kept || kept.until <= this.#now) return dashed ? LinkAnswer.INVALID_CODE : null;      // « test 2222 » is a message for the bot
    if (kept.first.channel === who.channel) return LinkAnswer.INVALID_CODE;
    if (!dashed && this.#count(who) > TRIES) return LinkAnswer.TOO_MANY_TRIES;
    this.#codes.delete(code);
    this.#leaving.delete(who.key);                              // one question at a time
    this.#waiting.set(who.key, { first: kept.first, until: this.#now + CODE_SECONDS, way: this.#way(kept.first, who) });
    return LinkAnswer.ASKED;
  }
}
