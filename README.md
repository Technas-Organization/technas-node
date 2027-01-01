# Technas for JavaScript and TypeScript

Payments, user accounts, WhatsApp flows, your bot's code hosted for you, AI, voice and identity verification behind **one client and one secret**. [Lire en français](README.fr.md).
What people build with it: [technas.fr/sdk](https://technas.fr/sdk).

```js
import { Role, createTechnas } from "technas";
import { Currency, Customer, Money } from "technas/pay";

const t = createTechnas();                       // reads TECHNAS_SECRET

const payment = await t.pay.payments.create({
  amount: new Money(5000, Currency.XOF),         // 5 000 CFA francs: main unit, never multiplied by 100
  reference: "order-42",
  customer: new Customer({ email: "awa@example.com", name: "Awa Mensah" }),
  returnUrl: "https://example.com/thanks",
});
console.log(payment.checkoutUrl);

const user = await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
const check = await t.accounts.tokens.verify(accessToken);

const { lines } = await t.whatsapp.lines.list();
await t.whatsapp.flows.put(lines[0].phoneNumberId, flow);

await t.functions.deploy("./suivi_commande");    // your own code behind the bot, hosted by Technas

const { content } = await t.llm.chat({ messages: [{ role: Role.USER, content: "Bonjour" }] });   // Model.FAST
const said = await t.speech.synthesize({ text: "Bonjour et bienvenue." });                      // Voice.ALBA
const image = await t.images.generate({ prompt: "A red bicycle against a blue wall" });          // ImageProvider.FLUX
await image.save("velo.png");                                                                  // the URL expires
const v = await t.identity.start({ person: "user-42", declaredName: "Awa Mensah" });           // does a name match an ID document?
const insta = await t.social.account("user-42").connect({ returnUrl: "https://example.com/back" });   // their Instagram, once they agree
const { numbers } = await t.phone.numbers.list();                                              // the real phone numbers your bot answers calls on
```

## Pick your package

Like a toolkit that ships in several builds, Technas comes in variants. Same code, different cuts:

| You want | Install |
|---|---|
| Everything | `technas` (this package): `import { createTechnas } from "technas"` |
| Payments only | [`@technas/pay`](https://github.com/Technas-Organization/technas-pay-node), or `import { createPay } from "technas/pay"` |
| User accounts only | [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node), or `import { createTechnasAccounts } from "technas/accounts"` |
| WhatsApp flows only | `import { createTechnasWhatsApp } from "technas/whatsapp"` |
| Hosted bot code only | `import { createTechnasFunctions } from "technas/functions"`; the bot itself is written with `import { Bot, Reply, t } from "technas/bot"` |
| A hosted JSON backend | `import { App, Json, Origin, Status } from "technas/web"`: a request comes in, JSON goes out. See [A web app](#a-web-app-a-request-comes-in-json-goes-out) |
| A menu with sub-menus | `import { MenuTree, Option, CallSettings, Recordings } from "technas/menus"`: declared once, for writing (buttons, lists) and for calls (keys) |
| One person, one account on every channel, in a test | `import { LinkAnswer } from "technas/linking"`: `await bot.testLinking()` plays the code, the confirmation and the refusals |
| The listing of a bot | `import { Listing, Texts, Price, Publisher, Category } from "technas/listing"`: what a bot store shows of your bot. A draft until Technas shows it |
| The screen of a video call, drawn from your code | `import { Canvas, Text, Clock, Bar, ExamQuestion, ExamPanel } from "technas/canvas"`: typed objects that Technas draws, with clocks and bars that move by themselves |
| Payments in a bot, whatever the channel | `import { Kind, Product } from "technas/sales"`: say what you sell, Technas picks Telegram Stars or Technas Pay, or refuses with a reason |
| Credits a bot sells to its users | `import { Credits, Free, Pack } from "technas/credits"`: a balance per person, prices per activity, free uses, packs paid by mobile money or card. See [Selling credits](#selling-credits-ctxcredits) |
| What Instagram or Messenger renders differently | `import { fallbacks } from "technas/channels"`: what a reply becomes on a channel that has no list, no caption, no bold. See [Instagram and Messenger](#instagram-and-messenger) |
| The documents of a hosted bot | `import { Where, Desc, Gte, Set, Push } from "technas/db"`: what `ctx.db` reads and writes (documents, cache, SQL, graph), kept by Technas. See [The documents of a bot](#the-documents-of-a-bot-ctxdb) |
| The files a hosted bot makes | `import { FileType } from "technas/files"`: `ctx.media.put` keeps a synthesized audio or a drawn image for a few days and gives its https link. See [A file the bot makes](#a-file-the-bot-makes-ctxmediaput) |
| AI only | `import { createTechnasLlm } from "technas/llm"` |
| The login of this machine | `import { Session, SecretSource } from "technas/login"`: what `technas login` keeps (`Session.current()`, `session.app`, `session.testMode`), `Session.open(code)`, `Session.close()`. Node only |
| Voice only | `import { createTechnasSpeech } from "technas/speech"` |
| The live stream of a call, on your server | `import { connect } from "technas/stream"`: the sound and the images of a call while it is on, read over a WebSocket; no dependency, no Technas secret. See `bot.callStream` |
| Identity verification only | `import { createTechnasIdentity, IdentityState } from "technas/identity"`: the name on a person's ID document, verified once, paid in Technas credits. See [Identity](#identity-identity) |
| Social accounts only | `import { createTechnasSocial, SocialOutcome } from "technas/social"`: a person's own Instagram or TikTok account, read with their agreement. |
| Phone numbers only | `import { createTechnasPhone, NumberMode } from "technas/phone"`: the real phone numbers your bot answers calls on. |
| Images only | `import { createTechnasImages } from "technas/images"`: `ImageProvider.FLUX` today (on Technas' own graphics card, open by default), paid in AI credits. Describe what you want to see: a negative instruction makes the thing appear, and FLUX renders text and hands poorly. One image at a time per environment, a daily cap (`Limit.IMAGES_PER_DAY`) |

The full package depends on the thin ones, never the reverse: a thin package pulls in nothing from
another product. The entry points `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/functions`, `technas/llm`, `technas/speech`, `technas/images`, `technas/identity`, `technas/social` and `technas/phone` let a bundler keep only the product you import.

## Install

```bash
npm install technas
```

Node 18.19+. Types included. This brings the library and the `technas` command (`npx technas`). For
the command on the whole machine:

```bash
npm install -g technas
brew install technas-organization/tap/technas     # macOS and Linux, with Homebrew (the Python build of the same command)
```

A given tag, without npm: `npm install github:Technas-Organization/technas-node#v0.84.0`.

Your secret comes from the [console](https://console.technas.fr) (**Developers › Keys**):
`tps_test_…` for the sandbox (no real money, sandbox users), `tps_live_…` for production. Put it
in `TECHNAS_SECRET` on a server or in a CI.

On your own machine, you do not copy the secret at all. The same page shows one line, `technas login
4821-7391-0264`, whose code changes every 30 seconds: copy it, paste it in your terminal. The code is not
your secret, lasts less than a minute and works once. `technas` exchanges it for a new key, named after
your machine, and keeps it in `~/.technas/credentials.json`, readable by you alone (mode 600). `deploy`,
`logs`, `secrets` and `createTechnas()` in a local script (Node 20.16 and later) then read it by themselves.
`TECHNAS_SECRET` always wins when it is set. `technas logout` revokes that key and forgets it; you also see
it, with the name of the machine, in the Console. The Python command reads the same file: one login serves both.

## What is inside

| | |
|---|---|
| `t.pay.payments` | `create`, `get`, `getByReference`, `cancel`, `refund`, `list` |
| `Money`, `Currency`, `Customer`, `Country`, `PaymentMethod` | What a payment is written with, from `"technas/pay"`: see [Payments](#payments-the-amount-and-its-currency-written-together) |
| `t.pay.refunds` / `t.pay.balance` | `get` / `get`, `topUp` |
| `t.pay.webhooks` | `verify`, `handle` (signed webhooks) |
| `t.pay.client` | The whole thin `@technas/pay` client, for everything else (payout destination, card account, currency rules, ready-made app routes…) |
| `t.accounts.users` | `resolve`, `get`, `list`, `setRoles`, `disable`, `enable`, `revokeSessions` |
| `t.accounts.roles` / `t.accounts.tokens` | `list`, `declare` / `verify` |
| `t.accounts.config()` | What your app plugs in to sign users in |
| `t.whatsapp.lines` | `list` (your WhatsApp numbers, and the test pilot number) |
| `t.whatsapp.flows` | `validate`, `get`, `put`, `remove` (the conversation flow of a number) |
| `t.whatsapp.connectors` / `t.whatsapp.salonBot` | `catalog`, `list`, `put`, `remove` (what the AI step can read elsewhere) / a ready-made salon bot |
| `t.functions` | `deploy`, `list`, `get`, `tracks`, `promote`, `addTesters`, `rollback`, `remove`, `logs`, `invoke`, `secrets.put`, `settings.set`, `profiles.get` (the code of your WhatsApp bot, hosted by Technas; also the `technas` command) |
| `t.llm` | `models`, `balance`, `chat` (the Technas AI, paid with prepaid AI credits) |
| `t.identity` | `start` (a link where the person shows an ID document), `status` (`IdentityStatus`: verified, the name read on the document, since when). In a hosted bot: `ctx.identity.start(declaredName)`, `ctx.identity.status()` |
| `t.social` | `account(name)`: `connect` (a link where the person agrees on Instagram or TikTok), `status`, `profile` (bio and posts), `disconnect`. Read only. |
| `t.phone.numbers` | `list` (the real phone numbers your bot answers calls on: `number`, `mode`). See [Phone calls](#phone-calls) |

Each product keeps its own documentation: [payments](https://github.com/Technas-Organization/technas-pay-node#readme),
[accounts](https://github.com/Technas-Organization/technas-accounts-node#readme). The full API reference lives in the console
(**Developers › Reference**).

## Constants, not strings

Wherever the SDK expects one value of a closed list, there is a constant for it: your editor completes it, and a typo is seen
at once. The names are the same in Python and in Node.

```js
import { ErrorCode, Model, ResponseFormat, Role, createTechnas } from "technas";

const t = createTechnas();
const order = await t.llm.chat({
  model: Model.FAST, responseFormat: ResponseFormat.JSON,
  messages: [{ role: Role.USER, content: "Return JSON with item and quantity: two loaves of bread" }],
}).catch((error) => {
  if (error.code === ErrorCode.INSUFFICIENT_CREDITS) return null;
  throw error;
});
```

| Import from | Constants |
|---|---|
| `technas` | `ResponseFormat.JSON`, `Role.USER`, `FinishReason.LENGTH`, `AudioFormat.MP3`, `ErrorCode.INSUFFICIENT_CREDITS`, `Model`, `Voice`, `ImageProvider`, `Limit`, `Period` |
| `technas/bot` | `Language`, `Timezone`, `Channel`, `Calls`, `Bubbles`, `Track`, `Notify`, `Weekday`, `MediaKind`, `MediaRefused`, `StatusKind`, `Blocked`, `KeysEnd`, `KeySound`, `Warmth`, `TestMode`, `CallEndReason`, `UnknownReason`, `Speaker`, `DecisionKind`, `CardModel`, `CardStyle`, `CardFormat`, `CardFamily`, `AccountChangeKind` |
| `technas/functions` | `EventType`, `FunctionOutcome`, `Runtime`, `SettingType`, `MessageCategory`, `HandoffBy`, `ChannelLinkResult`, `ListingStatus`, `ListingSource`, `AlertSource`, `StarSaleStatus`, `StarSaleHolder` |
| `technas/pay` | `Currency`, `Country`, `PaymentMethod`, `PaymentStatus` |
| `technas/whatsapp` | `ActionType` |
| `technas/db` | `Direction` |
| `technas/web` | `Method`, `Status` |

- A constant **is** its text: `Role.USER === "user"`. The strings you already wrote keep working.
- Technas may answer with a value newer than your SDK (`error.code`, `finishReason`, `outcome`…): it stays a text and breaks nothing.
  Always keep a last case for what you do not know.
- Stay strings: what people read, the names and ids you choose, addresses and file types.
- The names of before 0.59.0 (`Channel.WhatsApp`, `Status.NotFound`) keep working.

## Payments: the amount and its currency, written together

A payment is written with objects, so that the line which asks for the money says how much and in
which currency:

```js
import { Country, Currency, Customer, Money, PaymentMethod, createPay } from "technas/pay";

const pay = createPay();                           // the same client as createTechnas().pay

const payment = await pay.payments.create({
  amount: new Money(5000, Currency.XOF),           // 5 000 CFA francs: the currency is written, never guessed
  reference: "order-42",
  customer: new Customer({ email: "awa@example.com", name: "Awa Mensah", phone: "+22890000000", country: Country.TG }),
  returnUrl: "https://example.com/thanks",
});

// By card, in euros: the currency is required, and decimals are allowed.
await pay.payments.create({
  amount: new Money("12.50", Currency.EUR), method: PaymentMethod.CARD, reference: "order-43",
  customer: new Customer({ email: "awa@example.com", name: "Awa Mensah" }), returnUrl: "https://example.com/thanks",
});
```

| | |
|---|---|
| `new Money(amount, currency)` | An amount and its `Currency`, frozen. `.amount`, `.currency`; `String(money)` gives `5 000 FCFA` (in XOF and in XAF) or `12.50 EUR` |
| `Money.cfa(5000)` | CFA francs whose currency (XOF or XAF) follows the country of the customer, or is chosen by the payer. What a bare number does |
| `Currency.XOF`, `Currency.EUR`… | The currencies the payment service knows. `.code` (ISO 4217), `.decimals` (0, 2 or 3), `.label` (what a person reads: `FCFA` for XOF and XAF, the code otherwise) |
| `Country.TG`, `Country.CM`… | The countries the payment service knows. `.code`; `.currency` is `Currency.XOF` or `Currency.XAF` in the CFA franc zone, `null` elsewhere |
| `new Customer({ email, name, phone, country })` | The person who pays, checked when it is built: `email` and `name` required (the real ones, 1 to 120 characters for the name), `phone` is `+` then 7 to 15 digits, `country` a `Country` (or the two letters of a country that has no constant, `"FR"`) |
| `PaymentMethod.MOBILE_MONEY`, `PaymentMethod.CARD` | The `method` option. Mobile money is the default |

**The amount is in the main unit of the currency and is never multiplied by 100.** `5000` is 5 000 CFA
francs, `12.5` is 12.50 euros. JavaScript numbers are floating-point, so `Money` checks the amount
against the decimals of its currency and rounds nothing: `new Money(12.5, Currency.EUR)` is accepted,
`new Money(12.505, Currency.EUR)` is refused, and so is `new Money(5000.5, Currency.XOF)`, because an
amount in CFA francs is a whole number. A computed number that does not fall exactly on the decimals
(`0.1 + 0.2`) is refused too: round it yourself, or give a decimal string, `new Money("0.30", Currency.EUR)`.
A refusal is a `TechnasPayError` (`invalid_amount` for a `Money`, `invalid_request` for a `Customer`),
raised when the object is built, before any call.

### Which currency applies

In this order:

1. **The currency you write**: `new Money(5000, Currency.XOF)`. It is sent as it is.
2. **Otherwise the country of the customer**, when it is in the CFA franc zone: `Money.cfa(5000)` with
   `Country.TG` is paid in XOF, with `Country.CM` in XAF. A country outside that zone gives no
   currency: write it, or the payment is refused (`currency_conversion_unavailable`) unless paying in
   other currencies is open on your account.
3. **Otherwise the payer chooses**: with `Money.cfa(5000)` and no country, the payment page asks the
   payer for their country, and the currency follows it.
4. **By card, the currency is always written**: without it the payment is refused (`currency_required`).
5. **The unit**: the main unit, never multiplied by 100. In CFA francs, and for every mobile money
   payment, the amount is a whole number. Decimals are for card payments, as many as the currency
   has (`Currency.EUR.decimals` is 2, `Currency.XOF.decimals` is 0).
6. **XOF and XAF are the two CFA francs**: the same amount in both, one for one.

Currencies: `XOF`, `XAF` (the CFA francs); `GHS`, `NGN`, `KES`, `GNF`, `CDF`, `RWF`, `UGX`, `TZS`,
`ZMW`, `MWK`, `MZN`, `SLE` (mobile money outside the CFA franc zone); `EUR`, `USD`, `BIF`, `CLP`,
`DJF`, `JPY`, `KMF`, `KRW`, `MGA`, `PYG`, `VND`, `VUV`, `XPF`, `BHD`, `JOD`, `KWD`, `OMR`, `TND` (card).
Countries: `BJ`, `BF`, `CI`, `GW`, `ML`, `NE`, `SN`, `TG` (XOF); `CM`, `CF`, `CG`, `GA`, `GQ`, `TD`
(XAF); `GH`, `NG`, `KE`, `GN`, `CD`, `RW`, `UG`, `TZ`, `ZM`, `MW`, `MZ`, `SL`.

The form of before 0.10.0 is still read and sends the same request: a bare number
(`amount: 5000`), a plain object (`customer: { email, name }`), and the text of a constant
(`"mobile_money"`, `"XOF"`). A currency written twice must be the same: `new Money(5000, Currency.XOF)`
with `currency: Currency.XAF` is refused before any call; with a `Money`, leave `currency` out.
`pay.balance.topUp({ amount: new Money(5000, Currency.XOF) })` takes a `Money` too. What
`payments.create` returns has not changed, and refunds still take a number.

## WhatsApp flows

A flow is a bot written as **data**: JSON with French keys, played by Technas on your app's WhatsApp
number. No server to host, no webhook to receive. Steps send actions (`texte`, `choix`, `media`, `lien`,
`paiement`, `humain`, `ia`) and say where the answer leads (`suite`, or `puis` to go on at once).

```js
const flow = {
  depart: "accueil",
  mots: { menu: "accueil" },                   // "menu" brings back to the start, from anywhere
  etapes: {
    accueil: {
      actions: [{ type: ActionType.CHOICE, texte: "Bonjour {prenom} ! Que voulez-vous savoir ?",
        choix: [{ id: "horaires", titre: "Nos horaires" }, { id: "question", titre: "Une autre question" }] }],
      suite: { horaires: "horaires", question: "poser", "*": "reponse_ia" },
    },
    horaires: { actions: [{ type: ActionType.TEXT, texte: "Du lundi au samedi, de 8 h à 19 h." }], puis: "accueil" },
    poser: { actions: [{ type: ActionType.TEXT, texte: "Posez votre question." }], suite: { "*": "reponse_ia" } },
    reponse_ia: { actions: [{ type: ActionType.AI }], suite: { "*": "reponse_ia" } },
  },
};

const check = await t.whatsapp.flows.validate(flow);          // { valid, defects }: never throws for a wrong flow
if (!check.valid) throw new Error(check.defects.join("\n"));

const { lines, pilotJoinCode } = await t.whatsapp.lines.list();
const pilot = lines.find((line) => line.pilot);                // test mode: the shared Technas pilot number
await t.whatsapp.flows.put(pilot.phoneNumberId, flow, { notUnderstood: "Écrivez menu pour revenir." });
// On WhatsApp, send `test <pilotJoinCode>` to pilot.displayNumber: for 24 h, you talk to YOUR flow.
```

> On the shared pilot number, `menu`, `retour`, `quitter`, `sortir` and `recommencer` belong to Technas's front desk: they take the tester out of your flow (send `test <code>` again to come back). While testing, use another word for your way back (`debut`); on your own number, these words are yours.

- `{ type: ActionType.AI }` answers the person's last text message from the information your app set in the
  console (WhatsApp AI settings); when it does not know, it hands over to a person. Optional `consigne`
  (500 characters), one per step. Without AI or credits, the handoff message is sent: never silence.
- **Connectors** let an `ia` action read live data. `t.whatsapp.connectors.catalog()` lists them;
  `t.whatsapp.connectors.put(phoneNumberId, "beautygo", { cle: "bgo_pk_…" })` links one to a number
  (checked at once: a wrong key throws `invalid_connector` with `defects`; secret fields never come
  back from `t.whatsapp.connectors.list(phoneNumberId)`); `t.whatsapp.connectors.remove(phoneNumberId, name)`
  unlinks it. The action names what it uses: `{ type: ActionType.AI, connecteurs: ["beautygo"] }`, and
  `t.whatsapp.flows.validate(flow, phoneNumberId)` refuses a connector that is unknown or not linked.
- **Ready-made salon bot**: with the public key of a BeautyGo linked site,
  `const flow = await t.whatsapp.salonBot(phoneNumberId, process.env.BEAUTYGO_KEY)` links the
  `beautygo` connector and returns a full flow (welcome, services and prices, free slots, booking
  link, hand-off to the team). It stores nothing: edit it, then `flows.put`. The bot reads real
  services, prices and slots, then sends a button that opens the booking in BeautyGo; it never books
  by itself. `import { salonFlow } from "technas/whatsapp"` gives the same flow with no call.
- `paiement` never carries a link: Technas creates it. `modele` (a Meta message template) is refused.
- `put` refuses a wrong flow whole: `TechnasError` with `code` `invalid_flow` and `defects`. Other codes:
  `not_found` (404), `line_taken` (409), `too_large` (413, over 192 KB), `rate_limited`, `unavailable`.
- `phoneNumberId` is a string of 5 to 30 digits, read from `lines.list()`; anything else throws
  `not_found` before any call (the same code the server gives for a number outside your app).
- **Can a free message still go?** `const window = await t.whatsapp.replyWindow("+22890123456")` gives
  `window.open` and `window.until` (a `Date`, `null` when closed), and `window.lines` (`phoneNumberId`,
  `until`): WhatsApp lets a free message go for 24 hours after the person's last message, and Technas
  keeps 15 minutes of margin. Past it, only an approved template goes. Only a person who wrote to a
  number of THIS app has a window: any other number reads as closed, the same answer, so a key never
  learns whether a number exists. The number travels in the body, never in the address; a wrong one
  throws `invalid_request` before any call.

Rules for code agents, with a complete example: [AGENTS.md](AGENTS.md) (French), [llms.txt](llms.txt).

## Host your bot's code

> **Open to every account.** Nothing to ask Technas: create your account in the Console and
> deploy. A call that answers `unavailable` means hosting is stopped for the moment.

A flow is data. When the bot needs YOUR logic (look up an order, compute a quote, call your own
API), write a bot: Technas hosts it and runs it on each message. No server to keep up, no webhook
to receive. You write it with objects (`Bot`, `Reply`, `t`): no JSON to compose, no key to remember.

```js
// suivi_commande/bot.mjs
import { Bot, Language, Reply, Timezone, t } from "technas/bot";

// "suivi_commande" is the name of the bot on your account: people never see it.
const bot = new Bot("suivi_commande", {
  fallback: "Un conseiller vous répond dans un instant.",   // what the person receives if this code fails
  timezone: Timezone.AFRICA_LOME,                            // a constant: the editor completes it, a typo is refused
  language: Language.FR,
});

bot.onMessage((message, ctx) => {
  if (!/^\d+$/.test(message.text)) return "Bonjour ! Écrivez votre numéro de commande.";
  return Reply.text(`Commande ${message.text} : en préparation.`)
    .link("Suivre ma commande", { button: "Ouvrir", url: `https://example.com/c/${message.text}` });
});

bot.tool("etat_commande", {
  description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro de la commande") },
}, ({ numero }) => ({ numero, etat: "en préparation" }));

export const handle = bot.handle;
```

From an empty folder to a bot that answers:

```bash
npx technas guide                                          # everything on one screen, no network (--json for a program)
npx technas init suivi_commande                            # the bot above (`npx technas init --more`: the complete model, in mon_bot_exhaustif; `--menu`: a menu)
npx technas run suivi_commande --message "42"              # runs it on this machine: no key, no network, nothing deployed
npx technas chat suivi_commande                            # a live conversation with it, on this machine
npx technas check suivi_commande                           # everything deploy checks, without sending anything
npx technas login 4821-7391-0264                           # the line shown in the Console (Developers › Keys); in a CI: export TECHNAS_SECRET=tps_test_…
npx technas deploy suivi_commande                          # puts version 1 in service
npx technas secrets set suivi_commande CLE_API < cle.txt   # the value comes on standard input, never as an argument
npx technas invoke suivi_commande --message "42"           # runs the hosted version once: the answer and the logs
```

`npm install` brings the `technas` command: run it with `npx technas`, or as `technas` in an npm
script. `technas <command> --help` gives the options and examples of one command.

Then put the bot in a flow, in a step that waits for free text:

```js
import { createTechnas } from "technas";
import { ActionType, replyWithFunction } from "technas/whatsapp";
import { handle } from "./suivi_commande/bot.mjs";

const t = createTechnas();
const flow = {
  depart: "accueil",
  etapes: {
    accueil: { actions: [{ type: ActionType.TEXT, texte: "Bonjour ! Quel est votre numéro de commande ?" }], suite: { "*": "suivi" } },
    suivi: { actions: [replyWithFunction(handle.bot)], suite: { "*": "suivi" } },   // or replyWithFunction("suivi_commande")
  },
};
const { lines } = await t.whatsapp.lines.list();
const pilot = lines.find((l) => l.pilot);                // test mode: the shared pilot number
await t.whatsapp.flows.put(pilot.phoneNumberId, flow);
```

Watch it, and go back when a version misbehaves:

```bash
npx technas logs suivi_commande -n 20   # the last runs: outcome, duration, what ctx.log wrote (--follow keeps watching)
npx technas versions suivi_commande
npx technas deploy suivi_commande --track internal     # a version for your team only; then: technas promote suivi_commande --from internal
npx technas rollback suivi_commande     # the previous version (or: rollback suivi_commande 2)
npx technas handoffs                    # who is with your team after a hand-off
npx technas handback +22890000001       # the bot answers that person again (--all: everyone)
```

### The objects

`import { Bot, Reply, ToolResult, Choice, Link, Timezone, Language, Model, Channel, MediaKind, MediaRefused, t, MissingSecret } from "technas/bot"`. Types are
included; every mistake is refused when the object is built, with a sentence that says what to write.

| Object | What it gives |
|---|---|
| `new Bot(name, { fallback, timeout, timezone, language, network, sdk, media, team })` | The bot. `name`: how YOU call this bot on your account, in `technas deploy/invoke/logs <name>` and in a flow; people never see it. Changing it then deploying creates ANOTHER bot: the old one stays in service, with its secrets and its memory. `fallback`: what the person reads when the code fails or answers too late. `timeout`: how long one answer may take, in seconds: you choose, from 1 to 30 (3 by default); past it, the person gets the fallback. With at least one tool called by our AI (`bot.tool`), 6 at most, for the whole bot (messages included): the AI is waiting for the tool during a live conversation; the same 6 when the bot answers voice calls or steps in around the AI. `network`: the hosts your code calls. `sdk: true`: the whole SDK inside the bot. `media: true`: the files people send reach `onMessage` (below) |
| `new Team({ email, whatsapp, notify })` | The `team` of the bot: who is told by e-mail and/or WhatsApp when it hands a conversation over. One contact at least, checked when the object is built. Without it the owner of the account is told by e-mail (see "Hand-offs to your team") |
| `Timezone.AFRICA_LOME`, `Timezone.EUROPE_PARIS`, `Timezone.UTC`, `Timezone.offset(1)` | The `timezone` of the bot, as a constant: one per city of the IANA list, completed by the editor, a typo refused. Prefer a city: it follows daylight saving time. `Timezone.offset(1)` is a fixed offset, one hour AHEAD of universal time (sent as `Etc/GMT-1`: the norm writes the sign backwards, the constant hides it) |
| `Language.FR`, `Language.EN`, `Language.FR_FR` | The `language` of the bot, as a constant. A string is still read; an unknown one is refused by `technas check`, with the closest constant |
| `bot.onMessage((message, ctx) => …)` | Answers each message. Return a `Reply`, or a string |
| `bot.onChoice("oui", (message, ctx) => …)` | Answers the person who picked the choice `oui` |
| `bot.onMedia((message, ctx) => …)` | Answers the person who sent a file: `message.media` (below) |
| `bot.tool(name, { description, params }, (args, ctx) => …)` | A tool the AI of the flow may call. Return a string, an object, a list or a `ToolResult` |
| `export const handle = bot.handle` | The line that makes the file deployable |
| `message` | `.text`, `.choice`, `.sender` (digits), `.name`, `.country` (`"TG"`), `.language`, `.id`, `.channel`, `.media`, `.mediaRefused`, `.replyTo`, `.location` (below), `.choiceTyped` (a title typed instead of tapped: what was written) |
| `Reply.text(…)`, `.text(…)`, `.link(text, { button, url })`, `.handoff(text)`, `.choices(question, new Choice(Pick.Yes, "Oui"), new Choice(Pick.No, "Non"))` (a list beyond 3 choices, or as soon as a choice has its description: `new Choice(id, title, "grey line, 72 at most")`; `{ listButton: "Voir les raccourcis" }` names the button that opens it, 20 at most) | The answer: 5 actions at most, 2 links (https, button of 20 characters), 1 to 10 choices (up to 3 buttons, beyond that a WhatsApp list); `handoff` and `choices` end it. The texts of a reply reach the person in ONE WhatsApp message, in the order written, a blank line between them; `.withBubbles(Bubbles.PER_TEXT)` sends one message per text, each one billed. For a simple line break, write one `Reply.text("Line one\nLine two")`. Each call returns a NEW `Reply` and leaves the one before as it was. A title the person TYPES instead of tapping it (« changer langue » for « Changer de langue ») arrives as the tap: same `message.choice`, the title in `message.text`, what was written in `message.choiceTyped`; never for a payment or a purchase unless written exactly, never when two options are as close. `{ freeText: true }` among the choices turns that off for a question whose answer is written (a conversation, a dictation) |
| `Reply.image(url, { caption })`, `.document(url, { name, caption })`, `.audio(url)`, `.video(url, { caption })`, `.sticker(url)`, `.quote(message)` | Files sent by their https address, and the answer to one message in particular (below) |
| `ctx.secret("CLE_API")` | A secret, or `MissingSecret` whose message gives the command to run |
| `ctx.state` | The memory of the conversation with this person: a plain object, 4,096 bytes, kept 24 hours. `ctx.clearState()` forgets it |
| `ctx.track` | `Track.PRODUCTION`, or `Track.INTERNAL` / `Track.EXTERNAL` for a tester. `ctx.technas` needs the secret `TECHNAS_SECRET_TEST` there: a live key is never given to a test |
| `ctx.now()` | The time where the bot lives (`.hour`, `.weekday`, `.isoDate`, `.format()`): the server runs in universal time |
| `ctx.log(…)`, `ctx.remaining()` | A line in the logs; the seconds left before the fallback |
| `ctx.technas` | The Technas SDK, already connected (below) |
| `t.string()`, `t.number()`, `t.integer()`, `t.boolean()`, `t.enum([…])`, `.optional()`, `.default(v)` | The parameters of a tool; the arguments reach your function checked and typed |
| `new ToolResult(content).link(text, { button, url })` | What a tool answers, with a link sent beside the AI's sentence. `content` is a text, a list or an object, and the object may be one of your own classes: `new ToolResult(new OrderSummary(order))` is written with its own fields (nested objects and lists too, a `Date` as its ISO text, a `Money` as `{ amount, currency }`, `toJSON` when the object has one). The wire stays JSON, and the object costs nothing you could measure: the conversion is one walk over its fields, far below the time of a network call. What cannot be written (a function, a symbol, a bigint, an object that contains itself) is refused when the result is built, with the place where it sits |
| `await bot.testMessage("42", { state, choice, secrets, technas })`, `await bot.testMedia("./photo.jpg", { caption })`, `await bot.testTool(name, args)` | Play the bot in your own tests: `{ reply, state }` and a `ToolResult`; `{ after: turn }`: the message answers that turn, a title typed there is the tap |
| `Say`, `bot.onCallStart`, `bot.onCallSpeech`, `bot.onCallKeys`, `bot.onCallEnd` | Voice calls (below) |
| `bot.instructions`, `bot.beforeReply`, `bot.onToolCall`, `bot.afterReply`, `bot.onUnknown` | Step in around the Technas AI (below) |

A conversation in two turns, with memory and choices. A name used twice gets a constant:

```js
const Pick = Object.freeze({ Yes: "oui", No: "non" });

bot.onMessage((message, ctx) => {
  if (ctx.state.order) return Reply.choices(`On livre la commande ${ctx.state.order} ?`, new Choice(Pick.Yes, "Oui"), new Choice(Pick.No, "Non"));
  ctx.state.order = message.text;
  return `Commande ${message.text} notée. Écrivez « livraison » pour la suite.`;
});
bot.onChoice(Pick.Yes, (message, ctx) => { const { order } = ctx.state; ctx.clearState(); return `La commande ${order} part.`; });
```

A bot may be split over several files and folders: the whole folder travels. Import your own files
with a relative path and their extension, `import { deliveryFees } from "./boutique/livraison.mjs"`.
`npx technas init --more` writes such a bot in `mon_bot_exhaustif`: every case, every parameter
commented, constants instead of strings, a second file, and its tests.

### The whole SDK inside the bot

`new Bot(name, { sdk: true })` packs the complete `technas` package with your code, and `ctx.technas`
is its client, the same as `createTechnas()` on your machine:

```js
import { Bot, Reply } from "technas/bot";
import { Currency, Customer, Money } from "technas/pay";

const bot = new Bot("boutique", { sdk: true });
bot.onMessage(async (message, ctx) => {
  const price = new Money(5000, Currency.XOF);     // the amount AND its currency
  const payment = await ctx.technas.pay.payments.create({
    amount: price, reference: `commande-${message.sender}-${ctx.now().isoDate}`,
    customer: new Customer({ email: "client@example.com", name: message.name }), returnUrl: "https://example.com/merci",
  });
  // the person reads the same object: "Votre commande : 5 000 FCFA."
  return Reply.text(`Votre commande : ${price}.`).link("Régler en ligne", { button: "Payer", url: payment.checkoutUrl });
});
```

`technas deploy` stores the key of your account as the secret `TECHNAS_SECRET` of the bot, by itself,
and says so in one line (`--no-key` to do it yourself; the value is never printed). `technas run`
gives `ctx.technas` the `TECHNAS_SECRET` of your machine: use a `tps_test_` secret. In a test, pass
a fake client: `bot.testMessage("payer", { technas: fake })`. Each call to Technas from the bot counts
as a call of your account (same quotas, same credits), stops when the run does, and the bot still
has its `timeout`.

### Voice calls

> Voice calls are opened account by account by Technas. Until yours is open, no call reaches your
> code. Everything below already runs on your machine (`technas run`) and on the hosted version
> (`technas invoke`).

The same bot answers when a person CALLS the WhatsApp number. The voice says what your code
returns, turn by turn. `ctx.state` is the same memory as the written messages of that person.

```js
import { Bot, Reply, Say } from "technas/bot";

const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un." });

bot.onCallStart((call, ctx) => new Say("Bonjour, vous êtes bien à la boutique. Je vous écoute."));

bot.onCallSpeech((turn, ctx) => {
  const said = turn.text.toLowerCase();
  if (said.includes("conseiller")) return new Say("Je préviens l'équipe, on vous rappelle.").handoff();
  if (said.includes("au revoir")) return new Say("Merci, à bientôt.").hangup();
  return new Say("Votre commande part demain.")
    .text("Le suivi de votre commande :")                                   // sent on WhatsApp during the call
    .link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" });
});

bot.onCallEnd((call, ctx) => Reply.text(`Merci pour votre appel (${call.duration} s).`));

export const handle = bot.handle;
```

| Object | What it gives |
|---|---|
| `bot.onCallStart((call, ctx) => …)` | The greeting. Return a `Say` or a string: one sentence of 3 to 400 characters, nothing else. Without it, the voice says the greeting of Technas. `call`: `.id`, `.sender`, `.country`, `.language` |
| `bot.onCallSpeech((turn, ctx) => …)` | One turn. Return a `Say` or a string on every path: a call is never silent. `turn`: `.text` (what the caller said), `.turn`, `.elapsed` (seconds), `.id`, `.sender`, `.country`, `.language` |
| `bot.onCallKeys((turn, ctx) => …)` | The caller pressed keys on the phone (below). Return a `Say` or a string on every path, as for `onCallSpeech`. `turn`: `.keys`, `.end` (a `KeysEnd`), `.digits`, `.turn`, `.elapsed`, `.id`, `.sender`, `.country`, `.language` |
| `bot.onCallEnd((call, ctx) => …)` | The call is over. Return a `Reply` or a string (3 texts and links at most, sent on WhatsApp), or nothing. `call`: `.reason` (`"hangup"`, `"silence"`, `"bot"`, `"handoff"`, `"limit"`, `"error"`), `.duration`, `.turns`, `.transcript` (the last 40 lines: `.who`, `.text`), `.id`, `.sender` |
| `new Say("…")` or `Say.text("…")` | What the voice says: 1 to 600 characters |
| `.text("…")`, `.link(text, { button, url })` | A WhatsApp message sent to the caller during the call: 3 at most per turn, 2 links |
| `.hangup()` | The voice says the sentence, then hangs up. Nothing follows it |
| `.handoff()` | The voice says the sentence, the call ends, and what a written hand-off does happens: your team is told by e-mail, and the bot stops answering the written messages of this person for `silence` (2 hours by default; `Duration.ZERO`: never silent), or until `technas handback <number>` (calls are still answered). Nothing follows it |
| `await bot.testCallStart()`, `await bot.testCallSpeech("…", { turn, elapsed, state })`, `await bot.testCallKeys("1234", { end })`, `await bot.testCallEnd({ reason, duration, turns, transcript })` | Play a call in your own tests: `{ say, state }`, then `{ reply, passed, state }` for the end |

```bash
npx technas run . --call-start
npx technas run . --call-speech "Où est ma commande ?"
npx technas run . --call-keys 1234                      # the caller presses 1, 2, 3, 4, then #
npx technas run . --call-end --reason silence
```

`technas run` and `technas invoke` show the call as a conversation: the caller, then what the voice
says (`Bot (voice) ›`), then each WhatsApp message it sends (`Bot ›`), then `hangs up` or `handed over
to a person of your team` when the call ends there. `--call-end` shows `Call ended · silence · 0 s ·
0 turns`, then the messages, or `nothing sent`.

```text
$ npx technas run . --call-speech "Où est ma commande ?"
Caller › Où est ma commande ?
Bot (voice) › Votre commande part demain.
Bot › Le suivi de votre commande :
Bot › Suivre
      [Ouvrir] https://example.com/c/42
ok · local · 6 ms
```

To know before you build on it:

- The voice is a model that says what your code returns. It may rephrase a word: do not count on a
  word-for-word reading. For an exact recording, play a file: `Say.play("https://…/q3.mp3")` plays it
  AS IT IS, without the model, and a turn made only of files spends no AI.
  `new Say("Question 3.").play(url, "Tapez 1 à 4.")`: the sentence, the file, then the sentence after it.
  `https://` only, mp3, wav, flac or ogg, 3 files per `Say`, 180 s each at most (cut beyond), 10 MB (not
  played beyond); a key of the keypad stops the file. `.audio(...)` is different: it sends the file on WhatsApp.
- A call is not transferred to a phone. `.handoff()` ends the call and tells your team, as a written hand-off does
  (see "Hand-offs to your team").
- Silence is not an event during the call. A long silence ends the call, and `onCallEnd` receives it
  with the reason `"silence"`.
- **Listing** (0.33.0, `technas/listing`): what a bot store shows of your bot, declared as objects.
  `import { Listing, Texts, Price, PriceUnit, Category, Publisher } from "technas/listing"`, then
  `bot.listing(new Listing({ slug: "my-bot", name: "My bot", icon: "https://example.com/icon.png", tagline: new Texts({ fr, en, pt, es, de, it }), description: new Texts({ fr, en, pt, es, de, it }), category: Category.EDUCATION, prices: [new Price(500, "XOF", { per: PriceUnit.MONTH, countries: [Country.TG] })], countries: [Country.TG], publisher: new Publisher("My company", { website: "https://example.com" }) }))`.
  `slug` is the public name of the bot in its address, unique at Technas. `tagline` (10 to 80 characters) and
  `description` (40 to 1500) take the six languages (`Texts.same("Pack")` writes one word everywhere). `icon` and
  `screenshots` (8 at most) are https images. No price: the bot is free. A mistake throws `ListingError` when the
  object is built, with `error.field` and what to write. `technas deploy` sends it; `technas list` shows the
  `wa.me` link of the bot and the QR code of the link (`qrText` draws `listing.qr`). Without deploying:
  `t.functions.listing.get(name)`, `functions.listing.put(name, listing)`, `t.functions.listing.remove(name)`; each
  function of `t.functions.list()` carries its `listing` in short. A deploy replaces the listing kept by Technas only
  when the one of the code changed: an edit made in the Console stays. A listing is born a draft
  (`ListingStatus.DRAFT`) and nothing in the SDK publishes it: the status is never declared, and the store is not
  open to the public yet.
- **Joined bubbles** (0.29.0): Meta bills every bubble. All the texts of a reply already leave in ONE bubble. With
  `Bubbles.JOINED`, they go INSIDE the bubble of the buttons or link that follows: `Reply.text("Bravo !").choices("Question 2 ?", { a: "A" })` makes one bubble instead of two.
  For the bot (`new Bot(name, { bubbles: Bubbles.JOINED })`), one run (`ctx.bubbles = …`) or one reply (`reply.withBubbles(…)`).
  `result.bubblesSent` counts the bubbles of a test exchange.
- **One bubble per text** (0.68.0): `Bubbles.PER_TEXT` sends each text of a reply in its OWN bubble, in the order written,
  then the links, files and question: `Reply.text("Bravo !").text("Question 2 ?").withBubbles(Bubbles.PER_TEXT)` makes two
  bubbles instead of one. Each bubble is billed by Meta and counted in the envelope of your account, so nothing changes
  unless you ask. Same three places: the bot, one run, one reply. A hand-off stays one bubble.
- **A silent turn** (0.44.0): `Say.silence()` says nothing and lets the caller go on: they are answering aloud, and `onCallSpeech`
  receives each piece. Written messages may go with it (`Say.silence().text("…")`), not a file to play nor an ending.
- **A call without the voice model** (0.44.0): `new Say("Bonjour, examen blanc.").withoutVoiceLine()`, returned by `onCallStart`
  only. The whole call then reads your sentences word for word by speech synthesis, and what the caller says reaches
  `onCallSpeech` by transcription. There, `Say.silence({ wait: 600 }).text("Write your answer here.")` waits up to 600 seconds
  (900 at most) for an answer written on WhatsApp instead of hanging up.
- **No jingle if you say so** (0.44.0): a call starts with a short jingle (2.5 seconds at least), and a soft music covers a
  turn of your code that lasts. `new Say("Bonjour, vous êtes bien à la boutique.").withoutSounds()`, returned by `onCallStart` only, removes
  both for this call: it starts about 1.5 seconds sooner. A slow turn is then silent: say a waiting sentence yourself.
- **What the voice used** (0.44.0): `turn.usage` and `call.usage` (`CallUsage`, or null): `.total` tokens so far, `.tokens` by
  kind, `.model`. The difference between two turns is what the part between them cost.
- **A live part** (0.28.0): return `new Say("C'est parti.").live("You chat in English with a B1 learner…", { tools: ["topics"] })`
  from `onCallSpeech` or `onCallKeys`, and the voice leads from there on its own, in about half a second; `onCallSpeech`
  is not called meanwhile. The keypad still reaches `onCallKeys`: `new Say("Merci.").endLive()` gives the call back.
  `{ maxSeconds: 120, goodbye: "Your time is up." }` (0.57.0): after that time, counted from the start of the live part
  (15 to 3600), the voice says the sentence and hangs up by itself, without asking your code.
  If the account cannot pay for the voice, the request is ignored and `onCallSpeech` is called as before.
- `onCallStart`, `onCallKeys`, `onCallVideo`, `onCallCamera`, `onCallMicrophone`, `onCallInterrupted`, `onCallStream` or `onCallEnd` without `onCallSpeech` is refused: nobody would answer the caller
  (with `calls: Calls.AI`, `onCallKeys` goes alone). One bot per account answers the calls. Its `timeout` is 6 seconds at most.
- **The camera, in a video call** (0.64.0). `bot.onCallVideo({ every: 5 }, (image, ctx) => …)` (`import { CallVideo } from "technas/bot"`)
  gives your code an image of the camera of the caller every 5 seconds (`every`: 1 to 60; `bot.onCallVideo(handler)` alone: 5):
  `image.data` (the bytes of a JPEG, a `Uint8Array`), `image.width`, `image.height` and `image.at` (seconds since the call
  started). It comes in a video call only, never an audio one, on a channel that carries the camera (Technas Chat today), and
  only when the person agreed before the call that the bot sees their camera. One image at a time: the next one is skipped
  while your function has not returned. Return nothing (the usual case: most images need no reaction), a `Say` (the voice says
  it) or `new Say("…").hangup()`; nothing else is accepted there. The image is personal data: never log it, never keep it in
  `ctx.state`, and do not keep it longer than you need; `console.log(image)` never shows it. Try it:
  `await bot.testCallVideo(readFileSync("face.jpg"), { at: 12.5 })` returns a `Watched` (`.say` is `null` when the bot only
  looked), and `technas run . --call-video face.jpg --video-at 12.5` plays a file.
- **The camera turned off, or back on** (0.64.0). `bot.onCallCamera((camera, ctx) => …)` (`CallCamera`) tells your code when
  the caller turns the camera off or back on during a video call: `camera.on` (`false`: turned off; `true`: back on) and
  `camera.at` (seconds since the call started). It is not a turn of the conversation. Return nothing, a `Say` (the voice says
  it) or `new Say("…").hangup()`; nothing else is accepted there. It needs `onCallSpeech` or `calls: Calls.AI`, and it does
  not need `onCallVideo`. Try it: `await bot.testCallCamera(false, { at: 12.5 })` returns a `Watched`, and
  `technas run . --call-camera off --camera-at 12.5` plays it.
- **The microphone muted, or opened again** (0.70.0). `bot.onCallMicrophone((microphone, ctx) => …)` (`CallMicrophone`) tells your
  code when the caller mutes the microphone or opens it again, in any call, audio or video: `microphone.on` (`false`: muted;
  `true`: open again) and `microphone.at` (seconds since the call started). It is not a turn of the conversation. Return
  nothing, a `Say` (the voice says it) or `new Say("…").hangup()`; nothing else is accepted there. It needs `onCallSpeech` or
  `calls: Calls.AI`, and nothing of the camera: neither `onCallVideo` nor `onCallCamera`. While the microphone is muted the
  caller says nothing, so no `onCallSpeech` comes. Try it: `await bot.testCallMicrophone(false, { at: 12.5 })` returns a
  `Watched`, and `technas run . --call-microphone off --microphone-at 12.5` plays it.
- **An image in the video of the call, shown by the bot** (0.72.0). No server and no stream: write `bot.callShow()` once,
  then return `new Say("Voici la question 3.").show(url)` from any call handler (`import { Say } from "technas/bot"`).
  Technas fetches the image and shows it in place of the face of the assistant. It STAYS until another `.show(url)`
  replaces it, `.show(null)` takes it away, or the call ends; `.show(url, { seconds: 20 })` takes it away by itself after
  20 seconds (1 to 600). `Say.show(url)` alone shows the image and says nothing. Each event of a call says `canShow`
  (`call.canShow`, `turn.canShow`, …): `true` in a video call on Technas Chat, `false` in an audio call, on WhatsApp and
  on a phone number, where `.show(…)` is ignored without an error. `url`: a public `https://` address (JPEG, PNG, WebP or
  GIF, 10 MB at most); the link `ctx.media.put` returns works, and the address is never written in a log. Try it:
  `(await bot.testCallSpeech("…", { canShow: true })).say.shown`, and `technas run . --call-speech "…" --can-show`.
- **The canvas: the screen of a call, drawn from your code** (0.75.0). Give `.show(…)` a `Canvas` in place of an
  address: you describe the screen in typed objects (`import { … } from "technas/canvas"`) and Technas draws it. No
  picture to make, no font to carry, no server. It needs `bot.callShow()`, like an image, and `canShow` says where it
  works.

  ```js
  import { Bot, Say } from "technas/bot";
  import { ExamPanel, ExamQuestion, Shown } from "technas/canvas";

  const bot = new Bot("examen", { fallback: "Un instant, je vous passe quelqu'un." });
  bot.callShow();                                  // this bot draws the screen of its video calls

  bot.onCallSpeech((turn) => {
    // An audio call, WhatsApp, a phone number: say it all.
    if (!turn.canShow) return new Say("Question 3 : quelle est la capitale du Togo ? 1, Lomé. 2, Accra. 3, Cotonou.");
    if (turn.text.toLowerCase().includes("fini")) {
      return new Say("C'est fini, bravo.").show(new ExamPanel("Examen fini", ["8 bonnes réponses sur 10"]));
    }
    const question = new ExamQuestion({ number: 3, total: 10, text: "Quelle est la capitale du Togo ?",
      choices: ["Lomé", "Accra", "Cotonou"], shown: Shown.TEXT, seconds: 20, elapsed: 95 });
    // The clocks and the bar move by themselves: nothing to send again.
    return new Say("Question 3.").show(question);
  });

  export const handle = bot.handle;
  ```

  `ExamQuestion` and `ExamPanel` are screens already laid out. `seconds: 20` draws the time to answer: a clock in
  seconds under « Il reste » and a bar that empties, both in alert under 7 seconds. `elapsed: 95` draws the clock since
  the start of the exam. Leave one out and it is not drawn. `Shown.TEXT` writes the question and each answer next to
  its key; `Shown.LISTEN` writes NOTHING of the question nor of the answers, only the keys (the voice says them);
  `Shown.PICTURE` shows `picture` (an `https://` address or an `Image`) and the keys, and the answers under it with
  `writeChoices: true`. The words: `ExamLabels.FRENCH`, `ExamLabels.ENGLISH`, or your own
  `new ExamLabels({ number: "Question {number} / {total}" })`. The colors: `new ExamStyle({ … })`.

  Your own screen, object by object:

  ```js
  import { Say } from "technas/bot";
  import { Align, Bar, Box, Canvas, Clock, ClockFormat, Image, Text, Weight } from "technas/canvas";

  const screen = new Canvas({ width: 720, height: 720, background: "#0F1B2D", items: [
    new Text("Votre commande", { x: 36, y: 30, size: 34, weight: Weight.BOLD, width: 648, minSize: 22 }),
    new Box({ x: 36, y: 110, width: 648, height: 94, color: "#1B2B45", radius: 20 }),
    new Text("Livraison dans", { x: 60, y: 138, size: 30, width: 360, minSize: 20 }),
    Clock.remaining(90, { x: 660, y: 138, size: 30, align: Align.RIGHT, format: ClockFormat.MINUTES }),
    new Image("https://example.com/boutique/pagne.png", { x: 36, y: 230, width: 648, height: 400 }),
    Bar.remaining(90, { x: 36, y: 668, width: 648, height: 22, color: "#F2B441", track: "#1B2B45", radius: 11,
      alertBelow: 10, alertColor: "#F26D5B" }),
  ] });
  export const answer = new Say("Voici votre commande.").show(screen, { seconds: 90 });
  ```

  `new Canvas({ width, height, background, items })`: 720 × 720 by default, each side even, from 240 to 720; 1
  to 80 objects (a circle has a radius of 1 at least), of which 4 images and 6 clocks and bars at most; 16,000 bytes once written. The objects: `Text`, `Box`,
  `Circle`, `Image`, `Clock.remaining(seconds, { … })`, `Clock.elapsed({ start, … })`,
  `Bar.remaining(seconds, { … })`, `Bar.elapsed(seconds, { … })`. A clock and a bar MOVE by themselves, second
  after second: nothing to send again. `ClockFormat.MINUTES` writes `00:05`, `ClockFormat.SECONDS` writes `5 s`
  (Technas draws the unit), `ClockFormat.NUMBER` writes `5` alone; `alertBelow: 7, alertColor: "#F26D5B"` changes the
  color under 7 seconds. A text that may be long takes `width`, `maxLines` and `minSize`: Technas wraps it, shrinks it
  down to `minSize`, then cuts it. Never place two texts side by side by guessing where the first one ends: give each
  its `width`, or anchor one `Align.LEFT` and the other `Align.RIGHT`. Only objects and constants (`Align`, `Weight`,
  `Fit`, `ClockFormat`, `Shown`): a plain object in the list, an unknown option or a free string throws a
  `ReplyError` that says what to write. `.canvas()` gives the `Canvas` of a template, to copy its `items` into yours.
  Try it: `(await bot.testCallSpeech("…", { canShow: true })).say.shown.canvas`;
  `technas run . --call-speech "…" --can-show` prints the size of the canvas and how many objects it holds, never
  its texts.
- **The caller cuts the assistant off** (0.71.0). `bot.onCallInterrupted((interrupted, ctx) => …)` (`CallInterrupted`) tells your
  code each time the caller cuts off what the assistant was saying, by speaking over it or with a key: its voice, a sentence
  of the bot, or the sound your server sends on the live stream. `interrupted.at` is the seconds since the call started. It
  never comes during the announcement of a call that is listened to. It is not a turn of the conversation: what the caller
  says next comes to `onCallSpeech` as usual. Return nothing (the usual case), a `Say` (the voice says it) or
  `new Say("…").hangup()`; nothing else is accepted there. It needs `onCallSpeech` or `calls: Calls.AI`, and neither the live
  stream nor the camera. Try it: `await bot.testCallInterrupted({ at: 12.5 })` returns a `Watched`, and
  `technas run . --call-interrupted --interrupted-at 12.5` plays it.
- **The live stream of a call, read by your server** (0.66.0). `bot.callStream({ audio: true, video: false, fps: 5 })` asks
  for the sound of the caller and, in a video call, the images of the camera, as bytes, while the call is on: a server of
  yours that transcribes, scores or records what is said. When a call is answered, `bot.onCallStart` receives `call.stream`
  (`url`, `secret`, `audio`, `video`, `fps`; `null` for a bot that declares no stream), and your code gives `url` and `secret`
  to your server, in the body of a request:

  ```js
  bot.callStream({ audio: true, video: true, fps: 5 });

  bot.onCallStart(async (call, ctx) => {
    if (call.stream) {
      await fetch("https://api.example.com/calls", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: call.stream.url, secret: call.stream.secret }) });
    }
    return new Say("Bonjour, je vous écoute.");
  });
  ```

  Your server (not the hosted bot) reads the stream with `technas/stream`, which needs no dependency:

  ```js
  import { connect } from "technas/stream";

  export async function follow(url, secret) {
    let seconds = 0;
    let images = 0;
    const stream = connect(url, secret);                 // the secret goes in Authorization: Bearer
    for await (const frame of stream) {
      if (frame.type === "audio") seconds += frame.pcm.length / 2 / stream.format.audio.rate;   // 16-bit PCM, mono, 16 kHz
      else if (frame.type === "video") images += 1;                                             // frame.jpeg: one whole JPEG
      else if (frame.type === "camera") console.log(frame.on ? "camera on" : "camera off", frame.atMs);
      else if (frame.type === "microphone") console.log(frame.on ? "microphone open" : "microphone muted", frame.atMs);
      else if (frame.type === "interrupted") console.log("the caller cut the assistant off", frame.atMs);
    }
    console.log(`call over: ${seconds.toFixed(1)} s of sound, ${images} images`);
  }
  ```

  - **The microphone of the caller** (0.70.0). A frame of type 5, `frame.type === "microphone"`, says it: `frame.on` is `false`
    when the caller muted it, `true` when it is open. Technas says the current state to each reader that connects, then
    sends one frame for each change. While the microphone is muted Technas sends no sound at all: no audio frame comes
    until a microphone frame with `on` true. That silence is the caller's, not a stream that broke. In a test,
    `await replay({ microphoneOff: [2, 3] })` mutes it from 2 s to 3 s.
  - **The caller cut the assistant off** (0.71.0). A frame of type 6, `frame.type === "interrupted"` (`Interrupted`,
    `frame.atMs`), says it each time the caller cuts off the assistant, by speaking over it or with a key: its voice, a
    sentence of the bot, or the sound your server sends. It is a moment, not a state: it is not said again to a reader that
    connects later. It comes whether the stream carries the sound of the caller or not, and never during the
    announcement. When it comes, Technas has already dropped the sound your server sent that was not played yet: stop
    sending the rest of that sentence. In a test, `await replay({ interruptedAt: 2 })` plays it at 2 s,
    `interruptedAt: [1, 2.5]` several times.
  - **The caller is always told, by Technas.** When your server really connects, the caller hears a short sound, then a
    sentence of Technas, in the language of the call: the sound (or the image) of this call is sent live to an outside
    service used by your bot. No byte leaves before the end of that sentence, nothing is said for a stream nobody reads,
    and another sound says when your server leaves. `announce: "…"` is obsolete: accepted with
    a warning, never said; your bot can speak in its greeting. In Technas Chat, a red band stays on the screen of everyone in the call, with a button that stops
    the stream without ending the call. In short, the announcement is mandatory: if it cannot be said, nothing is streamed.
  - **One client per call** (0.83.0). The first one that shows the secret keeps the place; any other is refused (`StreamTaken`),
    even after the first left. After a cut, call `connect(url, secret)` again from the same process: the package shows the
    resume token it received (`stream.resumeToken`; `connect(url, secret, { resume: token })` from another process), and the
    caller is not told twice. When a person stops the stream, the loop ends, `stream.stopped` is `true`
    (`stream.stoppedBy`: `"person"` or `"bot"`), and connecting again throws `StreamStopped`.
  - **Your bot is told too** (0.83.0). `bot.onCallStream` receives a `CallStreamChange`: `change.state`
    (`CallStreamState.CONNECTED`, `DISCONNECTED`, `REFUSED`, `STOPPED`), `change.reason` (`CallStreamEnd`),
    `change.duration`, `change.resumed`. What it returns is said after the sentence of Technas, and neither replaces nor
    delays it. `change.stream.close()`, like `call.stream.close()` and `turn.stream.close()`, ends the stream:

    ```js
    import { CallStreamState, Say } from "technas/bot";

    bot.onCallStream((change, ctx) => {
      if (change.state === CallStreamState.REFUSED) change.stream.close();     // someone else has the secret
      if (change.state === CallStreamState.STOPPED) return new Say("D'accord, je continue sans transmettre l'appel.");
      return null;
    });
    ```

    Try it: `await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 })`, or `technas run . --call-stream-state stopped`.
  - At least one of `audio` and `video`; `fps` is the images a second, 1 to 15. `call.stream.video` is `true` only in a
    video call on Technas Chat whose caller agreed that the bot sees the camera; otherwise no image is sent. Needs
    `onCallStart`, and `onCallSpeech` or `calls: Calls.AI`. Not open on every Technas yet: where it is not, the deploy is
    refused.
  - The secret is never shown: `console.log`, `String`, `JSON.stringify` and `ctx.log` write `***`, and `technas run` hides
    it. It travels in the header `Authorization: Bearer` of the WebSocket, followed by the secret, never in an address;
    `connect(url, secret)` refuses an address that holds it, and an address that is not `wss://`.
  - `connect(url, secret)` yields `Audio` (`frame.pcm`), `Video` (`frame.jpeg`), `Camera` and `Microphone` (`frame.on`) and `Interrupted` frames, each with
    `frame.type` and `frame.atMs` (milliseconds since the call started), until the call ends; `stream.format` is the first
    message of the stream (`audio.rate`, `audio.frameMs`, `video.fps`); `StreamRefused` means an unknown or finished stream
    or a wrong secret. On a real call: `call.stream` can be `null` even for a bot that declares a stream; the sound
    starts after the announcement (its first instant is above 0); a `Camera` frame says the current state, said again
    to each new reader; nothing is kept for a reader that connects late; a refused connection means no stream for this
    call, never retry it in a loop. One client per call, the first one. A reader too slow
    loses frames, the images first. `decode(bytes)` reads one frame with no network (5 bytes: the type, then the
    milliseconds since the call started, big-endian; then the payload), `encode(frame)` writes one.
  - The sound and the images show a person: never log them, keep them no longer than you need.
  - Try it without a call: `technas run . --call-stream` plays `onCallStart` with a stream served on this machine, in the
    very format of Technas (`--stream-audio hello.wav` replays a WAV file, 16-bit PCM, mono, 16,000 Hz, else silence;
    `--stream-video face.jpg` repeats a JPEG; `--stream-seconds 10`; `--stream-port 8788`). In a test,
    `const played = await replay({ audio: "hello.wav", video: true, seconds: 2 })` serves the same and gives `played.url`
    and `played.secret` (`await played.close()` when done); `await bot.testCallStart()` offers an address that nothing
    serves.
  - **Your server may also talk and show images in the call** (0.69.0), on the same connection.
    `bot.callStream({ sendAudio: true })`: the sound your server sends is played as the voice of the assistant.
    `bot.callStream({ sendVideo: true })`: its images are shown as the video of the assistant, in a video call on
    Technas Chat only. `call.stream.send` (`.audio`, `.video`) says what Technas grants for each call, and
    `stream.format.send` says it again on the connection (`null` for what is not taken); both are `false` for a
    bot that declares neither.

    ```js
    bot.callStream({ sendAudio: true });                 // your server listens AND talks
    bot.callStream({ audio: false, sendAudio: true });   // your server only talks: audio: false, in full
    ```

    ```js
    const stream = await connect(url, secret).open();
    await stream.sendAudio(pcm);                         // 16-bit PCM, mono, 16,000 Hz, any length from 20 ms
    await stream.sendVideo(jpeg);                        // one whole JPEG, 300,000 bytes at most
    await stream.flush();                                // drop the sound not played yet
    ```

    ```js
    bot.callStream({ sendAudio: true, interruptible: false });   // your sound keeps playing when the caller cuts in
    ```

    - **`audio` is `true` when you leave it out**, with `sendAudio` too: the bot then listens to the caller, and
      the call opens with the announcement. A bot whose server only talks writes `audio: false` in full: nothing
      is listened to, nothing is announced, and `call.stream` is `null` on a call where nothing is granted.
    - `stream.sendAudio(pcm)`: 640 bytes (20 ms) at least, an even number of bytes, as long as you like. A longer
      buffer is cut for you in frames of 20 ms (the last one carries what is left) and sent at the pace of a
      call, one second ahead at most: Technas drops, without a word, what comes faster than 1.5 times the pace
      of a call with 3 seconds ahead. One `sendAudio` at a time.
    - `stream.sendVideo(jpeg)`: one whole JPEG (it starts with `FF D8`), 300,000 bytes at most, 15 a second at
      most; Technas brings it down to 640 pixels. Two seconds without an image and the face of the assistant
      comes back.
    - `stream.flush()` drops the sound sent and not played yet. It stops a `sendAudio` in progress and takes
      with it the sound that waits at Technas: sound sent right before a flush may never be played.
    - **When the caller cuts in** (0.71.0), Technas drops by itself the sound you sent that was not played yet, and
      your reader receives an `interrupted` frame: stop sending the rest of that sentence, or it is played after
      the cut. `bot.callStream({ sendAudio: true, interruptible: false })` changes that: the caller speaking does
      not drop your sound, which keeps playing; the `interrupted` frame still comes, and `stream.flush()` still
      drops the sound when your server decides. `interruptible: false` without `sendAudio: true` is refused.
    - What Technas would not take is refused on your server, before anything is sent, with a `StreamError`:
      `not_granted` (this stream does not take it for this call), `invalid_frame` (half a sample, less than
      20 ms, not a JPEG, an image too big), `closed`.
    - What you cannot count on: the very first frames can be lost (nothing is kept before the voice of the call
      is there, nor while your own connection comes back); sound sent while the assistant says something else
      waits for the end of its sentence, 3 seconds at most; the sound stops when the caller cuts in
      (unless `interruptible: false`). Of all this Technas tells your server one thing only: the cut, with the
      `interrupted` frame.
    - Try it without a call: for a bot that declares `sendAudio` or `sendVideo`, `technas run . --call-stream`
      takes what your server sends with the bounds of Technas, plays none of it and counts it (`received`:
      seconds of sound, images, flushes, ignored, sent too fast). In a test,
      `replay({ sendAudio: true, sendVideo: true })` then `played.receivedAudioFrames`, `played.receivedImages`,
      `played.receivedFlushes`, `played.receivedIgnored` and `played.receivedDropped`.

#### A menu with sub-menus

[The guide, in French](https://github.com/Technas-Organization/technas-python/blob/main/docs/un-menu-en-10-lignes.md), with an example for Python and Node. You write the tree and what each choice does; the same tree answers messages (buttons, or a list beyond 3 choices, on
every channel) and calls:

```js
import { Bot } from "technas/bot";
import { MenuTree, Option } from "technas/menus";

const bot = new Bot("boutique");
bot.menu(new MenuTree("Que voulez-vous faire ?", [
  new Option("Nos horaires", (pick) => "Nous ouvrons de 8 h à 18 h."),
  new Option("Mes commandes", new MenuTree("Laquelle ?", [
    new Option("La dernière", (pick) => "Elle part demain.", { afterSilence: 5 }),
    new Option("La précédente", (pick) => "Elle est livrée.")])),
]), { calls: true });
export const handle = bot.handle;
```

On a call: each choice announced as soon as the key is pressed, `*` to hear the menu again, `0` to go back, a key stops
the voice, a goodbye when nobody answers. `afterSilence: 5`: that option is chosen by itself after 5 seconds. Your
function returns a string (then the way back to the menu), nothing (the same menu), a `MenuTree`, a `Reply` or a `Say`.
Every rule is a setting: `calls: new CallSettings({ spoken: true, silence: 15, readings: 3, repeat: "*", back: "0" })`;
`null` turns a rule off, and saying the choice (`spoken`) is off until you ask. Texts per language, options per person
(`new MenuTree("…", (ctx) => [...])`), your own handlers beside it. `technas menus record . --voice marin --base-url
https://media.example.com/menus` records the menus once, listens to each file again, and writes `menus.json` for
`Recordings.load(…)`: no AI is spent to read them. For a call alone, without a tree: `Menu` and `MenuChoice`, in `technas/bot`.

**Invite the caller to say the name of a choice** (0.54.0). `new CallSettings({ spoken: true, sayLabels: true })`, or
`new Menu(…, { sayLabels: true })`, reads « Dites « le bilan », ou faites le 2. » instead of « Pour le bilan, faites le 2. ».
On the phone a word of one syllable ("un") is often misheard; a name rarely is. Keys and numbers are accepted as before. Put in
`words` what a caller really says, never the same word for two choices:

```js
new Option("Le test", start, { said: "le test à l'oreille", words: ["à l'oreille"] })
new Option("Les deux", both, { said: "les deux", words: ["les deux ensemble"] })
```

`new MenuPhrases({ sayOption: "Dis « {label} », ou tape {key}." })` writes the invitation your way. Off by default.

#### Keys pressed during a call

A caller may press the keys of the phone instead of speaking: a menu choice, an order number.
`bot.onCallKeys` receives them, and returns what the voice says, as `onCallSpeech` does.

```js
import { Bot, KeysEnd, Say } from "technas/bot";

bot.onCallKeys((turn, ctx) => {
  // The menu the voice reads: for an order, 1; or your order number, then #.
  if (turn.keys === "1") return new Say("Votre numéro de commande, puis dièse.");
  if (turn.end === KeysEnd.TERMINATOR && turn.digits) return new Say(`La commande ${turn.digits} part demain.`);
  return new Say("Pour une commande, le 1 ; ou votre numéro de commande, puis dièse.");
});
```

| `turn` | What it holds |
|---|---|
| `.keys` | The keys, in order, among `0-9`, `*` and `#`: `"1234"`. The `#` that ends them is not in it; a `#` alone gives `""` |
| `.end` | How they ended: `KeysEnd.TERMINATOR` (the caller pressed `#`), `KeysEnd.TIMEOUT` (3 seconds without a key) or `KeysEnd.MAX` (32 keys) |
| `.digits` | The digits only, without `*` and `#` |
| `.turn`, `.elapsed` | The same counter as the spoken turns, and the seconds since the call started |

- The keys are asked for only when the bot has `onCallKeys`. Without it nothing changes: a key pressed is ignored.
- With `calls: Calls.CODE` (or nothing) it needs `onCallSpeech`. With `calls: Calls.AI` it goes alone: our AI
  answers the words, your code answers the keys, and our AI says your sentence.
- **One key, at once** (0.44.0): `bot.keypad(new Keypad({ maxKeys: 1 }))` (`import { Keypad, KeySound } from "technas/bot"`): the
  entry reaches `onCallKeys` as soon as this key is typed, for a menu or a quiz, without 3 seconds of silence.
- **A key is confirmed by a sound**, before your code is called: `new Keypad({ maxKeys: 1, sound: KeySound.SOFT })` chooses it among
  `KeySound.CLICK` (the default), `SOFT`, `RISING` and `NONE` (no sound).
- A key may be a code or a card number: never write `turn.keys` in the logs. Technas never writes them in its own.
- When `onCallKeys` crashes or is too slow, the voice says the `fallback`, as for `onCallSpeech`.
- `technas run . --call-keys 1234 [--keys-end timeout]`, the same with `technas invoke`, `/keys 1234` in `technas chat`,
  and `bot.testCallKeys("1234", { end: KeysEnd.TERMINATOR })` in your tests. A run shows `Caller › [keys] 1234 #`.

**Personas: the person picks who talks** (0.46.0).

```js
import { Bot, Persona, Preload, Reply, Voice, Warmth } from "technas/bot";

bot.personas(
  new Persona("camille", "Camille", { tone: "Warm and patient.", voice: Voice.CEDAR, pace: 0.8, warmth: Warmth.WARM }),
  new Persona("max", "Max", { tone: "Direct." }),
  { default: "camille" });

bot.onMessage((message, ctx) => (ctx.choosePersona(message.choice)
  ? Reply.text(`${bot.personaOf(ctx).name} it is.`)
  : bot.personaQuestion("Who should talk with you?")));          // one button per persona, a list beyond 3
```

- Technas applies the persona of each person by itself: its tone is added to the instructions of the AI (in writing, on a call,
  in `say.live`), its voice, pace and warmth are the voice of the call. No AI call is added. 1 to 8 personas.
- The pick is kept in the profile. `ctx.persona` is the id, `ctx.persona = "max"` changes it, `ctx.persona = null` forgets it. On a
  call, `return bot.personaMenu("Who should talk with you?", { language: Language.EN }).say()` reads one key per persona, and
  `bot.personaForKey(entry.keys)` gives the persona of the key.
- The voice is chosen when the call is answered: a pick made during a call counts from the next one. With `{ live: true }`, the
  way of speaking changes at once (the voice and the pace stay). `manner: "Icy and polite."` writes it in your own words.
- `bot.preload(new Preload("memory", { by: "student" }))`: Technas reads the caller's documents of that collection while the call
  opens (`by`: the field that holds their phone). `ctx.preloaded("memory")` is the list in a call handler, or null: read `ctx.db`.

#### Two ways to answer the phone: your code, or our AI with your tools

| | `calls: Calls.CODE` (or nothing) | `calls: Calls.AI` |
|---|---|---|
| Who answers each turn | Your code: `bot.onCallSpeech` returns the sentence the voice says | Our AI: it leads the call and calls the tools of the bot |
| What you write | `onCallSpeech`, and `onCallStart`, `onCallEnd` if you want | `bot.tool(…)` and `bot.instructions("…")`; no `onCallSpeech` |
| Choose it when | Every sentence must be yours: a script, a menu, a fixed path | The caller asks freely and the answer is in your tools: an order, a price, a slot |

```js
import { Bot, Calls, t } from "technas/bot";

const bot = new Bot("accueil", { calls: Calls.AI, timeout: 5 });

bot.instructions("Vouvoie toujours. Ne promets jamais une date de livraison.");
bot.tool("etat_commande", {
  description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro de la commande") },
}, async ({ numero }, ctx) => ({ numero, etat: "expédiée" }));

export const handle = bot.handle;
```

- The tools are declared once, for writing and for voice: the same `bot.tool`, called with the same checked arguments.
- The same guard runs: `bot.onToolCall` decides before each tool call. During a call `call.text` is what the caller said.
- `bot.instructions` are ADDED to the instructions of Technas for the voice, as in writing. They never replace them.
- A link a tool returns (`new ToolResult(…).link(…)`) leaves on WhatsApp during the call.
- Our AI hands the caller to your team by itself when it cannot help (see "Hand-offs to your team").
- `bot.onCallStart` (your greeting), `bot.onCallKeys` and `bot.onCallEnd` stay possible. `bot.onCallSpeech` is refused: nobody would call it.
- A call is counted on the AI balance of your account, as writing is, within the same daily limit. When the AI is off,
  or the balance is empty, the voice says the `fallback` of the bot and hangs up, and your team is told as for a failure.
- The limits: 8 tools at most, the same as in writing (our hand-off to your team comes on top), at least one tool or
  instructions, 6 seconds per tool, 40 tool calls per call, keys pressed included (past it, our AI answers with what it has).
- On your machine: a tool is played with `technas run . --tool etat_commande --arg numero=42`, or `bot.testTool(name, args)`
  in your tests. The voice itself is not simulated. `technas check` says who answers: `calls   our AI answers the phone with your 1 tool and your instructions`.

When your code is slow or crashes, Technas decides, and the caller never hears silence:

| What fails | What happens |
|---|---|
| `onCallStart` | The voice says the greeting of Technas (« Bonjour, je vous écoute. », or in English by the country of the number) |
| `onCallSpeech` or `onCallKeys` | The voice says the `fallback` of the bot, and the call goes on |
| `onCallSpeech` or `onCallKeys`, twice in a row | The voice says the `fallback` and hangs up; `onCallEnd` receives the reason `"error"` |
| `onCallEnd` | Nothing is sent: the call is already over |

#### Phone calls

A bot can also pick up on a real phone number. The call reaches the same four handlers, and `call.channel` says where it
takes place:

```js
bot.onCallStart((call, ctx) => (call.channel === Channel.PHONE      // Channel.WHATSAPP, Channel.TECHNAS_CHAT
  ? new Say("Bonjour, vous êtes bien chez Awa Couture.")
  : new Say("Bonjour !")));
```

- `channel` is on `CallStart`, `CallTurn`, `CallKeys` and `CallEnd`. An older Technas does not say it: `Channel.WHATSAPP`.
- Nothing to declare: `new Bot(name, { channels: [Channel.PHONE] })` is refused, `channels` lists where people WRITE.
- Nothing can be written to the person during a phone call: no text, link or file. Say it, or write after the call
  when you know the person elsewhere.
- `call.sender` is the number of the caller, digits only, or `tel-anonyme-…` (then a fingerprint) when the number is hidden.
- After your greeting, Technas itself says that an automatic assistant is speaking.
- The numbers of your account: `const { numbers } = await t.phone.numbers.list()` (each has `number`, `"+33189310788"`,
  and `mode`, `NumberMode.SHARED` for a number lent by Technas or `NumberMode.OWN` for yours;
  `import { NumberMode } from "technas/phone"`), or `technas phone` (`--json` for the same data). A Technas that does not
  serve phone numbers yet throws `PhoneError` (`not_found`).
- Technas gives a number to an account for now: there is no call to ask for one. Without a number, the list is empty.
- Try it: `bot.testCallStart({ channel: Channel.PHONE })`, the same on `testCallSpeech`, `testCallKeys` and `testCallEnd`;
  `callStartEvent({ channel: Channel.PHONE })` for `invoke`.

### Answer now, come back later

Some work takes longer than one answer may (a report, a check at a partner). The bot answers at once,
and asks Technas to call it back: `ctx.later({ after, data })` in a handler of written messages, then
`bot.onDue`. Your server knows how to call back when it is done? Prefer `ctx.callback`, below.

```js
import { Bot, Reply } from "technas/bot";

const bot = new Bot("bilan", { fallback: "Un conseiller vous répond dans un instant." });

bot.onMessage((message, ctx) => {
  const job = startReport(message.sender);                   // your server starts the job and gives its id
  ctx.later({ after: 30, data: { job }, key: "bilan" });     // call back in 30 s, with this data
  return Reply.text("Je m'en occupe, je vous écris dès que c'est prêt.");
});

bot.onDue(async (due, ctx) => {
  const result = await readReport(due.data.job);             // due.data: what ctx.later gave
  if (result === null) {                                     // not ready: look again later
    ctx.later({ after: 30, data: due.data, key: "bilan" });  // the same key: ctx.cancel("bilan") still works
    return undefined;                                        // nothing: nothing is sent
  }
  if (!due.canReply) {                                       // nothing can leave now
    ctx.state.report = result;                               // the memory is kept: give it at the next message
    return undefined;
  }
  return Reply.text(`Votre bilan est prêt : ${result}`);
});

export const handle = bot.handle;
```

- **`ctx.later({ after, data, key })`**: `after` is a number of seconds, whole, from 5 seconds to 24 hours.
  `data` is an object, a list, a text, or an object of your own class, written with its own fields as
  in `ToolResult`: 4,096 bytes of JSON at most. 3 calls per answer. It works in `bot.onMessage`,
  `bot.onMedia`, `bot.onChoice`, the turns of a call (`bot.onCallStart`, `bot.onCallSpeech`,
  `bot.onCallKeys`), `bot.onDue` and `bot.onCallback`, and gives back the `Later`. A mistake throws at the
  call, never when the answer leaves; so does `ctx.later` in a bot without `bot.onDue`.
- **A key names it**: a short text, 1 to 64 characters among `A-Z a-z 0-9 _ . : -`. A new reminder
  under the same key REPLACES the one waiting for this person. `ctx.cancel("bilan")` cancels what waits
  under that key, `ctx.cancel()` everything that waits for this person (reminders and return addresses,
  this bot only, 20 keys per answer). It works where `ctx.later` works; the cancellation is read first,
  so a `ctx.later` of the same answer is kept.
- **`bot.onDue` receives a `Due`**: `.data`, `.key`, `.attempt` (1 for the reminder a message asked, then
  2, 3…), `.retry`, `.task`, `.canReply`, `.blocked` (`Blocked.WINDOW_CLOSED`,
  `Blocked.HANDED_OVER` or `null`), `.replyWindow` and `.late` (seconds), `.origin` (the message that
  started it: `.quote(due.origin)` shows the answer under it), the person (`.sender`, `.name`,
  `.country`), and `ctx.state` as for a message. It answers like `bot.onMessage`: texts, files,
  choices, a hand-off, or nothing to send nothing. It may call `ctx.later` again.
- **When the code fails, Technas plays it again, 2 times at most**, after 30 seconds then 2 minutes
  (`due.retry` is 1, then 2), and only when nothing left: never the same message twice. After 3
  failures, the reminder is lost. Write the work so that doing it again does no harm.
- **A chain** (a reminder that asks another) lives 24 hours and 100 reminders at most from the message
  that started it. The shortest delay grows: 5 seconds up to the 10th, 30 seconds up to the 30th, 60
  seconds after (Technas pushes a shorter one back). To give up, count the time: keep when the job
  started in `data`.
- **Nothing is sent when WhatsApp's 24 hours are over or your team has the conversation**
  (`due.canReply` is `false`, `due.blocked` says which). The bot still runs, and the memory is kept
  (`ctx.state`): keep the result there and give it at the next message.
- **During a voice call too**: see [Keep the caller on the line](#keep-the-caller-on-the-line). Not in
  a tool, `bot.onCallEnd` or a step into the AI.
- 3 reminders wait at the same time per person and 20 per account (adjustable by Technas for your
  account). Past them, the new one is refused, the journal of the bot says so, and the messages of the
  answer still leave.
- Never wait with a pause in the code: one run has 30 seconds at most.

Try it with no wait: `const turn = await bot.testMessage("bilan")` gives `turn.later` (what was asked),
then `await bot.testDue(turn.later[0].data)` plays it (`{ attempt: 2, key: "bilan", retry: 1, canReply:
false, blocked: Blocked.HANDED_OVER, state, now }`) and gives `.reply`, `.sent`, `.state`, `.later`,
`.cancelled`. In the terminal:
`technas run . --message "bilan"` prints the reminder asked and the line that plays it,
`technas run . --due '{"job": "a1"}' [--attempt 2] [--key bilan]` (also on `technas invoke`, where a reminder asked
during a try is not kept). In `technas chat`, a reminder plays by itself after its delay, and `/due`
plays it at once. `technas init --more` shows a long job, its cancellation, and their tests.

### A server that calls back

Some servers know how to call back when their work is done (a document written by a partner, a check
that takes minutes). The bot hands them a return address with `ctx.callback({ expires, data })`,
answers at once, and `bot.onCallback` receives the result. Choose `ctx.later` when your server cannot
call back (the bot goes and looks itself), `ctx.callback` when it can.

```js
import { Bot, Reply } from "technas/bot";

const bot = new Bot("document", { fallback: "Un conseiller vous répond dans un instant.", network: ["api.example.com"] });

bot.onMessage(async (message, ctx) => {
  const job = ctx.callback({ expires: 3600, data: { modele: "attestation" }, key: "document" });
  await orderDocument(job.url);                              // in the body of your request, never in an address
  return Reply.text("Je m'en occupe, je vous envoie votre document dès qu'il est prêt.");
});

bot.onCallback((result, ctx) => {
  if (result.expired) {                                      // nobody called the address in time
    return Reply.text("Cela n'a pas abouti. Réessayez plus tard.");
  }
  if (!result.canReply) {                                    // nothing can leave now: keep it for the next message
    ctx.state.document = result.body.lien;
    return undefined;
  }
  return Reply.text(`Votre document est prêt : ${result.body.lien}`);
});

export const handle = bot.handle;
```

What the server of your partner sends, once, before the address expires:

```
POST https://bot.technas.fr/fonctions/retours/hUE_…        (job.url)
Content-Type: application/json

{"lien": "https://example.com/d.pdf"}
```

| Technas answers | When |
|---|---|
| `202` `{"ok": true}` | taken: `bot.onCallback` is called with this body |
| `400` | the body is not JSON: the address still waits |
| `401` | a signed address (`signed: true`) without its right signature |
| `403` | the call never reached Technas: Cloudflare refuses `urllib` of Python without its own `User-Agent`. Send any name of yours |
| `404` | the address is unknown, expired, cancelled or already used (the same answer for all): do not try again |
| `413` | the body weighs more than 16 KB |
| `429` | too many calls (10 a minute per address): wait for `Retry-After` |
| `503` | Technas cannot take it right now: wait for `Retry-After` |

Keep `job.url` like a secret: whoever knows it can hand in a result, once, until it expires, and only to
the code of this bot (never to the person).

As an option, the body can be signed: `ctx.callback({ …, signed: true })` also gives `job.secret`, and
the server of your partner adds `X-Technas-Signature: sha256=<hex of the HMAC-SHA256 of the raw body,
keyed with job.secret>`. In Python:

```python
import hashlib, hmac, json, urllib.request

body = json.dumps({"lien": "https://example.com/d.pdf"}).encode()
signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
urllib.request.urlopen(urllib.request.Request(url, data=body, method="POST", headers={
    "Content-Type": "application/json", "X-Technas-Signature": signature,
    "User-Agent": "my-server/1.0"}))
```

In Node:

```js
import { createHmac } from "node:crypto";

const body = JSON.stringify({ lien: "https://example.com/d.pdf" });
const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
await fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json", "X-Technas-Signature": signature } });
```

`await callbackSignature(job.secret, body)` (in `technas/bot`) gives the same value, for your tests.

- **`ctx.callback({ expires, data, key, signed })`** gives a `Callback`: `.url`, `.expires`, `.data`,
  `.key`, `.signed`, `.secret` (`null` unless signed). `expires` is whole seconds, from 30 seconds to 24 hours (3600 when left out);
  `data` is 4,096 bytes of JSON at most, given back in `result.data`. 2 calls per answer. It works in
  `bot.onMessage`, `bot.onMedia`, `bot.onChoice`, the turns of a call, `bot.onDue` and `bot.onCallback`.
  A mistake throws at the call; so does `ctx.callback` in a bot without `bot.onCallback`.
- **The address is the secret**: put it in a body, never in an address. `console.log(job)`,
  `JSON.stringify(job)` and `ctx.log` write it `…/***`, and never show `job.secret`. `key` works as for
  `ctx.later`: a new address under the same key replaces the old one (which then answers `404`),
  `ctx.cancel(key)` cancels it.
- **One call per address.** A second call gets `404`. Nobody called before it expires:
  `bot.onCallback` is called once with `result.expired` (`result.body` is `null`).
- **`bot.onCallback` receives a `CallbackResult`**: `.body` (the JSON received, or `null`), `.data`,
  `.key`, `.expired`, `.received`, `.expires`, `.attempt`, `.retry`, `.canReply`, `.blocked`, `.replyWindow`,
  `.origin`, the person, and `ctx.state`. It answers like `bot.onDue`, or nothing to send nothing, and may
  call `ctx.later`, `ctx.callback` and `ctx.cancel` again. When the code fails, it is played again as a
  reminder is (`result.retry`, the body received is kept).
- **Nothing is sent when WhatsApp's 24 hours are over or your team has the conversation**
  (`result.canReply` is `false`): `ctx.state` is kept.
- 3 addresses wait at the same time per person and 20 per account (adjustable by Technas for your
  account); the address expires within the 24 hours of its chain. Past them, the new one is refused,
  the journal of the bot says so, and the messages of the answer still leave.

Try it with no server: `const turn = await bot.testMessage("document")` gives `turn.callbacks` (on this
machine the address is on `example.com`), then `await bot.testCallback({ lien: "…" }, { data:
turn.callbacks[0].data })` plays the call (`{ expired: true, key, retry, canReply: false, state }`) and gives
`.reply`, `.sent`, `.state`, `.later`, `.callbacks`. In the terminal:
`technas run . --callback '{"lien": "…"}' --data '{"modele": "attestation"}'`, or `--callback --expired`
(also on `technas invoke`). In `technas chat`, `/callback BODY_JSON` plays the call and `/callback` alone
the expiry.

### Hear what became of a message: `.track`, `bot.onStatus`

Meta tells whether a message was sent, delivered, read, or failed. Ask for it on the replies that
matter: `.track(key)`, and `bot.onStatus` hears what became of the LAST message of that reply.

```js
import { Bot, Reply, StatusKind } from "technas/bot";

const bot = new Bot("quiz", { fallback: "Un souci, réessayez." });

bot.onMessage((message, ctx) => Reply.text("Question 1 : combien font 3 × 4 ?").track("q1"));

bot.onStatus([StatusKind.READ, StatusKind.FAILED], (status, ctx) => {   // only these: fewer calls
  if (status.read) ctx.state.readAt = status.at.getTime();              // thinking time starts here, when it comes
  else if (status.failed) ctx.log("q1 did not arrive:", status.errorCode);
});

export const handle = bot.handle;
```

- **`read` may never come**: a person who turned read receipts off sends `delivered`, never `read`.
  Never wait for it, never make it a condition: measure from `status.sentAt` when it is missing.
- **`Status`**: `.kind` (`StatusKind.SENT`, `DELIVERED`, `READ`, `FAILED`), `.key`, `.messageId`,
  `.at` (when Meta saw it, a `Date`), `.sentAt`, `.errorCode` and `.errorTitle` (on `FAILED`), `.read`,
  `.failed`, the person. Each status comes once, in the order Meta sends them (not always sent,
  delivered, read).
- **It answers nothing**: the handler returns nothing and may only change `ctx.state`.
- `.track(key)` works on the replies of `bot.onMessage`, `bot.onDue` and `bot.onCallback`; a `key` is
  1 to 64 characters among `A-Z a-z 0-9 _ . : -`. Without `bot.onStatus`, `.track` throws when the
  answer leaves. `bot.onStatus` needs `bot.onMessage`. With no kind listed (`bot.onStatus(handler)`),
  the four come.
- **`ctx.replyWindowUntil`**: in a message, a reminder, a return address or a status, until when a
  free message may still go to this person (a `Date`), `null` once closed. `due.replyWindow` still says
  how many seconds are left.

Try it with no network: `(await bot.testMessage("…")).reply.tracked` is the key, then
`await bot.testStatus(StatusKind.READ, { key: "q1" })` plays a status (`at`, `sentAt`, `errorCode`,
`state`…) and gives `.state`, `.logs` and `.wire`. In the terminal: `technas run . --status read --key q1`
(also on `technas invoke`).

### Every day at 8, every Monday: `bot.onSchedule`, `ctx.send`

The bot does something at a fixed time, with nobody writing first: a report, cleaning `ctx.db`, a
message to the people who signed up. (Something to do after a message of ONE person: `ctx.later`.)

```js
import { Bot, Reply, Schedule, TimeOfDay, Timezone, Weekday } from "technas/bot";

const bot = new Bot("mot_du_jour", { timezone: Timezone.AFRICA_LOME });

bot.onMessage(async (message, ctx) => {
  await ctx.db.collection("students").insert({ number: message.sender });
  return Reply.text("C'est noté.");
});

bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8) }), { name: "morning" }, async (run, ctx) => {
  for (const student of await ctx.db.collection("students").find()) {
    ctx.send(student.data.number, Reply.text("Le mot du jour : persévérance."));
  }
});

export const handle = bot.handle;
```

- **Schedules**: `Schedule.daily({ at: TimeOfDay.at(8) })`, `Schedule.weekly(Weekday.MONDAY, { at:
  TimeOfDay.at(9) })`, `Schedule.monthly(1, { at: TimeOfDay.at(7) })` (1 to 28), `Schedule.hourly({
  minute: 30 })`, `Schedule.cron("0 8 * * 1-5", { timezone: Timezone.AFRICA_LOME })` (five fields,
  numbers only, 0 or 7 = Sunday). Without `timezone`: the one of the bot. `schedule.nextRuns({ count:
  3 })` gives the next times. A schedule written wrong throws a `ScheduleError` when it is built.
- **The name of a task** is `{ name }`, or the name of the function when it has one
  (`bot.onSchedule(schedule, async function morning(run, ctx) { … })`): 1 to 32 of `a-z 0-9 _`.
  `bot.schedules` lists them.
- **`ScheduledRun`**: `.name`, `.scheduled` (a `LocalTime` in the time zone of the task: `.hour`,
  `.isoDate`, `.date`), `.late` (a `Duration`), `.retry`, `.id` (the same for the tries of one run).
  The handler returns nothing. `ctx.db`, `ctx.settings` and the secrets work; `ctx.state` does not
  (nobody is behind a run): keep what you need in `ctx.db`.
- **Writing from a task: only inside the 24 hours.** `ctx.send(number, reply)` (digits with the country
  code, one message per person and per run, never `Reply.handoff`) leaves ONLY for a person who wrote
  to this account less than 24 hours ago, from the number they wrote to. Past that, WhatsApp asks for a
  template approved by Meta, which hosted bots do not send yet: nothing leaves, and `technas logs`
  counts them, without their numbers.
- Technas plays each run **once**, whatever the number of its servers; a run that fails is played
  again 2 times (30 s then 2 min, `run.retry`), then lost; a run missed by more than an hour is not
  caught up. Each run is written in `technas logs` (`schedule.run`) and is a call of the bot, counted
  and charged like any other.
- **Limits**: 5 tasks per bot, 15 minutes at least between two runs of a task (`bot.onSchedule` throws
  otherwise), 50 people per run (`ctx.send` throws past it).
- **Try it**: `await bot.testSchedule("morning")` gives `.run`, `.sends`, `.logs` and `.wire` (`{ at,
  retry, late }`); `technas run . --schedule morning` plays it here (`--schedule` alone: the only task
  of the bot); `technas invoke my_bot --schedule morning` plays it in production now, and the next run
  stays where it is.

### Settings changed without deploying: `Setting`, `ctx.settings`

A value the owner changes from the terminal or the Console, read by the code at each event: no new
version, no deploy.

```js
import { Bot, Reply, Setting } from "technas/bot";

const bot = new Bot("anglais", { settings: [
  new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc", description: "The images of the test" }),
  new Setting("questions", { default: 20 }),                // a number: its type is the one of default
] });

bot.onMessage((message, ctx) => {
  const colour = ctx.settings.images === "couleur";         // always the value set now, else the default
  const count = ctx.settings.get("questions", 20);
  return Reply.text(`${count} questions, images ${colour ? "en couleur" : "en noir et blanc"}.`);
});

export const handle = bot.handle;
```

```bash
technas settings list anglais                 # each setting: type, choices, default, value now
technas settings set anglais images couleur   # the next event carries it
technas settings unset anglais images         # back to the default
```

- **Declared, then set**: `new Setting(name, { default, choices, description })`. The type is the one
  of `default` (a text, a number, `true`/`false`); `choices` lists the values allowed. Technas checks
  every value against the version in service: an unknown setting or a value not allowed is refused
  (`invalid_function`), and nothing changes. A value a new version no longer allows gives the default.
- **Every event carries them**: messages, choices, files, tools, calls, AI steps, reminders, return
  addresses, statuses. `ctx.settings` is a frozen `Settings`: `ctx.settings.images`, or
  `ctx.settings.get("images", "noir_et_blanc")` (the second value for a setting the bot does not
  declare), `ctx.settings.has("images")`. A setting cannot be called `get`, `has` or `constructor`.
- **Not a secret**: a setting is shown in the Console and in `technas settings list`. A key goes in
  `technas secrets set`.
- From code: `t.functions.settings.list(name)`, `.set(name, "images", "couleur")`, `.unset(name,
  "images")`, `.put(name, { images: "couleur", questions: null })` (`null`: the default), each
  returning the settings (`name`, `type`, `choices`, `default`, `value`, `isSet`). In the Console: one
  line per setting of each hosted bot.
- 20 settings per bot, 20 choices each, a text of 500 characters at most.

Try it with no network: `await bot.testMessage("…", { settings: { images: "couleur" } })` (every
`bot.test…` takes `settings`; an unknown setting or a value not allowed throws `SettingError`). In the
terminal: `technas run . --message "…" --setting images=couleur` (also on `technas chat`).

### What the bot keeps of a person: `ctx.profile`

`ctx.state` is the memory of a conversation, forgotten a day after the last message. `ctx.profile` is what
must stay: the level of a student, their language, their reminder choice. One object per person and per
bot, with no end date, that the code changes in place.

```js
bot.onMessage((message, ctx) => {
  const language = ctx.profile.get("language", "fr");     // what the bot kept of THIS person
  if (message.text === "B1") ctx.profile.level = "B1";     // kept as soon as the handler returns
  if (message.text === "forget me") ctx.profile.clear();   // erased
  return Reply.text(`Level ${ctx.profile.get("level", "to test")}, in ${language}.`);
});
```

- **Kept only when it changed**, when the handler returns. 4,096 bytes of JSON at most: beyond,
  `ProfileError` gives the size and the limit. Every event with a person carries it (messages, choices,
  files, tools, calls, AI steps, reminders, callbacks, statuses); a web request has none.
- `get` and `clear` are methods: `JSON.stringify` and `Object.keys` leave them out, and a key named
  `get` or `clear` throws `ProfileError`. `ctx.profile = { level: "B1" }` replaces everything.
- **Not for sensitive data**: no health, no password, no card number. A level, a language, a choice;
  the rest in your own database.
- **What the person may ask**: what you keep of them, and to be forgotten. By number, never a list of
  everyone:

```bash
technas profile get anglais +22890000000      # what this bot keeps of this person
technas profile delete anglais +22890000000   # forget it in this bot
technas profile export +22890000000           # what EACH bot of the app keeps of them
technas profile erase +22890000000            # forget them everywhere
```

- From code: `t.functions.profiles.get(name, number)`, `.delete(name, number)`, `.export(number)`
  (`{ bot: profile }`), `.erase(number)` (the bots that kept something). In the Console: the same search
  by number. The profile also goes with the bot (`technas remove`).

Try it with no network: `const turn = await bot.testMessage("B1", { profile: { language: Language.EN } })`,
then `turn.profile` (every `bot.test…` takes `profile` and its result has `.profile`). In the terminal:
`technas run . --message "B1" --profile '{"language": "en"}'`; the profile is kept in
`.technas/profile.json` for the next run (`--profile '{}'` starts over).

### The documents of a bot: `ctx.db`

`ctx.profile` holds a few short values per person. For a list that grows (every test of a student, every answer,
every order), the bot keeps documents in its own database, kept by Technas:

```js
import { Bot, Reply } from "technas/bot";
import { Desc, Gte, Push, Set, Where } from "technas/db";

bot.onMessage(async (message, ctx) => {
  const sessions = ctx.db.collection("sessions");
  await sessions.insert({ student: message.sender, kind: "test", score: 15 }, { ttlDays: 7 });   // gone after 7 days
  const mine = await sessions.find(new Where({ student: message.sender }), { sort: new Desc("created_at"), limit: 20 });
  const good = await sessions.count(new Where({ student: message.sender, score: new Gte(10) }));
  await sessions.update(new Where({ id: mine[0].id }), new Set({ reviewed: true }), new Push({ notes: "revu" }));
  return Reply.text(`${mine.length} sessions, ${good} passed.`);
});
```

- **Objects, not operators**: `new Where({ field: value })`, `Gt`, `Gte`, `Lt`, `Lte`, `Ne`, `In`, `NotIn`, `Exists`,
  `new Or(…)`; `level__name: "B1"` names a field inside a field; `new Where({ id: doc.id })` one document;
  `sort: new Asc(…)` or `new Desc(…)` (`"created_at"`: the order they were kept); `limit` (100 at most), `skip`;
  `Set`, `Unset`, `Inc`, `Push`. `insert`, `find`, `first`, `get`, `count`, `update`, `delete` (`new Where()`: all
  of them), `drop`; `ctx.db.collections()`. In a file that also uses the `Set` of JavaScript:
  `import { Set as SetFields } from "technas/db"`.
- **Awaited**: each call is one quick round trip to Technas.
- **A document** is an object, or an instance of a class of yours (`doc.to(Session)` gives it back), 32 KB of JSON
  at most; `id` is the one key you cannot use. A `Document` is read with `doc.id`, `doc.get("score")`, `doc.data`,
  `doc.createdAt`, `doc.expiresAt`. `ttlDays` gives it a lifetime; without it, it stays until deleted.
- **Limits**: 20 collections per bot, 10,000 documents per collection, and the quota of the account (bytes kept and
  operations of the day). A mistake is refused with `QueryError` before any call; `DocumentTooLarge`, `LimitReached`,
  `QuotaExceeded`, `DatabaseUnavailable` say what happened, `DatabaseNotAvailable` that the run has no database.
- **Walled**: the bot never sees the address nor the password of the database, and no other bot can read its
  documents. Every document written during the turn of a person is tied to them: `await ctx.db.forgetPerson()`
  deletes everything they left in the bot, in one call. Removing the bot removes its documents.

`technas run` and `technas chat` give the bot a database of this machine, kept from one run to the next in
`.technas/` (`rm .technas/db.*` starts over). In your tests: every `bot.test…` shares `bot.testDb`, a database in memory with the same rules
(`await bot.testDb.collection("sessions").count()`, `bot.testDb.clear()`, `bot.testDb.now` moves its clock). The
module travels with the bot in the archive, like `technas/bot`. A bot deployed before 0.38.0 must be deployed again
to use `ctx.db`.

### A cache and a SQL database: `ctx.db.cache`, `ctx.db.sql`

```js
if (await ctx.db.cache.incr(`minute:${message.sender}`, 1, { ttl: 60 }) > 5) {     // 5 messages a minute
  return Reply.text("One moment, please.");
}

const { sql } = ctx.db;
await sql.execute("create table if not exists orders (client text, total int)");
await sql.execute("insert into orders (client, total) values (:client, :total)", { client: message.sender, total: 12 });
const top = await sql.query("select client, sum(total) as t from orders group by client order by t desc", null, { limit: 10 });
await sql.transaction((tx) => {                                   // all or nothing
  tx.execute("update stock set n = n - 1 where item = :item and n > 0", { item: "tee" });
  tx.execute("insert into orders (client, total) values (:c, :t)", { c: message.sender, t: 15 });
});
```

- `ctx.db.cache` (`Cache`): `get(key, fallback)`, `set(key, value, { ttl, onlyIfAbsent })`, `delete`,
  `incr(key, by, { ttl })`, `lock`, `unlock`, `ttl`. `ttl` is in seconds. Everything expires (one day by default,
  30 at most); 64 KB a value, 10,000 live keys per bot.
- `ctx.db.sql` (`Sql`): PostgreSQL, a schema and a role of its own per bot; nothing else can read it. `query` gives
  `Rows` (an array of objects, with `.columns`, `.truncated`, `.first()`, `.scalar()`), `execute` the rows changed,
  `transaction((tx) => …)` queues statements in a `Transaction` and sends them together (it gives the `Rows` of
  each), `tables()` the tables. Values in parameters (`:name`), one statement per call (SELECT, WITH, INSERT,
  UPDATE, DELETE, CREATE/ALTER/DROP TABLE, INDEX, VIEW), 2 s and 1,000 rows at most, 50 tables; space and queries
  per day are counted on the account and shown in the Console. Opened account by account.
- Tests: `bot.testDb.cache` and `bot.testDb.sql`. The SQL of the tests runs on the SQLite of Node, in memory: it
  needs Node 22.13 or later (`await MemoryDatabase.sqlAvailable()`; before, `bot.testDb.sql` throws
  `DatabaseNotAvailable` and says so), and PostgreSQL-only syntax is tried on Technas. Once deployed, `ctx.db.sql`
  works on every Node.

### The conversation: `ctx.history` (0.63.0)

```js
import { Author, Entry } from "technas/db";

bot.onMessage(async (message, ctx) => {
  const before = await ctx.history.read({ limit: 20 });          // Entry objects, the oldest first
  const text = await myModel(before, message.text);
  await ctx.history.add(Entry.user(message.text), Entry.assistant(text));
  return Reply.text(text);
});
```

- `ctx.history` (`History`) keeps what the person and the bot said, for THIS person and THIS bot: another bot cannot
  read it, and the bot cannot read the conversation of another person. For a bot that talks to its own model, or that
  needs what was said before (`await ctx.history.last(Author.ASSISTANT)`, `await ctx.history.isEmpty()` for a person
  it has not met).
- `read({ limit })`, `last(author)`, `isEmpty()`, `add(...entries, { keep, ttl })` (one call: two messages at once
  lose nothing), `replace(entries)` (a summary in place of a long exchange), `clear()`. An `Entry` has `author`
  (`Author.USER`, `Author.ASSISTANT`), `text` and `at`.
- A sliding window, not an archive: the 50 last entries stay (`keep`: 200 at most), 7 days after the last write (`ttl`
  seconds: 30 days at most). An entry is 16,000 characters at most, a call 50 entries at most: past that the call is
  refused (`DocumentTooLarge`, `QueryError`), nothing is cut. A turn nobody wrote (`bot.onSchedule`) has none:
  `NoConversation`.
- The cache gained what goes with it: `const lock = await ctx.db.cache.acquire("report", { ttl: 15 })` gives a `Lock`
  only its owner releases (`lock.acquired`, `await lock.release()`, `lock.keep()`), `await ctx.db.cache.withLock("report",
  work, { busy })` runs `work` under it and releases it, `incr(key, 1, { ttl: 60, renew: true })` starts the life of a
  counter again at each call, `ctx.db.cache.scoped(`person:${message.sender}:`)` puts every key under a prefix.
- Tests: `await bot.testDb.historyOf("22890000000").read()`. A bot deployed before 0.63.0 is deployed again to use it.

### A graph: `ctx.db.graph`

A graph per bot, in the same PostgreSQL as `ctx.db.sql` and under the bot's own role, opened with it.

```js
const g = ctx.db.graph;
await g.mergeNode("Student", message.sender, { level: "B1" });
await g.mergeEdge(["Student", message.sender], "REVISED", ["Word", "breakfast"], null, { inc: { times: 1 } });
const friends = await g.neighbors(["Student", message.sender], "KNOWS", { depth: 2 });   // Node: .key, .props, .depth
const route = await g.shortestPath(["Place", "Lomé"], ["Place", "Kara"], "ROAD");        // Path of Node, .edges
```

No query language: depth 6, 1,000 nodes returned, 100,000 nodes and 500,000 links per bot. Also `node`, `nodes`,
`deleteNode`, `deleteEdge`, `count`. In tests, `bot.testDb.graph` runs in memory with the same bounds.

### Selling credits: `ctx.credits`

`technas/credits` keeps a balance of credits per person, takes the price of an activity before it starts, and sells
packs through Technas Pay:

```js
import { Bot, Reply } from "technas/bot";
import { Credits, Free, Pack } from "technas/credits";
import { Customer } from "technas/pay";

const bot = new Bot("tutor", { sdk: true, timeout: 20 });

bot.credits(new Credits({
  prices: { lesson: 5, exam: 60 },
  packs: [new Pack(100, { cfa: 500, eur: 0.99 }), new Pack(1000, { cfa: 3500, eur: 6.99 })],
  free: [Free.first("lesson", 20)],
}));

bot.onMessage(async (message, ctx) => {
  const pack = ctx.credits.packOf(message.choice);                      // a pack was picked: the payment link
  if (pack) return ctx.credits.checkout(pack, { pay: ctx.technas.pay, customer: new Customer({ email: "awa@example.com", name: "Awa" }) });
  if (message.choice === "credits_buy") return ctx.credits.packsReply();
  for (const reference of Object.keys(ctx.credits.pending())) {         // was a link paid since?
    const paid = await ctx.technas.pay.payments.getByReference(reference);
    ctx.credits.settle(reference, paid.status, paid.amount, paid.currency);
  }
  const charge = ctx.credits.charge("lesson");                          // BEFORE the activity
  if (!charge.ok) return charge.reply;
  return Reply.text(`Here is your lesson. Free ones left: ${ctx.credits.freeLeft("lesson")}`);
});

export const handle = bot.handle;
```

- `ctx.credits.charge(activity)` takes a free use if one is left, else the price. `charge.ok` false: nothing was taken,
  and `charge.reply` is ready to send (price, balance, "Buy credits" button). `charge.refund()` gives back once.
- `Free.once`, `Free.first(activity, uses)`, `Free.daily` and `Free.monthly`; `ctx.credits.freeLeft(activity)` says
  how many are left. `ctx.credits.grant(30, "welcome", "welcome-1")` offers credits, once per reference.
- `checkout` is the only call to await. Mobile money in the CFA franc zone, card in euros elsewhere. The credits come
  only with `settle`, once, when the payment is `completed` at the amount asked.
- The setting `credits_prix` changes the prices without deploying (`lesson=5 exam=60`). With `messages: { exam: 84 }`
  (the bubbles an activity sends), its price is raised in the person's country to cover its WhatsApp messages;
  `pays=non` in the setting turns that off.
- The balance ends 365 days after the last purchase (`validityDays`, 0 for never). It lives in `ctx.profile`, under
  `_cr`, as the Python SDK writes it. Two turns of the same person at the same time share that profile: the last one
  to end wins, so do not run `charge` in two functions at once for one person.
- Sentences in French, English, Spanish and German: `new Credits({ language: Language.EN })`, or `charge(…, { language })`.
- **One balance for the linked channels** (0.74.0): with `bot.linkAccounts()`, a person who linked WhatsApp, Telegram…
  has ONE balance on all of them, with nothing to change in your code. For 24 hours after the link (the time Technas
  leaves to say « it wasn't me »), each channel keeps its own balance; then it pours it into the account (`ctx.db`,
  collection `credits_accounts`, one document per account, atomic updates) and every channel reads and spends the
  same credits. A channel that leaves the account starts again from zero: what it poured stays with the account. When
  the database does not answer, nothing is lost: the difference waits in the profile. Free uses, the ledger and
  payment links stay those of each channel. Read `ctx.credits.shared` and `ctx.credits.sharedFrom`; `balanceText()`
  tells the person. In `bot.onAccountChange`, `ctx.credits.accountChanged(change)` starts the 24 hours when the
  channel joined (optional). `new Credits({ shared: false })` keeps one balance per channel. The methods of
  `ctx.credits` stay synchronous: the bot awaits `ctx.credits.sync()` before each handler and `ctx.credits.flush()`
  after it (call them yourself only for a `CreditsView` built outside a bot). A bot that keeps its own balance uses
  the same piece: `new AccountBalance("my_collection")` (`follow`, `gather`, `settle`, see `credits.mjs`).

### A file the bot makes: `ctx.media.put`

A bot sends a file by an `https://` address only, and a synthesized audio is bytes. `ctx.media.put` keeps the
file for a few days and gives its link:

```js
import { Bot, Reply } from "technas/bot";
import { FileType } from "technas/files";

const bot = new Bot("listening", { sdk: true, timeout: 20 });

bot.onMessage(async (message, ctx) => {
  const { audio } = await ctx.technas.speech.synthesize({ text: "Listen: the present perfect." });
  const link = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 });
  ctx.log("kept", link.size, "bytes for", link.creditsCharged, "credits");     // never log the link itself
  return Reply.audio(link);
});

export const handle = bot.handle;
```

- The link **is** the address (a `StoredFile`): give it to `Reply.audio(…)`, `Reply.image(…)`,
  `new Say(…).audio(…)`. `link.url` is the plain string. It also says `link.expiresAt`, `link.size`,
  `link.contentType` and `link.creditsCharged`.
- **Bounded**: 5 MB a file; `FileType.MP3`, `OGG`, `PNG` or `JPEG`, checked on the content itself; 1 to 7 days
  (3 by default), after which the file and its link are gone; a quota of files per bot and per day.
- **Charged** in the AI credits of the account, as `llm` and the voice. Without credits: `NoCreditsForFile`, and
  nothing is kept.
- Errors, all of them `FileError`: `FileTooLarge`, `UnsupportedFileType`, `FileQuotaExceeded`, `NoCreditsForFile`,
  `FilesUnavailable`, `FilesNotAvailable`.
- The link opens the file without a key: never write it in a log.

In your tests nothing leaves the machine: `bot.testFiles.stored` lists what the turns kept, and
`bot.testFiles.dataOf(link)` gives the bytes. A bot deployed before 0.43.0 must be deployed again to use `ctx.media`.

### Keep the caller on the line

A check takes a few seconds at your server, and the person is on the phone. Ask `ctx.later` (or
`ctx.callback`) in `bot.onCallStart`, `bot.onCallSpeech` or `bot.onCallKeys`, and say that you are
looking: the person waits on the line, and the voice says the result.

```js
import { Reply, Say } from "technas/bot";

bot.onCallKeys((turn, ctx) => {
  ctx.later({ after: 5, data: { commande: turn.digits } });   // call back in 5 s
  return new Say("Je regarde votre commande, restez en ligne.");  // the voice says it: nothing else will
});

bot.onDue(async (due, ctx) => {
  const number = due.data.commande;
  const state = await readOrder(number);
  // The same Reply for both cases. Still on the call (due.onCall): the voice says the text, and the
  // link leaves by message. The call is over: both are written.
  return Reply.text(`Votre commande ${number} est ${state}. Je vous envoie le suivi par message.`)
    .link("Suivre ma commande", { button: "Ouvrir", url: `https://example.com/c/${number}` });
});
```

The exact rule:

- **The call is still going on** when the reminder is due: `due.onCall` is `true`
  (`due.channel === Channel.CALL`, `due.callId` is the `id` of the call). The voice SAYS the texts of
  what you return (600 characters at most, as one sentence); its links, files and choices leave by
  message, if WhatsApp's 24 hours are open. A hand-off at the end (`Reply.handoff(…)`,
  `new Say(…).handoff()`) ends the call and tells your team; `new Say(…).hangup()` hangs up after the
  sentence. A `Say` works too, with its `.text(…)`, `.link(…)` and files.
- **The call is over, or the voice cannot say it**: the same answer is written on WhatsApp, if the 24
  hours are open (the last message of the person, not the call, opens them); else nothing leaves, and
  `ctx.state` is kept. `due.onCall` is `false`: a `Say` is refused then, return a `Reply`.
- **Your code is called ONCE**, wherever the answer goes (unless it fails: then it is played again, see above).
- **Nothing tells the person to wait**: say it yourself in the turn that asks the reminder
  (`new Say("Je regarde, restez en ligne.")`), and keep the delay short (a few seconds).
- `bot.onCallback` follows the same rule (`result.onCall`).

Try it: `await bot.testDue({ commande: "42" }, { channel: Channel.CALL })` gives `.say` (what the voice
says) and `.reply` (what leaves by message); `await bot.testCallKeys("42")` gives `.later`. In the
terminal: `technas run . --due '{"commande": "42"}' --channel call` (on this machine only: a try at
Technas is always written).

### Step in around the Technas AI

In a step that uses `aiWithFunctions(bot)`, the Technas AI answers. Your bot can step in at four
moments, and add its instructions. The bot that steps in is the first of the list that declares one
of these handlers; it needs no tool of its own.

```js
import { Bot, Reply } from "technas/bot";

const Tool = Object.freeze({ Refund: "rembourser" });      // a name of yours gets a constant: the editor completes it, a typo is refused
const bot = new Bot("boutique", { fallback: "Un instant, je vous passe quelqu'un." });

bot.instructions("Vouvoie toujours. Ne parle jamais de la concurrence.");

bot.beforeReply((message, ctx) => {                        // nothing returned: the AI answers
  if (message.text.trim().toLowerCase() === "horaires") return Reply.text("Ouvert de 8 h à 18 h.");
});

bot.onToolCall((call, ctx) => {
  if (call.tool === Tool.Refund && call.arguments.montant > 100) {
    return call.deny("Un remboursement de plus de 100 est fait par une personne.");
  }
  return call.allow();                                     // or call.replace({ montant: 50 })
});

bot.afterReply((reply, ctx) => `${reply.text}\n\nBoutique Awa`);      // nothing returned: unchanged

bot.onUnknown((message, ctx) => Reply.text("Je note votre question.").handoff("Un conseiller vous écrit."));

export const handle = bot.handle;
```

| Object | What it gives |
|---|---|
| `bot.instructions("…")` | Your instructions for the AI, **added** after the rules of Technas, never in their place. Once per bot, 1 to 2,000 characters |
| `bot.beforeReply((message, ctx) => …)` | Before the AI answers. Return a `Reply` or a string: the bot answers, the AI is not called, no AI credit is spent. Return nothing: the AI answers |
| `bot.onToolCall((call, ctx) => …)` | The AI is about to call a tool, yours or one of a Technas connector. `call`: `.tool`, `.arguments` (read only), `.text` (the question), `.sender`. Return `call.allow()`, `call.deny("…")` (the AI reads the reason, 300 characters at most) or `call.replace({ … })` (your arguments are laid over those of the AI: they replace those of the same name, the others stay). Return nothing: allowed |
| `bot.afterReply((reply, ctx) => …)` | The AI wrote its answer. `reply`: `.text`, `.question`, `.tools`, `.sender`. Return a `Reply` or a string to send in its place; nothing leaves it as it is |
| `bot.onUnknown((message, ctx) => …)` | The AI does not answer. `message.reason`: `"unknown"`, `"unavailable"`, `"no_credits"` or `"off"`. Return a `Reply` or a string: the bot takes over. Return nothing: the hand-over of Technas is sent |
| `await bot.testBeforeReply("…")`, `await bot.testAfterReply("…", { question, tools })`, `await bot.testUnknown("…", { reason })` | Play a step in your own tests: `{ reply, passed, state }`. `passed` is true when the handler returned nothing |
| `await bot.testToolCall("rembourser", { montant: 150 })` | `{ decision, reason, arguments, passed, state }`, with `decision` among `"allow"`, `"deny"`, `"replace"` |

```bash
npx technas run . --before-reply "horaires"
npx technas run . --tool-call rembourser --arg montant=150
npx technas run . --after-reply "Votre commande part demain." --message "Où est ma commande ?"
npx technas run . --unknown "Vous livrez sur Mars ?"
```

Each step is shown as it happens: `AI › tool(arguments)` then `✓ allowed`, `✗ denied · reason` or
`! replaced · arguments`; for the other three, what the bot sends (`Bot ›`), or what Technas does when
your code returns nothing: `left to the Technas AI`, `sent as it is`, `the Technas handover is sent`.

```text
$ npx technas run . --tool-call rembourser --arg montant=150
AI › rembourser(montant=150)
✗ denied · Un remboursement de plus de 100 est fait par une personne.
ok · local · 6 ms
```

To know before you build on it:

- `bot.instructions` adds. The rules of Technas stay first, are not shown and cannot be changed.
  Your instructions are kept secret like ours: an answer that repeats them is held back.
- The reply of a step takes texts, links and a hand-over (5 actions at most). No choices in this version.
- Each step is one run of your bot: it counts in the call limits of the account. No step spends AI
  credit by itself. The `timeout` of the bot is 6 seconds at most.
- `ctx.state`, `ctx.secret`, `ctx.now()` and `ctx.technas` work in every one of these handlers.

When your code is slow or crashes:

| What fails | What happens |
|---|---|
| `beforeReply` | The AI answers |
| `afterReply` | The answer of the AI leaves as it is |
| `onUnknown` | The hand-over of Technas is sent |
| `onToolCall` | The tool is **not** called, and the AI is told the service does not answer. A guard that falls lets nothing through |

### Files, quotes, places and channels

Since 0.8.0 the bot reads the files people send (a photo, a voice note, a video, a document, a
sticker), sends files back, answers one message in particular, and reads a place a person shares.

```js
import { Bot, MediaKind, Reply } from "technas/bot";

const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un." });

bot.onMedia(async (message, ctx) => {                     // a photo, a voice note, a video, a document, a sticker
  const media = message.media;                            // .kind, .mime, .size, .name, .expiresAt
  const data = await media.download();                    // its bytes (a Uint8Array), while the link lives
  ctx.log("file", media.kind, media.mime, data.length);
  return Reply.text("Bien reçu.").quote(message);         // shown as the answer to that very message
});

bot.onMessage((message, ctx) => {
  if (message.mediaRefused) return "Je n'ai pas pu lire ce fichier.";    // too heavy, or unreadable
  if (message.location) return `Noté : ${message.location.latitude}, ${message.location.longitude}.`;
  if (message.replyTo) ctx.log("answers", message.replyTo.id);
  return Reply.image("https://example.com/menu.jpg", { caption: "Le menu" })
    .document("https://example.com/facture.pdf", { name: "facture.pdf" });
});

export const handle = bot.handle;
```

| You write | What it does |
|---|---|
| `bot.onMedia((message, ctx) => …)` | Answers when a person sends a file. `message.media` is the file, `message.text` its caption. A file that could not come arrives in `onMessage`: `message.media` is `null` and `message.mediaRefused` says why (`MediaRefused.TOO_LARGE`, `MediaRefused.UNAVAILABLE`) |
| `new Bot(name, { media: true })` | Without `onMedia`: the files reach `onMessage`, in `message.media` |
| `message.media` | `.kind` (`MediaKind.IMAGE`, `AUDIO`, `VIDEO`, `DOCUMENT`, `STICKER`), `.mime`, `.size` (bytes), `.name` (a document; `null` for a photo), `.expiresAt`, `.expired`, `await media.download()` (a `Uint8Array`; `MediaError` `media_expired` past the link) |
| `Reply.image(url, { caption })`, `.document(url, { name, caption })`, `.audio(url)`, `.video(url, { caption })`, `.sticker(url)` | Sends a file by its https address, as one message. 3 files at most per reply, each one among its 5 actions; a caption of 1,000 characters at most, none for an audio. A file alone is a valid reply |
| `Reply.quote(message)` or `reply.quote(message)` | The first message of the reply is shown as the answer to that message. Takes the message, or an id (`message.id`, `message.replyTo.id`). Once per reply |
| `message.replyTo` | `{ id }` when the person answers one message in particular, else `null` |
| `message.location` | `{ latitude, longitude }` when the person shares a place, else `null` |
| `message.channel` | Where the person wrote: `Channel.WHATSAPP` unless the bot declares others. See "Instagram and Messenger" below |
| `await bot.testMedia("./photo.jpg", { caption: "Ma facture" })` | Plays a message that carries a file of your machine in your tests; `testMessage("Oui", { replyTo: "wamid.1" })`, `testMessage("", { location: { latitude: 6.13, longitude: 1.22 } })`, `testMessage("", { mediaRefused: MediaRefused.TOO_LARGE })` |

#### Instagram and Messenger

```js
const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] });
```

That line is the whole change: the direct messages of the Instagram account and of the Facebook page reach the
same `bot.onMessage`, `bot.onMedia` and `bot.onChoice`, and the same `Reply` answers them. Without `channels`:
WhatsApp only, as before. Technas opens these channels account by account; until then `technas deploy` refuses the
manifest and says so.

What a channel does not have is replaced, never dropped. `result.fallbacks` lists it before anyone sees it:

```js
const result = await bot.testMessage("menu", { channel: Channel.INSTAGRAM });
console.log(result.fallbacks);   // ["Instagram has no list: the 5 choices are quick replies, also written in the text…"]
```

or `technas run . --message menu --channel instagram`. The same sentences for an answer you already hold:
`import { fallbacks } from "technas/channels"`, then `fallbacks(result.wire, Channel.INSTAGRAM)`.

| In your `Reply` | WhatsApp | Instagram | Messenger | Telegram (not open yet) |
|---|---|---|---| --- |
| a long text | one message | several, 1,000 bytes each | several, 2,000 characters each | several, 4,096 characters each |
| `*bold*`, `_italic_` | shown | marks removed | marks removed | shown |
| 1 to 3 choices | buttons | buttons | buttons | buttons |
| 4 to 10 choices | a list | quick replies, also written in the text | quick replies | buttons, one a line |
| a link | a button | a button | a button | a button |
| a caption | under the file | a message right after | a message right after | under the file up to 1,024 characters |
| a document | any | PDF; else its address in a text | any | any |
| `.quote(message)` | yes | yes | sent without the quote | yes |

There, `message.sender` is an id (`instagram-…`, `messenger-…`), never a phone number, and `message.country` is
`null`. Not available there: voice calls, `bot.onStatus` (refused when the bot has no `Channel.WHATSAPP`), referral
links and limits by country. `technas handback` and `technas profile` take that id. As on WhatsApp, nothing
leaves after the 24 hours that follow the last message of the person. In the manifest, a message of Instagram or
Messenger comes under its own type (`instagram.message`, `messenger.message`) with the same shape as
`whatsapp.message`: the bot treats every type that ends in `.message` as a message.

**Technas Chat** (0.61.0)

```js
const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
```

The same bot answers on Technas Chat (chat.technas.fr): same `bot.onMessage`, `bot.onMedia` and `bot.onChoice`, same
`Reply`. `message.channel` is `Channel.TECHNAS_CHAT`, the event `EventType.TECHNAS_CHAT_MESSAGE` (`technas_chat.message`).

- A person there is their account: `message.sender` is `tc-` then a UUID (`tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b`),
  never a phone number, and `message.country` is `null`. Ask for the number or the country when you need it.
- A text takes 4,000 characters, bold and italic are shown, up to 10 buttons, a list up to 30 choices, a caption up to
  1,000 characters, any document, quotes. A sticker leaves as an image.
- No 24-hour window. Not available there: `bot.onStatus`, voice calls, Telegram Stars.
- Try it: `(await bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT })).fallbacks`, or
  `technas run . --message menu --channel technas_chat`.

**Groups on Technas Chat** (0.73.0)

```js
import { Addressed, Bot, Channel, Reply } from "technas/bot";

const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
bot.groupChats();                      // once: this bot also answers in the groups of Technas Chat

bot.onMessage((message, ctx) => {
  /** @type {import("technas/bot").GroupChat | null} */
  const group = message.group;
  if (group === null) return Reply.text("Bonjour !");          // a private conversation, as before
  return group.addressed === Addressed.MENTION
    ? Reply.text(`${message.name}, voici le défi de « ${group.name} » (${group.size} personnes).`)
    : Reply.text("Bien noté.");
});
```

Off unless the bot writes `bot.groupChats()`: the manifest then lists `EventType.TECHNAS_CHAT_GROUPS`
(`technas_chat.groups`, asked for, never received). On Technas Chat only; the other channels do not offer groups to
bots, and nothing changes there.

- In a group the bot receives ONLY what is written to it: a message that names it (`Addressed.MENTION`), an answer to
  one of its messages (`Addressed.REPLY`), a tap on one of its buttons (`Addressed.CHOICE`). The rest of the
  conversation never reaches it.
- `message.group` is a `GroupChat`: `.id` (`tcg-` then a UUID), `.name`, `.size` (people, the bot aside), `.addressed`.
  `null` in a private conversation. `message.sender` and `message.name` are the person who wrote.
- The answer goes to the group, quoting the message of that person. `ctx.state` is the state of the GROUP, shared by
  its members, one turn at a time; the profile and the limits are those of the person who wrote. Technas says who
  wrote and where: the code never does.
- Try it: `await bot.testMessage("@dodokpo défi", { channel: Channel.TECHNAS_CHAT, group: new GroupChat({ name:
  "Classe B1", size: 12 }) })`. Not open on every Technas yet: where it is not, a bot that declares it is refused at
  deploy.

**In a group: answer in private, close the group, silent buttons, a message that changes** (0.76.0)

```js
import { Bot, Channel, Handle, Reply } from "technas/bot";

const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
bot.groupChats();

/** @type {Handle} */
const QUESTION = new Handle("question-3");

bot.onMessage((message, ctx) => {
  /** @type {import("technas/bot").GroupChat | null} */
  const group = message.group;
  /** @type {Reply} */
  const certificate = Reply.image(ctx.state.certificateUrl, { caption: "Ton attestation B1." });
  if (group === null) return certificate;                        // already private: nothing changes
  if (message.text.includes("attestation")) return certificate.privately({ notice: `${message.name}, ton attestation t'attend en privé.` });
  if (!group.senderIsAdmin) return Reply.text("Demande à un admin du groupe.");
  return Reply.closeGroup().choices("Question 3 : …", { a: "A", b: "B" }, { silent: true }).keep(QUESTION);
});

bot.onChoice("a", (message, ctx) => {
  ctx.state.answered = (ctx.state.answered ?? 0) + 1;
  /** @type {Reply} */
  const counter = Reply.choices(`Question 3 (${ctx.state.answered} sur 8 ont répondu)`, { a: "A", b: "B" }, { silent: true });
  if (!ctx.canUpdate) return counter;                            // WhatsApp, Telegram: a new message
  ctx.update(QUESTION, counter);                                 // Technas Chat: the question itself changes
});
```

- **In private**: `reply.privately({ notice })` sends the reply to the person who just wrote, in their private
  conversation with the bot, and to nobody else. `notice` is the sentence left in the group (200 characters at most);
  without it Technas writes a short one, never a silent private message. The code says WHERE, never WHO: nothing names
  a recipient. Everything the reply holds when `.privately()` is called goes in private, what is chained after it goes
  to the group (`Reply.text("Tes erreurs : …").privately().text("Le podium : …")`); each part says who reads it
  (`reply.actions[0].audience` is `Audience.GROUP` or `Audience.PRIVATE`). Once per reply, never a hand-off.
  `message.group.canReachPrivately` says whether that person already has a private conversation with the bot; if not,
  Technas leaves a « Recevoir en privé » button in the group, for that person only (valid for 24 hours): the content
  arrives only when they tap it. So write a `notice` that says the content is WAITING ("your answer is waiting for
  you in private"), never that it has already been sent ("I sent it to you"): the sentence is then true in both
  cases. Outside a group `privately()` changes nothing: the same code answers WhatsApp or Telegram.
- **Only the person sees it, in the group** (0.79.0): `reply.onlyToSender()` shows what the reply holds so far at its
  place in the conversation of the group, to the person who just wrote, marked « Visible par toi seul ». The other
  members do not receive it. What is chained after it goes to the group. Its buttons are silent, it sends no
  notification and cannot be kept: for a certificate or a receipt, prefer `.privately()`. Where it cannot be shown
  (`message.group.canShowToSender` is not true), it leaves in private, never to the group; `{ notice }` is the sentence
  the group reads in that case. In a try: `new GroupChat({ canShowToSender: true })`, `turn.reply.toSender`.

  ```ts
  import { Bot, Channel, Message, Reply } from "technas/bot";

  const bot: Bot = new Bot("quiz", { channels: [Channel.TECHNAS_CHAT] });
  bot.groupChats();

  bot.onMessage((message: Message): Reply => {
    const mark: Reply = Reply.text("14 sur 20. Revois le passé simple.");
    return mark.onlyToSender();
  });
  ```
- **Who wrote**: `message.group.senderIsAdmin` is true for an admin of the group (who created it, or whom an admin
  named). Technas says it, the code never guesses it.
- **Close and open the group**: `Reply.closeGroup()` (only the bot writes) and `Reply.openGroup()`, also chained
  (`reply.closeGroup()`). Only in a turn of a group whose author is an admin; ignored anywhere else, without an error.
  Technas closes the group before what the reply posts and opens it after; this counts as one of its 5 actions, and
  a reply may do only that. Not for an author who is not an admin: the reply then leaves as written.
- **Silent buttons**: `{ silent: true }` on the question. In a group a tap goes to the bot and writes nothing there;
  outside a group the buttons are ordinary ones. Never with `{ freeText: true }`.
- **A message that changes**: `reply.keep(new Handle("question-3"))` keeps a handle on the first message of the reply,
  `ctx.update(handle, Reply…)` replaces it later with ONE text or ONE question (5 per answer; a handler that calls it
  may return nothing; in `onDue` too, to freeze a question when its time is over; `turn.updates` in a try). `ctx.canUpdate` says whether this conversation can: true on Technas Chat, false on WhatsApp,
  Telegram, Instagram and Messenger. Where it is false, `ctx.update` sends nothing in service and the turn goes on;
  played with `bot.testMessage`, it throws with a sentence that says what to write. A handle is never a bare string,
  and the code never sees the id of the message. Technas keeps 20 handles per conversation, for 24 hours.
- **The limit**: a bot answers 30 turns an hour in one group, whoever writes (`Limit.GROUP_TURNS_PER_HOUR`).
  Silent buttons have limits of their own: 60 per hour and per person (`Limit.GROUP_TAPS_PER_PERSON_HOUR`), 20,000 per day
  for your account (`Limit.GROUP_TAPS_PER_DAY`), fewer if the code of your bot is slow. They do not count as messages.
- Try it: `const turn = await bot.testMessage("@dodokpo attestation", { channel: Channel.TECHNAS_CHAT, group: new
  GroupChat({ name: "Classe B1", size: 12, senderIsAdmin: true, canReachPrivately: true }) })`, then `turn.reply.private`
  (what goes in private), `turn.reply.group` (what the group reads) and `turn.wire`.

**The call of a group on Technas Chat** (0.77.0)

```js
import { Bot, Channel, Reply, Say } from "technas/bot";

const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
bot.groupChats();
bot.groupCalls();                      // once: an admin of a group may invite this bot to its call

bot.onMessage((message, ctx) => Reply.text("Bonjour !"));

bot.onCallStart((call, ctx) => {
  /** @type {import("technas/bot").CallGroup | null} */
  const group = call.group;
  return new Say(group === null ? "Bonjour !" : `Bonjour « ${group.name} », je vous écoute un par un.`);
});

bot.onCallSpeech((turn, ctx) => {
  /** @type {import("technas/bot").Participant | null} */
  const speaker = turn.speaker;
  if (speaker === null) return new Say("Je t'écoute.");          // a call with one person, as before
  /** @type {import("technas/bot").Participant | null} */
  const following = turn.nextParticipant();
  if (following === null) return new Say(`Merci ${speaker.name}.`);
  return new Say(`Merci ${speaker.name}. À toi, ${following.name}.`).listenTo(following);
});
```

Off unless the bot writes `bot.groupCalls()`, which needs `bot.groupChats()` and `bot.onCallSpeech`: the manifest then
lists `EventType.TECHNAS_CHAT_GROUP_CALLS` (`technas_chat.group_calls`, asked for, never received).

- `call.group` is a `CallGroup`: `.id` (the same as `message.group.id`), `.name`, `.size`. `call.participants` are the
  people in the call right now, the bot aside: `Participant` objects, `.id` (`tc-` then a UUID), `.name`, `.camera`
  (always `false`: no camera leaves a group call, not even the one of the admin who invited the bot;
  `bot.onCallVideo` receives nothing, and `bot.callStream` gives the sound of that admin only, never of the others).
- `turn.speaker` (`bot.onCallSpeech`, `bot.onCallKeys`) is who just spoke or typed. Technas says it: the code never does.
- The bot hears ONE person at a time: the admin who invited it first, then whoever `say.listenTo(participant)` names.
  `turn.nextParticipant()` goes round the group, `null` when nobody else is there; `.listenTo(null)` changes nothing.
  `say.listenToNobody()` hears nobody. The keys of everyone always reach `bot.onCallKeys`.
- `ctx.state` is the state of the call: count each person under their `participant.id`. In `bot.onCallEnd`,
  `call.participants` carries the `.turns` of each person still there.
- Each person pays for their own turns. In `bot.onCallSpeech` and `bot.onCallKeys`, `ctx.credits` and the limits are
  those of `turn.speaker`, not of the admin who invited the bot: `ctx.credits.charge(…)` spends the speaker's free uses
  and balance. What the turn writes (`say.text(…)`, `.link(…)`) goes to the speaker, in their private chat with the
  bot, never to the group; a speaker who has no private chat with the bot yet gets a « Recevoir en privé » button in the
  group, for them only (valid for 24 hours). `bot.onCallStart` and `bot.onCallEnd` have no speaker: there, credits and
  writings are those of the admin who invited the bot.
- In a call with one person, and on every other channel, `group` and `speaker` are `null`, `participants` is empty and
  `.listenTo(…)` is ignored. Not open on every Technas yet: where it is not, the deploy is refused.

**Take a payment in a bot, whatever the channel: `technas/sales`** (0.52.0)

Say what you sell and whether it is digital. The SDK and Technas choose the means, or refuse with a reason: the same
answer on your machine, in production, in Python and in Node.

| What you sell | Telegram | WhatsApp | Instagram, Messenger |
|---|---|---|---|
| Digital (`Kind.DIGITAL`): credits, a lesson, a file | Telegram Stars | refused | refused |
| An object (`Kind.OBJECT`) or an appointment (`Kind.APPOINTMENT`) | Technas Pay | Technas Pay | Technas Pay |

**A digital product, in Telegram Stars.** `bot.onPaid` runs once per payment: deliver there.

```js
import { Bot, Channel, Reply } from "technas/bot";
import { Kind, Product } from "technas/sales";

const bot = new Bot("tutor", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
bot.sell([
  new Product("exam", "Mock exam", { description: "A full exam, corrected.", stars: 77 }),
  new Product("book", "Workbook", { description: "Printed, sent home.", kind: Kind.OBJECT }),
], { support: "help@example.com", terms: "https://example.com/terms" });

bot.onMessage((message, ctx) =>
  ctx.sales.request("exam", { data: { level: "B1" } }).reply);      // the invoice, or a sentence that says no

bot.onPaid((sale, ctx) => Reply.text(`Paid. Your ${sale.title} (${sale.data.level}) is ready.`));

export const handle = bot.handle;
```

**On a channel that refuses**, `.reply` is a short sentence without a price, and `.reason` says why
(`RefusalReason.DIGITAL_NOT_ALLOWED`, `STARS_OFF`, `SHARED_BOT`, `NO_STAR_PRICE`, `NO_PAYMENT_PAGE`, `UNKNOWN_PRODUCT`).
`ctx.sales.products` lists only what this person can pay for here.

**An object or an appointment**, with the page of Technas Pay (card, mobile money):

```js
async function order(ctx, customer) {
  const payment = await ctx.technas.pay.payments.create({ amount: 5000, currency: Currency.XOF, reference: "order-42", customer });
  return ctx.sales.request("book", { payment, button: "Pay" }).reply;
}
```

**Credits**: give the pack a price in Stars, `new Pack(100, { cfa: 500, eur: 0.99, stars: 77 })`. On Telegram the
packs, the invoice and the credit are then handled for you, once per payment, and a refund takes the pack back.

**Credits, in Technas Chat (chat.technas.fr).** The same packs, with their `cfa` (mobile money) and `eur` (card) prices:
nothing to add when the bot declares `Channel.TECHNAS_CHAT`. The person opens « Top up » in their private conversation with the bot,
picks a pack and pays on Technas Pay; the money goes to your Technas Pay account. Technas credits the pack once the payment
is confirmed, once per payment, and a full refund takes it back. `bot.onPaid` receives the sale (`sale.amount`,
`sale.currency`; `sale.stars` is 0). Technas opens this account by account: until then `ctx.credits.checkout` gives a payment link,
as before. Cards are not open to outside developers there yet: give every pack a `cfa` price, a pack with only `eur` is not
shown. The buyer stays anonymous to you: the Console shows a buyer reference, with no name or e-mail. On the web only for now:
the mobile app shows no payment. **Real payments are not open yet.** Until then your testers alone see the button, no money moves, and
`ctx.sales.test` is true: a bot in trial receives the sale with `sale.test`, a bot open to everyone receives nothing, so a test
never gives real credits. Try it: `bot.testPaid("credits_pack_100", { sender: "tc-…" })`.

**Outside the bot**: the switch, the history, the receipt (a PDF), the refund.

```js
import { Technas } from "technas";

const t = new Technas();
await t.functions.sales.open("tutor");                       // selling in Stars is off until you say so; close() stops it
const page = await t.functions.sales.history({ bot: "tutor" });      // page.items, page.nextCursor
const pdf = await t.functions.sales.receipt(page.items[0].id);
await t.functions.sales.refund("tutor", page.items[0].reference);    // bot.onRefunded runs
```

`sales.get` tells whether selling is on, and `sales.close` stops it.

**Without money**, on your machine: `bot.testMessage("exam", { channel: Channel.TELEGRAM })`, `bot.testPaid("exam")`, `bot.testRefunded("exam")`.

- Stars are not euros received. They stay on the balance of **your** Telegram bot, and leave through Fragment. Technas Pay
  lists them apart (currency `XTR`) and never adds them to your balance.
- Technas opens Stars account by account: until then `open` answers `stars_not_available` and the bot refuses politely.
  A bot reached through the shared Telegram bot of Technas cannot sell in Stars: connect your own Telegram bot.
- Technas checks again when the reply leaves: code that builds the answer by hand gets the same refusal.
- Telegram requires a contact for payments and terms of sale: Technas answers `/paysupport` and `/terms` with yours.

**One person, one account on every channel: `bot.linkAccounts`, `ctx.account`** (0.51.0)

A person who writes on WhatsApp and on Telegram is two people for your code, until they link the two themselves. Your bot
proposes it, Technas does the rest: a code here, written to the same bot on the other channel, confirmed there; every
channel of the account is told and can cancel for 24 hours. Your code never sees the link code.

```js
import { Bot, Channel, Reply } from "technas/bot";

export const bot = new Bot("english_level", { channels: [Channel.WHATSAPP, Channel.TELEGRAM] });
bot.linkAccounts();

bot.onMessage((message, ctx) => {
  if (message.text === "link my accounts" && ctx.account.proposeLink()) {
    return Reply.text("Here is how:");             // Technas sends the code right after
  }
  if (message.text === "unlink" && ctx.account.unlink()) return Reply.text("Done.");
  if (ctx.account.linked) return Reply.text(`Same account everywhere: ${ctx.account.id}`);
  return Reply.text("Hello!");
});
```

`ctx.account.id` (`acc_…`) is the same on every linked channel: use it as a key in your own database. Technas opens linking bot by
bot: until then `ctx.account.available` is `false` and `proposeLink()` answers `false`. That is not the same as « not linked ».

The code works once, for 10 minutes, on another channel, five tries an hour. A channel belongs to one account at a time.
A channel linked less than 24 hours ago can only remove itself. « It wasn't me » also removes what came in through the channel it
cancels. After 90 days without a word from a channel, its link sleeps until a new code. What you keep under `ctx.account.id` is
shared with every channel of the account, the newest one included: keep nothing sensitive there during the first 24 hours.
The link is yours alone: another customer's bot sees another id. Technas never gives your bot the number or the id of the
other channel; if you store `ctx.account.id` next to each sender, you can match them yourself, so tell the person.

`ctx.profile` and `ctx.state` stay those of each channel; the credits of `bot.credits` become one balance 24 hours after the link (0.74.0, see Credits). The whole journey, on your machine:

```js
import { LinkAnswer } from "technas/linking";
import { Channel } from "technas/bot";

const play = await bot.testLinking();
const { code } = await play.write("link my accounts", { on: Channel.WHATSAPP });
(await play.write(code, { on: Channel.TELEGRAM })).answer === LinkAnswer.ASKED;
(await play.confirm({ on: Channel.TELEGRAM })).answer === LinkAnswer.LINKED;
play.account({ on: Channel.WHATSAPP }).id === play.account({ on: Channel.TELEGRAM }).id;
```

**Manage everything in one line** (0.53.0). `ctx.account.manage()` opens the screen of Technas: the linked channels, « link another »,
« unlink » for each, within the buttons each channel allows.

```js
import { AccountChangeKind } from "technas/bot";

bot.onChoice("accounts", (message, ctx) => Reply.text(ctx.account.manage() ? "Your accounts:" : "Not open yet."));

bot.onAccountChange((change, ctx) => {
  ctx.profile.account = change.kind === AccountChangeKind.LINKED ? change.accountId : null;
});
```

`ctx.account.unlink(Channel.TELEGRAM)` removes another channel (a lost phone), `ctx.account.unlinkAll()` all the others: Technas asks to confirm,
then tells the channel that left when a free message may still reach it. The channel where the person writes keeps the account.
`bot.onAccountChange` receives each conversation that joined or left an account, once, and a second time when your code fails. Nothing is
sent. In a test: `play.unlink(Channel.TELEGRAM, { on })`, then `(await play.confirm({ on })).changes`.

**Connect an account with a link** (0.42.0). The owner of the Instagram account, of the Facebook page or of the WhatsApp number opens a link,
accepts on the page of Meta, and lands on your page. Technas opens this account by account
(`channel_link_unavailable` before); until Meta has approved it, only the accounts that have a role on the app can accept.

```js
import { ChannelLinkResult, createTechnasFunctions, parseChannelReturn } from "technas/functions";
import { Channel } from "technas/bot";
const link = await t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: "https://example.com/connected" });
link.url;                                                    // send it to the owner of the account
const { channel, result } = parseChannelReturn(request.url);  // on your page: ChannelLinkResult.CONNECTED, Refused…
await t.functions.channels.list("accueil");                  // what is really connected
bot.onChannelConnected((connected, ctx) => ctx.log(`connected: ${connected.accountName}`));   // in the bot
```

`returnUrl` must be on the list of your app in the Technas Console. In the terminal: `technas channels connect accueil
instagram --return-url https://example.com/connected`, `technas channels list accueil`, and to try the handler here
`technas run . --channel-connected instagram` (or `bot.testChannelConnected(Channel.INSTAGRAM)`).

**One bot, one account per customer** (0.80.0). Give each link the id of your customer, and one bot answers for all of
them without ever mixing two:

```js
const link = await t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: "https://example.com/connected", reference: "pro-42" });

bot.onMessage((message, ctx) => {
  if (message.receiver === null || isPaused(message.receiver.reference)) return Reply.silence();   // nothing is sent, on purpose
  return Reply.text(answerOf(message.receiver.reference, message.text));                            // "pro-42"
});
```

- `reference`: 1 to 64 characters among `A-Z a-z 0-9 _ -`, an id of yours, never a name or a phone number. It comes back
  in `message.receiver.reference`, `connected.reference` and `ConnectedAccount.reference`, never in an address.
  `message.receiver.id` is the account at Meta. Instagram and Messenger only: elsewhere `message.receiver` is `null`.
- The memory (`ctx.state`, `ctx.profile`) and the silence after a reply of the team belong to one account.
- `quietAfterTeamReply: Duration.minutes(60)` (0.81.0): when the owner answers a person themselves, on Instagram or
  Facebook, the bot stays silent for that person this long (0 to 24 h). Without it, a new account has 0: the bot is never
  silent. On an account already connected: `t.functions.channels.setQuietAfterTeamReply("accueil",
  Channel.INSTAGRAM, account, Duration.minutes(60))`. In a terminal: `--quiet-after-team-reply 60`.
- An account already connected with another reference is refused (`TAKEN`), nothing changes. `t.functions.channels.disconnect(
  "accueil", Channel.INSTAGRAM, account)` first: `true` when it was connected to this bot. In a terminal: `--reference`, and
  `technas channels disconnect accueil instagram <account>`. Connected again with another reference, it starts from nothing.
- `Reply.silence()`: the person receives nothing, not even the `fallback`, and in a private conversation the message is not
  counted in your envelope (the compute of the run is). Returning nothing by mistake is still an error.
- Try it: `bot.testMessage("Bonjour", { channel: Channel.INSTAGRAM, receiver: new Receiver("17841400000000001", { reference: "pro-42" }) })`.

**A WhatsApp number of the customer** (0.78.0). `Channel.WHATSAPP` in the same call: the owner chooses their business and
their number in the window of Meta, and your bot answers there. The number, the WhatsApp account and the card are theirs:
Meta bills them, so these messages are not counted in your credits or in your envelope. Compute and AI are, as usual. One
number per app: for several customers, one app each. A number still used in the WhatsApp Business app on a phone, and voice
calls on that number, do not work yet. When the owner disconnects it, the bot goes silent there and nothing leaves from
another number. Three more results: `CHOOSE_ONE_NUMBER` (several numbers, none chosen), `ALREADY_HAS_NUMBER` (this app has
one), `TWO_STEP_PIN` (the person turns two-step verification off in WhatsApp Manager, then opens a new link).

Two cases you will meet, with what already exists (`npx technas init --more` writes both, with their tests):

```js
const bot = new Bot("accueil", { sdk: true, network: ["api.example.com"] });   // sdk: true gives ctx.technas

bot.onMedia(async (message, ctx) => {
  const media = message.media;
  const data = await media.download();
  // A voice note: our AI writes down what was said (paid with your AI credits), the bot answers it.
  if (media.kind === MediaKind.AUDIO) {
    const heard = await ctx.technas.speech.transcribe({ audio: data, filename: media.name ?? "note.ogg", contentType: media.mime, language: Language.FR });
    return Reply.text(`J'ai bien entendu : « ${heard.text} ». Un conseiller vous répond ici.`).quote(message);
  }
  // A photo of a receipt: kept in YOUR storage (Technas erases it after 24 hours), then acknowledged.
  if (media.kind === MediaKind.IMAGE && message.text.toLowerCase().includes("reçu")) {
    const response = await fetch("https://api.example.com/receipts", { method: "POST", body: data,
      headers: { Authorization: `Bearer ${ctx.secret("CLE_API")}`, "Content-Type": media.mime } });
    const { id } = await response.json();
    return Reply.text(`Reçu enregistré (n° ${id}). Merci, nous le vérifions.`).quote(message);
  }
  return Reply.text("Bien reçu.").quote(message);
});
```

The same `.image`, `.document`, `.audio` and `.video` exist on a `Say` (a file sent during a call)
and in the reply of `onCallEnd`, `beforeReply`, `afterReply` and `onUnknown`.

On your machine, a run shows what the person sent and what the bot sends back:

```
$ npx technas run . --media ./photo.jpg --message "Ma facture"
Test › [image photo.jpg · 120.4 KB] Ma facture
Bot › Bien reçu.
      replying to local

