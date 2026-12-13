# Technas for JavaScript and TypeScript

Payments, user accounts, WhatsApp flows, AI and voice behind **one client and one secret**. [Lire en français](README.fr.md).
What people build with it: [technas.fr/sdk](https://technas.fr/sdk).

```js
import { createTechnas } from "technas";

const t = createTechnas();                       // reads TECHNAS_SECRET

const payment = await t.pay.payments.create({
  amount: 5000, reference: "order-42",
  customer: { email: "awa@example.com", name: "Awa Mensah" },
  returnUrl: "https://shop.example/thanks",
});
console.log(payment.checkoutUrl);

const user = await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
const check = await t.accounts.tokens.verify(accessToken);

const { lines } = await t.whatsapp.lines.list();
await t.whatsapp.flows.put(lines[0].phoneNumberId, flow);

const { content } = await t.llm.chat({ messages: [{ role: "user", content: "Bonjour" }] });   // Model.FAST
const said = await t.speech.synthesize({ text: "Bonjour et bienvenue." });                      // Voice.ALBA
```

## Pick your package

Like a toolkit that ships in several builds, Technas comes in variants. Same code, different cuts:

| You want | Install |
|---|---|
| Everything | `technas` (this package): `import { createTechnas } from "technas"` |
| Payments only | [`@technas/pay`](https://github.com/Technas-Organization/technas-pay-node), or `import { createPay } from "technas/pay"` |
| User accounts only | [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node), or `import { createTechnasAccounts } from "technas/accounts"` |
| WhatsApp flows only | `import { createTechnasWhatsApp } from "technas/whatsapp"` |
| AI only | `import { createTechnasLlm } from "technas/llm"` |
| Voice only | `import { createTechnasSpeech } from "technas/speech"` |

The full package depends on the thin ones, never the reverse: a thin package pulls in nothing from
another product. The entry points `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/llm` and `technas/speech` let a bundler keep only the product you import.

## Install

```bash
npm install github:Technas-Organization/technas-node#v0.3.0
```

Node 18.17+. Types included.

Your secret comes from the [console](https://console.technas.fr) (**Developers › Keys**):
`tps_test_…` for the sandbox (no real money, sandbox users), `tps_live_…` for production. Put it
in `TECHNAS_SECRET`.

## What is inside

| | |
|---|---|
| `t.pay.payments` | `create`, `get`, `getByReference`, `cancel`, `refund`, `list` |
| `t.pay.refunds` / `t.pay.balance` | `get` / `get`, `topUp` |
| `t.pay.webhooks` | `verify`, `handle` (signed webhooks) |
| `t.pay.client` | The whole thin `@technas/pay` client, for everything else (payout destination, card account, currency rules, ready-made app routes…) |
| `t.accounts.users` | `resolve`, `get`, `list`, `setRoles`, `disable`, `enable`, `revokeSessions` |
| `t.accounts.roles` / `t.accounts.tokens` | `list`, `declare` / `verify` |
| `t.accounts.config()` | What your app plugs in to sign users in |
| `t.whatsapp.lines` | `list` (your WhatsApp numbers, and the test pilot number) |
| `t.whatsapp.flows` | `validate`, `get`, `put`, `remove` (the conversation flow of a number) |
| `t.whatsapp.calls` | `get`, `put`, `remove`, `keysPressed` (the voice that answers a number's WhatsApp calls, and its keypad) |
| `t.llm` | `models`, `balance`, `chat` (the Technas AI, paid with prepaid AI credits) |

Each product keeps its own documentation: [payments](https://github.com/Technas-Organization/technas-pay-node#readme),
[accounts](https://github.com/Technas-Organization/technas-accounts-node#readme). The full API reference lives in the console
(**Developers › Reference**).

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
      actions: [{ type: "choix", texte: "Bonjour {prenom} ! Que voulez-vous savoir ?",
        choix: [{ id: "horaires", titre: "Nos horaires" }, { id: "question", titre: "Une autre question" }] }],
      suite: { horaires: "horaires", question: "poser", "*": "reponse_ia" },
    },
    horaires: { actions: [{ type: "texte", texte: "Du lundi au samedi, de 8 h à 19 h." }], puis: "accueil" },
    poser: { actions: [{ type: "texte", texte: "Posez votre question." }], suite: { "*": "reponse_ia" } },
    reponse_ia: { actions: [{ type: "ia" }], suite: { "*": "reponse_ia" } },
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

- `{ type: "ia" }` answers the person's last text message from the information your app set in the
  console (WhatsApp AI settings); when it does not know, it hands over to a person. Optional `consigne`
  (500 characters), one per step. Without AI or credits, the handoff message is sent: never silence.
- `paiement` never carries a link: Technas creates it. `modele` (a Meta message template) is refused.
- `put` refuses a wrong flow whole: `TechnasError` with `code` `invalid_flow` and `defects`. Other codes:
  `not_found` (404), `line_taken` (409), `too_large` (413, over 192 KB), `rate_limited`, `unavailable`.
- `phoneNumberId` is a string of 5 to 30 digits, read from `lines.list()`; anything else throws
  `not_found` before any call (the same code the server gives for a number outside your app).

Rules for code agents, with a complete example: [AGENTS.md](AGENTS.md) (French), [llms.txt](llms.txt).

## WhatsApp calls: the voice that answers, and the keypad

A number can answer its WhatsApp calls with a voice. You give it its instructions, its first sentence and a
`Voice`. During the call, the caller can open the keypad of the phone: `keypad` says what happens to the keys,
one of three choices.

```js
import { createTechnas, Key, Voice } from "technas";
import { Keypad } from "technas/whatsapp";

const t = createTechnas();
await t.whatsapp.calls.put(phoneNumberId, {
  instructions: "You answer for Salon Awa. Key 1: opening hours (Mon-Sat, 8 am to 7 pm). Key 2: the address.",
  greeting: "Salon Awa, bonjour !",
  voice: Voice.NINA,
  keypad: Keypad.toVoice({ accept: [Key.ONE, Key.TWO] }),
});
```

| Choice | The voice | Your server |
|---|---|---|
| `Keypad.toVoice()` | learns each key and answers it, following `instructions` | receives nothing |
| `Keypad.toVoiceAndApp(url)` | learns the keys, with what your server answered | receives the keys |
| `Keypad.toApp(url)` | never sees the keys: the choice for a code | receives the keys |

`accept` keeps some keys only (`Key.ZERO` to `Key.NINE`, `Key.STAR`, `Key.HASH`; the twelve by default). Without
`keypad`, keys are ignored. Keys entered in one go (a code, then `#`) arrive together.

Your server receives the keys as a signed POST on `url` (HTTPS). Read it with the RAW body:

```js
import { keysReply } from "technas/whatsapp";

app.post("/technas/keys", express.raw({ type: "*/*" }), async (req, res) => {
  let event;
  try {
    event = await t.whatsapp.calls.keysPressed(req.body, req.get("X-Technas-Signature"));
  } catch {
    return res.status(400).json({});
  }
  const order = await findOrder(event.digits);          // "42#": never log it, it can be a code
  res.json(keysReply(order ? `Order ${order.number} is ready.` : "No order under this number."));
});
```

`keysReply(note)` is what the voice should know about these keys (ignored with `Keypad.toApp`). `event.keys` and
`event.digits` are hidden from `console.log` and `JSON.stringify`. `calls.get(id)` reads the setting,
`calls.remove(id)` stops answering. Calls are opened number by number by Technas: until then the server answers
`calls_not_available`.

## AI (`llm`)

The Technas AI on its own, paid with **AI credits** bought in advance from Technas and topped up from
the Technas Console. One balance per app and per mode, shared with the `ia` action of your WhatsApp
flows. The balance is checked before each call; the credits used are taken after it.

```js
import { Model } from "technas";

const summary = await t.llm.chat({
  model: Model.BALANCED,                                       // left out: Model.FAST
  messages: [
    { role: "system", content: "Summarise the text in two sentences." },
    { role: "user", content: longText },
  ],
  maxTokens: 300,                                              // 1 to 4096
  temperature: 0.3,                                            // 0 to 2
});
console.log(summary.content);                                  // also: finishReason, usage, creditsCharged, raw

const { balance } = await t.llm.balance();                     // in AI credits, can be negative
const { models } = await t.llm.models();                      // [{ id, creditsPer1kInput, creditsPer1kOutput }]
```

Models and voices have Technas names, as constants: `import { Model, Voice } from "technas"`. You never
write a provider's identifier: Technas resolves the name, so the model behind it can change without a
change in your code.

| Constant | Name | For |
|---|---|---|
| `Model.FAST` (default) | `technas-fast` | short answers, classification, extraction |
| `Model.BALANCED` | `technas-balanced` | writing, summaries, conversations that need judgement |
| `Model.EXPERT` | `technas-expert` | hard reasoning, long and careful work |

The price in credits belongs to the name, not to the model behind it: `t.llm.models()` gives it, per
1,000 tokens read and per 1,000 tokens written. Leave `model` out and Technas uses `Model.FAST`.

- `chat` is one call, one answer; `t.llm.stream(request)` gives it piece by piece (see below). `responseFormat: "json_object"` asks for JSON.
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
const heard = await t.speech.transcribe({ audio: buffer, filename: "note.ogg", language: "fr" }); // 25 MB, 10 min
console.log(heard.text, heard.durationSeconds, heard.creditsCharged);

const said = await t.speech.synthesize({ text: "Bonjour et bienvenue.", voice: Voice.NINA, format: "mp3" });   // said.audio: Uint8Array

for await (const chunk of t.llm.stream({ model: Model.FAST, messages })) {
  process.stdout.write(chunk.content);        // the last chunk has usage and creditsCharged
}
```

Voices: `Voice.ALBA` (default), `Voice.ELIOTT`, `Voice.FLORE`, `Voice.NINA`, `Voice.OSCAR`, `Voice.SOPHIE`.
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

## Tests

```bash
npm install && npm test
```

MIT licence.
