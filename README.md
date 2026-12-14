# Technas for JavaScript and TypeScript

Payments, user accounts, WhatsApp flows, your bot's code hosted for you, AI and voice behind **one client and one secret**. [Lire en français](README.fr.md).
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

await t.functions.deploy("./suivi_commande");    // your own code behind the bot, hosted by Technas (pilot)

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
| Hosted bot code only | `import { createTechnasFunctions } from "technas/functions"` |
| AI only | `import { createTechnasLlm } from "technas/llm"` |
| Voice only | `import { createTechnasSpeech } from "technas/speech"` |

The full package depends on the thin ones, never the reverse: a thin package pulls in nothing from
another product. The entry points `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/functions`, `technas/llm` and `technas/speech` let a bundler keep only the product you import.

## Install

```bash
npm install github:Technas-Organization/technas-node#v0.5.0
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
| `t.whatsapp.connectors` / `t.whatsapp.salonBot` | `catalog`, `list`, `put`, `remove` (what the AI step can read elsewhere) / a ready-made salon bot |
| `t.functions` | `deploy`, `list`, `get`, `rollback`, `remove`, `logs`, `invoke`, `secrets.put` (the code of your WhatsApp bot, hosted by Technas; also the `technas` command) |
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
- **Connectors** let an `ia` action read live data. `t.whatsapp.connectors.catalog()` lists them;
  `t.whatsapp.connectors.put(phoneNumberId, "beautygo", { cle: "bgo_pk_…" })` links one to a number
  (checked at once: a wrong key throws `invalid_connector` with `defects`; secret fields never come
  back from `t.whatsapp.connectors.list(phoneNumberId)`); `t.whatsapp.connectors.remove(phoneNumberId, name)`
  unlinks it. The action names what it uses: `{ type: "ia", connecteurs: ["beautygo"] }`, and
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

Rules for code agents, with a complete example: [AGENTS.md](AGENTS.md) (French), [llms.txt](llms.txt).

## Host your bot's code

> **Pilot.** Hosted functions open on request: ask Technas to add your account. Until then every
> call answers `unavailable`, which means your account is not in the pilot yet.

A flow is data. When the bot needs YOUR logic (look up an order, compute a quote, call your own
API), write a function: Technas hosts it and runs it on each message. No server to keep up, no
webhook to receive. From an empty folder to a bot that answers:

```bash
export TECHNAS_SECRET=tps_test_…                           # the same secret as the rest of the SDK
npx technas init suivi_commande --runtime node             # technas.json and bot.mjs; never replaces a file
npx technas deploy suivi_commande                          # zips the folder, puts version 1 in service
npx technas secrets set suivi_commande CLE_API < cle.txt   # the value comes on standard input, never as an argument
npx technas invoke suivi_commande --message "42"           # runs it once, as WhatsApp would: the answer and the logs
```

`npm install` brings the `technas` command: run it with `npx technas`, or as `technas` in an npm script. It needs nothing more than the package. `--runtime python` works just as well: the command deploys either.

Then put the action in a flow, in a step that waits for free text (`import { replyWithFunction, aiWithFunctions } from "technas/whatsapp"`):

```js
import { createTechnas } from "technas";
import { replyWithFunction } from "technas/whatsapp";

const t = createTechnas();
const flow = {
  depart: "accueil",
  etapes: {
    accueil: { actions: [{ type: "texte", texte: "Bonjour ! Quel est votre numéro de commande ?" }], suite: { "*": "suivi" } },
    suivi: { actions: [replyWithFunction("suivi_commande")], suite: { "*": "suivi" } },
  },
};
const { lines } = await t.whatsapp.lines.list();
const pilot = lines.find((l) => l.pilot);                // test mode: the shared pilot number
await t.whatsapp.flows.put(pilot.phoneNumberId, flow);
```

Watch it, and go back when a version misbehaves:

```bash
npx technas logs suivi_commande -n 20   # the last runs: outcome, duration, what ctx.log wrote
npx technas versions suivi_commande
npx technas rollback suivi_commande     # the previous version (or: rollback suivi_commande 2)
```

### What you write

A folder with `technas.json` (the manifest, keys in French like the flows) and your code:

```json
{ "nom": "suivi_commande", "runtime": "node", "entree": "bot.mjs",
  "evenements": ["whatsapp.message", "connector.tool"],
  "outils": [{ "nom": "etat_commande", "description": "Donne l'état d'une commande à partir de son numéro.",
               "parametres": { "type": "object", "properties": { "numero": { "type": "string" } }, "required": ["numero"] } }],
  "delai_s": 3, "memoire_mo": 128, "reseau": ["api.example.com"],
  "repli": "Un instant, je reviens vers vous." }
