# Technas pour JavaScript et TypeScript

Les paiements, les comptes de vos utilisateurs, vos parcours WhatsApp, le code de votre bot hébergé pour vous, l'IA et la voix derrière **un seul client et un seul secret**.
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

await t.functions.deploy("./suivi_commande");    // votre propre code derrière le bot, hébergé par Technas (pilote)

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
| Le code du bot hébergé seul | `import { createTechnasFunctions } from "technas/functions"` |
| L'IA seule | `import { createTechnasLlm } from "technas/llm"` |
| La voix seule | `import { createTechnasSpeech } from "technas/speech"` |

Le paquet complet dépend des paquets minces, jamais l'inverse : un paquet mince ne tire rien d'un
autre produit. Les entrées `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/functions`, `technas/llm` et `technas/speech` laissent un empaqueteur ne garder que le produit que vous importez.

## Installer

```bash
npm install github:Technas-Organization/technas-node#v0.5.0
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
| `t.whatsapp.connectors` / `t.whatsapp.salonBot` | `catalog`, `list`, `put`, `remove` (ce que l'étape IA peut lire ailleurs) / un bot de salon tout prêt |
| `t.functions` | `deploy`, `list`, `get`, `rollback`, `remove`, `logs`, `invoke`, `secrets.put` (le code de votre bot WhatsApp, hébergé par Technas ; aussi la commande `technas`) |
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
- **Connecteurs** : ils donnent à une action `ia` de quoi lire des données à jour.
  `t.whatsapp.connectors.catalog()` les liste ;
  `t.whatsapp.connectors.put(phoneNumberId, "beautygo", { cle: "bgo_pk_…" })` en relie un à un numéro
  (vérifié sur-le-champ : une clé fausse lève `invalid_connector`, avec `defects` ; un champ secret ne
  revient jamais de `t.whatsapp.connectors.list(phoneNumberId)`) ;
  `t.whatsapp.connectors.remove(phoneNumberId, name)` le débranche. L'action nomme ce dont elle se
  sert : `{ type: "ia", connecteurs: ["beautygo"] }`, et `t.whatsapp.flows.validate(flow, phoneNumberId)`
  refuse un connecteur inconnu ou non relié.
- **Bot de salon tout prêt** : avec la clé publique d'un site relié BeautyGo,
  `const parcours = await t.whatsapp.salonBot(phoneNumberId, process.env.BEAUTYGO_KEY)` relie le
  connecteur `beautygo` et rend un parcours complet (accueil, soins et prix, créneaux libres, lien de
  réservation, renvoi à l'équipe). Il ne range rien : modifiez-le, puis `flows.put`. Le bot lit les
  vrais soins, prix et créneaux, puis envoie un bouton qui ouvre la réservation dans BeautyGo ; il ne
  réserve jamais lui-même. `import { salonFlow } from "technas/whatsapp"` rend le même parcours sans
  aucun appel.
- `paiement` ne porte jamais de lien : Technas le crée. `modele` (modèle de message Meta) est refusé.
- `put` refuse un parcours faux en entier : `TechnasError` de `code` `invalid_flow`, avec `defects`.
  Autres codes : `not_found` (404), `line_taken` (409), `too_large` (413, plus de 192 Ko),
  `rate_limited`, `unavailable`.
- `phoneNumberId` est une chaîne de 5 à 30 chiffres, lue dans `lines.list()` ; sinon `not_found`
  avant tout appel.

Règles pour les agents de code, avec un exemple complet : [AGENTS.md](AGENTS.md), [llms.txt](llms.txt).

## Héberger le code de votre bot

> **Pilote.** Les fonctions hébergées s'ouvrent sur demande : demandez à Technas d'ajouter votre
> compte. D'ici là chaque appel répond `unavailable`, ce qui veut dire que votre compte n'est pas
> encore dans le pilote.

Un parcours est une donnée. Quand le bot a besoin de VOTRE logique (retrouver une commande,
calculer un devis, appeler votre propre API), écrivez une fonction : Technas l'héberge et la joue à
chaque message. Aucun serveur à tenir, aucun webhook à recevoir. Du dossier vide au bot qui répond :

```bash
export TECHNAS_SECRET=tps_test_…                           # le même secret que le reste du SDK
npx technas init suivi_commande --runtime node             # technas.json et bot.mjs ; ne remplace jamais un fichier
npx technas deploy suivi_commande                          # zippe le dossier, met la version 1 en service
npx technas secrets set suivi_commande CLE_API < cle.txt   # la valeur arrive sur l'entrée standard, jamais en argument
npx technas invoke suivi_commande --message "42"           # la joue une fois, comme WhatsApp : la réponse et le journal
```

`npm install` apporte la commande `technas` : lancez-la par `npx technas`, ou par `technas` dans un script npm. Elle ne demande rien de plus que le paquet. `--runtime python` marche tout autant : la commande dépose l'un comme l'autre.

Posez ensuite l'action dans un parcours, dans une étape qui attend un texte libre (`import { replyWithFunction, aiWithFunctions } from "technas/whatsapp"`) :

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
const pilot = lines.find((l) => l.pilot);                // en test : le numéro pilote partagé
await t.whatsapp.flows.put(pilot.phoneNumberId, flow);
```

