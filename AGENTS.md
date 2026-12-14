# technas (Node, TypeScript) : règles pour un agent de code

Consignes pour un assistant de code. Appliquez-les dans l'application de l'utilisateur, pas dans ce dépôt. Le README détaille chaque produit ; les types (`src/*.d.ts`) commentent chaque fonction.

Un seul client, un seul secret, six produits : les paiements (`t.pay`), les comptes des utilisateurs (`t.accounts`), les parcours WhatsApp (`t.whatsapp`), le code du bot hébergé par Technas (`t.functions`, en pilote), l'IA de Technas (`t.llm`) et la voix (`t.speech`). Vous partez d'un besoin ? Allez aux [recettes](#recettes--partir-du-besoin).

## Avant de commencer

1. Node.js 18.17+ (ou Bun, Deno), **côté serveur seulement**. Jamais dans un navigateur, une app mobile ou un fichier `"use client"` : le secret y serait lisible.
2. `TECHNAS_SECRET` doit exister dans l'environnement serveur ou dans `.env`, et commencer par `tps_test_`. S'il manque, demandez-le à l'utilisateur. **N'en inventez pas, ne l'affichez pas, ne le loggez pas, ne le commitez pas.** Vérifiez que `.env` est ignoré par git. (`TECHNAS_PAY_SECRET`, l'ancien nom, est encore lu.)
3. Installez : `npm install github:Technas-Organization/technas-node#v0.5.0` (les fonctions hébergées et la commande `technas` arrivent avec la 0.5.0 ; les connecteurs WhatsApp et le bot de salon arrivent avec la 0.4.0 ; les constantes `Model` et `Voice` avec la 0.3.0 ; `technas/whatsapp`, `technas/llm` et `technas/speech` avec la 0.2.0).

```js
// lib/technas.js
import { createTechnas } from "technas";

export const technas = createTechnas();   // lit TECHNAS_SECRET au premier appel
```

Un seul produit dans le bundle : `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/functions`, `technas/llm` ou `technas/speech`.

## Quel produit pour quoi