$ npx technas run . --location 6.13,1.22
Test › [location 6.13, 1.22]
Bot › Noté : 6.13, 1.22.

$ npx technas run . --message "Le menu ?" --reply-to wamid.1
Test › Le menu ?
       replying to wamid.1
Bot › [image] https://example.com/menu.jpg
      Le menu
Bot › [document facture.pdf] https://example.com/facture.pdf
```

To know before you build on it:

- Files reach a bot only when it asks for them: `bot.onMedia`, or `{ media: true }`. For any other
  bot nothing changes, and Technas keeps no file.
- A received file is kept 24 hours by Technas, then erased; its link lives 15 minutes. Download it
  as soon as the message arrives and keep what you need in your own storage. `technas check` says so
  on its `media` line. Never write `media.url` in the logs: the link is signed.
- A received file weighs 16 MB at most. A heavier one does not come: `message.mediaRefused`.
- A bot sends a file by its https address. A file made by the code itself (its bytes) cannot be
  sent in this version: put it online first.
- `Reply.sticker(url)` sends a WebP file of 512 × 512 (100 KB at most, 500 KB when it moves), without caption. It is opened
  account by account: elsewhere the person reads the fallback of your bot. On Instagram and Messenger it leaves as an image.
- When a file of the reply cannot be sent, the other messages are sent and the logs say which file failed.

### Hand-offs to your team

Since 0.9.0 a hand-off does what it says. It starts when your code returns `Reply.handoff(…)`, when
a call ends with `new Say(…).handoff()`, or when the Technas AI has no answer. Then, in production:

1. The person receives the sentence of the hand-off.
2. Your team is told by e-mail and/or on WhatsApp, at the contacts the bot declares (`team`, below):
   the first name, the number, what the person wrote, a link to answer on WhatsApp, and how to give
   the conversation back. 30 e-mails an hour per account at most. Without `team`, the e-mail goes to
   the owner of the account: the address they use to sign in to the Technas Console (later, the
   chat of the Console too).
3. The bot stops answering **this** person (the others are not touched) for `silence` (2 hours by
   default; `Duration.ZERO`: never silent), or until your team gives the conversation back. What the
   person writes meanwhile is kept (20 messages) and sent to your team by e-mail. Right after the
   hand-off the person receives a "Continuer ici" button, in their language (the `langue` of their
   profile, else the `langue` of the bot): it gives the conversation back to the bot at once, and
   your team stays told.
4. The bot answers again when your team gives the conversation back (`technas handback <number>`),
   when the person picks "Continuer ici", or by itself after `silence`.

```js
import { Bot, Duration, Notify, Reply, Team } from "technas/bot";

