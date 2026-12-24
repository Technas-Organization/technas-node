// technas/linking: account linking, the whole journey played on your machine (`await bot.testLinking()`).
import type { AccountChange, AccountLink, ChannelName, MessageResult } from "./bot.mjs";

/** What Technas said to the person at this step. */
export declare const LinkAnswer: {
  readonly CodeSent: "code_sent";
  /** Technas asks to confirm, here: the code was right, or another channel is about to leave. */
  readonly Asked: "asked";
  readonly Linked: "linked";
  readonly Refused: "refused";
  /** Unknown, already used, too old, or written on the channel that gave it: always the same answer. */
  readonly InvalidCode: "invalid_code";
  readonly TooManyTries: "too_many_tries";
  /** The account already has another conversation on that channel. */
  readonly ChannelTaken: "channel_taken";
  /** Each side already has its own account: accounts never merge. */
  readonly TwoAccounts: "two_accounts";
  readonly AlreadyLinked: "already_linked";
  /** The button is no longer worth anything (used, too old, or not for this person). */
  readonly Expired: "expired";
  readonly Unlinked: "unlinked";
  readonly NotLinked: "not_linked";
  /** This channel joined the account less than 24 hours ago: until then it can only remove itself. */
  readonly TooRecent: "too_recent";
  readonly Cancelled: "cancelled";
  /** The screen of `ctx.account.manage()`: `step.channels` are those it lists. */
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
