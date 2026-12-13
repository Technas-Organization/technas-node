# Technas pour JavaScript et TypeScript

Les paiements, les comptes de vos utilisateurs, vos parcours WhatsApp, l'IA et la voix derrière **un seul client et un seul secret**.
[Read in English](README.md). Ce qu'on construit avec : [technas.fr/sdk](https://technas.fr/sdk).

```js
import { createTechnas } from "technas";

const t = createTechnas();                       // lit TECHNAS_SECRET

const payment = await t.pay.payments.create({
  amount: 5000, reference: "commande-42",
  customer: { email: "awa@exemple.com", name: "Awa Mensah" },
  returnUrl: "https://boutique.exemple/merci",
});
console.log(payment.checkoutUrl);

const user = await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
const check = await t.accounts.tokens.verify(jetonDAcces);

const { lines } = await t.whatsapp.lines.list();
await t.whatsapp.flows.put(lines[0].phoneNumberId, parcours);

const { content } = await t.llm.chat({ messages: [{ role: "user", content: "Bonjour" }] });   // Model.FAST
const dit = await t.speech.synthesize({ text: "Bonjour et bienvenue." });                       // Voice.ALBA
```

## Choisir son paquet

Comme une boîte à outils livrée en plusieurs variantes, Technas se prend à la carte. Le même
code, plusieurs découpes :