const bot = new Bot("accueil", {
  fallback: "Un instant, je vous passe quelqu'un.",
  team: new Team({ email: "equipe@example.com",            // who is told at each hand-off
                   whatsapp: "+22890000000",                // told on WhatsApp when its 24 h window is open
                   notify: Notify.BOTH,                     // or Notify.FIRST: WhatsApp first, else the e-mail
                   silence: Duration.minutes(30) }),        // silent 30 min after a hand-off (Duration.ZERO: never)
});

bot.onMessage((message, ctx) =>
  message.text.toLowerCase().includes("conseiller")
    ? Reply.handoff("Je préviens l'équipe : un conseiller vous répond ici.")
    : Reply.text("Bonjour ! Écrivez « conseiller » pour parler à une personne."));

export const handle = bot.handle;
```

`new Team({ email, whatsapp, notify, silence })` takes one contact or two, at least one, checked when the
object is built. `email`: ONE e-mail address (254 characters at most); for several people, give the
address of a group or of a shared mailbox. `whatsapp`: the number of your team, digits only, 8 to 15,
a `+` in front if you like. `notify`: `Notify.BOTH` (the default: both ways) or `Notify.FIRST` (the
first that works: WhatsApp first, else the e-mail). `silence`: how long the bot stays silent after a
hand-off, a `Duration` from 0 to 24 hours, to the minute (`Duration.minutes(30)`, `Duration.hours(1)`);
a bare number is refused (`BotError`), and so are extra seconds. Left out: the default of Technas,
2 hours. `Duration.ZERO`: your team is told, but the bot is never silent for this person. The
contacts are never shown to the people who write, and never come back from Technas.

- **WhatsApp only goes out when its 24 h window is open** between the number of your team and the
  line of the bot. Otherwise the notice goes by e-mail. Each day the bot sends the number of your
  team a summary of the hand-offs and asks for an answer (one word is enough) to keep the window open.
- **Your team answers where it is told.** It answers the e-mail of the notice, or quotes the notice
  on WhatsApp: the bot sends the answer to the person ("Réponse de l'équipe : …") and takes the
  conversation back. The wa.me link of the notice also lets your team write to the person from its
  own number.
- **Declare `team` anyway**, with a mailbox your team reads: the owner of the account is not always
  the one who answers your customers.

```bash
npx technas handoffs                    # who is with your team, and for how long the bot stays silent
npx technas handback +22890000001       # the bot answers this person again
npx technas handback --all              # the bot answers everyone again
```

```text
+22890000001  2026-12-14 08:13:20Z  bot  Je veux parler à un conseiller  with your team · bot silent for 1 h 30 more
    2026-12-14 08:14:20Z  Vous êtes là ?
