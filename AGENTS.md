# technas (Node, TypeScript) : règles pour un agent de code

Consignes pour un assistant de code. Appliquez-les dans l'application de l'utilisateur, pas dans ce dépôt. Le README détaille chaque produit ; les types (`src/*.d.ts`) commentent chaque fonction.

Un seul client, un seul secret, dix produits : les paiements (`t.pay`), les comptes des utilisateurs (`t.accounts`), les parcours WhatsApp (`t.whatsapp`), le code du bot hébergé par Technas (`t.functions`), l'IA de Technas (`t.llm`), la voix (`t.speech`), les images (`t.images`) et la vérification d'identité (`t.identity`) et les numéros de téléphone où le bot décroche (`t.phone`). Vous partez d'un besoin ? Allez aux [recettes](#recettes--partir-du-besoin).

## Avant de commencer

1. Node.js 18.19+ (ou Bun, Deno), **côté serveur seulement**. Jamais dans un navigateur, une app mobile ou un fichier `"use client"` : le secret y serait lisible.
2. `TECHNAS_SECRET` doit exister dans l'environnement serveur ou dans `.env`, et commencer par `tps_test_`. Sur la machine du développeur, `technas login <code>` le remplace (0.67.0) : la clé est rangée dans `~/.technas/credentials.json` (droits 600), lue quand `TECHNAS_SECRET` est absent, et `TECHNAS_SECRET` garde toujours la priorité. **Le code vient de la Console (Développeurs › Clés) et change toutes les 30 secondes : vous, l'agent, ne pouvez pas le lire.** S'il manque, demandez à l'utilisateur de copier la ligne `technas login …` affichée dans la Console et de la lancer lui-même ; ne lisez pas ce fichier, ne l'affichez pas, ne le commitez pas. `technas logout` révoque la clé (sauf si un bot `{ sdk: true }` tourne avec : la commande le dit ; `--revoke` force, `--keep-key` oublie seulement). Depuis le code, Node seulement : `import { Session, SecretSource, LoginError } from "technas/login"` (`Session.open(code)`, `Session.current()`, `Session.close()`, `secretSource()` rend `SecretSource.ENVIRONMENT`, `SecretSource.LOGIN` ou `SecretSource.NONE`). **N'en inventez pas, ne l'affichez pas, ne le loggez pas, ne le commitez pas.** Vérifiez que `.env` est ignoré par git. (`TECHNAS_PAY_SECRET`, l'ancien nom, est encore lu.)
3. Installez : `npm install technas` (depuis npm ; une étiquette précise, sans npm : `npm install github:Technas-Organization/technas-node#v0.84.0` ; `technas/images` et `ImageProvider` avec la 0.31.0 ; le clavier pendant un appel (`bot.onCallKeys`) avec la 0.13.0 ; les fichiers reçus et envoyés, la citation, la position et le canal arrivent avec la 0.8.0 ; les appels vocaux et les points de reprise sur notre IA avec la 0.7.0 ; le rendu de terminal, `technas chat` et les constantes `Timezone`, `Language` avec la 0.6.1 ; les bots écrits avec des objets, `technas/bot`, avec la 0.6.0 ; les fonctions hébergées et la commande `technas` avec la 0.5.0 ; les connecteurs WhatsApp et le bot de salon arrivent avec la 0.4.0 ; les constantes `Model` et `Voice` avec la 0.3.0 ; `technas/whatsapp`, `technas/llm` et `technas/speech` avec la 0.2.0).

```js
// lib/technas.js
import { createTechnas } from "technas";

export const technas = createTechnas();   // lit TECHNAS_SECRET au premier appel
```

Un seul produit dans le bundle : `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/functions`, `technas/llm`, `technas/speech`, `technas/images`, `technas/identity` ou `technas/social`.

## Quel produit pour quoi