Suivez-la, et revenez en arrière quand une version se comporte mal :

```bash
npx technas logs suivi_commande -n 20   # les derniers passages : issue, durée, ce que ctx.log a écrit
npx technas versions suivi_commande
npx technas rollback suivi_commande     # la version précédente (ou : rollback suivi_commande 2)
```

### Ce que vous écrivez

Un dossier avec `technas.json` (le manifeste, aux clés françaises comme les parcours) et votre code :

```json
{ "nom": "suivi_commande", "runtime": "node", "entree": "bot.mjs",
  "evenements": ["whatsapp.message", "connector.tool"],
  "outils": [{ "nom": "etat_commande", "description": "Donne l'état d'une commande à partir de son numéro.",
               "parametres": { "type": "object", "properties": { "numero": { "type": "string" } }, "required": ["numero"] } }],
  "delai_s": 3, "memoire_mo": 128, "reseau": ["api.example.com"],
  "repli": "Un instant, je reviens vers vous." }
```

`nom` (une minuscule, puis 1 à 31 minuscules, chiffres ou tirets bas), `runtime` (`python` ou
`node`) et `entree` sont obligatoires. Le reste a des valeurs par défaut : `evenements`
`["whatsapp.message"]`, `outils` `[]`, `delai_s` 3, `memoire_mo` 128, `reseau` `[]`.

Le fichier d'entrée exporte `handle(event, ctx)` :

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

`ctx.secrets` est ce que `secrets set` a rangé, `ctx.log(...)` ce que `logs` montre ; `ctx.deadline`,
`ctx.function` et `ctx.version` y sont aussi.

| Votre code reçoit | Quand | Il rend |
|---|---|---|
| `{"type": "whatsapp.message", "text": "…", "from": "22890000000", "name": "Awa"}` | une personne écrit dans une étape dont l'action est `{"type": "ia", "fonction": "suivi_commande"}` | `{"actions": […]}` : 1 à 5 actions parmi `{"type": "texte", "texte"}`, `{"type": "lien", "texte", "bouton", "url"}` (2 liens au plus, un bouton de 20 signes au plus, `https://` seulement) et `{"type": "humain", "texte"}` (passe la main à votre équipe) |
| `{"type": "connector.tool", "outil": "etat_commande", "arguments": {…}, "from": "…"}` | l'IA d'une étape dont l'action est `{"type": "ia", "fonctions": ["suivi_commande"]}` appelle un de vos `outils` | `{"contenu": …, "liens": […]}` : `contenu` est un texte ou un objet que l'IA lit ; `liens` (facultatif) est une liste de `{"texte", "bouton", "url"}` envoyés en boutons |

### Deux façons de s'en servir dans un parcours

- **Votre code répond** : `replyWithFunction("suivi_commande")` rend `{"type": "ia", "fonction": "suivi_commande"}`. Aucun
  modèle n'est appelé, aucun crédit IA n'est dépensé.
- **L'IA répond et appelle vos outils** : `aiWithFunctions("suivi_commande")` rend `{"type": "ia", "fonctions": ["suivi_commande"]}`.
  Le modèle voit chacun de vos `outils` sous le nom `fn__<outil>` (ici `fn__etat_commande`).

### Le repli : jamais de silence