+22890000002  2026-12-14 07:40:00Z  AI  Vous livrez sur Mars ?  bot answers
Hand a conversation back: technas handback +22890000001
```

From code, with objects: `const { handoffs, pauseS, team } = await t.functions.handoffs()`. Each
`Handoff` has `.number`, `.at` (a `Date`), `.by` (a `HandoffBy` constant: `HandoffBy.BOT`,
`HandoffBy.AI`, `HandoffBy.CALL`, `HandoffBy.FAILURE`), `.said`, `.silentFor` (seconds; 0: the bot
answers), `.waiting` and `.since` (what the person wrote since: `.at`, `.said`). `pauseS` is how long
the silence lasts, in seconds; `team` is true when someone is told: the team, or else the owner of
the account.
`await t.functions.handBack("+22890000001")` gives `true` (or `false`: the bot was already
answering), `await t.functions.handBackAll()` how many people the bot answers again.

The envelope of the account: 20 messages a month are included; past them, each message is paid from your
credits at the price of the country of the person (Meta's rate × 2). `await t.functions.envelope()` reads it,
`t.functions.setDailyCap(n)` sets the cap of a day (20 by default), `t.functions.messagePrice({ country: Country.TG })`
and `t.functions.messagePrices()` give the prices. Packs no longer exist: `buyPack` says so (`gone`) and calls nothing. Alerts and the automatic top-up are objects of `technas/functions`:

```js
import { AutoTopUp, LimitMessage, Threshold } from "technas/functions";

