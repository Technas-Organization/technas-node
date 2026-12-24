// technas/linking: account linking, the whole journey played on your machine (`await bot.testLinking()`).
import type { AccountChange, AccountLink, ChannelName, MessageResult } from "./bot.mjs";

/** What Technas said to the person at this step. */
export declare const LinkAnswer: {
  readonly CODE_SENT: "code_sent";
  /** Technas asks to confirm, here: the code was right, or another channel is about to leave. */
  readonly ASKED: "asked";
  readonly LINKED: "linked";
  readonly REFUSED: "refused";
  /** Unknown, already used, too old, or written on the channel that gave it: always the same answer. */
  readonly INVALID_CODE: "invalid_code";
  readonly TOO_MANY_TRIES: "too_many_tries";
  /** The account already has another conversation on that channel. */
  readonly CHANNEL_TAKEN: "channel_taken";
  /** Each side already has its own account: accounts never merge. */
  readonly TWO_ACCOUNTS: "two_accounts";
  readonly ALREADY_LINKED: "already_linked";
  /** The button is no longer worth anything (used, too old, or not for this person). */
  readonly EXPIRED: "expired";
  readonly UNLINKED: "unlinked";
  readonly NOT_LINKED: "not_linked";
  /** This channel joined the account less than 24 hours ago: until then it can only remove itself. */
  readonly TOO_RECENT: "too_recent";
  readonly CANCELLED: "cancelled";
  /** The screen of `ctx.account.manage()`: `step.channels` are those it lists. */
  readonly MENU: "menu";
  /** The same as `CODE_SENT`, the name of before 0.59.0. */
  readonly CodeSent: "code_sent";
  /** The same as `ASKED`, the name of before 0.59.0. */
  readonly Asked: "asked";
  /** The same as `LINKED`, the name of before 0.59.0. */
  readonly Linked: "linked";
  /** The same as `REFUSED`, the name of before 0.59.0. */
  readonly Refused: "refused";
  /** The same as `INVALID_CODE`, the name of before 0.59.0. */
  readonly InvalidCode: "invalid_code";
  /** The same as `TOO_MANY_TRIES`, the name of before 0.59.0. */
  readonly TooManyTries: "too_many_tries";
  /** The same as `CHANNEL_TAKEN`, the name of before 0.59.0. */
  readonly ChannelTaken: "channel_taken";
  /** The same as `TWO_ACCOUNTS`, the name of before 0.59.0. */
  readonly TwoAccounts: "two_accounts";
  /** The same as `ALREADY_LINKED`, the name of before 0.59.0. */
  readonly AlreadyLinked: "already_linked";
  /** The same as `EXPIRED`, the name of before 0.59.0. */
  readonly Expired: "expired";
  /** The same as `UNLINKED`, the name of before 0.59.0. */
  readonly Unlinked: "unlinked";
  /** The same as `NOT_LINKED`, the name of before 0.59.0. */
  readonly NotLinked: "not_linked";
  /** The same as `TOO_RECENT`, the name of before 0.59.0. */
  readonly TooRecent: "too_recent";
  /** The same as `CANCELLED`, the name of before 0.59.0. */
  readonly Cancelled: "cancelled";
  /** The same as `MENU`, the name of before 0.59.0. */
  readonly Menu: "menu";
};
export type LinkAnswer = (typeof LinkAnswer)[keyof typeof LinkAnswer];

/** One step of the journey. */
export interface LinkingStep {
  /** What your bot answered, or null when Technas answered in its place (a code, a button). */
  readonly turn: MessageResult | null;
  /** What Technas said, or null when it said nothing. */
  readonly answer: LinkAnswer | null;
  /** The code Technas gave (`"K7F2-9QXM"`), to write on the other channel. */
  readonly code: string | null;
  /** Who joined or left, one per conversation, each already given to your `bot.onAccountChange`. */
  readonly changes: readonly AccountChange[];
  /** The channels the screen lists, or those about to leave when Technas asks to confirm. */
  readonly channels: readonly ChannelName[];
}

/** Who writes, and where. `person: "someone else"` is another person (default: `"me"`). */
export interface LinkingWho {
  on: ChannelName;
  person?: string;
}

/** What `await bot.testLinking()` gives: people who write on several channels, with Technas played here, in memory. */
export declare class LinkingRehearsal {
  /** The person writes. A link code is read by Technas; anything else goes to your bot. */
  write(text: string, who?: Partial<LinkingWho>): Promise<LinkingStep>;
  /** « Link another », in the screen of `ctx.account.manage()`. */
  linkAnother(who: LinkingWho): Promise<LinkingStep>;
  /** « Unlink » in front of `channel`, in the screen: Technas asks to confirm, even for the channel you are on. */
  unlink(channel: ChannelName, who: LinkingWho): Promise<LinkingStep>;
  /** « Unlink all », in the screen: every other channel. */
  unlinkAll(who: LinkingWho): Promise<LinkingStep>;
  /** The person accepts what Technas just asked on this channel: to link, or to unlink. */
  confirm(who: LinkingWho): Promise<LinkingStep>;
  /** The person refuses what Technas just asked on this channel: nothing changes, a code no longer works. */
  refuse(who: LinkingWho): Promise<LinkingStep>;
  /**
   * « It wasn't me », on a channel Technas told: the link is undone, for 24 hours after it was made, with everything that came
   * in through it. `joined`: the channel that joined (each one has its own button), else the last one.
   */
  notMe(who: LinkingWho & { joined?: ChannelName }): Promise<LinkingStep>;
  /** Time passes, in seconds: a code lives 600, the tries are counted for 3,600, a link can be undone for 86,400. */
  wait(seconds: number): void;
  /** What `ctx.account` says to your bot at the next message of this person on this channel. */
  account(who: LinkingWho): AccountLink;
}