Si le code plante, traîne ou rend autre chose que le tableau ci-dessus, la personne reçoit le
`repli` du manifeste, et le passage paraît dans `logs` avec son issue (`crash`, `timeout`, `memory`,
`invalid_response`). Le bot ne reste pas muet.

### Limites (v1)

- L'archive : 1 Mo et 200 fichiers au plus, vérifiés avant tout envoi. Laissés de côté : `.git`,
  `__pycache__`, `.venv`, `venv`, `.env*`, `*.pyc`, `.DS_Store` et les liens. `node_modules` est
  **inclus** s'il existe : les dépendances partent avec le code.
- 5 fonctions par compte, 10 versions gardées par fonction, 20 secrets de 4 Ko chacun.
- Un passage : 6 secondes au plus (`delai_s`, 3 par défaut), 128 Mo, une réponse de 64 Ko au plus.
- Depuis le code : texte, lien et passage à l'équipe. Pas encore de choix, de média ni de paiement :
  gardez-les dans le parcours.
- Le réseau sortant est ouvert, déclarez vos hôtes dans `reseau`
  (*outbound network is open, declare your hosts in `reseau`*).

### Depuis le code, et depuis le terminal

`t.functions` fait ce que fait la commande. Les fonctions seules : `import { createTechnasFunctions } from "technas/functions"`.

```js
import { createTechnas } from "technas";
import { TechnasError, messageEvent } from "technas/functions";

const t = createTechnas();
let fn;
try {
  fn = await t.functions.deploy("./suivi_commande");     // { name, version, events, tools, versions, secrets, … }
} catch (e) {
  if (e instanceof TechnasError) console.error(e.code, e.defects);   // invalid_function: quoi corriger, une phrase par défaut
  throw e;
}
await t.functions.secrets.put(fn.name, { CLE_API: process.env.CLE_API, ANCIENNE: null });   // null retire ; seuls les noms reviennent
const run = await t.functions.invoke(fn.name, messageEvent("42"));   // { ok, outcome, version, ms, response, logs }
for (const log of await t.functions.logs(fn.name, { limit: 20 })) console.log(log.outcome, log.ms, log.lines);
await t.functions.rollback(fn.name);                     // ou rollback(fn.name, 2)
await t.functions.list(); await t.functions.get(fn.name); await t.functions.remove(fn.name);
```

| Commande | Ce qu'elle fait |
|---|---|
| `technas init [dossier] --runtime python\|node` | Crée `technas.json` et un bot d'exemple qui répond aux deux événements. Ne remplace jamais un fichier. `--name` fixe le nom (par défaut : celui du dossier) |
| `technas deploy [dossier]` | Vérifie le manifeste et les limites, zippe le dossier, met une nouvelle version en service |
| `technas list` | Vos fonctions |
| `technas versions <nom>` | Les versions gardées, et celle en service |
| `technas rollback <nom> [version]` | Retour à la version précédente, ou à celle que vous nommez |
| `technas secrets set <nom> <CLE>` | Pose un secret. La valeur est lue sur l'entrée standard, ou demandée sans écho au terminal. **Jamais en argument** |
| `technas secrets unset <nom> <CLE>` / `technas secrets list <nom>` | Retire un secret / liste les noms (les valeurs ne ressortent jamais) |
| `technas logs <nom> [-n 20]` | Les derniers passages : issue, durée, ce que `ctx.log` a écrit |
| `technas invoke <nom> '<json>'` / `technas invoke <nom> --message "42"` | Joue la fonction une fois avec cet événement (ou un `whatsapp.message` portant ce texte). N'envoie rien à personne |
| `technas remove <nom>` | Supprime la fonction, ses versions et ses secrets |

Chaque commande accepte `--json` (ce que l'API a rendu, pour un programme) et sort avec 0 quand
tout s'est bien passé, 1 sur une erreur, 2 sur une ligne de commande fausse. Une erreur écrit
`error: <code>: <message>`, puis un défaut par ligne. Ni votre secret Technas ni la valeur d'un
secret de fonction ne sont jamais affichés.

Les erreurs sont des `TechnasError` (`import { TechnasError } from "technas/functions"`) : `invalid_function` (lisez `defects` ; levée
avant tout appel quand c'est le dossier qui est faux), `not_found`, `unavailable` (votre compte
n'est pas encore dans le pilote), `invalid_request`, `rate_limited`.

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