await t.functions.setAlerts(Threshold.percent(20), Threshold.messages(100));
await t.functions.setAutoTopUp(new AutoTopUp({ threshold: Threshold.percent(30), amountEur: 20, monthlyCapEur: 60 }));
bot.onEnvelope(Threshold.percent(20), (alert, ctx) => console.log(`${alert.remaining} messages left`));
bot.limits({ message: new LimitMessage("See you tomorrow!", { times: 1 }) });
```

Calls have the same limits as messages. Technas keeps caps against abuse (per person: 20 calls a day, 200 a
month, 120 minutes a day, 1,200 a month; for the whole bot: 2,000 calls a day, 30,000 a month, 6,000 minutes a
day, 100,000 a month; one call: 30 minutes); you lower them, never raise them. Past a limit the call is not
taken: the voice says your `callMessage` and hangs up, and `bot.onLimit` is told.

```js
import { Bot, Channel, Language, LimitMessage, MaxCallDuration, PerBot, PerUser, Period, Reply } from "technas/bot";

bot.limits(new PerUser({ calls: 3, per: Period.DAY }), new PerUser({ callMinutes: 60, per: Period.MONTH }),
  new PerBot({ callMinutes: 2000, per: Period.MONTH }), new MaxCallDuration({ minutes: 10 }),
  { callAlerts: [80, 95], callMessage: LimitMessage.perLanguage(new Map([
    [Language.EN, "No more calls for now. Call me again {reprise}."],
    [Language.FR, "Plus d'appel pour le moment. Rappelle-moi {reprise}."],
  ]), { default: "No more calls for now. Call me again {reprise}.", times: 1 }) });
