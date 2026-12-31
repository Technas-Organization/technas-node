# Changelog

## 0.84.0

- **Sell in Technas Chat (chat.technas.fr), in CFA francs and euros.** The packs of your credits, `new Pack(100, { cfa: 500, eur: 0.99 })`,
  and your digital products, `new Product("exam", "Exam", { cfa: 500, eur: 0.99 })`, are paid from the « Top up » button of the
  private conversation with your bot. Credits are added once the payment is confirmed, once per payment, and a full refund
  takes them back.
- `bot.onPaid` receives these sales too: `sale.amount` and `sale.currency` say the price. `sale.stars` is 0 for them.
- **`ctx.sales.test`** is true when what this person buys there is a test: no money moves.
- **Real payments are not open yet**, and the button is on the web only. Until then your testers alone see it, and a bot open
  to everyone receives nothing for a test, so a test never gives real credits. Cards are not open to outside developers there:
  give each pack a `cfa` price.
- The buyer stays anonymous to you: a buyer reference, no name and no e-mail.
- Nothing changes for a bot that is not on Technas Chat. technas 0.102.0 (Python) has the same.

## 0.83.0

- **Your bot knows who receives the live stream of a call.** `bot.onCallStream((change, ctx) => …)` receives a
  `CallStreamChange`: `change.state` (`CallStreamState.CONNECTED`, `DISCONNECTED`, `REFUSED`, `STOPPED`), `change.reason`
  (`CallStreamEnd.CLOSED`, `LOST`, `TOO_LARGE`, `STOPPED`, `CLOSED_BY_BOT`), `change.duration`, `change.resumed`. What it
  returns is said after the sentence of Technas. Try it with `await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 })`,
  `technas run . --call-stream-state stopped`, `call_stream_state` in the MCP tools, or `callStreamEvent(…)`.
- **Your bot can end the stream without ending the call**: `call.stream.close()`, `turn.stream.close()` or
  `change.stream.close()`, in any handler of the call but `onCallEnd`. In a try, `closesStream` says it.
- **One client per call.** The first one that shows the secret keeps the place. Any other is refused with `StreamTaken`
  (`technas/stream`), even after the first left.
- **Coming back after a cut.** Technas gives your reader a resume token. Call `connect(url, secret)` again from the same
  process and the package shows it for you; from another process, `connect(url, secret, { resume: stream.resumeToken })`.
  The caller is not told twice. The token is a secret, like the first one: nothing prints it.
- **Update your server.** The secret now opens the stream once. A server on an older version of this package that loses its
  connection can no longer come back with the original secret: it is refused for the rest of the call. Install 0.83.0
  where your server runs.
- **When a person of the call, or your bot, stops the stream**, the loop ends without an error: `stream.stopped` is `true`
  and `stream.stoppedBy` is `"person"` or `"bot"`. Connecting again throws `StreamStopped`: do not retry.
- `bot.callStream({ announce })` is obsolete: accepted with a warning, no longer sent nor said. Technas announces the
  stream itself, when your server connects; your bot can speak in its greeting. Leave it out.
- `replay(…)` behaves the same way on your machine: one client, the resume token, and `await played.stop()` (or
  `played.stop({ byBot: true })`).
- Said in the docs: no camera leaves a group call, and its stream carries the sound of the admin who invited the bot only.
- technas-python 0.101.0 has the same (`@bot.on_call_stream`, `change.stream.close()`, `connect(url, secret, resume=…)`).

## 0.82.0

- `Limit.GROUP_TAPS_PER_PERSON_HOUR` (`group_taps_per_person_hour`, 60) and `Limit.GROUP_TAPS_PER_DAY`
  (`group_taps_per_day`, 20,000 for your account, fewer if the code of your bot is slow): the limits of the silent
  buttons in the groups of Technas Chat. They do not count as messages.
- technas-python 0.100.0 has the same names.

## 0.81.0

- **The bot stays silent when the owner of the account answers themselves.** `t.functions.channels.link("accueil",
  Channel.INSTAGRAM, { returnUrl, quietAfterTeamReply: Duration.minutes(60) })`, or `--quiet-after-team-reply 60`: the
  account is connected with it. 0 to 24 hours, counted to the minute; `ConnectedAccount.quietAfterTeamReplyMin` reads it.
  Left out, nothing changes: 0 for a new account, its own for an account connected again.
- `t.functions.channels.setQuietAfterTeamReply(name, channel, account, Duration.minutes(60))` for an account already
  connected to this bot: returns the `ConnectedAccount`. Instagram and Messenger.
- technas-python 0.99.0 has the same (`quiet_after_team_reply=timedelta(minutes=60)`, `set_quiet_after_team_reply`).

## 0.80.0

- **One bot answers for many Instagram accounts and Facebook pages, one per customer of yours.**
  `t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl, reference: "pro-42" })`, or `--reference pro-42`.
  Every message then says which account received it: `message.receiver` (a `Receiver`: `id`, `reference`), `null` on the
  other channels. The same reference is in `connected.reference` and in `channels.list(name)`. Memory and the silence
  after a reply of the team are kept per account.
- `t.functions.channels.disconnect(name, channel, account)`, or `technas channels disconnect`: `true` when it was
  connected to this bot. An account connected with another reference is refused (`ChannelLinkResult.TAKEN`) until then.
- `Reply.silence()`: say nothing, on purpose. Nothing is sent, not even the `fallback`, and in a private conversation the
  message is not counted in your envelope (the compute is). `reply.saysNothing`. Returning nothing is still an error.
- In a test: `bot.testMessage(…, { receiver: new Receiver("17841400000000001", { reference: "pro-42" }) })` and
  `bot.testChannelConnected(…, { reference: "pro-42" })`.
- technas-python 0.98.0 has the same names.

## 0.79.0

- In a group of Technas Chat, a bot answers one person IN the group, and nobody else receives it:
  `reply.onlyToSender({ notice })` shows what the reply holds so far at its place in the conversation of the group, to
  the person who just wrote, marked « Visible par toi seul ». Technas filters, not the app. What is chained after it
  goes to the group. The code says where, Technas knows who: nothing names a recipient. Its buttons are silent, it
  sends no notification, and it cannot be kept to be replaced.
- `Audience.SENDER` in `reply.audiences`, and `turn.reply.toSender` in a try.
- `message.group.canShowToSender`: true, false (not for this person), or null (this Technas does not do it yet). Where
  it cannot be shown, the message leaves in private as with `.privately()`, never to the group: `notice` is the
  sentence the group reads in that case only. Outside a group nothing changes.
- technas-python 0.97.0 has the same names (`reply.only_to_sender(notice=…)`, `Audience.SENDER`,
  `turn.reply.to_sender`, `message.group.can_show_to_sender`).

## 0.78.0

- **A customer connects their own WhatsApp number with a link.** `t.functions.channels.link("accueil",
  Channel.WHATSAPP, { returnUrl })`, or `technas channels connect accueil whatsapp --return-url …`, as for Instagram and
  Messenger. The number and the card are theirs: Meta bills them, and these messages count neither in your credits nor in
  your envelope. One number per app. `t.functions.channels.list(…)` shows it and `bot.onChannelConnected` hears it.
- `ChannelLinkResult` has three more: `CHOOSE_ONE_NUMBER`, `ALREADY_HAS_NUMBER`, `TWO_STEP_PIN`. `LINK_CHANNELS` has
  `"whatsapp"`.
- Not open yet: until then the call throws a TechnasError `channel_link_unavailable`.
- technas-python 0.96.0 has the same names.

## 0.77.0

- **A bot can be invited to the CALL of a group, on Technas Chat.** `bot.groupCalls()` once (with `bot.groupChats()` and
  `bot.onCallSpeech`): an admin of the group may then invite the bot to the call of the group. Each call event says
  `group` (a `CallGroup`: `id`, `name`, `size`) and `participants` (a frozen array of `Participant`: `id`, `name`,
  `camera`); `CallTurn` and `CallKeys` say `speaker`, who just spoke or typed. Technas says it, the code never does. The
  bot hears one person at a time: `say.listenTo(participant)` gives the turn to someone, `turn.nextParticipant()` goes
  round the group, `say.listenToNobody()` hears nobody while the keys of everyone still reach `bot.onCallKeys`.
  `CallEnd.participants` carries the `turns` of each person. In a call with one person and on every other channel:
  `group` is `null`, `participants` is empty, `speaker` is `null`, and `.listenTo(…)` is ignored. Manifest:
  `EventType.TECHNAS_CHAT_GROUP_CALLS` (`GROUP_CALLS_EVENT` of `technas/functions`). Not open on every Technas yet: where
  it is not, the deploy is refused.
- technas-python 0.95.0 has the same names (`bot.group_calls()`, `turn.speaker`, `turn.next_participant()`,
  `say.listen_to(participant)`, `say.listen_to_nobody()`).

## 0.76.0

- In a group of Technas Chat, a bot answers IN PRIVATE to the person who just wrote: `reply.privately({ notice })`. The
  reply goes to their private conversation with the bot and to nobody else; `notice` is the sentence left in the group
  (200 characters at most, Technas writes a short one without it). The code says where, never who: no method names a
  recipient. What the reply holds when `.privately()` is called goes in private, what is chained after it goes to the
  group; each part says who reads it (`Audience.GROUP`, `Audience.PRIVATE`), and a try gives them apart:
  `turn.reply.private` and `turn.reply.group`. Outside a group `privately()` changes nothing.
- `message.group.senderIsAdmin` (the author is an admin of the group) and `message.group.canReachPrivately` (they
  already have a private conversation with the bot), said by Technas, false when it says nothing.
- `Reply.closeGroup()` and `Reply.openGroup()`, also chained: only the bot writes in the group, then everybody again.
  In a turn of a group whose author is an admin; ignored anywhere else, without an error.
