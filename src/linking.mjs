// technas/linking: account linking, the whole journey played on your machine (`await bot.testLinking()`).
//
// People write to your bot on several channels, and Technas is played here, in memory: the code, the tries, the
// confirmation, « it wasn't me », unlinking. The rules are those of Technas; the same cases are played in technas-python.
//
//   import { LinkAnswer } from "technas/linking";
//
//   const play = await bot.testLinking();
//   const { code } = await play.write("link my accounts", { on: Channel.WhatsApp });
//   (await play.write(code, { on: Channel.Telegram })).answer === LinkAnswer.Asked;
//   (await play.confirm({ on: Channel.Telegram })).answer === LinkAnswer.Linked;
//   play.account({ on: Channel.WhatsApp }).id === play.account({ on: Channel.Telegram }).id;

import { randomBytes, randomInt } from "node:crypto";

import { AccountChange, AccountChangeKind, AccountLink, Channel, LinkingError } from "./bot.mjs";

/** What Technas said to the person at this step. */
export const LinkAnswer = Object.freeze({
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
  Cancelled: "cancelled",
  /** The screen of `ctx.account.manage()`: `step.channels` are those it lists. */
  Menu: "menu",
});

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE = new RegExp(`^([${ALPHABET}]{4})\\s*([-\\u2010-\\u2015 ]?)\\s*([${ALPHABET}]{4})$`, "u");
const CODE_SECONDS = 600;
const CANCEL_SECONDS = 86_400;
const TRIES_SECONDS = 3_600;
const TRIES = 5;
const ORDER = Object.values(Channel).filter((one) => one !== Channel.Call);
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
  #undo = new Map();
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
    const read = CODE.exec(String(text ?? "").trim().replace(/^\*+|\*+$/g, "").toUpperCase());
    if (read && mixed(read[1] + read[3])) {
      const answer = this.#try(who, read[1] + read[3], !["", " "].includes(read[2]));
      if (answer) return step({ answer });
    }
    const { state, profile } = this.#memory.get(who.key) ?? {};
    const turn = await this.#bot.testMessage(text, { channel: who.channel, sender: this.#sender(who), state, profile, account: this.#wire(who) });
    this.#memory.set(who.key, { state: turn.state, profile: turn.profile });
    const asked = turn.wire?.liaison;
    if (asked === "proposer") return step({ turn, answer: LinkAnswer.CodeSent, code: this.#newCode(who) });
    if (asked === "gerer") return step({ turn, answer: LinkAnswer.Menu, channels: this.#wire(who).channels });
    if (asked === "delier_tout") return this.#askToLeave(who, null, turn);
    if (asked?.startsWith("delier")) {
      const channel = asked.split(":")[1] ?? who.channel;
      return channel === who.channel ? this.#leave(who, turn) : this.#askToLeave(who, channel, turn);
    }
    return step({ turn });
  }

  /** « Link another », in the screen of `ctx.account.manage()`. */
  async linkAnother({ on, person = "me" }) {
    return step({ answer: LinkAnswer.CodeSent, code: this.#newCode(this.#who(person, on)) });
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
    if (!waiting) return step({ answer: LinkAnswer.Expired });
    const { first } = waiting;
    const [a, b] = [this.#accountOf.get(first.key), this.#accountOf.get(who.key)];
    if (a && b) return step({ answer: a === b ? LinkAnswer.AlreadyLinked : LinkAnswer.TwoAccounts });
    const account = a ?? b ?? `acc_${randomBytes(12).toString("hex")}`;
    const joining = a || !b ? who : first;
    if (this.#channelsOf(account).includes(joining.channel)) return step({ answer: LinkAnswer.ChannelTaken });
    const joined = [first, who].filter((one) => !this.#accountOf.has(one.key));
    this.#accountOf.set(first.key, account);
    this.#accountOf.set(who.key, account);
    this.#undo.set(first.key, { joining, account, until: this.#now + CANCEL_SECONDS });
    return step({ answer: LinkAnswer.Linked, changes: await this.#tell(AccountChangeKind.Linked, account, joined) });
  }

  /** The person refuses what Technas just asked on this channel: nothing changes, a code no longer works. */
  async refuse({ on, person = "me" }) {
    const { key } = this.#who(person, on);
    return step({ answer: this.#take(this.#leaving.has(key) ? this.#leaving : this.#waiting, key) ? LinkAnswer.Refused : LinkAnswer.Expired });
  }

  /** « It wasn't me », on the channel that gave the code: the link is undone, for 24 hours after it was made. */
  async notMe({ on, person = "me" }) {
    const undo = this.#take(this.#undo, this.#who(person, on).key);
    if (!undo || this.#accountOf.get(undo.joining.key) !== undo.account) return step({ answer: LinkAnswer.Expired });
    this.#accountOf.delete(undo.joining.key);
    return step({ answer: LinkAnswer.Cancelled, changes: await this.#tell(AccountChangeKind.Cancelled, undo.account, [undo.joining]) });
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
    return channel === "whatsapp" ? `2289000${n}` : `${channel}-1784000000${n}`;
  }

  // What was waiting for this person, once: null when nothing was, or when it is too old.
  #take(from, key) {
    const found = from.get(key);
    from.delete(key);
    return found && found.until > this.#now ? found : null;
  }

  #channelsOf(account) {
    const present = [...this.#accountOf].filter(([, its]) => its === account).map(([key]) => JSON.parse(key)[1]);
    return ORDER.filter((one) => present.includes(one));
  }

  #wire(who) {
    const id = this.#accountOf.get(who.key) ?? null;
    const channels = id ? this.#channelsOf(id) : [];
    return { id, linked: channels.length > 1, channels };
  }

  async #leave(who, turn = null) {
    const account = this.#accountOf.get(who.key);
    if (!this.#accountOf.delete(who.key)) return step({ turn, answer: LinkAnswer.NotLinked });
    return step({ turn, answer: LinkAnswer.Unlinked, changes: await this.#tell(AccountChangeKind.Unlinked, account, [who]) });
  }

  #askToLeave(who, channel, turn = null) {
    const there = this.#wire(who);
    const channels = there.channels.filter((one) => (channel === null ? one !== who.channel : one === channel));
    if (!channels.length) return step({ turn, answer: LinkAnswer.NotLinked });
    this.#waiting.delete(who.key);
    this.#leaving.set(who.key, { account: there.id, channels, until: this.#now + CODE_SECONDS });
    return step({ turn, answer: LinkAnswer.Asked, channels });
  }

  async #letGo(who) {
    const asked = this.#take(this.#leaving, who.key);
    if (!asked) return step({ answer: LinkAnswer.Expired });
    if (asked.channels.length === 1 && asked.channels[0] === who.channel) return this.#leave(who);
    const people = [...this.#accountOf].filter(([, its]) => its === asked.account).map(([key]) => key);
    const gone = asked.channels.flatMap((channel) => people.map((key) => [key, JSON.parse(key)]).filter(([, [, its]]) => its === channel)
      .map(([key, [person]]) => ({ person, channel, key })));
    if (this.#accountOf.get(who.key) !== asked.account || !gone.length) return step({ answer: LinkAnswer.NotLinked });      // it changed since the question
    for (const one of gone) this.#accountOf.delete(one.key);
    return step({ answer: LinkAnswer.Unlinked, changes: await this.#tell(AccountChangeKind.Unlinked, asked.account, gone) });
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
    let code = "";
    while (!mixed(code)) code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    this.#codes.set(code, { first: who, until: this.#now + CODE_SECONDS });
    return `${code.slice(0, 4)}-${code.slice(4)}`;
  }

  #try(who, code, dashed) {
    let tries = this.#tries.get(who.key);
    if (!tries || tries.until <= this.#now) tries = { count: 0, until: this.#now + TRIES_SECONDS };
    tries.count += 1;
    this.#tries.set(who.key, tries);
    if (tries.count > TRIES) return dashed ? LinkAnswer.TooManyTries : null;
    const kept = this.#codes.get(code);
    if (!kept || kept.until <= this.#now) return dashed ? LinkAnswer.InvalidCode : null;      // « test 2222 » is a message for the bot
    if (kept.first.channel === who.channel) return LinkAnswer.InvalidCode;
    this.#codes.delete(code);
    this.#tries.delete(who.key);
    this.#leaving.delete(who.key);                              // one question at a time
    this.#waiting.set(who.key, { first: kept.first, until: this.#now + CODE_SECONDS });
    return LinkAnswer.Asked;
  }
}