bot.onLimit((hit, ctx) => {                       // a message or a call past a limit: hit.channel, hit.scope, hit.period
  if (hit.channel === Channel.CALL && hit.first) return Reply.text(`You can call me again ${hit.localResume()}.`);
  return null;                                    // nothing is written
});
bot.onLimitNear((near, ctx) => ctx.log(`${near.percent} %: ${near.remaining} left`));   // needs callAlerts
```

`new LimitMessage("…")` is said AS IT IS to everybody, whatever their language: only `{reprise}` is written in
the language of the person. `LimitMessage.perLanguage(new Map([[Language.FR, "…"], [Language.EN, "…"]]), { default: "…", times: 1 })`
gives one text per language of the person (`Language.FR`, `En`, `De`, `Es`, `Pt`, `It`; their language is the one of
their profile, else of the country of their number, else of the bot), for `message` and `callMessage` only; without
`default`, the other languages get the sentence of Technas, translated.

`hit.calls`, `hit.callMinutes` or `hit.messages` holds the limit reached (the two others are null), with
`hit.count`, `hit.resetsAt` (a `Date`) and `hit.first`. What `onLimit` returns for a refused call is written to
the person, only while WhatsApp's 24 hours are open. Lift a limit for one person, one thing per grant:
`ctx.limits.grant(hit.sender, { calls: 2 })`, `{ callMinutes: 30 }`, `{ unlimitedCalls: true }`,
`ctx.limits.revokeCalls(hit.sender)`; for messages `{ messages: 100 }`, `{ unlimited: true }`,
`ctx.limits.revoke(person)`. `new PerUser({ messages: 50, per: Period.DAY })` limits the messages of each person
the same way. A country may also be refused by the price of a minute of call:
`bot.countries(new Allowed(Country.TG), new MaxPricePerMinute({ eur: 0.08 }))`, with `MaxPricePerMinute` from
`technas/functions`.

`ctx.limits.usage(Period.DAY)` reads what the person used of a limit of messages, this message included: a `Usage` (`.used`,
`.limit`, `.remaining`, `.resetsAt`), or null. In your tests, `await bot.testLimit("hello")` plays a message past the limit
(`.reply`, `.sent`, `.granted`), `await bot.testCallLimit({ calls: 3 })` a refused call, `await bot.testLimitNear(80)` an alert.


To know before you build on it:

- Without `team`, the e-mail goes to the owner of the account. `technas check` and `technas deploy`
  say so in yellow on their `team` line (`none declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads`); with a number:
  `equipe@example.com · +22890000000 (WhatsApp when its 24 h window is open), both`, then
  `, silent 30 min` or `, never silent` when `silence` is declared.
- When nobody can be told (no `team` and no owner to write to), there is no hand-off. The Technas AI
  does not say it passes the question on: it says it does not have the answer, and the person can
  ask something else. A `Reply.handoff` of your code still sends its sentence as it is, but the bot
  does not go silent.
- A failure is not a hand-off: when the code crashes or is too slow, the person receives the
  `fallback` and your team is told (the e-mail says "a failure"), but the bot does not go silent.
- Voice calls are still answered during the silence: only the written messages go to your team.
- The default 2 hours may change: read `pauseS`, or `technas handoffs`.
- On your machine nothing is silent: `technas run` plays every message and says, under a hand-off,
  what happens in production. `technas chat` shows the silence: after a hand-off the messages are
  not played until `/handback`.

### A web app: a request comes in, JSON goes out

The other kind of hosted function. A bot answers a conversation; a web app answers a request with
JSON, at a public address Technas gives it: the small backend behind a site or a mobile app (a
price list, a booking, a form). Write it with the objects of `technas/web`:

```js
// web.mjs
import { App, Field, Json, Origin, Status } from "technas/web";