| Vous voulez | Installer |
|---|---|
| Tout | `technas` (ce paquet) : `import { createTechnas } from "technas"` |
| Les paiements seuls | [`@technas/pay`](https://github.com/Technas-Organization/technas-pay-node), ou `import { createPay } from "technas/pay"` |
| Les comptes seuls | [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node), ou `import { createTechnasAccounts } from "technas/accounts"` |
| Les parcours WhatsApp seuls | `import { createTechnasWhatsApp } from "technas/whatsapp"` |
| L'IA seule | `import { createTechnasLlm } from "technas/llm"` |
| La voix seule | `import { createTechnasSpeech } from "technas/speech"` |

Le paquet complet dépend des paquets minces, jamais l'inverse : un paquet mince ne tire rien d'un
autre produit. Les entrées `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/llm` et `technas/speech` laissent un empaqueteur ne garder que le produit que vous importez.

## Installer

```bash
npm install github:Technas-Organization/technas-node#v0.3.0
```

Node 18.17 ou plus. Types fournis.

Votre secret vient de la [console](https://console.technas.fr) (**Développeurs › Clés**) :
`tps_test_…` pour le bac à sable (aucun argent réel, utilisateurs du bac à sable), `tps_live_…`
pour la production. Posez-le dans `TECHNAS_SECRET`.

## Ce qu'il y a dedans

| | |
|---|---|
| `t.pay.payments` | `create`, `get`, `getByReference`, `cancel`, `refund`, `list` |
| `t.pay.refunds` / `t.pay.balance` | `get` / `get`, `topUp` |
| `t.pay.webhooks` | `verify`, `handle` (webhooks signés) |
| `t.pay.client` | Tout le client mince `@technas/pay`, pour le reste (numéro de reversement, compte carte, règles de devise, routes toutes faites pour l'app…) |
| `t.accounts.users` | `resolve`, `get`, `list`, `setRoles`, `disable`, `enable`, `revokeSessions` |
| `t.accounts.roles` / `t.accounts.tokens` | `list`, `declare` / `verify` |
| `t.accounts.config()` | Ce que votre app branche pour connecter ses utilisateurs |
| `t.whatsapp.lines` | `list` (vos numéros WhatsApp, et le numéro pilote en test) |
| `t.whatsapp.flows` | `validate`, `get`, `put`, `remove` (le parcours de conversation d'un numéro) |
| `t.whatsapp.calls` | `get`, `put`, `remove`, `keysPressed` (la voix qui décroche les appels WhatsApp d'un numéro, et son pavé numérique) |
| `t.llm` | `models`, `balance`, `chat` (l'IA de Technas, payée en crédits IA prépayés) |

Chaque produit garde sa documentation : [paiements](https://github.com/Technas-Organization/technas-pay-node#readme),
[comptes](https://github.com/Technas-Organization/technas-accounts-node/blob/main/README.fr.md). La référence complète de l'API est dans
la console (**Développeurs › Référence**).

## Parcours WhatsApp

Un parcours est un bot écrit en **données** : du JSON aux clés françaises, joué par Technas sur le
numéro WhatsApp de votre app. Aucun serveur à héberger, aucun webhook à recevoir. Chaque étape envoie
des actions (`texte`, `choix`, `media`, `lien`, `paiement`, `humain`, `ia`) et dit où mène la réponse
(`suite`, ou `puis` pour enchaîner tout de suite).

```js
const parcours = {
  depart: "accueil",
  mots: { menu: "accueil" },                   // « menu » ramène au début, d'où qu'on soit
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

const bilan = await t.whatsapp.flows.validate(parcours);      // { valid, defects } : ne lève jamais pour un parcours faux
if (!bilan.valid) throw new Error(bilan.defects.join("\n"));

const { lines, pilotJoinCode } = await t.whatsapp.lines.list();
const pilote = lines.find((ligne) => ligne.pilot);            // en test : le numéro pilote partagé de Technas
await t.whatsapp.flows.put(pilote.phoneNumberId, parcours, { notUnderstood: "Écrivez menu pour revenir." });
// Sur WhatsApp, envoyez `test <pilotJoinCode>` à pilote.displayNumber : pendant 24 h, vous parlez à VOTRE parcours.
```

- `{ type: "ia" }` répond au dernier message texte de la personne à partir des informations saisies
  dans la console (réglage IA de WhatsApp) ; quand elle ne sait pas, elle passe la main à un humain.
  `consigne` facultative (500 signes), une seule par étape. Sans IA ou sans crédits, le message de
  renvoi part : jamais de silence.
- `paiement` ne porte jamais de lien : Technas le crée. `modele` (modèle de message Meta) est refusé.
- `put` refuse un parcours faux en entier : `TechnasError` de `code` `invalid_flow`, avec `defects`.
  Autres codes : `not_found` (404), `line_taken` (409), `too_large` (413, plus de 192 Ko),
  `rate_limited`, `unavailable`.
- `phoneNumberId` est une chaîne de 5 à 30 chiffres, lue dans `lines.list()` ; sinon `not_found`
  avant tout appel.

Règles pour les agents de code, avec un exemple complet : [AGENTS.md](AGENTS.md), [llms.txt](llms.txt).

## Appels WhatsApp : la voix qui décroche, et le pavé numérique

Un numéro peut répondre à ses appels WhatsApp par une voix. Vous lui donnez sa consigne, sa première phrase et une
`Voice`. Pendant l'appel, l'appelant peut ouvrir le pavé numérique de son téléphone : `keypad` dit ce que deviennent
les touches, un choix parmi trois.

```js
import { createTechnas, Key, Voice } from "technas";
import { Keypad } from "technas/whatsapp";

const t = createTechnas();
await t.whatsapp.calls.put(phoneNumberId, {
  instructions: "Tu réponds pour le Salon Awa. Touche 1 : les horaires (lun-sam, 8 h - 19 h). Touche 2 : l'adresse.",
  greeting: "Salon Awa, bonjour !",
  voice: Voice.NINA,
  keypad: Keypad.toVoice({ accept: [Key.ONE, Key.TWO] }),
});
```

| Choix | La voix | Votre serveur |
|---|---|---|
| `Keypad.toVoice()` | apprend chaque touche et y répond, selon `instructions` | ne reçoit rien |
| `Keypad.toVoiceAndApp(url)` | apprend les touches, avec ce que votre serveur a répondu | reçoit les touches |
| `Keypad.toApp(url)` | ne voit jamais les touches : le choix pour un code | reçoit les touches |

`accept` ne garde que certaines touches (`Key.ZERO` à `Key.NINE`, `Key.STAR`, `Key.HASH` ; les douze par défaut).
Sans `keypad`, les touches sont ignorées. Des touches composées d'un trait (un code, puis `#`) arrivent ensemble.

Votre serveur reçoit les touches par un POST signé sur `url` (HTTPS). Lisez-le avec le corps BRUT :

```js
import { keysReply } from "technas/whatsapp";

app.post("/technas/keys", express.raw({ type: "*/*" }), async (req, res) => {
  let evenement;
  try {
    evenement = await t.whatsapp.calls.keysPressed(req.body, req.get("X-Technas-Signature"));
  } catch {
    return res.status(400).json({});
  }
  const commande = await trouverLaCommande(evenement.digits);   // « 42# » : ne le journalisez jamais, ce peut être un code
  res.json(keysReply(commande ? `La commande ${commande.numero} est prête.` : "Aucune commande sous ce numéro."));
});
```

`keysReply(note)` est ce que la voix doit savoir de ces touches (ignoré avec `Keypad.toApp`). `evenement.keys` et
`evenement.digits` sont cachés à `console.log` et à `JSON.stringify`. `calls.get(id)` relit le réglage,
`calls.remove(id)` arrête de décrocher. Les appels s'ouvrent numéro par numéro, par Technas : d'ici là le serveur
répond `calls_not_available`.

## IA (`llm`)

L'IA de Technas, seule, payée en **crédits IA** achetés à l'avance chez Technas et rechargés depuis la
Console Technas. Un solde par app et par mode, partagé avec l'action `ia` de vos parcours WhatsApp. Le
solde est vérifié avant chaque appel ; les crédits consommés sont débités après.

```js
import { Model } from "technas";

const resume = await t.llm.chat({
  model: Model.BALANCED,                                       // sans modèle : Model.FAST
  messages: [
    { role: "system", content: "Résume le texte en deux phrases." },
    { role: "user", content: texteLong },
  ],
  maxTokens: 300,                                              // 1 à 4096
  temperature: 0.3,                                            // 0 à 2
});
console.log(resume.content);                                   // aussi : finishReason, usage, creditsCharged, raw

const { balance } = await t.llm.balance();                     // en crédits IA, peut être négatif
const { models } = await t.llm.models();                      // [{ id, creditsPer1kInput, creditsPer1kOutput }]
```

Les modèles et les voix portent des noms Technas, en constantes : `import { Model, Voice } from "technas"`.
Vous n'écrivez jamais l'identifiant d'un fournisseur : Technas résout le nom, et le modèle derrière peut
changer sans toucher à votre code.

| Constante | Nom | Pour |
|---|---|---|
| `Model.FAST` (défaut) | `technas-fast` | réponses courtes, tri, extraction |
| `Model.BALANCED` | `technas-balanced` | rédaction, résumés, conversations qui demandent du jugement |
| `Model.EXPERT` | `technas-expert` | raisonnement difficile, travail long et soigné |

Le prix en crédits est attaché au nom, pas au modèle derrière : `t.llm.models()` le donne, pour 1 000
jetons lus et pour 1 000 jetons écrits. Sans `model`, Technas prend `Model.FAST`.

- `chat` : un appel, une réponse ; `t.llm.stream(demande)` la donne au fil de l'eau (voir plus bas). `responseFormat: "json_object"` demande du JSON.
- La requête est vérifiée avant tout appel : 1 à 100 messages, rôles `system`, `user` ou `assistant`,
  `content` en chaîne, `maxTokens` de 1 à 4096, `temperature` de 0 à 2. Sinon `TechnasError`
  `invalid_request` de `status` 0, et rien ne part.
- **Crédits insuffisants** : `TechnasError` de `code` `insufficient_credits` et de `status` 402. Rien n'a
  été appelé, rien n'a été débité. Dites à votre utilisateur que les crédits IA sont à recharger depuis
  la Console Technas. Ne réessayez pas en boucle : `error.retryable` vaut `false`.
- Autres codes : `unknown_model` (422), `ai_not_available` (404), `rate_limited` (429) et `unavailable`
  (503, rien de débité) ; seuls les deux derniers se réessaient.
- **La clé reste sur votre serveur.** N'appelez jamais `t.llm` depuis un navigateur ni une app mobile :
  n'importe qui y lirait la clé et dépenserait vos crédits IA. Votre interface appelle VOTRE serveur,
  qui appelle Technas.

## Voix (`speech`) et flux

`t.speech` écoute, parle et converse, payé avec les mêmes crédits IA que `t.llm` : par minute d'audio
écoutée, pour 1 000 caractères dits, pour 1 000 jetons d'un tour de voix à voix.

```js
const entendu = await t.speech.transcribe({ audio: buffer, filename: "note.ogg", language: "fr" }); // 25 Mo, 10 min
const dit = await t.speech.synthesize({ text: "Bonjour et bienvenue.", voice: Voice.NINA });       // dit.audio : Uint8Array

for await (const morceau of t.llm.stream({ model: Model.FAST, messages })) {
  process.stdout.write(morceau.content);      // le dernier morceau porte usage et creditsCharged
}
```

Voix : `Voice.ALBA` (défaut), `Voice.ELIOTT`, `Voice.FLORE`, `Voice.NINA`, `Voice.OSCAR`, `Voice.SOPHIE`.
Elles valent aussi pour la `voice` d'une session de voix à voix.

Le voix à voix (appels en direct) parle les événements OpenAI Realtime, tels quels. Il ouvre un
WebSocket avec un en-tête : Node 22 l'a d'origine ; avant, passez le paquet `ws`
(`createTechnas({ WebSocket })`).

```js
const session = await t.speech.realtime();
session.send({ type: "session.update", session: { instructions: "Sois bref." } });
for await (const evenement of session) { /* chaque tour est débité à son response.done */ }
```

Un outil qui parle déjà OpenAI Realtime (LiveKit, Pipecat…) se branche avec
`t.speech.realtimeEndpoint()` : donnez-lui `baseUrl` et `apiKey`. Côté serveur seulement.

## Tests

```bash
npm install && npm test
```

Licence MIT.