| Besoin | Appel | Règles détaillées |
|---|---|---|
| Faire payer, rembourser, recevoir les webhooks | `technas.pay.payments.create(...)`, `technas.pay.webhooks.handle(...)` | `node_modules/@technas/pay/AGENTS.md` |
| Retrouver ou créer le compte d'un utilisateur, vérifier un jeton | `technas.accounts.users.resolve(...)`, `technas.accounts.tokens.verify(token)` | README de [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node#readme) |
| Lister les numéros WhatsApp de l'app | `technas.whatsapp.lines.list()` | ci-dessous |
| Vérifier un parcours sans rien enregistrer | `technas.whatsapp.flows.validate(flow)` | ci-dessous |
| Mettre un parcours sur un numéro (remplace l'ancien) | `technas.whatsapp.flows.put(phoneNumberId, flow, { notUnderstood })` | ci-dessous |
| Lire le parcours d'un numéro | `technas.whatsapp.flows.get(phoneNumberId)` | ci-dessous |
| Retirer le parcours d'un numéro | `technas.whatsapp.flows.remove(phoneNumberId)` | ci-dessous |
| Brancher le bot sur un service (agenda, catalogue) | `technas.whatsapp.connectors.catalog()`, `connectors.list(phoneNumberId)`, `connectors.put(phoneNumberId, name, config)`, `connectors.remove(phoneNumberId, name)` | [Connecteurs](#whatsapp--connecteurs) |
| Un bot de salon prêt à l'emploi (soins, prix, créneaux, lien de réservation) | `technas.whatsapp.salonBot(phoneNumberId, beautygoKey)`, `salonFlow(options)` | [Bot de salon](#bot-de-salon-tout-prêt) |
| Mettre SA logique derrière le bot WhatsApp (code hébergé par Technas) | `technas.functions.deploy(directory)`, `technas.functions.invoke(name, event)`, ou la commande `technas` | [Fonctions hébergées](#fonctions-hébergées--le-code-du-bot) |
| Faire répondre l'IA (résumer, classer, rédiger…) | `technas.llm.chat({ model, messages })` | [IA](#ia--technasllm) |
| Lister les modèles, lire le solde de crédits IA | `technas.llm.models()`, `technas.llm.balance()` | [IA](#ia--technasllm) |

## WhatsApp : ce qu'est un parcours

Un parcours est un bot décrit en **données** : un objet JSON aux clés **en français**, joué par Technas sur le numéro WhatsApp de l'app. Aucun serveur à héberger, aucun webhook à recevoir. Le SDK l'envoie tel quel.

```js
{
  depart: "accueil",                 // la première étape
  mots: { menu: "accueil" },         // un mot qui ramène à une étape, d'où qu'on soit
  etapes: {
    accueil: {
      actions: [ /* ce que le bot envoie, 5 au plus */ ],
      suite: { horaires: "horaires", "*": "reponse_ia" },   // réponse -> étape suivante
    },
    // ...
  },
}
```

Une étape :

- `actions` : la liste de ce que le bot envoie, **5 au plus**.
- `suite` : où aller selon la réponse. La clé est l'`id` d'un choix de l'étape, ou `"*"` pour un texte libre.
- `puis` : enchaîne tout de suite sur une autre étape, sans attendre de réponse. Jamais avec `suite`, jamais après des choix.
- `retenir` : range la réponse sous ce nom ; `{nom}` la ressort dans les textes suivants. Exige une `suite`.
- Sans `suite` ni `puis`, l'étape **termine** la conversation.

`{prenom}` insère le prénom de la personne. 200 étapes au plus ; un parcours fait au plus 192 Ko.

### Les actions

| `type` | Champs | Règles |
|---|---|---|
| `texte` | `texte` | 4 096 signes au plus |
| `choix` | `texte`, `choix: [{ id, titre, description? }]`, `bouton?` | 3 choix sans description = des boutons ; au-delà, ou avec une description, une liste (ouverte par `bouton`). `id` : lettres, chiffres, `_ . -`, 64 au plus, uniques. Chaque `id` a sa `suite` (ou l'étape a `"*"`) |
| `media` | `genre` (`image`, `document`, `video`, `audio`), `url`, `legende?` | `url` en `https://` ; pas de légende sur un audio |
| `lien` | `texte`, `bouton`, `url` | Un bouton qui ouvre une page `https://` |
| `paiement` | `texte`, `bouton`, `montant`, `devise` | **Jamais d'`url`** : Technas crée lui-même le lien de paiement. `montant` : entier positif, dans la plus petite unité de la devise (XOF : `5000` = 5 000 F). `devise` : `XOF`, `EUR`… |
| `humain` | `texte?` | Passe la conversation à une personne de l'équipe |
| `ia` | `consigne?` | Voir ci-dessous |

**N'utilisez jamais `modele`** : c'est un modèle de message facturé par Meta, refusé aux clients (`invalid_flow`). Ce n'est pas une IA.

### L'action `ia`

`{ type: "ia" }` ou `{ type: "ia", consigne: "Réponds en deux phrases." }` (`consigne` facultative, 500 signes au plus).

- L'IA répond au **dernier message texte** de la personne, à partir des informations que le client a saisies dans la console (réglage IA de WhatsApp). Ce réglage et le plafond quotidien ne passent **pas** par le SDK : renvoyez l'utilisateur vers la console. Le solde de crédits IA (partagé avec `technas.llm`) se lit par `technas.llm.balance()`.
- Si elle ne sait pas, elle passe la main à un humain (message de renvoi du réglage).
- **Une seule `ia` par étape.**
- Atteinte par un bouton (aucune question tapée), elle invite la personne à poser sa question.
- IA désactivée ou crédits épuisés : le message de renvoi part. Jamais de silence.
- Pour enchaîner plusieurs questions, l'étape `ia` revient sur elle-même (`suite: { "*": "reponse_ia" }`) ; prévoyez un mot (`menu`) pour en sortir, et dites-le dans un texte.

## WhatsApp : étapes

1. `const { lines, pilotJoinCode } = await technas.whatsapp.lines.list();` Chaque ligne : `phoneNumberId` (des chiffres, en **chaîne**), `displayNumber`, `pilot`. Ne codez jamais un `phoneNumberId` en dur : lisez-le ici, ou dans une variable d'environnement que l'utilisateur fournit.
2. Écrivez le parcours (dans un fichier `whatsapp/flow.js` ou `.json`, versionné avec l'app).
3. `const check = await technas.whatsapp.flows.validate(flow);` Si `check.valid` est faux, **corrigez chaque ligne de `check.defects`** puis revalidez. `validate` ne lève jamais pour un parcours faux.
4. `await technas.whatsapp.flows.put(phoneNumberId, flow, { notUnderstood: "Je n'ai pas compris. Écrivez menu pour revenir." });` `notUnderstood` (facultatif) : la réponse à un message que le parcours n'attendait pas. `put` remplace le parcours précédent ; un parcours faux est refusé **en entier** (`invalid_flow`, avec `error.defects`), l'ancien reste en place.
5. Testez sur le numéro pilote (ci-dessous) avant tout numéro réel.

Placez ces appels dans un script de déploiement ou une route d'administration, **jamais** dans une route publique : `put` change ce que reçoivent les clients de l'utilisateur.

## Tester sur le numéro pilote

Avec un secret `tps_test_`, `lines.list()` rend en plus le **numéro pilote** de Technas (`pilot: true`). Il est partagé : chaque app y range son propre parcours, sans gêner les autres.

1. `const pilot = lines.find((l) => l.pilot);`
2. `validate`, puis `put(pilot.phoneNumberId, flow)`.
3. Depuis un téléphone, le testeur écrit **`test <pilotJoinCode>`** (par exemple `test AB12CD`) sur WhatsApp au `pilot.displayNumber`. Il est rattaché au parcours de CETTE app pendant 24 h.
4. Il écrit ensuite comme un client (`bonjour`, une question…).

   Sur le numéro pilote, partagé, les mots `menu`, `retour`, `quitter`, `sortir` et `recommencer` appartiennent à l'accueil de Technas : ils font sortir le testeur de votre parcours (il y revient par `test <code>`). Pour l'essai, donnez un autre mot à votre retour à l'accueil (`debut`) ; sur votre propre numéro, ces mots sont à vous.

Donnez à l'utilisateur le numéro et la phrase exacte à envoyer. Ne prétendez pas avoir testé sur WhatsApp vous-même.

Si `lines.list()` ne rend aucun numéro pilote avec un secret de test, ou si `validate` lève `not_found`, WhatsApp n'est pas encore ouvert pour cette app : demandez à l'utilisateur de l'ouvrir dans la Console (section WhatsApp de l'app), n'essayez pas de contourner.

## Exemple complet : accueil et questions fréquentes

Un menu de trois choix, deux réponses fixes, puis l'IA pour les questions libres ; `menu` ramène à l'accueil.

```js
// scripts/whatsapp-flow.js : node scripts/whatsapp-flow.js
import { createTechnas } from "technas";

const technas = createTechnas();

const flow = {
  depart: "accueil",
  mots: { menu: "accueil" },
  etapes: {
    accueil: {
      actions: [{
        type: "choix",
        texte: "Bonjour {prenom} ! Que voulez-vous savoir ?",
        choix: [
          { id: "horaires", titre: "Nos horaires" },
          { id: "adresse", titre: "Notre adresse" },
          { id: "question", titre: "Une autre question" },
        ],
      }],
      // Une question tapée au lieu d'un bouton va directement à l'IA.
      suite: { horaires: "horaires", adresse: "adresse", question: "poser", "*": "reponse_ia" },
    },
    horaires: {
      actions: [{ type: "texte", texte: "Du lundi au samedi, de 8 h à 19 h." }],
      puis: "accueil",
    },
    adresse: {
      actions: [{ type: "texte", texte: "Rue des Cocotiers, à Lomé." }],
      puis: "accueil",
    },
    poser: {
      actions: [{ type: "texte", texte: "Posez votre question. Écrivez menu pour revenir au début." }],
      suite: { "*": "reponse_ia" },
    },
    reponse_ia: {
      actions: [{ type: "ia" }],
      suite: { "*": "reponse_ia" },
    },
  },
};

const check = await technas.whatsapp.flows.validate(flow);
if (!check.valid) {
  console.error("Parcours refusé :\n- " + check.defects.join("\n- "));
  process.exit(1);
}

const { lines, pilotJoinCode } = await technas.whatsapp.lines.list();
const pilot = lines.find((l) => l.pilot);   // présent en mode test seulement
if (!pilot) throw new Error("Aucun numéro pilote : utilisez un secret tps_test_.");

await technas.whatsapp.flows.put(pilot.phoneNumberId, flow, {
  notUnderstood: "Je n'ai pas compris. Écrivez menu pour revenir au début.",
});
console.log(`Sur WhatsApp, écrivez « test ${pilotJoinCode} » au ${pilot.displayNumber}.`);
```

Pour que l'IA réponde vraiment, l'utilisateur active l'IA et saisit ses informations (horaires, tarifs, adresse, conditions) dans la console. Sans cela, l'étape `reponse_ia` envoie le message de renvoi.

## WhatsApp : connecteurs

Un connecteur donne à l'étape `ia` de quoi **lire ailleurs** pendant la conversation : les prestations, les prix et les créneaux libres d'un salon, par exemple. Sans connecteur, l'IA ne sait que ce que l'utilisateur a saisi dans la console.

1. `await technas.whatsapp.connectors.catalog()` rend les connecteurs proposés : `name`, `title`, `summary`, `fields` (ce qu'il faut fournir) et `secretFields`.
2. `await technas.whatsapp.connectors.put(phoneNumberId, "beautygo", { cle })` relie le connecteur à CE numéro. Le réglage est vérifié sur-le-champ (une clé fausse lève `invalid_connector`, avec `error.defects`) ; `put` rend `preview` (ce que le connecteur a lu : le nom du salon, le nombre de prestations).
3. Dans le parcours, l'action `ia` nomme ce dont elle se sert : `{ type: "ia", connecteurs: ["beautygo"] }`.
4. `await technas.whatsapp.flows.validate(flow, phoneNumberId)` refuse un connecteur inconnu, ou non relié à ce numéro. Sans `phoneNumberId`, seul le nom est vérifié.

Règles :

- **Un champ secret ne revient jamais** : `connectors.list(phoneNumberId)` rend `config` sans lui, et le nomme dans `secretFields`. Lisez la clé dans une variable d'environnement (`BEAUTYGO_KEY`), ne l'écrivez pas dans le code.
- Reliez **avant** de ranger le parcours : `flows.put` refuse (`invalid_flow`) un parcours dont un connecteur n'est pas relié au numéro.
- `connectors.remove(phoneNumberId, name)` débranche tout de suite : l'action `ia` répond alors sans lui.
- Une action `ia` avec connecteur garde le fil des derniers échanges (« mardi », puis « 10 h »). Elle accepte `question` (300 signes au plus) : la question traitée quand la personne arrive par un bouton, sans rien avoir écrit.
- Un service en panne ne rend jamais la conversation muette : l'IA répond avec ce qu'elle a, ou le message de renvoi part.

Connecteur `beautygo` : champ `cle`, la clé publique d'un site relié (`bgo_pk_…`), que la pro ou le salon lit dans l'app BeautyGo Pro, section « Mon site ». Le bot lit les prestations, les prix et les créneaux libres, puis envoie un bouton « Réserver » qui ouvre la réservation dans BeautyGo, sur le jour et l'heure choisis. **Le bot ne réserve pas lui-même** : la personne confirme dans BeautyGo. Ne lui faites jamais écrire qu'un rendez-vous est pris.

## Bot de salon tout prêt

`await technas.whatsapp.salonBot(phoneNumberId, beautygoKey)` relie le connecteur `beautygo` au numéro et **rend** un parcours complet : accueil, soins et prix, créneaux, lien de réservation, renvoi à l'équipe. Il ne range rien : modifiez le parcours si besoin, puis `flows.put`.

```js
// scripts/salon-bot.js : node scripts/salon-bot.js
import { createTechnas } from "technas";

const technas = createTechnas();
const { lines, pilotJoinCode } = await technas.whatsapp.lines.list();
const pilot = lines.find((l) => l.pilot);                  // en test ; en production, le numéro du salon

const flow = await technas.whatsapp.salonBot(pilot.phoneNumberId, process.env.BEAUTYGO_KEY, { salonName: "Studio Azur" });
flow.etapes.accueil.actions[0].texte = "Bonjour {prenom} 👋 Ici Studio Azur. Que puis-je pour vous ?";

const check = await technas.whatsapp.flows.validate(flow, pilot.phoneNumberId);
if (!check.valid) throw new Error(check.defects.join("\n"));
await technas.whatsapp.flows.put(pilot.phoneNumberId, flow);
console.log(`Sur WhatsApp, écrivez « test ${pilotJoinCode} » au ${pilot.displayNumber}.`);
```

- Options : `salonName`, `welcome` (le texte d'accueil), `instruction` (le ton de l'IA, 500 signes au plus), `handoff` (le texte du renvoi à l'équipe), `homeWord` (le mot qui ramène à l'accueil, `debut` par défaut : `menu` appartient à Technas sur le numéro pilote).
- `import { salonFlow } from "technas/whatsapp"` rend le même parcours sans aucun appel (pour le versionner ou le tester).
- L'utilisateur doit avoir activé l'IA dans la console, et la pro avoir relié un site dans BeautyGo (sa clé `bgo_pk_…`). Sans IA, les questions reçoivent le message de renvoi.

## WhatsApp : erreurs

Testez `error.code` (une `TechnasError`), jamais le message. `error.retryable` vrai : refaites **le même appel**.

| `error.code` | Statut | Que faire |
|---|---|---|
| `invalid_secret` | 0 | Variable absente ou mal copiée : demandez à l'utilisateur de la vérifier |
| `missing_api_key`, `invalid_api_key` | 401 | Secret refusé : demandez à l'utilisateur d'en vérifier la valeur dans la console |
| `not_found` | 0 | Levée AVANT tout appel : `phoneNumberId` n'est pas une chaîne de 5 à 30 chiffres (même code que le serveur pour un numéro hors de l'app) |
| `invalid_request` | 0 | Levée AVANT tout appel : `flow` n'est pas un objet |
| `invalid_request` | 422 | Corriger les champs de `error.errors` |
| `invalid_flow` | 422 | Corriger chaque ligne de `error.defects`, revalider, renvoyer |
| `invalid_connector` | 422 | Connecteur inconnu, ou réglage refusé (clé fausse) : lire `error.defects`, demander la bonne valeur à l'utilisateur |
| `not_found` | 404 | Numéro hors de cette app ou de ce mode (test/réel) ; sur `remove`, aucun parcours n'était rangé |
| `line_taken` | 409 | Le numéro est pris par une autre app : contacter Technas, ne pas réessayer |
| `too_large` | 413 | Parcours de plus de 192 Ko : le raccourcir |
| `rate_limited` | 429 | Ralentir, réessayer |
| `unavailable` | 503 ou 0 | Panne passagère : refaire le même appel |

## Fonctions hébergées : le code du bot

**L'utilisateur veut sa propre logique derrière son bot WhatsApp** (retrouver une commande, calculer un devis, appeler son API, répondre autrement que par un texte fixe ou par l'IA seule) **→ faites ceci.** Technas héberge son code et le joue à chaque message : aucun serveur à tenir, aucun webhook à recevoir.

**C'est un pilote** : l'accès s'ouvre sur demande. Si un appel répond `unavailable`, le compte de l'utilisateur n'y est pas encore : dites-lui de demander l'accès à Technas, n'essayez pas de contourner et ne réessayez pas en boucle.

### La recette, pas à pas

1. **Créez le dossier** : `npx technas init suivi_commande --runtime node` écrit `technas.json` et `bot.mjs` (un bot d'exemple qui répond aux deux événements). La commande ne remplace jamais un fichier existant. Le nom : une minuscule, puis 1 à 31 minuscules, chiffres ou tirets bas.
2. **Écrivez la logique** dans `bot.mjs` : la fonction `handle(event, ctx)` (tableau ci-dessous). Les hôtes que le code appelle vont dans `reseau` du manifeste ; les outils que l'IA peut appeler vont dans `outils`.
3. **Déposez** : `npx technas deploy suivi_commande`. Le manifeste et les limites sont vérifiés avant tout envoi ; en cas de refus, la commande sort avec 1 et écrit un défaut par ligne : corrigez-les tous, puis redéposez.
4. **Posez les secrets** dont le code a besoin (`ctx.secrets`) : `npx technas secrets set suivi_commande CLE_API`. **La valeur ne va jamais en argument** : elle est lue sur l'entrée standard (`npx technas secrets set suivi_commande CLE_API < cle.txt`, ou `printf %s "$CLE_API" | npx technas secrets set suivi_commande CLE_API`), ou demandée sans écho au terminal. Ne connaissez pas la valeur ? Demandez à l'utilisateur de lancer la commande lui-même. N'écrivez jamais un secret dans `technas.json`, dans le code ni dans un fichier versionné.
5. **Essayez sans WhatsApp** : `npx technas invoke suivi_commande --message "42"` joue la fonction une fois et écrit sa réponse et son journal ; code de sortie 1 si le code a échoué. Pour un outil : `npx technas invoke suivi_commande '{"type": "connector.tool", "outil": "etat_commande", "arguments": {"numero": "42"}, "from": "22890000000"}'`.
6. **Posez l'action dans le parcours**, dans une étape qui attend un texte libre (jamais l'étape de départ), puis `validate` et `put` comme pour tout parcours :

```js
// scripts/whatsapp-flow.mjs : le code hébergé répond aux messages de l'étape « suivi »
import { replyWithFunction } from "technas/whatsapp";

import { technas } from "../lib/technas.js";

const flow = {
  depart: "accueil",
  etapes: {
    accueil: { actions: [{ type: "texte", texte: "Bonjour ! Quel est votre numéro de commande ?" }], suite: { "*": "suivi" } },
    suivi: { actions: [replyWithFunction("suivi_commande")], suite: { "*": "suivi" } },
  },
};
const { lines, pilotJoinCode } = await technas.whatsapp.lines.list();
const pilot = lines.find((l) => l.pilot);
const check = await technas.whatsapp.flows.validate(flow, pilot.phoneNumberId);
if (!check.valid) throw new Error(check.defects.join("\n"));
await technas.whatsapp.flows.put(pilot.phoneNumberId, flow);
console.log(`Sur WhatsApp, écrivez « test ${pilotJoinCode} » au ${pilot.displayNumber}.`);
```

7. **Suivez** : `npx technas logs suivi_commande -n 20` (issue, durée, ce que `ctx.log` a écrit).
8. **Revenez en arrière** si une version se comporte mal : `npx technas rollback suivi_commande` (la précédente) ou `npx technas rollback suivi_commande 2` ; `npx technas versions suivi_commande` liste celles qui sont gardées.

Donnez ensuite à l'utilisateur la phrase `test <code>` à écrire au numéro pilote. Ne prétendez pas avoir testé sur WhatsApp vous-même : `invoke` prouve le code, pas la conversation.

### Ce que le développeur écrit

Un dossier : `technas.json` (le manifeste, clés françaises) et le code.

```json
{ "nom": "suivi_commande", "runtime": "node", "entree": "bot.mjs",
  "evenements": ["whatsapp.message", "connector.tool"],
  "outils": [{ "nom": "etat_commande", "description": "Donne l'état d'une commande à partir de son numéro.",
               "parametres": { "type": "object", "properties": { "numero": { "type": "string" } }, "required": ["numero"] } }],
  "delai_s": 3, "memoire_mo": 128, "reseau": ["api.example.com"],
  "repli": "Un instant, je reviens vers vous." }
```

`nom`, `runtime` (`python` ou `node`) et `entree` sont obligatoires. Défauts : `evenements` `["whatsapp.message"]`, `outils` `[]`, `delai_s` 3 (6 au plus), `memoire_mo` 128 (128 au plus), `reseau` `[]`. `repli` : la phrase envoyée quand le code échoue.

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

`ctx.secrets` (un dictionnaire), `ctx.log(...)`, `ctx.deadline`, `ctx.function`, `ctx.version`.

| Votre code reçoit | Quand | Il rend |
|---|---|---|
| `{"type": "whatsapp.message", "text": "…", "from": "22890000000", "name": "Awa"}` | une personne écrit dans une étape dont l'action est `{"type": "ia", "fonction": "suivi_commande"}` | `{"actions": […]}` : 1 à 5 actions parmi `{"type": "texte", "texte"}`, `{"type": "lien", "texte", "bouton", "url"}` (2 liens au plus, un bouton de 20 signes au plus, `https://` seulement) et `{"type": "humain", "texte"}` (passe la main à votre équipe) |
| `{"type": "connector.tool", "outil": "etat_commande", "arguments": {…}, "from": "…"}` | l'IA d'une étape dont l'action est `{"type": "ia", "fonctions": ["suivi_commande"]}` appelle un de vos `outils` | `{"contenu": …, "liens": […]}` : `contenu` est un texte ou un objet que l'IA lit ; `liens` (facultatif) est une liste de `{"texte", "bouton", "url"}` envoyés en boutons |

### Les deux actions du parcours

| Vous voulez | Action | Ce qui se passe |
|---|---|---|
| Le code répond lui-même | `{"type": "ia", "fonction": "suivi_commande"}` | le code reçoit `whatsapp.message` et rend les actions ; aucun modèle, aucun crédit IA |
| L'IA répond et appelle les outils du code | `{"type": "ia", "fonctions": ["suivi_commande"]}` | l'IA voit chaque outil du manifeste sous le nom `fn__<outil>` ; le code reçoit `connector.tool` et rend `contenu` |

`import { replyWithFunction, aiWithFunctions } from "technas/whatsapp"` : `replyWithFunction("suivi_commande")` rend `{ type: "ia", fonction: "suivi_commande" }` ; `aiWithFunctions("suivi_commande")` rend `{ type: "ia", fonctions: ["suivi_commande"] }`.

### Depuis le code

`technas.functions.deploy(directory)`, `technas.functions.list()`, `technas.functions.get(name)`, `technas.functions.rollback(name, version?)`, `technas.functions.remove(name)`, `technas.functions.secrets.put(name, values)`, `technas.functions.logs(name, { limit: 20 })`, `technas.functions.invoke(name, event)`.

`deploy`, `get` et `rollback` rendent `{ name, runtime, version, events, tools, timeoutS, memoryMb, fallback, updatedAt, versions: [{ version, digest, createdAt, active }], secrets: [noms] }` ; `list` en rend la liste ; `remove` rend `{ removed }` ; `secrets.put` rend les noms posés ; `logs` rend des `{ at, version, event, outcome, ms, lines }` ; `invoke` rend `{ ok, outcome, version, ms, response, logs }`. `import { messageEvent } from "technas/functions"` fabrique l'événement d'un message : `messageEvent("42")`. Les fonctions seules : `createTechnasFunctions()` de `technas/functions`.

`deploy` attend jusqu'à 60 secondes. Placez ces appels dans un script de déploiement, jamais dans une route publique.

### La commande `technas`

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

`--json` rend ce que l'API a rendu (à préférer quand c'est vous, l'agent, qui lisez la sortie). Code de sortie : 0 réussi, 1 erreur, 2 ligne de commande fausse. Le secret vient de `TECHNAS_SECRET`. Ni lui ni la valeur d'un secret de fonction ne sont jamais affichés : ne les affichez pas non plus.

### Repli, limites, réseau

- **Le repli** : si le code plante, traîne ou rend autre chose que le tableau, la personne reçoit `repli` et le passage paraît dans `logs` (`crash`, `timeout`, `memory`, `invalid_response`). Écrivez toujours un `repli` : le bot ne reste jamais muet.
- **L'archive** : 1 Mo et 200 fichiers au plus. Sont laissés de côté `.git`, `__pycache__`, `.venv`, `venv`, `.env*`, `*.pyc`, `.DS_Store` et les liens ; `node_modules` est **inclus** s'il existe (les dépendances partent avec le code : gardez-les légères).
- 5 fonctions par compte, 10 versions gardées, 20 secrets de 4 Ko, 6 secondes et 128 Mo par passage, une réponse de 64 Ko au plus.
- Depuis le code : `texte`, `lien` (2 au plus) et `humain`. Pas de `choix`, de `media` ni de `paiement` en v1 : gardez-les dans le parcours.
- **Réseau** : *outbound network is open, declare your hosts in `reseau`* (le réseau sortant est ouvert ; déclarez quand même chaque hôte que le code appelle).

### Erreurs

`import { TechnasError } from "technas/functions"` : `error.code`, `error.defects`, `error.status` (0 avant tout appel).

| `error.code` | Que faire |
|---|---|
| `invalid_function` | Corriger chaque ligne de `error.defects` (manifeste, limites, code refusé), puis redéposer. Levée avant tout appel quand c'est le dossier qui est faux |
| `not_found` | Nom mal formé, ou fonction inconnue de ce compte et de ce mode (test/réel) |
| `unavailable` | Le compte n'est pas encore dans le pilote : le dire à l'utilisateur. Avec `status` 0 : Technas injoignable, refaire le même appel |
| `invalid_request` | Corriger les champs de `error.errors` |
| `rate_limited` | Ralentir, réessayer |

## IA : `technas.llm`

L'IA de Technas, seule, payée en **crédits IA** prépayés chez Technas : le solde et les mouvements se lisent dans la Console Technas (Développeurs › Crédits IA) ; les crédits s'obtiennent auprès de Technas. Un solde par app et par mode (test/réel), partagé avec l'action `ia` des parcours WhatsApp. **N'écrivez aucun prix ni aucune conversion en monnaie des crédits IA** dans l'app de l'utilisateur : on parle de « crédits IA », rien d'autre.

1. **Côté serveur seulement.** Placez l'appel dans une route ou une action serveur de l'app. Jamais dans un navigateur, une app mobile ou un fichier `"use client"` : la clé y serait lisible et n'importe qui dépenserait les crédits IA. L'interface appelle le serveur de l'app, qui appelle Technas.
2. Pour `model`, écrivez une constante : `Model.FAST` (défaut, réponses courtes), `Model.BALANCED` (rédaction, jugement) ou `Model.EXPERT` (raisonnement difficile), importées de `technas` ou `technas/llm`. **N'écrivez jamais l'identifiant d'un fournisseur** (`claude-…`, `gpt-…`) : il sera refusé (`unknown_model`). Sans `model`, Technas prend `Model.FAST`.
3. `chat` rend une réponse entière ; pour la recevoir au fil de l'eau, `technas.llm.stream(…)` (section Voix).

```js
// app/api/resume/route.js (serveur)
import { Model, TechnasError } from "technas/llm";
import { technas } from "@/lib/technas";

export async function POST(request) {
  const { texte } = await request.json();
  try {
    const { content } = await technas.llm.chat({
      model: Model.FAST,                         // ou Model.BALANCED, Model.EXPERT
      messages: [
        { role: "system", content: "Résume le texte en deux phrases, en français." },
        { role: "user", content: texte },
      ],
      maxTokens: 300,
    });
    return Response.json({ resume: content });
  } catch (error) {
    if (error instanceof TechnasError && error.code === "insufficient_credits") {
      // Dire à l'utilisateur que les crédits IA sont épuisés. NE PAS réessayer.
      return Response.json({ erreur: "Les crédits IA sont épuisés : contactez Technas pour les recharger." }, { status: 402 });
    }
    throw error;
  }
}
```

La réponse : `{ id, model, content, finishReason, usage: { promptTokens, completionTokens, totalTokens }, creditsCharged, raw }`. `technas.llm.balance()` rend `{ balance, unit: "ai_tokens" }` (le solde peut être négatif).

Vérifié avant tout appel (sinon `invalid_request`, statut 0, rien ne part) : 1 à 100 messages ; `role` vaut `system`, `user` ou `assistant` ; `content` est une chaîne ; `maxTokens` entier de 1 à 4096 ; `temperature` de 0 à 2 ; `responseFormat` vaut `"text"` ou `"json_object"` ; aucun autre champ.

| `error.code` | Statut | Que faire |
|---|---|---|
| `insufficient_credits` | 402 | Rien n'a été appelé ni débité. Le **dire** à l'utilisateur (crédits IA à recharger auprès de Technas). **Ne jamais réessayer en boucle** : `retryable` vaut `false` |
| `invalid_request` | 0 | Levée AVANT tout appel : corriger le champ de `error.errors[0].field` |
| `invalid_request` | 422 | Corriger les champs de `error.errors` |
| `unknown_model` | 422 | Écrire `Model.FAST`, `Model.BALANCED` ou `Model.EXPERT` |
| `ai_not_available` | 404 | La clé n'est rattachée à aucune app : demander à l'utilisateur de vérifier sa clé |
| `missing_api_key`, `invalid_api_key` | 401 | Secret refusé : demander à l'utilisateur d'en vérifier la valeur dans la console |
| `rate_limited` | 429 | Ralentir, réessayer |
| `unavailable` | 503 ou 0 | IA ou crédits injoignables, rien n'est débité : refaire le même appel, avec un délai |

## Voix : `technas.speech`, et le flux de `technas.llm`

Mêmes crédits IA que `technas.llm`, même règle : côté serveur seulement, et `insufficient_credits` (402)
se dit à l'utilisateur sans réessayer.

| Besoin | Appel | Débité |
|---|---|---|
| Transcrire un audio (25 Mo, 10 min) | `technas.speech.transcribe({ audio, filename?, language?, prompt? })` → `{ text, language, durationSeconds, creditsCharged }` | par minute d'audio |
| Dire un texte (4 000 caractères) | `technas.speech.synthesize({ text, voice?, format?, instructions? })` → `{ audio: Uint8Array, contentType, creditsCharged }` | pour 1 000 caractères |
| Choisir une voix | constante `Voice.ALBA` (défaut), `Voice.ELIOTT`, `Voice.FLORE`, `Voice.NINA`, `Voice.OSCAR`, `Voice.SOPHIE` | rien |
| Converser à la voix (appel en direct) | `await technas.speech.realtime()` → session : `send(event)`, `for await`, `close()` | à chaque tour |
| Brancher LiveKit, Pipecat… | `technas.speech.realtimeEndpoint()` → `{ url, baseUrl, apiKey }` | à chaque tour |
| Recevoir la réponse au fil de l'eau | `for await (const c of technas.llm.stream({ model, messages }))` | à la fin du flux |

- `voice` est une constante `Voice`, `model` une constante `Model` (`import { Model, Voice } from "technas"`) : n'inventez pas d'identifiant et n'écrivez pas celui d'un fournisseur. `technas.llm.models()` rend le prix de chaque modèle en crédits IA (`creditsPer1kInput`, `creditsPer1kOutput`).
- Le voix à voix parle les événements OpenAI Realtime tels quels ; avant Node 22, passez `{ WebSocket }` du paquet `ws` à `createTechnas`.
- `chat({ stream: true })` est refusé : le flux est `technas.llm.stream(…)`. Son dernier morceau porte `usage` et `creditsCharged`.
- Jamais de prix ni d'équivalent en euros des crédits IA dans votre interface : affichez des crédits.

## Recettes : partir du besoin

Sept besoins courants, et ce qu'il faut pour chacun. « En test » : marche tout de suite avec un secret `tps_test_`. « Demande Technas » : ce que l'utilisateur doit avoir ouvert ou acheté avant la production. Dites-le-lui, ne le contournez pas.

| # | Besoin | Appels | En test | Demande Technas |
|---|---|---|---|---|
| 1 | Encaisser (mobile money, carte) | `technas.pay.payments.create(…)`, puis le webhook `onCompleted` | oui : page de test, `simulateTestPayment` | production ouverte dans la Console (compte d'encaissement) |
| 2 | Connecter une personne par son numéro ou son e-mail | `technas.accounts.users.resolve({ phone, proof })`, `technas.accounts.tokens.verify(token)` | oui | la connexion ouverte pour l'app dans la Console |
| 3 | Accueillir sur WhatsApp (menu, réponses fixes) | `technas.whatsapp.flows.validate(flow)`, `flows.put(…)` | oui, sur le numéro pilote, une fois WhatsApp ouvert pour l'app dans la Console | un numéro WhatsApp relié à l'app pour la production |
| 4 | Vendre dans la conversation | action `paiement` du parcours (Technas crée le lien) | oui, sur le numéro pilote | un numéro relié et la production ouverte |
| 5 | Faire répondre, résumer, classer par l'IA | `technas.llm.chat(…)`, ou l'action `ia` d'un parcours | oui, tant que le solde de test a des crédits IA | des crédits IA |
| 6 | Notes vocales : transcrire un audio, dire un texte | `technas.speech.transcribe(…)`, `technas.speech.synthesize(…)` | oui, tant qu'il reste des crédits IA | des crédits IA |
| 7 | Appels téléphoniques | **pas dans le SDK aujourd'hui** | non | ne l'inventez pas : dites-le à l'utilisateur |

### 1. Encaisser

Créez le paiement côté serveur, envoyez la personne sur `checkoutUrl`, et ne marquez la commande payée **que** dans `onCompleted` (avis signé), jamais au retour sur `returnUrl`. `reference` est votre numéro de commande, unique. Les règles complètes (webhook selon le cadre web, remboursement, `failed` qui n'est pas définitif) : `node_modules/@technas/pay/AGENTS.md`.

### 2. Connecter par numéro

`resolve` retrouve le compte d'un numéro ou d'un e-mail, ou le crée. `proof` dit ce que VOTRE app a vérifié : `"verified"` seulement si elle vient de vérifier ce numéro elle-même (code reçu), sinon `"none"`. Un jeton reçu d'un navigateur se vérifie toujours par `tokens.verify` avant de croire ce qu'il contient.

### 3 et 4. Accueil et vente sur WhatsApp

Un parcours est du JSON (sections WhatsApp ci-dessus) : validez, rangez sur le numéro pilote, donnez la phrase `test <code>` à l'utilisateur. Pour vendre, une étape porte une action `paiement` avec `montant` et `devise` ; n'écrivez jamais d'`url` de paiement.

### 5 et 6. IA et voix

Toujours côté serveur, toujours une constante (`Model.FAST`, `Voice.ALBA`…). `insufficient_credits` se dit à l'utilisateur et ne se réessaie pas. Une note vocale : votre serveur a le fichier audio, `transcribe` rend le texte, `chat` le résume ou le classe, `synthesize` rend une réponse parlée.

### Sa propre logique derrière le bot WhatsApp

Le bot doit lire une commande, calculer un devis ou appeler l'API de l'utilisateur : c'est une **fonction hébergée** (`technas.functions.deploy("./suivi_commande")`, ou la commande `technas deploy`), posée dans le parcours par `{"type": "ia", "fonction": "suivi_commande"}`. La recette pas à pas est dans [Fonctions hébergées](#fonctions-hébergées--le-code-du-bot). En pilote : si l'appel répond `unavailable`, le compte n'y est pas encore, dites-le à l'utilisateur.

### Automatiser un process d'entreprise

Exemple : prise de commande, devis ou relance, pour une entreprise cliente de l'utilisateur. Assemblez trois briques, dans cet ordre :

1. **Le guichet** : un parcours WhatsApp (menu `choix`, `retenir` pour garder une réponse, `humain` pour passer la main). Il tourne chez Technas : aucun serveur à héberger pour la conversation.
2. **Le jugement** : l'action `ia` pour les questions libres dans la conversation ; `technas.llm.chat` sur votre serveur pour ce qui touche vos données (classer une demande, rédiger un devis, résumer un dossier). Demandez `responseFormat: "json_object"` quand votre code doit lire la réponse.
3. **L'argent** : l'action `paiement` dans la conversation, ou `technas.pay.payments.create` depuis votre serveur ; la commande n'avance que sur `onCompleted`.

Limites à dire à l'utilisateur plutôt qu'à contourner : un parcours a 200 étapes au plus et ne lit pas vos bases de données (pour une donnée propre à l'entreprise, envoyez un `lien` vers une page de l'app, traitez sur votre serveur, ou déposez une fonction hébergée qui la lit par votre API) ; chaque entreprise cliente a son app, son secret et son numéro ; la production demande un numéro relié, des crédits IA et l'encaissement ouvert. Faites tout marcher en test d'abord, sur le numéro pilote.

## Passer en réel

Remplacez seulement le secret par `tps_live_…` : `lines.list()` rend alors les numéros réels de l'app, sans numéro pilote. Un `put` sur un numéro réel répond aussitôt aux vrais clients : **ne le faites qu'avec l'accord explicite de l'utilisateur**, après un test sur le pilote.