const Path = Object.freeze({ Prices: "/api/tarifs", Price: "/api/tarifs/{code}", Bookings: "/api/rendez-vous" });

class Booking {                // the body of a booking: refused (422) before your code when it does not fit
  static fields = { service: Field.text(), day: Field.text(), phone: Field.text() };
}

const app = new App("garage_api", { origins: [new Origin("https://example.com")] });

app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));

app.get(Path.Price, (request, ctx) =>
  request.params.code === "vidange" ? new Json({ price: 15000 }) : Json.error(Status.NOT_FOUND, "unknown service"));

app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
  const booking = request.body;                              // a Booking
  ctx.log("booking", booking.service, booking.day);
  return new Json({ number: request.id }, { status: Status.CREATED });
});

export const handle = app.handle;                            // the one line Technas looks for
```

```bash
technas init garage_api --web             # web.mjs commented for a beginner, its tests, technas.json
technas run garage_api --web              # serve it on http://127.0.0.1:8787 (--port 8787), one line per request
technas run garage_api --get /api/tarifs  # or play one request, without a server
technas check garage_api                  # its routes, its origins, the archive: nothing sent
technas deploy garage_api                 # in service: the command prints its public address
technas invoke garage_api --post /api/rendez-vous --data '{"service":"vidange","day":"2026-12-20","phone":"+22890000001"}'
technas logs garage_api                   # the method, the route, the status, what ctx.log wrote
```

| Object | What it is |
|---|---|
| `new App(name, { origins, timeout, timezone, language, network, sdk })` | The app. `app.get(path, handler)`, `app.delete(path, handler)`, `app.post(path, { body: Type }, handler)` (also `put`, `patch`; without `{ body }` the JSON arrives as it came). `app.testRequest(Method.GET, "/api/tarifs")` plays a request in your tests |
| `Request` | `.id`, `.method` (a `Method` constant), `.path`, `.route` (as declared), `.params` (the parameters of the path), `.query` (read only; `request.queryAs(Type)` for a typed object), `.headers` (`accept-language`, `content-type`, `user-agent` and nothing else), `.body`, `.visitor` (an opaque id, the same for one visitor during one day, never an address), `.origin` |
| `new Json(value, { status: Status.CREATED })` | The answer: an object, a list, a text, a number, `true`, `false` or `null`. The object may be one of your own classes: `new Json(new Booked(request.id, booking))` is written with its own fields, by the same rule as a `ToolResult` of `technas/bot` (nested objects and lists, a `Date` as its ISO text, a `Money` as `{ amount, currency }`, `toJSON` when the object has one). The wire stays JSON, and the object costs nothing you could measure. What cannot be written (a function, a symbol, a bigint, an object that contains itself) is refused when the `Json` is built. `Json.error(Status.NOT_FOUND, "unknown service")` gives `{ "error": "not_found", "message": "unknown service" }`. Returning plain data answers with `Status.OK` |
| `Field.text()`, `.number()`, `.integer()`, `.boolean()`, `.optional()` | The fields of a typed body: a class with `static fields = { … }`. A field missing, one too many or of the wrong type: 422 with `fields`, and your handler is not called |
| `new Origin("https://example.com")` | A site whose pages may read the answers from a browser. `Origin.Any`: every site (a public API). `Origin.local(5173)`: a page served by your machine. None: no page of another site reads the answers |
| `Status`, `Method` | Constants: `Status.OK`, `CREATED`, `ACCEPTED`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `GONE`, `UNPROCESSABLE`, `TOO_MANY_REQUESTS`, `SERVER_ERROR`, `UNAVAILABLE`; `Method.GET`, `POST`, `PUT`, `PATCH`, `DELETE` |

`ctx` is the `Context` of a bot (`ctx.log`, `ctx.secret(name)`, `ctx.now()`, `ctx.remaining()`, and
`ctx.technas` with `{ sdk: true }`), without the memory of a conversation: touching `ctx.state`
throws, with a message that says why. Nothing is kept between two requests.

What the visitor receives when your handler does not answer:

| When | The visitor receives |
|---|---|
| A typed body does not fit | 422 `{ "error": "unprocessable", "message": "…", "fields": ["day", "phone"] }` |
| The handler throws, or returns nothing | 500 `{ "error": "server_error" }`; the trace goes to `technas logs`, never to the visitor |
| A browser asks first (`OPTIONS`) | 204, with the CORS headers when its origin is one of the app; your code is not called |
| The path is not one of the routes | 404 `not_found`, or 405 `method_not_allowed` with an `Allow` header when the path answers another method |
| The body weighs more than 16 KB, or is not a JSON object or list | 413 `payload_too_large`, 400 `bad_request` (on GET and DELETE a body is not read) |
| Too many requests | 429 `rate_limited` with `Retry-After`, or 503 `busy` |
| The code is too slow or crashes before answering | 502 `{ "error": "unavailable" }` |

To know before you build on it:

- JSON only: no HTML page, no file, no cookie, no session, no header of your own, no domain of
  your own. The address is the one Technas gives: a random id, never your name.
- The limits: 16 KB received, 64 KB answered, 20 routes, 5 origins, and 20 requests a minute per
  visitor for now. They are small on purpose.
- The web has its own counters: a busy site never silences your WhatsApp bots, and the reverse.
- A function is either a bot or a web app: two functions of the same account, two entry files.
- The public address needs no key: anyone who has it can call the app. Never answer a secret.
- `technas run --web` listens on 127.0.0.1 only and answers as Technas would (preflight, 404, 405,
  413, 400, CORS); it does not play the limits per visitor.
- The web is a pilot: Technas opens it account by account (hosted bots are open to every account).

### Where your code runs, and packages

Node 22 (or Python 3.13), 128 MB, the standard library. Packages named in the `dependencies` of
`package.json` are installed by `deploy` and `check` for the server (`npm install --omit=dev
--ignore-scripts --os=linux --cpu=x64`), in a temporary copy: your folder is never modified, and
the result is kept in `.technas/deps` (`--no-cache` installs again). `technas run` uses the
packages installed on your machine. `technas/bot` itself travels in the archive: nothing to install.

### Two ways to use it in a flow

- **Your code answers**: `replyWithFunction(bot)` gives `{"type": "ia", "fonction": "suivi_commande"}`. No model
  is called and no AI credit is spent.
- **The AI answers and calls your tools**: `aiWithFunctions(bot)` gives `{"type": "ia", "fonctions": ["suivi_commande"]}`.
  The model sees each tool as `fn__<tool>` (here `fn__etat_commande`). Both take the `Bot` or its name.

### The fallback: never silent

If the code crashes, takes too long or returns something Technas refuses, the person receives the
`fallback` of the bot, and the run shows in `logs` with its outcome (`crash`, `timeout`, `memory`,
`invalid_response`), and your team is told by e-mail when the bot declares one (`team`). A failure
is not a hand-off: the bot keeps answering. The bot does not stay mute. A voice call and the steps around the AI have their
own fallbacks: see the two tables above.

### Limits

- The archive: 10 MB zipped, 50 MB unpacked and 5,000 files at most, checked before anything is
  sent; past a limit, the message gives the size and the five heaviest packages. Left out: `.git`,
  `.technas`, `__pycache__`, `.venv`, `venv`, `.env*`, `.npmrc`, `*.pyc`, `.DS_Store` and links.
  A `node_modules` folder is **included** when `package.json` names no dependency.
- 5 functions per account, 10 versions kept per function, 20 secrets of 4 KB each, 20 settings; `ctx.profile`: 4,096 bytes of JSON per person and per bot.
- `timeout`: how long one answer may take, you choose, from 1 to 30 seconds (3 by default); 6 at most, for the whole bot, when it has a tool called by our AI, answers voice calls or steps in around the AI. 128 MB, an answer of 64 KB at most.
- A call: the voice says 1 to 600 characters per turn (3 to 400 for the greeting), with 3 WhatsApp
  messages at most; one bot per account answers the calls. Keys pressed: 32 at most, ending on `#` or after 3 seconds without a key.
- A call led by our AI: 8 tools, 40 tool calls per call, counted on the AI balance of your account.
- Around the AI: instructions of 2,000 characters at most, a reason of 300 characters for `call.deny`, no choices in the reply of a step.
- Files: 3 sent per reply, by an https address of 2,000 characters at most, a caption of 1,000; a received file of 16 MB at most, kept 24 hours, its link valid 15 minutes.
- From code: text, link, choices, hand-over, and a file by its https address. A file made by the code itself cannot be sent yet: put it online first.
- A web app: 16 KB received, 64 KB answered, 20 routes, 5 origins, 20 requests a minute per visitor for now; its requests are counted apart from the messages of your bots.
- Outbound network is open, declare your hosts in `reseau` (the `network` option of the `Bot`).

### From code, and from the terminal

`t.functions` does what the command does. Functions alone: `import { createTechnasFunctions } from "technas/functions"`.

```js
import { createTechnas } from "technas";
import { TechnasError, callSpeechEvent, check, messageEvent, run, toolCallEvent, toolEvent } from "technas/functions";

const t = createTechnas();
await check("./suivi_commande");                         // what deploy checks; nothing is sent
await run("./suivi_commande", messageEvent("42"));       // on this machine: { ok, outcome, ms, response, logs, state }
await run("./accueil", callSpeechEvent("Où est ma commande ?"));                 // one turn of a voice call
await run("./accueil", toolCallEvent("rembourser", { montant: 150 }));           // the AI is about to call a tool
let fn;
try {
  fn = await t.functions.deploy("./suivi_commande");     // { name, version, events, tools, instructions, versions, secrets, … }
} catch (e) {
  if (e instanceof TechnasError) console.error(e.code, e.defects);   // invalid_function: what to fix, one sentence each
  throw e;
}
await t.functions.secrets.put(fn.name, { CLE_API: process.env.CLE_API, ANCIENNE: null });   // null removes; only the names come back
await t.functions.settings.set(fn.name, "images", "couleur");   // ctx.settings, no deploy; .unset, .list, .put
await t.functions.profiles.export("+22890000000");   // { bot: profile }, by number; .get(name, number), .delete(name, number), .erase(number)
await t.functions.invoke(fn.name, toolEvent("etat_commande", { numero: "42" }));            // { ok, outcome, version, ms, response, logs }
for (const log of await t.functions.logs(fn.name, { limit: 20 })) console.log(log.outcome, log.ms, log.lines);
await t.functions.rollback(fn.name);                     // or rollback(fn.name, 2)
const { handoffs } = await t.functions.handoffs();       // who is with your team: Handoff objects (.number, .by, .said, .waiting…)
if (handoffs[0]?.waiting) await t.functions.handBack(handoffs[0].number);       // the bot answers that person again
await t.functions.handBackAll();                         // everyone: how many people the bot answers again
await t.functions.list(); await t.functions.get(fn.name); await t.functions.remove(fn.name);

// Test before production (opened bot by bot): your team, then the people you invite, then everyone
import { Track } from "technas/bot";

await t.functions.deploy("./suivi_commande", { track: Track.INTERNAL });
await t.functions.addTesters(fn.name, ["22890000000"]);
const tests = await t.functions.promote(fn.name, Track.INTERNAL, Track.EXTERNAL);
console.log(tests.external.link, tests.feedback);        // the link to share, what the testers wrote
await t.functions.promote(fn.name, Track.EXTERNAL, Track.PRODUCTION);
await t.functions.tracks(fn.name);                       // versions, testers and the last 30 days
```

One builder per event, for `run` and `invoke`: `messageEvent`, `toolEvent`, `callStartEvent`, `callSpeechEvent`, `callKeysEvent`,
`callEndEvent`, `beforeReplyEvent`, `toolCallEvent`, `afterReplyEvent`, `unknownEvent`, `dueEvent`. A function
carries `instructions: true` when its bot adds instructions to the AI; the text itself never comes back.
A message with a file, a quote or a place: `messageEvent("Ma facture", { media: await mediaFromFile("./photo.jpg"), replyTo: "wamid.1", location: { latitude: 6.13, longitude: 1.22 } })`;
for `invoke`, `mediaFromUrl("https://…")`: the hosted bot downloads the file from there.