| Besoin | Appel | Règles détaillées |
|---|---|---|
| Faire payer, rembourser, recevoir les webhooks | `technas.pay.payments.create({ amount: new Money(5000, Currency.XOF), customer: new Customer({ email, name }), … })`, `technas.pay.webhooks.handle(...)` | « Paiements » ci-dessous, puis `node_modules/@technas/pay/AGENTS.md` |
| Retrouver ou créer le compte d'un utilisateur, vérifier un jeton | `technas.accounts.users.resolve(...)`, `technas.accounts.tokens.verify(token)` | README de [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node#readme) |
| Lister les numéros WhatsApp de l'app | `technas.whatsapp.lines.list()` | ci-dessous |
| Vérifier un parcours sans rien enregistrer | `technas.whatsapp.flows.validate(flow)` | ci-dessous |
| Mettre un parcours sur un numéro (remplace l'ancien) | `technas.whatsapp.flows.put(phoneNumberId, flow, { notUnderstood })` | ci-dessous |
| Lire le parcours d'un numéro | `technas.whatsapp.flows.get(phoneNumberId)` | ci-dessous |
| Retirer le parcours d'un numéro | `technas.whatsapp.flows.remove(phoneNumberId)` | ci-dessous |
| Lister les vrais numéros de téléphone où le bot décroche | `technas.phone.numbers.list()` (`numbers` : `number`, `mode` valant `NumberMode.SHARED` ou `NumberMode.OWN`, de `technas/phone`), ou la commande `technas phone` | README, « Appels au téléphone » |
| Savoir si un message libre peut encore partir vers un numéro (les 24 h de WhatsApp) | `technas.whatsapp.replyWindow(number)` | [Ce qu'est devenu un message](#savoir-ce-quest-devenu-un-message--track-botonstatus) |
| Savoir si un message du bot est arrivé, lu ou en échec | `Reply.text(…).track(key)`, `bot.onStatus([StatusKind.READ, StatusKind.FAILED], handler)` | [Ce qu'est devenu un message](#savoir-ce-quest-devenu-un-message--track-botonstatus) |
| Brancher le bot sur un service (agenda, catalogue) | `technas.whatsapp.connectors.catalog()`, `connectors.list(phoneNumberId)`, `connectors.put(phoneNumberId, name, config)`, `connectors.remove(phoneNumberId, name)` | [Connecteurs](#whatsapp--connecteurs) |
| Un bot de salon prêt à l'emploi (soins, prix, créneaux, lien de réservation) | `technas.whatsapp.salonBot(phoneNumberId, beautygoKey)`, `salonFlow(options)` | [Bot de salon](#bot-de-salon-tout-prêt) |
| Mettre SA logique derrière le bot WhatsApp (code hébergé par Technas) | `technas.functions.deploy(directory)`, `technas.functions.invoke(name, event)`, ou la commande `technas` | [Fonctions hébergées](#fonctions-hébergées--le-code-du-bot) |
| Un petit backend JSON pour un site ou une appli (tarifs, rendez-vous, formulaire), hébergé par Technas | `new App(name, { origins })` de `technas/web`, puis `technas deploy` | [Une appli web](#une-appli-web--une-requête-arrive-du-json-repart) |
| Faire répondre l'IA (résumer, classer, rédiger…) | `technas.llm.chat({ model, messages })` | [IA](#ia--technasllm) |
| Lister les modèles, lire le solde de crédits IA | `technas.llm.models()`, `technas.llm.catalog()` (la liste des prix seule), `technas.llm.balance()` | [IA](#ia--technasllm) |
| Lire le compte Instagram ou TikTok d'une personne, avec son accord | `technas.social.account("user-42")` : `.connect({ returnUrl })`, `.profile()` | [Comptes sociaux](#comptes-sociaux--technassocial) |
| Vérifier qu'un nom correspond à une pièce d'identité | `technas.identity.start({ person, declaredName })`, `technas.identity.status({ person })`, `ctx.identity` dans un bot | [Identité](#identité--technasidentity) |

## Des constantes, pas des chaînes

Quand le SDK attend une valeur d'une liste fermée, il existe une constante : votre éditeur la complète, et une faute de
frappe se voit tout de suite. Les noms sont les mêmes en Python et en Node.

```js
import { ErrorCode, Model, ResponseFormat, Role, createTechnas } from "technas";

const t = createTechnas();
const order = await t.llm.chat({
  model: Model.FAST, responseFormat: ResponseFormat.JSON,
  messages: [{ role: Role.USER, content: "Rends du JSON avec article et quantite : deux pains" }],
}).catch((error) => {
  if (error.code === ErrorCode.INSUFFICIENT_CREDITS) return null;
  throw error;
});
```

| À importer de | Constantes |
|---|---|
| `technas` | `ResponseFormat.JSON`, `Role.USER`, `FinishReason.LENGTH`, `AudioFormat.MP3`, `ErrorCode.INSUFFICIENT_CREDITS`, `Model`, `Voice`, `ImageProvider`, `Limit`, `Period` |
| `technas/bot` | `Language`, `Timezone`, `Channel`, `Calls`, `Bubbles`, `Track`, `Notify`, `Weekday`, `MediaKind`, `MediaRefused`, `StatusKind`, `Blocked`, `KeysEnd`, `KeySound`, `Warmth`, `TestMode`, `CallEndReason`, `UnknownReason`, `Speaker`, `DecisionKind`, `CardModel`, `CardStyle`, `CardFormat`, `CardFamily`, `AccountChangeKind` |
| `technas/functions` | `EventType`, `FunctionOutcome`, `Runtime`, `SettingType`, `MessageCategory`, `HandoffBy`, `ChannelLinkResult`, `ListingStatus`, `ListingSource`, `AlertSource`, `StarSaleStatus`, `StarSaleHolder` |
| `technas/pay` | `Currency`, `Country`, `PaymentMethod`, `PaymentStatus` |
| `technas/whatsapp` | `ActionType` |
| `technas/db` | `Direction` |
| `technas/web` | `Method`, `Status` |

- Une constante **est** son texte : `Role.USER === "user"`. Les chaînes que vous avez déjà écrites marchent toujours.
- Technas peut répondre par une valeur plus récente que votre SDK (`error.code`, `finishReason`, `outcome`…) : elle reste un
  texte et ne casse rien. Gardez toujours un dernier cas pour ce que vous ne connaissez pas.
- Restent des chaînes : ce que les personnes lisent, les noms et identifiants que vous choisissez, les adresses et les types de fichier.
- Les noms d'avant la 0.59.0 (`Channel.WhatsApp`, `Status.NotFound`) marchent toujours.

## Paiements : le montant et sa devise, écrits ensemble (0.10.0)

Un paiement s'écrit avec des objets : la ligne qui demande l'argent dit combien, et dans quelle
devise.

```js
import { Country, Currency, Customer, Money, PaymentMethod, createPay } from "technas/pay";

const pay = createPay();                           // le même client que createTechnas().pay

const payment = await pay.payments.create({
  amount: new Money(5000, Currency.XOF),           // 5 000 F CFA : la devise est écrite, jamais devinée
  reference: "commande-42",
  customer: new Customer({ email: "awa@example.com", name: "Awa Mensah", phone: "+22890000000", country: Country.TG }),
  returnUrl: "https://example.com/merci",
});

// Par carte, en euros : la devise est obligatoire, et les décimales sont permises.
await pay.payments.create({
  amount: new Money("12.50", Currency.EUR), method: PaymentMethod.CARD, reference: "commande-43",
  customer: new Customer({ email: "awa@example.com", name: "Awa Mensah" }), returnUrl: "https://example.com/merci",
});
```

| | |
|---|---|
| `new Money(montant, devise)` | Un montant et sa `Currency`, figés. `.amount`, `.currency` ; `String(money)` rend `5 000 FCFA` (en XOF comme en XAF) ou `12.50 EUR` |
| `Money.cfa(5000)` | Des francs CFA dont la devise (XOF ou XAF) suit le pays du client, ou que le payeur choisit. Ce que fait un nombre nu |
| `Currency.XOF`, `Currency.EUR`… | Les devises que connaît le service de paiement. `.code` (ISO 4217), `.decimals` (0, 2 ou 3), `.label` (ce que lit une personne : `FCFA` pour XOF et XAF, le code sinon) |
| `Country.TG`, `Country.CM`… | Les pays que connaît le service de paiement. `.code` ; `.currency` vaut `Currency.XOF` ou `Currency.XAF` dans la zone franc CFA, `null` ailleurs |
| `new Customer({ email, name, phone, country })` | La personne qui paie, vérifiée à la construction : `email` et `name` obligatoires (les vrais, 1 à 120 signes pour le nom), `phone` : `+` puis 7 à 15 chiffres, `country` : un `Country` (ou les deux lettres d'un pays qui n'a pas de constante, `"FR"`) |
| `PaymentMethod.MOBILE_MONEY`, `PaymentMethod.CARD` | L'option `method`. Le mobile money est le défaut |

**Le montant est dans l'unité principale de la devise, jamais multiplié par 100.** `5000` vaut
5 000 F CFA, `12.5` vaut 12,50 €. Les nombres de JavaScript sont à virgule flottante : `Money` compare
donc le montant aux décimales de sa devise et n'arrondit rien. `new Money(12.5, Currency.EUR)` est
accepté, `new Money(12.505, Currency.EUR)` est refusé, et `new Money(5000.5, Currency.XOF)` aussi, car
un montant en francs CFA est un nombre entier. Un nombre calculé qui ne tombe pas juste sur les
décimales (`0.1 + 0.2`) est refusé lui aussi : arrondissez-le vous-même, ou donnez une chaîne décimale,
`new Money("0.30", Currency.EUR)`. Un refus est une `TechnasPayError` (`invalid_amount` pour un `Money`,
`invalid_request` pour un `Customer`), levée à la construction de l'objet, avant tout appel.

### Quelle devise s'applique (« Which currency applies »)

Dans cet ordre :

1. **La devise que vous écrivez** : `new Money(5000, Currency.XOF)`. Elle part telle quelle.
2. **Sinon le pays du client**, s'il est dans la zone franc CFA : `Money.cfa(5000)` avec `Country.TG`
   se paie en XOF, avec `Country.CM` en XAF. Un pays hors de cette zone ne donne aucune devise :
   écrivez-la, sinon le paiement est refusé (`currency_conversion_unavailable`), sauf si le paiement
   dans d'autres devises est ouvert sur votre compte.
3. **Sinon le payeur choisit** : avec `Money.cfa(5000)` et sans pays, la page de paiement demande son
   pays au payeur, et la devise le suit.
4. **Par carte, la devise est toujours écrite** : sans elle le paiement est refusé (`currency_required`).
5. **L'unité** : l'unité principale, jamais multipliée par 100. En francs CFA, et pour tout paiement
   par mobile money, le montant est un nombre entier. Les décimales sont pour les paiements par carte,
   autant que la devise en a (`Currency.EUR.decimals` vaut 2, `Currency.XOF.decimals` vaut 0).
6. **XOF et XAF sont les deux francs CFA** : le même montant dans les deux, un pour un.

Devises : `XOF`, `XAF` (les francs CFA) ; `GHS`, `NGN`, `KES`, `GNF`, `CDF`, `RWF`, `UGX`, `TZS`,
`ZMW`, `MWK`, `MZN`, `SLE` (mobile money hors de la zone franc CFA) ; `EUR`, `USD`, `BIF`, `CLP`,
`DJF`, `JPY`, `KMF`, `KRW`, `MGA`, `PYG`, `VND`, `VUV`, `XPF`, `BHD`, `JOD`, `KWD`, `OMR`, `TND` (carte).
Pays : `BJ`, `BF`, `CI`, `GW`, `ML`, `NE`, `SN`, `TG` (XOF) ; `CM`, `CF`, `CG`, `GA`, `GQ`, `TD`
(XAF) ; `GH`, `NG`, `KE`, `GN`, `CD`, `RW`, `UG`, `TZ`, `ZM`, `MW`, `MZ`, `SL`.

La forme d'avant la 0.10.0 est toujours lue et envoie la même requête : un nombre nu
(`amount: 5000`), un objet simple (`customer: { email, name }`), et le texte d'une constante
(`"mobile_money"`, `"XOF"`). Une devise écrite deux fois doit être la même :
`new Money(5000, Currency.XOF)` avec `currency: Currency.XAF` est refusé avant tout appel ; avec un `Money`,
n'écrivez pas `currency`. `pay.balance.topUp({ amount: new Money(5000, Currency.XOF) })` prend aussi un
`Money`. Ce que rend `payments.create` n'a pas changé, et un remboursement prend toujours un nombre.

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

`{ type: ActionType.AI }` ou `{ type: ActionType.AI, consigne: "Réponds en deux phrases." }` (`consigne` facultative, 500 signes au plus).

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
import { ActionType } from "technas/whatsapp";

const technas = createTechnas();

const flow = {
  depart: "accueil",
  mots: { menu: "accueil" },
  etapes: {
    accueil: {
      actions: [{
        type: ActionType.CHOICE,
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
      actions: [{ type: ActionType.TEXT, texte: "Du lundi au samedi, de 8 h à 19 h." }],
      puis: "accueil",
    },
    adresse: {
      actions: [{ type: ActionType.TEXT, texte: "Rue des Cocotiers, à Lomé." }],
      puis: "accueil",
    },
    poser: {
      actions: [{ type: ActionType.TEXT, texte: "Posez votre question. Écrivez menu pour revenir au début." }],
      suite: { "*": "reponse_ia" },
    },
    reponse_ia: {
      actions: [{ type: ActionType.AI }],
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
3. Dans le parcours, l'action `ia` nomme ce dont elle se sert : `{ type: ActionType.AI, connecteurs: ["beautygo"] }`.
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
| `invalid_request` | 0 | Levée AVANT tout appel : `flow` n'est pas un objet ; ou `replyWindow(number)` : le numéro n'est pas `+` facultatif puis 5 à 30 chiffres (le message ne le répète jamais) |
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

**Commencez par `npx technas guide --json`** : toute la référence (commandes, options, classes, limites, erreurs et leur remède) en données, sans réseau. Écrivez le bot avec les objets de `technas/bot`, jamais en JSON à la main ; partez de `npx technas init <dossier> --more` (un bot complet et ses essais), jouez `npx technas run` et `npx technas check` avant tout `deploy`. Un secret ne s'écrit jamais dans le code ni en argument : donnez à l'utilisateur la commande `technas secrets set <nom> <CLE>` à lancer lui-même.

**Ouvert à tout compte** : rien à demander à Technas pour déployer. Si un appel répond `unavailable`, l'hébergement est momentanément arrêté chez Technas : dites-le à l'utilisateur, n'essayez pas de contourner et ne réessayez pas en boucle.

Un parcours est une donnée. Quand le bot a besoin de VOTRE logique (retrouver une commande,
calculer un devis, appeler votre propre API), écrivez un bot : Technas l'héberge et le joue à
chaque message. Aucun serveur à tenir, aucun webhook à recevoir. Vous l'écrivez avec des objets
(`Bot`, `Reply`, `t`) : aucun JSON à composer, aucune clé à retenir.

```js
// suivi_commande/bot.mjs
import { Bot, Language, Reply, Timezone, t } from "technas/bot";

// "suivi_commande" est le nom du bot sur votre compte : les personnes ne le voient jamais.
const bot = new Bot("suivi_commande", {
  fallback: "Un conseiller vous répond dans un instant.",   // ce que la personne reçoit si ce code échoue
  timezone: Timezone.AFRICA_LOME,                            // une constante : l'éditeur la complète, une faute est refusée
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

Du dossier vide au bot qui répond :

```bash
npx technas guide                                          # tout sur un écran, sans réseau (--json pour un programme)
npx technas init suivi_commande                            # le bot ci-dessus (`npx technas init --more` : le modèle complet, dans mon_bot_exhaustif)
npx technas run suivi_commande --message "42"              # le joue sur ce poste : ni clé, ni réseau, rien de déposé
npx technas chat suivi_commande                            # une conversation en direct avec lui, sur ce poste
npx technas check suivi_commande                           # tout ce que deploy vérifie, sans rien envoyer
npx technas login 4821-7391-0264                           # la ligne de la Console (Développeurs › Clés), lancée par l'utilisateur ; en CI : export TECHNAS_SECRET=tps_test_…
npx technas deploy suivi_commande                          # met la version 1 en service
npx technas secrets set suivi_commande CLE_API < cle.txt   # la valeur arrive sur l'entrée standard, jamais en argument
npx technas invoke suivi_commande --message "42"           # joue une fois la version hébergée : la réponse et les journaux
```

`npm install` apporte la commande `technas` : lancez-la avec `npx technas`, ou `technas` dans un
script npm. `technas <commande> --help` donne les options et des exemples d'une commande.

Posez ensuite le bot dans un parcours, dans une étape qui attend un texte libre :

```js
import { createTechnas } from "technas";
import { ActionType, replyWithFunction } from "technas/whatsapp";
import { handle } from "./suivi_commande/bot.mjs";

const t = createTechnas();
const flow = {
  depart: "accueil",
  etapes: {
    accueil: { actions: [{ type: ActionType.TEXT, texte: "Bonjour ! Quel est votre numéro de commande ?" }], suite: { "*": "suivi" } },
    suivi: { actions: [replyWithFunction(handle.bot)], suite: { "*": "suivi" } },   // ou replyWithFunction("suivi_commande")
  },
};
const { lines } = await t.whatsapp.lines.list();
const pilot = lines.find((l) => l.pilot);                // mode test : le numéro pilote partagé
await t.whatsapp.flows.put(pilot.phoneNumberId, flow);
```

Suivez-le, et revenez en arrière quand une version se comporte mal :

```bash
npx technas logs suivi_commande -n 20   # les derniers appels : issue, durée, ce que ctx.log a écrit (--follow continue de regarder)
npx technas versions suivi_commande
npx technas deploy suivi_commande --track internal     # une version pour votre équipe seulement ; puis : technas promote suivi_commande --from internal
npx technas rollback suivi_commande     # la version précédente (ou : rollback suivi_commande 2)
npx technas handoffs                    # qui est avec votre équipe après un renvoi
npx technas handback +22890000001       # le bot répond de nouveau à cette personne (--all : tout le monde)
```

### Les objets

`import { Bot, Reply, ToolResult, Choice, Link, Timezone, Language, Model, Channel, MediaKind, MediaRefused, t, MissingSecret } from "technas/bot"`. Types
fournis ; chaque erreur est refusée à la construction de l'objet, par une phrase qui dit quoi écrire.

| Objet | Ce qu'il donne |
|---|---|
| `new Bot(name, { fallback, timeout, timezone, language, network, sdk, media, team })` | Le bot. `name` : comment VOUS appelez ce bot sur votre compte, dans `technas deploy/invoke/logs <nom>` et dans un parcours ; les personnes ne le voient jamais. Le changer puis déposer crée UN AUTRE bot : l'ancien reste en service, avec ses secrets et sa mémoire. `fallback` : ce que la personne lit quand le code échoue ou répond trop tard. `timeout` : le temps qu'une réponse peut prendre, en secondes : vous choisissez, de 1 à 30 (3 par défaut) ; au-delà, la personne reçoit le repli. Avec au moins un outil appelé par notre IA (`bot.tool`), 6 au plus, pour tout le bot (messages compris) : l'IA attend l'outil pendant une conversation en direct ; les mêmes 6 quand le bot répond aux appels vocaux ou reprend la main sur l'IA. `network` : les hôtes que votre code appelle. `sdk: true` : tout le SDK dans le bot |
| `new Team({ email, whatsapp, notify })` | Le `team` du bot : qui est prévenu par e-mail et/ou WhatsApp quand il passe la main. Un contact au moins, vérifié quand l'objet est construit. Sans lui le titulaire du compte est prévenu par e-mail (voir « Le renvoi à l'équipe ») |
| `Timezone.AFRICA_LOME`, `Timezone.EUROPE_PARIS`, `Timezone.UTC`, `Timezone.offset(1)` | Le `timezone` du bot, en constante : une par ville de la liste IANA, complétée par l'éditeur, une faute refusée. Préférez une ville : elle suit l'heure d'été. `Timezone.offset(1)` est un décalage fixe, une heure EN AVANCE sur le temps universel (envoyé `Etc/GMT-1` : la norme écrit le signe à l'envers, la constante le cache) |
| `Language.FR`, `Language.EN`, `Language.FR_FR` | Le `language` du bot, en constante. Une chaîne est encore lue ; une inconnue est refusée par `technas check`, avec la constante la plus proche |
| `bot.onMessage((message, ctx) => …)` | Répond à chaque message. Rendez un `Reply`, ou un texte |
| `bot.onChoice("oui", (message, ctx) => …)` | Répond à la personne qui a pris le choix `oui` |
| `bot.onMedia((message, ctx) => …)` | Répond à la personne qui a envoyé un fichier : `message.media` (plus bas). Sans lui, `new Bot(name, { media: true })` fait arriver les fichiers dans `onMessage` |
| `bot.tool(name, { description, params }, (args, ctx) => …)` | Un outil que l'IA du parcours peut appeler. Rendez un texte, un objet, une liste ou un `ToolResult` |
| `export const handle = bot.handle` | La ligne qui rend le fichier déposable |
| `message` | `.text`, `.choice`, `.sender` (chiffres), `.name`, `.country` (`"TG"`), `.language`, `.id`, `.channel`, `.media`, `.mediaRefused`, `.replyTo`, `.location` (plus bas), `.choiceTyped` (un titre écrit au lieu d'être touché : ce qui a été écrit) |
| `Reply.text(…)`, `.text(…)`, `.link(text, { button, url })`, `.handoff(text)`, `.choices(question, new Choice(Pick.Yes, "Oui"), new Choice(Pick.No, "Non"))` (une liste au-delà de 3 choix, ou dès qu'un choix a sa description : `new Choice(id, titre, "ligne grise, 72 au plus")` ; `{ listButton: "Voir les raccourcis" }` nomme le bouton qui l'ouvre, 20 au plus) | La réponse : 5 actions au plus, 2 liens (https, bouton de 20 caractères), 1 à 10 choix (jusqu'à 3 des boutons, au-delà une liste WhatsApp) ; `handoff` et `choices` la terminent. Les textes d'une réponse arrivent en UN seul message WhatsApp, dans l'ordre écrit, séparés par une ligne vide ; `.withBubbles(Bubbles.PER_TEXT)` envoie un message par texte, chacun facturé. Pour un simple retour à la ligne, un seul `Reply.text("Ligne une\nLigne deux")`. Chaque appel rend un NOUVEAU `Reply` et laisse le précédent tel quel. Un titre que la personne ÉCRIT au lieu de le toucher (« changer langue » pour « Changer de langue ») arrive comme le clic : même `message.choice`, le titre dans `message.text`, ce qui a été écrit dans `message.choiceTyped` ; jamais pour un paiement ou un achat sauf écrit exactement, jamais quand deux options sont aussi proches. `{ freeText: true }` parmi les choix l'éteint pour une question dont la réponse s'écrit (une conversation, une dictée) |
| `ctx.secret("CLE_API")` | Un secret, ou `MissingSecret` dont le message donne la commande à lancer |
| `ctx.state` | La mémoire de la conversation avec cette personne : un objet simple, 4 096 octets, gardé 24 heures. `ctx.clearState()` l'oublie |
| `ctx.track` | `Track.PRODUCTION`, ou `Track.INTERNAL` / `Track.EXTERNAL` pour un testeur. `ctx.technas` y demande le secret `TECHNAS_SECRET_TEST` : une clé réelle n'est jamais donnée à un test |
| `ctx.now()` | L'heure là où vit le bot (`.hour`, `.weekday`, `.isoDate`, `.format()`) : le serveur tourne en temps universel |
| `ctx.log(…)`, `ctx.remaining()` | Une ligne dans les journaux ; les secondes qui restent avant le repli |
| `ctx.technas` | Le SDK Technas, déjà connecté (plus bas) |
| `t.string()`, `t.number()`, `t.integer()`, `t.boolean()`, `t.enum([…])`, `.optional()`, `.default(v)` | Les paramètres d'un outil ; les arguments arrivent à votre fonction vérifiés et typés |
| `new ToolResult(content).link(text, { button, url })` | Ce qu'un outil répond, avec un lien envoyé à côté de la phrase de l'IA. `content` est un texte, une liste ou un objet, et l'objet peut être celui d'une de vos classes : `new ToolResult(new OrderSummary(order))` est écrit avec ses propres champs (objets et listes imbriqués compris, une `Date` en texte ISO, un `Money` en `{ amount, currency }`, `toJSON` quand l'objet en a un). Le fil reste du JSON, et l'objet ne coûte rien de mesurable : la conversion est un seul passage sur ses champs, très en dessous du temps d'un appel réseau. Ce qui ne s'écrit pas (une fonction, un symbole, un bigint, un objet qui se contient lui-même) est refusé à la construction du résultat, avec l'endroit où il se trouve |
| `await bot.testMessage("42", { state, choice, secrets, technas })`, `await bot.testTool(name, args)` | Jouer le bot dans vos propres essais : `{ reply, state }` et un `ToolResult` ; `{ after: tour }` : le message répond à ce tour, un titre écrit y vaut le clic |
| `Reply.image(url, { caption })`, `.document(url, { name, caption })`, `.audio(url)`, `.video(url, { caption })`, `.sticker(url)`, `.quote(message)` | Des fichiers envoyés par leur adresse https, et la réponse à un message précis (plus bas) |
| `await bot.testMedia("./photo.jpg", { caption })` | Jouer dans vos essais un message qui porte un fichier de votre poste |
| `Say`, `bot.onCallStart`, `bot.onCallSpeech`, `bot.onCallKeys`, `bot.onCallEnd` | Les appels vocaux (plus bas) |
| `Say.silence()`, `new Say("…").withoutVoiceLine()`, `.withoutSounds()`, `bot.keypad(new Keypad({ maxKeys: 1 }))` | Se taire un tour ; dans `onCallStart`, un appel sans modèle de voix, ou sans jingle ni musique ; une touche qui compte tout de suite (plus bas) |
| `Say.play(url, after?)`, `new Say("…").play(url)` | Joue un enregistrement TEL QUEL dans l'appel, sans le modèle de voix ni IA dépensée (https, 3 par `Say`, 180 s chacun au plus ; une touche l'arrête) |
| `bot.instructions`, `bot.beforeReply`, `bot.onToolCall`, `bot.afterReply`, `bot.onUnknown` | Les points de reprise sur notre IA (plus bas) |

Une conversation en deux tours, avec mémoire et choix :

```js
const Pick = Object.freeze({ Yes: "oui", No: "non" });    // un nom utilisé deux fois a sa constante

bot.onMessage((message, ctx) => {
  if (ctx.state.order) return Reply.choices(`On livre la commande ${ctx.state.order} ?`, new Choice(Pick.Yes, "Oui"), new Choice(Pick.No, "Non"));
  ctx.state.order = message.text;
  return `Commande ${message.text} notée. Écrivez « livraison » pour la suite.`;
});
bot.onChoice(Pick.Yes, (message, ctx) => { const { order } = ctx.state; ctx.clearState(); return `La commande ${order} part.`; });
```

Un bot peut tenir en plusieurs fichiers et dossiers : tout le dossier voyage. Importez vos fichiers
par un chemin relatif, avec leur extension, `import { deliveryFees } from "./boutique/livraison.mjs"`.
`npx technas init --more` écrit un tel bot dans `mon_bot_exhaustif` : chaque cas, chaque paramètre
commenté, des constantes à la place des chaînes, un second fichier, et ses essais.

### Tout le SDK dans le bot

`new Bot(name, { sdk: true })` embarque le paquet `technas` complet avec votre code, et `ctx.technas`
est son client, le même que `createTechnas()` sur votre poste :

```js
import { Bot, Reply } from "technas/bot";
import { Currency, Customer, Money } from "technas/pay";

const bot = new Bot("boutique", { sdk: true });
bot.onMessage(async (message, ctx) => {
  const price = new Money(5000, Currency.XOF);     // le montant ET sa devise
  const payment = await ctx.technas.pay.payments.create({
    amount: price, reference: `commande-${message.sender}-${ctx.now().isoDate}`,
    customer: new Customer({ email: "client@example.com", name: message.name }), returnUrl: "https://example.com/merci",
  });
  // la personne lit le même objet : « Votre commande : 5 000 FCFA. »
  return Reply.text(`Votre commande : ${price}.`).link("Régler en ligne", { button: "Payer", url: payment.checkoutUrl });
});
```

`technas deploy` range tout seul la clé de votre compte dans le secret `TECHNAS_SECRET` du bot, et
le dit en une ligne (`--no-key` pour le faire vous-même ; la valeur n'est jamais affichée).
`technas run` donne à `ctx.technas` le `TECHNAS_SECRET` de votre poste : prenez un secret
`tps_test_`. Dans un essai, passez un faux client : `bot.testMessage("payer", { technas: faux })`.
Chaque appel à Technas depuis le bot compte comme un appel de votre compte (mêmes quotas, mêmes
crédits), s'arrête quand l'appel du bot s'arrête, et le bot garde son `timeout`.

### Appels vocaux

> Les appels vocaux sont ouverts compte par compte par Technas. Tant que le vôtre n'est pas ouvert,
> aucun appel n'arrive à votre code. Tout ce qui suit se joue déjà sur votre poste (`technas run`)
> et sur la version hébergée (`technas invoke`).

Le même bot répond quand une personne APPELLE le numéro WhatsApp. La voix dit ce que votre code
rend, tour après tour. `ctx.state` est la même mémoire que pour les messages écrits de cette personne.

```js
import { Bot, Reply, Say } from "technas/bot";

const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un." });

bot.onCallStart((call, ctx) => new Say("Bonjour, vous êtes bien à la boutique. Je vous écoute."));

bot.onCallSpeech((turn, ctx) => {
  const said = turn.text.toLowerCase();
  if (said.includes("conseiller")) return new Say("Je préviens l'équipe, on vous rappelle.").handoff();
  if (said.includes("au revoir")) return new Say("Merci, à bientôt.").hangup();
  return new Say("Votre commande part demain.")
    .text("Le suivi de votre commande :")                                   // envoyé sur WhatsApp pendant l'appel
    .link("Suivre", { button: "Ouvrir", url: "https://example.com/c/42" });
});

bot.onCallEnd((call, ctx) => Reply.text(`Merci pour votre appel (${call.duration} s).`));

export const handle = bot.handle;
```

| Objet | Ce qu'il donne |
|---|---|
| `bot.onCallStart((call, ctx) => …)` | L'accueil. Rendez un `Say` ou une chaîne : une phrase de 3 à 400 signes, rien d'autre. Sans lui, la voix dit l'accueil de Technas. `call` : `.id`, `.sender`, `.country`, `.language` |
| `bot.onCallSpeech((turn, ctx) => …)` | Un tour de parole. Rendez un `Say` ou une chaîne sur chaque chemin : un appel n'est jamais muet. `turn` : `.text` (ce que la personne a dit), `.turn`, `.elapsed` (secondes), `.id`, `.sender`, `.country`, `.language` |
| `bot.onCallKeys((turn, ctx) => …)` | La personne a tapé des touches du téléphone (plus bas). Rendez un `Say` ou une chaîne sur chaque chemin, comme pour `onCallSpeech`. `turn` : `.keys`, `.end` (un `KeysEnd`), `.digits`, `.turn`, `.elapsed`, `.id`, `.sender`, `.country`, `.language` |
| `bot.onCallEnd((call, ctx) => …)` | L'appel est fini. Rendez un `Reply` ou une chaîne (3 textes et liens au plus, envoyés sur WhatsApp), ou rien. `call` : `.reason` (`"hangup"`, `"silence"`, `"bot"`, `"handoff"`, `"limit"`, `"error"`), `.duration`, `.turns`, `.transcript` (les 40 dernières répliques : `.who`, `.text`), `.id`, `.sender` |
| `new Say("…")` ou `Say.text("…")` | Ce que dit la voix : 1 à 600 signes |
| `.text("…")`, `.link(text, { button, url })` | Un message WhatsApp envoyé à l'appelant pendant l'appel : 3 au plus par tour, 2 liens |
| `.hangup()` | La voix dit la phrase, puis raccroche. Rien ne vient après |
| `.handoff()` | La voix dit la phrase, l'appel se termine, et ce que fait un renvoi écrit se produit : votre équipe est prévenue par e-mail, et le bot ne répond plus aux messages écrits de cette personne pendant `silence` (2 heures par défaut ; `Duration.ZERO` : jamais de silence), ou jusqu'à `technas handback <numéro>` (les appels restent décrochés). Rien ne vient après |
| `await bot.testCallStart()`, `await bot.testCallSpeech("…", { turn, elapsed, state })`, `await bot.testCallKeys("1234", { end })`, `await bot.testCallEnd({ reason, duration, turns, transcript })` | Jouer un appel dans vos propres essais : `{ say, state }`, puis `{ reply, passed, state }` pour la fin |

```bash
npx technas run . --call-start
npx technas run . --call-speech "Où est ma commande ?"
npx technas run . --call-keys 1234                      # la personne tape 1, 2, 3, 4, puis #
npx technas run . --call-end --reason silence
```

`technas run` et `technas invoke` montrent l'appel comme une conversation : l'appelant, puis ce que dit
la voix (`Bot (voice) ›`), puis chaque message WhatsApp envoyé (`Bot ›`), puis `hangs up` ou `handed over
to a person of your team` quand l'appel s'arrête là. `--call-end` montre `Call ended · silence · 0 s ·
0 turns`, puis les messages, ou `nothing sent`.

```text
$ npx technas run . --call-speech "Où est ma commande ?"
Caller › Où est ma commande ?
Bot (voice) › Votre commande part demain.
Bot › Le suivi de votre commande :
Bot › Suivre
      [Ouvrir] https://example.com/c/42
ok · local · 6 ms
```

À savoir avant de bâtir dessus :

- La voix est un modèle qui dit ce que votre code rend. Elle peut reformuler un mot : ne comptez pas
  sur une lecture mot pour mot.
- Un appel n'est pas transféré vers un téléphone. `.handoff()` termine l'appel et prévient votre équipe, comme un renvoi
  écrit (voir « Le renvoi à l'équipe »).
- Le silence n'est pas un événement pendant l'appel. Un long silence termine l'appel, et `onCallEnd`
  le reçoit avec la raison `"silence"`.
- `onCallStart`, `onCallKeys`, `onCallVideo`, `onCallCamera`, `onCallMicrophone`, `onCallInterrupted`, `onCallStream` ou `onCallEnd` sans `onCallSpeech` est refusé : personne ne répondrait
  (avec `calls: Calls.AI`, `onCallKeys` va seul). Un seul bot par compte répond aux appels. Son `timeout` est de 6 secondes au plus.
- **La caméra, en appel vidéo** (0.64.0). `bot.onCallVideo({ every: 5 }, (image, ctx) => …)` (`import { CallVideo } from "technas/bot"`)
  remet à votre code une image de la caméra de l'appelant toutes les 5 secondes (`every` : de 1 à 60 ; `bot.onCallVideo(handler)`
  seul : 5) : `image.data` (les octets d'un JPEG, un `Uint8Array`), `image.width`, `image.height` et `image.at` (secondes depuis
  le début de l'appel). Elle n'arrive qu'en appel vidéo, jamais en appel audio, sur un canal qui porte la caméra (Technas Chat
  aujourd'hui), et seulement si la personne a accepté avant l'appel que le bot voie sa caméra. Une image à la fois : la suivante
  est sautée tant que votre fonction n'a pas rendu. Ne rendez rien (le cas normal : la plupart des images ne demandent rien), un
  `Say` (la voix le dit) ou `new Say("…").hangup()` ; rien d'autre n'y est accepté. L'image est une donnée personnelle : ne la
  journalisez jamais, ne la gardez pas dans `ctx.state`, ni plus longtemps que nécessaire ; `console.log(image)` ne la montre
  jamais. À essayer : `await bot.testCallVideo(readFileSync("face.jpg"), { at: 12.5 })` rend un `Watched` (`.say` vaut `null`
  quand le bot n'a fait que regarder), et `technas run . --call-video face.jpg --video-at 12.5` joue un fichier.
- **La caméra coupée, ou rallumée** (0.64.0). `bot.onCallCamera((camera, ctx) => …)` (`CallCamera`) prévient votre code quand
  l'appelant coupe ou rallume sa caméra pendant un appel vidéo : `camera.on` (`false` : coupée ; `true` : rallumée) et
  `camera.at` (secondes depuis le début de l'appel). Ce n'est pas un tour de conversation. Ne rendez rien, un `Say` (la voix le
  dit) ou `new Say("…").hangup()` ; rien d'autre n'y est accepté. Il exige `onCallSpeech` ou `calls: Calls.AI`, et se passe de
  `onCallVideo`. À essayer : `await bot.testCallCamera(false, { at: 12.5 })` rend un `Watched`, et
  `technas run . --call-camera off --camera-at 12.5` le joue.
- **Le micro coupé, ou rouvert** (0.70.0). `bot.onCallMicrophone((microphone, ctx) => …)` (`CallMicrophone`) prévient votre code
  quand l'appelant coupe ou rouvre son micro, dans tout appel, audio ou vidéo : `microphone.on` (`false` : coupé ; `true` :
  rouvert) et `microphone.at` (secondes depuis le début de l'appel). Ce n'est pas un tour de conversation. Ne rendez rien, un
  `Say` (la voix le dit) ou `new Say("…").hangup()` ; rien d'autre n'y est accepté. Il exige `onCallSpeech` ou
  `calls: Calls.AI`, et rien de la caméra : ni `onCallVideo` ni `onCallCamera`. Tant que le micro est coupé l'appelant ne dit
  rien, donc aucun `onCallSpeech` n'arrive. À essayer : `await bot.testCallMicrophone(false, { at: 12.5 })` rend un
  `Watched`, et `technas run . --call-microphone off --microphone-at 12.5` le joue.
- **Une image dans la vidéo de l'appel, montrée par le bot** (0.72.0) : sans serveur ni flux. `bot.callShow()` une fois (le manifeste liste `call.show`, qui exige un gestionnaire d'appel), puis `new Say("…").show(url)` sur toute réponse d'appel sauf `bot.onCallEnd` : Technas va chercher l'image et la montre à la place du visage de l'assistant. Elle RESTE jusqu'au prochain `.show(url)`, à `.show(null)` (le visage revient) ou à la fin de l'appel ; `.show(url, { seconds: 20 })` l'enlève seule (entier de 1 à 600), un nouveau `.show` annule le compte, pas de pile. `Say.show(url)` seul montre sans rien dire (accepté aussi après une image de la caméra, un changement de caméra ou de micro, une parole coupée, un rappel joué en appel). Chaque événement d'appel porte `canShow` (`call.canShow`, `turn.canShow`, `entry.canShow`, `due.canShow`…) : `true` seulement en appel vidéo de Technas Chat ; ailleurs `.show(…)` est ignoré sans erreur, TOUJOURS tester `canShow` pour dire la même chose en mots. `url` : `https://` public, nom de domaine, port 443, JPEG/PNG/WebP/GIF, 10 Mo au plus, aucune redirection suivie ; le lien de `ctx.media.put` convient ; jamais l'adresse dans un journal. `.show(…)` sans `bot.callShow()` lève une `ReplyError` qui dit quoi écrire. Fil : `montrer: {"url", "secondes"}` ou `montrer: false`. Essai : `(await bot.testCallSpeech("…", { canShow: true })).say.shown` (un `Show`, `false`, ou `null`), `callSpeechEvent("…", { canShow: true })`, `technas run . --call-speech "…" --can-show`, `can_show` dans les outils MCP. Pas encore ouvert sur tout Technas : là où il ne l'est pas, le déploiement d'un bot qui déclare `call.show` est refusé.
- **Le canevas : l'écran d'un appel dessiné depuis le code** (0.75.0, `technas/canvas`) : à la place d'une adresse, `new Say("…").show(canvas)` ; le bot décrit l'écran en objets typés, Technas le dessine (aucune image à fabriquer, aucune police, aucun serveur). Exige `bot.callShow()` ; `canShow` vaut pareil. `import { Canvas, Text, Box, Circle, Image, Clock, Bar, Align, Weight, Fit, ClockFormat, Shown, ExamQuestion, ExamPanel, ExamStyle, ExamLabels } from "technas/canvas"`. TOUJOURS des objets et des constantes, JAMAIS un objet nu ni une chaîne libre (`ReplyError` qui dit quoi écrire ; une option inconnue est refusée). `new Canvas({ width: 720, height: 720, background: "#000000", items: […] })` : côtés pairs de 240 à 720, de 1 à 80 objets (jamais un canevas vide : pour un écran uni, une `Box` de la taille du canevas) dont au plus 4 images et 6 horloges ou barres, 16 000 octets ; dessinés dans l'ordre de la liste. `new Text(text, { x, y, size: 32, color: "#FFFFFF", weight: Weight.SEMIBOLD, align: Align.LEFT, width, maxLines: 1, minSize })` (300 signes ; un texte qui peut être long prend `width`, `maxLines`, `minSize` : mis à la ligne, réduit, puis coupé ; JAMAIS deux textes côte à côte en devinant une largeur), `new Box({ x, y, width, height, color, radius: 0 })`, `new Circle({ x, y, radius, color })` (x, y : le centre ; rayon de 1 à 360), `new Image(url, { x, y, width, height, fit: Fit.CONTAIN, radius: 0 })`, `Clock.remaining(seconds, { x, y, format: ClockFormat.MINUTES, alertBelow, alertColor })` (décompte, 1 à 3600), `Clock.elapsed({ start: 0, x, y })` (compte), `Bar.remaining(seconds, { x, y, width, height, color, track, radius: 0, elapsed: 0 })` (se vide), `Bar.elapsed(…)` (se remplit) ; jamais `new Clock` ni `new Bar`. Horloges et barres BOUGENT seules : ne rien renvoyer chaque seconde. `ClockFormat.MINUTES` écrit `00:05`, `ClockFormat.SECONDS` écrit `5 s` (unité dessinée par Technas), `ClockFormat.NUMBER` écrit `5` ; l'étiquette (« Il reste ») est un `Text` à part. Gabarits : `new ExamQuestion({ number: 3, total: 10, text: "…", choices: ["Lomé", "Accra", "Cotonou"], shown: Shown.TEXT, seconds: 20, elapsed: 95 })` (2 à 4 réponses ; sans `seconds` : ni horloge du temps restant ni barre ; sans `elapsed` : pas d'horloge depuis le début ; alerte sous 7 s), `Shown.LISTEN` n'écrit RIEN de la question ni des réponses (seulement les touches), `Shown.PICTURE` exige `picture` (adresse `https://` ou `Image`) et écrit les réponses avec `writeChoices: true` ; `new ExamPanel("Examen fini", ["8 sur 10"])` ; `ExamLabels.FRENCH` / `ExamLabels.ENGLISH` / `new ExamLabels({ number: "Question {number} / {total}" })`, `new ExamStyle({ accent: "#F2B441" })` ; `.canvas()` rend le `Canvas` du gabarit. `.show(canvas, { seconds: 20 })` l'enlève seul, `.show(null)` aussi. Fil : `montrer: { canevas: { largeur, hauteur, fond, elements }, secondes }`, jamais avec `url`. Le module voyage dans l'archive du bot qui l'importe. Essai : `(await bot.testCallSpeech("…", { canShow: true })).say.shown.canvas`.
- **Les groupes de Technas Chat** (0.73.0) : `bot.groupChats()` une fois (éteint sans cette ligne ; le manifeste liste `technas_chat.groups`, qui exige `Channel.TECHNAS_CHAT` et un gestionnaire de messages). Dans un groupe le bot ne reçoit QUE ce qui lui est adressé, et `message.group` (un `GroupChat`, `null` en privé ; `import { Addressed, GroupChat } from "technas/bot"`) le dit : `.id` (`tcg-` puis un UUID), `.name`, `.size`, `.addressed` (`Addressed.MENTION` : il est nommé ; `Addressed.REPLY` : on répond à l'un de ses messages ; `Addressed.CHOICE` : un de ses boutons est touché). `message.sender` et `message.name` sont la personne qui a écrit ; la réponse part dans le groupe en citant son message ; `ctx.state` est l'état du GROUPE (partagé, un tour à la fois), profil et limites ceux de l'auteur. Jamais d'objet nu : l'essai prend un `GroupChat`, `await bot.testMessage("@dodokpo défi", { channel: Channel.TECHNAS_CHAT, group: new GroupChat({ name: "Classe B1", size: 12 }) })`. Sur Technas Chat seulement ; pas encore ouvert partout (dépôt refusé là où il ne l'est pas).
- **Dans un groupe : privé, groupe fermé, boutons silencieux, message modifiable** (0.76.0). `import { Audience, Handle } from "technas/bot"`. **En privé** : `reply.privately({ notice })` envoie la réponse à LA personne qui vient d'écrire, dans sa discussion privée avec le bot ; `notice` (200 signes au plus) est la phrase laissée dans le groupe, Technas en écrit une sinon. Le code dit OÙ, jamais QUI : n'inventez aucun destinataire, aucune méthode n'en prend. Ce que la réponse contient au moment de `.privately()` part en privé, ce qui est chaîné après part au groupe (`Reply.text("Tes erreurs : …").privately().text("Le podium : …")`) ; appelez-le EN DERNIER pour tout envoyer en privé ; `reply.actions[i].audience` vaut `Audience.GROUP` ou `Audience.PRIVATE` ; une fois par réponse, jamais un `Reply.handoff`. Hors d'un groupe `privately()` ne change rien (même code sur WhatsApp, Telegram, en tête-à-tête). `message.group.canReachPrivately` : la personne a déjà une discussion privée avec le bot (sinon Technas pose un bouton « Recevoir en privé » pour elle seule). `message.group.senderIsAdmin` : l'auteur est admin du groupe, dit par Technas. **Fermer / rouvrir** : `Reply.closeGroup()` et `Reply.openGroup()`, chaînables (`reply.closeGroup()`), une fois par réponse, comptent pour une des 5 actions (fermé AVANT ce que la réponse poste, rouvert APRÈS) ; seulement dans un tour de groupe d'un admin, ignoré ailleurs sans erreur. **Bouton silencieux** : `.choices("…", { a: "A" }, { silent: true })`, le toucher n'écrit rien dans le groupe ; bouton ordinaire hors d'un groupe ; jamais avec `{ freeText: true }`. **Message modifiable** : `const QUESTION = new Handle("question-3")` (minuscules, chiffres, `_`, `-`, 40 signes ; jamais une chaîne nue), `reply.keep(QUESTION)` garde le PREMIER message de la réponse, `ctx.update(QUESTION, Reply.text("6 sur 8 ont répondu."))` le remplace (UN texte ou UNE question, 5 par réponse ; le gestionnaire peut alors ne rien rendre ; dans `onMessage`, `onChoice`, `onMedia`, `onDue`, `onCallback`, `onLimit` ; à l'essai : `turn.updates`, des `Update`). TOUJOURS tester `ctx.canUpdate` (vrai sur Technas Chat, faux sur WhatsApp, Telegram, Instagram, Messenger) et envoyer un nouveau message sinon : là où il est faux, `ctx.update` n'envoie rien en service (journal : `modification_impossible`) et lève une erreur dans `bot.testMessage`. 20 poignées par conversation, 24 heures. **Limite** : 30 tours par heure et par groupe, `Limit.GROUP_TURNS_PER_HOUR`. Boutons silencieux : `Limit.GROUP_TAPS_PER_PERSON_HOUR` (60) et `Limit.GROUP_TAPS_PER_DAY` (20 000 par compte). Fil, dans un tour de groupe seulement : `audience: "prive"` sur l'action, `avis_prive`, `silencieux: true` sur `choix`, `{"type": "groupe", "ecriture": "fermee" | "ouverte"}` ; `poignee` et `modifier: [{"poignee", "actions": [une action]}]` là où `can_update` est vrai. Essai : `const turn = await bot.testMessage("@dodokpo attestation", { channel: Channel.TECHNAS_CHAT, group: new GroupChat({ name: "Classe B1", size: 12, senderIsAdmin: true, canReachPrivately: true }) })`, puis `turn.reply.private`, `turn.reply.group`, `turn.wire`. Testeur interne de Technas Chat : `technas tracks <nom> --add tc-<uuid>` ou `t.functions.addTesters(nom, ["tc-…"])`.
- **Dans un groupe : visible par une seule personne** (0.79.0) : `reply.onlyToSender({ notice })` montre ce que la réponse contient jusque-là dans le fil du groupe, à la personne qui vient d'écrire et à elle seule (« Visible par toi seul ») ; les autres ne la reçoivent pas ; ce qui suit part au groupe. Boutons silencieux, aucune notification, pas de `.keep`. `message.group.canShowToSender` : `true`, `false` (pas pour elle) ou `null` (Technas plus ancien) ; si ce n'est pas `true`, tout part en privé comme `.privately()`, jamais au groupe. `Audience.SENDER`, `turn.reply.toSender`. Essai : `new GroupChat({ canShowToSender: true })`.
- **L'appel d'un groupe de Technas Chat** (0.77.0) : `bot.groupCalls()` une fois (éteint sans cette ligne ; exige `bot.groupChats()` et `bot.onCallSpeech`, jamais `Calls.AI` ; le manifeste liste `technas_chat.group_calls`) : un admin du groupe peut alors inviter le bot à l'appel du groupe. `import { CallGroup, Participant } from "technas/bot"`. Chaque événement d'appel (`onCallStart`, `onCallSpeech`, `onCallKeys`, `onCallEnd`) porte `group` (un `CallGroup` : `.id` en `tcg-`, `.name`, `.size`) et `participants` (des `Participant` : `.id` en `tc-`, `.name`, `.camera`, et `.turns` dans `onCallEnd` seulement) ; `turn.speaker` (parole et touches) est la personne qui vient de parler ou de taper, dite par Technas, jamais devinée. Le bot entend UNE personne à la fois : l'admin qui l'a invité, puis celle de `new Say("À toi.").listenTo(turn.nextParticipant())` (`nextParticipant()` fait le tour du groupe, `null` si personne d'autre ; `.listenTo(null)` ne change rien ; un objet nu ou un identifiant seul : `ReplyError`) ; `.listenToNobody()` n'écoute personne ; les touches de tous arrivent toujours à `bot.onCallKeys`. **Aucune caméra ne sort d'un appel de groupe**, pas même celle de l'admin qui a invité : `Participant.camera` vaut `false`, `bot.onCallVideo` ne reçoit rien, et `bot.callStream` ne donne que le son de cet admin, jamais celui des autres. `ctx.state` est l'état de l'appel : comptez chaque personne sous son `participant.id`. TOUJOURS tester `turn.speaker === null` : dans un appel avec une seule personne et sur tout autre canal, `group` et `speaker` valent `null`, `participants` est vide, `.listenTo(…)` est ignoré. Fil : `ecouter: "tc-…"`, ou `ecouter: ""` pour personne. Pas encore ouvert partout (dépôt refusé là où il ne l'est pas). **Qui paie, qui reçoit l'écrit** : dans un tour de parole ou de touches, `ctx.credits` et les limites sont ceux de la personne qui parle (`speaker`), pas de l'admin qui a invité ; ce que le tour écrit part chez elle en privé, jamais dans le groupe, et sans discussion privée avec le bot elle reçoit dans le groupe le bouton « Recevoir en privé », pour elle seule (24 h). Au début et à la fin de l'appel (pas de `speaker`) : l'admin qui a invité.
- **L'appelant coupe la parole de l'assistant** (0.71.0). `bot.onCallInterrupted((interrupted, ctx) => …)` (`CallInterrupted`)
  prévient votre code chaque fois que l'appelant coupe ce que l'assistant était en train de dire, en parlant par-dessus ou
  par une touche : sa voix, une phrase du bot, ou le son que votre serveur envoie dans le flux. `interrupted.at` donne les
  secondes depuis le début de l'appel. Il n'arrive jamais pendant l'annonce d'un appel écouté. Ce n'est pas un tour de
  conversation : ce que l'appelant dit ensuite arrive à `onCallSpeech` comme d'habitude. Ne rendez rien (le cas courant), un
  `Say` (la voix le dit) ou `new Say("…").hangup()` ; rien d'autre n'y est accepté. Il exige `onCallSpeech` ou
  `calls: Calls.AI`, et ni le flux ni la caméra. À essayer : `await bot.testCallInterrupted({ at: 12.5 })` rend un
  `Watched`, et `technas run . --call-interrupted --interrupted-at 12.5` le joue.
- **Le flux d'un appel en direct, lu par votre serveur** (0.66.0). `bot.callStream({ audio: true, video: false, fps: 5 })`
  demande le son de l'appelant et, en appel vidéo, les images de sa caméra, en octets, pendant l'appel : un serveur à vous
  qui transcrit, note ou enregistre ce qui se dit. Au décroché, `bot.onCallStart` reçoit `call.stream` (`url`, `secret`,
  `audio`, `video`, `fps` ; `null` pour un bot qui ne déclare pas de flux), et votre code donne `url` et `secret` à votre
  serveur, dans le corps d'une requête :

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

  Votre serveur (pas le bot hébergé) lit le flux avec `technas/stream`, sans dépendance :

  ```js
  import { connect } from "technas/stream";

  export async function follow(url, secret) {
    let seconds = 0;
    let images = 0;
    const stream = connect(url, secret);                 // le secret part dans Authorization: Bearer
    for await (const frame of stream) {
      if (frame.type === "audio") seconds += frame.pcm.length / 2 / stream.format.audio.rate;   // PCM 16 bits, mono, 16 kHz
      else if (frame.type === "video") images += 1;                                             // frame.jpeg : un JPEG entier
      else if (frame.type === "camera") console.log(frame.on ? "caméra allumée" : "caméra coupée", frame.atMs);
      else if (frame.type === "microphone") console.log(frame.on ? "micro ouvert" : "micro coupé", frame.atMs);
      else if (frame.type === "interrupted") console.log("l'appelant a coupé la parole de l'assistant", frame.atMs);
    }
    console.log(`appel fini : ${seconds.toFixed(1)} s de son, ${images} images`);
  }
  ```

  - **Le micro de l'appelant** (0.70.0). Une trame de type 5, `frame.type === "microphone"`, le dit : `frame.on` vaut `false`
    quand l'appelant l'a coupé, `true` quand il est ouvert. Technas redit l'état courant à chaque lecteur qui se connecte,
    puis envoie une trame par changement. Tant que le micro est coupé, Technas n'envoie aucun son : aucune trame audio
    n'arrive avant une trame de micro dont `on` vaut `true`. Ce silence est celui de l'appelant, pas un flux cassé. Dans un
    test, `await replay({ microphoneOff: [2, 3] })` le coupe de 2 s à 3 s.
  - **L'appelant a coupé la parole de l'assistant** (0.71.0). Une trame de type 6, `frame.type === "interrupted"`
    (`Interrupted`, `frame.atMs`), le dit chaque fois que l'appelant coupe l'assistant, en parlant par-dessus ou par une
    touche : sa voix, une phrase du bot, ou le son que votre serveur envoie. C'est un instant, pas un état : elle n'est pas
    redite à un lecteur qui se connecte plus tard. Elle arrive que le flux porte ou non le son de l'appelant, et jamais
    pendant l'annonce. Quand elle arrive, Technas a déjà jeté le son que votre serveur avait envoyé et qui n'était pas
    encore joué : cessez d'envoyer la suite de cette phrase. Dans un test, `await replay({ interruptedAt: 2 })` la joue à
    2 s, `interruptedAt: [1, 2.5]` plusieurs fois.
  - **La personne est toujours prévenue, par Technas.** Quand votre serveur se connecte pour de vrai, elle entend un son
    court, puis une phrase de Technas, dans la langue de l'appel : le son (ou l'image) de cet appel est transmis en direct
    à un service extérieur utilisé par votre bot. Aucun octet ne part avant la fin de cette phrase, rien n'est dit pour un
    flux que personne ne lit, et un autre son dit le départ de votre serveur. `announce: "…"` est obsolète :
    accepté avec un avertissement, jamais dit ; votre bot peut parler dans son accueil. Dans Technas Chat, une bande rouge reste à l'écran de tous ceux qui sont
    dans l'appel, avec un bouton qui arrête la transmission sans mettre fin à l'appel. En bref, l'annonce est obligatoire : si elle ne
    peut pas être dite, rien n'est transmis.
  - **Un seul client par appel** (0.83.0). Le premier qui présente le secret garde la place ; tout autre est refusé
    (`StreamTaken`), même après le départ du premier. Après une coupure, rappelez `connect(url, secret)` depuis le même
    processus : le paquet présente le jeton de reprise qu'il a reçu (`stream.resumeToken` ; `connect(url, secret,
    { resume: token })` depuis un autre processus), et la personne n'est pas prévenue deux fois. Quand une personne arrête
    la transmission, la boucle finit, `stream.stopped` vaut `true` (`stream.stoppedBy` : `"person"` ou `"bot"`), et se
    reconnecter lève `StreamStopped`.
  - **Votre bot le sait aussi** (0.83.0). `bot.onCallStream` reçoit un `CallStreamChange` : `change.state`
    (`CallStreamState.CONNECTED`, `DISCONNECTED`, `REFUSED`, `STOPPED`), `change.reason` (`CallStreamEnd`),
    `change.duration`, `change.resumed`. Ce qu'il rend se dit après la phrase de Technas, sans la remplacer ni la retarder.
    `change.stream.close()`, comme `call.stream.close()` et `turn.stream.close()`, met fin à la transmission :

    ```js
    import { CallStreamState, Say } from "technas/bot";

    bot.onCallStream((change, ctx) => {
      if (change.state === CallStreamState.REFUSED) change.stream.close();     // quelqu'un d'autre a le secret
      if (change.state === CallStreamState.STOPPED) return new Say("D'accord, je continue sans transmettre l'appel.");
      return null;
    });
    ```

    Pour essayer : `await bot.testCallStream(CallStreamState.STOPPED, { duration: 12 })`, ou
    `technas run . --call-stream-state stopped`.
  - Au moins un de `audio` et `video` ; `fps` est le nombre d'images par seconde, de 1 à 15. `call.stream.video` vaut `true`
    seulement en appel vidéo sur Technas Chat, quand la personne a accepté que le bot voie sa caméra ; sinon aucune image ne
    part. Exige `onCallStart`, et `onCallSpeech` ou `calls: Calls.AI`. Pas encore ouvert partout : là où il ne l'est pas, le
    déploiement est refusé.
  - Le secret ne s'affiche jamais : `console.log`, `String`, `JSON.stringify` et `ctx.log` écrivent `***`, et `technas run`
    le cache. Il voyage dans l'en-tête `Authorization: Bearer` du WebSocket, suivi du secret, jamais dans une adresse ;
    `connect(url, secret)` refuse une adresse qui le contient, et une adresse qui n'est pas en `wss://`.
  - `connect(url, secret)` rend des trames `Audio` (`frame.pcm`), `Video` (`frame.jpeg`), `Camera` et `Microphone` (`frame.on`) et `Interrupted`, chacune
    avec `frame.type` et `frame.atMs` (millisecondes depuis le début de l'appel), jusqu'à la fin de l'appel ;
    `stream.format` est le premier message du flux (`audio.rate`, `audio.frameMs`, `video.fps`) ; `StreamRefused` veut dire
    un flux inconnu ou fini, ou un mauvais secret. Sur un vrai appel : `call.stream` peut valoir `null` même pour un
    bot qui déclare un flux ; le son commence après l'annonce (son premier instant est au-dessus de 0) ; une trame
    `Camera` dit l'état courant, redit à chaque nouveau lecteur ; rien n'est gardé pour un lecteur qui arrive tard ;
    une connexion refusée veut dire pas de flux pour cet appel, ne jamais la réessayer en boucle. Un seul client
    par appel, le premier. Un lecteur trop lent perd des trames, les images d'abord.
    `decode(bytes)` lit une trame sans réseau (5 octets : le type, puis les millisecondes depuis le début de l'appel,
    gros-boutiste ; puis la charge), `encode(frame)` en écrit une.
  - Le son et les images montrent une personne : ne les journalisez jamais, ne les gardez pas plus longtemps que
    nécessaire.
  - À essayer sans appel : `technas run . --call-stream` joue `onCallStart` avec un flux servi sur cette machine, au format
    même de Technas (`--stream-audio hello.wav` rejoue un fichier WAV, PCM 16 bits, mono, 16 000 Hz, sinon du silence ;
    `--stream-video face.jpg` répète un JPEG ; `--stream-seconds 10` ; `--stream-port 8788`). Dans un test,
    `const played = await replay({ audio: "hello.wav", video: true, seconds: 2 })` sert le même flux et donne `played.url`
    et `played.secret` (`await played.close()` à la fin) ; `await bot.testCallStart()` offre une adresse que personne ne
    sert.
  - **Votre serveur peut aussi parler et montrer des images dans l'appel** (0.69.0), sur la même connexion.
    `bot.callStream({ sendAudio: true })` : le son que votre serveur envoie est joué comme la voix de l'assistant.
    `bot.callStream({ sendVideo: true })` : ses images sont montrées comme la vidéo de l'assistant, en appel vidéo
    sur Technas Chat seulement. `call.stream.send` (`.audio`, `.video`) dit ce que Technas accorde pour chaque
    appel, et `stream.format.send` le redit sur la connexion (`null` pour ce qui n'est pas pris) ; les deux valent
    `false` pour un bot qui ne déclare ni l'un ni l'autre.

    ```js
    bot.callStream({ sendAudio: true });                 // votre serveur écoute ET parle
    bot.callStream({ audio: false, sendAudio: true });   // votre serveur ne fait que parler : audio: false, en toutes lettres
    ```

    ```js
    const stream = await connect(url, secret).open();
    await stream.sendAudio(pcm);                         // PCM 16 bits, mono, 16 000 Hz, toute longueur à partir de 20 ms
    await stream.sendVideo(jpeg);                        // un JPEG entier, 300 000 octets au plus
    await stream.flush();                                // jeter le son pas encore joué
    ```

    ```js
    bot.callStream({ sendAudio: true, interruptible: false });   // votre son continue quand l'appelant coupe la parole
    ```

    - **`audio` vaut `true` quand vous ne l'écrivez pas**, avec `sendAudio` aussi : le bot écoute alors
      l'appelant, et l'appel s'ouvre sur l'annonce. Un bot dont le serveur ne fait que parler écrit `audio: false`
      en toutes lettres : rien n'est écouté, rien n'est annoncé, et `call.stream` vaut `null` sur un appel où
      rien n'est accordé.
    - `stream.sendAudio(pcm)` : 640 octets (20 ms) au moins, un nombre pair d'octets, aussi long que vous voulez.
      Un tampon plus long est découpé pour vous en trames de 20 ms (la dernière porte le reste) et envoyé à la
      cadence d'un appel, avec une seconde d'avance au plus : Technas jette, sans rien dire, ce qui arrive plus
      vite que 1,5 fois la cadence d'un appel avec 3 secondes d'avance. Un seul `sendAudio` à la fois.
    - `stream.sendVideo(jpeg)` : un JPEG entier (il commence par `FF D8`), 300 000 octets au plus, 15 par seconde
      au plus ; Technas le ramène à 640 points. Deux secondes sans image et le visage de l'assistant revient.
    - `stream.flush()` jette le son envoyé et pas encore joué. Il arrête un `sendAudio` en cours et emporte le son
      qui attend chez Technas : du son envoyé juste avant un `flush` peut ne jamais être joué.
    - **Quand l'appelant coupe la parole** (0.71.0), Technas jette de lui-même le son que vous aviez envoyé et qui
      n'était pas encore joué, et votre lecteur reçoit une trame `interrupted` : cessez d'envoyer la suite de cette
      phrase, sinon elle est jouée après la coupure. `bot.callStream({ sendAudio: true, interruptible: false })`
      change cela : la parole de l'appelant ne jette pas votre son, qui continue de jouer ; la trame `interrupted`
      arrive quand même, et `stream.flush()` jette toujours le son quand votre serveur le décide.
      `interruptible: false` sans `sendAudio: true` est refusé.
    - Ce que Technas ne prendrait pas est refusé sur votre serveur, avant tout envoi, par une `StreamError` :
      `not_granted` (ce flux ne le prend pas pour cet appel), `invalid_frame` (un demi-échantillon, moins de
      20 ms, pas un JPEG, une image trop lourde), `closed`.
    - Ce sur quoi vous ne pouvez pas compter : les toutes premières trames peuvent se perdre (rien n'est gardé
      avant que la voix de l'appel soit là, ni pendant que votre propre connexion revient) ; le son envoyé
      pendant que l'assistant dit autre chose attend la fin de sa phrase, 3 secondes au plus ; le son se tait
      quand l'appelant coupe la parole (sauf `interruptible: false`). De tout cela Technas ne dit qu'une chose à votre
      serveur : la coupure, par la trame `interrupted`.
    - À essayer sans appel : pour un bot qui déclare `sendAudio` ou `sendVideo`, `technas run . --call-stream`
      prend ce que votre serveur envoie avec les bornes de Technas, n'en joue rien et le compte (`received` :
      secondes de son, images, `flush`, ignorés, envoyés trop vite). Dans un test,
      `replay({ sendAudio: true, sendVideo: true })` puis `played.receivedAudioFrames`, `played.receivedImages`,
      `played.receivedFlushes`, `played.receivedIgnored` et `played.receivedDropped`.

#### Un menu avec des sous-menus (0.45.0)

Vous écrivez l'arbre et ce que fait chaque choix, le SDK fait le reste, à l'écrit comme en appel. **À choisir avant `Menu`
et avant tout menu écrit à la main.** Le bot entier :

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

- À l'écrit : des boutons, ou une liste au-delà de 3 choix, sur chaque canal, avec « Menu précédent » dans un sous-menu. En appel : « Pour Nos horaires, faites le 1. », le choix annoncé dès la touche, `*` pour réécouter, `0` pour revenir, une touche coupe la voix, un au revoir puis la fin de l'appel après 20 s sans réponse ou 3 lectures.
- **Votre fonction** `(pick, ctx) => …`, synchrone ou non, rend : une chaîne (dite ou écrite, suivie du retour au menu) ; rien (le même menu) ; un `MenuTree` de l'arbre (`return TREE`, `return TREE.after("Test fini : 8 sur 10.")`) ; ou un `Reply` à l'écrit, un `Say` en appel (`pick.onCall`) : le menu s'efface alors, par exemple pour `new Say("C'est parti.").live("…")` ou `.hangup()`. `pick.option.value` est ce que vous avez mis dans `new Option(titre, fonction, { value })` : une seule fonction sert plusieurs choix. Aussi `pick.path`, `pick.language`, `pick.sender`, `pick.spoken`, `pick.silent`, `pick.message`, `pick.entry`.
- **Un choix par défaut sur silence** : `{ afterSilence: 4 }` : ce choix part tout seul après 4 s sans réponse (3 à 120), en appel seulement, compté depuis la fin de la lecture. Un par menu.
- **`Option`** : titre de 20 signes au plus (c'est un bouton) ; `said: "le test de niveau"` pour la voix ; `words: ["test"]` à dire ; `key: "5"` ; `id: "horaires"` pour que les vieux boutons marchent après un changement de titre.
- **Tout se règle** : `bot.menu(TREE, { calls: new CallSettings({ spoken: true, sayLabels: false, secondListen: false, silence: 15, readings: 3, repeat: "*", back: "0", sounds: true, voiceLine: true, phrases: new MenuPhrases({ option: "Pour {label}, tape {key}." }) }) })`. `spoken` (dire son choix) est éteint par défaut ; `null` éteint `silence`, `readings`, `repeat` ou `back`. `written: false` : appels seulement. Sans `calls` : écrit seulement.
- **Langues** : chaque texte est une chaîne, ou un texte par langue (`{ fr: "Nos horaires", en: "Opening hours" }`) ; la langue est celle du profil (`ctx.profile.langue`), sinon celle du bot. **Choix propres à une personne** : `new MenuTree("Quel thème ?", (ctx) => [...])` ; la fonction est rappelée pour comprendre la réponse, elle ne fait que lire.
- **Avec vos fonctions** : sans `onMessage`, tout message ouvre le menu ; avec, seul le mot `menu` l'ouvre (`words: ["menu", "aide"]`). `onCallStart`, `onCallSpeech` et `onCallKeys` ne sont plus obligatoires ; les vôtres gardent la main quand aucun menu n'est lu.
- **Menus enregistrés** (aucune IA pour les lire) : `technas menus record . --dry-run` montre ce qui manque, `technas menus record . --voice marin --base-url https://media.example.com/menus` enregistre, réécoute chaque fichier et écrit `menus.json`. Mettez les fichiers à cette adresse, puis `recordings: Recordings.load(new URL("./menus.json", import.meta.url))`. Un texte changé est lu par la voix jusqu'au prochain enregistrement.
- **Limites** : 9 choix par menu, 6 niveaux, 600 signes lus (400 pour le premier menu) ; dépassées, le fichier refuse de se charger et dit quoi raccourcir. Essai local : `bot.testMessage("bonjour")`, `bot.testCallStart()`, puis `bot.testCallKeys("2", { end: KeysEnd.MAX, state: turn.state })`.
- **Un menu d'appel seul** (`technas/bot`) : `const MENU = new Menu("Bienvenue.", [new MenuChoice("1", "le test")], { repeat: "9", silence: 20, maxReadings: 3 })`, `return MENU.say()`, puis `MENU.choice(entry)` dans `onCallKeys`. `{ silence: 4, default: "1" }` fait le choix 1 et `entry.silent` est vrai. **Inviter à dire le nom** (0.54.0) : `{ sayLabels: true }` lit « Dites « le bilan », ou faites le 2. » (éteint par défaut ; touches et numéros toujours acceptés ; phrase à vous : `new MenuPhrases({ sayOption: "Dis « {label} », ou tape {key}." })`). Déclarez dans `words` ce que la personne dira : `{ words: ["à l'oreille"] }`, `{ words: ["les deux ensemble"] }` ; jamais le même mot pour deux choix. Un menu enregistré (`audio`) se réenregistre avec la nouvelle phrase.

#### Le clavier pendant un appel

La personne qui appelle peut taper sur les touches du téléphone au lieu de parler : un choix de menu,
un numéro de commande. `bot.onCallKeys` les reçoit, et rend ce que dit la voix, comme `onCallSpeech`.

```js
import { Bot, KeysEnd, Say } from "technas/bot";

bot.onCallKeys((turn, ctx) => {
  // Le menu que lit la voix : pour une commande, le 1 ; ou votre numéro de commande, puis dièse.
  if (turn.keys === "1") return new Say("Votre numéro de commande, puis dièse.");
  if (turn.end === KeysEnd.TERMINATOR && turn.digits) return new Say(`La commande ${turn.digits} part demain.`);
  return new Say("Pour une commande, le 1 ; ou votre numéro de commande, puis dièse.");
});
```

| `turn` | Ce qu'il contient |
|---|---|
| `.keys` | Les touches, dans l'ordre, parmi `0-9`, `*` et `#` : `"1234"`. Le `#` qui les termine n'y est pas ; un `#` seul donne `""` |
| `.end` | Comment elles ont fini : `KeysEnd.TERMINATOR` (la personne a fini par `#`), `KeysEnd.TIMEOUT` (3 secondes sans touche) ou `KeysEnd.MAX` (32 touches) |
| `.digits` | Les chiffres seuls, sans `*` ni `#` |
| `.turn`, `.elapsed` | Le même compteur que les tours de parole, et les secondes depuis le début de l'appel |

- Le clavier n'est demandé que si le bot a `onCallKeys`. Sans lui rien ne change : une touche est ignorée.
- **Les documents** (0.38.0, `technas/db`) sont `ctx.db` : une base par bot, tenue par Technas, pour une liste qui grandit (historique de séances, réponses). `import { Where, Desc, Gte, Set, Push } from "technas/db"` ; `await ctx.db.collection("seances").insert({…}, { ttlDays: 7 })`, `.find(new Where({ eleve: message.sender }), { sort: new Desc("created_at"), limit: 20 })`, `.first(…)`, `.get(id)`, `.count(…)`, `.update(new Where({ id: doc.id }), new Set({…}), new Inc({…}), new Push({…}), new Unset("champ"))`, `.delete(new Where({…}))`, `.drop()`, `await ctx.db.forgetPerson()` (tout ce que la personne du tour a laissé). Des objets, jamais d'objet d'opérateurs (`{ $gt: 1 }` est refusé) ; chaque appel s'attend avec `await`. Un `Document` se lit avec `doc.id`, `doc.get("note")`, `doc.data`, `doc.to(Seance)`. 32 Ko par document (`id` réservé), 20 collections, 10 000 documents par collection, 100 résultats, quota du compte ; `QueryError` (avant tout appel), `DocumentTooLarge`, `LimitReached`, `QuotaExceeded`, `DatabaseUnavailable`, `DatabaseNotAvailable` (bot déployé avant 0.38.0 : le redéployer). Le bot ne voit jamais la base. `Set` masque celui de JavaScript dans le fichier qui l'importe : `import { Set as SetFields } from "technas/db"` au besoin. Essai : `bot.testDb` (en mémoire, mêmes règles, partagée par tous les `bot.test…` ; `bot.testDb.clear()`, `bot.testDb.now`).
- **Trois autres genres de base**, un seul jeton par tour : `ctx.db.document` (les documents ci-dessus ; `ctx.db.collection` reste), `ctx.db.cache` (`Cache` : clé → valeur rapide, tout expire ; `get(cle, defaut)`, `set(cle, valeur, { ttl: 60, onlyIfAbsent: true })`, `delete`, `incr(cle, 1, { ttl: 60 })` pour un compteur par minute, `lock`/`unlock` pour un verrou court, `ttl` ; `ttl` en secondes ; 64 Ko par valeur, 10 000 clés vivantes, 1 jour par défaut et 30 au plus) et `ctx.db.sql` (`Sql` : PostgreSQL du bot, ouvert compte par compte ; `await ctx.db.sql.execute("create table if not exists commandes (client text, total int)")`, `await ctx.db.sql.execute("insert into commandes values (:client, :total)", { client, total: 12 })`, `await ctx.db.sql.query("select client, sum(total) as t from commandes group by client", null, { limit: 10 })` rend des `Rows` (un tableau d'objets, `.columns`, `.truncated`, `.first()`, `.scalar()`), `await ctx.db.sql.transaction((tx) => { tx.execute(…); tx.execute(…); })` (`Transaction` : tout ou rien, 50 instructions, rend les `Rows` de chacune), `await ctx.db.sql.tables()`). Les valeurs vont en paramètres `:nom`, jamais collées dans le texte ; une instruction par appel ; permis : SELECT, WITH, INSERT, UPDATE, DELETE, CREATE/ALTER/DROP TABLE, INDEX, VIEW ; 2 s et 1 000 lignes au plus, 50 tables, place et requêtes du jour comptées sur le compte (Console). Erreurs : `QueryError` (texte refusé, `conflict` pour une contrainte), `LimitReached` (quota, `rate_limited`), `DatabaseUnavailable` (délai), `DatabaseNotAvailable` (pas ouvert). Essai : `bot.testDb.sql` tourne sur le SQLite de Node en mémoire, donc Node 22.13 ou plus (avant : `DatabaseNotAvailable`, qui le dit ; `await MemoryDatabase.sqlAvailable()`) ; la syntaxe propre à PostgreSQL (`= any(:liste)`, `::int`, `serial`) s'essaie chez Technas.
- **La conversation** (0.63.0) est `ctx.history` (`History`, `import { Entry, Author } from "technas/db"`) : ce que la personne et le bot se sont dit, pour CETTE personne et CE bot (un autre bot ne le lit pas, le bot ne lit pas celle d'une autre personne). `await ctx.history.add(Entry.user(message.text), Entry.assistant(texte))` en UN appel, `await ctx.history.read({ limit: 20 })` rend des `Entry` (`.author` : `Author.USER` ou `Author.ASSISTANT`, `.text`, `.at`), la plus ancienne d'abord, `await ctx.history.last(Author.ASSISTANT)`, `await ctx.history.isEmpty()` (personne jamais vue), `.replace([...])`, `.clear()`. Des objets, jamais d'objet nu `{ role, text }`. Fenêtre glissante : 50 entrées gardées (`keep`, 200 au plus), 7 jours après la dernière écriture (`ttl` en secondes, 30 jours au plus) ; 16 000 signes par entrée, 50 entrées par appel, refusé au-delà (`DocumentTooLarge`, `QueryError`), jamais coupé. Un tour sans personne (`bot.onSchedule`) : `NoConversation`. Ne pas y ranger ce qui doit durer (`ctx.profile`, `ctx.db`). Essai : `bot.testDb.historyOf("22890000000")`. Avec lui, le cache gagne un verrou à propriétaire (`const lock = await ctx.db.cache.acquire("rapport", { ttl: 15 })` ; `lock.acquired`, `await lock.release()`, `lock.keep()` ; `await ctx.db.cache.withLock("rapport", travail, { busy })` ; `lock`/`unlock` par le nom restent), un compteur dont la durée repart (`incr(cle, 1, { ttl: 60, renew: true })`) et un préfixe (`ctx.db.cache.scoped(prefixe)`).
- **`ctx.db.graph`** (`Graph`) : un graphe par bot, dans la même base PostgreSQL et sous le rôle du bot, ouvert avec `ctx.db.sql`. `await g.mergeNode("Eleve", id, { niveau: "B1" })`, `await g.mergeEdge(["Eleve", a], "CONNAIT", ["Eleve", b], null, { inc: { fois: 1 } })` (nœuds créés au besoin), `await g.neighbors(["Eleve", a], "CONNAIT", { depth: 2, direction: Direction.OUT | "in" | "both", label })` rend des `Node` (`.label`, `.key`, `.props`, `.depth`, `n.get("niveau")`), `await g.shortestPath(a, b, null, { maxHops: 6 })` rend un `Path` (tableau de `Node`, `.edges`) ou `null`, `nodes("Eleve", { niveau: "B1" })`, `node`, `deleteNode` (ses liens avec), `deleteEdge`, `count()`. Pas de langage de requête : profondeur 6, 1 000 nœuds rendus, 100 000 nœuds et 500 000 liens par bot. Essai : `bot.testDb.graph` en mémoire.
- **Un fichier que le bot fabrique** (0.43.0, `technas/files`) se garde par `ctx.media.put` : un bot n'envoie un fichier que par une adresse https, et un audio synthétisé n'est que des octets. `import { FileType } from "technas/files"` ; `const lien = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 })` puis `Reply.audio(lien)` (le lien EST l'adresse, `lien.url` en chaîne simple ; il porte `.creditsCharged`, `.expiresAt`, `.size`, `.contentType`). Borné : 5 Mo, `FileType.MP3`, `OGG`, `PNG` ou `JPEG` (vérifié sur le contenu), 1 à 7 jours (3 par défaut), un quota de fichiers par bot et par jour. Payé en crédits d'IA du compte. `FileTooLarge`, `UnsupportedFileType`, `FileQuotaExceeded`, `NoCreditsForFile` (rien n'est gardé), `FilesUnavailable`, `FilesNotAvailable` (bot déployé avant 0.43.0 : le redéployer). Ne jamais écrire le lien dans un journal : il ouvre le fichier sans clé. Essai : `bot.testFiles.stored`, `bot.testFiles.dataOf(lien)`.
- **Fiche du bot** (0.33.0, `technas/listing`) : ce qu'un magasin de bots montre du vôtre, déclaré en objets, jamais en JSON. `import { Listing, Texts, Price, PriceUnit, Category, Publisher } from "technas/listing"`, puis `bot.listing(new Listing({ slug: "mon-bot", name: "Mon bot", icon: "https://example.com/icone.png", tagline: new Texts({ fr, en, pt, es, de, it }), description: new Texts({ fr, en, pt, es, de, it }), category: Category.EDUCATION, prices: [new Price(500, "XOF", { per: PriceUnit.MONTH, countries: [Country.TG] })], countries: [Country.TG, Country.BJ], publisher: new Publisher("Ma société", { website: "https://example.com", email: "bonjour@example.com" }) }))`. `slug` : le nom public du bot dans son adresse (3 à 32 signes : une minuscule, puis minuscules, chiffres ou tirets simples), unique chez Technas, au premier qui le prend. `name` : 2 à 30 signes. `icon` et `screenshots` (8 au plus) : des adresses https d'images png, jpg ou webp, sans `?`. `tagline` (10 à 80 signes, une ligne) et `description` (40 à 1 500) sont des `Texts` : les SIX langues (fr, en, pt, es, de, it), toutes obligatoires ; `Texts.same("Pack")` écrit le même mot partout. `category` : une constante de `Category` (`EDUCATION`, `SHOPPING`, `BEAUTY`, `REAL_ESTATE`, `HEALTH`, `FINANCE`, `PUBLIC_SERVICES`, `TRANSPORT`, `FOOD`, `ENTERTAINMENT`, `PRODUCTIVITY`, `JOBS`, `OTHER`). `prices` : 12 `new Price(montant, devise, { per: PriceUnit.… })` au plus (`ONCE`, `MESSAGE`, `MINUTE`, `SESSION`, `DAY`, `WEEK`, `MONTH`, `YEAR` ; `countries` et `label: new Texts(…)` facultatifs) ; aucun prix : le bot est gratuit (`listing.free`). `countries` : où le bot est proposé ; absent : partout. Une erreur lève `ListingError` dès la construction, avec `error.field` (la clé de `technas.json` en cause : `identifiant`, `editeur.site`…) et une phrase qui dit quoi écrire. `technas deploy` envoie la fiche (clé `fiche` du manifeste) ; `technas list` montre sous chaque bot sa fiche, son lien `wa.me`, sa page quand Technas la montre, et le QR code du lien (`--json` : `listing.qr`, que `qrText(rows)` de `technas/functions` dessine). Sans redéployer : `t.functions.listing.get(name)` rend `{ listing, status, source, updatedAt, link, qr, page }`, `t.functions.listing.put(name, listing)` l'écrit, `t.functions.listing.remove(name)` la retire et libère son `slug` ; la Console l'édite aussi. Un déploiement ne remplace la fiche gardée par Technas que si celle du code a changé depuis le déploiement d'avant : une retouche faite dans la Console tient. 🔴 Une fiche naît en brouillon (`ListingStatus.DRAFT`) et rien dans le SDK ne la publie : le statut ne se déclare jamais (`ListingStatus.PREVIEW` : Technas montre sa page par son lien, hors de tout catalogue). Le magasin n'est pas encore ouvert au public. `listing.mjs` ne part dans l'archive que si le bot importe `technas/listing`. En français : `bot.fiche(new Fiche({…}))`, `Textes`, `Prix`, `Unite`, `Categorie`, `Editeur`. Mêmes règles que le paquet Python (0.47.0).
- **Crédits** (0.43.0, `technas/credits`) : vendre et dépenser des crédits en quelques lignes, sans rien recoder. `import { Credits, Free, Pack } from "technas/credits"` ; `bot.credits(new Credits({ prices: { lecon: 5, examen: 60 }, packs: [new Pack(100, { cfa: 500, eur: 0.99 })], free: [Free.daily("lecon")], messages: { examen: 84 } }))`, puis dans un gestionnaire `const charge = ctx.credits.charge("examen")` AVANT l'activité : une gratuité s'il en reste, sinon le prix pris tout de suite ; solde trop bas : `charge.ok` est faux, rien n'est pris, `charge.reply` est la réponse à envoyer. `charge.refund()` rend une seule fois. Prix changés sans redéployer (réglage `credits_prix` : `"lecon=5 examen=60"`, ou le vôtre : `new Credits({ priceSetting: "prix" })`) ; avec `messages` (les bulles qu'envoie l'activité), le prix est relevé dans le pays de la personne pour couvrir ses messages ; `pays=non` coupe ce plancher, 0 reste gratuit. Paquets : F CFA dans la zone CFA, euros ailleurs ; `ctx.credits.packsReply()`, `ctx.credits.packOf(message.choice)`, `await ctx.credits.checkout(paquet, { pay: ctx.technas.pay, customer })` (lien Technas Pay, le seul appel à attendre), `ctx.credits.settle(référence, statut, montant, devise)` crédite UNE fois au montant demandé. `grant(crédits, raison, référence)` : une fois par référence. Validité : 365 jours après le dernier achat (`validityDays`). Essai gratuit : `Free.first("message", 20)` offre les 20 premières utilisations à chaque personne, pour de bon ; `Free.daily("lecon", { uses: 3 })`, `Free.monthly(…, { uses })` ; `ctx.credits.freeLeft("message")` rend ce qu'il reste. Le solde vit dans le profil (clé `_cr`), dans la même forme que le SDK Python. Deux tours de la même personne au même moment : le dernier fini l'emporte. **Un seul solde pour les messageries reliées** (0.74.0) : avec `bot.linkAccounts()`, une personne qui a relié WhatsApp, Telegram… retrouve UN solde sur toutes, sans rien changer à votre code. Pendant 24 heures après la liaison (le temps du bouton « Ce n'est pas moi » de Technas), chaque messagerie garde son solde ; ensuite elle le verse au compte (`ctx.db`, collection `credits_accounts`, un document par compte, mises à jour atomiques) et toutes lisent et dépensent les mêmes crédits. Une messagerie qui quitte le compte repart de zéro : ce qu'elle a versé reste au compte. Base muette : rien n'est perdu, l'écart attend dans le profil. Gratuités, journal et liens de paiement restent ceux de chaque messagerie. Lire : `ctx.credits.shared`, `ctx.credits.sharedFrom` ; `balanceText()` le dit à la personne. Dans `bot.onAccountChange`, `ctx.credits.accountChanged(change)` fait partir les 24 heures de l'entrée dans le compte (facultatif). `new Credits({ shared: false })` garde un solde par messagerie. Les méthodes de `ctx.credits` restent synchrones : le bot attend `ctx.credits.sync()` avant chaque gestionnaire et `ctx.credits.flush()` après (à appeler vous-même seulement pour un `CreditsView` construit hors d'un bot). Un bot qui tient son propre solde utilise la même brique : `new AccountBalance("ma_collection")` (`follow`, `gather`, `settle`, voir `credits.mjs`).
- **Bulles jointes** (0.29.0) : Meta facture chaque bulle envoyée. Tous les textes d'une réponse partent déjà en UNE bulle ; avec `Bubbles.JOINED`, ils vont DANS la bulle des boutons ou du lien qui suit : `Reply.text("Bravo !").choices("Question 2 ?", { a: "A", b: "B" })` fait une bulle au lieu de deux. Pour le bot (`new Bot(nom, { bubbles: Bubbles.JOINED })`), pour un tour (`ctx.bubbles = ctx.settings.get("bulles")`, sans redéployer) ou pour une réponse (`reply.withBubbles(Bubbles.SEPARATE)`) : la réponse l'emporte sur le tour, le tour sur le bot. Une image, une vidéo ou un document sans légende prend les textes en légende. Au-delà de 1 000 signes, ou devant un audio, une carte ou un fichier déjà légendé, Technas envoie des bulles séparées et son journal le dit. `result.bubblesSent` compte les bulles d'un essai.
- **Une bulle par texte** (0.68.0) : `Bubbles.PER_TEXT` envoie chaque texte d'une réponse dans SA bulle, dans l'ordre écrit, puis les liens, fichiers et choix : `Reply.text("Bravo !").text("Question 2 ?").withBubbles(Bubbles.PER_TEXT)` fait deux bulles au lieu d'une. Chaque bulle est facturée par Meta et comptée dans l'enveloppe du compte : sans le demander, rien ne change (tous les textes en un message). Mêmes trois endroits que `Bubbles.JOINED` (bot, tour, réponse), même priorité. Un passage à l'équipe (`Reply.handoff`) reste une bulle. `result.bubblesSent` le compte.
- **Une partie de l'appel en direct** (0.28.0) : `new Say("C'est parti.").live("Tu converses en anglais, niveau B1…", { tools: ["sujets"] })`, rendu par `onCallSpeech` ou `onCallKeys`, confie la suite à la voix : elle répond seule (une demi-seconde environ), `onCallSpeech` n'est plus appelé. Les touches arrivent toujours à `onCallKeys` : `new Say("Merci.").endLive()` y reprend la main. `{ maxSeconds: 120, goodbye: "Ton temps est fini." }` (0.57.0) : au bout de ce temps, compté du début du direct (15 à 3600), la voix dit la phrase et raccroche seule, sans rappeler votre code ; un autre `.live(...)` ou `.endLive()` annule le compte. À mettre dès que la durée vous coûte. Si le compte ne peut pas payer la voix, la demande est ignorée et `onCallSpeech` est rappelé comme avant. Pas dans `onCallStart`.
- **Carte à partager** (0.44.0, ouverte compte par compte) : `Reply.card(CardModel.KENTE_VERTICAL, { family: CardFamily.LEVEL, name, big: "B2", language: "Anglais", detail?, figures?: [["Écoute", "78 %"]], on?, caption?, verifiable?, uiLanguage?, run? })`. Technas dessine l'image APRÈS la réponse du code, hors de son délai, et l'envoie. `cardModels()` : 52 modèles (un style de `CARD_STYLES`, dont les 8 derniers, `CARD_PREMIUM_STYLES`, puis `-vertical` 1080×1920 ou `-carre` 1080×1080). Familles `niveau`, `serie`, `progression`, `examen`, `theme`, `resultat` ; `resultat` seule prend `overline` (30 signes, sinon « RÉSULTAT »), `footer` (`null` : « niveau estimé » ; `""` : la date seule ; sinon 40 signes) et `note` (60 signes). Jamais « certifié », « diplôme » ni « TOEIC » : `ReplyError`. Compte comme un fichier (3 par réponse) ; lecture : `reply.cards`. Ni dans un `Say`, ni après un appel. `new Card(modele, champs)` la construit à part.
- **Page publique d'une carte** (0.44.0, ouverte compte par compte) : `ctx.preuves` vaut `null` là où Technas ne l'offre pas, donc `if (ctx.preuves)`. Avec l'accord EXPLICITE de la personne, demandé juste avant : `const url = ctx.preuves.publier(carte, { consentement: true })`, sans `await` (un `Card` de famille `niveau` ou `resultat` ; `consentement` vaut exactement `true`, sinon `ProofError` et rien n'est publié ; 2 par réponse). La page montre la carte, le PRÉNOM seul, jamais la légende ; non indexée ; durée limitée, décidée par Technas. `ctx.preuves.retirer(jetonOuAdresse)` : `true` retirée (ou déjà), `false` inconnue ou à une autre personne ; `ctx.preuves.mine` : ses jetons. Essai : `bot.testMessage("oui", { proofs: true })` (ou ses jetons), puis `tour.wire.preuves`.
- **Les sons et les touches de l'appel** (0.44.0) : `bot.keypad(new Keypad({ maxKeys: 1 }))` : la saisie arrive à `onCallKeys` dès cette touche, sans attendre 3 secondes ni `#` (1 à 32, 32 sans cet appel). `new Keypad({ maxKeys: 1, sound: KeySound.SOFT })` choisit le son joué dès qu'une touche est prise : `KeySound.CLICK` (par défaut), `SOFT`, `RISING`, `NONE` (aucun). En français : `bot.clavier(new Clavier({ touchesMax: 1, son: KeySound.SOFT }))`. `new Say("Bonjour, vous êtes bien à la boutique.").withoutSounds()`, rendu par `onCallStart` seulement : ni jingle au décroché ni musique d'attente dans cet appel, il commence environ 1,5 seconde plus tôt ; un tour lent est alors silencieux.
- **Se taire, et l'appel sans modèle de voix** (0.44.0) : `Say.silence()`, rendu par `onCallSpeech` ou `onCallKeys`, ne dit rien et laisse la personne continuer (des messages écrits peuvent suivre ; ni fichier joué, ni fin, ni `.live`). `new Say("Bonjour, examen blanc.").withoutVoiceLine()`, rendu par `onCallStart` seulement : tout l'appel SANS modèle de voix, phrases lues mot pour mot par synthèse, parole reçue par transcription ; `Say.silence({ wait: 600 }).text("Écris ta réponse ici.")` y attend jusqu'à 600 secondes (900 au plus) une réponse écrite.
- **Ce que la voix a dépensé** (0.44.0) : `turn.usage` (`onCallSpeech`, `onCallKeys`) et `call.usage` (`onCallEnd`), un `CallUsage` ou `null` : `.tokens` par genre, `.total`, `.model`, depuis le début de l'appel ; la différence entre deux tours est le coût de la partie entre les deux.
- **Personas** (0.46.0) : `bot.personas(new Persona("camille", "Camille", { tone: "Chaleureuse et patiente.", voice: Voice.CEDAR, pace: 0.8, warmth: Warmth.WARM }), new Persona("max", "Max", { tone: "Direct." }), { default: "camille" })` (`import { Persona, Voice, Warmth } from "technas/bot"` ; 1 à 8, id de 1 à 32 minuscules, chiffres ou `_`, nom de 20 signes, ton de 600, débit de 0,5 à 1,5). Technas applique seul la persona de chaque personne : ton ajouté aux consignes, voix, débit et chaleur de l'appel, fixés au décroché. Proposer : `return bot.personaQuestion("Qui doit te parler ?")`, puis `ctx.choosePersona(message.choice)` garde le choix (profil, clé `_persona`) ; en appel, `return bot.personaMenu("Qui doit te parler ?").say()` (un `Menu`, une touche par persona ; `{ language: Language.EN }` pour ses phrases en anglais), puis `bot.personaForKey(entry.keys)`. Lire : `ctx.persona` (l'id), `bot.personaOf(ctx)` (la `Persona`). `ctx.persona = null` oublie le choix. `manner: "Glacial et courtois."` écrit la manière de parler (300 signes) à la place de `warmth` ; `{ live: true }` : un choix fait PENDANT un appel change la manière de parler tout de suite. `Voice.FLORE`, `NINA`, `OSCAR` n'existent qu'en synthèse.
- **Lire au décroché** (0.46.0) : `bot.preload(new Preload("memoire", { by: "eleve" }))` (1 à 3) : Technas lit les documents de l'appelant (5 au plus, 8 Ko par collection) et les donne à `onCallSpeech` et `onCallKeys` : `ctx.preloaded("memoire")` rend la liste de `Document`, ou `null` (pas encore lue, trop grosse, base muette, hors appel) : lire alors `ctx.db` comme avant.
- Avec `calls: Calls.CODE` (ou rien), il va avec `onCallSpeech`. Avec `calls: Calls.AI`, il va seul : notre IA
  répond aux paroles, votre code aux touches, et notre IA dit votre phrase.
- Une touche peut être un code ou un numéro de carte : n'écrivez jamais `turn.keys` dans le journal. Technas ne les écrit jamais dans le sien.
- Quand `onCallKeys` tombe ou répond trop tard, la voix dit le `fallback`, comme pour `onCallSpeech`.
- `technas run . --call-keys 1234 [--keys-end timeout]`, la même chose avec `technas invoke`, `/keys 1234` dans `technas chat`,
  et `bot.testCallKeys("1234", { end: KeysEnd.TERMINATOR })` dans vos essais. L'essai montre `Caller › [keys] 1234 #`.

#### Deux façons de répondre au téléphone : votre code, ou notre IA avec vos outils

| | `calls: Calls.CODE` (ou rien) | `calls: Calls.AI` |
|---|---|---|
| Qui répond à chaque tour | Votre code : `bot.onCallSpeech` rend la phrase que dit la voix | Notre IA : elle mène l'appel et appelle les outils du bot |
| Ce que vous écrivez | `onCallSpeech`, et `onCallStart`, `onCallEnd` si vous voulez | `bot.tool(…)` et `bot.instructions("…")` ; pas de `onCallSpeech` |
| À choisir quand | Chaque phrase doit être la vôtre : un script, un menu, un parcours fixe | La personne demande librement et la réponse est dans vos outils : une commande, un prix, un créneau |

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

- Les outils sont déclarés une seule fois, pour l'écrit et pour la voix : le même `bot.tool`, appelé avec les mêmes arguments vérifiés.
- La même garde joue : `bot.onToolCall` décide avant chaque appel d'outil. Pendant un appel, `call.text` est ce que la personne a dit.
- `bot.instructions` s'AJOUTENT aux consignes de Technas pour la voix, comme à l'écrit. Elles ne les remplacent jamais.
- Un lien rendu par un outil (`new ToolResult(…).link(…)`) part sur WhatsApp pendant l'appel.
- Notre IA passe d'elle-même la personne à votre équipe quand elle ne peut pas aider (voir les renvois à l'équipe).
- `bot.onCallStart` (votre accueil), `bot.onCallKeys` et `bot.onCallEnd` restent possibles. `bot.onCallSpeech` est refusé : personne ne l'appellerait.
- Un appel est décompté du solde IA de votre compte, comme l'écrit, dans le même plafond du jour. Quand l'IA est coupée,
  ou le solde vide, la voix dit le `fallback` du bot et raccroche, et votre équipe est prévenue comme pour une panne.
- Les limites : 8 outils au plus, les mêmes qu'à l'écrit (notre renvoi à votre équipe vient en plus), au moins un outil ou
  des consignes, 6 secondes par outil, 40 appels d'outil par appel, touches comprises (au-delà, notre IA répond avec ce qu'elle a).
- Sur votre machine : un outil se joue avec `technas run . --tool etat_commande --arg numero=42`, ou `bot.testTool(name, args)`
  dans vos essais. La voix elle-même n'est pas simulée. `technas check` dit qui répond : `calls   our AI answers the phone with your 1 tool and your instructions`.

Quand votre code est lent ou tombe, Technas décide, et l'appelant n'entend jamais le silence :

| Ce qui tombe | Ce qui se passe |
|---|---|
| `onCallStart` | La voix dit l'accueil de Technas (« Bonjour, je vous écoute. », ou en anglais selon le pays du numéro) |
| `onCallSpeech` ou `onCallKeys` | La voix dit le `fallback` du bot (le `repli`), et l'appel continue |
| `onCallSpeech` ou `onCallKeys`, deux fois de suite | La voix dit le `fallback` et raccroche ; `onCallEnd` reçoit la raison `"error"` |
| `onCallEnd` | Rien n'est envoyé : l'appel est déjà fini |

### Répondre tout de suite, revenir plus tard : `ctx.later`, `bot.onDue`

**L'utilisateur a un travail plus long qu'une réponse** (un bilan, une vérification chez un partenaire, un traitement chez lui) **→ faites ceci**, jamais une attente dans le code (une exécution a 30 secondes au plus). Si son serveur sait prévenir quand il a fini, préférez `ctx.callback` (section suivante).

```js
import { Bot, Reply } from "technas/bot";

const bot = new Bot("bilan", { fallback: "Un conseiller vous répond dans un instant." });

bot.onMessage((message, ctx) => {
  const job = startReport(message.sender);                   // votre serveur lance le travail et donne son identifiant
  ctx.later({ after: 30, data: { job } });                   // rappel dans 30 s, avec ces données
  return Reply.text("Je m'en occupe, je vous écris dès que c'est prêt.");
});

bot.onDue(async (due, ctx) => {
  const result = await readReport(due.data.job);             // due.data : ce que ctx.later a donné
  if (result === null) {                                     // pas prêt : regarder de nouveau plus tard
    ctx.later({ after: 30, data: due.data });
    return undefined;                                        // rien : rien n'est envoyé
  }
  if (!due.canReply) {                                       // rien ne peut partir maintenant
    ctx.state.report = result;                               // la mémoire est gardée : le donner au prochain message
    return undefined;
  }
  return Reply.text(`Votre bilan est prêt : ${result}`);
});

export const handle = bot.handle;
```

- Dans `bot.onMessage` (ou `bot.onMedia`, `bot.onChoice`, un tour d'appel `bot.onCallStart`, `bot.onCallSpeech`, `bot.onCallKeys`, `bot.onDue`, `bot.onCallback`) : `ctx.later({ after: 300, data: { job } })` (`after` en secondes entières, de 5 s à 24 h) ; `data` : objet, liste, texte ou objet d'une classe (écrit avec ses champs comme dans `ToolResult`), 4 096 octets de JSON au plus ; 3 appels par réponse. Une erreur lève à l'appel ; `ctx.later` sans `bot.onDue` lève aussi.
- `bot.onDue((due, ctx) => …)` reçoit un `Due` (`.data`, `.key`, `.attempt` de 1 à 100, `.retry` de 0 à 2, `.task`, `.canReply`, `.blocked` : `Blocked.WINDOW_CLOSED`, `Blocked.HANDED_OVER` ou `null`, `.replyWindow` et `.late` en secondes, `.origin`, la personne) et `ctx.state` ; il rend un `Reply` (ou une chaîne) comme `bot.onMessage`, ou rien pour ne rien envoyer, et peut rappeler `ctx.later`. Il faut aussi `bot.onMessage` (sinon `technas check` refuse).
- Clé et annulation : `ctx.later({ after, data, key: "bilan" })` (un texte de 1 à 64 signes parmi `A-Z a-z 0-9 _ . : -`) nomme le rappel ; un nouveau sous la même clé **remplace** celui qui attend pour cette personne ; `ctx.cancel("bilan")` l'annule, `ctx.cancel()` annule tout ce qui attend pour cette personne (rappels et retours, ce bot seulement, 20 clés par réponse au plus) ; l'essai le montre dans `turn.cancelled` et `turn.cancelledAll`.
- À dire tel quel : quand le code échoue au moment du rappel (erreur, délai, réponse refusée), Technas le **rejoue 2 fois au plus**, après 30 s puis 2 min (`due.retry` vaut 1 puis 2), seulement si rien n'est parti : jamais deux fois le même message ; après 3 pannes, le rappel est perdu. Le code doit pouvoir refaire son travail sans dommage. **Rien ne part** quand les 24 h de WhatsApp sont passées ou que l'équipe a la conversation (`due.canReply` vaut `false`), mais la mémoire `ctx.state` est gardée : y ranger le résultat et le donner au prochain message ; 3 rappels en attente par personne, 20 par compte (réglable par Technas pour votre compte) ; une chaîne (un rappel qui en demande un autre) vit 24 h et 100 rappels au plus depuis le message d'origine, avec un délai minimal qui grandit : 5 s jusqu'au 10e, 30 s jusqu'au 30e, 60 s ensuite (un délai plus court est repoussé). Pour abandonner, comptez le temps (gardez l'heure de départ dans `data`).
- Essais : `(await bot.testMessage("bilan")).later`, `await bot.testDue({ job: "a1" }, { attempt: 2, key: "bilan", retry: 1, canReply: false })` (rend `.reply`, `.sent`, `.state`, `.later`) ; `npx technas run <dossier> --due '{"job": "a1"}' [--attempt 2] [--key bilan]` (même option sur `technas invoke`) ; dans `technas chat`, le rappel se joue après son délai, `/due` le joue tout de suite. Le modèle de `technas init --more` montre un long travail, et son annulation quand la personne écrit « annuler ».

### Un serveur qui prévient quand il a fini : `ctx.callback`, `bot.onCallback`

**Le travail est fait par un serveur qui sait prévenir à la fin** (un document généré par un partenaire, une vérification longue) **→ faites ceci**. Son serveur ne sait pas prévenir : `ctx.later` (le bot va voir lui-même).

- Dans `bot.onMessage` (ou `bot.onMedia`, `bot.onChoice`, un tour d'appel, `bot.onDue`, `bot.onCallback`) : `const job = ctx.callback({ expires: 3600, data: { job: jobId } })` (`expires` en secondes entières, de 30 s à 24 h, 3600 s'il manque) rend un `Callback` (`.url`, `.expires`, `.data`, `.key`, `.signed`, `.secret`) ; `data` : 4 096 octets de JSON au plus ; `key` comme pour `ctx.later` (une nouvelle adresse sous la même clé remplace l'ancienne, qui rend alors 404) ; 2 appels par réponse. Une erreur lève à l'appel ; `ctx.callback` sans `bot.onCallback` lève aussi.
- Donnez `job.url` au serveur distant **dans le corps d'une requête, jamais dans une adresse**. Ce lien se garde comme un secret : qui le connaît peut déposer un résultat, une seule fois, jusqu'à son expiration, et seulement au code de ce bot. `console.log(job)`, `JSON.stringify(job)` et `ctx.log` l'écrivent `…/***`.
- Ce que le serveur distant envoie, une fois : `POST job.url` avec un corps JSON de 16 Ko au plus, sans autre en-tête. Réponses : `202` pris, `400` pas du JSON (l'adresse attend encore), `404` adresse inconnue, expirée, annulée ou déjà servie (ne pas réessayer), `413` corps trop lourd, `429` et `503` (réessayer après `Retry-After`), `401` signature absente ou fausse.
- Le serveur distant envoie son propre `User-Agent` (`my-server/1.0`) : Cloudflare répond `403` à `urllib` de Python quand il n'en a pas, et l'appel n'arrive jamais.
- Signature, en option : `ctx.callback({ …, signed: true })` donne aussi `job.secret` (masqué comme le lien) ; le serveur distant envoie alors `X-Technas-Signature: sha256=<hex du HMAC-SHA256 du corps brut, clé job.secret>`. `await callbackSignature(job.secret, corps)` la calcule (constante `CALLBACK_SIGNATURE_HEADER`).
- `bot.onCallback((result, ctx) => …)` reçoit un `CallbackResult` (`.body` : le JSON reçu ou `null`, `.data`, `.key`, `.expired`, `.received`, `.expires`, `.attempt`, `.retry`, `.canReply`, `.blocked`, `.replyWindow`, `.origin`, la personne) et `ctx.state` ; il répond comme `bot.onDue`, ou rien, et peut rappeler `ctx.later`, `ctx.callback` et `ctx.cancel`. Il faut aussi `bot.onMessage`.
- À dire tel quel : **un seul appel par adresse** ; personne n'a appelé avant l'expiration : `bot.onCallback` est appelé **une fois** avec `result.expired` ; le code qui échoue est rejoué comme un rappel (`result.retry`, le corps reçu est gardé) ; **rien ne part** quand les 24 heures de WhatsApp sont passées ou que l'équipe a la conversation, mais `ctx.state` est gardé ; 3 adresses en attente par personne, 20 par compte (réglable par Technas pour votre compte).
- Essais : `(await bot.testMessage("document")).callbacks`, `await bot.testCallback({ lien: "…" }, { data, key: "document", retry: 0, expired: false, canReply: true })` (rend `.reply`, `.sent`, `.state`, `.later`, `.callbacks`) ; `npx technas run <dossier> --callback '{"lien": "…"}' --data '{"job": "a1"}'` ou `--callback --expired` (même option sur `technas invoke`) ; dans `technas chat`, l'adresse est sur `example.com`, `/callback CORPS_JSON` joue l'appel et `/callback` seul l'expiration. Le modèle de `technas init --more` montre un document fait par un partenaire.

### Savoir ce qu'est devenu un message : `.track`, `bot.onStatus`

**Le bot doit savoir si un message est arrivé, a été lu ou a échoué** (un quiz qui mesure le temps de réflexion, une relance qui ne part que si le message n'est pas arrivé) **→ faites ceci**.

```js
import { Bot, Reply, StatusKind } from "technas/bot";

const bot = new Bot("quiz", { fallback: "Un souci, réessayez." });

bot.onMessage((message, ctx) => Reply.text("Question 1 : combien font 3 × 4 ?").track("q1"));

bot.onStatus([StatusKind.READ, StatusKind.FAILED], (status, ctx) => {   // ceux-là seulement : moins d'appels
  if (status.read) ctx.state.luA = status.at.getTime();
  else if (status.failed) ctx.log("q1 n'est pas arrivée :", status.errorCode);
});

export const handle = bot.handle;
```

- **`read` peut ne jamais venir** : une personne qui a coupé les confirmations de lecture envoie `delivered`, jamais `read`. Ne l'attendez jamais, n'en faites jamais une condition (pas de « si lu alors… » qui bloque la suite) : mesurez depuis `status.sentAt` quand il manque.
- `.track(key)` sur un `Reply` de `bot.onMessage`, `bot.onDue` ou `bot.onCallback` : Meta dit ce qu'est devenu le DERNIER message de cette réponse. `key` : 1 à 64 signes parmi `A-Z a-z 0-9 _ . : -`, une seule par réponse, gardée par le reste de la chaîne ; `reply.tracked` la relit. Sans `bot.onStatus`, `.track` lève quand la réponse part.
- `bot.onStatus(handler)` reçoit les quatre statuts ; `bot.onStatus([StatusKind.READ, StatusKind.FAILED], handler)` seulement ceux-là (le manifeste porte `statuts`). Il faut aussi `bot.onMessage` (sinon `technas check` refuse).
- Le gestionnaire reçoit un `Status` (`.kind` : `StatusKind.SENT`, `DELIVERED`, `READ`, `FAILED` ; `.key`, `.messageId`, `.at` et `.sentAt` en `Date`, `.errorCode` et `.errorTitle` sur `FAILED`, `.read`, `.failed`, la personne) et `ctx`. **Il ne répond rien** : il rend `undefined` ; seul `ctx.state` peut changer. Chaque statut vient une fois, dans l'ordre où Meta les envoie.
- `ctx.replyWindowUntil` (message, rappel, retour, statut) : jusqu'à quand un message libre peut encore partir vers cette personne, une `Date`, ou `null` une fois fermée. Hors d'un bot : `await technas.whatsapp.replyWindow("+22890123456")` rend `{ open, until, lines: [{ phoneNumberId, until }] }` ; le numéro part dans le corps, jamais dans l'adresse, et un numéro qui n'a jamais écrit à cette app répond « fermée », comme un numéro inconnu.
- Essai : `(await bot.testMessage("go")).reply.tracked`, puis `await bot.testStatus(StatusKind.READ, { key: "q1" })` rend `.state`, `.logs`, `.wire` ; un statut que `bot.onStatus` ne nomme pas est refusé, `errorCode` et `errorTitle` vont avec `StatusKind.FAILED` seulement. Au terminal : `technas run . --status read --key q1` (aussi `technas invoke`).

### Tous les jours à 8 h, chaque lundi : `bot.onSchedule`

**Le bot doit faire quelque chose à heure fixe, sans que personne n'écrive** (un relevé, le ménage de `ctx.db`, un message aux inscrits) **→ faites ceci**. Une suite à un message d'UNE personne : `ctx.later`.

```js
import { Bot, Reply, Schedule, TimeOfDay, Timezone, Weekday } from "technas/bot";

bot.onSchedule(Schedule.daily({ at: TimeOfDay.at(8), timezone: Timezone.AFRICA_LOME }), { name: "morning" }, async (run, ctx) => {
  for (const student of await ctx.db.collection("students").find()) {
    ctx.send(student.data.number, Reply.text("Le mot du jour : …"));
  }
});
```

- Plannings : `Schedule.daily({ at: TimeOfDay.at(8) })`, `Schedule.weekly(Weekday.MONDAY, { at: TimeOfDay.at(9) })`, `Schedule.monthly(1, { at: TimeOfDay.at(7) })` (1 à 28), `Schedule.hourly({ minute: 30 })`, `Schedule.cron("0 8 * * 1-5", { timezone })` (cinq champs, nombres seulement, 0 ou 7 = dimanche). L'heure est un `TimeOfDay.at(heure, minute)`, jamais une chaîne ni un nombre. Sans `timezone` : celui du bot (`new Bot(name, { timezone })`). `schedule.nextRuns({ count: 3 })` donne les prochaines heures (des `LocalTime`). `{ name }` nomme la tâche (le nom de la fonction quand elle en a un, 1 à 32 signes `a-z 0-9 _`) ; `bot.schedules` les liste. Un planning mal écrit lève `ScheduleError` dès sa construction.
- La fonction reçoit un `ScheduledRun` (`.name`, `.scheduled` : `LocalTime` dans le fuseau de la tâche, `.late` : `Duration`, `.retry`, `.id`, le même pour les essais d'une exécution) et ne rend rien. `ctx.db`, `ctx.settings`, `ctx.secret(...)` marchent ; `ctx.state`, `ctx.later` et `ctx.limits` non (personne derrière) : gardez ce qu'il faut dans `ctx.db`.
- 🔴 **Écrire depuis une tâche : seulement dans la fenêtre de 24 h.** `ctx.send(numero, Reply…)` (chiffres avec l'indicatif, un message par personne et par exécution, jamais `Reply.handoff`) ne part QUE vers une personne qui a écrit à ce compte il y a moins de 24 h, depuis le numéro où elle a écrit. Au-delà, WhatsApp exige un **modèle approuvé par Meta**, que les bots hébergés n'envoient pas encore : rien ne part, et `technas logs` les compte (sans leurs numéros). À dire tel quel à l'utilisateur.
- À dire tel quel : Technas joue chaque exécution **une seule fois**, quel que soit le nombre de ses serveurs ; une exécution en échec est **rejouée 2 fois** (30 s puis 2 min, `run.retry`), puis perdue ; une exécution manquée de plus d'une heure (Technas arrêté) n'est pas rattrapée. Chaque exécution s'écrit dans `technas logs` (`schedule.run` : l'heure prévue, le retard, les messages partis et ceux hors fenêtre). Une exécution est un appel du bot : comptée et facturée comme les autres.
- Limites : 5 tâches par bot, 15 minutes au moins entre deux exécutions d'une tâche (sinon `bot.onSchedule` lève), 50 personnes par exécution (`ctx.send` lève au-delà ; côté Technas, `Limit.SCHEDULED_SENDS_PER_RUN` : rien de plus ne part et le compte est prévenu).
- Essais : `await bot.testSchedule("morning")` (rend `.run`, `.sends`, `.logs`, `.wire` ; `{ at, retry, late }`) ; `npx technas run <dossier> --schedule morning` la joue ici (`--schedule` seul : la seule tâche du bot) ; en production, `technas invoke <bot> --schedule morning` joue la tâche tout de suite sans déplacer la prochaine.

### Garder la personne en ligne pendant un appel : `ctx.later` dans un tour d'appel

**L'utilisateur veut répondre au téléphone après un traitement de quelques secondes** (lire une commande saisie au clavier, vérifier chez un partenaire) **→ faites ceci**.

- Dans `bot.onCallStart`, `bot.onCallSpeech` ou `bot.onCallKeys` : `ctx.later({ after: 5, data: { commande: turn.digits } })` (ou `ctx.callback(…)`), et rendre `new Say("Je regarde votre commande, restez en ligne.")`. La voix ne dit rien d'autre d'elle-même : **le bot doit dire lui-même « restez en ligne »**.
- À l'échéance, **appel encore ouvert** : `due.onCall` vaut `true` (`due.channel === Channel.CALL`, `due.callId`). La voix DIT les textes de ce que rend `bot.onDue` (600 signes au plus, une phrase) ; les liens, fichiers et choix partent **par message** si les 24 heures de WhatsApp sont ouvertes. `Reply.handoff(…)` à la fin finit l'appel et prévient l'équipe ; un `Say` marche aussi (`.hangup()`, `.handoff()`, `.text(…)`, `.link(…)`, fichiers).
- **Appel fini, ou voix injoignable** : la même réponse part par écrit si les 24 heures sont ouvertes (l'appel ne les ouvre pas : seul un message de la personne), sinon rien ne part et `ctx.state` est gardé. `due.onCall` vaut alors `false`, et un `Say` est refusé : rendez une `Reply`. Le code est appelé **une seule fois** (sauf panne : il est alors rejoué). La même `Reply.text("…").link(…)` convient aux deux cas.
- `bot.onCallback` suit la même règle (`result.onCall`).
- Essais : `(await bot.testCallKeys("42")).later`, `await bot.testDue({ commande: "42" }, { channel: Channel.CALL })` (rend `.say` : ce que dit la voix, `.reply` : ce qui part par message) ; `npx technas run <dossier> --due '{"commande": "42"}' --channel call` (sur la machine seulement : un essai chez Technas part toujours par écrit). Le modèle de `technas init --more` le montre au clavier.

### Points de reprise sur notre IA

Dans une étape qui utilise `aiWithFunctions(bot)`, l'IA de Technas répond. Votre bot peut reprendre
la main à quatre moments, et ajouter ses consignes. Le bot qui reprend est le premier de la liste qui
déclare un de ces gestionnaires ; il n'a besoin d'aucun outil à lui.

```js
import { Bot, Reply } from "technas/bot";

const Tool = Object.freeze({ Refund: "rembourser" });      // un nom à vous prend une constante : l'éditeur la complète, une faute est refusée
const bot = new Bot("boutique", { fallback: "Un instant, je vous passe quelqu'un." });

bot.instructions("Vouvoie toujours. Ne parle jamais de la concurrence.");

bot.beforeReply((message, ctx) => {                        // rien rendu : l'IA répond
  if (message.text.trim().toLowerCase() === "horaires") return Reply.text("Ouvert de 8 h à 18 h.");
});

bot.onToolCall((call, ctx) => {
  if (call.tool === Tool.Refund && call.arguments.montant > 100) {
    return call.deny("Un remboursement de plus de 100 est fait par une personne.");
  }
  return call.allow();                                     // ou call.replace({ montant: 50 })
});

bot.afterReply((reply, ctx) => `${reply.text}\n\nBoutique Awa`);      // rien rendu : inchangée

bot.onUnknown((message, ctx) => Reply.text("Je note votre question.").handoff("Un conseiller vous écrit."));

export const handle = bot.handle;
```

| Objet | Ce qu'il donne |
|---|---|
| `bot.instructions("…")` | Vos consignes pour l'IA, **ajoutées** après les règles de Technas, jamais à leur place. Une fois par bot, 1 à 2 000 signes |
| `bot.beforeReply((message, ctx) => …)` | Avant que l'IA réponde. Rendez un `Reply` ou une chaîne : le bot répond, l'IA n'est pas appelée, aucun crédit IA n'est dépensé. Ne rendez rien : l'IA répond |
| `bot.onToolCall((call, ctx) => …)` | L'IA va appeler un outil, le vôtre ou celui d'un connecteur de Technas. `call` : `.tool`, `.arguments` (en lecture), `.text` (la question), `.sender`. Rendez `call.allow()`, `call.deny("…")` (l'IA lit la raison, 300 signes au plus) ou `call.replace({ … })` (vos arguments se posent par-dessus ceux de l'IA : ils remplacent ceux du même nom, les autres restent). Ne rendez rien : permis |
| `bot.afterReply((reply, ctx) => …)` | L'IA a écrit sa réponse. `reply` : `.text`, `.question`, `.tools`, `.sender`. Rendez un `Reply` ou une chaîne à envoyer à sa place ; rien la laisse telle quelle |
| `bot.onUnknown((message, ctx) => …)` | L'IA ne répond pas. `message.reason` : `"unknown"`, `"unavailable"`, `"no_credits"` ou `"off"`. Rendez un `Reply` ou une chaîne : le bot prend la suite. Ne rendez rien : le renvoi de Technas à votre équipe part |
| `await bot.testBeforeReply("…")`, `await bot.testAfterReply("…", { question, tools })`, `await bot.testUnknown("…", { reason })` | Jouer une reprise dans vos propres essais : `{ reply, passed, state }`. `passed` est vrai quand le gestionnaire n'a rien rendu |
| `await bot.testToolCall("rembourser", { montant: 150 })` | `{ decision, reason, arguments, passed, state }`, avec `decision` parmi `"allow"`, `"deny"`, `"replace"` |

```bash
npx technas run . --before-reply "horaires"
npx technas run . --tool-call rembourser --arg montant=150
npx technas run . --after-reply "Votre commande part demain." --message "Où est ma commande ?"
npx technas run . --unknown "Vous livrez sur Mars ?"
```

Chaque reprise se lit comme elle se passe : `AI › outil(arguments)` puis `✓ allowed`, `✗ denied · raison`
ou `! replaced · arguments` ; pour les trois autres, ce que le bot envoie (`Bot ›`), ou ce que fait Technas
quand votre code ne rend rien : `left to the Technas AI`, `sent as it is`, `the Technas handover is sent`.

```text
$ npx technas run . --tool-call rembourser --arg montant=150
AI › rembourser(montant=150)
✗ denied · Un remboursement de plus de 100 est fait par une personne.
ok · local · 6 ms
```

À savoir avant de bâtir dessus :

- `bot.instructions` ajoute. Les règles de Technas passent d'abord, ne sont pas montrées et ne se
  remplacent pas. Vos consignes sont gardées secrètes comme les nôtres : une réponse qui les répète est retenue.
- La réponse d'une reprise prend des textes, des liens et un passage à un humain (5 actions au plus).
  Pas de choix dans cette version.
- Chaque reprise est un appel de votre bot : elle compte dans les plafonds d'appels du compte. Aucune
  reprise ne dépense de crédit IA par elle-même. Le `timeout` du bot est de 6 secondes au plus.
- `ctx.state`, `ctx.secret`, `ctx.now()` et `ctx.technas` marchent dans chacun de ces gestionnaires.

Quand votre code est lent ou tombe :

| Ce qui tombe | Ce qui se passe |
|---|---|
| `beforeReply` | L'IA répond |
| `afterReply` | La réponse de l'IA part telle quelle |
| `onUnknown` | Le renvoi de Technas part |
| `onToolCall` | L'outil n'est **pas** appelé, et l'IA apprend que le service ne répond pas. Une garde qui tombe ne laisse rien passer |

### Fichiers, citation, position et canal

Depuis la 0.8.0, le bot lit les fichiers que les personnes envoient (une photo, une note vocale, une
vidéo, un document, un autocollant), envoie des fichiers, répond à un message précis et lit la
position qu'une personne partage.

```js
import { Bot, MediaKind, Reply } from "technas/bot";

const bot = new Bot("accueil", { fallback: "Un instant, je vous passe quelqu'un." });

bot.onMedia(async (message, ctx) => {                     // une photo, une note vocale, une vidéo, un document, un autocollant
  const media = message.media;                            // .kind, .mime, .size, .name, .expiresAt
  const data = await media.download();                    // ses octets (un Uint8Array), tant que le lien vit
  ctx.log("file", media.kind, media.mime, data.length);
  return Reply.text("Bien reçu.").quote(message);         // affichée comme la réponse à ce message-là
});

bot.onMessage((message, ctx) => {
  if (message.mediaRefused) return "Je n'ai pas pu lire ce fichier.";    // trop lourd, ou illisible
  if (message.location) return `Noté : ${message.location.latitude}, ${message.location.longitude}.`;
  if (message.replyTo) ctx.log("answers", message.replyTo.id);
  return Reply.image("https://example.com/menu.jpg", { caption: "Le menu" })
    .document("https://example.com/facture.pdf", { name: "facture.pdf" });
});

export const handle = bot.handle;
```

| Vous écrivez | Ce que ça fait |
|---|---|
| `bot.onMedia((message, ctx) => …)` | Répond quand une personne envoie un fichier. `message.media` est le fichier, `message.text` sa légende. Un fichier qui n'a pas pu venir arrive dans `onMessage` : `message.media` vaut `null` et `message.mediaRefused` dit pourquoi (`MediaRefused.TOO_LARGE`, `MediaRefused.UNAVAILABLE`) |
| `new Bot(name, { media: true })` | Sans `onMedia` : les fichiers arrivent dans `onMessage`, dans `message.media` |
| `message.media` | `.kind` (`MediaKind.IMAGE`, `AUDIO`, `VIDEO`, `DOCUMENT`, `STICKER`), `.mime`, `.size` (octets), `.name` (un document ; `null` pour une photo), `.expiresAt`, `.expired`, `await media.download()` (un `Uint8Array` ; `MediaError` `media_expired` une fois le lien expiré) |
| `Reply.image(url, { caption })`, `.document(url, { name, caption })`, `.audio(url)`, `.video(url, { caption })`, `.sticker(url)` | Envoie un fichier par son adresse https, en un message. 3 fichiers au plus par réponse, chacun compté dans ses 5 actions ; une légende de 1 000 signes au plus, aucune sur un audio. Un fichier seul est une réponse valable |
| `Reply.quote(message)` ou `reply.quote(message)` | Le premier message de la réponse s'affiche comme la réponse à ce message. Prend le message, ou un identifiant (`message.id`, `message.replyTo.id`). Une fois par réponse |
| `message.replyTo` | `{ id }` quand la personne répond à un message précis, sinon `null` |
| `message.location` | `{ latitude, longitude }` quand la personne partage une position, sinon `null` |
| `message.channel` | Où la personne a écrit : `Channel.WHATSAPP`, sauf si le bot déclare `channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER]` (voir « Canaux » en fin de fichier) |
| `await bot.testMedia("./photo.jpg", { caption: "Ma facture" })` | Joue dans vos essais un message qui porte un fichier de votre poste ; `testMessage("Oui", { replyTo: "wamid.1" })`, `testMessage("", { location: { latitude: 6.13, longitude: 1.22 } })`, `testMessage("", { mediaRefused: MediaRefused.TOO_LARGE })` |

Deux cas que vous rencontrerez, avec ce qui existe déjà (`npx technas init --more` écrit les deux, avec leurs essais) :

```js
const bot = new Bot("accueil", { sdk: true, network: ["api.example.com"] });   // sdk: true donne ctx.technas

bot.onMedia(async (message, ctx) => {
  const media = message.media;
  const data = await media.download();
  // Une note vocale : notre IA écrit ce qui a été dit (payé en crédits IA), le bot y répond.
  if (media.kind === MediaKind.AUDIO) {
    const heard = await ctx.technas.speech.transcribe({ audio: data, filename: media.name ?? "note.ogg", contentType: media.mime, language: Language.FR });
    return Reply.text(`J'ai bien entendu : « ${heard.text} ». Un conseiller vous répond ici.`).quote(message);
  }
  // La photo d'un reçu : gardée dans VOTRE stockage (Technas l'efface au bout de 24 heures), puis confirmée.
  if (media.kind === MediaKind.IMAGE && message.text.toLowerCase().includes("reçu")) {
    const response = await fetch("https://api.example.com/receipts", { method: "POST", body: data,
      headers: { Authorization: `Bearer ${ctx.secret("CLE_API")}`, "Content-Type": media.mime } });
    const { id } = await response.json();
    return Reply.text(`Reçu enregistré (n° ${id}). Merci, nous le vérifions.`).quote(message);
  }
  return Reply.text("Bien reçu.").quote(message);
});
```

Les mêmes `.image`, `.document`, `.audio` et `.video` existent sur un `Say` (un fichier envoyé
pendant un appel) et dans la réponse de `onCallEnd`, `beforeReply`, `afterReply` et `onUnknown`.

Sur votre poste, un essai montre ce que la personne a envoyé et ce que le bot renvoie :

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

À savoir avant de bâtir dessus :

- Un fichier n'arrive qu'à un bot qui le demande : `bot.onMedia`, ou `{ media: true }`. Pour tout
  autre bot rien ne change, et Technas ne garde aucun fichier.
- Un fichier reçu est gardé 24 heures par Technas, puis effacé ; son lien vit 15 minutes.
  Téléchargez-le dès que le message arrive et rangez ce qu'il vous faut dans votre propre stockage.
  `technas check` le dit sur sa ligne `media`. N'écrivez jamais `media.url` dans le journal : le lien est signé.
- Un fichier reçu pèse 16 Mo au plus. Plus lourd, il ne vient pas : `message.mediaRefused`.
- Un bot envoie un fichier par son adresse https. Un fichier fabriqué par le code lui-même (ses
  octets) ne s'envoie pas dans cette version : mettez-le d'abord en ligne.
- `Reply.sticker(url)` (0.47.0) envoie un autocollant : un WebP de 512 × 512 (100 Ko au plus, 500 Ko animé), sans légende.
  Ouvert compte par compte : ailleurs la personne lit le repli de votre bot. Sur Instagram et Messenger, il part en image.
  Trop lourd, WhatsApp le refuse après coup (`FAILED` dans `bot.onStatus`).
- Quand un fichier de la réponse ne peut pas partir, les autres messages partent et le journal dit lequel a échoué.

### Encaisser dans un bot : `bot.sell`, `ctx.sales`, `bot.onPaid`

Déclarer chaque produit et dire la vérité sur sa nature : numérique (`Kind.DIGITAL`), objet (`Kind.OBJECT`), rendez-vous (`Kind.APPOINTMENT`).
`ctx.sales.request("exam").reply` rend la demande de paiement permise sur la messagerie de la personne, ou une phrase sans prix (`.ok` faux, `.reason`).
Numérique : Telegram Stars sur Telegram, refusé sur WhatsApp, Instagram et Messenger. Crédits dans Technas Chat : les packs `cfa` / `eur` de `bot.credits` y sont vendus par le bouton « Recharger » de la discussion privée (compte par compte ; carte fermée aux autres développeurs : un pack sans `cfa` n'y est pas montré), crédités par Technas une fois le paiement confirmé ; rien à écrire, `bot.onPaid` reçoit `sale.amount` et `sale.currency`. Objet ou rendez-vous : Technas Pay partout, avec la page créée par
`ctx.technas.pay.payments.create(…)` passée dans `payment`. **Ne jamais** contourner un refus par un lien écrit à la main ni déclarer « objet » un produit numérique : Technas vérifie, et la messagerie ferme le bot.
`bot.onPaid` reçoit une `Sale` une fois par paiement en Stars : livrer là, ranger `sale.id`. `bot.onRefunded` : reprendre ce qui a été livré.
`support` et `terms` obligatoires pour vendre en Stars. Une Star n'est pas un euro reçu : ne jamais l'afficher ni la compter ainsi.
Hors du bot, sur `t.functions` : `sales.get`, `sales.open`, `sales.close`, `sales.history`, `sales.receipt`, `sales.refund`. Ouvrir la vente est un geste
du propriétaire du bot : le lui demander. Essai sans argent : `bot.testMessage("exam", { channel: Channel.TELEGRAM })`, `bot.testPaid("exam")`, `bot.testRefunded("exam")`.

### Une personne, un seul compte sur toutes les messageries : `bot.linkAccounts()`, `ctx.account`

Le bot a deux messageries au moins et déclare `bot.linkAccounts()`. Dans la réponse à un message écrit : `ctx.account.proposeLink()` (Technas envoie
le code juste après la réponse, et tient toute la suite), `ctx.account.unlink()`. Lire : `ctx.account.linked`, `ctx.account.id` (`acc_…`, le même partout),
`ctx.account.channels`, `ctx.account.available`. `available` faux veut dire « pas ouvert par Technas, ou illisible », jamais « pas relié » : ne
rien dire à la personne. Le code du bot ne voit ni le code de liaison ni l'identifiant de l'autre messagerie. Profil et état
restent ceux de chaque messagerie ; les crédits de `bot.credits`, eux, se réunissent 24 heures après la liaison (0.74.0, voir « Crédits »). Essai complet sans réseau : `await bot.testLinking()` (module `technas/linking`, pour les tests seulement).
**Tout gérer** (0.53.0) : `ctx.account.manage()` ouvre l'écran de Technas (à préférer) ; `unlink(Channel.TELEGRAM)` et `unlinkAll()` retirent d'autres
messageries après une confirmation de Technas. `bot.onAccountChange` reçoit `AccountChange` (`.kind`, `.channel`, `.accountId`, `.sender`), une fois
par conversation : mettre sa base à jour, ne rien rendre. Essai : `play.unlink(…)`, `play.unlinkAll(…)`, `play.linkAnother(…)`, `bot.testAccountChange(…)`.

### Le renvoi à l'équipe

Depuis la 0.9.0, un renvoi fait ce qu'il dit. Il part quand votre code rend `Reply.handoff(…)`,
quand un appel se termine par `new Say(…).handoff()`, ou quand l'IA de Technas ne sait pas répondre.
Ensuite, en production :

1. La personne reçoit la phrase du renvoi.
2. Votre équipe est prévenue par e-mail et/ou sur WhatsApp, aux contacts que le bot déclare
   (`team`, plus bas) : le prénom, le numéro, ce que la personne a écrit, un lien pour lui répondre
   sur WhatsApp, et comment rendre la main. 30 e-mails par heure et par compte au plus. Sans `team`,
   l'e-mail part au titulaire du compte : l'adresse avec laquelle il se connecte à la Technas Console
   (plus tard, le chat de la Console aussi).
3. Le bot ne répond plus à **cette** personne (les autres ne sont pas touchées) pendant `silence`
   (2 heures par défaut ; `Duration.ZERO` : jamais de silence), ou jusqu'à ce que votre équipe rende
   la main. Ce qu'elle écrit entre-temps est gardé (20 messages) et transmis à votre équipe par
   e-mail. Juste après le renvoi, la personne reçoit un bouton « Continuer ici », dans sa langue (la
   `langue` de son profil, sinon la `langue` du bot) : il rend la main au bot tout de suite, et votre
   équipe reste prévenue.
4. Le bot répond de nouveau quand votre équipe rend la main (`technas handback <numéro>`), quand la
   personne choisit « Continuer ici », ou tout seul au bout de `silence`.

```js
import { Bot, Duration, Notify, Reply, Team } from "technas/bot";

const bot = new Bot("accueil", {
  fallback: "Un instant, je vous passe quelqu'un.",
  team: new Team({ email: "equipe@example.com",            // qui est prévenu à chaque renvoi
                   whatsapp: "+22890000000",                // prévenu sur WhatsApp quand sa fenêtre de 24 h est ouverte
                   notify: Notify.BOTH,                     // ou Notify.FIRST : WhatsApp d'abord, sinon l'e-mail
                   silence: Duration.minutes(30) }),        // silence de 30 min après un renvoi (Duration.ZERO : jamais)
});

bot.onMessage((message, ctx) =>
  message.text.toLowerCase().includes("conseiller")
    ? Reply.handoff("Je préviens l'équipe : un conseiller vous répond ici.")
    : Reply.text("Bonjour ! Écrivez « conseiller » pour parler à une personne."));

export const handle = bot.handle;
```

`new Team({ email, whatsapp, notify, silence })` prend un contact ou deux, au moins un, vérifiés quand
l'objet est construit. `email` : UNE adresse e-mail (254 signes au plus) ; pour plusieurs personnes,
donnez l'adresse d'un groupe ou d'une boîte partagée. `whatsapp` : le numéro de votre équipe, des
chiffres, 8 à 15, un `+` devant si vous voulez. `notify` : `Notify.BOTH` (par défaut : les deux
moyens) ou `Notify.FIRST` (le premier qui marche : WhatsApp d'abord, sinon l'e-mail). `silence` : la durée du silence du bot
après un renvoi, une `Duration` de 0 à 24 heures, à la minute près (`Duration.minutes(30)`,
`Duration.hours(1)`) ; un nombre nu est refusé (`BotError`), des secondes en trop aussi. Absent : le
défaut de Technas, 2 heures. `Duration.ZERO` : votre équipe est prévenue, mais le bot ne se tait
jamais pour cette personne. Les contacts
ne sont jamais montrés aux personnes qui écrivent, et ne reviennent jamais de Technas.

- **WhatsApp ne part que si la fenêtre de 24 h est ouverte** entre le numéro de votre équipe et la
  ligne du bot. Sinon l'avis part par e-mail. Chaque jour, le bot envoie au numéro de votre équipe
  un récapitulatif des renvois et lui demande de répondre (un mot suffit) pour garder la fenêtre
  ouverte.
- **Votre équipe répond là où elle est prévenue.** Elle répond à l'e-mail d'avis, ou cite l'avis sur
  WhatsApp : le bot transmet la réponse à la personne (« Réponse de l'équipe : … ») et reprend la
  main. Le lien wa.me de l'avis permet aussi d'écrire à la personne depuis son propre numéro.
- **Déclarez `team` quand même**, avec une boîte que votre équipe lit vraiment : le titulaire du
  compte n'est pas toujours celui qui répond à vos clients.

```bash
npx technas handoffs                    # qui est avec votre équipe, et combien de temps le bot se tait encore
npx technas handback +22890000001       # le bot répond de nouveau à cette personne
npx technas handback --all              # le bot répond de nouveau à tout le monde
```

```text
+22890000001  2026-12-14 08:13:20Z  bot  Je veux parler à un conseiller  with your team · bot silent for 1 h 30 more
    2026-12-14 08:14:20Z  Vous êtes là ?
+22890000002  2026-12-14 07:40:00Z  AI  Vous livrez sur Mars ?  bot answers
Hand a conversation back: technas handback +22890000001
```

Depuis le code, avec des objets : `const { handoffs, pauseS, team } = await t.functions.handoffs()`.
Chaque `Handoff` a `.number`, `.at` (une `Date`), `.by` (une constante `HandoffBy` : `HandoffBy.BOT`,
`HandoffBy.AI`, `HandoffBy.CALL`, `HandoffBy.FAILURE`), `.said`, `.silentFor` (en secondes ; 0 : le
bot répond), `.waiting` et `.since` (ce que la personne a écrit depuis : `.at`, `.said`). `pauseS`
est la durée du silence, en secondes ; `team` est vrai quand quelqu'un est prévenu : l'équipe, sinon le titulaire du compte.
`await t.functions.handBack("+22890000001")` rend `true` (ou `false` : le bot lui répondait déjà),
`await t.functions.handBackAll()` le nombre de personnes à qui le bot répond de nouveau.

À savoir avant de construire dessus :

- Sans `team`, l'e-mail part au titulaire du compte. `technas check` et `technas deploy` le disent
  en jaune sur leur ligne `team` (`none declared: the account owner is told by e-mail at each hand-off; declare new Team({ email }) for the box your team reads`) ; avec un numéro :
  `equipe@example.com · +22890000000 (WhatsApp when its 24 h window is open), both`, puis
  `, silent 30 min` ou `, never silent` quand `silence` est déclaré.
- Quand personne ne peut être prévenu (ni `team`, ni titulaire à qui écrire), il n'y a pas de
  renvoi. L'IA de Technas ne dit pas qu'elle transmet : elle dit qu'elle n'a pas la réponse, et la
  personne peut poser une autre question. Un `Reply.handoff` de votre code envoie toujours sa
  phrase telle quelle, mais le bot ne se tait pas.
- Une panne n'est pas un renvoi : quand le code tombe ou dépasse son délai, la personne reçoit le
  `fallback` et votre équipe est prévenue (l'e-mail dit « a failure »), mais le bot ne se tait pas.
- Les appels vocaux restent décrochés pendant le silence : seul l'écrit va à votre équipe.
- Les 2 heures par défaut peuvent changer : lisez `pauseS`, ou `technas handoffs`.
- Sur votre poste rien ne se tait : `technas run` joue chaque message et dit, sous un renvoi, ce
  qui se passe en production. `technas chat` montre le silence : après un renvoi, les messages ne
  sont pas joués jusqu'à `/handback`.

### Une appli web : une requête arrive, du JSON repart

L'autre sorte de fonction hébergée. Un bot répond à une conversation ; une appli web répond à une
requête par du JSON, à une adresse publique que Technas lui donne : le petit backend derrière un
site ou une appli mobile (une liste de tarifs, un rendez-vous, un formulaire). Elle s'écrit avec
les objets de `technas/web` :

```js
// web.mjs
import { App, Field, Json, Origin, Status } from "technas/web";

const Path = Object.freeze({ Prices: "/api/tarifs", Price: "/api/tarifs/{code}", Bookings: "/api/rendez-vous" });

class Booking {                // le corps d'un rendez-vous : refusé (422) avant votre code quand il ne convient pas
  static fields = { service: Field.text(), day: Field.text(), phone: Field.text() };
}

const app = new App("garage_api", { origins: [new Origin("https://example.com")] });

app.get(Path.Prices, (request, ctx) => new Json([{ code: "vidange", price: 15000 }]));

app.get(Path.Price, (request, ctx) =>
  request.params.code === "vidange" ? new Json({ price: 15000 }) : Json.error(Status.NOT_FOUND, "unknown service"));

app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
  const booking = request.body;                              // un Booking
  ctx.log("booking", booking.service, booking.day);
  return new Json({ number: request.id }, { status: Status.CREATED });
});

export const handle = app.handle;                            // la seule ligne que Technas cherche
```

```bash
technas init garage_api --web             # web.mjs commenté pour un débutant, ses essais, technas.json
technas run garage_api --web              # la sert sur http://127.0.0.1:8787 (--port 8787), une ligne par requête
technas run garage_api --get /api/tarifs  # ou joue une seule requête, sans serveur
technas check garage_api                  # ses routes, ses origines, l'archive : rien n'est envoyé
technas deploy garage_api                 # en service : la commande affiche son adresse publique
technas invoke garage_api --post /api/rendez-vous --data '{"service":"vidange","day":"2026-12-20","phone":"+22890000001"}'
technas logs garage_api                   # la méthode, la route, le statut, ce que ctx.log a écrit
```

| Objet | Ce que c'est |
|---|---|
| `new App(name, { origins, timeout, timezone, language, network, sdk })` | L'appli. `app.get(path, handler)`, `app.delete(path, handler)`, `app.post(path, { body: Type }, handler)` (aussi `put`, `patch` ; sans `{ body }` le JSON arrive tel quel). `app.testRequest(Method.GET, "/api/tarifs")` joue une requête dans vos essais |
| `Request` | `.id`, `.method` (une constante `Method`), `.path`, `.route` (telle que déclarée), `.params` (les paramètres du chemin), `.query` (en lecture seule ; `request.queryAs(Type)` pour un objet typé), `.headers` (`accept-language`, `content-type`, `user-agent` et rien d'autre), `.body`, `.visitor` (un identifiant opaque, le même pour un visiteur pendant un jour, jamais une adresse), `.origin` |
| `new Json(value, { status: Status.CREATED })` | La réponse : un objet, une liste, un texte, un nombre, `true`, `false` ou `null`. L'objet peut être celui d'une de vos classes : `new Json(new Booked(request.id, booking))` est écrit avec ses propres champs, par la même règle qu'un `ToolResult` de `technas/bot` (objets et listes imbriqués, une `Date` en texte ISO, un `Money` en `{ amount, currency }`, `toJSON` quand l'objet en a un). Le fil reste du JSON, et l'objet ne coûte rien de mesurable. Ce qui ne s'écrit pas (une fonction, un symbole, un bigint, un objet qui se contient lui-même) est refusé à la construction du `Json`. `Json.error(Status.NOT_FOUND, "unknown service")` donne `{ "error": "not_found", "message": "unknown service" }`. Rendre une donnée simple répond avec `Status.OK` |
| `Field.text()`, `.number()`, `.integer()`, `.boolean()`, `.optional()` | Les champs d'un corps typé : une classe avec `static fields = { … }`. Un champ manquant, en trop ou du mauvais type : 422 avec `fields`, et votre fonction n'est pas appelée |
| `new Origin("https://example.com")` | Un site dont les pages peuvent lire les réponses depuis un navigateur. `Origin.Any` : tous les sites (une API publique). `Origin.local(5173)` : une page servie par votre poste. Aucune : aucune page d'un autre site ne lit les réponses |
| `Status`, `Method` | Des constantes : `Status.OK`, `CREATED`, `ACCEPTED`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `GONE`, `UNPROCESSABLE`, `TOO_MANY_REQUESTS`, `SERVER_ERROR`, `UNAVAILABLE` ; `Method.GET`, `POST`, `PUT`, `PATCH`, `DELETE` |

`ctx` est le `Context` d'un bot (`ctx.log`, `ctx.secret(name)`, `ctx.now()`, `ctx.remaining()`, et
`ctx.technas` avec `{ sdk: true }`), sans la mémoire d'une conversation : toucher à `ctx.state`
lève une erreur, dont le message dit pourquoi. Rien n'est gardé entre deux requêtes.

Ce que le visiteur reçoit quand ce n'est pas votre fonction qui répond :

| Quand | Le visiteur reçoit |
|---|---|
| Un corps typé ne convient pas | 422 `{ "error": "unprocessable", "message": "…", "fields": ["day", "phone"] }` |
| La fonction lève une erreur, ou ne rend rien | 500 `{ "error": "server_error" }` ; la trace va dans `technas logs`, jamais au visiteur |
| Un navigateur demande d'abord (`OPTIONS`) | 204, avec les en-têtes CORS quand son origine est une de celles de l'appli ; votre code n'est pas appelé |
| Le chemin n'est pas une des routes | 404 `not_found`, ou 405 `method_not_allowed` avec un en-tête `Allow` quand le chemin répond à une autre méthode |
| Le corps pèse plus de 16 Ko, ou n'est pas un objet ou une liste JSON | 413 `payload_too_large`, 400 `bad_request` (sur GET et DELETE un corps n'est pas lu) |
| Trop de requêtes | 429 `rate_limited` avec `Retry-After`, ou 503 `busy` |
| Le code est trop lent ou tombe avant de répondre | 502 `{ "error": "unavailable" }` |

À savoir avant de bâtir dessus :

- JSON seulement : pas de page HTML, pas de fichier, pas de cookie, pas de session, pas d'en-tête
  à vous, pas de domaine à vous. L'adresse est celle que Technas donne : un identifiant aléatoire,
  jamais votre nom.
- Les limites : 16 Ko reçus, 64 Ko rendus, 20 routes, 5 origines, et 20 requêtes par minute et par
  visiteur pour l'instant. Elles sont petites exprès.
- Le web a ses propres compteurs : un site chargé ne fait jamais taire vos bots WhatsApp, et
  inversement.
- Une fonction est soit un bot, soit une appli web : deux fonctions du même compte, deux fichiers
  d'entrée.
- L'adresse publique ne demande aucune clé : qui l'a peut appeler l'appli. Ne rendez jamais un secret.
- `technas run --web` n'écoute que sur 127.0.0.1 et répond comme Technas (pré-vol, 404, 405, 413,
  400, CORS) ; il ne joue pas les limites par visiteur.
- Le web est un pilote : Technas l'ouvre compte par compte (les bots hébergés, eux, sont ouverts à tout compte).

Règles pour un agent : écrire une appli web avec les objets de `technas/web`, jamais en JSON ; ranger les chemins dans un objet de
constantes (`const Path = Object.freeze({ … })`) ; ne jamais mélanger un bot et une appli web dans le même fichier d'entrée ; ne jamais
rendre un secret ni journaliser un numéro ; essayer avec `app.testRequest(…)` ou `technas run . --web` avant tout dépôt.

### Où tourne votre code, et les paquets

Node 22 (ou Python 3.13), 128 Mo, la bibliothèque standard. Les paquets nommés dans les
`dependencies` de `package.json` sont installés par `deploy` et `check` pour le serveur
(`npm install --omit=dev --ignore-scripts --os=linux --cpu=x64`), dans une copie temporaire : votre
dossier n'est jamais modifié, et le résultat est gardé dans `.technas/deps` (`--no-cache` installe
de nouveau). `technas run` prend les paquets installés sur votre poste. `technas/bot` voyage dans
l'archive : rien à installer.

### Deux façons de s'en servir dans un parcours

- **Votre code répond** : `replyWithFunction(bot)` donne `{"type": "ia", "fonction": "suivi_commande"}`. Aucun
  modèle n'est appelé, aucun crédit IA n'est dépensé.
- **L'IA répond et appelle vos outils** : `aiWithFunctions(bot)` donne `{"type": "ia", "fonctions": ["suivi_commande"]}`.
  Le modèle voit chaque outil sous le nom `fn__<outil>` (ici `fn__etat_commande`). Les deux prennent le `Bot` ou son nom.

### Le repli : jamais de silence

Si le code tombe, met trop de temps ou rend ce que Technas refuse, la personne reçoit le `fallback`
du bot (le `repli`), et l'appel paraît dans `logs` avec son issue (`crash`, `timeout`, `memory`,
`invalid_response`), et votre équipe est prévenue par e-mail quand le bot en déclare une (`team`). Une
panne n'est pas un renvoi : le bot continue de répondre. Le bot ne reste pas muet. Un appel vocal et les reprises sur l'IA ont leurs
propres replis : voir les deux tableaux plus haut.

### Limites

- L'archive : 10 Mo compressée, 50 Mo dépliée et 5 000 fichiers au plus, vérifiés avant tout envoi ;
  au-delà, le message donne la taille et les cinq paquets les plus lourds. Laissés de côté : `.git`,
  `.technas`, `__pycache__`, `.venv`, `venv`, `.env*`, `.npmrc`, `*.pyc`, `.DS_Store` et les liens.
  Un dossier `node_modules` est **inclus** quand `package.json` ne nomme aucune dépendance.
- 5 fonctions par compte, 10 versions gardées par fonction, 20 secrets de 4 Ko chacun.
- `timeout` : le temps qu'une réponse peut prendre, vous choisissez, de 1 à 30 secondes (3 par défaut) ; 6 au plus, pour tout le bot, quand il a un outil appelé par notre IA, répond aux appels vocaux ou reprend la main sur l'IA. 128 Mo, une réponse de 64 Ko au plus.
- Un appel vocal : la voix dit 1 à 600 signes par tour (3 à 400 pour l'accueil), avec 3 messages
  WhatsApp au plus ; un seul bot par compte répond aux appels. Touches : 32 au plus, finies par `#` ou après 3 secondes sans touche.
- Un appel mené par notre IA : 8 outils, 40 appels d'outil par appel, décomptés du solde IA du compte.
- Autour de l'IA : des consignes de 2 000 signes au plus, une raison de 300 signes pour `call.deny`, pas de choix dans la réponse d'une reprise.
- Fichiers : 3 envoyés par réponse, par une adresse https de 2 000 signes au plus, une légende de 1 000 ; un fichier reçu de 16 Mo au plus, gardé 24 heures, son lien valable 15 minutes.
- Depuis le code : texte, lien, choix, passage à un humain, et un fichier par son adresse https. Un fichier fabriqué par le code lui-même ne s'envoie pas encore : mettez-le d'abord en ligne.
- Le réseau sortant est ouvert, déclarez vos hôtes dans `reseau`, l'option `network` du `Bot`
  (*outbound network is open, declare your hosts in `reseau`*).

### Depuis le code, et depuis le terminal

`t.functions` fait ce que fait la commande. Les fonctions seules : `import { createTechnasFunctions } from "technas/functions"`.

```js
import { createTechnas } from "technas";
import { TechnasError, callSpeechEvent, check, messageEvent, run, toolCallEvent, toolEvent } from "technas/functions";

const t = createTechnas();
await check("./suivi_commande");                         // ce que deploy vérifie ; rien n'est envoyé
await run("./suivi_commande", messageEvent("42"));       // sur ce poste : { ok, outcome, ms, response, logs, state }
await run("./accueil", callSpeechEvent("Où est ma commande ?"));                 // un tour d'un appel vocal
await run("./accueil", toolCallEvent("rembourser", { montant: 150 }));           // l'IA va appeler un outil
let fn;
try {
  fn = await t.functions.deploy("./suivi_commande");     // { name, version, events, tools, instructions, versions, secrets, … }
} catch (e) {
  if (e instanceof TechnasError) console.error(e.code, e.defects);   // invalid_function : quoi corriger, une phrase chacun
  throw e;
}
await t.functions.secrets.put(fn.name, { CLE_API: process.env.CLE_API, ANCIENNE: null });   // null retire ; seuls les noms reviennent
await t.functions.settings.set(fn.name, "images", "couleur");   // ctx.settings, sans redéployer ; .unset(nom, réglage), .list(nom), .put(nom, { réglage: valeur | null })
await t.functions.profiles.export("+22890000000");   // ctx.profile de cette personne dans chaque bot, { bot: profil } ; .get(nom, numero), .delete(nom, numero), .erase(numero)
await t.functions.invoke(fn.name, toolEvent("etat_commande", { numero: "42" }));            // { ok, outcome, version, ms, response, logs }
for (const log of await t.functions.logs(fn.name, { limit: 20 })) console.log(log.outcome, log.ms, log.lines);
await t.functions.rollback(fn.name);                     // ou rollback(fn.name, 2)
const { handoffs } = await t.functions.handoffs();       // qui est avec votre équipe : des objets Handoff (.number, .by, .said, .waiting…)
if (handoffs[0]?.waiting) await t.functions.handBack(handoffs[0].number);       // le bot répond de nouveau à cette personne
await t.functions.handBackAll();                         // tout le monde : à combien de personnes le bot répond de nouveau
await t.functions.list(); await t.functions.get(fn.name); await t.functions.remove(fn.name);

// Tester avant la production (ouvert bot par bot) : l'équipe, puis des personnes invitées, puis tout le monde
import { Track } from "technas/bot";

await t.functions.deploy("./suivi_commande", { track: Track.INTERNAL });
await t.functions.addTesters(fn.name, ["22890000000"]);
const tests = await t.functions.promote(fn.name, Track.INTERNAL, Track.EXTERNAL);
console.log(tests.external.link, tests.feedback);        // le lien à partager, les avis reçus
await t.functions.promote(fn.name, Track.EXTERNAL, Track.PRODUCTION);
await t.functions.tracks(fn.name);                       // versions, testeurs et les 30 derniers jours
```

**Tester avant la production** (0.49.0, ouvert bot par bot par Technas ; avant, `tracks_closed`) : `technas deploy --track internal` donne la version à l'équipe seulement, `technas tracks suivi_commande --add 22890000000` ajoute un numéro, `technas promote suivi_commande --from internal` la passe en test externe (des personnes invitées par `(await t.functions.tracks(nom)).external.link`), puis `--from external` en production. Ne mettez jamais en production sans l'accord de l'utilisateur. Un testeur a une mémoire, un profil, une base (`ctx.db`) et des documents à part ; seules les pages de `ctx.preuves` et le parcours du compte sont communs aux versions. Une clé Technas réelle n'est jamais donnée au code d'un test : sans le secret `TECHNAS_SECRET_TEST` (une clé `tps_test_…`), `ctx.technas` n'y marche pas. Les tâches planifiées et les applis web servent toujours la production.

Un constructeur par événement, pour `run` et `invoke` : `messageEvent`, `toolEvent`, `callStartEvent`, `callSpeechEvent`, `callKeysEvent`,
`callEndEvent`, `beforeReplyEvent`, `toolCallEvent`, `afterReplyEvent`, `unknownEvent`, `dueEvent`. Une fonction
porte `instructions: true` quand son bot ajoute des consignes à l'IA ; le texte, lui, ne ressort jamais.
Un message avec un fichier, une citation ou une position : `messageEvent("Ma facture", { media: await mediaFromFile("./photo.jpg"), replyTo: "wamid.1", location: { latitude: 6.13, longitude: 1.22 } })` ;
pour `invoke`, `mediaFromUrl("https://…")` : le bot hébergé télécharge le fichier depuis cette adresse.

| Commande | Ce qu'elle fait |
|---|---|
| `technas guide` | Tout le chemin, chaque commande, classe, limite et erreur, sur un écran. `--json` le donne en données. Sans réseau |
| `technas init [dossier] [--more\|--menu] [--runtime node\|python]` | Crée `technas.json` et un bot. `--menu` : un menu avec un sous-menu, un numéro gardé dans `ctx.db`, et ses essais, le départ le plus court. `--more` : le modèle complet (mémoire, choix, outils, secret, SDK, un second fichier, un appel vocal et son clavier, les reprises sur l'IA, un fichier reçu et des fichiers envoyés, une citation, une position) avec ses essais ; sans dossier, il va dans `mon_bot_exhaustif`. Sur un terminal, `technas init` seul demande le nom, le langage et le modèle. Ne remplace jamais un fichier. `--name` fixe le nom (défaut : celui du dossier) |
| `technas run [dossier] --message "42"` | Joue le code sur ce poste et montre la conversation. Aussi `--choice oui`, `--tool etat_commande --arg numero=42`, `--secret CLE_API=…`, `--state '{…}'`, `--sender 228…`. Un fichier, une citation, une position : `--media ./photo.jpg [--message "légende"]`, `--reply-to ID`, `--location 6.13,1.22`. Un appel vocal : `--call-start`, `--call-speech "…"`, `--call-keys 1234 [--keys-end timeout]`, `--call-end [--reason silence]`. Autour de l'IA : `--before-reply "…"`, `--tool-call NOM --arg CLE=VALEUR`, `--after-reply "réponse" [--message "question"]`, `--unknown "…" [--reason off]`. `--raw` : la réponse telle qu'elle voyage, et rien d'autre. La mémoire de la conversation est gardée dans `.technas/state.json` |
| `technas chat [dossier]` | Une conversation en direct avec le bot sur ce poste : écrire, choisir un bouton avec les flèches, lire la mémoire et le journal à côté de chaque réponse. `/media FICHIER [légende]` envoie un fichier de votre poste, `/reset` oublie la mémoire. Demande un terminal. Après un renvoi le bot se tait, comme en production, jusqu'à `/handback` |
| `technas check [dossier]` | Tout ce que `deploy` vérifie, sans rien envoyer : sortie 0 ou 1. Sa ligne `team` dit qui est prévenu à chaque renvoi, ou, en jaune, que personne ne l'est |
| `technas deploy [dossier]` | Vérifie, installe les dépendances, compresse, met une nouvelle version en service. `--no-cache`, `--no-key`, `--note "…"` (ce que cette version change), `--track internal` ou `external` (cette version pour les personnes d'un test seulement) |
| `technas list` | Vos fonctions ; sous un bot qui a une fiche (`bot.listing(…)`) : sa fiche, son lien `wa.me` et le QR code du lien |
| `technas versions <nom>` | Les versions gardées, et celle en service |
| `technas tracks <nom> [--add NUMERO]` | Les tests d'un bot et sa production : versions, testeurs, lien à partager, avis des testeurs |
| `technas promote <nom> --from internal\|external [--to production]` | Fait monter une version testée, sans nouveau déploiement. Par défaut : d'un cran |
| `technas rollback <nom> [version]` | Retour à la version précédente, ou à celle que vous nommez |
| `technas secrets set <nom> <CLE>` | Pose un secret. La valeur est lue sur l'entrée standard, ou demandée sans écho sur un terminal. **Jamais en argument** |
| `technas secrets unset <nom> <CLE>` / `technas secrets list <nom>` | Retire un secret / liste les noms (les valeurs ne reviennent jamais) |
| `technas settings set <nom> <réglage> <valeur>` / `technas settings unset <nom> <réglage>` / `technas settings list <nom>` | Change un réglage déclaré (`new Bot(nom, { settings: [new Setting("images", { choices: […], default: "noir_et_blanc" })] })`, lu par `ctx.settings.images` ou `ctx.settings.get("images", "noir_et_blanc")`) **sans redéployer** : chaque événement suivant porte la valeur à jour, défauts compris ; un réglage inconnu ou une valeur hors liste est refusé. Ce n'est pas un secret. Essai : `bot.testMessage("…", { settings: { images: "couleur" } })`, `technas run . --setting images=couleur` |
| `technas profile get <nom> <numéro>` / `technas profile delete <nom> <numéro>` / `technas profile export <numéro>` / `technas profile erase <numéro>` | Ce qu'un bot garde d'une personne (`ctx.profile`, un objet changé sur place : `ctx.profile.niveau = "B1"`, `ctx.profile.get("langue", "fr")`, `ctx.profile.clear()` ; 4 096 octets de JSON au plus, sinon `ProfileError` ; envoyé seulement s'il a changé ; pas pour des données sensibles) / l'oublier / ce que chaque bot de l'app garde d'elle / l'oublier partout. Par numéro, jamais une liste ; depuis le code : `t.functions.profiles.get(nom, numero)`. Essai : `bot.testMessage("…", { profile: { niveau: "B1" } })` puis `.profile`, `technas run . --profile '{"niveau": "B1"}'` |
| `technas logs <nom> [-n 20] [--follow]` | Les derniers appels : issue, durée, ce que `ctx.log` a écrit. `--follow` relit toutes les 2 secondes et affiche ce qui est nouveau, jusqu'à Ctrl-C |
| `technas handoffs` | Qui est avec votre équipe après un renvoi, le plus récent d'abord : le numéro, quand, par qui (`bot`, `AI`, `call`, `failure`), ce que la personne a écrit, puis `with your team · bot silent for 1 h 30 more` ou `bot answers` |
| `technas handback <numéro>` / `technas handback --all` | Rend une conversation (ou toutes) au bot : il répond de nouveau, sans attendre la fin du silence |
| `technas phone` | Les numéros de téléphone où le bot décroche, un par ligne : numéro, puis `shared` (prêté par Technas) ou `own` (celui du compte). `--json` rend les mêmes données |
| `technas invoke <nom> --message "42"` | Joue une fois la version hébergée et montre la conversation. Aussi `--choice`, `--tool … --arg …`, `--media https://…` (le bot hébergé télécharge le fichier depuis cette adresse), `--reply-to`, `--location`, les mêmes options `--call-*` et d'IA que `run`, `--raw`, ou l'événement en `'<json>'`. N'envoie rien à personne |
| `technas remove <nom>` | Supprime la fonction, ses versions et ses secrets |
| `technas upgrade [--check]` | Installe la dernière version de `technas` avec npm : dans ce projet, ou avec `-g` là où la commande est installée pour toute la machine. `--check` dit seulement s'il en existe une plus récente |

Chaque commande prend `--json` (pour un programme) et sort avec 0 quand tout s'est bien passé, 1 sur
une erreur, 2 sur une ligne de commande fausse. Une erreur s'écrit `error: <code>: <message>`, puis
un défaut par ligne, puis `fix:` et quoi faire (en `--json` : `error.fix`). Ni votre secret Technas ni la valeur d'un secret de
fonction ne sont affichés.

Sur un terminal la commande dessine : des couleurs, des étapes qui se cochent pendant `check` et
`deploy`, une conversation pour `run` et `invoke`. Dans un tube, un fichier ou en CI elle écrit des
lignes simples, sans couleur ni animation, et `--json` n'est jamais touché : un agent lit `--json`.
Les couleurs sont coupées par `--no-color`, `NO_COLOR`, `TERM=dumb` et `CI` ; `FORCE_COLOR=1` les
remet dans un tube ; `TECHNAS_PLAIN=1` coupe couleurs, animation et la phrase de fin d'un dépôt.

Après une commande, au plus une fois par jour, la commande lit les étiquettes du dépôt public et écrit sur stderr
`technas X.Y.Z is available (you have A.B.C). Update: technas upgrade` quand une version plus récente existe. Rien
n'est envoyé sur l'utilisateur. Jamais avec `--json`, jamais quand stderr n'est pas un terminal, jamais pour `guide` ;
`TECHNAS_NO_UPDATE_CHECK=1` ou `CI` la coupe. `guide --json` a la même forme que celui de la commande python.

Les erreurs sont des `TechnasError` (`import { TechnasError } from "technas/functions"`) : `invalid_function` (lisez `defects` ; levée
avant tout appel quand le dossier lui-même est faux), `runtime_missing` (npm ou Python manque sur ce
poste), `not_found`, `unavailable` (l'hébergement est momentanément arrêté chez Technas), `invalid_request`, `rate_limited`.

Pour un agent de code, `technas mcp` sert les mêmes commandes en serveur MCP (entrée et sortie standard).
À ajouter à sa configuration :

```json
{ "mcpServers": { "technas": { "command": "technas", "args": ["mcp"], "env": { "TECHNAS_SECRET": "tps_test_…" } } } }
```

Ses quatorze outils : `technas_guide`, `technas_init`, `technas_check`, `technas_run`, `technas_deploy`,
`technas_list`, `technas_versions`, `technas_tracks`, `technas_promote`, `technas_rollback`, `technas_logs`, `technas_invoke`,
`technas_remove`, `technas_secrets_list`.
Aucun outil ne règle un secret : sa valeur ne passe jamais par un agent, qui donne à la personne la commande
`technas secrets set <nom> <CLE>` à lancer elle-même.

### Le format du fil

Vous n'en avez pas besoin : les objets l'écrivent. C'est ce que rend un bot écrit avant la 0.6.0, et
un tel bot (un `handle(event, ctx)` nu avec un `technas.json` complet) se dépose toujours tel quel.

| Événement | Votre code reçoit | Il rend |
|---|---|---|
| `whatsapp.message` | `{ type, channel, id, text, choice, from, name, country, language, timezone, now, state, media, media_refused?, reply_to, location }` | `{ "actions": [1 à 5], "etat"? }` (`etat` : un objet remplace la mémoire, `null` l'efface, absent la laisse) avec `{"type": "texte", "texte"}`, `{"type": "lien", "texte", "bouton", "url"}`, `{"type": "media", "genre", "url", "legende"?, "nom"?}` (3 au plus ; `genre` : `image`, `audio`, `video`, `document`), `{"type": "humain", "texte"}`, `{"type": "choix", "texte", "options": [{"id", "titre"}]}` ; `"citer"?` : l'identifiant du message que cite le premier message. Dans l'événement, `media` vaut `{ kind, mime, size, name, url, expires }` ou `null`, `media_refused` vaut `too_large`, `unavailable` ou `null`, `reply_to` vaut `{ id }` ou `null`, `location` vaut `{ latitude, longitude }` ou `null` |
| `connector.tool` | `{ type, outil, arguments, from }` | `{ "contenu": texte, objet ou liste, "liens"?: [2 au plus] }` |
| `call.start` | `{ type, call, from, country, language, timezone, now, state }` | `{ "dire": 3 à 400 signes, "etat"? }` |
| `call.speech` | les mêmes, avec `text`, `turn`, `elapsed` | `{ "dire": 1 à 600 signes, "fin"?: "raccrocher" ou "humain", "actions"?: [3 `texte`, `lien` ou `media` au plus], "etat"? }` |
| `call.keys` | les mêmes, avec `keys` (0-9, `*`, `#`, 32 au plus, sans le `#` final), `end` (`terminator`, `timeout` ou `max`), `turn`, `elapsed` | la même que `call.speech`. Déclaré dans `evenements` par `call.keys` ; il va avec `call.speech`, sauf si `appels` vaut `{ "mode": "ia" }` |
| `call.end` | les mêmes, avec `reason`, `duration`, `turns`, `transcript: [{ who, text }]` | `{ "actions"?: [3 `texte`, `lien` ou `media` au plus], "etat"? }` (un objet vide est valable) |
| `ai.before_reply` | `{ type, text, from, …, state }` | `{ "passer": true, "etat"? }` (l'IA répond) ou `{ "actions": [1 à 5 `texte`, `lien`, `media`, `humain`], "citer"?, "etat"? }` |
| `ai.tool_call` | les mêmes, avec `tool`, `arguments` | `{ "decision": "permettre" }`, `{ "decision": "refuser", "raison": 300 signes au plus }` ou `{ "decision": "modifier", "arguments": {…} }`, chacune avec `"etat"?` |
| `ai.after_reply` | les mêmes, avec `reply`, `tools` | `{ "passer": true }` (inchangée) ou `{ "actions": […] }` (remplace la réponse) |
| `ai.unknown` | les mêmes, avec `reason` | `{ "passer": true }` (le renvoi de Technas) ou `{ "actions": […] }` (le bot prend la suite) |
| `web.request` | `{ type, id, method, path, query, headers, body, visitor, origin, language, timezone, now }` | `{ "status": 200 à 599 (jamais 204 ni 304), "json": n'importe quoi, `null` permis }` et rien d'autre |

Une appli web déclare `"evenements": ["web.request"]` et `"web": { "routes": [{ "method": "GET", "path": "/api/tarifs" }], "origines": ["https://example.com"] }`
(1 à 20 routes ; 0 à 5 origines, ou `["*"]` seule), et rien d'un bot. L'objet `App` l'écrit.

`technas.json` porte alors tout : `nom`, `runtime`, `entree`, `evenements`, `outils`, `delai_s`,
`fuseau`, `langue`, `reseau`, `repli`, `consignes`, `medias` (`true` pour recevoir les fichiers). Avec un `Bot`, il ne porte que `runtime` et `entree` : le
reste se lit dans l'objet.

## IA : `technas.llm`

L'IA de Technas, seule, payée en **crédits IA** prépayés chez Technas : le solde et les mouvements se lisent dans la Console Technas (Développeurs › Crédits IA) ; les crédits s'obtiennent auprès de Technas. Un solde par app et par mode (test/réel), partagé avec l'action `ia` des parcours WhatsApp. **N'écrivez aucun prix ni aucune conversion en monnaie des crédits IA** dans l'app de l'utilisateur : on parle de « crédits IA », rien d'autre.

1. **Côté serveur seulement.** Placez l'appel dans une route ou une action serveur de l'app. Jamais dans un navigateur, une app mobile ou un fichier `"use client"` : la clé y serait lisible et n'importe qui dépenserait les crédits IA. L'interface appelle le serveur de l'app, qui appelle Technas.
2. Pour `model`, écrivez une constante, importée de `technas`, `technas/llm` ou `technas/bot`. Par besoin : `Model.FAST` (défaut, réponses courtes), `Model.BALANCED` (rédaction, jugement), `Model.EXPERT` (raisonnement difficile) ; Technas choisit le modèle. Si l'utilisateur nomme un modèle précis : `Model.CLAUDE_HAIKU_4_5`, `Model.CLAUDE_SONNET_4_6`, `Model.CLAUDE_OPUS_4_7`, `Model.CLAUDE_HAIKU_5_5`, `Model.CLAUDE_SONNET_5_6` (ces deux derniers réfléchissent d'abord : jusqu'à 1 536 jetons en plus de `maxTokens`, débités s'ils servent ; ils ignorent `temperature`) ; ce modèle répond, ou l'erreur `model_unavailable`, jamais un remplaçant. **Tout passe par Technas** : ne demandez jamais la clé d'un fournisseur et n'écrivez pas son identifiant nu (`claude-…`, `gpt-…`), il serait refusé (`unknown_model`). Pour tout un bot : `new Bot(nom, { sdk: true, model: Model.CLAUDE_SONNET_4_6 })` ; un `model` sur un appel l'emporte ; un `Setting` à la place du nom se change depuis la Console. Un modèle plus grand est plus lent que les 3 secondes d'un bot : ajoutez `timeout: 15`.
3. `chat` rend une réponse entière ; pour la recevoir au fil de l'eau, `technas.llm.stream(…)` (section Voix).
4. **Dites à quoi sert chaque appel** : `label: "correction d'une réponse"` dans la demande de `chat` / `stream`. La Console le montre sur chaque mouvement de crédits IA (sinon « IA par l'API ») ; dans un bot, le bot, la personne et le message sont ajoutés seuls et les débits d'un même message sont regroupés. Jamais de donnée sensible dans un libellé.

```js
// app/api/resume/route.js (serveur)
import { Model, TechnasError } from "technas/llm";
import { ErrorCode, Role } from "technas";
import { technas } from "@/lib/technas";

export async function POST(request) {
  const { texte } = await request.json();
  try {
    const { content } = await technas.llm.chat({
      model: Model.FAST,                         // ou Model.BALANCED, Model.EXPERT, Model.CLAUDE_SONNET_4_6
      messages: [
        { role: Role.SYSTEM, content: "Résume le texte en deux phrases, en français." },
        { role: Role.USER, content: texte },
      ],
      maxTokens: 300,
    });
    return Response.json({ resume: content });
  } catch (error) {
    if (error instanceof TechnasError && error.code === ErrorCode.INSUFFICIENT_CREDITS) {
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
| `unknown_model` | 422 | Écrire une constante `Model` |
| `model_unavailable` | 503 | Le modèle précis demandé ne répond pas, rien n'est débité : refaire l'appel un peu plus tard, ou proposer `Model.FAST` à l'utilisateur |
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
| Dire un texte qui mêle des langues, avec un enregistrement au milieu (40 morceaux au plus) | `technas.speech.synthesize({ text: [new SpokenPart("Tu as dit :", "fr"), new SpokenPart("I go.", "en"), await RecordedPart.fromFile("nom.wav")] })` (`import { RecordedPart, SpokenPart } from "technas/speech"` ; WAV mono, 16 bits, 24 kHz, 6 s au plus) | pour 1 000 caractères |
| Choisir une voix | constante `Voice.ALBA` (défaut), `Voice.ELIOTT`, `Voice.FLORE`, `Voice.NINA`, `Voice.OSCAR`, `Voice.SOPHIE`, `Voice.MARIN` (`Voice.CALL`, la voix des appels), `Voice.CEDAR` | rien |
| Converser à la voix (appel en direct) | `await technas.speech.realtime()` → session : `send(event)`, `for await`, `close()` | à chaque tour |
| Brancher LiveKit, Pipecat… | `technas.speech.realtimeEndpoint()` → `{ url, baseUrl, apiKey }` | à chaque tour |
| Générer une image (PNG, ~15 s) | `await technas.images.generate({ prompt, width?, height?, steps?, seed?, provider? })` → `{ url (expire vite), creditsCharged, width, height, seed, save(chemin), download() }` ; `provider` : `ImageProvider.FLUX`, seul aujourd'hui, ouvert par défaut | par image, seulement si elle revient |
| Savoir quels fournisseurs d'images sont ouverts | `technas.images.providers()` → `{ providers, enabled, imagesPerDay }` | rien |
| Recevoir la réponse au fil de l'eau | `for await (const c of technas.llm.stream({ model, messages }))` | à la fin du flux |

- Images : décrire ce qu'on veut VOIR. Une consigne négative fait apparaître ce qu'elle nomme (« no bicycle » dessine un vélo) ; FLUX écrit mal un texte et dessine mal les mains : ajoutez le texte ensuite, par le code. Une image à la fois par environnement (`Limit.IMAGES_CONCURRENT`), un plafond par jour (`Limit.IMAGES_PER_DAY`), levés en `LimitReached`. Les autres fournisseurs (OpenAI, Google…) s'ajouteront à `ImageProvider`, fermés tant que l'environnement ne les ouvre pas dans la Console.
- `voice` est une constante `Voice`, `model` une constante `Model` (`import { Model, Voice } from "technas"`) : n'inventez pas d'identifiant et n'écrivez pas celui d'un fournisseur. `technas.llm.models()` rend le prix de chaque modèle en crédits IA (`creditsPer1kInput`, `creditsPer1kOutput`).
- Le voix à voix parle les événements OpenAI Realtime tels quels ; avant Node 22, passez `{ WebSocket }` du paquet `ws` à `createTechnas`.
- `chat({ stream: true })` est refusé : le flux est `technas.llm.stream(…)`. Son dernier morceau porte `usage` et `creditsCharged`.
- Jamais de prix ni d'équivalent en euros des crédits IA dans votre interface : affichez des crédits.

## Comptes sociaux : `technas.social`

Lire le profil et les publications Instagram d'une personne, avec son accord. Lecture seule ; le jeton d'accès ne quitte jamais Technas.

| Besoin | Appel |
|---|---|
| Relier son compte | `await technas.social.account("user-42").connect({ returnUrl })` → `SocialLink` : `.url` (y envoyer la personne, sert une fois), `.expiresIn` |
| Savoir où elle en est | `await technas.social.account("user-42").status()` → `SocialStatus` : `.linked`, `.available`, `.username`, `.since`, `.needsRelink` |
| Lire son profil | `await technas.social.account("user-42").profile({ limit: 12 })` → `SocialProfile` : `.username`, `.name`, `.bio`, `.website`, `.posts` (`SocialPost` : `.caption`, `.type`, `.coverUrl`, `.media`) |
| Oublier l'accès | `await technas.social.account("user-42").disconnect()` |

`"user-42"` est VOTRE identifiant de la personne (minuscules, chiffres, `-`, `_`), jamais un numéro ni un e-mail. Au retour sur votre page, `SocialOutcome.of(url.searchParams)` (`technas/social`) rend `LINKED`, `REFUSED`, `MISSING_PERMISSION` ou `ERROR` ; il sert à afficher, l'état se lit par `status()`. `NotLinked` (`.expired`) : relancer `connect`. Copiez les images : leur adresse expire en quelques jours. Avant le premier appel, dans la Console : service « Comptes sociaux » allumé et adresse de retour déclarée (Accès de l'API).

## Identité : `technas.identity`

Technas Identity vérifie qu'un nom correspond à une pièce d'identité : la personne ouvre un lien, montre sa pièce et son visage au prestataire ; l'app ne voit jamais la pièce, seulement le verdict et le nom lu dessus. Payé par le compte, en crédits Technas, au verdict facturé. Fermé par défaut : la Console l'ouvre par environnement, et Technas l'ouvre compte par compte pour un bot hébergé.

| Besoin | Appel | Débité |
|---|---|---|
| Ouvrir une vérification | `await technas.identity.start({ person: "user-42", declaredName: "Awa Mensah", returnUrl?, country?: "TG" })` → `IdentityVerification` : `.url` (le lien à envoyer, non énumérable), `.expiresAt`, `.state` | au verdict |
| Lire où elle en est | `await technas.identity.status({ person: "user-42" })` → `IdentityStatus` : `.verified`, `.state` (`IdentityState.VERIFIED`, `IdentityState.TO_REVIEW`… ; `.pending`), `.name` (lu sur la pièce, seulement vérifiée), `.since`, `.document` (`IdentityDocument` : `type`, `country`) | rien |
| Dans un bot hébergé, pour la personne du tour | `await ctx.identity.start("Awa Mensah", { country: Country.TG })`, `await ctx.identity.status()` : Technas sait qui écrit, le code ne peut pas demander la vérification d'un autre | au verdict |
| Envoyer un document de niveau en PDF | `Reply.report(CardStyle.KENTE, { name, big: "B1", language: "Anglais", questions: [new ReportQuestion(1, "Écoute", true, 42)], totalSeconds?, figures?, uiLanguage?, fileName?, verifiable?, run? })` | rien |
| Envoyer une carte à partager (une image) | `Reply.card(CardModel.KENTE_VERTICAL, { family: CardFamily.LEVEL, name, big: "B2", language: "Anglais", figures?, caption?, verifiable?, uiLanguage?, run? })` | rien |
| Joindre le déroulé du test | `run: new TestRun({ mode: TestMode.WRITTEN, questions: 20, totalSeconds: 540, skills: [new SkillScore("Écoute", 7, 10)], readReceipts: true })` dans `Reply.report(…)` | rien |

- `person` est VOTRE identifiant stable de la personne (lettres, chiffres et `. : @ + - _`, 128 au plus ; jamais un numéro en clair si vous pouvez l'éviter). Une demande fausse lève `IdentityError` (`invalid_request`) avant le réseau ; ce que Technas refuse lève `TechnasError` (`service_disabled`, `insufficient_credits`…).
- Erreurs de `ctx.identity` : `IdentityNotAvailable` (compte fermé, ou bot déployé avec un paquet plus ancien : le redéployer), `NoCreditsForIdentity`, `IdentityUnavailable` (réessayer), `IdentityError`. En test : `bot.testIdentity` (`MemoryIdentity` : `.verify(nom)`, `.review()`, `.reject()`, `.withdraw()`, `.started`, `.closed = true`).
- Le document de niveau (`Reply.report`) : page 1 le résultat, puis une ligne par question (numéro, compétence, juste ou non, temps, et le thème si `topic` est donné : 0.35.0), puis signature, ligne d'identité et QR vers une page publique qui le confirme. Jamais l'énoncé, les options, la réponse ni la correction. « niveau estimé », jamais « certifié » (refusé). Le sceau « Identité vérifiée » et le nom lu sur la pièce ne paraissent que si Technas Identity a vérifié la personne : écrits par Technas, jamais par le code. Compte comme un fichier (3 par réponse). `style` : `CARD_STYLES` ; `uiLanguage` : `CARD_UI_LANGUAGES`.
- Le déroulé du test (`run`, `import { SkillScore, TestMode, TestRun } from "technas/bot"`) : `TestMode.WRITTEN` (à l'écrit), `TestMode.CALL` (pendant un appel), `TestMode.LISTENING` (audios écoutés, réponses écrites) ; 1 à 200 questions ; 8 compétences au plus (`new SkillScore(name, correct, asked)`, nom de 40 caractères, `correct` ≤ `asked`) ; secondes arrondies à l'entier ; jamais « certifié », « diplôme » ni « TOEIC ». Une valeur fausse lève `ReplyError` à la construction. La page de vérification montre le mode, le nombre de questions, le temps total, le score par compétence et la ligne « confirmations de lecture WhatsApp activées ou non » (`readReceipts` ; `null` : inconnu). Le temps est compté depuis la lecture si elles sont activées, depuis l'envoi sinon. Jamais l'énoncé ni la réponse. Sans `run`, rien ne change.

## Une limite atteinte : `LimitReached`

Chaque limite qui peut couper un bot ou un appel est dans la Console (Développeurs › Limites) : sa valeur,
l'usage du jour, ce qui se passe quand elle est atteinte. Un appel qui en atteint une lève `LimitReached`,
quel que soit le produit, avec la limite en constante. Le titulaire et l'équipe du compte sont prévenus aussi,
une fois par jour et par limite.

```js
import { Limit, LimitReached, Period } from "technas";
import { Currency } from "technas/pay";

try {
  await t.pay.payments.create({ amount: new Money(5000, Currency.XOF), reference: "commande-42", customer, returnUrl });
} catch (error) {
  if (!(error instanceof LimitReached)) throw error;
  if (error.limit === Limit.SANDBOX_REQUESTS_PER_DAY) { /* la clé de test a fini sa journée : prenez une clé live */ }
  else if (error.period === Period.MINUTE) await new Promise((r) => setTimeout(r, (error.retryAfter ?? 60) * 1000));
}
```

`error.limit` est un code de `Limit` (null quand le serveur n'en nomme aucune), `error.value` la limite
elle-même, `error.period` une `Period`, `error.retryAfter` des secondes ou null. C'est aussi l'erreur de son
produit (`TechnasError`, `TechnasPayError` sous la forme `PayLimitReached`) : le code qui les attrape continue
de marcher, et `instanceof` répond LimitReached.

## Recettes : partir du besoin

Sept besoins courants, et ce qu'il faut pour chacun. « En test » : marche tout de suite avec un secret `tps_test_`. « Demande Technas » : ce que l'utilisateur doit avoir ouvert ou acheté avant la production. Dites-le-lui, ne le contournez pas.

| # | Besoin | Appels | En test | Demande Technas |
|---|---|---|---|---|
| 1 | Encaisser (mobile money, carte) | `technas.pay.payments.create(…)`, puis le webhook `onCompleted` | oui : page de test, `simulateTestPayment` | production ouverte dans la Console (compte d'encaissement) |
| 2 | Connecter une personne par son numéro ou son e-mail | `technas.accounts.users.resolve({ phone, proof })`, `technas.accounts.tokens.verify(token)` | oui | la connexion ouverte pour l'app dans la Console |
| 3 | Accueillir sur WhatsApp (menu, réponses fixes) | `technas.whatsapp.flows.validate(flow)`, `flows.put(…)` | oui, sur le numéro pilote, une fois WhatsApp ouvert pour l'app dans la Console | un numéro WhatsApp relié à l'app pour la production |
| 4 | Vendre dans la conversation | action `paiement` du parcours (Technas crée le lien) | oui, sur le numéro pilote | un numéro relié et la production ouverte |
| 5 | Faire répondre, résumer, classer par l'IA | `technas.llm.chat(…)`, ou l'action `ia` d'un parcours | oui, tant que le solde de test a des crédits IA | des crédits IA |
| 6 | Notes vocales et images : transcrire un audio, dire un texte, générer une image | `technas.speech.transcribe(…)`, `technas.speech.synthesize(…)`, `technas.images.generate(…)` | oui, tant qu'il reste des crédits IA | des crédits IA |
| 7 | Appels téléphoniques (appeler quelqu'un, transférer vers un poste) | **pas dans le SDK aujourd'hui** ; un appel REÇU, sur un numéro WhatsApp ou sur un vrai numéro de téléphone (`technas.phone.numbers.list()`), se traite par un bot hébergé ([Appels vocaux](#appels-vocaux)) | non pour appeler ; un appel reçu s'essaie en local (`bot.testCallStart({ channel: Channel.PHONE })`) | ne l'inventez pas : dites-le à l'utilisateur ; c'est Technas qui attribue un numéro de téléphone à un compte |

### 1. Encaisser

Créez le paiement côté serveur, envoyez la personne sur `checkoutUrl`, et ne marquez la commande payée **que** dans `onCompleted` (avis signé), jamais au retour sur `returnUrl`. `reference` est votre numéro de commande, unique. Les règles complètes (webhook selon le cadre web, remboursement, `failed` qui n'est pas définitif) : `node_modules/@technas/pay/AGENTS.md`.

### 2. Connecter par numéro

`resolve` retrouve le compte d'un numéro ou d'un e-mail, ou le crée. `proof` dit ce que VOTRE app a vérifié : `"verified"` seulement si elle vient de vérifier ce numéro elle-même (code reçu), sinon `"none"`. Un jeton reçu d'un navigateur se vérifie toujours par `tokens.verify` avant de croire ce qu'il contient. Savoir que le nom est bien celui de sa pièce d'identité est une autre question : `technas.identity.start({ person, declaredName })` rend le lien à lui envoyer, `technas.identity.status({ person })` le verdict (le service doit être ouvert dans la Console). Lire le profil Instagram qu'une personne vous confie, pour préparer sa fiche par exemple : `technas.social.account("user-42")` ([Comptes sociaux](#comptes-sociaux--technassocial)).

### 3 et 4. Accueil et vente sur WhatsApp

Un parcours est du JSON (sections WhatsApp ci-dessus) : validez, rangez sur le numéro pilote, donnez la phrase `test <code>` à l'utilisateur. Pour vendre, une étape porte une action `paiement` avec `montant` et `devise` ; n'écrivez jamais d'`url` de paiement.

### 5 et 6. IA et voix

Toujours côté serveur, toujours une constante (`Model.FAST`, `Voice.ALBA`…). `insufficient_credits` se dit à l'utilisateur et ne se réessaie pas. Une note vocale : votre serveur a le fichier audio, `transcribe` rend le texte, `chat` le résume ou le classe, `synthesize` rend une réponse parlée.

### Sa propre logique derrière le bot WhatsApp

Le bot doit lire une commande, calculer un devis ou appeler l'API de l'utilisateur : c'est une **fonction hébergée**, écrite avec `Bot` et `Reply` de `technas/bot` (`technas.functions.deploy("./suivi_commande")`, ou la commande `technas deploy`), posée dans le parcours par `{"type": "ia", "fonction": "suivi_commande"}`. La recette pas à pas est dans [Fonctions hébergées](#fonctions-hébergées--le-code-du-bot). En pilote : si l'appel répond `unavailable`, le compte n'y est pas encore, dites-le à l'utilisateur.

### Automatiser un process d'entreprise

Exemple : prise de commande, devis ou relance, pour une entreprise cliente de l'utilisateur. Assemblez trois briques, dans cet ordre :

1. **Le guichet** : un parcours WhatsApp (menu `choix`, `retenir` pour garder une réponse, `humain` pour passer la main). Il tourne chez Technas : aucun serveur à héberger pour la conversation.
2. **Le jugement** : l'action `ia` pour les questions libres dans la conversation ; `technas.llm.chat` sur votre serveur pour ce qui touche vos données (classer une demande, rédiger un devis, résumer un dossier). Demandez `responseFormat: ResponseFormat.JSON` quand votre code doit lire la réponse.
3. **L'argent** : l'action `paiement` dans la conversation, ou `technas.pay.payments.create` depuis votre serveur ; la commande n'avance que sur `onCompleted`.

Limites à dire à l'utilisateur plutôt qu'à contourner : un parcours a 200 étapes au plus et ne lit pas vos bases de données (pour une donnée propre à l'entreprise, envoyez un `lien` vers une page de l'app, traitez sur votre serveur, ou déposez une fonction hébergée qui la lit par votre API) ; chaque entreprise cliente a son app, son secret et son numéro ; la production demande un numéro relié, des crédits IA et l'encaissement ouvert. Faites tout marcher en test d'abord, sur le numéro pilote.

## Passer en réel

Remplacez seulement le secret par `tps_live_…` : `lines.list()` rend alors les numéros réels de l'app, sans numéro pilote. Un `put` sur un numéro réel répond aussitôt aux vrais clients : **ne le faites qu'avec l'accord explicite de l'utilisateur**, après un test sur le pilote.

Envelope: `t.functions.envelope()`, `t.functions.setDailyCap(n)`, `t.functions.setAlerts(Threshold.percent(20))`, `t.functions.setAutoTopUp(new AutoTopUp({ threshold, amountEur, monthlyCapEur }))`, `t.functions.messagePrice({ country: Country.TG })`, `t.functions.messagePrices()`; packs no longer exist (`buyPack` throws `gone`, nothing is called); `bot.onEnvelope(Threshold.percent(20), handler)`, `bot.limits({ message: new LimitMessage("...", { times: 1 }) })` (objects from `technas/functions`; French: `Seuil`, `RechargeAuto`, `MessageDeLimite`).
- Pays servis : `bot.countries(new Allowed(Country.TG))`, `Blocked`, `MaxPricePerMessage({ eur })` ; `t.functions.setCountries(name, ...)` sans redéployer, `t.functions.countries(name)` le lit ; `bot.limits({ abuseMessage })` ; `{reprise}` dans un texte.
- Limites des appels (0.27.0) : `bot.limits(new PerUser({ calls: 3, per: Period.DAY }), new PerUser({ callMinutes: 60, per: Period.MONTH }), new PerBot({ callMinutes: 2000, per: Period.MONTH }), new MaxCallDuration({ minutes: 10 }), { callAlerts: [80, 95], callMessage: new LimitMessage("… {reprise}") })` (objets de `technas/bot` ; plafonds Technas : par personne 20 appels/jour, 200/mois, 120 min/jour, 1 200 min/mois ; bot 2 000/jour, 30 000/mois, 6 000 min/jour, 100 000 min/mois ; un appel 1 à 30 min ; alertes 1 à 99, cinq au plus). `bot.onLimit((hit, ctx) => Reply | null)` reçoit `limit.reached` pour un message ou un appel : `hit.channel` (`Channel.WHATSAPP`, `Channel.CALL`), `hit.scope` (`LimitScope.USER`, `LimitScope.BOT`), `hit.calls`, `hit.callMinutes`, `hit.messages`, `hit.period`, `hit.count`, `hit.resetsAt`, `hit.first`, `hit.localResume()`. `bot.onLimitNear((near, ctx) => …)` reçoit `limit.near` (`near.limit`, `percent`, `used`, `remaining`, `resetsAt`, `channel`, `scope`) et exige `callAlerts`. `ctx.limits.grant(personne, { calls | callMinutes | unlimitedCalls | revokeCalls | messages | unlimited | revoke })`, une seule clé par accord. `new PerUser({ messages: 50, per: Period.DAY })` pour les messages. `bot.countries(..., new MaxPricePerMinute({ eur: 0.08 }))` refuse un pays au prix de la minute (au déploiement seulement). `new LimitMessage("…")` est dit tel quel à tout le monde (seul `{reprise}` est écrit dans la langue de la personne) ; un texte par langue : `LimitMessage.perLanguage(new Map([[Language.FR, "…"], [Language.EN, "…"]]), { default: "…", times: 1 })` (`Language.FR`, `En`, `De`, `Es`, `Pt`, `It` ; pour `message` et `callMessage` seulement, refusé pour `abuseMessage` et le texte d'un pays refusé ; sans `default`, les autres langues reçoivent la phrase de Technas). Pas encore dans le SDK : le prix et l'usage des appels par HTTP.
- Ce que la personne a consommé (0.46.0), ce message compris : `ctx.limits.usage(Period.DAY)` rend un `Usage` (`.used`, `.limit`, `.remaining`, `.resetsAt`) ou `null`, dans `onMessage`. Prévenir au dernier message : `if (u?.remaining === 0)`. Essais : `await bot.testLimit("…", { choice, first, settings })` (`.reply`, `.sent`, `.state`, `.granted`, `.wire`), `await bot.testCallLimit({ calls: 3 })`, `await bot.testLimitNear(80)`.
- Rafales : trois bulles ou cinq photos transférées arrivent en UN `Message` après 2,5 s de calme : `message.texts`, `message.medias`. `bot.groupBursts(new BurstGrouping({ waitS: 3 }))` (`bot.regrouper(new Regroupement({ attenteS: 3 }))`), 0 à 5 s.
- **Canaux** (0.36.0) : `new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] })` et rien d'autre ne change : mêmes `bot.onMessage`, `bot.onMedia`, `bot.onChoice`, même `Reply`. Sans `channels` : WhatsApp seul. Technas ouvre Instagram et Messenger compte par compte ; avant, `technas deploy` refuse `instagram.message`. N'écrivez pas « WhatsApp » en dur dans la logique du bot ; là-bas `message.sender` est un identifiant (`instagram-…`), jamais un numéro, et `message.country` vaut `null`. Ce qu'un canal n'a pas est remplacé, jamais perdu : liste → réponses rapides, légende → message à part, gras retiré, texte long → plusieurs messages (1 000 octets sur Instagram, 2 000 signes sur Messenger), document autre que PDF sur Instagram → son adresse, citation absente de Messenger. **Vérifiez chaque réponse** : `(await bot.testMessage("menu", { channel: Channel.INSTAGRAM })).fallbacks`, ou `technas run . --message menu --channel instagram` (`fallbacks(wire, canal)` de `technas/channels` pour une réponse déjà en main). N'existent pas là : appels, `bot.onStatus`, parrainage, limites par pays (`technas handback` et `technas profile` prennent l'identifiant `instagram-…`). `messageEvent("menu", { channel: Channel.INSTAGRAM })`, `dueEvent(data, { channel: Channel.MESSENGER })`. **Technas Chat** (0.61.0) : `Channel.TECHNAS_CHAT` dans `channels`, événement `EventType.TECHNAS_CHAT_MESSAGE` (`technas_chat.message`) ; `message.sender` vaut `tc-` puis l'UUID du compte (jamais `technas_chat-…`, jamais un numéro), `message.country` vaut `null` ; pas de fenêtre de 24 heures, pas de `bot.onStatus`, pas d'appels ; essai : `bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT })`, `technas run . --message menu --channel technas_chat`.
- **Appels au téléphone** (0.62.0) : un vrai numéro de téléphone arrive dans les mêmes `bot.onCallStart`, `bot.onCallSpeech`, `bot.onCallKeys`, `bot.onCallEnd`. `call.channel` vaut `Channel.PHONE` (`Channel.WHATSAPP` pour un appel WhatsApp, et quand un Technas plus ancien ne dit rien ; `Channel.TECHNAS_CHAT`). Rien à déclarer : `new Bot(name, { channels: [Channel.PHONE] })` est refusé. Pendant cet appel RIEN ne s'écrit à la personne (ni texte, ni lien, ni fichier) : ne promettez pas « je vous envoie le lien ». `call.sender` est le numéro en chiffres, ou `tel-anonyme-…` si le numéro est masqué : ne le traitez pas comme un numéro. Technas dit lui-même « assistant automatique » après l'accueil. Numéros du compte : `technas.phone.numbers.list()` (`technas/phone`) ou `technas phone` ; c'est Technas qui attribue un numéro pour l'instant, aucun appel n'en demande un. Essai : `bot.testCallStart({ channel: Channel.PHONE })`.
- **Connecter un compte par un lien** (0.42.0, ouvert compte par compte ; avant l'accord de Meta, seuls les comptes qui ont un rôle sur l'app peuvent accepter) : `const link = await t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: "https://example.com/connected" })`, `link.url` à envoyer au titulaire ; au retour `parseChannelReturn(url)` rend `{ channel, result }` (`ChannelLinkResult`) ; `t.functions.channels.list(nom)` ; dans le bot `bot.onChannelConnected((connected, ctx) => …)`, essayé par `bot.testChannelConnected(Channel.INSTAGRAM)` ou `technas run . --channel-connected instagram`. Terminal : `technas channels connect <nom> <instagram|messenger> --return-url URL`, `technas channels list <nom>`.
- **Un seul bot, un compte Instagram ou une page par client** (0.80.0) : `t.functions.channels.link(nom, Channel.INSTAGRAM, { returnUrl, reference: "pro-42" })` ; `reference` = l'identifiant du client chez l'utilisateur (1 à 64 caractères parmi `A-Z a-z 0-9 _ -`, jamais un nom ni un numéro ; refusée pour WhatsApp, un numéro par app). Il revient dans `message.receiver.reference` (`message.receiver` est un `Receiver`, `.id` et `.reference`, `null` hors Instagram et Messenger), `connected.reference` et `channels.list(nom)[…].reference`. Lisez TOUJOURS les données du client par `message.receiver.reference`, jamais par le texte de la personne. Mémoire et silence de l'équipe sont tenus par compte. Silence quand le propriétaire répond lui-même (0.81.0) : `link(…, { quietAfterTeamReply: Duration.minutes(60) })` (0 à 24 h ; absent, un compte neuf vaut 0 : le bot ne se tait JAMAIS), ou `t.functions.channels.setQuietAfterTeamReply(nom, canal, compte, Duration.minutes(60))` sur un compte connecté. Compte déjà connecté avec une autre référence : `ChannelLinkResult.TAKEN`, rien ne change ; `await t.functions.channels.disconnect(nom, canal, compte)` d'abord (rend un booléen ; `technas channels disconnect <nom> <canal> <compte>`). Se taire exprès : `return Reply.silence()` (rien n'est envoyé, pas même le `fallback` ; en privé le message n'est pas compté dans l'enveloppe, le calcul l'est ; rien ne s'enchaîne derrière ; `reply.saysNothing`) ; ne rien rendre reste une erreur. Essai : `bot.testMessage("Bonjour", { channel: Channel.INSTAGRAM, receiver: new Receiver("17841400000000001", { reference: "pro-42" }) })`, `bot.testChannelConnected(Channel.INSTAGRAM, { reference: "pro-42" })`.
- **Connecter un numéro WhatsApp du client** (0.78.0, pas encore ouvert : `channel_link_unavailable`) : le même `t.functions.channels.link(nom, Channel.WHATSAPP, { returnUrl })`. Le numéro, le compte et la carte sont au client, Meta le facture ; ces messages ne sortent ni de vos crédits ni de votre enveloppe ; un numéro par app, donc une app par client ; ni appels, ni numéro encore utilisé dans l'app WhatsApp Business. Résultats en plus : `ChannelLinkResult.CHOOSE_ONE_NUMBER`, `ALREADY_HAS_NUMBER`, `TWO_STEP_PIN`.