```

`nom` (a lowercase letter, then 1 to 31 lowercase letters, digits or underscores), `runtime`
(`python` or `node`) and `entree` are required. The rest has defaults: `evenements`
`["whatsapp.message"]`, `outils` `[]`, `delai_s` 3, `memoire_mo` 128, `reseau` `[]`.

The entry file exports `handle(event, ctx)`:

```js
// bot.mjs
export async function handle(event, ctx) {
  if (event.type === "whatsapp.message") {
    ctx.log("message", event.text);
    return { actions: [{ type: "texte", texte: `Commande ${event.text} : en préparation.` }] };
  }
  if (event.type === "connector.tool" && event.outil === "etat_commande") {
    return { contenu: { numero: event.arguments.numero, etat: "en préparation" } };
  }
  return { actions: [{ type: "humain" }] };
}
```

`ctx.secrets` is what `secrets set` stored, `ctx.log(...)` is what `logs` shows; `ctx.deadline`,
`ctx.function` and `ctx.version` are there too.

| Your code receives | When | It returns |
|---|---|---|
| `{"type": "whatsapp.message", "text": "…", "from": "22890000000", "name": "Awa"}` | a person writes in a step whose action is `{"type": "ia", "fonction": "suivi_commande"}` | `{"actions": […]}`: 1 to 5 actions among `{"type": "texte", "texte"}`, `{"type": "lien", "texte", "bouton", "url"}` (2 links at most, a button of 20 characters at most, `https://` only) and `{"type": "humain", "texte"}` (hands over to your team) |
| `{"type": "connector.tool", "outil": "etat_commande", "arguments": {…}, "from": "…"}` | the AI of a step whose action is `{"type": "ia", "fonctions": ["suivi_commande"]}` calls one of your `outils` | `{"contenu": …, "liens": […]}`: `contenu` is a text or an object the AI reads; `liens` (optional) is a list of `{"texte", "bouton", "url"}` sent as buttons |

### Two ways to use it in a flow

- **Your code answers**: `replyWithFunction("suivi_commande")` gives `{"type": "ia", "fonction": "suivi_commande"}`. No model
  is called and no AI credit is spent.
- **The AI answers and calls your tools**: `aiWithFunctions("suivi_commande")` gives `{"type": "ia", "fonctions": ["suivi_commande"]}`.
  The model sees each of your `outils` as `fn__<tool>` (here `fn__etat_commande`).

### The fallback: never silent

If the code crashes, takes too long or returns something else than the table above, the person
receives the `repli` of the manifest, and the run shows in `logs` with its outcome (`crash`,
`timeout`, `memory`, `invalid_response`). The bot does not stay mute.

### Limits (v1)

- The archive: 1 MB and 200 files at most, checked before anything is sent. Left out: `.git`,
  `__pycache__`, `.venv`, `venv`, `.env*`, `*.pyc`, `.DS_Store` and links. `node_modules` is
  **included** when it exists: dependencies leave with the code.
- 5 functions per account, 10 versions kept per function, 20 secrets of 4 KB each.
- A run: 6 seconds at most (`delai_s`, 3 by default), 128 MB, an answer of 64 KB at most.
- From code: text, link and hand-over. No choices, media or payment yet: keep those in the flow.
- Outbound network is open, declare your hosts in `reseau`.

### From code, and from the terminal

`t.functions` does what the command does. Functions alone: `import { createTechnasFunctions } from "technas/functions"`.

```js
import { createTechnas } from "technas";
import { TechnasError, messageEvent } from "technas/functions";

const t = createTechnas();
let fn;
try {
  fn = await t.functions.deploy("./suivi_commande");     // { name, version, events, tools, versions, secrets, … }
} catch (e) {
  if (e instanceof TechnasError) console.error(e.code, e.defects);   // invalid_function: what to fix, one sentence each
  throw e;
}
await t.functions.secrets.put(fn.name, { CLE_API: process.env.CLE_API, ANCIENNE: null });   // null removes; only the names come back
const run = await t.functions.invoke(fn.name, messageEvent("42"));   // { ok, outcome, version, ms, response, logs }
for (const log of await t.functions.logs(fn.name, { limit: 20 })) console.log(log.outcome, log.ms, log.lines);
await t.functions.rollback(fn.name);                     // or rollback(fn.name, 2)
await t.functions.list(); await t.functions.get(fn.name); await t.functions.remove(fn.name);
```

| Command | What it does |
|---|---|
| `technas init [directory] --runtime python\|node` | Creates `technas.json` and an example bot that answers both events. Never replaces a file. `--name` sets the name (default: the folder's) |
| `technas deploy [directory]` | Checks the manifest and the limits, zips the folder, puts a new version in service |
| `technas list` | Your functions |
| `technas versions <name>` | The versions kept, and the one in service |
| `technas rollback <name> [version]` | Back to the previous version, or to the one you name |
| `technas secrets set <name> <KEY>` | Sets a secret. The value is read on standard input, or asked without echo on a terminal. **Never an argument** |
| `technas secrets unset <name> <KEY>` / `technas secrets list <name>` | Removes a secret / lists the names (values never come back) |
| `technas logs <name> [-n 20]` | The last runs: outcome, duration, what `ctx.log` wrote |
| `technas invoke <name> '<json>'` / `technas invoke <name> --message "42"` | Runs the function once with this event (or a `whatsapp.message` with this text). Sends nothing to anyone |
| `technas remove <name>` | Deletes the function, its versions and its secrets |

Every command takes `--json` (what the API returned, for a program) and exits 0 when it worked,
1 on an error, 2 on a wrong command line. An error prints `error: <code>: <message>`, then one
defect per line. Neither your Technas secret nor the value of a function secret is ever printed.

Errors are `TechnasError` (`import { TechnasError } from "technas/functions"`): `invalid_function` (read `defects`; raised before any call
when the folder itself is wrong), `not_found`, `unavailable` (your account is not in the pilot yet),
`invalid_request`, `rate_limited`.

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