| Command | What it does |
|---|---|
| `technas guide` | The whole path, every command, class, limit and error, on one screen. `--json` gives it as data. No network |
| `technas init [directory] [--more\|--menu] [--runtime node\|python]` | Creates `technas.json` and a bot. `--menu`: a menu with a sub-menu, a number kept in `ctx.db`, and its tests, the shortest start. `--more`: the complete model (state, choices, tools, secret, SDK, a second file, a voice call and its keypad, the steps around the AI, a file received and files sent, a quote, a place) with its tests; without a directory it goes in `mon_bot_exhaustif`. On a terminal, `technas init` alone asks the name, the language and the model. Never replaces a file. `--name` sets the name (default: the folder's) |
| `technas run [directory] --message "42"` | Runs the code on this machine and shows the conversation. Also `--choice oui`, `--tool etat_commande --arg numero=42`, `--secret CLE_API=…`, `--state '{…}'`, `--sender 228…`. A file, a quote, a place: `--media ./photo.jpg [--message "caption"]`, `--reply-to ID`, `--location 6.13,1.22`. A voice call: `--call-start`, `--call-speech "…"`, `--call-keys 1234 [--keys-end timeout]`, `--call-end [--reason silence]`. Around the AI: `--before-reply "…"`, `--tool-call NAME --arg KEY=VALUE`, `--after-reply "answer" [--message "question"]`, `--unknown "…" [--reason off]`. `--raw`: the answer as it travels, and nothing else. The memory of the conversation is kept in `.technas/state.json` |
| `technas chat [directory]` | A live conversation with the bot on this machine: write, pick a button with the arrows, read the memory and the logs beside each answer. `/media FILE [caption]` sends a file of your machine, `/reset` forgets the memory. After a hand-off the bot stays silent, as in production, until `/handback`. Needs a terminal |
| `technas check [directory]` | Everything `deploy` checks, and nothing sent: exit 0 or 1. Its `team` line says who is told at each hand-off, or, in yellow, that nobody is |
| `technas deploy [directory]` | Checks, installs the dependencies, zips, puts a new version in service. `--no-cache`, `--no-key`, `--note "…"` (what this version changes), `--track internal` or `external` (this version for the people of a test only) |
| `technas list` | Your functions; under a bot with a listing: its listing, its `wa.me` link and the QR code of the link |
| `technas versions <name>` | The versions kept, and the one in service |
| `technas tracks <name> [--add NUMBER]` | The tests of a bot and its production: versions, testers, the link to share, what the testers wrote |
| `technas promote <name> --from internal\|external [--to production]` | Moves a tested version up, without a new deploy. Default: one step up |
| `technas rollback <name> [version]` | Back to the previous version, or to the one you name |
| `technas secrets set <name> <KEY>` | Sets a secret. The value is read on standard input, or asked without echo on a terminal. **Never an argument** |
| `technas secrets unset <name> <KEY>` / `technas secrets list <name>` | Removes a secret / lists the names (values never come back) |
| `technas settings set <name> <setting> <value>` | Changes a setting of the bot (`ctx.settings`), without deploying: the next event carries it |
| `technas settings unset <name> <setting>` / `technas settings list <name>` | Back to the default / each setting with its type, choices, default and value now |
| `technas channels connect <name> <instagram\|messenger\|whatsapp> --return-url URL [--reference ID] [--quiet-after-team-reply MINUTES]` / `technas channels disconnect <name> <channel> <account>` / `technas channels list <name>` | A link that connects an account to a bot / the bot answers nothing there any more / the accounts connected |
| `technas profile get <name> <number>` / `technas profile delete <name> <number>` | What a bot keeps of one person (`ctx.profile`) / forget it. By number, never a list |
| `technas profile export <number>` / `technas profile erase <number>` | What each bot of the app keeps of one person / forget them in every bot. Not for sensitive data |
| `technas logs <name> [-n 20] [--follow]` | The last runs: outcome, duration, what `ctx.log` wrote. `--follow` reads again every 2 seconds and prints what is new, until Ctrl-C |
| `technas handoffs` | Who is with your team after a hand-off, most recent first: the number, when, by whom (`bot`, `AI`, `call`, `failure`), what the person wrote, then `with your team · bot silent for 1 h 30 more` or `bot answers` |
| `technas handback <number>` / `technas handback --all` | Gives a conversation (or all of them) back to the bot: it answers again, without waiting for the end of the silence |
| `technas phone` | The phone numbers your bot answers calls on, one per line: the number, then `shared` (lent by Technas) or `own` (yours). `--json` for the same data |
| `technas invoke <name> --message "42"` | Runs the hosted version once and shows the conversation. Also `--choice`, `--tool … --arg …`, `--media https://…` (the hosted bot downloads the file from there), `--reply-to`, `--location`, the same `--call-*` and AI options as `run`, `--raw`, or the event as `'<json>'`. Sends nothing to anyone |
| `technas remove <name>` | Deletes the function, its versions and its secrets |
| `technas upgrade [--check]` | Installs the latest version of `technas` with npm: in this project, or with `-g` where the command is installed globally. `--check` only says whether a newer one exists |

Every command takes `--json` (for a program) and exits 0 when it worked, 1 on an error, 2 on a
wrong command line. An error prints `error: <code>: <message>`, then one defect per line, then
`fix:` and what to do. Neither your Technas secret nor the value of a function secret is ever printed.

On a terminal the command draws: colours, steps that tick while `check` and `deploy` work, a
conversation for `run` and `invoke`. In a pipe, a file or CI it writes plain lines, no colour and
no animation, and `--json` is never touched. Colours are cut by `--no-color`, `NO_COLOR`,
`TERM=dumb` and `CI`; `FORCE_COLOR=1` puts them back in a pipe; `TECHNAS_PLAIN=1` cuts colours,
animation and the closing line of a deploy.

Like `git` or `gh`, the command says when a newer version exists: after a command, at most once a
day, it reads the tags of the public repository and prints `technas X.Y.Z is available (you have
A.B.C). Update: technas upgrade` on stderr. Nothing about you is sent. It stays silent with `--json`,
when stderr is not a terminal, for `guide`, and with `TECHNAS_NO_UPDATE_CHECK=1` or `CI` set.

Errors are `TechnasError` (`import { TechnasError } from "technas/functions"`): `invalid_function` (read `defects`; raised before any call
when the folder itself is wrong), `runtime_missing` (npm or Python is not on this machine),
`not_found`, `unavailable` (hosting is stopped for the moment at Technas), `invalid_request`, `rate_limited`.

For a coding agent, `technas mcp` serves the same commands as an MCP server on standard input and output.
Add it to its configuration:

```json
{ "mcpServers": { "technas": { "command": "technas", "args": ["mcp"], "env": { "TECHNAS_SECRET": "tps_test_…" } } } }
```

Its fourteen tools: `technas_guide`, `technas_init`, `technas_check`, `technas_run`, `technas_deploy`,
`technas_list`, `technas_versions`, `technas_tracks`, `technas_promote`, `technas_rollback`, `technas_logs`, `technas_invoke`,
`technas_remove`, `technas_secrets_list`.
No tool sets a secret: its value never passes through an agent, which gives you the command
`technas secrets set <name> <KEY>` to run yourself.

### The wire format

You do not need it: the objects write it. It is what a bot written before 0.6.0 returns, and such
a bot (a bare `handle(event, ctx)` with a complete `technas.json`) still deploys as it is.

| Event | Your code receives | It returns |
|---|---|---|
| `whatsapp.message` | `{ type, channel, id, text, choice, from, name, country, language, timezone, now, state, media, media_refused?, reply_to, location }` | `{ "actions": [1 to 5], "etat"? }` (`etat`: an object replaces the memory, `null` erases it, absent leaves it) with `{"type": "texte", "texte"}`, `{"type": "lien", "texte", "bouton", "url"}`, `{"type": "media", "genre", "url", "legende"?, "nom"?}` (3 at most; `genre`: `image`, `audio`, `video`, `document`), `{"type": "humain", "texte"}`, `{"type": "choix", "texte", "options": [{"id", "titre"}]}`; `"citer"?`: the id of the message the first message quotes. In the event, `media` is `{ kind, mime, size, name, url, expires }` or `null`, `media_refused` is `too_large`, `unavailable` or `null`, `reply_to` is `{ id }` or `null`, `location` is `{ latitude, longitude }` or `null` |
| `connector.tool` | `{ type, outil, arguments, from }` | `{ "contenu": text, object or list, "liens"?: [2 at most] }` |
| `call.start` | `{ type, call, from, country, language, timezone, now, state }` | `{ "dire": 3 to 400 characters, "etat"? }` |
| `call.speech` | the same, with `text`, `turn`, `elapsed` | `{ "dire": 1 to 600 characters, "fin"?: "raccrocher" or "humain", "actions"?: [3 `texte`, `lien` or `media` at most], "etat"? }` |
| `call.keys` | the same, with `keys` (0-9, `*`, `#`, 32 at most, without the ending `#`), `end` (`terminator`, `timeout` or `max`), `turn`, `elapsed` | the same as `call.speech`. Declared in `evenements` as `call.keys`; it needs `call.speech` unless `appels` is `{ "mode": "ia" }` |
| `call.end` | the same, with `reason`, `duration`, `turns`, `transcript: [{ who, text }]` | `{ "actions"?: [3 `texte`, `lien` or `media` at most], "etat"? }` (an empty object is fine) |
| `ai.before_reply` | `{ type, text, from, …, state }` | `{ "passer": true, "etat"? }` (the AI answers) or `{ "actions": [1 to 5 `texte`, `lien`, `media`, `humain`], "citer"?, "etat"? }` |
| `ai.tool_call` | the same, with `tool`, `arguments` | `{ "decision": "permettre" }`, `{ "decision": "refuser", "raison": 300 characters at most }` or `{ "decision": "modifier", "arguments": {…} }`, each with `"etat"?` |
| `ai.after_reply` | the same, with `reply`, `tools` | `{ "passer": true }` (unchanged) or `{ "actions": […] }` (replaces the answer) |
| `ai.unknown` | the same, with `reason` | `{ "passer": true }` (the hand-over of Technas) or `{ "actions": […] }` (the bot takes over) |

| `web.request` | `{ type, id, method, path, query, headers, body, visitor, origin, language, timezone, now }` | `{ "status": 200 to 599 (never 204 nor 304), "json": anything, `null` allowed }` and nothing else |

A web app declares `"evenements": ["web.request"]` and `"web": { "routes": [{ "method": "GET", "path": "/api/tarifs" }], "origines": ["https://example.com"] }`
(1 to 20 routes; 0 to 5 origins, or `["*"]` alone), and nothing of a bot. The `App` object writes it.

`technas.json` then holds everything: `nom`, `runtime`, `entree`, `evenements`, `outils`, `delai_s`,
`fuseau`, `langue`, `reseau`, `repli`, `consignes`, `medias` (`true` to receive files). With a `Bot`, it holds `runtime` and `entree` only: the rest
is read from the object.

## AI (`llm`)

The Technas AI on its own, paid with **AI credits** bought in advance from Technas and topped up from
the Technas Console. One balance per app and per mode, shared with the `ia` action of your WhatsApp
flows. The balance is checked before each call; the credits used are taken after it.

```js
import { Role, Model } from "technas";

const summary = await t.llm.chat({
  model: Model.BALANCED,                                       // left out: Model.FAST
  messages: [
    { role: Role.SYSTEM, content: "Summarise the text in two sentences." },
    { role: Role.USER, content: longText },
  ],
  maxTokens: 300,                                              // 1 to 4096
  temperature: 0.3,                                            // 0 to 2
});
console.log(summary.content);                                  // also: finishReason, usage, creditsCharged, raw

const { balance } = await t.llm.balance();                     // in AI credits, can be negative
const { models } = await t.llm.models();                      // [{ id, creditsPer1kInput, creditsPer1kOutput }]
```

Models and voices have Technas names, as constants: `import { Model, Voice } from "technas"`. Every call goes through Technas and is
paid with your AI credits: you never need a provider's key. Two kinds of names for a model:

- **what you need**: `Model.FAST`, `Model.BALANCED`, `Model.EXPERT`. Technas picks the model and may change it for a
  better one, without a change in your code.
- **one exact model**: `Model.CLAUDE_SONNET_4_6`. It answers, or you get the error `model_unavailable` (nothing is
  charged). Technas never puts another model in its place without telling you.

| Constant | Name | For |
|---|---|---|
| `Model.FAST` (default) | `technas-fast` | short answers, classification, extraction |
| `Model.BALANCED` | `technas-balanced` | writing, summaries, conversations that need judgement |
| `Model.EXPERT` | `technas-expert` | hard reasoning, long and careful work |
| `Model.CLAUDE_HAIKU_4_5` | `technas/claude-haiku-4-5` | Haiku 4.5, and no other |
| `Model.CLAUDE_SONNET_4_6` | `technas/claude-sonnet-4-6` | Sonnet 4.6, and no other |
| `Model.CLAUDE_OPUS_4_7` | `technas/claude-opus-4-7` | Opus 4.7, and no other |
| `Model.CLAUDE_HAIKU_5_5` | `technas/claude-haiku-5-5` | Haiku 5.5, and no other: the fewest credits |
| `Model.CLAUDE_SONNET_5_6` | `technas/claude-sonnet-5-6` | Sonnet 5.6, and no other |

Haiku 5.5 and Sonnet 5.6 think before they answer. Technas keeps room for it: up to 1,536 tokens on top of your `maxTokens`,
charged like the answer, only when they are used. They ignore `temperature`. Beyond 100,000 tokens of prompt, Haiku 5.5
costs five times more credits.

**The model of a whole bot.** One word, and every `ctx.technas.llm.chat` and `stream` of the bot uses it. A `model` on
one call wins. Without it: `Model.FAST`. Outside a bot: `createTechnas({ model })`.

```js
import { Bot, Model } from "technas/bot";

const bot = new Bot("conseil", { sdk: true, timeout: 15, model: Model.CLAUDE_SONNET_4_6 });
```

To change it from the Console, without deploying, give a `Setting` instead:

```js
import { Bot, Model, Setting } from "technas/bot";

const bot = new Bot("conseil", { sdk: true, timeout: 15,
  model: new Setting("modele", { default: Model.FAST, choices: [Model.FAST, Model.CLAUDE_SONNET_4_6] }) });
```

It is the model YOUR code calls. The AI that calls your tools and the voice of the calls stay the ones of Technas. A bot
has 3 seconds to answer by default, and a larger model is slower: give it time with `timeout`.

The price in credits belongs to the name, not to the model behind it: `t.llm.models()` gives it, per
1,000 tokens read and per 1,000 tokens written (`await t.llm.catalog()`: the list alone). Leave `model` out and Technas uses `Model.FAST`.

- `chat` is one call, one answer; `t.llm.stream(request)` gives it piece by piece (see below). `responseFormat: ResponseFormat.JSON` asks for JSON.
- `label: "answer correction"` says what the call is for: the Console shows it on the movement of your AI credits instead of "AI by the API". Never sent to the model. In a bot, `ctx.technas` adds the bot, the person (their name, else their number, masked by Technas) and the message by itself.
- The request is checked before any call: 1 to 100 messages, roles `system`, `user` or `assistant`,
  `content` a string, `maxTokens` 1 to 4096, `temperature` 0 to 2. Otherwise `TechnasError`
  `invalid_request` with `status` 0, and nothing is sent.
- **Not enough credits**: `TechnasError` with `code` `insufficient_credits` and `status` 402. Nothing was
  called, nothing was charged. Tell your user that the AI credits must be topped up from the Technas
  Console. Do not retry in a loop: `error.retryable` is `false`.
- Other codes: `unknown_model` (422), `ai_not_available` (404), `rate_limited` (429) and `unavailable`
  (503, nothing charged); only the last two are worth retrying.
- **The key stays on your server.** Never call `t.llm` from a browser or a mobile app: anyone could read
  the key there and spend your AI credits. Your front end calls YOUR server, which calls Technas.

## Voice (`speech`) and streaming

`t.speech` hears, speaks and talks, paid with the same AI credits as `t.llm`: per minute of audio heard,
per 1,000 characters said, per 1,000 tokens of a voice-to-voice turn.

```js
const heard = await t.speech.transcribe({ audio: buffer, filename: "note.ogg", language: Language.FR }); // 25 MB, 10 min
console.log(heard.text, heard.durationSeconds, heard.creditsCharged);

const said = await t.speech.synthesize({ text: "Bonjour et bienvenue.", voice: Voice.NINA, format: AudioFormat.MP3 });   // said.audio: Uint8Array

for await (const chunk of t.llm.stream({ model: Model.FAST, messages })) {
  process.stdout.write(chunk.content);        // the last chunk has usage and creditsCharged
}
```

A text that mixes languages, one voice, each part with its own accent, and a recording between them:

```js
import { RecordedPart, SpokenPart } from "technas/speech";

const note = await t.speech.synthesize({ text: [new SpokenPart("Tu as dit :", "fr"), new SpokenPart("I go to the market.", "en")] });
const intro = await t.speech.synthesize({ text: [new SpokenPart("Voici ton bilan, préparé par", "fr"), await RecordedPart.fromFile("name.wav")] });
```

Voices: `Voice.ALBA` (default), `Voice.ELIOTT`, `Voice.FLORE`, `Voice.NINA`, `Voice.OSCAR`, `Voice.SOPHIE`, and
`Voice.MARIN` (`Voice.CALL`, the voice of the calls), `Voice.CEDAR`.
They also work in the `voice` of a voice-to-voice session.

Voice to voice (live calls) speaks the OpenAI Realtime events, unchanged. It opens a WebSocket with a
header: Node 22 has it built in; before, pass the `ws` package (`createTechnas({ WebSocket })`).

```js
const session = await t.speech.realtime();
session.send({ type: "session.update", session: { instructions: "Sois bref." } });
for await (const event of session) { /* each turn is charged when response.done arrives */ }
```

A tool that already speaks OpenAI Realtime (LiveKit, Pipecat…) connects with
`t.speech.realtimeEndpoint()`: give it `baseUrl` and `apiKey`. Server side only.

## Identity (`identity`)

Technas Identity checks that a name matches an identity document. The person opens a Technas link and shows the
document and a live selfie to the provider, in the browser; your app never sees the document, only the verdict and
the name read on it. One verification per person and per app: once verified, `start` gives it again without a new
link. The answer never carries an image, a document number or a birth date. Paid by the account in Technas credits,
at the verdict the provider charges (an abandoned session costs nothing). The service is off by default: the Technas
Console opens it per environment; for a hosted bot, Technas opens it account by account.

```js
import { IdentityState } from "technas/identity";
import { Country } from "technas/bot";

const v = await t.identity.start({ person: "user-42", declaredName: "Awa Mensah", country: Country.TG });
sendToThePerson(v.url);                     // IdentityVerification: .url (not enumerable), .expiresAt, .state

const s = await t.identity.status({ person: "user-42" });
if (s.verified) console.log(s.name, s.since, s.document.country);   // the name READ on the document
if (s.state === IdentityState.TO_REVIEW) { /* a person of your team decides in the Console */ }
```

`person` is YOUR stable identifier of the person (letters, digits and `. : @ + - _`, 128 at most). `IdentityState`:
`OPEN`, `IN_PROGRESS`, `VERIFIED`, `TO_REVIEW`, `REJECTED` (another name: start again with the right one), `EXPIRED`,
`CANCELED`, `WITHDRAWN` (erased on request); `status.pending` says a verification is under way. A request refused
before the network is an `IdentityError` (`invalid_request`); what Technas refuses is a `TechnasError`.

In a hosted bot, `ctx.identity` speaks for the person who wrote: Technas knows them, the code cannot verify somebody
else. Its errors are typed: `IdentityNotAvailable` (account not opened, or a bot deployed with an older package:
deploy it again), `NoCreditsForIdentity`, `IdentityUnavailable` (try again), `IdentityError`.

```js
import { Country, Bot, Reply, ReportQuestion } from "technas/bot";

bot.onMessage(async (message, ctx) => {
  const s = await ctx.identity.status();
  if (s.verified) return Reply.text(`Bonjour ${s.name}`);
  const v = await ctx.identity.start("Awa Mensah", { country: Country.TG });
  return v.url ? Reply.link("Vérifie ton identité ici :", { button: "Ouvrir", url: v.url }) : Reply.text("Vérification en cours.");
});

// In a test: nobody is verified until you say so.
bot.testIdentity.verify("MENSAH Awa");      // also .review(), .reject(), .withdraw(), .started, .closed = true
```

**The level report.** `Reply.report(style, { ... })` sends a PDF Technas draws: page 1 the result and the total
time, then one line per question (`new ReportQuestion(number, skill, correct, seconds)`: never the question, its
options, the answer or the correction), then the signature, the identity line and a QR code to a public page that
confirms the report (`verifiable`, true by default). The name read on the document and « Identité vérifiée » appear
only when Technas Identity verified the person: Technas writes them, never the code. It says « niveau estimé »
(`estimate`) or « résultat d'entraînement », never « certifié ». A report counts as a file (3 per reply).

```js
return Reply.report(CardStyle.KENTE, { name: "Akossiwa KPODAR", big: "B1", language: "Anglais",
  questions: [new ReportQuestion(1, "Écoute", true, 14), new ReportQuestion(2, "Grammaire", false, 31)],
  figures: [["Score", "14/20"]], uiLanguage: Language.FR, fileName: "niveau-anglais.pdf" });
```

`style` is one of `CARD_STYLES`; `uiLanguage` one of `CARD_UI_LANGUAGES` (fr, en, es, de, pt, it; null: French).

**The test run.** `run: new TestRun({ mode: TestMode.WRITTEN, questions: 20, totalSeconds: 540, skills: [new SkillScore("Écoute", 7, 10)], readReceipts: true })`
joins how the test went (`TestMode.WRITTEN`, `TestMode.CALL`, `TestMode.LISTENING`; 1 to 200 questions; 8 skills at
most). The verification page shows the mode, the number of questions, the total time, the score per skill and
whether WhatsApp read receipts were on (`readReceipts`): the time counts from reading when they are, from sending
otherwise. Never a question or an answer. Without `run`, nothing changes.

**A share card** (0.44.0). `Reply.card(model, { ... })` sends an image Technas draws from your words: a level, a streak, a result
to put in a WhatsApp status. It is drawn after your code answered: it costs nothing of your timeout. Opened account by account:
elsewhere the card is not sent, and `technas logs` says so.

```js
return Reply.text("Bravo !").card(CardModel.KENTE_VERTICAL, { family: CardFamily.LEVEL, name: "Akossiwa KPODAR", big: "B2", language: "Anglais",
  detail: "Intermédiaire avancé", figures: [["Écoute", "78 %"]], caption: "Ton niveau estimé" });
```

`cardModels()` lists the 52 models: a style of `CARD_STYLES` (the last eight, `CARD_PREMIUM_STYLES`, are the premium ones), then
`-vertical` (1080 x 1920) or `-carre` (1080 x 1080). `family` is `niveau`, `serie`, `progression`, `examen`, `theme` or `resultat`.
Only `resultat` (a quiz, a session) takes `overline`, `footer` (null: « niveau estimé »; `""`: the date alone) and `note`.
`verifiable: true` adds a QR code to a public page that confirms the card; `run` joins the test run, as for a report. A card
counts as a file (3 per reply), and is not sent during a `Say` nor after a call.

**A public page for a card** (0.44.0). `ctx.preuves` publishes a card of family `niveau` or `resultat`, with the EXPLICIT consent
of the person, asked just before. It is null where Technas does not offer it, so test it first.

```js
if (ctx.preuves && message.choice === "publier") {
  const url = ctx.preuves.publier(card, { consentement: true });     // card: new Card(model, { ... })
  return Reply.text(`Ta page : ${url}`);
}
```

The page shows the card, the first name only, never the caption; search engines do not index it and it lives a limited time.
`consentement` is exactly `true`, or `ProofError` is thrown and nothing is published. Two pages per answer. The person takes a page
down with `ctx.preuves.retirer(tokenOrAddress)`: true when it is withdrawn, false for an unknown page or someone else's. In your
tests: `bot.testMessage("oui", { proofs: true })`, then `result.wire.preuves`.

## A limit reached: `LimitReached`

Every limit that can stop a bot or a call is in the Console (Developers › Limits): its value, today's usage,
what happens when it is reached. A call that hits one throws `LimitReached`, whatever the product, with the
limit as a constant. The owner and the team of the account are told too, once a day per limit.

```js
import { Limit, LimitReached, Period } from "technas";
import { Currency } from "technas/pay";

try {
  await t.pay.payments.create({ amount: new Money(5000, Currency.XOF), reference: "order-42", customer, returnUrl });
} catch (error) {
  if (!(error instanceof LimitReached)) throw error;
  if (error.limit === Limit.SANDBOX_REQUESTS_PER_DAY) { /* a test key is done for today: use a live key */ }
  else if (error.period === Period.MINUTE) await new Promise((r) => setTimeout(r, (error.retryAfter ?? 60) * 1000));
}
```

`error.limit` is a `Limit` code (null when the server named none), `error.value` the limit itself,
`error.period` a `Period`, `error.retryAfter` seconds or null. It is also the error of its product
(`TechnasError`, `TechnasPayError` as `PayLimitReached`): code that catches those keeps working, and
`instanceof` says LimitReached.

`bot.countries(new Allowed(Country.TG, Country.BJ))`, `new Blocked(Country.FR)` or `new MaxPricePerMessage({ eur: 0.01 })` (import them from "technas/functions"; `bot.pays(new Autorises(Pays.TG))`, `Interdits`, `PrixMaxParMessage` in French): a message from a country refused never reaches the bot, is logged (`pays.refuse`) and costs nothing; `{ message: new LimitMessage("...") }` answers it. `t.functions.setCountries("shop", new Allowed(Country.TG))` and `t.functions.countries("shop")` change and read it without deploying. `bot.limits({ abuseMessage: new LimitMessage("...") })`: your text at the anti-abuse cap of Technas, once a day. In every text, `{reprise}` becomes the time the conversation starts again, at the time of the person.

**Bursts.** A person who writes in three bubbles, or forwards five photos at once, reaches `onMessage` ONCE: Technas waits 2.5 seconds of calm, then hands you `message.texts` (every text, in order; `message.text` joins them) and `message.medias` (every file; `message.media` is the first). A message alone is unchanged. `bot.groupBursts(new BurstGrouping({ waitS: 3 }))` sets the wait, 0 to 5 seconds (import it from "technas/functions"; `bot.regrouper(new Regroupement({ attenteS: 3 }))` in French). A tap, a shared place, « stop » or a payment word never waits. The anti-abuse cap only stops robots (more than 30 messages in 10 seconds).

**Countries.** `Country.fromPhone("+22890000000")` is `Country.TG`, read on the calling code with the same table as the prices (`+1` by area code: Canada, else the United States). `Country.BR.nameIn(Language.FR)` is "Brésil" (French, English, German, Spanish, Portuguese, Italian), `Country.TG.timezones` is `[Timezone.AFRICA_LOME]`, `Country.TG.callingCode` is "228"; a `Country` IS its ISO code (`String(Country.TG) === "TG"`). In a handler, `ctx.user.country` is the country of the person who wrote (`ctx.user.phone`: their number; `ctx.user` is null when nobody wrote). A person of a country that `bot.countries(...)` refuses gets an apology that names their country in their language, once a day (« Sorry, this service is not available in your country (Brazil) yet. »); yours: `bot.countries(new Allowed(Country.TG), { refusalMessage: new CountryMessage("We only deliver in Togo, not in {country}.") })`, none: `CountryMessage.silent()`. Each apology is a service message, at the price of that country. Import `Country`, `CountryMessage` and `User` from "technas/bot". In French: `Pays.depuisLeNumero(...)`, `.nomEn(Language.FR)`, `.fuseaux`, `.indicatif`, `ctx.utilisateur.pays`, `bot.pays(new Autorises(Pays.TG), { messageDeRefus: new MessageDePays("Nous ne livrons pas encore {pays}.") })`, `MessageDePays.silence()`.

## Tests

```bash
npm install && npm test
```

MIT licence.