- Silent buttons: `.choices("…", { a: "A" }, { silent: true })`. In a group a tap goes to the bot and writes nothing
  there; ordinary buttons anywhere else.
- A message that changes: `new Handle("question-3")`, `reply.keep(handle)` on the first message of a reply, then
  `ctx.update(handle, Reply.text("…"))` replaces it (one text or one question, 5 per answer; the handler may return
  nothing). `ctx.canUpdate` says whether the conversation can (Technas Chat). Where it cannot, WhatsApp for one,
  `ctx.update` sends nothing in service and the turn goes on; played with `bot.testMessage` it throws with a sentence
  that says what to write.
- `Limit.GROUP_TURNS_PER_HOUR`: a bot answers 30 turns an hour in one group.
- Try it: `new GroupChat({ name: "Classe B1", size: 12, senderIsAdmin: true, canReachPrivately: true })`.
- Nothing of a group is written outside a turn of a group: a bot that also serves WhatsApp or Telegram answers there as
  before, without an error.
- Fixed: `t.functions.addTesters` and `technas tracks <name> --add` refused a person of Technas Chat (`tc-` then a
  UUID) as an internal tester; they take a phone number or that account.
- `technas run` and `technas check` read the new keys of an answer (`audience`, `avis_prive`, `silencieux`, the
  `groupe` action, `poignee`, `modifier`) and say what is wrong in them.
- Not open on every Technas yet. The same as technas-python.

## 0.75.0

- **The canvas: the screen of a video call, drawn from your code.** New module `technas/canvas`. In place of an
  address, `new Say("…").show(canvas)`: the bot describes the screen in typed objects and Technas draws it. No
  picture to make, no font to carry, no server. It needs `bot.callShow()`, and works where `canShow` is true.
- `new Canvas({ width: 720, height: 720, background: "#000000", items: […] })` holds `Text`, `Box`, `Circle`,
  `Image`, `Clock` and `Bar`. Sides even, from `MIN_CANVAS_SIDE` (240) to `MAX_CANVAS_SIDE` (720);
  `MIN_CANVAS_ITEMS` (1) to `MAX_CANVAS_ITEMS` (80) objects (for a plain screen, one `Box` of the size of the canvas), a
  circle of radius `MIN_CIRCLE_RADIUS` (1) to `MAX_RADIUS` (360), `MAX_CANVAS_IMAGES` (4) images, `MAX_CANVAS_MOVING` (6) clocks and bars,
  `MAX_CANVAS_BYTES` (16,000) bytes once written, `MAX_CANVAS_TEXT` (300) signs per text. Everything is checked on
  your machine, when the object is built, with a `ReplyError` that says what to write.
- A clock and a bar MOVE by themselves: `Clock.remaining(seconds, { … })` counts down, `Clock.elapsed({ start, … })`
  counts up, `Bar.remaining(seconds, { … })` empties, `Bar.elapsed(seconds, { … })` fills. Nothing to send again each
  second. `ClockFormat.MINUTES` writes `00:05`, `ClockFormat.SECONDS` writes `5 s` (Technas draws the unit next to the
  number), `ClockFormat.NUMBER` writes `5` alone. `alertBelow: 7, alertColor: "#F26D5B"` changes the color under 7
  seconds.
- `new Text(text, { x, y, size: 32, color: "#FFFFFF", weight: Weight.SEMIBOLD, align: Align.LEFT, width, maxLines: 1,
  minSize })`: a text that may be long takes its `width`, `maxLines` and `minSize`. Technas wraps it, shrinks it down
  to `minSize`, then cuts it with an ellipsis. Two texts are never placed side by side by a guessed width.
- Objects and constants only: `Align`, `Weight`, `Fit`, `ClockFormat`, `Shown`. A plain object in the list, an unknown
  option or a free string is refused.
- Two screens already laid out: `new ExamQuestion({ number, total, text, choices, shown: Shown.TEXT, seconds, elapsed,
  picture, writeChoices: false, style: new ExamStyle(), labels: ExamLabels.FRENCH })` and
  `new ExamPanel(title, lines)`. `Shown.LISTEN` writes nothing of the question nor of the answers: only the keys.
  `Shown.PICTURE` needs `picture`. `ExamLabels.FRENCH`, `ExamLabels.ENGLISH` or your own words; `.canvas()` gives the
  `Canvas` of a template.
- `say.show(…)` and `Show` take a canvas: `say.shown.canvas` is the `Canvas` (`say.shown.url` is then `null`). The
  wire of an address did not change: `montrer: { url, secondes }`. A canvas travels as
  `montrer: { canevas: {…}, secondes }`, never with `url`; `responseDefects` says so on your machine.
- A bot that imports `technas/canvas` carries the module in its archive, as `technas/listing`. `technas run` prints
  the size of a canvas and how many objects it holds, never its texts nor its addresses. Types: `src/canvas.d.mts`.
- `test/canvas_cases.json` is the same file, byte for byte, as in technas-python 0.93.0: both SDKs write the same
  wire for the same objects.
- Not open on every Technas yet.

## 0.74.0

- **One balance for the channels a person linked.** With `bot.linkAccounts()` and `bot.credits(…)`, a person who
  linked WhatsApp, Telegram, Technas Chat… now has ONE balance of credits on all of them. Nothing to change in
  your code. Before, each channel kept its own. The same rules, and the same stored shape, as technas (Python) 0.92.0.
- For 24 hours after a channel joined an account (the time Technas leaves to say « it wasn't me »), it keeps its
  own balance. Then it pours it into the account and reads the account's: `ctx.db`, collection
  `credits_accounts`, one document per account. Every spend and purchase is an atomic difference: two channels
  spending at the same time do not erase each other.
- A channel that leaves the account starts again from zero: what it poured stays with the account. When the
  database does not answer, nothing is lost: what could not be written waits in the profile and leaves on a later
  turn. Free uses, the ledger and payment links stay those of each channel.
- `ctx.credits.shared` (this balance is the account's), `ctx.credits.sharedFrom` (when it will be, a `Date`), and
  `ctx.credits.balanceText()` tells the person, in French, English, Spanish and German.
  `ctx.credits.accountChanged(change)` in `bot.onAccountChange` starts the 24 hours when the channel joined
  rather than at its next message (optional).
- Every method of `ctx.credits` stays synchronous. The database is awaited by the bot, around each handler of a
  person (message, choice, file, call, reminder, return address, status, limit, payment, account change, tool):
  `await ctx.credits.sync()` reads the account before the handler, `await ctx.credits.flush()` writes what the turn
  spent or earned after it, before the profile leaves. Both are public for a `CreditsView` built outside a bot, cost
  no database call while nothing is shared, may be called twice, and never fail the turn: a line in `ctx.log`, and
  the channel keeps its own balance.
- Two turns of the same person played at the same instant: only one pours the balance of the channel into the
  account (a 60-second lock in `ctx.db.cache`), the other writes only what it spent or earned.
- `new Credits({ shared: false })` keeps one balance per channel, as before.
- `AccountBalance` of `technas/credits`: the same piece for a bot that keeps its own balance (`follow`, `gather`,
  `settle`, `stored`), with its own collection and delay. `ACCOUNT_COLLECTION`, `SHARE_AFTER_SECONDS` and
  `POUR_LOCK_SECONDS` are exported.

## 0.73.0

- A hosted bot answers in the GROUPS of Technas Chat. `bot.groupChats()` once: off without it. The manifest then lists
  `technas_chat.groups` (`EventType.TECHNAS_CHAT_GROUPS`, `GROUPS_EVENT` of `technas/functions`), which needs
  `Channel.TECHNAS_CHAT` in `channels` and a handler of messages.
- In a group the bot receives only what is written to it, and `message.group` says where and how: a `GroupChat`
  (`.id`, `tcg-` then a UUID; `.name`; `.size`, the people in the group, the bot aside; `.addressed`), `null` in a
  private conversation. `Addressed.MENTION` (the message names the bot), `Addressed.REPLY` (an answer to one of its
  messages), `Addressed.CHOICE` (a tap on one of its buttons).
- `message.sender` and `message.name` are the person who wrote. The answer goes to the group, quoting their message;
  `ctx.state` is the state of the group, the profile and the limits those of the person who wrote.
- Try it without deploying: `await bot.testMessage("@dodokpo défi", { channel: Channel.TECHNAS_CHAT,
  group: new GroupChat({ name: "Classe B1", size: 12 }) })`. A bot without `bot.groupChats()`, another channel or a
  bare object in place of the `GroupChat` is refused with a sentence that says what to write.
- On Technas Chat only: no other channel offers groups to bots. Not open on every Technas yet: where it is not, a bot
  that declares it is refused at deploy. The same as technas-python 0.91.0.

## 0.72.0

- A hosted bot shows an image in the video of a call, without a server and without a stream. `bot.callShow()` once,
  then `new Say("…").show(url)` on any answer of a call but `bot.onCallEnd`: Technas fetches the image and shows it in
  place of the face of the assistant. The image STAYS until another `.show(url)` replaces it, `.show(null)` takes it
  away (the face comes back) or the call ends.
- `.show(url, { seconds: 20 })`: the image goes away by itself after 20 seconds, a whole number from
  `LIMITS.showSecondsMin` (1) to `LIMITS.showSecondsMax` (600). A new `.show` before that cancels the count. There is
  no pile: to bring an image back, show it again.
- `Say.show(url)` alone shows the image and says nothing (the same as `Say.silence().show(url)`). It is also accepted
  where `Say.silence()` is not: after an image of the camera, a change of camera or of microphone, an interruption, and
  for a reminder played in the call.
- Each event of a call says `canShow`: `call.canShow`, `turn.canShow`, `entry.canShow`, and on `CallVideo`,
  `CallCamera`, `CallMicrophone`, `CallInterrupted`, `Due` and `CallbackResult`. `true` in a video call on Technas
  Chat; `false` in an audio call, on WhatsApp and on a phone number, where `.show(…)` is ignored without an error and
  the log of the bot says so. An older Technas says nothing: `false`.
- `url`: a public `https://` address, a domain name (JPEG, PNG, WebP or GIF, 10 MB at most, `LIMITS.showUrlLength`
  characters). The link `ctx.media.put` returns works. No redirect is followed; an address Technas cannot read shows
  nothing and the call goes on. The address is never written in a log, and `technas run` prints it without its query.
- The manifest lists `call.show` (never received as an event, as `call.stream`); the answer carries
  `montrer: { url, secondes }` or `montrer: false`. `.show(…)` without `bot.callShow()` throws a `ReplyError` that says
  what to write; `bot.callShow()` without a call handler is refused, on the machine and by `technas check` in a
  manifest written by hand. `EventType.CALL_SHOW`, `SHOW_EVENT`, `Show`.
- Try it: `(await bot.testCallSpeech("…", { canShow: true })).say.shown` is the `Show` (`url`, `seconds`), `false` after
  `.show(null)`, `null` when nothing changes; `canShow` on every `bot.testCall…`, on `bot.testDue` and
  `bot.testCallback`; `callSpeechEvent("…", { canShow: true })` and the other call events;
  `technas run . --call-speech "…" --can-show`, `technas invoke NAME --call-speech "…" --can-show`, and `can_show` in
  the MCP tools.
- A bot whose server also sends images (`bot.callStream({ sendVideo: true })`): the images of the server come first
  while they arrive.
- Not open on every Technas yet: where it is not, a bot that declares `call.show` is refused at deploy.
  technas-python 0.90.0 has `bot.call_show()`, `Say.show(url, seconds=…)` and `can_show` too.

## 0.71.0

- `bot.onCallInterrupted((interrupted, ctx) => …)`: your code is told each time the caller cuts the assistant off, by
  speaking over it or with a key: its voice, a sentence of the bot, or the sound your server sends on the live stream.
  It receives a `CallInterrupted` (`interrupted.at`, `.id`, `.turn`, `.elapsed`) and returns nothing, a `Say` or
  `new Say("…").hangup()`, as `bot.onCallMicrophone` does. It is not a turn of the conversation, and it never comes
  during the announcement. The manifest lists `call.interrupted` and nothing else: it needs neither the live stream
  nor the camera, only `onCallSpeech` or `calls: Calls.AI`.
- Try it: `await bot.testCallInterrupted({ at: 12.5 })`, `callInterruptedEvent({ at: 12.5 })`,
  `technas run . --call-interrupted [--interrupted-at 12.5]`, `technas invoke NAME --call-interrupted`, and
  `call_interrupted` / `interrupted_at` in the MCP tools. `EventType.CALL_INTERRUPTED` is `"call.interrupted"`.
- The live stream of a call says the same moment: `Interrupted` (`import { Interrupted } from "technas/stream"`), a
  frame of type 6 (`FrameType.INTERRUPTED`) with no payload: `frame.type === "interrupted"`, `frame.atMs`. It is a
  moment, not a state: one frame each time, never said again to a reader that connects later. It comes whether the
  stream carries the sound of the caller or not. When it comes, Technas has already dropped the sound your server sent
  that was not played yet: stop sending the rest of that sentence. `decode` and `encode` read and write it.
- `bot.callStream({ sendAudio: true, interruptible: false })`: the caller speaking no longer drops the sound your
  server sent, which keeps playing. The `Interrupted` frame still comes, and `stream.flush()` still drops the sound
  when your server decides. `interruptible` is true when you leave it out, and the manifest is then exactly the one
  of 0.70.2; `interruptible: false` without `sendAudio: true` is refused on your machine.
- `await replay({ interruptedAt: 2 })`: the caller cuts the assistant off at 2 s, with or without sound;
  `interruptedAt: [1, 2.5]` plays several moments, sorted, one frame for each.
- A reader of 0.70.2 or before skips a frame of type 6 and goes on: nothing breaks, it only is not told of the cut.
- Not open on every Technas yet: where it is not, no `call.interrupted` comes and no frame of type 6 is sent.
  technas-python 0.89.0 has `@bot.on_call_interrupted`, `bot.test_call_interrupted`, `interruptible=False` and the
  `Interrupted` frame too.

## 0.70.2

- What to do about `unavailable` is said rightly: hosting is stopped for the moment, or the message names something
  that still opens account by account (the web, calls, handoffs), and then you ask Technas.

## 0.70.1

- Hosted bots are open to every account: nothing to ask Technas before `technas deploy`. The help, the guide,
  the README and `AGENTS.md` no longer speak of a pilot that opens on request. `unavailable` now means that
  hosting is stopped for the moment at Technas (or, with `status` 0, that Technas could not be reached).
  The web (`technas/web`) still opens account by account.

## 0.70.0

- `bot.onCallMicrophone((microphone, ctx) => …)`: your code is told when the caller mutes the microphone, or opens it
  again, during a call. It receives a `CallMicrophone` (`microphone.on`: `false` muted, `true` open again;
  `microphone.at`, `.id`, `.turn`, `.elapsed`) and returns nothing, a `Say` or `new Say("…").hangup()`, as
  `bot.onCallCamera` does. Unlike the camera, it comes in an audio call as in a video call and needs nothing of the
  camera: the manifest lists `call.microphone` and nothing else. It needs `onCallSpeech` or `calls: Calls.AI`.
- Try it: `await bot.testCallMicrophone(false, { at: 12.5 })`, `callMicrophoneEvent(false)`,
  `technas run . --call-microphone off [--microphone-at 12.5]`, `technas invoke NAME --call-microphone off`, and
  `call_microphone` / `microphone_at` in the MCP tools. `EventType.CALL_MICROPHONE` is `"call.microphone"`.
- The live stream of a call says the microphone too: `Microphone` (`import { Microphone } from "technas/stream"`), a
  frame of type 5 (`FrameType.MICROPHONE`) with one byte, 1 open or 0 muted, exactly as `Camera`:
  `frame.type === "microphone"`, `frame.on`, `frame.atMs`. Technas says the current state to each reader that connects,
  then sends one frame for each change. While the microphone is muted Technas sends no sound at all: no audio frame
  arrives until a microphone frame with `on` true. That silence is the caller's, not a stream that broke. `decode` and
  `encode` read and write it; a frame of microphone that is not one byte 0 or 1 is refused (`invalid_frame`).
- `await replay({ microphoneOff: [2, 3] })`: the caller mutes the microphone at 2 s and opens it again at 3 s, and no
  sound is sent in between, as at Technas. It goes with `audio`.
- A reader of 0.69.0 or before skips a frame of type 5 and goes on: nothing breaks, it only cannot tell a muted
  microphone from a silence.
- Not open on every Technas yet: where it is not, no `call.microphone` comes and no frame of type 5 is sent.
  technas-python 0.88.0 has `@bot.on_call_microphone`, `bot.test_call_microphone` and the `Microphone` frame too.

## 0.69.0

- Your server may now SEND into a call, on the stream it already reads.
  `bot.callStream({ ..., sendAudio: false, sendVideo: false })`: with `sendAudio: true` the sound your server sends
  is played as the voice of the assistant; with `sendVideo: true` its images are shown as the video of the
  assistant, in a video call on Technas Chat only. The manifest carries `flux.entrant: { audio, video }` only when
  one of the two is true: nothing changes for a bot that only listens.
- `audio` is still `true` when you leave it out, with `sendAudio` too: the bot then listens and the caller hears
  the announcement. A bot whose server only talks writes `audio: false` in full,
  `bot.callStream({ audio: false, sendAudio: true })`: nothing is listened to, nothing is announced, and
  `call.stream` is `null` on a call where nothing is granted. `bot.callStream({ audio: false })` alone is refused,
  as before.
- `call.stream.send` (`.audio`, `.video`) says what Technas grants for each call; both are `false` when the event
  says nothing. `stream.format.send` (`.audio`, `.video`, `null` for what is not taken) says it again on the
  connection: the format object has this new key, always.
- On the connection: `await stream.sendAudio(pcm)`, `await stream.sendVideo(jpeg)`, `await stream.flush()`.
  `sendAudio` takes 16-bit PCM, mono, 16,000 Hz, 640 bytes (20 ms) at least and an even number of bytes; a longer
  buffer is cut in frames of 20 ms (the last one carries what is left) and sent at the pace of a call, one second
  ahead at most (`SEND_AUDIO_AHEAD`), because Technas drops without a word what comes faster than 1.5 times the
  pace of a call with 3 seconds ahead. `sendVideo` takes one JPEG (it starts with `FF D8`) of 300,000 bytes at
  most. `flush` (a frame of type 4, `Flush`, `FrameType.FLUSH`) drops the sound not played yet and stops a
  `sendAudio` in progress.
- Refused on your server before anything is sent, with a `StreamError`: `not_granted` (a new code: the stream does
  not take it for this call), `invalid_frame` (half a sample, less than 20 ms, not a JPEG, an image too big),
  `closed`, `invalid_request` (the stream is not open yet).
- What you cannot count on when you send: the very first frames can be lost (nothing is kept before the voice of
  the call is there, nor while a new connection replaces yours); sound sent right before a `flush` may never be
  played; sound sent while the assistant says something else waits for the end of its sentence, 3 seconds at
  most; the sound stops when the caller cuts in.
- Try it without a call: `replay({ sendAudio: true, sendVideo: true })` takes what a reader sends with the bounds
  of Technas and counts it (`played.receivedAudioFrames`, `played.receivedAudioSeconds`, `played.receivedImages`,
  `played.receivedFlushes`, `played.receivedIgnored`, `played.receivedDropped`); a message past the bound closes
  the connection with 1009 (1 KB for a text and for a stream that takes nothing, 5 + 3,200 bytes with the sound,
  5 + 300,000 with the images). `replay({ audio: false, sendAudio: true })` is a stream your server only talks on,
  open for its `seconds`. `technas run . --call-stream` does the same for a bot that declares it, and prints what
  it received; `technas check` says what your server may send.
- Not in this version: the addresses a stream may be read from. Technas does not take them yet.
- Sending is not open on every Technas yet: where it is not, `call.stream.send` is `false` and `false`, and
  `sendAudio` throws `not_granted`. technas-python 0.87.0 has `send_audio`, `send_video` and `flush` too; its new
  error code `certificates` (a Python without a certificate store) has no equivalent here, Node carries its own
  certificates.

## 0.68.0

- `Bubbles.PER_TEXT`: one WhatsApp bubble per text of a reply, in the order written, then the links, files and
  question. `Reply.text("Bravo !").text("Question 2 ?").withBubbles(Bubbles.PER_TEXT)` makes two bubbles instead
  of one. Accepted wherever `Bubbles.SEPARATE` and `Bubbles.JOINED` are: the bot
  (`new Bot(name, { bubbles: Bubbles.PER_TEXT })`), one run (`ctx.bubbles = Bubbles.PER_TEXT`) and one reply
  (`reply.withBubbles(Bubbles.PER_TEXT)`), with the same priority (the reply, then the run, then the bot).
  Each bubble is billed by Meta and counted in the envelope of your account: nothing changes unless you ask.
- `bubblesSent(wire)` and `result.bubblesSent` count them: with `Bubbles.PER_TEXT`, the number of texts plus the
  number of links, files, cards and questions. A hand-off stays one bubble. The other values count as before.
- The documentation said that each `.text(…)` of a reply was a separate WhatsApp message. It never was: without
  `Bubbles.PER_TEXT`, the texts of a reply reach the person in ONE message, a blank line between them. The README,
  `AGENTS.md`, `llms.txt`, `technas guide`, the types and the model of `technas init --more` now say so; the model
  asks for `Bubbles.PER_TEXT` where it means two messages.
- A value that is not a `Bubbles` constant is refused with a sentence that names the three.

## 0.67.0

- `technas login <code>`: connect your machine with one line copied from the Console (Developers › Keys). The
  page shows `technas login 4821-7391-0264`; its code changes every 30 seconds, works once, and is never your
  secret. The command exchanges it for a NEW key, named after the machine (`--device NAME` to choose the name),
  kept in `~/.technas/credentials.json`, readable by you alone (mode 600, folder at 700). You see that key in
  the Console, with the name of the machine. The Python command reads the same file: one login serves both.
- Every command (`deploy`, `logs`, `secrets`, `settings`, `invoke`, `phone`…) reads the secret in this order:
  `TECHNAS_SECRET` (a CI, a server: it always wins), then the key of `technas login`. So does every client
  (`createTechnas()`, `createTechnasFunctions()`…) after the `secret` given in your code, on Node 20.16 and
  later; on an older Node, pass it: `createTechnas({ secret: Session.current()?.secret })`.
  `export TECHNAS_SECRET=…` still works as before.
- `technas logout` revokes the key of this machine at Technas and forgets it. When a hosted bot may run with it
  (a bot with `{ sdk: true }` keeps `TECHNAS_SECRET`), the key is only forgotten here and the command names the
  bots; `--revoke` revokes it anyway, `--keep-key` never calls Technas.
- From your code, Node only: `technas/login` gives `Session` (`Session.open(code)`, `Session.current()`,
  `Session.close()`, `session.app`, `session.testMode`, `session.device`), `resolveSecret()`, `secretSource()`
  (a `SecretSource`), and `LoginError` (`invalid_code`, `rate_limited`, `unreachable`, `key_unrestricted`).
- Neither the code nor the key is printed, logged or put in an address: the code travels in the body of one
  POST, and what is not twelve digits never leaves the machine (a secret pasted by mistake is not echoed).
  A session never shows its secret when it is printed or turned into JSON.
- `TECHNAS_CONFIG_DIR` moves `~/.technas` elsewhere (a container, a test). `npm test` never reads the login of
  the machine it runs on.
- `technas guide`, `technas --help` and the `invalid_secret` error now teach `technas login` first; the
  variable stays described for a CI.

## 0.66.0

- `bot.callStream({ audio: true, video: false, fps: 5, announce })`: the live stream of each call, read by YOUR server
  while the call is on. The sound of the caller (16-bit PCM, mono, 16,000 Hz, 20 ms a frame) and, in a video call on
  Technas Chat whose caller agreed that the bot sees the camera, the images (JPEG, `fps` a second, 1 to 15). At least one
  of `audio` and `video`. The manifest lists `call.stream` (`EventType.CALL_STREAM`) and carries
  `flux: { audio, video, images_par_s, annonce? }`.
- The caller is always told: when the sound is streamed, the first words of the call say that the call is listened to.
  Technas says them itself. `announce` only changes the words (10 to 300 characters): an empty one is refused,
  the announcement is mandatory.
- `bot.onCallStart` receives `call.stream` (a `CallStream`: `url`, `secret`, `audio`, `video`, `fps`; `null` for a bot
  without `bot.callStream`). The bot gives `url` and `secret` to its server. The secret is never shown: `console.log`,
  `String`, `JSON.stringify` and `ctx.log` write `***`, and `technas run` hides it.
- `technas/stream`, for your server, with no dependency (Node 18.19 and later): `for await (const frame of connect(url,
  secret))` yields `Audio` (`frame.pcm`), `Video` (`frame.jpeg`) and `Camera` (`frame.on`) frames, each with `frame.type`
  and `frame.atMs`, until the call ends; `stream.format` is the first message of the stream. The secret goes in
  `Authorization: Bearer`, never in the address (an address that holds it is refused, as is one that is not `wss://`); a
  redirection is never followed. `StreamRefused`: unknown or finished stream, wrong secret. `decode(bytes)` and
  `encode(frame)` read and write one frame with no network.
- On a real call: `call.stream` can be `null` even for a bot that declares a stream; the sound starts after the
  announcement (its first instant is above 0); a `Camera` frame says the current state, said again to each new reader;
  one reader at a time, the replaced one is closed with 4000; a close 1000 with no end frame is the end of the call too;
  nothing is kept for a reader that connects late.
- Try it without a call: `technas run . --call-stream [--stream-audio hello.wav] [--stream-video face.jpg]
  [--stream-seconds 10] [--stream-port 8788]` plays `onCallStart` with a stream served on this machine, in the very format
  of Technas; `replay(...)` of `technas/stream` does it in a test; `bot.testCallStart()` and `technas run . --call-start`
  offer an address that nothing serves; `callStartEvent({ stream })`; the MCP tool `technas_run` takes `call_stream`.
  `technas check` says that your server reads the stream.
- Not open on every Technas yet: where it is not, a bot that declares a stream is refused at deploy. Nothing changes for a
  bot without `bot.callStream`. The contract files are those of technas-python 0.84.0, which has `bot.call_stream` and
  `technas.stream` too.

## 0.65.0

- A line of a list can be described, and the bot names the button that opens its list:
  `Reply.choices("Pour aller vite :", new Choice("solde", "Mon solde", "Messages et date de fin"), …,
  { listButton: "Voir les raccourcis" })`. `new Choice(id, title, description)`: a grey line under the title,
  `LIMITS.listDescription` (72) characters at most. `listButton`: `LIMITS.listButton` (20) at most; without it the
  button says « Choisir » in the language of the bot. It goes in the same object as `freeText`.
- Only a list shows a description: as soon as one choice has one, the choices are sent as a list, even 3 or fewer.
  A list refused by the channel leaves as text, each line with its description. Without a description nor
  `listButton`, nothing changes.
- On the wire: `"description"` on an option, `"bouton"` on the action `choix`. `technas dev` shows both.

## 0.64.0

- `bot.onCallVideo({ every: 5 }, (image, ctx) => …)`: during a VIDEO call, the bot receives an image of the camera of the
  caller at a regular interval. `image.data` (the bytes of a JPEG, a `Uint8Array`), `image.width`, `image.height` and
  `image.at` (seconds since the call started). `every`: seconds between two images, from 1 to 60 (5 when you set nothing, or
  with `bot.onCallVideo(handler)`); a value outside is refused when the bot is declared. The manifest lists `call.video`,
  and carries `camera: { intervalle_s: n }` only when `every` is set.
- It comes in a video call only, on a channel that carries the camera (Technas Chat today), when the person agreed before
  the call that the bot sees their camera. One image at a time: the next one is skipped while the handler has not returned.
- `bot.onCallCamera((camera, ctx) => …)`: the bot is told when the caller turns the camera off, or back on. `camera.on`
  (`false`: turned off; `true`: back on) and `camera.at`. It is not a turn of the conversation. The manifest lists
  `call.camera` (`EventType.CALL_CAMERA`): Technas sends the event only to a bot that declares it.
- The two handlers return nothing (the usual case), a `Say` or a string (the voice says it), or `new Say("…").hangup()`. A
  hand-off, a menu, a live talk, a file, a silence or a written message is refused there. They need `bot.onCallSpeech`, or
  `calls: Calls.AI`; `onCallCamera` does not need `onCallVideo`.
- The image is personal data: `console.log(image)`, `String(image)` and `JSON.stringify(image)` never show it, and
  `technas run` prints its size and its time, never the image.
- Try it: `await bot.testCallVideo(jpeg, { at: 12.5 })` and `await bot.testCallCamera(false, { at: 12.5 })` return a
  `Watched`; `technas run . --call-video face.jpg --video-at 12.5`, `technas run . --call-camera off --camera-at 12.5` (and
  `technas invoke`); `callVideoEvent(jpeg)`, `callCameraEvent(false)`; the MCP tools take `call_video` and `call_camera`.
  `technas check` says how often the code sees the camera.
- Nothing changes for a bot without these handlers. technas-python has `@bot.on_call_video` (0.78.0) and
  `@bot.on_call_camera` (0.82.0).
## 0.63.0

- `ctx.history` (`technas/db`: `History`, `Entry`, `Author`, `NoConversation`): the conversation of one person with the
  bot, kept by Technas. `await ctx.history.add(Entry.user(message.text), Entry.assistant(answer))`,
  `await ctx.history.read({ limit: 20 })` (the oldest first), `.last(Author.ASSISTANT)`, `.isEmpty()`, `.replace([...])`,
  `.clear()`. For a bot that talks to its own model, or that needs what was said before. Another bot cannot read it; a
  bot cannot read another person's.
- A sliding window: the 50 last entries (`keep`: 200 at most), 7 days after the last write (`ttl` seconds: 30 days at
  most); 16,000 characters an entry, 50 entries a call. Past a bound the call is refused, nothing is cut. A turn nobody
  wrote has no history (`NoConversation`).
- `await ctx.db.cache.acquire(key, { ttl })` gives a `Lock` only its owner releases (`lock.acquired`, `lock.release()`,
  `lock.keep()`), and `ctx.db.cache.withLock(key, work, { ttl, busy })` runs `work` under it: a turn that ran past `ttl`
  no longer frees the lock another turn took. `lock` and `unlock` by name are unchanged.
- `ctx.db.cache.incr(key, 1, { ttl, renew: true })`: the life of the counter starts again at each call.
  `ctx.db.cache.scoped(prefix)`: the same cache, every key under a prefix.
- Try it: `bot.testDb.historyOf("22890000000")`; `technas run` and `technas chat` keep the history in `.technas/db.json`.
- A bot deployed before 0.63.0 is deployed again to use `ctx.history`. technas-python 0.81.0 does the same.

## 0.62.0

- Phone calls are a channel: a bot picks up on a real phone number, and the call reaches the same `bot.onCallStart`,
  `bot.onCallSpeech`, `bot.onCallKeys` and `bot.onCallEnd`. `Channel.PHONE` is new, and `channel` is new on `CallStart`,
  `CallTurn`, `CallKeys` and `CallEnd`: `Channel.PHONE`, `Channel.TECHNAS_CHAT`, or `Channel.WHATSAPP` (also when an older
  Technas does not say it).
- Nothing to declare: `new Bot(name, { channels: [Channel.PHONE] })` is refused, and says why. During a phone call nothing
  can be written to the person; `call.sender` is the number in digits, or `tel-anonyme-…` when it is hidden.
- `t.phone.numbers.list()` (`technas/phone`: `createTechnasPhone`, `NumberMode.SHARED`, `NumberMode.OWN`, `PhoneError`)
  reads the numbers of the account, and `technas phone` prints them. Technas gives a number to an account for now: there
  is no call to ask for one.
- Try it: `bot.testCallStart({ channel: Channel.PHONE })` (and `testCallSpeech`, `testCallKeys`, `testCallEnd`),
  `callStartEvent({ channel: Channel.PHONE })`. The four `call…Event` now write `channel` (`whatsapp` by default).
- Nothing changes for WhatsApp calls. technas-python 0.80.0 does the same.

## 0.61.1

- `technas handback tc-…` (and `instagram-…`, `messenger-…`, `telegram-…`) names the person by their id: the command answered
  `+tc-…`. A phone number is still shown with its `+`.

## 0.61.0

- Technas Chat is a channel: `Channel.TECHNAS_CHAT` in `new Bot(name, { channels: [...] })`, the event `EventType.TECHNAS_CHAT_MESSAGE`
  (`technas_chat.message`). The same `bot.onMessage`, `bot.onMedia`, `bot.onChoice` and `Reply` answer there.
- A person of Technas Chat is their account: `message.sender` is `tc-` then a UUID, never a phone number, and `message.country`
  is `null`. `technas handback`, `technas profile` and the calls that take a number take this id.
- `SHEETS.technas_chat` (`technas/channels`), the sheet Technas sends with: 4,000 characters a text, 10 buttons, a list of 30,
  a caption of 1,000, no 24-hour window, no status, no calls. `result.fallbacks` says what a reply loses there.
- Try it: `bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT })`, `technas run . --message menu --channel technas_chat`,
  `messageEvent("menu", { channel: Channel.TECHNAS_CHAT })`.
- Nothing changes for the other channels. technas-python 0.78.0 does the same.

## 0.60.0

- `Model.CLAUDE_HAIKU_5_5` (the fewest credits) and `Model.CLAUDE_SONNET_5_6`: one exact model by its name, like the others. They think
  before they answer: Technas adds room for it, up to 1,536 tokens on top of `maxTokens`, charged only when used. They ignore `temperature`.
- The other models and their prices do not change. technas-python 0.77.0 does the same.

## 0.59.0

- A constant for every closed list of the SDK, with the same name in technas-python 0.76.0. New ones: `ResponseFormat`, `Role`, `FinishReason`,
  `AudioFormat`, `ErrorCode` (`technas`); `CallEndReason`, `UnknownReason`, `Speaker`, `DecisionKind`, `CardModel`, `CardStyle`, `CardFormat`,
  `CardFamily` (`technas/bot`); `EventType`, `FunctionOutcome`, `Runtime`, `SettingType`, `MessageCategory`, `StarSaleStatus`, `StarSaleHolder`,
  `ListingSource`, `AlertSource` (`technas/functions`); `PaymentStatus` (`technas/pay`); `ActionType` (`technas/whatsapp`); `Direction` (`technas/db`).
- The constants written `Channel.WhatsApp` until now are also `Channel.WHATSAPP`, as in Python: `Language.FR`, `Timezone.AFRICA_LOME`,
  `Status.NOT_FOUND`, `KeysEnd.MAX`… The former names keep working, and `Object.keys` still lists each constant once.
- Complete lists: every `Language` of Python (ISO 639-1, and the countries), the fixed offsets by name (`Timezone.UTC_PLUS_1`), and the five
  `Limit` that were missing (`ACCOUNT_MESSAGES_PER_DAY`…).
- Nothing breaks: a constant is its text, the strings of today are still accepted, and a value this version does not know stays a text.
- Fixed: `identity.start` and `ctx.identity.start` take `Country.TG`, not only "TG". In a test, `message.country` is a text whatever you gave.
- The guide, the examples and `technas init` write the constants.

## 0.58.0

- One exact AI model by its name: `Model.CLAUDE_HAIKU_4_5`, `Model.CLAUDE_SONNET_4_6`, `Model.CLAUDE_OPUS_4_7`. It goes through Technas like the
  others, without a provider's key. This model answers, or TechnasError `model_unavailable` (nothing is charged): never another one in its place.
- `new Bot(name, { sdk: true, model: Model.CLAUDE_SONNET_4_6 })`: the model of every `ctx.technas.llm.chat` and `stream` of the bot; `model` on one call
  wins. Give a `Setting` instead of a name to change it from the Console, without deploying. `ctx.model` reads it. Outside a bot:
  `createTechnas({ model })`. technas-python 0.75.0 does the same.
- `Model.FAST` (still the default), `Model.BALANCED` and `Model.EXPERT` do not change, nor do their prices.

## 0.57.0

- `say.live(instructions, { maxSeconds: 120, goodbye: "…" })`: the longest a live part of a call lasts. The voice counts from the start of the live
  part (15 to 3600 seconds), says `goodbye` if you give one, then hangs up by itself, without asking your code. Another `.live(...)` or `.endLive()`
  cancels the count. technas-python 0.74.0 does the same.
- `say.hangup()` returned from `bot.onDue` ends a live part that already used all its tool calls (corrected by Technas, no redeploy).

## 0.56.0

- Account linking, the new rules of Technas, played the same by `bot.testLinking()`: every channel of the account hears that another one joined; a
  channel linked less than 24 hours ago can only remove itself (`LinkAnswer.TooRecent`); « it wasn't me » also removes what came in through
  the channel it cancels, and gives its account back to who had left (`notMe({ on, joined })` picks which one).
- A new code also ends the question asked with the previous one; a right code no longer gives the tries back; ordinary messages that look
  like a code no longer use them; a code reads inside a short sentence.
- After 90 days without a word from a channel, its link sleeps: a new code brings it back.
- Nothing to change in a bot: `ctx.account` reads and asks as before.

## 0.55.0

- `technas init my_menu --menu`: a menu to start from, with a sub-menu, a number kept in `ctx.db` and its tests. technas-python 0.72.0 writes the same one.
  Alone in a terminal, `technas init` offers it as the third model.

## 0.54.0

- `new Menu(…, { sayLabels: true })` and `new CallSettings({ spoken: true, sayLabels: true })`: the menu of a call invites the caller to SAY the name of
  a choice (« Dites « le bilan », ou faites le 2. »). On the phone "un" is often misheard, a name rarely is. Off by default; the keys and the
  numbers are accepted as before. `new MenuPhrases({ sayOption: … })` writes the invitation your way; ready in French, English, German and Spanish.
- `words` of a choice: « les deux » for the choice 3 no longer collides with the number 2 (corrected by Technas, no redeploy).
- `ctx.db` works in `technas run` and `technas chat`: a database of this machine, kept in `.technas/` from one run to the next
  (`rm .technas/db.*` starts over). Before, a bot that used it crashed there. technas-python shares the same files.
- A `MenuTree` whose `options` function returns nothing now says what to return.

## 0.53.0

- Account linking, all of it. `ctx.account.manage()` opens the screen of Technas in one line: the linked channels, link another, unlink each.
- `ctx.account.unlink(Channel.Telegram)` removes ANOTHER channel (a lost phone) and `ctx.account.unlinkAll()` all the others. Technas asks to confirm, tells the
  channel that left when it still may write there, and the channel where the person writes keeps the account. `unlink()` is unchanged.
- `bot.onAccountChange` hears each conversation that joined or left an account (linked, unlinked, cancelled by « it wasn't me »): update
  your database there. Nothing is sent. `bot.testAccountChange(…)` plays one.
- `testLinking` plays it all: `linkAnother`, `unlink`, `unlinkAll`, `step.changes`, `step.channels`. The same 40 cases as technas-python 0.70.0, every direction between
  WhatsApp, Instagram, Messenger and Telegram included.
- `confirm`, `refuse` and `notMe` of `testLinking()` are now asynchronous (they may run your handler): write `await play.confirm(…)`.

## 0.52.0

- Take a payment in a bot, the same way on every channel (`technas/sales`). `bot.sell([new Product(…)])` says what is sold and whether it is digital;
  `ctx.sales.request("exam")` gives the payment allowed where the person writes, or a reason: digital in Telegram Stars on Telegram, refused on
  WhatsApp, Instagram and Messenger; an object or an appointment with Technas Pay everywhere. Technas checks again.
- `bot.onPaid` runs once per payment in Stars, `bot.onRefunded` when it is given back. `bot.testPaid` and `bot.testRefunded` play them without money.
- Credits: `new Pack(100, { cfa: 500, stars: 77 })` sells the pack on Telegram, credited once, taken back once.
- `t.functions.sales`: `get`, `open`, `close`, `history`, `receipt`, `refund`. Off until Technas opens Stars for your account and you
  call `open`. Stars are never counted as euros. The same cases as technas-python 0.69.0.

## 0.51.0

- One person, one account on every channel. `bot.linkAccounts()`, then `ctx.account.proposeLink()` in an answer: Technas
  sends a code, the person writes it to the same bot on another channel and confirms there; the first channel can cancel for
  24 hours. `ctx.account.linked`, `ctx.account.id` (the same everywhere, a key for your database), `ctx.account.channels`,
  `ctx.account.unlink()`. Your code never sees the link code, nor the number or the id of the other channel.
- Technas opens it bot by bot: until then `ctx.account.available` is false and `proposeLink()` answers false.
- Nothing is merged: `ctx.profile`, `ctx.state` and the credits stay those of each channel.
- `await bot.testLinking()` plays the whole journey on your machine, refusals included (`technas/linking`), and
  `testMessage(…, { account })` plays one turn. The same cases as technas-python 0.68.0.

## 0.50.0

- Nothing is sold on Telegram, which only allows its own Stars for digital goods and closes a bot that takes another
  payment. `bot.testMessage("…", { channel: Channel.Telegram })` and `testMedia` refuse a reply with a payment link (Technas
  Pay, Stripe, SasPay, PayPal.me) and say why. In production Technas hides the link, and `technas logs` says it.
- `ctx.credits` on Telegram: `packs()` is empty, so `packsReply()` and the answer « not enough credits » offer nothing to
  buy, and `checkout` rejects with `CreditsError` before any payment is created. Nothing changes on the other channels.
  The same behaviour as technas-python 0.67.0.

## 0.49.0

- Tests before production. `technas deploy --track internal` gives a version to you and your team, `--track external` to
  the people you invite with a link, and production does not move. `technas promote my_bot --from internal` moves the
  same version up, one step at a time. `technas tracks my_bot` shows each version, its testers, the link to share and
  what the testers wrote; `--add NUMBER` adds a tester. Technas opens it bot by bot: until then, `tracks_closed`.
- `ctx.track === Track.INTERNAL`: the code knows which version a person is on. `bot.testMessage("…", { track: Track.INTERNAL })`
  for your tests.
- A live Technas key is never given to the code of a test: set the secret `TECHNAS_SECRET_TEST` for `ctx.technas` there.
- `t.functions.tracks`, `promote`, `addTesters`, `deploy(dir, { track })`, `invoke(name, event, { track })`, `tracks` on a
  function, and the `technas_tracks` and `technas_promote` tools. The same wire as technas-python 0.66.0.

## 0.48.0

- `technas deploy --note "Fixes the price on Mondays"`, `t.functions.deploy(dir, { note })` and `note` on the `technas_deploy` tool:
  what this version changes, 500 characters at most, for you and your team. `technas versions` and `versions[].note` show it, and
  so does the Console. A note that is too long is refused before anything is sent.
- The command also reads `--option=value`.

## 0.47.1

- Fix: a person who writes on Instagram, Messenger or Telegram no longer gets an invented country. Their id
  (`telegram-22890…`) was read as a phone number. `ctx.user.country` and `Country.fromPhone` are now `null` for them;
  `ctx.user.phone` holds the id, stable for this person, usable as a key.

## 0.47.0

- `Reply.sticker(url)`: send a sticker by its https address, a WebP file of 512 × 512, 100 KB at most, 500 KB when it moves.
  No caption: `Reply.text("Bravo !").sticker(url)`. It counts as a file (3 at most per reply) and leaves as an image on
  Instagram and Messenger (`result.fallbacks` says so). Opened account by account: elsewhere the person reads the fallback of
  the bot, and `technas logs` says why.
- The channel sheets have a `stickers` line, the same file as technas-python 0.65.0.

## 0.46.0

- `technas mcp`: the command for a coding agent, as an MCP server on standard input and output, no dependency added. Its
  configuration is `{ "command": "technas", "args": ["mcp"] }`. Twelve tools (`technas_guide`, `technas_init`, `technas_check`,
  `technas_run`, `technas_deploy`, `technas_list`, `technas_versions`, `technas_rollback`, `technas_logs`, `technas_invoke`,
  `technas_remove`, `technas_secrets_list`). No tool sets a secret: the agent gives the person the command to run.
- Personas: the person picks who talks. `bot.personas(new Persona("camille", "Camille", { tone: "Warm.", voice: Voice.CEDAR,
  pace: 0.8, warmth: Warmth.WARM }), new Persona("max", "Max"), { default: "camille" })`. Technas applies the persona of each
  person by itself. `bot.personaQuestion("…")` offers one button per persona, `ctx.choosePersona(message.choice)` keeps the pick
  in the profile, `ctx.persona` is the id, `bot.personaOf(ctx)` the `Persona`, `bot.personaMenu("…").say()` offers them
  on a call, one key each, and `bot.personaForKey(entry.keys)` reads the key. `manner` writes the way of speaking in your own words; `{ live: true }`: a pick made during a call counts at once.
- `bot.preload(new Preload("memory", { by: "student" }))`: Technas reads the documents of the caller while the call opens.
  `ctx.preloaded("memory")` is the list of `Document` in a call handler, or null: then read `ctx.db` as before.
- `ctx.limits.usage(Period.DAY)`: what the person used of a limit of messages, this message included. A `Usage` (`.used`,
  `.limit`, `.remaining`, `.resetsAt`), or null.
- `bot.testLimit("…")`, `bot.testCallLimit({ calls: 3 })` and `bot.testLimitNear(80)`: play a message or a call past a limit,
  or an alert, on your machine.
- `await t.llm.catalog()`: the models with their price in AI credits, as a list.
- `t.speech.synthesize({ text: [new SpokenPart("Tu as dit :", "fr"), new SpokenPart("I go to the market.", "en")] })`: one audio
  made of pieces in several languages, 40 at most. `await RecordedPart.fromFile("name.wav")` puts a recording between them
  (WAV, mono, 16 bits, 24 kHz, 6 seconds at most). A plain text takes `language`.
- `Voice.MARIN`, `Voice.CEDAR` and `Voice.CALL`, the voice of the calls. `Voice` is also exported by `technas/bot`.
- `t.functions.buyPack(…)` says that packs no longer exist (`gone`) and calls nothing: messages past the included ones are paid
  in credits, `setAutoTopUp` tops them up.
- `technas run . --tool-call NAME --arg KEY=VALUE` reads any JSON value: `--arg 'ref="42"'` is a text, `--arg montant=42` a number.
- Types: `envelope`, `countries`, `setCountries`, `setDailyCap`, `setAlerts`, `setAutoTopUp`, `messagePrice` and `messagePrices` of
  `technas/functions`, and the missing codes of `BotErrorCode`, were absent from the declarations.

## 0.45.0

- `technas/menus`: a menu with sub-menus, declared once, for writing and for calls. `bot.menu(new MenuTree("…",
  [new Option("Nos horaires", hours), new Option("Mes commandes", new MenuTree("…", […]))]), { calls: true })`: buttons
  or a list on every channel, keys on a call, the way back, the choice announced, a goodbye when nobody answers.
  `afterSilence: 4` makes an option the choice when nobody answers.
- `CallSettings`: every rule of the call can be changed or turned off. Saying the choice (`spoken`) is off by default.
- `technas menus record`: says each menu once in a voice, listens to the file again, and writes `menus.json`, read by
  `Recordings.load(…)`.
- `Menu`, `MenuChoice` and `MenuPhrases` in `technas/bot`: the menu of a call as an object, with `silence`, `default`,
  `goodbye` and `maxReadings`. `CallKeys` has `spoken` and `silent`.
- `t.speech.synthesize({ language })`.

## 0.44.0

- `Reply.card(model, { family, name, big, language, … })`: a share card, an image Technas draws once your code answered (a
  level, a streak, a result) and sends. `cardModels()` lists the 52 models: a style of `CARD_STYLES`, then `-vertical` or
  `-carre`. `detail`, `figures`, `on`, `caption`, `verifiable`, `uiLanguage`, `run`; the family `"resultat"` also takes
  `overline`, `footer` and `note`. `new Card(model, fields)` builds one to reuse, `reply.cards` lists them. It counts as a file
  (3 per reply). Never « certifié », « diplôme » nor « TOEIC ». Opened account by account.
- `ctx.preuves` (`Proofs`): a public page for a card of level or of result, with the explicit consent of the person.
  `ctx.preuves.publier(card, { consentement: true })` gives the address at once, `ctx.preuves.retirer(tokenOrAddress)` takes a
  page down, `ctx.preuves.mine` lists the person's. Null where Technas does not offer it: write `if (ctx.preuves)`.
  `ProofError` when the consent is not exactly `true`. In your tests: `bot.testMessage("oui", { proofs: true })`, then
  `result.wire.preuves`.
- `bot.keypad(new Keypad({ maxKeys: 1 }))`: in a call, the entry reaches `bot.onCallKeys` as soon as this many keys are typed,
  without waiting 3 seconds or `#`. `new Keypad({ maxKeys: 1, sound: KeySound.Soft })` chooses the short sound that confirms a
  key: `KeySound.Click` (the default), `Soft`, `Rising`, `None`. `bot.clavier(new Clavier({ touchesMax: 1, son }))` in French.
- `new Say("…").withoutSounds()`, returned by `bot.onCallStart`: this call has no opening jingle and no waiting music.
- `Say.silence()`: the voice says nothing this turn and the caller goes on. `Say.silence({ wait: 600 }).text("…")` waits for an
  answer written on WhatsApp, 1 to 900 seconds, in a call without the voice line.
- `new Say("…").withoutVoiceLine()`, returned by `bot.onCallStart`: the whole call runs without the voice model. Your sentences
  are read word for word, what the caller says is transcribed.
- `CallUsage`: what the voice of a call has used so far, in `turn.usage` (`bot.onCallSpeech`, `bot.onCallKeys`) and `call.usage`
  (`bot.onCallEnd`): `.tokens` by kind, `.total`, `.model`; null when Technas does not say it.
- A `Say` keeps every choice along a chain (`.text(…)`, `.play(…)`, `.hangup()`…).
- `technas run` accepts an answer with a report (`Reply.report`): it was refused on your machine only.

## 0.43.0

- `ctx.media` (`technas/files`): the files a bot makes itself (a synthesized audio, a drawn image), kept by Technas for 1
  to 7 days. `const link = await ctx.media.put(bytes, { contentType: FileType.MP3, ttlDays: 3 })` gives a `StoredFile`:
  the https address itself, which `Reply.audio(link)`, `Reply.image(link)` and `Say` take, with `.url`, `.expiresAt`,
  `.size`, `.contentType` and `.creditsCharged`. 5 MB at most; MP3, OGG, PNG or JPEG, checked on the content before the
  call. Errors: `FileTooLarge`, `UnsupportedFileType`, `FileQuotaExceeded`, `NoCreditsForFile`, `FilesUnavailable`,
  `FilesNotAvailable`. In your tests: `bot.testFiles` (`.stored`, `.dataOf(link)`, `.clear()`). `technas/files` travels
  in the archive next to `technas/bot`: deploy again a bot deployed before.
- `bot.credits` and `ctx.credits` (`technas/credits`): credits your bot sells to its users.
  `bot.credits(new Credits({ prices: { lesson: 5 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })], free: [Free.daily("lesson")] }))`,
  then `ctx.credits.charge("lesson")` before the activity: a free use if one is left, else the price; `charge.reply` when
  the balance is too low, `charge.refund()` once. `Free.once`, `Free.first(activity, uses)`, `Free.daily`,
  `Free.monthly` and `ctx.credits.freeLeft`. Packs through Technas Pay: `await ctx.credits.checkout(pack, { pay, customer })`,
  then `ctx.credits.settle(reference, status, amount, currency)`, which credits once, at the amount asked. The setting
  `credits_prix` changes the prices without deploying. The balance is kept in `ctx.profile` in the shape the Python SDK
  writes. Errors: `CreditsError`. The module travels in the archive when the bot imports it.

## 0.42.0

- Connect an Instagram account or a Facebook page to a bot with a link: `t.functions.channels.link(name, channel,
  { returnUrl })`, `t.functions.channels.list(name)`, `parseChannelReturn(url)` with `ChannelLinkResult`,
  `bot.onChannelConnected((connected, ctx) => …)`, `bot.testChannelConnected(channel)`, `technas channels connect|list`,
  `technas run . --channel-connected instagram`. Technas opens it account by account.
- `handBack`, `profiles` and their commands take the id of a person on another channel (`instagram-1784…`).

## 0.41.0

- One sheet per channel. `import { SHEETS } from "technas/channels"` is the file Technas reads when it sends: the size
  of a text, buttons, lists, captions, quotes, documents, for WhatsApp, Instagram, Messenger and Telegram.
  `result.fallbacks` is computed from it; its sentences for Instagram and Messenger do not change.
- `Channel.Telegram`: the private messages of a Telegram bot reach the same `bot.onMessage`, `bot.onMedia` and
  `bot.onChoice`. `bot.testMessage("menu", { channel: Channel.Telegram })` and `technas run . --message menu --channel
  telegram` play it here. There: bold and italic are kept, up to 10 choices are buttons under the message, a caption
  stays under the file up to 1,024 characters, no 24-hour window, no `bot.onStatus`, no calls.
- Telegram is not open yet on Technas: a deploy that declares it is refused until it is.

## 0.40.0

- Scheduled tasks: `bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AfricaLome }), { name:
  "morning" }, async (run, ctx) => { … })` runs a function on a schedule, with nobody behind it. Schedules:
  `Schedule.daily`, `Schedule.weekly(Weekday.Monday, { at })`, `Schedule.monthly(1, { at })`, `Schedule.hourly({ minute:
  30 })`, `Schedule.cron("0 8 * * 1-5", { timezone })`; `schedule.nextRuns({ count })`. The function receives a
  `ScheduledRun` (`.name`, `.scheduled`, `.late`, `.retry`, `.id`). Technas plays each run once, plays it again twice
  after a failure, and writes it in `technas logs`. 5 tasks per bot, 15 minutes apart at least; a mistake throws a
  `ScheduleError` when the schedule is built or declared.
- `ctx.send(number, reply)` in a scheduled task: it leaves only for a person whose 24 hours of WhatsApp are open with
  this account (50 people per run, one message each, never a hand-off). Gives back a `Send`.
- `bot.schedules`, `await bot.testSchedule("morning", { at, retry, late })` (a `ScheduleResult`: `.run`, `.sends`,
  `.logs`, `.wire`), `technas run . --schedule [NAME]`, `technas invoke <bot> --schedule NAME`, `scheduleEvent(name)`
  in `technas/functions`. `technas check` and `technas deploy` read `planifiees` and `schedule.run` as Technas does.
- The same wire as technas-python (`planifiees`, `schedule.run`, `envois`): on a par with its `@bot.on_schedule`.

## 0.39.0

- `t.social` reads TikTok too: `t.social.account("user-42", SocialProvider.TIKTOK)` has the same four gestures
  (`connect`, `status`, `profile`, `disconnect`). Any TikTok account works. A post is a video: `post.coverUrl` is its
  cover, `post.caption` its text; TikTok never gives the video file, and a cover expires within hours.
- Until TikTok has approved the connection, only the accounts that Technas has declared can connect.

## 0.38.0

- `ctx.db` (`technas/db`): the documents of a hosted bot, kept by Technas, with the objects and the wire of the Python
  package. `await ctx.db.collection("sessions").insert({ … }, { ttlDays: 7 })`, `find`, `first`, `get`, `count`,
  `update`, `delete`, `drop`, `ctx.db.collections()`, `ctx.db.forgetPerson()`; `new Where({ … })`, `Or`, `Gt`, `Gte`,
  `Lt`, `Lte`, `Ne`, `In`, `NotIn`, `Exists`, `Asc`, `Desc`, `Set`, `Unset`, `Inc`, `Push`, never operator strings.
  Also `ctx.db.cache` (key → value that expires, counters, locks), `ctx.db.sql` (`query`, `execute`,
  `transaction((tx) => …)`, `tables`) and `ctx.db.graph` (`mergeNode`, `mergeEdge`, `neighbors`, `shortestPath`…).
  A mistake is refused before any call (`QueryError`); `DocumentTooLarge`, `LimitReached`, `QuotaExceeded`,
  `DatabaseUnavailable`, `DatabaseNotAvailable` say what Technas answered.
- `bot.testDb`: a `MemoryDatabase` shared by every `bot.test…`, with the same rules and limits
  (`bot.testDb.clear()`, `bot.testDb.now`). Its SQL runs on the SQLite of Node (22.13 and later); on an older Node
  `bot.testDb.sql` throws `DatabaseNotAvailable` and says which Node it needs.
- `technas/bot` now imports one module, `technas/db`, which travels next to it in the archive of a deployed bot and
  imports nothing itself. Deploy a bot again to give it `ctx.db`.

## 0.37.0

- `t.social`: a person's own Instagram account, read with their agreement. `t.social.account("user-42")` has
  `connect({ returnUrl })` (the link where the person agrees), `status()`, `profile({ limit })` (name, bio, website and
  posts, as objects) and `disconnect()`. `SocialOutcome.of(url.searchParams)` reads how the person came back;
  `NotLinked` asks to connect again. Read only, and the access token never leaves Technas.
- Switch the service on in the Technas Console (app, API access) and declare your return URL there first.
  On a par with technas-python 0.57.0.

## 0.36.0

- Instagram and Messenger, with the same code. `new Bot("accueil", { channels: [Channel.WhatsApp, Channel.Instagram,
  Channel.Messenger] })`: the direct messages of an Instagram account and of a Facebook page reach the same
  `bot.onMessage`, `bot.onMedia` and `bot.onChoice`, and the same `Reply` answers them. Without `channels`: WhatsApp
  only, as before. Technas opens the two channels account by account. `bot.channels` says what the bot declares.
- What a channel does not have is replaced, never dropped: a list becomes quick replies, a caption a message of its
  own, `*bold*` plain text, a long text several messages (1,000 bytes on Instagram, 2,000 characters on Messenger),
  a document Instagram does not take its address. `result.fallbacks` lists what changes for one reply
  (`await bot.testMessage("menu", { channel: Channel.Instagram })`), and so does
  `technas run . --message menu --channel instagram`; `fallbacks(wire, channel)` of `technas/channels` for an answer
  you already hold.
- `message.sender` is an id there (`instagram-…`), never a phone number; `message.country` is `null`. No calls,
  no `bot.onStatus` (refused when the bot has no `Channel.WhatsApp`), no referral link, no `technas handback` nor
  `technas profile` for one person.
- `messageEvent("menu", { channel: "instagram" })`, `dueEvent(data, { channel: "messenger" })`, `MESSAGE_EVENTS`.
  On a par with technas-python 0.56.0 (`bot.channels` in the capability contract).

## 0.35.0

- What each paid call was for, on the movements of the AI credits in the Console (instead of "AI by the API"):
  `llm.chat({ …, label: "answer correction" })`, same for `llm.stream`. Sent in an `X-Technas-Label` header, never to
  the model. In a bot built with `{ sdk: true }`, every call of `ctx.technas` also says the bot, the person (name, else
  number, masked by Technas before it is written) and the message, so the Console groups the debits of one exchange.

## 0.34.0

- A report line can carry its topic: `new ReportQuestion(1, "Écoute", true, 41, { topic: "Logement" })`, in the
  reader's language, 40 characters at most. The report and the verification page show it in a « Thème » column. A
  topic, never the question. Without `topic`, nothing changes on the wire.

## 0.33.0

- The listing of a bot (`technas/listing`): what a bot store shows of it. `bot.listing(new Listing({ slug, name, icon,
  tagline: new Texts({...}), description: new Texts({...}), category, publisher: new Publisher(...), screenshots,
  prices: [new Price(...)], countries }))`, checked when built (`ListingError`, with `field`), the six languages
  required. `technas deploy` sends it (`fiche` in the manifest); `technas list` shows the `wa.me` link and the QR code
  of each bot that has one (`qrText`). `t.functions.listing.get|put|remove` writes it without deploying. A listing is
  born a draft; nothing in the SDK publishes it. The same wire and the same rules as the Python package (0.47.0),
  held equal by `test/listing_cases.json`. Without `bot.listing`, nothing changes on the wire.

## 0.32.0

- The test run joined to a report: `Reply.report(style, { ..., run: new TestRun({ mode, questions, totalSeconds,
  skills, readReceipts }) })` writes `deroule`, the same wire as the Python package (0.46.0). `TestMode`
  (`Written`, `Call`, `Listening`) and `new SkillScore(name, correct, asked)`, checked when built (`ReplyError`). The
  verification page shows the mode, the number of questions, the total time, the score per skill and whether
  WhatsApp read receipts were on (time counted from reading when they are, from sending otherwise). Never a question
  or an answer. Without `run`, nothing changes on the wire.

## 0.31.0

- `technas/identity` (`t.identity`): Technas Identity checks that a name matches an ID document.
  `await t.identity.start({ person, declaredName, returnUrl, country })` gives an `IdentityVerification` (`.url` to send
  to the person, not enumerable; `.expiresAt`); `await t.identity.status({ person })` an `IdentityStatus` (`.verified`,
  `.state` as an `IdentityState`, `.name` read on the document, `.since`, `.document`). A request refused before the
  network throws `IdentityError` (`invalid_request`); what Technas refuses throws `TechnasError`.
- `ctx.identity` in a hosted bot: `await ctx.identity.start(declaredName, { country, returnUrl })` and
  `await ctx.identity.status()` for the person of the turn (Technas knows who writes; the code cannot ask about someone
  else). Errors: `IdentityNotAvailable`, `NoCreditsForIdentity`, `IdentityUnavailable`, `IdentityError`. In tests,
  `bot.testIdentity` (`MemoryIdentity`: `.verify(name)`, `.review()`, `.reject()`, `.withdraw()`, `.started`, `.closed`).
- `Reply.report(style, { ... })`: a level report as a PDF drawn by Technas. Page 1 the result, then one line per
  question (`new ReportQuestion(number, skill, correct, seconds)`: never the question, options, answer or correction),
  then the signature, the identity line and a QR code (`verifiable`). Counts as a file. `CARD_STYLES`,
  `CARD_UI_LANGUAGES`, `reply.reports`.

## 0.30.0

- `technas/images` (`t.images`): generate images, paid in the same AI credits as `t.llm`.
  `await t.images.generate({ prompt, width, height, steps, seed })` gives an image (`url` that expires within minutes,
  `save(path)`, `download()`, `creditsCharged`); `t.images.providers()` says which providers your environment may use.
  Today the only one is `ImageProvider.FLUX` (FLUX.1 [schnell], on Technas' own graphics card), open by default; other
  providers will be added to the same list, off until the environment opens them in the Technas Console. Describe what
  you want to see: a negative instruction makes the thing appear, and FLUX renders text and hands poorly.
- `Limit.IMAGES_PER_DAY` and `Limit.IMAGES_CONCURRENT`, thrown as `LimitReached`.

## 0.29.0

- `Bubbles.Joined`: the texts of a reply go INSIDE the bubble of the buttons (or of the link) that follows, instead of a
  bubble of their own. Meta bills every bubble: `Reply.text("Bravo !").choices("Question 2 ?", { a: "A", b: "B" })` is two
  bubbles with `Bubbles.Separate` (the default, as before) and one with `Bubbles.Joined`, same words. For the bot
  (`new Bot(name, { bubbles: Bubbles.Joined })`), one run (`ctx.bubbles = …`, e.g. from a setting, to change it without
  redeploying) or one reply (`reply.withBubbles(…)`): the reply wins over the run, the run over the bot. An image, video or document
  without a caption takes the texts as its caption. Over 1,000 characters, or before an audio, a card or a captioned file,
  Technas sends separate bubbles and logs it.
- `result.wire` and `result.bubblesSent` on `bot.testMessage`, and `bubblesSent(wire)`: how many bubbles an answer makes,
  counted the way Technas sends it. The same as `Bubbles` in Python 0.40.0.

## 0.28.0

- `new Say("…").live(instructions, { tools })`: from this turn on, the voice leads the call ON ITS OWN, a real-time
  conversation without the wait of a code turn (an answer in about half a second, 5 to 12 seconds before). Return it
  from `bot.onCallSpeech` or `bot.onCallKeys`. `instructions` (4,000 characters at most) are added to the rules of
  Technas; `tools` names the tools of the bot the voice may call (all of them when left out). `new Say("…").endLive()`
  gives the call back to your code; the keypad always reaches `bot.onCallKeys`. When the account cannot pay for the
  voice, the request is ignored and `bot.onCallSpeech` is called as before. The same as `Say(…).live(…)` in Python 0.39.0.

## 0.27.1

- A limit of messages per person is now also a setting of the bot, as in the Python SDK: `messages_per_day`,
  `messages_per_month`, or `new PerUser({ messages: 50, setting: "my_name" })`. The owner changes it without deploying.
- `new PerUser({ messages: 500, per: Period.DAY, adjustable: false })`: a limit fixed in the code, without a setting.
  It takes none of the 20 settings of the bot.

## 0.27.0

The limits of calls, as for messages.

- `bot.limits(new PerUser({ calls | callMinutes, per }), new PerBot({ calls | callMinutes, per }), new MaxCallDuration({ minutes }), { callAlerts, callMessage })`
  writes `limites_d_appel` in the manifest. The values are checked against the caps Technas keeps (`LIMIT_CAPS`): per
  person 20 calls a day, 200 a month, 120 minutes a day, 1,200 a month; for the whole bot 2,000 calls a day, 30,000 a
  month, 6,000 minutes a day, 100,000 a month; one call from 1 to 30 minutes; up to five alerts from 1 to 99 percent.
- `new PerUser({ messages, per })` declares the limit of messages of each person (`limites`).
- `bot.onLimit((hit, ctx) => ...)` receives `limit.reached` for a message or a call: a `LimitHit` with `channel`,
  `scope`, `calls`, `callMinutes`, `messages`, `period`, `count`, `resetsAt`, `first`, `reprise` and `localResume()`.
- `bot.onLimitNear((near, ctx) => ...)` receives `limit.near`: a `LimitNear` with `limit`, `percent`, `used`,
  `remaining`, `resetsAt`, `channel`, `scope`. It needs `callAlerts`.
- `ctx.limits.grant(person, { calls | callMinutes | unlimitedCalls | revokeCalls | messages | unlimited | revoke })`,
  `ctx.limits.revokeCalls(person)`, `ctx.limits.revoke(person)`: one thing per grant.
- `MaxPricePerMinute` (`PrixMaxParMinute`) in `bot.countries(...)`: `prix_max_minute_ueur`, whole micro-euros.
- `Period`, `LimitScope`, `PerUser`, `PerBot`, `MaxCallDuration`, `LimitMessage`, `LimitHit`, `LimitNear` are exported
  by `technas/bot`, so a hosted bot written with `technas/bot` alone can use them; `technas/functions` exports them too.
- `LimitMessage.perLanguage(new Map([[Language.Fr, "…"], [Language.En, "…"]]), { default, times })`
  (`MessageDeLimite.parLangue(textes, { defaut, fois })`): one text per language of the person, among `Language.Fr`,
  `En`, `De`, `Es`, `Pt`, `It` (`LIMIT_MESSAGE_LANGUAGES`). It writes `textes` (and `texte` when a default is given) in
  `mot_de_limite` and `limites_d_appel.mot`. `new LimitMessage("…")` is unchanged: its text is said as it is to
  everybody, only `{reprise}` is written in the language of the person. A message per language is refused as
  `abuseMessage` and as the text to a refused country.
- Fixed: `technas check` and `technas deploy` refused a bot with `bot.onEnvelope` (`envelope.threshold` was not in the
  events the command knows).

Not in this version: reading the price and the usage of calls over HTTP.
