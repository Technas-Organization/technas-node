# Technas pour JavaScript et TypeScript

Les paiements, les comptes de vos utilisateurs, vos parcours WhatsApp, le code de votre bot hébergé pour vous, l'IA, la voix et la vérification d'identité derrière **un seul client et un seul secret**.
[Read in English](README.md). Ce qu'on construit avec : [technas.fr/sdk](https://technas.fr/sdk).

```js
import { Role, createTechnas } from "technas";
import { Currency, Customer, Money } from "technas/pay";

const t = createTechnas();                       // lit TECHNAS_SECRET

const payment = await t.pay.payments.create({
  amount: new Money(5000, Currency.XOF),         // 5 000 F CFA : unité principale, jamais multipliée par 100
  reference: "commande-42",
  customer: new Customer({ email: "awa@example.com", name: "Awa Mensah" }),
  returnUrl: "https://example.com/merci",
});
console.log(payment.checkoutUrl);

const user = await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
const check = await t.accounts.tokens.verify(jetonDAcces);

const { lines } = await t.whatsapp.lines.list();
await t.whatsapp.flows.put(lines[0].phoneNumberId, parcours);

await t.functions.deploy("./suivi_commande");    // votre propre code derrière le bot, hébergé par Technas

const { content } = await t.llm.chat({ messages: [{ role: Role.USER, content: "Bonjour" }] });   // Model.FAST
const dit = await t.speech.synthesize({ text: "Bonjour et bienvenue." });                       // Voice.ALBA
const image = await t.images.generate({ prompt: "A red bicycle against a blue wall" });          // ImageProvider.FLUX
await image.save("velo.png");                                                                  // l'adresse expire
const v = await t.identity.start({ person: "user-42", declaredName: "Awa Mensah" });           // ce nom est-il celui de la pièce ?
const insta = await t.social.account("user-42").connect({ returnUrl: "https://example.com/retour" }); // son Instagram, avec son accord
const { numbers } = await t.phone.numbers.list();                                              // les vrais numéros de téléphone où votre bot décroche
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
| Le code du bot hébergé seul | `import { createTechnasFunctions } from "technas/functions"` ; le bot lui-même s'écrit avec `import { Bot, Reply, t } from "technas/bot"` |
| Un backend JSON hébergé | `import { App, Json, Origin, Status } from "technas/web"` : une requête arrive, du JSON repart. Voir [Une appli web](#une-appli-web--une-requête-arrive-du-json-repart) |
| Un menu avec des sous-menus | `import { MenuTree, Option, CallSettings, Recordings } from "technas/menus"` : déclaré une seule fois, pour l'écrit (boutons, listes) et pour l'appel (touches) |
| Une personne, un seul compte sur ses messageries, dans un test | `import { LinkAnswer } from "technas/linking"` : `await bot.testLinking()` joue le code, la confirmation et les refus |
| La fiche d'un bot | `import { Listing, Texts, Price, Publisher, Category } from "technas/listing"` : ce qu'un magasin de bots montre du vôtre. Un brouillon tant que Technas ne la montre pas |
| L'écran d'un appel vidéo, dessiné depuis votre code | `import { Canvas, Text, Clock, Bar, ExamQuestion, ExamPanel } from "technas/canvas"` : des objets typés que Technas dessine, avec des horloges et des barres qui bougent seules |
| Encaisser dans un bot, quelle que soit la messagerie | `import { Kind, Product } from "technas/sales"` : dites ce que vous vendez, Technas choisit les Telegram Stars ou Technas Pay, ou refuse avec une raison |
| Les crédits qu'un bot vend à ses utilisateurs | `import { Credits, Free, Pack } from "technas/credits"` : un solde par personne, un prix par activité, des gratuités, des paquets payés par mobile money ou par carte. Voir [Vendre des crédits](#vendre-des-crédits--ctxcredits) |
| Ce qu'Instagram ou Messenger rend autrement | `import { fallbacks } from "technas/channels"` : ce que devient une réponse sur un canal sans liste, sans légende, sans gras. Voir [Instagram et Messenger](#instagram-et-messenger) |
| Les documents d'un bot hébergé | `import { Where, Desc, Gte, Set, Push } from "technas/db"` : ce que `ctx.db` lit et écrit (documents, cache, SQL, graphe), tenu par Technas. Voir [Les documents d'un bot](#les-documents-dun-bot--ctxdb) |
| Les fichiers qu'un bot hébergé fabrique | `import { FileType } from "technas/files"` : `ctx.media.put` garde quelques jours un audio synthétisé ou une image dessinée, et rend son lien https. Voir [Un fichier que le bot fabrique](#un-fichier-que-le-bot-fabrique--ctxmediaput) |
| L'IA seule | `import { createTechnasLlm } from "technas/llm"` |
| La connexion de cette machine | `import { Session, SecretSource } from "technas/login"` : ce que `technas login` garde (`Session.current()`, `session.app`, `session.testMode`), `Session.open(code)`, `Session.close()`. Node seulement |
| La voix seule | `import { createTechnasSpeech } from "technas/speech"` |
| Le flux d'un appel en direct, sur votre serveur | `import { connect } from "technas/stream"` : le son et les images d'un appel pendant qu'il a lieu, lus par un WebSocket ; sans dépendance, sans secret Technas. Voir `bot.callStream` |
| La vérification d'identité seule | `import { createTechnasIdentity, IdentityState } from "technas/identity"` : le nom écrit sur la pièce d'identité d'une personne, vérifié une fois, payé en crédits Technas. Voir [Identité](#identité-identity) |
| Les comptes sociaux seuls | `import { createTechnasSocial, SocialOutcome } from "technas/social"` : le compte Instagram ou TikTok d'une personne, lu avec son accord. |
| Les numéros de téléphone seuls | `import { createTechnasPhone, NumberMode } from "technas/phone"` : les vrais numéros de téléphone où votre bot décroche. |
| Les images seules | `import { createTechnasImages } from "technas/images"` : `ImageProvider.FLUX` aujourd'hui (sur la carte graphique de Technas, ouvert par défaut), payé en crédits IA. Décrivez ce que vous voulez voir : une consigne négative fait apparaître ce qu'elle nomme, et FLUX rend mal le texte et les mains. Une image à la fois par environnement, un plafond par jour (`Limit.IMAGES_PER_DAY`) |

Le paquet complet dépend des paquets minces, jamais l'inverse : un paquet mince ne tire rien d'un
autre produit. Les entrées `technas/pay`, `technas/accounts`, `technas/whatsapp`, `technas/functions`, `technas/llm`, `technas/speech`, `technas/images`, `technas/identity`, `technas/social` et `technas/phone` laissent un empaqueteur ne garder que le produit que vous importez.

## Installer

```bash
npm install technas
```

Node 18.19 ou plus. Types fournis. Vous avez la bibliothèque et la commande `technas` (`npx technas`).
Pour la commande sur toute la machine :

```bash
npm install -g technas
brew install technas-organization/tap/technas     # macOS et Linux, avec Homebrew (la même commande, en Python)
```

Une étiquette précise, sans npm : `npm install github:Technas-Organization/technas-node#v0.84.0`.

Votre secret vient de la [console](https://console.technas.fr) (**Développeurs › Clés**) :
`tps_test_…` pour le bac à sable (aucun argent réel, utilisateurs du bac à sable), `tps_live_…`
pour la production. Posez-le dans `TECHNAS_SECRET` sur un serveur ou dans une CI.

Sur votre machine, vous ne recopiez plus le secret. La même page affiche une ligne, `technas login
4821-7391-0264`, dont le code change toutes les 30 secondes : copiez-la, collez-la dans votre terminal.
Ce code n'est pas votre secret, vit moins d'une minute et ne sert qu'une fois. `technas` l'échange contre
une clé neuve, au nom de votre machine, rangée dans `~/.technas/credentials.json`, lisible par vous seul
(droits 600). `deploy`, `logs`, `secrets` et `createTechnas()` dans un script local (Node 20.16 ou plus
récent) la lisent ensuite d'eux-mêmes. `TECHNAS_SECRET` garde toujours la priorité. `technas logout` révoque
cette clé et l'oublie ; vous la voyez aussi, avec le nom de la machine, dans la Console. La commande Python
lit le même fichier : une seule connexion sert aux deux.

## Ce qu'il y a dedans

| | |
|---|---|
| `t.pay.payments` | `create`, `get`, `getByReference`, `cancel`, `refund`, `list` |
| `Money`, `Currency`, `Customer`, `Country`, `PaymentMethod` | Ce avec quoi s'écrit un paiement, depuis `"technas/pay"` : voir [Paiements](#paiements--le-montant-et-sa-devise-écrits-ensemble) |
| `t.pay.refunds` / `t.pay.balance` | `get` / `get`, `topUp` |
| `t.pay.webhooks` | `verify`, `handle` (webhooks signés) |
| `t.pay.client` | Tout le client mince `@technas/pay`, pour le reste (numéro de reversement, compte carte, règles de devise, routes toutes faites pour l'app…) |
| `t.accounts.users` | `resolve`, `get`, `list`, `setRoles`, `disable`, `enable`, `revokeSessions` |
| `t.accounts.roles` / `t.accounts.tokens` | `list`, `declare` / `verify` |
| `t.accounts.config()` | Ce que votre app branche pour connecter ses utilisateurs |
| `t.whatsapp.lines` | `list` (vos numéros WhatsApp, et le numéro pilote en test) |
| `t.whatsapp.flows` | `validate`, `get`, `put`, `remove` (le parcours de conversation d'un numéro) |
| `t.whatsapp.connectors` / `t.whatsapp.salonBot` | `catalog`, `list`, `put`, `remove` (ce que l'étape IA peut lire ailleurs) / un bot de salon tout prêt |
| `t.functions` | `deploy`, `list`, `get`, `tracks`, `promote`, `addTesters`, `rollback`, `remove`, `logs`, `invoke`, `secrets.put`, `settings.set`, `profiles.get` (le code de votre bot WhatsApp, hébergé par Technas ; aussi la commande `technas`) |
| `t.llm` | `models`, `balance`, `chat` (l'IA de Technas, payée en crédits IA prépayés) |
| `t.identity` | `start` (un lien où la personne montre sa pièce d'identité), `status` (`IdentityStatus` : vérifiée, le nom lu sur la pièce, depuis quand). Dans un bot hébergé : `ctx.identity.start(declaredName)`, `ctx.identity.status()` |
| `t.social` | `account(nom)` : `connect` (un lien où la personne accepte sur Instagram ou TikTok), `status`, `profile` (bio et publications), `disconnect`. Lecture seule. |
| `t.phone.numbers` | `list` (les vrais numéros de téléphone où votre bot décroche : `number`, `mode`). Voir [Appels au téléphone](#appels-au-téléphone) |

Chaque produit garde sa documentation : [paiements](https://github.com/Technas-Organization/technas-pay-node#readme),
[comptes](https://github.com/Technas-Organization/technas-accounts-node/blob/main/README.fr.md). La référence complète de l'API est dans
la console (**Développeurs › Référence**).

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

## Paiements : le montant et sa devise, écrits ensemble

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

### Quelle devise s'applique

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
      actions: [{ type: ActionType.CHOICE, texte: "Bonjour {prenom} ! Que voulez-vous savoir ?",
        choix: [{ id: "horaires", titre: "Nos horaires" }, { id: "question", titre: "Une autre question" }] }],
      suite: { horaires: "horaires", question: "poser", "*": "reponse_ia" },
    },
    horaires: { actions: [{ type: ActionType.TEXT, texte: "Du lundi au samedi, de 8 h à 19 h." }], puis: "accueil" },
    poser: { actions: [{ type: ActionType.TEXT, texte: "Posez votre question." }], suite: { "*": "reponse_ia" } },
    reponse_ia: { actions: [{ type: ActionType.AI }], suite: { "*": "reponse_ia" } },
  },
};

const bilan = await t.whatsapp.flows.validate(parcours);      // { valid, defects } : ne lève jamais pour un parcours faux
if (!bilan.valid) throw new Error(bilan.defects.join("\n"));

const { lines, pilotJoinCode } = await t.whatsapp.lines.list();
const pilote = lines.find((ligne) => ligne.pilot);            // en test : le numéro pilote partagé de Technas
await t.whatsapp.flows.put(pilote.phoneNumberId, parcours, { notUnderstood: "Écrivez menu pour revenir." });
// Sur WhatsApp, envoyez `test <pilotJoinCode>` à pilote.displayNumber : pendant 24 h, vous parlez à VOTRE parcours.
```

- `{ type: ActionType.AI }` répond au dernier message texte de la personne à partir des informations saisies
  dans la console (réglage IA de WhatsApp) ; quand elle ne sait pas, elle passe la main à un humain.
  `consigne` facultative (500 signes), une seule par étape. Sans IA ou sans crédits, le message de
  renvoi part : jamais de silence.
- **Connecteurs** : ils donnent à une action `ia` de quoi lire des données à jour.
  `t.whatsapp.connectors.catalog()` les liste ;
  `t.whatsapp.connectors.put(phoneNumberId, "beautygo", { cle: "bgo_pk_…" })` en relie un à un numéro
  (vérifié sur-le-champ : une clé fausse lève `invalid_connector`, avec `defects` ; un champ secret ne
  revient jamais de `t.whatsapp.connectors.list(phoneNumberId)`) ;
  `t.whatsapp.connectors.remove(phoneNumberId, name)` le débranche. L'action nomme ce dont elle se
  sert : `{ type: ActionType.AI, connecteurs: ["beautygo"] }`, et `t.whatsapp.flows.validate(flow, phoneNumberId)`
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
- **Un message libre peut-il encore partir ?** `const fenetre = await t.whatsapp.replyWindow("+22890123456")`
  donne `fenetre.open` et `fenetre.until` (une `Date`, `null` une fois fermée), et `fenetre.lines`
  (`phoneNumberId`, `until`) : WhatsApp laisse partir un message libre pendant 24 heures après le
  dernier message de la personne, et Technas garde 15 minutes de marge. Au-delà, seul un modèle
  approuvé part. Seule une personne qui a écrit à un numéro de CETTE app a une fenêtre : tout autre
  numéro répond « fermée », la même réponse, pour qu'une clé ne sonde jamais un numéro. Le numéro
  voyage dans le corps, jamais dans l'adresse ; un numéro faux lève `invalid_request` avant tout appel.

Règles pour les agents de code, avec un exemple complet : [AGENTS.md](AGENTS.md), [llms.txt](llms.txt).

## Héberger le code de votre bot

> **Ouvert à tout compte.** Rien à demander à Technas : créez votre compte dans la Console et
> déployez. Un appel qui répond `unavailable` dit que l'hébergement est momentanément arrêté.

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
npx technas init suivi_commande                            # le bot ci-dessus (`npx technas init --more` : le modèle complet, dans mon_bot_exhaustif ; `--menu` : un menu)
npx technas run suivi_commande --message "42"              # le joue sur ce poste : ni clé, ni réseau, rien de déposé
npx technas chat suivi_commande                            # une conversation en direct avec lui, sur ce poste
npx technas check suivi_commande                           # tout ce que deploy vérifie, sans rien envoyer
npx technas login 4821-7391-0264                           # la ligne affichée dans la Console (Développeurs › Clés) ; en CI : export TECHNAS_SECRET=tps_test_…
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
  sur une lecture mot pour mot. Pour un enregistrement exact, jouez un fichier :
  `Say.play("https://…/q3.mp3")` le joue TEL QUEL, sans le modèle, et un tour fait seulement de fichiers
  ne dépense aucune IA. `new Say("Question 3.").play(url, "Tapez 1 à 4.")` : la phrase, le fichier, puis
  la phrase d'après. `https://` seulement, mp3, wav, flac ou ogg, 3 fichiers par `Say`, 180 s chacun au plus
  (coupé au-delà), 10 Mo (pas joué au-delà) ; une touche du pavé arrête le fichier. `.audio(...)` est autre
  chose : il envoie le fichier sur WhatsApp.
- Un appel n'est pas transféré vers un téléphone. `.handoff()` termine l'appel et prévient votre équipe, comme un renvoi
  écrit (voir « Le renvoi à l'équipe »).
- Le silence n'est pas un événement pendant l'appel. Un long silence termine l'appel, et `onCallEnd`
  le reçoit avec la raison `"silence"`.
- **Un tour silencieux** (0.44.0) : `Say.silence()` ne dit rien et laisse la personne continuer : elle répond à voix haute, et
  `onCallSpeech` reçoit chaque morceau. Des messages écrits peuvent l'accompagner (`Say.silence().text("…")`), pas un fichier à
  jouer ni une fin.
- **Un appel sans le modèle de voix** (0.44.0) : `new Say("Bonjour, examen blanc.").withoutVoiceLine()`, rendu par `onCallStart`
  seulement. Tout l'appel lit alors vos phrases mot pour mot, par synthèse, et la parole arrive à `onCallSpeech` par
  transcription. Là, `Say.silence({ wait: 600 }).text("Écris ta réponse ici.")` attend jusqu'à 600 secondes (900 au plus) une
  réponse écrite sur WhatsApp avant de mettre fin à l'appel.
- **Pas de jingle si vous le dites** (0.44.0) : un appel commence par un court jingle (2,5 secondes au moins), et une musique douce
  couvre un tour de votre code qui dure. `new Say("Bonjour, vous êtes bien à la boutique.").withoutSounds()`, rendu par `onCallStart`
  seulement, retire les deux pour cet appel : il commence environ 1,5 seconde plus tôt. Un tour lent est alors silencieux :
  dites vous-même une phrase d'attente.
- **Ce que la voix a dépensé** (0.44.0) : `turn.usage` et `call.usage` (`CallUsage`, ou null) : `.total` jetons depuis le début,
  `.tokens` par genre, `.model`. La différence entre deux tours est ce que la partie entre les deux a coûté.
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
- **Une image dans la vidéo de l'appel, montrée par le bot** (0.72.0). Sans serveur ni flux : écrivez `bot.callShow()` une
  fois, puis rendez `new Say("Voici la question 3.").show(url)` depuis n'importe quel gestionnaire d'appel
  (`import { Say } from "technas/bot"`). Technas va chercher l'image et la montre à la place du visage de l'assistant.
  Elle RESTE jusqu'à ce qu'un autre `.show(url)` la remplace, que `.show(null)` l'enlève, ou que l'appel finisse ;
  `.show(url, { seconds: 20 })` l'enlève seule au bout de 20 secondes (1 à 600). `Say.show(url)` seul montre l'image sans
  rien dire. Chaque événement d'appel dit `canShow` (`call.canShow`, `turn.canShow`, …) : `true` dans un appel vidéo de
  Technas Chat, `false` dans un appel audio, sur WhatsApp et sur un numéro de téléphone, où `.show(…)` est ignoré sans
  erreur. `url` : une adresse `https://` publique (JPEG, PNG, WebP ou GIF, 10 Mo au plus) ; le lien rendu par
  `ctx.media.put` convient, et l'adresse n'est jamais écrite dans un journal. À essayer :
  `(await bot.testCallSpeech("…", { canShow: true })).say.shown`, et `technas run . --call-speech "…" --can-show`.
- **Le canevas : l'écran d'un appel, dessiné depuis votre code** (0.75.0). Donnez à `.show(…)` un `Canvas` à la place
  d'une adresse : vous décrivez l'écran en objets typés (`import { … } from "technas/canvas"`) et Technas le dessine.
  Aucune image à fabriquer, aucune police à embarquer, aucun serveur. Il faut `bot.callShow()`, comme pour une image,
  et `canShow` dit où cela marche.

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

  `ExamQuestion` et `ExamPanel` sont des écrans déjà mis en page. `seconds: 20` dessine le temps pour répondre : une
  horloge en secondes sous « Il reste » et une barre qui se vide, toutes deux en alerte sous 7 secondes. `elapsed: 95`
  dessine l'horloge depuis le début de l'examen. Sans l'un, il n'est pas dessiné. `Shown.TEXT` écrit la question et
  chaque réponse à côté de sa touche ; `Shown.LISTEN` n'écrit RIEN de la question ni des réponses, seulement les
  touches (la voix les dit) ; `Shown.PICTURE` montre `picture` (une adresse `https://` ou un `Image`) et les touches,
  et les réponses dessous avec `writeChoices: true`. Les mots : `ExamLabels.FRENCH`, `ExamLabels.ENGLISH`, ou les
  vôtres avec `new ExamLabels({ number: "Question {number} / {total}" })`. Les couleurs : `new ExamStyle({ … })`.

  Votre propre écran, objet par objet :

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

  `new Canvas({ width, height, background, items })` : 720 × 720 par défaut, chaque côté pair, de 240 à 720 ; de 1
  à 80 objets (un cercle a un rayon de 1 au moins), dont 4 images et 6 horloges et barres au plus ; 16 000 octets une fois écrit. Les objets : `Text`, `Box`,
  `Circle`, `Image`, `Clock.remaining(seconds, { … })`, `Clock.elapsed({ start, … })`,
  `Bar.remaining(seconds, { … })`, `Bar.elapsed(seconds, { … })`. Une horloge et une barre BOUGENT seules, seconde
  après seconde : rien à renvoyer. `ClockFormat.MINUTES` écrit `00:05`, `ClockFormat.SECONDS` écrit `5 s` (Technas
  dessine l'unité), `ClockFormat.NUMBER` écrit `5` seul ; `alertBelow: 7, alertColor: "#F26D5B"` change la couleur
  sous 7 secondes. Un texte qui peut être long prend `width`, `maxLines` et `minSize` : Technas le met à la ligne, le
  réduit jusqu'à `minSize`, puis le coupe. Ne placez jamais deux textes côte à côte en devinant où finit le premier :
  donnez à chacun sa `width`, ou ancrez l'un en `Align.LEFT` et l'autre en `Align.RIGHT`. Des objets et des constantes
  seulement (`Align`, `Weight`, `Fit`, `ClockFormat`, `Shown`) : un objet nu dans la liste, une option inconnue ou une
  chaîne libre lève une `ReplyError` qui dit quoi écrire. `.canvas()` rend le `Canvas` d'un gabarit, pour copier ses
  `items` dans le vôtre. Essai : `(await bot.testCallSpeech("…", { canShow: true })).say.shown.canvas` ;
  `technas run . --call-speech "…" --can-show` affiche la taille du canevas et son nombre d'objets, jamais ses textes.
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

#### Un menu avec des sous-menus

[Le guide « un menu en 10 lignes »](https://github.com/Technas-Organization/technas-python/blob/main/docs/un-menu-en-10-lignes.md), en Python et en Node. Vous écrivez l'arbre et ce que fait chaque choix ; le même arbre répond aux messages (boutons, ou liste au-delà de 3
choix, sur chaque canal) et aux appels :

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

En appel : chaque choix annoncé dès la touche, `*` pour réécouter, `0` pour revenir, une touche coupe la voix, un au revoir
quand personne ne répond. `afterSilence: 5` : ce choix part tout seul après 5 secondes. Votre fonction rend une chaîne
(suivie du retour au menu), rien (le même menu), un `MenuTree`, un `Reply` ou un `Say`. Chaque règle est un réglage :
`calls: new CallSettings({ spoken: true, silence: 15, readings: 3, repeat: "*", back: "0" })` ; `null` éteint une règle, et
dire son choix (`spoken`) est éteint tant que vous ne le demandez pas. Textes par langue, choix par personne
(`new MenuTree("…", (ctx) => [...])`), vos propres fonctions à côté. `technas menus record . --voice marin --base-url
https://media.example.com/menus` enregistre les menus une fois, réécoute chaque fichier et écrit `menus.json` pour
`Recordings.load(…)` : aucune IA dépensée pour les lire. Pour un appel seul, sans arbre : `Menu` et `MenuChoice`, dans `technas/bot`.

**Inviter à dire le nom du choix** (0.54.0). `new CallSettings({ spoken: true, sayLabels: true })`, ou
`new Menu(…, { sayLabels: true })`, lit « Dites « le bilan », ou faites le 2. » au lieu de « Pour le bilan, faites le 2. ».
Au téléphone, un mot d'une syllabe (« un ») s'entend souvent mal ; un nom, rarement. Les touches et les numéros restent
acceptés. Mettez dans `words` ce que la personne dit vraiment, jamais le même mot pour deux choix :

```js
new Option("Le test", start, { said: "le test à l'oreille", words: ["à l'oreille"] })
new Option("Les deux", both, { said: "les deux", words: ["les deux ensemble"] })
```

`new MenuPhrases({ sayOption: "Dis « {label} », ou tape {key}." })` écrit l'invitation à votre façon. Éteint par défaut.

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
- Avec `calls: Calls.CODE` (ou rien), il va avec `onCallSpeech`. Avec `calls: Calls.AI`, il va seul : notre IA
  répond aux paroles, votre code aux touches, et notre IA dit votre phrase.
- **Une touche, tout de suite** (0.44.0) : `bot.keypad(new Keypad({ maxKeys: 1 }))` (`import { Keypad, KeySound } from "technas/bot"`) :
  la saisie arrive à `onCallKeys` dès cette touche, pour un menu ou un quiz, sans 3 secondes de silence. En français :
  `bot.clavier(new Clavier({ touchesMax: 1 }))`.
- **Une touche est confirmée par un son**, avant l'appel de votre code : `new Keypad({ maxKeys: 1, sound: KeySound.SOFT })` le
  choisit parmi `KeySound.CLICK` (par défaut), `SOFT`, `RISING` et `NONE` (aucun son).
- Une touche peut être un code ou un numéro de carte : n'écrivez jamais `turn.keys` dans le journal. Technas ne les écrit jamais dans le sien.
- Quand `onCallKeys` tombe ou répond trop tard, la voix dit le `fallback`, comme pour `onCallSpeech`.
- `technas run . --call-keys 1234 [--keys-end timeout]`, la même chose avec `technas invoke`, `/keys 1234` dans `technas chat`,
  et `bot.testCallKeys("1234", { end: KeysEnd.TERMINATOR })` dans vos essais. L'essai montre `Caller › [keys] 1234 #`.

**Personas : la personne choisit qui lui parle** (0.46.0).

```js
import { Bot, Persona, Preload, Reply, Voice, Warmth } from "technas/bot";

bot.personas(
  new Persona("camille", "Camille", { tone: "Chaleureuse et patiente.", voice: Voice.CEDAR, pace: 0.8, warmth: Warmth.WARM }),
  new Persona("max", "Max", { tone: "Direct." }),
  { default: "camille" });

bot.onMessage((message, ctx) => (ctx.choosePersona(message.choice)
  ? Reply.text(`C'est noté : ${bot.personaOf(ctx).name}.`)
  : bot.personaQuestion("Qui doit te parler ?")));               // un bouton par persona, une liste au-delà de 3
```

- Technas applique seul la persona de chaque personne : son ton s'ajoute aux consignes de l'IA (à l'écrit, en appel, dans
  `say.live`), sa voix, son débit et sa chaleur font la voix de l'appel. Aucun appel d'IA en plus. 1 à 8 personas.
- Le choix est gardé dans le profil. `ctx.persona` est l'id, `ctx.persona = "max"` le change, `ctx.persona = null` l'oublie. En
  appel, `return bot.personaMenu("Qui doit te parler ?").say()` lit une touche par persona, et `bot.personaForKey(entry.keys)`
  rend la persona de la touche.
- La voix se choisit au décroché : un choix fait en appel vaut dès le suivant. Avec `{ live: true }`, la manière de parler change
  tout de suite (la voix et le débit restent). `manner: "Glacial et courtois."` l'écrit avec vos mots.
- `bot.preload(new Preload("memoire", { by: "eleve" }))` : Technas lit les documents de l'appelant dans cette collection pendant le
  décroché (`by` : le champ qui porte son numéro). `ctx.preloaded("memoire")` rend la liste en appel, ou null : lisez alors `ctx.db`.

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

#### Appels au téléphone

Un bot peut aussi décrocher sur un vrai numéro de téléphone. L'appel arrive dans les quatre mêmes fonctions, et
`call.channel` dit où il a lieu :

```js
bot.onCallStart((call, ctx) => (call.channel === Channel.PHONE      // Channel.WHATSAPP, Channel.TECHNAS_CHAT
  ? new Say("Bonjour, vous êtes bien chez Awa Couture.")
  : new Say("Bonjour !")));
```

- `channel` existe sur `CallStart`, `CallTurn`, `CallKeys` et `CallEnd`. Un Technas plus ancien ne le dit pas : `Channel.WHATSAPP`.
- Rien à déclarer : `new Bot(name, { channels: [Channel.PHONE] })` est refusé, `channels` liste les canaux où l'on ÉCRIT.
- Rien ne peut être écrit à la personne pendant un appel au téléphone : ni texte, ni lien, ni fichier. Dites-le à la
  voix, ou écrivez après l'appel si vous connaissez la personne ailleurs.
- `call.sender` est le numéro de l'appelant, en chiffres, ou `tel-anonyme-…` (suivi d'une empreinte) quand le numéro est masqué.
- Après votre accueil, Technas dit lui-même qu'un assistant automatique parle.
- Les numéros de votre compte : `const { numbers } = await t.phone.numbers.list()` (chacun a `number`, `"+33189310788"`,
  et `mode`, `NumberMode.SHARED` pour un numéro prêté par Technas ou `NumberMode.OWN` pour le vôtre ;
  `import { NumberMode } from "technas/phone"`), ou `technas phone` (`--json` pour les mêmes données). Un Technas qui ne
  sert pas encore les numéros lève `PhoneError` (`not_found`).
- C'est Technas qui attribue un numéro à un compte pour l'instant : aucun appel ne permet d'en demander un. Sans numéro,
  la liste est vide.
- Essai : `bot.testCallStart({ channel: Channel.PHONE })`, pareil sur `testCallSpeech`, `testCallKeys` et `testCallEnd` ;
  `callStartEvent({ channel: Channel.PHONE })` pour `invoke`.

### Répondre tout de suite, revenir plus tard

Certains travaux prennent plus de temps qu'une réponse n'en a (un bilan, une vérification chez un
partenaire). Le bot répond tout de suite et demande à Technas de le rappeler : `ctx.later({ after, data })`
dans une fonction des messages écrits, puis `bot.onDue`. Votre serveur sait prévenir quand il a fini ?
Préférez `ctx.callback`, plus bas.

```js
import { Bot, Reply } from "technas/bot";

const bot = new Bot("bilan", { fallback: "Un conseiller vous répond dans un instant." });

bot.onMessage((message, ctx) => {
  const job = startReport(message.sender);                   // votre serveur lance le travail et donne son identifiant
  ctx.later({ after: 30, data: { job }, key: "bilan" });     // rappel dans 30 s, avec ces données
  return Reply.text("Je m'en occupe, je vous écris dès que c'est prêt.");
});

bot.onDue(async (due, ctx) => {
  const result = await readReport(due.data.job);             // due.data : ce que ctx.later a donné
  if (result === null) {                                     // pas prêt : regarder de nouveau plus tard
    ctx.later({ after: 30, data: due.data, key: "bilan" });  // la même clé : ctx.cancel("bilan") marche encore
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

- **`ctx.later({ after, data, key })`** : `after` est un nombre de secondes, entier, de 5 secondes à 24 heures.
  `data` est un objet, une liste, un texte, ou un objet d'une classe à vous, écrit avec ses propres champs
  comme dans `ToolResult` : 4 096 octets de JSON au plus. 3 appels par réponse. Il marche dans
  `bot.onMessage`, `bot.onMedia`, `bot.onChoice`, les tours d'un appel (`bot.onCallStart`,
  `bot.onCallSpeech`, `bot.onCallKeys`), `bot.onDue` et `bot.onCallback`, et rend le `Later`. Une erreur
  lève à l'appel, jamais au départ de la réponse ; de même `ctx.later` dans un bot sans `bot.onDue`.
- **Une clé le nomme** : un texte court, de 1 à 64 signes parmi `A-Z a-z 0-9 _ . : -`. Un nouveau rappel
  sous la même clé REMPLACE celui qui attend pour cette personne. `ctx.cancel("bilan")` annule ce qui
  attend sous cette clé, `ctx.cancel()` tout ce qui attend pour cette personne (rappels et retours, ce bot
  seulement, 20 clés par réponse). Il marche là où marche `ctx.later` ; l'annulation est lue d'abord, un
  `ctx.later` de la même réponse est donc gardé.
- **`bot.onDue` reçoit un `Due`** : `.data`, `.key`, `.attempt` (1 pour le rappel demandé par un message,
  puis 2, 3…), `.retry`, `.task`, `.canReply`, `.blocked` (`Blocked.WINDOW_CLOSED`,
  `Blocked.HANDED_OVER` ou `null`), `.replyWindow` et `.late` (en secondes), `.origin` (le message qui l'a
  lancé : `.quote(due.origin)` montre la réponse dessous), la personne (`.sender`, `.name`, `.country`),
  et `ctx.state` comme pour un message. Il répond comme `bot.onMessage` : textes, fichiers, choix,
  passage de main, ou rien pour ne rien envoyer. Il peut rappeler `ctx.later`.
- **Si le code échoue, Technas le rejoue 2 fois au plus**, après 30 secondes puis 2 minutes (`due.retry`
  vaut 1 puis 2), et seulement si rien n'est parti : jamais deux fois le même message. Après 3 pannes, le
  rappel est perdu. Écrivez le travail pour qu'on puisse le refaire sans dommage.
- **Une chaîne** (un rappel qui en demande un autre) vit 24 heures et 100 rappels au plus depuis le
  message d'origine. Le délai minimal grandit : 5 secondes jusqu'au 10e, 30 secondes jusqu'au 30e, 60
  secondes ensuite (Technas repousse un délai plus court). Pour abandonner, comptez le temps : gardez
  l'heure de départ dans `data`.
- **Rien ne part quand les 24 h de WhatsApp sont passées ou que votre équipe a la conversation**
  (`due.canReply` vaut `false`, `due.blocked` dit lequel). Le bot tourne quand même, et la mémoire
  (`ctx.state`) est gardée : gardez-y le résultat et donnez-le au prochain message.
- **Pendant un appel vocal aussi** : voir [Garder la personne en ligne](#garder-la-personne-en-ligne).
  Pas dans un outil, `bot.onCallEnd` ni une reprise sur l'IA.
- 3 rappels attendent en même temps par personne et 20 par compte (réglable par Technas pour votre
  compte). Au-delà, le nouveau est refusé, le
  journal du bot le dit, et les messages de la réponse partent quand même.
- Jamais d'attente dans le code : une exécution a 30 secondes au plus.

Essai sans attendre : `const turn = await bot.testMessage("bilan")` donne `turn.later` (ce qui a été
demandé), puis `await bot.testDue(turn.later[0].data)` le joue (`{ attempt: 2, key: "bilan", retry: 1, canReply:
false, blocked: Blocked.HANDED_OVER, state, now }`) et rend `.reply`, `.sent`, `.state`, `.later`,
`.cancelled`. Au terminal :
`technas run . --message "bilan"` affiche le rappel demandé et la ligne qui le joue,
`technas run . --due '{"job": "a1"}' [--attempt 2] [--key bilan]` (aussi sur `technas invoke`, où un rappel demandé
pendant un essai n'est pas gardé). Dans `technas chat`, un rappel se joue tout seul après son délai, et
`/due` le joue tout de suite. `technas init --more` montre un long travail, son annulation, et leurs essais.

### Un serveur qui prévient quand il a fini

Certains serveurs savent prévenir quand leur travail est fini (un document écrit par un partenaire, une
vérification de quelques minutes). Le bot leur donne une adresse de retour avec
`ctx.callback({ expires, data })`, répond tout de suite, et `bot.onCallback` reçoit le résultat.
Choisissez `ctx.later` quand votre serveur ne sait pas prévenir (le bot va voir lui-même),
`ctx.callback` quand il sait.

```js
import { Bot, Reply } from "technas/bot";

const bot = new Bot("document", { fallback: "Un conseiller vous répond dans un instant.", network: ["api.example.com"] });

bot.onMessage(async (message, ctx) => {
  const job = ctx.callback({ expires: 3600, data: { modele: "attestation" }, key: "document" });
  await orderDocument(job.url);                              // dans le corps de votre requête, jamais dans une adresse
  return Reply.text("Je m'en occupe, je vous envoie votre document dès qu'il est prêt.");
});

bot.onCallback((result, ctx) => {
  if (result.expired) {                                      // personne n'a appelé l'adresse à temps
    return Reply.text("Cela n'a pas abouti. Réessayez plus tard.");
  }
  if (!result.canReply) {                                    // rien ne peut partir : le garder pour le prochain message
    ctx.state.document = result.body.lien;
    return undefined;
  }
  return Reply.text(`Votre document est prêt : ${result.body.lien}`);
});

export const handle = bot.handle;
```

Ce que le serveur de votre partenaire envoie, une fois, avant que l'adresse expire :

```
POST https://bot.technas.fr/fonctions/retours/hUE_…        (job.url)
Content-Type: application/json

{"lien": "https://example.com/d.pdf"}
```

| Technas répond | Quand |
|---|---|
| `202` `{"ok": true}` | pris : `bot.onCallback` est appelé avec ce corps |
| `400` | le corps n'est pas du JSON : l'adresse attend toujours |
| `401` | une adresse signée (`signed: true`) sans sa bonne signature |
| `403` | l'appel n'est pas arrivé jusqu'à Technas : Cloudflare refuse `urllib` de Python sans `User-Agent` à lui. Envoyez un nom à vous |
| `404` | adresse inconnue, expirée, annulée ou déjà servie (la même réponse dans tous les cas) : ne pas réessayer |
| `413` | le corps pèse plus de 16 Ko |
| `429` | trop d'appels (10 par minute et par adresse) : attendre `Retry-After` |
| `503` | Technas ne peut pas le prendre maintenant : attendre `Retry-After` |

Gardez `job.url` comme un secret : qui le connaît peut déposer un résultat, une seule fois, jusqu'à son
expiration, et seulement au code de ce bot (jamais à la personne).

En option, le corps peut être signé : `ctx.callback({ …, signed: true })` donne aussi `job.secret`, et le
serveur de votre partenaire ajoute `X-Technas-Signature: sha256=<hex du HMAC-SHA256 du corps brut, clé
job.secret>`. En Python :

```python
import hashlib, hmac, json, urllib.request

body = json.dumps({"lien": "https://example.com/d.pdf"}).encode()
signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
urllib.request.urlopen(urllib.request.Request(url, data=body, method="POST", headers={
    "Content-Type": "application/json", "X-Technas-Signature": signature,
    "User-Agent": "my-server/1.0"}))
```

En Node :

```js
import { createHmac } from "node:crypto";

const body = JSON.stringify({ lien: "https://example.com/d.pdf" });
const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
await fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json", "X-Technas-Signature": signature } });
```

`await callbackSignature(job.secret, body)` (dans `technas/bot`) donne la même valeur, pour vos essais.

- **`ctx.callback({ expires, data, key, signed })`** rend un `Callback` : `.url`, `.expires`, `.data`,
  `.key`, `.signed`, `.secret` (`null` sans signature). `expires` est un nombre de secondes entières, de 30 secondes à 24 heures (3600
  s'il manque) ; `data` pèse 4 096 octets de JSON au plus, rendu dans `result.data`. 2 appels par
  réponse. Il marche dans `bot.onMessage`, `bot.onMedia`, `bot.onChoice`, les tours d'un appel,
  `bot.onDue` et `bot.onCallback`. Une erreur lève à l'appel ; de même `ctx.callback` dans un bot sans
  `bot.onCallback`.
- **L'adresse est le secret** : dans un corps, jamais dans une adresse. `console.log(job)`,
  `JSON.stringify(job)` et `ctx.log` l'écrivent `…/***`, et ne montrent jamais `job.secret`. `key` marche
  comme pour `ctx.later` : une nouvelle adresse sous la même clé remplace l'ancienne (qui rend alors
  `404`), `ctx.cancel(key)` l'annule.
- **Un seul appel par adresse.** Un second reçoit `404`. Personne n'a appelé avant l'expiration :
  `bot.onCallback` est appelé une fois avec `result.expired` (`result.body` vaut `null`).
- **`bot.onCallback` reçoit un `CallbackResult`** : `.body` (le JSON reçu, ou `null`), `.data`,
  `.key`, `.expired`, `.received`, `.expires`, `.attempt`, `.retry`, `.canReply`, `.blocked`, `.replyWindow`,
  `.origin`, la personne, et `ctx.state`. Il répond comme `bot.onDue`, ou rien pour ne rien envoyer, et
  peut rappeler `ctx.later`, `ctx.callback` et `ctx.cancel`. Si le code échoue, il est rejoué comme un
  rappel (`result.retry`, le corps reçu est gardé).
- **Rien ne part quand les 24 heures de WhatsApp sont passées ou que votre équipe a la conversation**
  (`result.canReply` vaut `false`) : `ctx.state` est gardé.
- 3 adresses attendent en même temps par personne et 20 par compte (réglable par Technas pour votre
  compte) ; l'adresse expire dans les 24 heures de sa chaîne. Au-delà, la nouvelle est refusée, le
  journal du bot le dit, et les messages de la réponse partent quand même.

Essai sans serveur : `const turn = await bot.testMessage("document")` donne `turn.callbacks` (sur cette
machine, l'adresse est sur `example.com`), puis `await bot.testCallback({ lien: "…" }, { data:
turn.callbacks[0].data })` joue l'appel (`{ expired: true, key, retry, canReply: false, state }`) et rend `.reply`,
`.sent`, `.state`, `.later`, `.callbacks`. Au terminal :
`technas run . --callback '{"lien": "…"}' --data '{"modele": "attestation"}'`, ou `--callback --expired`
(aussi sur `technas invoke`). Dans `technas chat`, `/callback CORPS_JSON` joue l'appel et `/callback` seul
l'expiration.

### Savoir ce qu'est devenu un message : `.track`, `bot.onStatus`

Meta dit si un message est parti, arrivé, lu ou en échec. Demandez-le sur les réponses qui comptent :
`.track(cle)`, et `bot.onStatus` apprend ce qu'est devenu le DERNIER message de cette réponse.

```js
import { Bot, Reply, StatusKind } from "technas/bot";

const bot = new Bot("quiz", { fallback: "Un souci, réessayez." });

bot.onMessage((message, ctx) => Reply.text("Question 1 : combien font 3 × 4 ?").track("q1"));

bot.onStatus([StatusKind.READ, StatusKind.FAILED], (status, ctx) => {   // ceux-là seulement : moins d'appels
  if (status.read) ctx.state.luA = status.at.getTime();                 // le temps de réflexion part d'ici, quand il vient
  else if (status.failed) ctx.log("q1 n'est pas arrivée :", status.errorCode);
});

export const handle = bot.handle;
```

- **`read` peut ne jamais venir** : une personne qui a coupé les confirmations de lecture envoie
  `delivered`, jamais `read`. Ne l'attendez jamais, n'en faites jamais une condition : mesurez depuis
  `status.sentAt` quand il manque.
- **`Status`** : `.kind` (`StatusKind.SENT`, `DELIVERED`, `READ`, `FAILED`), `.key`, `.messageId`,
  `.at` (quand Meta l'a vu, une `Date`), `.sentAt`, `.errorCode` et `.errorTitle` (sur `FAILED`), `.read`,
  `.failed`, la personne. Chaque statut vient une fois, dans l'ordre où Meta les envoie (pas toujours
  parti, arrivé, lu).
- **Il ne répond rien** : la fonction ne rend rien et ne peut que changer `ctx.state`.
- `.track(cle)` marche sur les réponses de `bot.onMessage`, `bot.onDue` et `bot.onCallback` ; une clé
  fait 1 à 64 signes parmi `A-Z a-z 0-9 _ . : -`. Sans `bot.onStatus`, `.track` lève quand la réponse
  part. `bot.onStatus` demande `bot.onMessage`. Sans statut nommé (`bot.onStatus(fonction)`), les quatre
  viennent.
- **`ctx.replyWindowUntil`** : dans un message, un rappel, un retour ou un statut, jusqu'à quand un
  message libre peut encore partir vers cette personne (une `Date`), `null` une fois fermée.
  `due.replyWindow` dit toujours les secondes qui restent.

L'essayer sans réseau : `(await bot.testMessage("…")).reply.tracked` est la clé, puis
`await bot.testStatus(StatusKind.READ, { key: "q1" })` joue un statut (`at`, `sentAt`, `errorCode`,
`state`…) et rend `.state`, `.logs` et `.wire`. Au terminal : `technas run . --status read --key q1`
(aussi sur `technas invoke`).

### Tous les jours à 8 h, chaque lundi : `bot.onSchedule`, `ctx.send`

Le bot fait quelque chose à heure fixe, sans que personne n'écrive : un relevé, le ménage de `ctx.db`,
un message aux inscrits. (Une suite au message d'UNE personne : `ctx.later`.)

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

- **Plannings** : `Schedule.daily({ at: TimeOfDay.at(8) })`, `Schedule.weekly(Weekday.MONDAY, { at:
  TimeOfDay.at(9) })`, `Schedule.monthly(1, { at: TimeOfDay.at(7) })` (1 à 28), `Schedule.hourly({
  minute: 30 })`, `Schedule.cron("0 8 * * 1-5", { timezone: Timezone.AFRICA_LOME })` (cinq champs,
  nombres seulement, 0 ou 7 = dimanche). Sans `timezone` : celui du bot. `schedule.nextRuns({ count:
  3 })` donne les prochaines heures. Un planning mal écrit lève `ScheduleError` dès sa construction.
- **Le nom d'une tâche** est `{ name }`, ou celui de la fonction quand elle en a un
  (`bot.onSchedule(schedule, async function morning(run, ctx) { … })`) : 1 à 32 signes `a-z 0-9 _`.
  `bot.schedules` les liste.
- **`ScheduledRun`** : `.name`, `.scheduled` (un `LocalTime` dans le fuseau de la tâche : `.hour`,
  `.isoDate`, `.date`), `.late` (une `Duration`), `.retry`, `.id` (le même pour les essais d'une
  exécution). La fonction ne rend rien. `ctx.db`, `ctx.settings` et les secrets marchent ; `ctx.state`
  non (personne derrière) : gardez ce qu'il faut dans `ctx.db`.
- **Écrire depuis une tâche : seulement dans la fenêtre de 24 h.** `ctx.send(numero, reply)` (chiffres
  avec l'indicatif, un message par personne et par exécution, jamais `Reply.handoff`) ne part QUE vers
  une personne qui a écrit à ce compte il y a moins de 24 h, depuis le numéro où elle a écrit. Au-delà,
  WhatsApp exige un modèle approuvé par Meta, que les bots hébergés n'envoient pas encore : rien ne
  part, et `technas logs` les compte, sans leurs numéros.
- Technas joue chaque exécution **une seule fois**, quel que soit le nombre de ses serveurs ; une
  exécution en échec est rejouée 2 fois (30 s puis 2 min, `run.retry`), puis perdue ; une exécution
  manquée de plus d'une heure n'est pas rattrapée. Chaque exécution s'écrit dans `technas logs`
  (`schedule.run`) et compte comme un appel du bot, facturé comme les autres.
- **Limites** : 5 tâches par bot, 15 minutes au moins entre deux exécutions d'une tâche (sinon
  `bot.onSchedule` lève), 50 personnes par exécution (`ctx.send` lève au-delà).
- **Essais** : `await bot.testSchedule("morning")` rend `.run`, `.sends`, `.logs` et `.wire` (`{ at,
  retry, late }`) ; `technas run . --schedule morning` la joue ici (`--schedule` seul : la seule tâche
  du bot) ; `technas invoke mon_bot --schedule morning` la joue en production tout de suite, sans
  déplacer la prochaine.

### Des réglages changés sans redéployer : `Setting`, `ctx.settings`

Une valeur que le propriétaire change depuis le terminal ou la Console, lue par le code à chaque
événement : ni nouvelle version, ni déploiement.

```js
import { Bot, Reply, Setting } from "technas/bot";

const bot = new Bot("anglais", { settings: [
  new Setting("images", { choices: ["noir_et_blanc", "couleur"], default: "noir_et_blanc", description: "Les images du test" }),
  new Setting("questions", { default: 20 }),                // un nombre : son type est celui du défaut
] });

bot.onMessage((message, ctx) => {
  const couleur = ctx.settings.images === "couleur";        // toujours la valeur posée, sinon le défaut
  const nombre = ctx.settings.get("questions", 20);
  return Reply.text(`${nombre} questions, images ${couleur ? "en couleur" : "en noir et blanc"}.`);
});

export const handle = bot.handle;
```

```bash
technas settings list anglais                 # chaque réglage : type, choix, défaut, valeur actuelle
technas settings set anglais images couleur   # l'événement suivant la porte
technas settings unset anglais images         # retour au défaut
```

- **Déclaré, puis posé** : `new Setting(nom, { default, choices, description })`. Le type est celui
  du défaut (un texte, un nombre, `true`/`false`) ; `choices` liste les valeurs permises. Technas
  vérifie chaque valeur contre la version en service : un réglage inconnu ou une valeur hors liste est
  refusé (`invalid_function`) et rien ne change. Une valeur qu'une nouvelle version ne permet plus rend
  le défaut.
- **Chaque événement les porte** : messages, choix, fichiers, outils, appels, reprises de l'IA,
  rappels, retours, accusés. `ctx.settings` est un `Settings` gelé : `ctx.settings.images`, ou
  `ctx.settings.get("images", "noir_et_blanc")` (la seconde valeur pour un réglage que le bot ne déclare
  pas), `ctx.settings.has("images")`. Un réglage ne peut pas s'appeler `get`, `has` ni `constructor`.
- **Ce n'est pas un secret** : un réglage se voit dans la Console et dans `technas settings list`.
  Une clé va dans `technas secrets set`.
- Depuis le code : `t.functions.settings.list(nom)`, `.set(nom, "images", "couleur")`,
  `.unset(nom, "images")`, `.put(nom, { images: "couleur", questions: null })` (`null` : le défaut),
  qui rendent les réglages (`name`, `type`, `choices`, `default`, `value`, `isSet`). Dans la Console :
  une ligne par réglage de chaque bot hébergé.
- 20 réglages par bot, 20 choix chacun, un texte de 500 signes au plus.

Essai sans réseau : `await bot.testMessage("…", { settings: { images: "couleur" } })` (chaque
`bot.test…` prend `settings` ; un réglage inconnu ou une valeur hors liste lève `SettingError`). En
commande : `technas run . --message "…" --setting images=couleur` (aussi sur `technas chat`).

### Ce que le bot garde d'une personne : `ctx.profile`

`ctx.state` est la mémoire d'une conversation, oubliée un jour après le dernier message. `ctx.profile` est
ce qui doit rester : le niveau d'un élève, sa langue, son choix de rappel. Un objet par personne et par
bot, sans date de fin, que le code change sur place.

```js
bot.onMessage((message, ctx) => {
  const langue = ctx.profile.get("langue", "fr");          // ce que le bot a gardé de CETTE personne
  if (message.text === "B1") ctx.profile.niveau = "B1";     // gardé dès que le gestionnaire rend la main
  if (message.text === "oublie-moi") ctx.profile.clear();   // effacé
  return Reply.text(`Niveau ${ctx.profile.get("niveau", "à tester")}, en ${langue}.`);
});
```

- **Gardé seulement s'il a changé**, quand le gestionnaire rend la main. 4 096 octets de JSON au plus :
  au-delà, `ProfileError` donne la taille et la limite. Chaque événement qui a une personne le porte
  (messages, choix, fichiers, outils, appels, étapes de l'IA, rappels, retours, accusés) ; une requête
  web n'en a pas.
- `get` et `clear` sont des méthodes : `JSON.stringify` et `Object.keys` les laissent de côté, et une clé
  nommée `get` ou `clear` lève `ProfileError`. `ctx.profile = { niveau: "B1" }` remplace tout.
- **Pas pour des données sensibles** : ni santé, ni mot de passe, ni numéro de carte. Un niveau, une
  langue, un choix ; le reste dans votre propre base.
- **Ce que la personne peut demander** : ce que vous gardez d'elle, et d'être oubliée. Par numéro, jamais
  une liste de tout le monde :

```bash
technas profile get anglais +22890000000      # ce que ce bot garde de cette personne
technas profile delete anglais +22890000000   # l'oublier dans ce bot
technas profile export +22890000000           # ce que CHAQUE bot de l'app garde d'elle
technas profile erase +22890000000            # l'oublier partout
```

- Depuis le code : `t.functions.profiles.get(nom, numero)`, `.delete(nom, numero)`, `.export(numero)`
  (`{ bot: profil }`), `.erase(numero)` (les bots qui gardaient quelque chose). Dans la Console : la même
  recherche par numéro. Le profil part aussi avec le bot (`technas remove`).

Essai sans réseau : `const turn = await bot.testMessage("B1", { profile: { langue: "en" } })`, puis
`turn.profile` (chaque `bot.test…` prend `profile` et son résultat porte `.profile`). En commande :
`technas run . --message "B1" --profile '{"langue": "en"}'` ; le profil est gardé dans
`.technas/profile.json` pour le run suivant (`--profile '{}'` repart de zéro).

### Les documents d'un bot : `ctx.db`

`ctx.profile` garde quelques valeurs courtes par personne. Pour une liste qui grandit (chaque test d'un élève,
chaque réponse, chaque commande), le bot garde des documents dans sa propre base, tenue par Technas :

```js
import { Bot, Reply } from "technas/bot";
import { Desc, Gte, Push, Set, Where } from "technas/db";

bot.onMessage(async (message, ctx) => {
  const seances = ctx.db.collection("seances");
  await seances.insert({ eleve: message.sender, type: "test", note: 15 }, { ttlDays: 7 });   // partie après 7 jours
  const lesMiennes = await seances.find(new Where({ eleve: message.sender }), { sort: new Desc("created_at"), limit: 20 });
  const reussies = await seances.count(new Where({ eleve: message.sender, note: new Gte(10) }));
  await seances.update(new Where({ id: lesMiennes[0].id }), new Set({ revue: true }), new Push({ notes: "revu" }));
  return Reply.text(`${lesMiennes.length} séances, ${reussies} réussies.`);
});
```

- **Des objets, pas des opérateurs** : `new Where({ champ: valeur })`, `Gt`, `Gte`, `Lt`, `Lte`, `Ne`, `In`, `NotIn`,
  `Exists`, `new Or(…)` ; `niveau__nom: "B1"` désigne un champ dans un champ ; `new Where({ id: doc.id })` un
  document ; `sort: new Asc(…)` ou `new Desc(…)` (`"created_at"` : l'ordre où ils ont été gardés) ; `limit` (100 au
  plus), `skip` ; `Set`, `Unset`, `Inc`, `Push`. `insert`, `find`, `first`, `get`, `count`, `update`, `delete`
  (`new Where()` : tous), `drop` ; `ctx.db.collections()`. Dans un fichier qui se sert aussi du `Set` de
  JavaScript : `import { Set as SetFields } from "technas/db"`.
- **Avec `await`** : chaque appel est un aller-retour rapide vers Technas.
- **Un document** est un objet, ou une instance d'une classe à vous (`doc.to(Seance)` la rend), 32 Ko de JSON au
  plus ; `id` est la seule clé interdite. Un `Document` se lit avec `doc.id`, `doc.get("note")`, `doc.data`,
  `doc.createdAt`, `doc.expiresAt`. `ttlDays` lui donne une durée de vie ; sans, il reste jusqu'à son effacement.
- **Bornes** : 20 collections par bot, 10 000 documents par collection, et le quota du compte (octets gardés et
  opérations du jour). Une faute est refusée par `QueryError` avant tout appel ; `DocumentTooLarge`, `LimitReached`,
  `QuotaExceeded`, `DatabaseUnavailable` disent ce qui s'est passé, `DatabaseNotAvailable` que le tour n'a pas de base.
- **Cloisonnée** : le bot ne voit jamais l'adresse ni le mot de passe de la base, et aucun autre bot ne lit ses
  documents. Chaque document écrit pendant le tour d'une personne lui est rattaché : `await ctx.db.forgetPerson()`
  efface tout ce qu'elle a laissé dans le bot, en un appel. Retirer le bot retire ses documents.

`technas run` et `technas chat` donnent au bot une base sur cette machine, gardée d'un essai à l'autre dans
`.technas/` (`rm .technas/db.*` repart de zéro). Dans vos tests : tous les `bot.test…` partagent `bot.testDb`, une base en mémoire aux mêmes règles
(`await bot.testDb.collection("seances").count()`, `bot.testDb.clear()`, `bot.testDb.now` avance son horloge). Le
module voyage avec le bot dans l'archive, comme `technas/bot`. Un bot déployé avant 0.38.0 se redéploie pour se
servir de `ctx.db`.

### Un cache et une base SQL : `ctx.db.cache`, `ctx.db.sql`

```js
if (await ctx.db.cache.incr(`minute:${message.sender}`, 1, { ttl: 60 }) > 5) {     // 5 messages par minute
  return Reply.text("Un instant, s'il te plaît.");
}

const { sql } = ctx.db;
await sql.execute("create table if not exists commandes (client text, total int)");
await sql.execute("insert into commandes (client, total) values (:client, :total)", { client: message.sender, total: 12 });
const top = await sql.query("select client, sum(total) as t from commandes group by client order by t desc", null, { limit: 10 });
await sql.transaction((tx) => {                                   // tout ou rien
  tx.execute("update stock set n = n - 1 where article = :article and n > 0", { article: "tee" });
  tx.execute("insert into commandes (client, total) values (:c, :t)", { c: message.sender, t: 15 });
});
```

- `ctx.db.cache` (`Cache`) : `get(cle, defaut)`, `set(cle, valeur, { ttl, onlyIfAbsent })`, `delete`,
  `incr(cle, de, { ttl })`, `lock`, `unlock`, `ttl`. `ttl` est en secondes. Tout expire (un jour par défaut, 30 au
  plus) ; 64 Ko par valeur, 10 000 clés vivantes par bot.
- `ctx.db.sql` (`Sql`) : PostgreSQL, un schéma et un rôle par bot, que personne d'autre ne lit. `query` rend des
  `Rows` (un tableau d'objets, avec `.columns`, `.truncated`, `.first()`, `.scalar()`), `execute` le nombre de
  lignes changées, `transaction((tx) => …)` met des instructions en file dans une `Transaction` et les envoie
  ensemble (elle rend les `Rows` de chacune), `tables()` les tables. Valeurs en paramètres (`:nom`), une
  instruction par appel (SELECT, WITH, INSERT, UPDATE, DELETE, CREATE/ALTER/DROP TABLE, INDEX, VIEW), 2 s et
  1 000 lignes au plus, 50 tables ; place et requêtes du jour comptées sur le compte, visibles dans la Console.
  Ouvert compte par compte.
- Essais : `bot.testDb.cache` et `bot.testDb.sql`. Le SQL des essais tourne sur le SQLite de Node, en mémoire :
  il demande Node 22.13 ou plus (`await MemoryDatabase.sqlAvailable()` ; avant, `bot.testDb.sql` lève
  `DatabaseNotAvailable` et le dit), et la syntaxe propre à PostgreSQL s'essaie chez Technas. Une fois déployé,
  `ctx.db.sql` marche sur tout Node.

### La conversation : `ctx.history` (0.63.0)

```js
import { Author, Entry } from "technas/db";

bot.onMessage(async (message, ctx) => {
  const avant = await ctx.history.read({ limit: 20 });           // des Entry, la plus ancienne d'abord
  const texte = await monModele(avant, message.text);
  await ctx.history.add(Entry.user(message.text), Entry.assistant(texte));
  return Reply.text(texte);
});
```

- `ctx.history` (`History`) garde ce que la personne et le bot se sont dit, pour CETTE personne et CE bot : un autre
  bot ne le lit pas, et le bot ne lit pas la conversation d'une autre personne. Pour un bot qui parle à son propre
  modèle, ou qui a besoin de ce qui s'est dit avant (`await ctx.history.last(Author.ASSISTANT)`,
  `await ctx.history.isEmpty()` pour une personne qu'il n'a jamais vue).
- `read({ limit })`, `last(author)`, `isEmpty()`, `add(...entries, { keep, ttl })` (un seul appel : deux messages
  arrivés ensemble ne perdent rien), `replace(entries)` (un résumé à la place d'un long échange), `clear()`. Une
  `Entry` a `author` (`Author.USER`, `Author.ASSISTANT`), `text` et `at`.
- Une fenêtre glissante, pas une archive : les 50 dernières entrées restent (`keep` : 200 au plus), 7 jours après la
  dernière écriture (`ttl` en secondes : 30 jours au plus). Une entrée fait 16 000 signes au plus, un appel 50 entrées
  au plus : au-delà l'appel est refusé (`DocumentTooLarge`, `QueryError`), rien n'est coupé. Un tour que personne n'a
  écrit (`bot.onSchedule`) n'en a pas : `NoConversation`.
- Le cache gagne ce qui va avec : `const lock = await ctx.db.cache.acquire("rapport", { ttl: 15 })` rend un `Lock` que
  seul son propriétaire rend (`lock.acquired`, `await lock.release()`, `lock.keep()`), `await ctx.db.cache.withLock(
  "rapport", travail, { busy })` joue `travail` sous le verrou puis le rend, `incr(cle, 1, { ttl: 60, renew: true })`
  fait repartir la durée d'un compteur à chaque appel, `ctx.db.cache.scoped(`personne:${message.sender}:`)` range
  chaque clé sous un préfixe.
- Essais : `await bot.testDb.historyOf("22890000000").read()`. Un bot déployé avant 0.63.0 se redéploie pour s'en servir.

### Un graphe : `ctx.db.graph`

Un graphe par bot, dans la même base PostgreSQL que `ctx.db.sql` et sous le rôle du bot, ouvert avec elle.

```js
const g = ctx.db.graph;
await g.mergeNode("Eleve", message.sender, { niveau: "B1" });
await g.mergeEdge(["Eleve", message.sender], "A_REVISE", ["Mot", "breakfast"], null, { inc: { fois: 1 } });
const amis = await g.neighbors(["Eleve", message.sender], "CONNAIT", { depth: 2 });     // Node : .key, .props, .depth
const route = await g.shortestPath(["Lieu", "Lomé"], ["Lieu", "Kara"], "ROUTE");        // Path de Node, .edges
```

Pas de langage de requête : profondeur 6, 1 000 nœuds rendus, 100 000 nœuds et 500 000 liens par bot. Aussi `node`,
`nodes`, `deleteNode`, `deleteEdge`, `count`. En essai, `bot.testDb.graph` tourne en mémoire avec les mêmes bornes.

### Vendre des crédits : `ctx.credits`

`technas/credits` tient un solde de crédits par personne, prend le prix d'une activité avant qu'elle commence, et vend
des paquets par Technas Pay :

```js
import { Bot, Reply } from "technas/bot";
import { Credits, Free, Pack } from "technas/credits";
import { Customer } from "technas/pay";

const bot = new Bot("prof", { sdk: true, timeout: 20 });

bot.credits(new Credits({
  prices: { lesson: 5, exam: 60 },
  packs: [new Pack(100, { cfa: 500, eur: 0.99 }), new Pack(1000, { cfa: 3500, eur: 6.99 })],
  free: [Free.first("lesson", 20)],
}));

bot.onMessage(async (message, ctx) => {
  const pack = ctx.credits.packOf(message.choice);                      // un paquet choisi : le lien de paiement
  if (pack) return ctx.credits.checkout(pack, { pay: ctx.technas.pay, customer: new Customer({ email: "awa@example.com", name: "Awa" }) });
  if (message.choice === "credits_buy") return ctx.credits.packsReply();
  for (const reference of Object.keys(ctx.credits.pending())) {         // un lien payé entre-temps ?
    const paid = await ctx.technas.pay.payments.getByReference(reference);
    ctx.credits.settle(reference, paid.status, paid.amount, paid.currency);
  }
  const charge = ctx.credits.charge("lesson");                          // AVANT l'activité
  if (!charge.ok) return charge.reply;
  return Reply.text(`Voici ta leçon. Leçons offertes restantes : ${ctx.credits.freeLeft("lesson")}`);
});

export const handle = bot.handle;
```

- `ctx.credits.charge(activité)` prend une gratuité s'il en reste, sinon le prix. `charge.ok` faux : rien n'est pris,
  et `charge.reply` est prête à envoyer (prix, solde, bouton « Acheter des crédits »). `charge.refund()` rend une
  seule fois.
- `Free.once`, `Free.first(activité, nombre)`, `Free.daily` et `Free.monthly` ; `ctx.credits.freeLeft(activité)` dit
  ce qu'il reste. `ctx.credits.grant(30, "bienvenue", "bienvenue-1")` offre des crédits, une fois par référence.
- `checkout` est le seul appel à attendre. Mobile money dans la zone franc CFA, carte en euros ailleurs. Les crédits
  n'arrivent qu'avec `settle`, une fois, quand le paiement est `completed` au montant demandé.
- Le réglage `credits_prix` change les prix sans redéployer (`lesson=5 exam=60`). Avec `messages: { exam: 84 }` (les
  bulles qu'envoie une activité), son prix est relevé dans le pays de la personne pour couvrir ses messages WhatsApp ;
  `pays=non` dans le réglage coupe ce plancher.
- Le solde finit 365 jours après le dernier achat (`validityDays`, 0 pour jamais). Il vit dans `ctx.profile`, sous
  `_cr`, comme l'écrit le SDK Python. Deux tours de la même personne au même moment partagent ce profil : le dernier
  fini l'emporte ; ne lancez donc pas `charge` dans deux fonctions à la fois pour une personne.
- Phrases en français, anglais, espagnol et allemand : `new Credits({ language: Language.EN })`, ou `charge(…, { language })`.
- **Un seul solde pour les messageries reliées** (0.74.0) : avec `bot.linkAccounts()`, une personne qui a relié WhatsApp,
  Telegram… retrouve UN solde sur toutes, sans rien changer à votre code. Pendant 24 heures après la liaison (le temps
  du bouton « Ce n'est pas moi » de Technas), chaque messagerie garde son solde ; ensuite elle le verse au compte
  (`ctx.db`, collection `credits_accounts`, un document par compte, mises à jour atomiques) et toutes lisent et
  dépensent les mêmes crédits. Une messagerie qui quitte le compte repart de zéro : ce qu'elle a versé reste au compte.
  Base muette : rien n'est perdu, l'écart attend dans le profil. Gratuités, journal et liens de paiement restent ceux
  de chaque messagerie. Lisez `ctx.credits.shared` et `ctx.credits.sharedFrom` ; `balanceText()` le dit à la personne.
  Dans `bot.onAccountChange`, `ctx.credits.accountChanged(change)` fait partir les 24 heures de l'entrée dans le compte
  (facultatif). `new Credits({ shared: false })` garde un solde par messagerie. Les méthodes de `ctx.credits` restent
  synchrones : le bot attend `ctx.credits.sync()` avant chaque gestionnaire et `ctx.credits.flush()` après (à appeler
  vous-même seulement pour un `CreditsView` construit hors d'un bot). Un bot qui tient son propre solde utilise la même
  brique : `new AccountBalance("ma_collection")` (`follow`, `gather`, `settle`, voir `credits.mjs`).

### Un fichier que le bot fabrique : `ctx.media.put`

Un bot n'envoie un fichier que par une adresse `https://`, et un audio synthétisé n'est que des octets.
`ctx.media.put` garde le fichier quelques jours et rend son lien :

```js
import { Bot, Reply } from "technas/bot";
import { FileType } from "technas/files";

const bot = new Bot("ecoute", { sdk: true, timeout: 20 });

bot.onMessage(async (message, ctx) => {
  const { audio } = await ctx.technas.speech.synthesize({ text: "Écoute bien : le passé composé." });
  const lien = await ctx.media.put(audio, { contentType: FileType.MP3, ttlDays: 3 });
  ctx.log("gardé", lien.size, "octets pour", lien.creditsCharged, "crédits");    // jamais le lien lui-même
  return Reply.audio(lien);
});

export const handle = bot.handle;
```

- Le lien **est** l'adresse (un `StoredFile`) : il se donne à `Reply.audio(…)`, `Reply.image(…)`,
  `new Say(…).audio(…)`. `lien.url` est la chaîne simple. Il dit aussi `lien.expiresAt`, `lien.size`,
  `lien.contentType` et `lien.creditsCharged`.
- **Borné** : 5 Mo par fichier ; `FileType.MP3`, `OGG`, `PNG` ou `JPEG`, vérifié sur le contenu lui-même ;
  1 à 7 jours (3 par défaut), après quoi le fichier et son lien disparaissent ; un quota de fichiers par bot et
  par jour.
- **Payé** en crédits d'IA du compte, comme `llm` et la voix. Sans crédits : `NoCreditsForFile`, et rien n'est
  gardé.
- Erreurs, toutes des `FileError` : `FileTooLarge`, `UnsupportedFileType`, `FileQuotaExceeded`, `NoCreditsForFile`,
  `FilesUnavailable`, `FilesNotAvailable`.
- Le lien ouvre le fichier sans clé : ne l'écrivez jamais dans un journal.

Dans vos essais rien ne sort de la machine : `bot.testFiles.stored` liste ce que les tours ont gardé, et
`bot.testFiles.dataOf(lien)` rend les octets. Un bot déployé avant 0.43.0 se redéploie pour se servir de `ctx.media`.

### Garder la personne en ligne

Une vérification prend quelques secondes chez votre serveur, et la personne est au téléphone. Demandez
`ctx.later` (ou `ctx.callback`) dans `bot.onCallStart`, `bot.onCallSpeech` ou `bot.onCallKeys`, et
dites que vous regardez : la personne attend en ligne, et la voix dit le résultat.

```js
import { Reply, Say } from "technas/bot";

bot.onCallKeys((turn, ctx) => {
  ctx.later({ after: 5, data: { commande: turn.digits } });   // rappel dans 5 s
  return new Say("Je regarde votre commande, restez en ligne.");  // la voix le dit : rien d'autre ne le dira
});

bot.onDue(async (due, ctx) => {
  const number = due.data.commande;
  const state = await readOrder(number);
  // La même Reply pour les deux cas. Encore en ligne (due.onCall) : la voix dit le texte, et le lien
  // part par message. L'appel est fini : les deux sont écrits.
  return Reply.text(`Votre commande ${number} est ${state}. Je vous envoie le suivi par message.`)
    .link("Suivre ma commande", { button: "Ouvrir", url: `https://example.com/c/${number}` });
});
```

La règle exacte :

- **L'appel est encore ouvert** à l'échéance : `due.onCall` vaut `true` (`due.channel === Channel.CALL`,
  `due.callId` est l'`id` de l'appel). La voix DIT les textes de ce que vous rendez (600 signes au
  plus, en une phrase) ; ses liens, fichiers et choix partent par message, si les 24 heures de WhatsApp
  sont ouvertes. Un passage de main à la fin (`Reply.handoff(…)`, `new Say(…).handoff()`) finit l'appel
  et prévient votre équipe ; `new Say(…).hangup()` raccroche après la phrase. Un `Say` marche aussi,
  avec ses `.text(…)`, `.link(…)` et fichiers.
- **L'appel est fini, ou la voix ne peut pas le dire** : la même réponse part par écrit sur WhatsApp, si
  les 24 heures sont ouvertes (c'est le dernier message de la personne qui les ouvre, pas l'appel) ;
  sinon rien ne part, et `ctx.state` est gardé. `due.onCall` vaut alors `false` : un `Say` est refusé,
  rendez une `Reply`.
- **Votre code est appelé UNE fois**, où que parte la réponse (sauf panne : il est alors rejoué, voir plus haut).
- **Rien ne dit à la personne d'attendre** : dites-le vous-même dans le tour qui demande le rappel
  (`new Say("Je regarde, restez en ligne.")`), et gardez un délai court (quelques secondes).
- `bot.onCallback` suit la même règle (`result.onCall`).

Pour l'essayer : `await bot.testDue({ commande: "42" }, { channel: Channel.CALL })` rend `.say` (ce que
dit la voix) et `.reply` (ce qui part par message) ; `await bot.testCallKeys("42")` rend `.later`. Au
terminal : `technas run . --due '{"commande": "42"}' --channel call` (sur cette machine seulement : un
essai chez Technas part toujours par écrit).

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
| `message.channel` | Où la personne a écrit : `Channel.WHATSAPP`, sauf si le bot en déclare d'autres. Voir « Instagram et Messenger » juste après |
| `await bot.testMedia("./photo.jpg", { caption: "Ma facture" })` | Joue dans vos essais un message qui porte un fichier de votre poste ; `testMessage("Oui", { replyTo: "wamid.1" })`, `testMessage("", { location: { latitude: 6.13, longitude: 1.22 } })`, `testMessage("", { mediaRefused: MediaRefused.TOO_LARGE })` |

#### Instagram et Messenger

```js
const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM, Channel.MESSENGER] });
```

Cette ligne est tout le changement : les messages privés du compte Instagram et de la page Facebook arrivent aux
mêmes `bot.onMessage`, `bot.onMedia` et `bot.onChoice`, et le même `Reply` y répond. Sans `channels` : WhatsApp
seul, comme avant. Technas ouvre ces canaux compte par compte ; avant cela, `technas deploy` refuse le manifeste et
le dit.

Ce qu'un canal n'a pas est remplacé, jamais perdu. `result.fallbacks` le liste avant que quelqu'un le voie :

```js
const result = await bot.testMessage("menu", { channel: Channel.INSTAGRAM });
console.log(result.fallbacks);
```

ou `technas run . --message menu --channel instagram`. Les mêmes phrases pour une réponse que vous tenez déjà :
`import { fallbacks } from "technas/channels"`, puis `fallbacks(result.wire, Channel.INSTAGRAM)`.

| Dans votre `Reply` | WhatsApp | Instagram | Messenger | Telegram (pas encore ouvert) |
|---|---|---|---| --- |
| un long texte | un message | plusieurs, 1 000 octets chacun | plusieurs, 2 000 signes chacun | plusieurs, 4 096 signes chacun |
| `*gras*`, `_italique_` | affichés | marques retirées | marques retirées | affichés |
| 1 à 3 choix | boutons | boutons | boutons | boutons |
| 4 à 10 choix | une liste | réponses rapides, aussi écrites dans le texte | réponses rapides | boutons, un par ligne |
| un lien | un bouton | un bouton | un bouton | un bouton |
| une légende | sous le fichier | un message juste après | un message juste après | sous le fichier jusqu'à 1 024 signes |
| un document | tous | PDF ; sinon son adresse dans un texte | tous | tous |
| `.quote(message)` | oui | oui | envoyé sans la citation | oui |

Là, `message.sender` est un identifiant (`instagram-…`, `messenger-…`), jamais un numéro, et `message.country` vaut
`null`. N'existent pas là : les appels, `bot.onStatus` (refusé quand le bot n'a pas `Channel.WHATSAPP`), les liens de
parrainage et les limites par pays. `technas handback` et `technas profile` prennent cet identifiant. Comme sur WhatsApp,
rien ne part après les 24 heures qui suivent le dernier message de la personne. Dans le manifeste, un message
d'Instagram ou de Messenger vient sous son propre type (`instagram.message`, `messenger.message`), de la même forme
que `whatsapp.message` : le bot traite comme un message tout type qui finit par `.message`.

**Technas Chat** (0.61.0)

```js
const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
```

Le même bot répond sur Technas Chat (chat.technas.fr) : mêmes `bot.onMessage`, `bot.onMedia` et `bot.onChoice`, même
`Reply`. `message.channel` vaut `Channel.TECHNAS_CHAT`, l'événement `EventType.TECHNAS_CHAT_MESSAGE` (`technas_chat.message`).

- Une personne y est son compte : `message.sender` vaut `tc-` puis un UUID (`tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b`),
  jamais un numéro, et `message.country` vaut `null`. Demandez le numéro ou le pays quand il vous les faut.
- Un texte prend 4 000 signes, le gras et l'italique s'affichent, jusqu'à 10 boutons, une liste jusqu'à 30 choix, une
  légende jusqu'à 1 000 signes, tout document, les citations. Un sticker part en image.
- Pas de fenêtre de 24 heures. N'existent pas là : `bot.onStatus`, les appels, les Telegram Stars.
- Pour essayer : `(await bot.testMessage("menu", { channel: Channel.TECHNAS_CHAT })).fallbacks`, ou
  `technas run . --message menu --channel technas_chat`.

**Les groupes de Technas Chat** (0.73.0)

```js
import { Addressed, Bot, Channel, Reply } from "technas/bot";

const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
bot.groupChats();                      // une fois : ce bot répond aussi dans les groupes de Technas Chat

bot.onMessage((message, ctx) => {
  /** @type {import("technas/bot").GroupChat | null} */
  const group = message.group;
  if (group === null) return Reply.text("Bonjour !");          // une conversation privée, comme avant
  return group.addressed === Addressed.MENTION
    ? Reply.text(`${message.name}, voici le défi de « ${group.name} » (${group.size} personnes).`)
    : Reply.text("Bien noté.");
});
```

Éteint tant que le bot n'écrit pas `bot.groupChats()` : le manifeste liste alors `EventType.TECHNAS_CHAT_GROUPS`
(`technas_chat.groups`, demandé, jamais reçu). Sur Technas Chat seulement ; les autres canaux n'ouvrent pas leurs
groupes aux bots, et rien n'y change.

- Dans un groupe, le bot ne reçoit QUE ce qui lui est adressé : un message qui le nomme (`Addressed.MENTION`), une
  réponse à l'un de ses messages (`Addressed.REPLY`), un bouton touché sous l'un de ses messages
  (`Addressed.CHOICE`). Le reste de la conversation ne lui parvient jamais.
- `message.group` est un `GroupChat` : `.id` (`tcg-` puis un UUID), `.name`, `.size` (les personnes, sans le bot),
  `.addressed`. `null` en conversation privée. `message.sender` et `message.name` sont la personne qui a écrit.
- La réponse part dans le groupe, en citant le message de cette personne. `ctx.state` est l'état du GROUPE, partagé
  par ses membres, un tour à la fois ; le profil et les limites sont ceux de la personne qui a écrit. C'est Technas
  qui dit qui a écrit et où : jamais le code.
- À essayer : `await bot.testMessage("@dodokpo défi", { channel: Channel.TECHNAS_CHAT, group: new GroupChat({ name:
  "Classe B1", size: 12 }) })`. Pas encore ouvert sur tout Technas : là où il ne l'est pas, le dépôt d'un bot qui le
  déclare est refusé.

**Dans un groupe : répondre en privé, fermer le groupe, boutons silencieux, un message qui change** (0.76.0)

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
  const attestation = Reply.image(ctx.state.attestationUrl, { caption: "Ton attestation B1." });
  if (group === null) return attestation;                        // déjà en privé : rien ne change
  if (message.text.includes("attestation")) return attestation.privately({ notice: `${message.name}, ton attestation t'attend en privé.` });
  if (!group.senderIsAdmin) return Reply.text("Demande à un admin du groupe.");
  return Reply.closeGroup().choices("Question 3 : …", { a: "A", b: "B" }, { silent: true }).keep(QUESTION);
});

bot.onChoice("a", (message, ctx) => {
  ctx.state.repondu = (ctx.state.repondu ?? 0) + 1;
  /** @type {Reply} */
  const compteur = Reply.choices(`Question 3 (${ctx.state.repondu} sur 8 ont répondu)`, { a: "A", b: "B" }, { silent: true });
  if (!ctx.canUpdate) return compteur;                           // WhatsApp, Telegram : un nouveau message
  ctx.update(QUESTION, compteur);                                // Technas Chat : la question elle-même change
});
```

- **En privé** : `reply.privately({ notice })` envoie la réponse à la personne qui vient d'écrire, dans sa
  discussion privée avec le bot, et à personne d'autre. `notice` est la phrase laissée dans le groupe (200 signes au
  plus) ; sans elle Technas en écrit une courte, jamais un privé muet. Le code dit OÙ, jamais QUI : rien ne désigne un
  destinataire. Tout ce que la réponse contient au moment de `.privately()` part en privé, ce qui est chaîné après
  part dans le groupe (`Reply.text("Tes erreurs : …").privately().text("Le podium : …")`) ; chaque partie dit qui la
  lit (`reply.actions[0].audience` vaut `Audience.GROUP` ou `Audience.PRIVATE`). Une fois par réponse, jamais un
  passage à l'équipe. `message.group.canReachPrivately` dit si cette personne a déjà une discussion privée avec le
  bot ; sinon Technas laisse dans le groupe un bouton « Recevoir en privé », pour elle seule (valable 24 heures) :
  le contenu n'arrive qu'au moment où elle le touche. Écrivez donc une `notice` qui dit que le contenu ATTEND
  (« ta réponse t'attend en privé »), jamais qu'il est déjà parti (« je te l'ai envoyée ») : la phrase est juste
  dans les deux cas. Hors d'un groupe, `privately()` ne change rien : le même code répond sur WhatsApp ou Telegram.
- **La personne est seule à la voir, dans le groupe** (0.79.0) : `reply.onlyToSender()` montre ce que la réponse
  contient jusque-là à sa place dans le fil du groupe, à la personne qui vient d'écrire, avec la mention « Visible par
  toi seul ». Les autres membres ne la reçoivent pas. Ce qui est chaîné après part au groupe. Ses boutons sont
  silencieux, elle ne notifie personne et ne se remplace pas : pour une attestation ou un reçu, préférez
  `.privately()`. Là où elle ne peut pas être montrée (`message.group.canShowToSender` n'est pas vrai), elle part en
  privé, jamais au groupe ; `{ notice }` est la phrase que le groupe lit alors. À l'essai :
  `new GroupChat({ canShowToSender: true })`, `turn.reply.toSender`.

  ```ts
  import { Bot, Channel, Message, Reply } from "technas/bot";

  const bot: Bot = new Bot("quiz", { channels: [Channel.TECHNAS_CHAT] });
  bot.groupChats();

  bot.onMessage((message: Message): Reply => {
    const mark: Reply = Reply.text("14 sur 20. Revois le passé simple.");
    return mark.onlyToSender();
  });
  ```
- **Qui a écrit** : `message.group.senderIsAdmin` est vrai pour un admin du groupe (celui qui l'a créé, ou qu'un admin
  a nommé). C'est Technas qui le dit, le code ne le devine jamais.
- **Fermer et rouvrir le groupe** : `Reply.closeGroup()` (seul le bot écrit) et `Reply.openGroup()`, chaînables aussi
  (`reply.closeGroup()`). Seulement dans un tour de groupe dont l'auteur est admin ; ignoré partout ailleurs, sans
  erreur. Technas ferme le groupe avant ce que la réponse poste et le rouvre après ; cela compte pour une de ses 5
  actions, et une réponse peut ne faire que cela.
- **Boutons silencieux** : `{ silent: true }` sur la question. Dans un groupe, le toucher va au bot sans rien écrire
  dans le groupe ; hors d'un groupe ce sont des boutons ordinaires. Jamais avec `{ freeText: true }`.
- **Un message qui change** : `reply.keep(new Handle("question-3"))` garde une poignée sur le premier message de la
  réponse, `ctx.update(handle, Reply…)` le remplace plus tard par UN texte ou UNE question (5 par réponse ; un
  gestionnaire qui l'appelle peut ne rien rendre ; aussi dans `onDue`, pour figer une question quand son temps est
  écoulé ; `turn.updates` à l'essai). `ctx.canUpdate` dit si cette conversation le permet : vrai sur
  Technas Chat, faux sur WhatsApp, Telegram, Instagram et Messenger. Là où il est faux, `ctx.update` n'envoie rien en
  service et le tour continue ; joué avec `bot.testMessage`, il lève une erreur dont la phrase dit quoi écrire. Une
  poignée n'est jamais une chaîne nue, et le code ne voit jamais l'identifiant du message. Technas garde 20 poignées
  par conversation, 24 heures.
- **La limite** : un bot répond à 30 tours par heure dans un même groupe, quel que soit l'auteur
  (`Limit.GROUP_TURNS_PER_HOUR`). Les boutons silencieux ont les leurs : 60 par heure et par personne
  (`Limit.GROUP_TAPS_PER_PERSON_HOUR`), 20 000 par jour pour ton compte (`Limit.GROUP_TAPS_PER_DAY`), moins si le code de
  ton bot est long. Ils ne comptent pas dans tes messages.
- À essayer : `const turn = await bot.testMessage("@dodokpo attestation", { channel: Channel.TECHNAS_CHAT, group: new
  GroupChat({ name: "Classe B1", size: 12, senderIsAdmin: true, canReachPrivately: true }) })`, puis
  `turn.reply.private` (ce qui part en privé), `turn.reply.group` (ce que le groupe lit) et `turn.wire`.

**L'appel d'un groupe de Technas Chat** (0.77.0)

```js
import { Bot, Channel, Reply, Say } from "technas/bot";

const bot = new Bot("dodokpo", { channels: [Channel.WHATSAPP, Channel.TECHNAS_CHAT] });
bot.groupChats();
bot.groupCalls();                      // une fois : un admin d'un groupe peut inviter ce bot à son appel

bot.onMessage((message, ctx) => Reply.text("Bonjour !"));

bot.onCallStart((call, ctx) => {
  /** @type {import("technas/bot").CallGroup | null} */
  const group = call.group;
  return new Say(group === null ? "Bonjour !" : `Bonjour « ${group.name} », je vous écoute un par un.`);
});

bot.onCallSpeech((turn, ctx) => {
  /** @type {import("technas/bot").Participant | null} */
  const speaker = turn.speaker;
  if (speaker === null) return new Say("Je t'écoute.");          // un appel avec une seule personne, comme avant
  /** @type {import("technas/bot").Participant | null} */
  const following = turn.nextParticipant();
  if (following === null) return new Say(`Merci ${speaker.name}.`);
  return new Say(`Merci ${speaker.name}. À toi, ${following.name}.`).listenTo(following);
});
```

Éteint tant que le bot n'écrit pas `bot.groupCalls()`, qui exige `bot.groupChats()` et `bot.onCallSpeech` : le manifeste
liste alors `EventType.TECHNAS_CHAT_GROUP_CALLS` (`technas_chat.group_calls`, demandé, jamais reçu).

- `call.group` est un `CallGroup` : `.id` (le même que `message.group.id`), `.name`, `.size`. `call.participants` sont les
  personnes présentes dans l'appel, sans le bot : des `Participant`, `.id` (`tc-` puis un UUID), `.name`, `.camera`
  (toujours `false` : aucune caméra ne sort d'un appel de groupe, pas même celle de l'admin qui a invité le bot ;
  `bot.onCallVideo` ne reçoit rien, et `bot.callStream` ne donne que le son de cet admin, jamais celui des autres).
- `turn.speaker` (`bot.onCallSpeech`, `bot.onCallKeys`) est la personne qui vient de parler ou de taper. C'est Technas qui
  le dit : jamais le code.
- Le bot entend UNE personne à la fois : d'abord l'admin qui l'a invité, puis celle que nomme
  `say.listenTo(participant)`. `turn.nextParticipant()` fait le tour du groupe, `null` quand il n'y a personne d'autre ;
  `.listenTo(null)` ne change rien. `say.listenToNobody()` n'écoute personne. Les touches de tous arrivent toujours à
  `bot.onCallKeys`.
- `ctx.state` est l'état de l'appel : comptez chaque personne sous son `participant.id`. Dans `bot.onCallEnd`,
  `call.participants` porte les `.turns` de chaque personne encore présente.
- Chacun paie ses propres tours. Dans `bot.onCallSpeech` et `bot.onCallKeys`, `ctx.credits` et les limites sont ceux
  de `turn.speaker`, pas de l'admin qui a invité le bot : `ctx.credits.charge(…)` dépense les usages offerts et le
  solde de la personne qui parle. Ce que le tour écrit (`say.text(…)`, `.link(…)`) part chez la personne qui parle,
  dans sa discussion privée avec le bot, jamais dans le groupe ; si elle n'a pas encore de discussion privée avec le
  bot, elle reçoit dans le groupe un bouton « Recevoir en privé », pour elle seule (valable 24 heures).
  `bot.onCallStart` et `bot.onCallEnd` n'ont pas de `speaker` : là, crédits et écrits sont ceux de l'admin qui a
  invité le bot.
- Dans un appel avec une seule personne, et sur tout autre canal, `group` et `speaker` valent `null`, `participants` est
  vide et `.listenTo(…)` est ignoré. Pas encore ouvert sur tout Technas : là où il ne l'est pas, le dépôt est refusé.

**Encaisser dans un bot, quelle que soit la messagerie : `technas/sales`** (0.52.0)

Dites ce que vous vendez, et si c'est numérique. Le SDK et Technas choisissent le moyen, ou refusent avec une raison : la
même réponse sur votre machine, en production, en Python et en Node.

| Ce que vous vendez | Telegram | WhatsApp | Instagram, Messenger |
|---|---|---|---|
| Du numérique (`Kind.DIGITAL`) : crédits, leçon, fichier | Telegram Stars | refusé | refusé |
| Un objet (`Kind.OBJECT`) ou un rendez-vous (`Kind.APPOINTMENT`) | Technas Pay | Technas Pay | Technas Pay |

**Un produit numérique, en Telegram Stars.** `bot.onPaid` est appelé une fois par paiement : c'est là qu'on livre.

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

**Sur une messagerie qui refuse**, `.reply` est une courte phrase sans prix, et `.reason` dit pourquoi
(`RefusalReason.DIGITAL_NOT_ALLOWED`, `STARS_OFF`, `SHARED_BOT`, `NO_STAR_PRICE`, `NO_PAYMENT_PAGE`, `UNKNOWN_PRODUCT`).
`ctx.sales.products` ne liste que ce que cette personne peut payer ici.

**Un objet ou un rendez-vous**, avec la page de Technas Pay (carte, mobile money) :

```js
async function order(ctx, customer) {
  const payment = await ctx.technas.pay.payments.create({ amount: 5000, currency: Currency.XOF, reference: "order-42", customer });
  return ctx.sales.request("book", { payment, button: "Pay" }).reply;
}
```

**Les crédits** : donnez au pack un prix en Stars, `new Pack(100, { cfa: 500, eur: 0.99, stars: 77 })`. Sur Telegram, les
packs, la facture et le crédit sont alors faits pour vous, une fois par paiement, et un remboursement reprend le pack.

**Les crédits, dans Technas Chat (chat.technas.fr).** Les mêmes packs, avec leurs prix `cfa` (mobile money) et `eur` (carte) :
rien à ajouter quand le bot déclare `Channel.TECHNAS_CHAT`. La personne ouvre « Recharger » dans sa discussion privée avec
le bot, choisit un pack et paie sur Technas Pay ; l'argent va sur votre compte Technas Pay. Technas crédite le pack quand le
paiement est confirmé, une fois par paiement, et un remboursement entier le reprend. `bot.onPaid` reçoit la vente
(`sale.amount`, `sale.currency` ; `sale.stars` vaut 0). Technas ouvre ceci compte par compte : d'ici là,
`ctx.credits.checkout` donne un lien de paiement, comme avant. La carte n'y est pas ouverte aux autres développeurs pour l'instant :
donnez un prix `cfa` à chaque pack, un pack qui n'a que `eur` n'y est pas montré. La personne y reste anonyme pour vous : la
Console montre une référence d'acheteur, sans nom ni e-mail. Sur le web seulement pour l'instant : l'app mobile ne montre aucun paiement. **Les vrais paiements
ne sont pas encore ouverts.** D'ici là, vos testeurs sont seuls à voir le bouton, aucun argent ne bouge et `ctx.sales.test` est vrai :
un bot en essai reçoit la vente avec `sale.test`, un bot ouvert à tous ne reçoit rien, donc un essai ne donne jamais de vrais
crédits. Pour essayer : `bot.testPaid("credits_pack_100", { sender: "tc-…" })`.

**Hors du bot** : l'interrupteur, l'historique, le reçu (un PDF), le remboursement.

```js
import { Technas } from "technas";

const t = new Technas();
await t.functions.sales.open("tutor");                       // selling in Stars is off until you say so; close() stops it
const page = await t.functions.sales.history({ bot: "tutor" });      // page.items, page.nextCursor
const pdf = await t.functions.sales.receipt(page.items[0].id);
await t.functions.sales.refund("tutor", page.items[0].reference);    // bot.onRefunded runs
```

`sales.get` dit si la vente est ouverte, et `sales.close` l'arrête.

**Sans argent**, sur votre machine : `bot.testMessage("exam", { channel: Channel.TELEGRAM })`, `bot.testPaid("exam")`, `bot.testRefunded("exam")`.

- Les Stars ne sont pas des euros reçus. Elles restent sur le solde de **votre** bot Telegram et sortent par Fragment.
  Technas Pay les liste à part (devise `XTR`) et ne les ajoute jamais à votre solde.
- Technas ouvre les Stars compte par compte : d'ici là, `open` répond `stars_not_available` et le bot refuse poliment.
  Un bot joint par le bot Telegram partagé de Technas ne peut pas vendre en Stars : reliez votre propre bot Telegram.
- Technas vérifie encore au départ de la réponse : un code qui fabrique la réponse à la main reçoit le même refus.
- Telegram exige un contact pour les paiements et des conditions de vente : Technas répond à `/paysupport` et `/terms` avec les vôtres.

**Une personne, un seul compte partout : `bot.linkAccounts`, `ctx.account`** (0.51.0)

Une personne qui écrit sur WhatsApp et sur Telegram est deux personnes pour votre code, tant qu'elle n'a pas relié les deux
elle-même. Votre bot le propose, Technas fait le reste : un code ici, à écrire au même bot sur l'autre messagerie, à
confirmer là-bas ; toutes les messageries du compte sont prévenues et peuvent annuler pendant 24 heures. Votre code ne voit jamais ce code.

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

`ctx.account.id` (`acc_…`) est le même sur toutes les messageries reliées : c'est une clé pour votre base. Technas ouvre la liaison
bot par bot : d'ici là, `ctx.account.available` vaut `false` et `proposeLink()` rend `false`. Ce n'est pas la même chose que « pas relié ».

Le code sert une fois, pendant 10 minutes, sur une autre messagerie, avec cinq essais par heure. Une messagerie n'appartient
qu'à un compte à la fois. Une messagerie reliée depuis moins de 24 heures ne peut retirer qu'elle-même. « Ce n'est pas moi » retire
aussi ce qui est entré par la messagerie annulée. Après 90 jours sans un mot d'une messagerie, son lien dort jusqu'à un nouveau code.
Ce que vous rangez sous `ctx.account.id` se partage avec toutes les messageries du compte, la plus récente comprise : rien de
sensible pendant les premières 24 heures.
Le lien est à vous seul : le bot d'un autre client voit un autre identifiant. Technas ne donne
jamais à votre bot le numéro ou l'identifiant de l'autre messagerie ; si vous rangez `ctx.account.id` à côté de chaque expéditeur,
vous pouvez les rapprocher vous-même : dites-le à la personne.

`ctx.profile` et `ctx.state` restent ceux de chaque messagerie ; les crédits de `bot.credits` deviennent un seul solde 24 heures après la liaison (0.74.0). Le parcours entier, sur votre
machine :

```js
import { LinkAnswer } from "technas/linking";
import { Channel } from "technas/bot";

const play = await bot.testLinking();
const { code } = await play.write("link my accounts", { on: Channel.WHATSAPP });
(await play.write(code, { on: Channel.TELEGRAM })).answer === LinkAnswer.ASKED;
(await play.confirm({ on: Channel.TELEGRAM })).answer === LinkAnswer.LINKED;
play.account({ on: Channel.WHATSAPP }).id === play.account({ on: Channel.TELEGRAM }).id;
```

**Tout gérer en une ligne** (0.53.0). `ctx.account.manage()` ouvre l'écran de Technas : les messageries reliées, « Relier une autre », « Délier »
pour chacune, dans les limites de boutons de chaque messagerie.

```js
import { AccountChangeKind } from "technas/bot";

bot.onChoice("accounts", (message, ctx) => Reply.text(ctx.account.manage() ? "Your accounts:" : "Not open yet."));

bot.onAccountChange((change, ctx) => {
  ctx.profile.account = change.kind === AccountChangeKind.LINKED ? change.accountId : null;
});
```

`ctx.account.unlink(Channel.TELEGRAM)` retire une autre messagerie (un téléphone perdu), `ctx.account.unlinkAll()` toutes les autres : Technas demande
une confirmation, puis prévient celle qui part si elle peut encore recevoir un message gratuit. Celle où la personne écrit garde le compte.
`bot.onAccountChange` reçoit chaque conversation qui rejoint ou quitte un compte, une fois, et une seconde fois si votre code échoue. Rien
n'est envoyé. Dans l'essai : `play.unlink(Channel.TELEGRAM, { on })`, puis `(await play.confirm({ on })).changes`.

**Connecter un compte par un lien** (0.42.0). Le titulaire du compte Instagram, de la page Facebook ou du numéro WhatsApp ouvre un lien,
accepte sur la page de Meta, puis arrive sur votre page. Technas l'ouvre compte par compte (`channel_link_unavailable`
avant) ; avant l'accord de Meta, seuls les comptes qui ont un rôle sur l'app peuvent accepter.

```js
import { ChannelLinkResult, createTechnasFunctions, parseChannelReturn } from "technas/functions";
import { Channel } from "technas/bot";
const link = await t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: "https://example.com/connected" });
link.url;                                                    // à envoyer au titulaire du compte
const { channel, result } = parseChannelReturn(request.url);  // sur votre page : ChannelLinkResult.CONNECTED, Refused…
await t.functions.channels.list("accueil");                  // ce qui est vraiment connecté
bot.onChannelConnected((connected, ctx) => ctx.log(`connecté : ${connected.accountName}`));   // dans le bot
```

`returnUrl` doit être sur la liste de votre app dans la Console Technas. Au terminal : `technas channels connect accueil
instagram --return-url https://example.com/connected`, `technas channels list accueil`, et pour essayer ici
`technas run . --channel-connected instagram` (ou `bot.testChannelConnected(Channel.INSTAGRAM)`).

**Un seul bot, un compte par client** (0.80.0). Donnez à chaque lien l'identifiant de votre client : un seul bot répond
pour tous, sans jamais en mélanger deux :

```js
const link = await t.functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: "https://example.com/connecte", reference: "pro-42" });

bot.onMessage((message, ctx) => {
  if (message.receiver === null || isPaused(message.receiver.reference)) return Reply.silence();   // rien ne part, exprès
  return Reply.text(answerOf(message.receiver.reference, message.text));                            // "pro-42"
});
```

- `reference` : de 1 à 64 caractères parmi `A-Z a-z 0-9 _ -`, un identifiant à vous, jamais un nom ni un numéro de
  téléphone. Il revient dans `message.receiver.reference`, `connected.reference` et `ConnectedAccount.reference`, jamais
  dans une adresse. `message.receiver.id` est le compte chez Meta. Instagram et Messenger seulement : ailleurs,
  `message.receiver` vaut `null`.
- La mémoire (`ctx.state`, `ctx.profile`) et le silence après une réponse de l'équipe appartiennent à un seul compte.
- `quietAfterTeamReply: Duration.minutes(60)` (0.81.0) : quand le propriétaire répond lui-même à une personne, depuis
  Instagram ou Facebook, le bot se tait pour elle pendant ce temps (0 à 24 h). Sans ce réglage, un compte neuf vaut 0 :
  le bot ne se tait jamais. Sur un compte déjà connecté : `t.functions.channels.setQuietAfterTeamReply("accueil",
  Channel.INSTAGRAM, account, Duration.minutes(60))`. Au terminal : `--quiet-after-team-reply 60`.
- Un compte déjà connecté avec une autre référence est refusé (`TAKEN`) et rien ne change. Appelez d'abord
  `t.functions.channels.disconnect("accueil", Channel.INSTAGRAM, account)` : `true` s'il était connecté à ce bot. Au
  terminal : `--reference`, et `technas channels disconnect accueil instagram <compte>`. Reconnecté avec une autre
  référence, il repart de zéro.
- `Reply.silence()` : la personne ne reçoit rien, pas même le `fallback`, et en conversation privée le message n'est pas
  compté dans votre enveloppe (le calcul, si). Ne rien rendre par oubli reste une erreur.
- Pour essayer : `bot.testMessage("Bonjour", { channel: Channel.INSTAGRAM, receiver: new Receiver("17841400000000001", { reference: "pro-42" }) })`.

**Un numéro WhatsApp du client** (0.78.0). `Channel.WHATSAPP` dans le même appel : le titulaire choisit son entreprise et
son numéro dans la fenêtre de Meta, et votre bot y répond. Le numéro, le compte WhatsApp et la carte sont à lui : c'est lui
que Meta facture, donc ces messages ne sortent ni de vos crédits ni de votre enveloppe. Le calcul et l'IA se paient comme
d'habitude. Un numéro par app : pour plusieurs clients, une app chacun. Un numéro encore utilisé dans l'app WhatsApp
Business d'un téléphone, et les appels sur ce numéro, ne marchent pas encore. Quand le titulaire le retire, le bot s'y tait
et rien ne part d'un autre numéro. Trois résultats de plus : `CHOOSE_ONE_NUMBER` (plusieurs numéros, aucun choisi),
`ALREADY_HAS_NUMBER` (cette app en a déjà un), `TWO_STEP_PIN` (la personne désactive la vérification en deux étapes dans
WhatsApp Manager, puis ouvre un nouveau lien).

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

L'enveloppe du compte : 20 messages par mois sont inclus ; au-delà, chaque message est payé avec tes crédits au
prix du pays de la personne (le tarif de Meta × 2). `await t.functions.envelope()` la lit,
`t.functions.setDailyCap(n)` règle le plafond du jour (20 par défaut), `t.functions.messagePrice({ country: Country.TG })`
et `t.functions.messagePrices()` donnent les prix. Les packs n'existent plus : `buyPack` le dit (`gone`) et n'appelle rien. Les alertes et la recharge automatique sont des objets de
`technas/functions` :

```js
import { MessageDeLimite, RechargeAuto, Seuil } from "technas/functions";

await t.functions.setAlerts(Seuil.pourcentage(20), Seuil.messages(100));
await t.functions.setAutoTopUp(new RechargeAuto({ seuil: Seuil.pourcentage(30), montant: 20, plafondParMois: 60 }));
bot.onEnvelope(Seuil.pourcentage(20), (alerte, ctx) => console.log(`${alerte.remaining} messages restants`));
bot.limits({ message: new MessageDeLimite("À demain !", { fois: 1 }) });
```

Les appels ont les mêmes limites que les messages. Technas garde des plafonds contre les abus (par personne :
20 appels par jour, 200 par mois, 120 minutes par jour, 1 200 par mois ; pour tout le bot : 2 000 appels par
jour, 30 000 par mois, 6 000 minutes par jour, 100 000 par mois ; un appel : 30 minutes) ; tu les baisses,
jamais tu ne les montes. Au-delà d'une limite, l'appel n'est pas pris : la voix dit ton `callMessage` et
raccroche, et `bot.onLimit` est prévenu.

```js
import { Bot, Channel, Language, MaxCallDuration, MessageDeLimite, PerBot, PerUser, Period, Reply } from "technas/bot";

bot.limits(new PerUser({ calls: 3, per: Period.DAY }), new PerUser({ callMinutes: 60, per: Period.MONTH }),
  new PerBot({ callMinutes: 2000, per: Period.MONTH }), new MaxCallDuration({ minutes: 10 }),
  { callAlerts: [80, 95], callMessage: MessageDeLimite.parLangue(new Map([
    [Language.FR, "Plus d'appel pour le moment. Rappelle-moi {reprise}."],
    [Language.EN, "No more calls for now. Call me again {reprise}."],
  ]), { defaut: "Plus d'appel pour le moment. Rappelle-moi {reprise}.", fois: 1 }) });
bot.onLimit((hit, ctx) => {                       // un message ou un appel au-delà d'une limite : hit.channel, hit.scope, hit.period
  if (hit.channel === Channel.CALL && hit.first) return Reply.text(`Tu pourras me rappeler ${hit.repriseLocale()}.`);
  return null;                                    // rien n'est écrit
});
bot.onLimitNear((near, ctx) => ctx.log(`${near.percent} % : il reste ${near.remaining}`));   // exige callAlerts
```

`new MessageDeLimite("…")` est dit TEL QUEL à tout le monde, quelle que soit la langue : seul `{reprise}` est écrit
dans la langue de la personne. `MessageDeLimite.parLangue(new Map([[Language.FR, "…"], [Language.EN, "…"]]), { defaut: "…", fois: 1 })`
donne un texte par langue de la personne (`Language.FR`, `En`, `De`, `Es`, `Pt`, `It` ; sa langue est celle de son
profil, sinon celle du pays de son numéro, sinon celle du bot), pour `message` et `callMessage` seulement ; sans
`defaut`, les autres langues reçoivent la phrase de Technas, traduite.

`hit.calls`, `hit.callMinutes` ou `hit.messages` porte la limite atteinte (les deux autres valent null), avec
`hit.count`, `hit.resetsAt` (une `Date`) et `hit.first`. Ce que `onLimit` rend pour un appel refusé est écrit à
la personne, seulement tant que les 24 heures de WhatsApp sont ouvertes. Lever une limite pour une personne, une
chose par accord : `ctx.limits.grant(hit.sender, { calls: 2 })`, `{ callMinutes: 30 }`,
`{ unlimitedCalls: true }`, `ctx.limits.revokeCalls(hit.sender)` ; pour les messages `{ messages: 100 }`,
`{ unlimited: true }`, `ctx.limits.revoke(personne)`. `new PerUser({ messages: 50, per: Period.DAY })` limite de
la même façon les messages de chaque personne. Un pays se refuse aussi au prix de la minute d'appel :
`bot.pays(new Autorises(Pays.TG), new PrixMaxParMinute({ euros: 0.08 }))`, avec `PrixMaxParMinute` de
`technas/functions`.

`ctx.limits.usage(Period.DAY)` lit ce que la personne a consommé d'une limite de messages, ce message compris : un `Usage` (`.used`,
`.limit`, `.remaining`, `.resetsAt`), ou null. Dans vos essais, `await bot.testLimit("bonjour")` joue un message au-delà de la limite
(`.reply`, `.sent`, `.granted`), `await bot.testCallLimit({ calls: 3 })` un appel refusé, `await bot.testLimitNear(80)` une alerte.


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

### La fiche du bot : `technas/listing` (0.33.0)

Ce qu'un magasin de bots montre du vôtre, déclaré en objets.
`import { Listing, Texts, Price, PriceUnit, Category, Publisher } from "technas/listing"`, puis
`bot.listing(new Listing({ slug: "mon-bot", name: "Mon bot", icon: "https://example.com/icone.png", tagline: new Texts({ fr, en, pt, es, de, it }), description: new Texts({ fr, en, pt, es, de, it }), category: Category.EDUCATION, prices: [new Price(500, "XOF", { per: PriceUnit.MONTH, countries: [Country.TG] })], countries: [Country.TG], publisher: new Publisher("Ma société", { website: "https://example.com" }) }))`.
`slug` est le nom public du bot dans son adresse, unique chez Technas. `tagline` (10 à 80 signes) et
`description` (40 à 1 500) prennent les six langues (`Texts.same("Pack")` écrit le même mot partout). `icon` et
`screenshots` (8 au plus) sont des images en https. Aucun prix : le bot est gratuit. Une erreur lève
`ListingError` dès la construction, avec `error.field` et quoi écrire. `technas deploy` l'envoie ; `technas list`
montre le lien `wa.me` du bot et le QR code du lien (`qrText` dessine `listing.qr`). Sans redéployer :
`t.functions.listing.get(name)`, `functions.listing.put(name, listing)`, `t.functions.listing.remove(name)` ; chaque
fonction de `t.functions.list()` porte sa `listing` en court. Un déploiement ne remplace la fiche gardée par Technas
que si celle du code a changé : une retouche faite dans la Console tient. Une fiche naît en brouillon
(`ListingStatus.DRAFT`) et rien dans le SDK ne la publie : le statut ne se déclare jamais, et le magasin n'est pas
encore ouvert au public. En français : `bot.fiche(new Fiche({…}))`, `Textes`, `Prix`, `Unite`, `Categorie`, `Editeur`.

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
- 5 fonctions par compte, 10 versions gardées par fonction, 20 secrets de 4 Ko chacun ; `ctx.profile` : 4 096 octets de JSON par personne et par bot.
- `timeout` : le temps qu'une réponse peut prendre, vous choisissez, de 1 à 30 secondes (3 par défaut) ; 6 au plus, pour tout le bot, quand il a un outil appelé par notre IA, répond aux appels vocaux ou reprend la main sur l'IA. 128 Mo, une réponse de 64 Ko au plus.
- Un appel vocal : la voix dit 1 à 600 signes par tour (3 à 400 pour l'accueil), avec 3 messages
  WhatsApp au plus ; un seul bot par compte répond aux appels. Touches : 32 au plus, finies par `#` ou après 3 secondes sans touche.
- Un appel mené par notre IA : 8 outils, 40 appels d'outil par appel, décomptés du solde IA du compte.
- Autour de l'IA : des consignes de 2 000 signes au plus, une raison de 300 signes pour `call.deny`, pas de choix dans la réponse d'une reprise.
- Fichiers : 3 envoyés par réponse, par une adresse https de 2 000 signes au plus, une légende de 1 000 ; un fichier reçu de 16 Mo au plus, gardé 24 heures, son lien valable 15 minutes.
- Depuis le code : texte, lien, choix, passage à un humain, et un fichier par son adresse https. Un fichier fabriqué par le code lui-même ne s'envoie pas encore : mettez-le d'abord en ligne.
- Une appli web : 16 Ko reçus, 64 Ko rendus, 20 routes, 5 origines, 20 requêtes par minute et par visiteur pour l'instant ; ses requêtes sont comptées à part des messages de vos bots.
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
await t.functions.settings.set(fn.name, "images", "couleur");   // ctx.settings, sans redéployer ; .unset, .list, .put
await t.functions.profiles.export("+22890000000");   // { bot: profil }, par numéro ; .get(nom, numero), .delete(nom, numero), .erase(numero)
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
| `technas list` | Vos fonctions ; sous un bot qui a une fiche : sa fiche, son lien `wa.me` et le QR code du lien |
| `technas versions <nom>` | Les versions gardées, et celle en service |
| `technas tracks <nom> [--add NUMERO]` | Les tests d'un bot et sa production : versions, testeurs, lien à partager, avis des testeurs |
| `technas promote <nom> --from internal\|external [--to production]` | Fait monter une version testée, sans nouveau déploiement. Par défaut : d'un cran |
| `technas rollback <nom> [version]` | Retour à la version précédente, ou à celle que vous nommez |
| `technas secrets set <nom> <CLE>` | Pose un secret. La valeur est lue sur l'entrée standard, ou demandée sans écho sur un terminal. **Jamais en argument** |
| `technas secrets unset <nom> <CLE>` / `technas secrets list <nom>` | Retire un secret / liste les noms (les valeurs ne reviennent jamais) |
| `technas settings set <nom> <réglage> <valeur>` | Change un réglage du bot (`ctx.settings`) sans redéployer : l'événement suivant le porte |
| `technas settings unset <nom> <réglage>` / `technas settings list <nom>` | Retour au défaut / chaque réglage avec son type, ses choix, son défaut et sa valeur actuelle |
| `technas channels connect <nom> <instagram\|messenger\|whatsapp> --return-url URL [--reference ID] [--quiet-after-team-reply MINUTES]` / `technas channels disconnect <nom> <canal> <compte>` / `technas channels list <nom>` | Un lien qui connecte un compte à un bot / le bot n'y répond plus / les comptes connectés |
| `technas profile get <nom> <numéro>` / `technas profile delete <nom> <numéro>` | Ce qu'un bot garde d'une personne (`ctx.profile`) / l'oublier. Par numéro, jamais une liste |
| `technas profile export <numéro>` / `technas profile erase <numéro>` | Ce que chaque bot de l'app garde d'une personne / l'oublier dans tous les bots. Pas pour des données sensibles |
| `technas logs <nom> [-n 20] [--follow]` | Les derniers appels : issue, durée, ce que `ctx.log` a écrit. `--follow` relit toutes les 2 secondes et affiche ce qui est nouveau, jusqu'à Ctrl-C |
| `technas handoffs` | Qui est avec votre équipe après un renvoi, le plus récent d'abord : le numéro, quand, par qui (`bot`, `AI`, `call`, `failure`), ce que la personne a écrit, puis `with your team · bot silent for 1 h 30 more` ou `bot answers` |
| `technas handback <numéro>` / `technas handback --all` | Rend une conversation (ou toutes) au bot : il répond de nouveau, sans attendre la fin du silence |
| `technas phone` | Les numéros de téléphone où votre bot décroche, un par ligne : le numéro, puis `shared` (prêté par Technas) ou `own` (le vôtre). `--json` pour les mêmes données |
| `technas invoke <nom> --message "42"` | Joue une fois la version hébergée et montre la conversation. Aussi `--choice`, `--tool … --arg …`, `--media https://…` (le bot hébergé télécharge le fichier depuis cette adresse), `--reply-to`, `--location`, les mêmes options `--call-*` et d'IA que `run`, `--raw`, ou l'événement en `'<json>'`. N'envoie rien à personne |
| `technas remove <nom>` | Supprime la fonction, ses versions et ses secrets |
| `technas upgrade [--check]` | Installe la dernière version de `technas` avec npm : dans ce projet, ou avec `-g` là où la commande est installée pour toute la machine. `--check` dit seulement s'il en existe une plus récente |

Chaque commande prend `--json` (pour un programme) et sort avec 0 quand tout s'est bien passé, 1 sur
une erreur, 2 sur une ligne de commande fausse. Une erreur s'écrit `error: <code>: <message>`, puis
un défaut par ligne, puis `fix:` et quoi faire. Ni votre secret Technas ni la valeur d'un secret de
fonction ne sont affichés.

Sur un terminal la commande dessine : des couleurs, des étapes qui se cochent pendant `check` et
`deploy`, une conversation pour `run` et `invoke`. Dans un tube, un fichier ou en CI elle écrit des
lignes simples, sans couleur ni animation, et `--json` n'est jamais touché. Les couleurs sont
coupées par `--no-color`, `NO_COLOR`, `TERM=dumb` et `CI` ; `FORCE_COLOR=1` les remet dans un tube ;
`TECHNAS_PLAIN=1` coupe couleurs, animation et la phrase de fin d'un dépôt.

Comme `git` ou `gh`, la commande dit quand une version plus récente existe : après une commande, au
plus une fois par jour, elle lit les étiquettes du dépôt public et écrit sur stderr `technas X.Y.Z
is available (you have A.B.C). Update: technas upgrade`. Rien de vous n'est envoyé. Elle se tait
avec `--json`, quand stderr n'est pas un terminal, pour `guide`, et avec `TECHNAS_NO_UPDATE_CHECK=1`
ou `CI`.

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

## IA (`llm`)

L'IA de Technas, seule, payée en **crédits IA** achetés à l'avance chez Technas et rechargés depuis la
Console Technas. Un solde par app et par mode, partagé avec l'action `ia` de vos parcours WhatsApp. Le
solde est vérifié avant chaque appel ; les crédits consommés sont débités après.

```js
import { Role, Model } from "technas";

const resume = await t.llm.chat({
  model: Model.BALANCED,                                       // sans modèle : Model.FAST
  messages: [
    { role: Role.SYSTEM, content: "Résume le texte en deux phrases." },
    { role: Role.USER, content: texteLong },
  ],
  maxTokens: 300,                                              // 1 à 4096
  temperature: 0.3,                                            // 0 à 2
});
console.log(resume.content);                                   // aussi : finishReason, usage, creditsCharged, raw

const { balance } = await t.llm.balance();                     // en crédits IA, peut être négatif
const { models } = await t.llm.models();                      // [{ id, creditsPer1kInput, creditsPer1kOutput }]
```

Les modèles et les voix portent des noms Technas, en constantes: `import { Model, Voice } from "technas"`. Tout appel passe par Technas et se paie
avec vos crédits IA : vous n'avez jamais besoin de la clé d'un fournisseur. Deux sortes de noms pour un modèle :

- **votre besoin** : `Model.FAST`, `Model.BALANCED`, `Model.EXPERT`. Technas choisit le modèle et peut le remplacer par
  un meilleur, sans toucher à votre code.
- **un modèle précis** : `Model.CLAUDE_SONNET_4_6`. Il répond, ou vous recevez l'erreur `model_unavailable` (rien n'est
  débité). Technas ne met jamais un autre modèle à sa place sans vous le dire.

| Constante | Nom | Pour |
|---|---|---|
| `Model.FAST` (défaut) | `technas-fast` | réponses courtes, tri, extraction |
| `Model.BALANCED` | `technas-balanced` | rédaction, résumés, conversations qui demandent du jugement |
| `Model.EXPERT` | `technas-expert` | raisonnement difficile, travail long et soigné |
| `Model.CLAUDE_HAIKU_4_5` | `technas/claude-haiku-4-5` | Haiku 4.5, et aucun autre |
| `Model.CLAUDE_SONNET_4_6` | `technas/claude-sonnet-4-6` | Sonnet 4.6, et aucun autre |
| `Model.CLAUDE_OPUS_4_7` | `technas/claude-opus-4-7` | Opus 4.7, et aucun autre |
| `Model.CLAUDE_HAIKU_5_5` | `technas/claude-haiku-5-5` | Haiku 5.5, et aucun autre : le moins de crédits |
| `Model.CLAUDE_SONNET_5_6` | `technas/claude-sonnet-5-6` | Sonnet 5.6, et aucun autre |

Haiku 5.5 et Sonnet 5.6 réfléchissent avant de répondre. Technas leur garde de la place : jusqu'à 1 536 jetons en plus de
votre `maxTokens`, débités comme la réponse, seulement s'ils servent. Ils ignorent `temperature`. Au-delà de 100 000 jetons
d'entrée, Haiku 5.5 coûte cinq fois plus de crédits.

**Le modèle de tout un bot.** Un mot, et tous les `ctx.technas.llm.chat` et `stream` du bot l'utilisent. Un `model`
sur un appel l'emporte. Sans lui : `Model.FAST`. Hors d'un bot : `createTechnas({ model })`.

```js
import { Bot, Model } from "technas/bot";

const bot = new Bot("conseil", { sdk: true, timeout: 15, model: Model.CLAUDE_SONNET_4_6 });
```

Pour le changer depuis la Console, sans redéployer, donnez plutôt un `Setting` :

```js
import { Bot, Model, Setting } from "technas/bot";

const bot = new Bot("conseil", { sdk: true, timeout: 15,
  model: new Setting("modele", { default: Model.FAST, choices: [Model.FAST, Model.CLAUDE_SONNET_4_6] }) });
```

C'est le modèle que VOTRE code appelle. L'IA qui appelle vos outils et la voix des appels restent celles de Technas. Un
bot a 3 secondes pour répondre par défaut, et un modèle plus grand est plus lent : donnez-lui du temps avec `timeout`.

Le prix en crédits est attaché au nom, pas au modèle derrière : `t.llm.models()` le donne, pour 1 000
jetons lus et pour 1 000 jetons écrits (`await t.llm.catalog()` : la liste seule). Sans `model`, Technas prend `Model.FAST`.

- `chat` : un appel, une réponse ; `t.llm.stream(demande)` la donne au fil de l'eau (voir plus bas). `responseFormat: ResponseFormat.JSON` demande du JSON.
- `label: "correction d'une réponse"` dit à quoi sert l'appel : la Console le montre sur le mouvement de vos crédits IA au lieu de « IA par l'API ». Rien n'en part au modèle. Dans un bot, `ctx.technas` ajoute seul le bot, la personne (son nom, sinon son numéro, masqué par Technas) et le message.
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
const entendu = await t.speech.transcribe({ audio: buffer, filename: "note.ogg", language: Language.FR }); // 25 Mo, 10 min
const dit = await t.speech.synthesize({ text: "Bonjour et bienvenue.", voice: Voice.NINA });       // dit.audio : Uint8Array

for await (const morceau of t.llm.stream({ model: Model.FAST, messages })) {
  process.stdout.write(morceau.content);      // le dernier morceau porte usage et creditsCharged
}
```

Un texte qui mêle des langues, une seule voix, chaque morceau avec son accent, et un enregistrement entre eux :

```js
import { RecordedPart, SpokenPart } from "technas/speech";

const note = await t.speech.synthesize({ text: [new SpokenPart("Tu as dit :", "fr"), new SpokenPart("I go to the market.", "en")] });
const intro = await t.speech.synthesize({ text: [new SpokenPart("Voici ton bilan, préparé par", "fr"), await RecordedPart.fromFile("nom.wav")] });
```

Voix : `Voice.ALBA` (défaut), `Voice.ELIOTT`, `Voice.FLORE`, `Voice.NINA`, `Voice.OSCAR`, `Voice.SOPHIE`, et
`Voice.MARIN` (`Voice.CALL`, la voix des appels), `Voice.CEDAR`.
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

## Identité (`identity`)

Technas Identity vérifie qu'un nom correspond à une pièce d'identité. La personne ouvre un lien Technas et montre sa
pièce et son visage en direct au prestataire, dans le navigateur ; votre app ne voit jamais la pièce, seulement le
verdict et le nom lu dessus. Une vérification par personne et par app : une fois vérifiée, `start` la rend sans
nouveau lien. La réponse ne porte jamais d'image, de numéro de pièce ni de date de naissance. Payé par le compte en
crédits Technas, au verdict facturé par le prestataire (une session abandonnée ne coûte rien). Le service est fermé
par défaut : la Console Technas l'ouvre par environnement ; pour un bot hébergé, Technas l'ouvre compte par compte.

```js
import { IdentityState } from "technas/identity";
import { Country } from "technas/bot";

const v = await t.identity.start({ person: "user-42", declaredName: "Awa Mensah", country: Country.TG });
envoyerALaPersonne(v.url);                  // IdentityVerification : .url (non énumérable), .expiresAt, .state

const s = await t.identity.status({ person: "user-42" });
if (s.verified) console.log(s.name, s.since, s.document.country);   // le nom LU sur la pièce
if (s.state === IdentityState.TO_REVIEW) { /* une personne de votre équipe tranche dans la Console */ }
```

`person` est VOTRE identifiant stable de la personne (lettres, chiffres et `. : @ + - _`, 128 au plus).
`IdentityState` : `OPEN`, `IN_PROGRESS`, `VERIFIED`, `TO_REVIEW`, `REJECTED` (un autre nom : recommencer avec le
bon), `EXPIRED`, `CANCELED`, `WITHDRAWN` (effacée sur demande) ; `status.pending` dit qu'une vérification est en
cours. Une demande refusée avant le réseau est une `IdentityError` (`invalid_request`) ; ce que Technas refuse, une
`TechnasError`.

Dans un bot hébergé, `ctx.identity` parle pour la personne qui écrit : Technas sait qui c'est, le code ne peut pas
vérifier quelqu'un d'autre. Ses erreurs sont typées : `IdentityNotAvailable` (compte non ouvert, ou bot déployé avec
un paquet plus ancien : le redéployer), `NoCreditsForIdentity`, `IdentityUnavailable` (réessayer), `IdentityError`.

```js
import { Country, Bot, Reply, ReportQuestion } from "technas/bot";

bot.onMessage(async (message, ctx) => {
  const s = await ctx.identity.status();
  if (s.verified) return Reply.text(`Bonjour ${s.name}`);
  const v = await ctx.identity.start("Awa Mensah", { country: Country.TG });
  return v.url ? Reply.link("Vérifie ton identité ici :", { button: "Ouvrir", url: v.url }) : Reply.text("Vérification en cours.");
});

// En test : personne n'est vérifié tant que vous ne le dites pas.
bot.testIdentity.verify("MENSAH Awa");      // aussi .review(), .reject(), .withdraw(), .started, .closed = true
```

**Le document de niveau.** `Reply.report(style, { ... })` envoie un PDF dessiné par Technas : page 1 le résultat et
le temps total, puis une ligne par question (`new ReportQuestion(number, skill, correct, seconds)` : jamais l'énoncé,
les options, la réponse ni la correction), puis la signature, la ligne d'identité et un QR vers une page publique qui
confirme le document (`verifiable`, vrai par défaut). Le nom lu sur la pièce et « Identité vérifiée » n'apparaissent
que si Technas Identity a vérifié la personne : Technas les écrit, jamais le code. Il dit « niveau estimé »
(`estimate`) ou « résultat d'entraînement », jamais « certifié ». Un document compte comme un fichier (3 par réponse).

```js
return Reply.report(CardStyle.KENTE, { name: "Akossiwa KPODAR", big: "B1", language: "Anglais",
  questions: [new ReportQuestion(1, "Écoute", true, 14), new ReportQuestion(2, "Grammaire", false, 31)],
  figures: [["Score", "14/20"]], uiLanguage: Language.FR, fileName: "niveau-anglais.pdf" });
```

`style` est l'un des `CARD_STYLES` ; `uiLanguage` l'une des `CARD_UI_LANGUAGES` (fr, en, es, de, pt, it ; null : français).

**Le déroulé du test.** `run: new TestRun({ mode: TestMode.WRITTEN, questions: 20, totalSeconds: 540, skills: [new SkillScore("Écoute", 7, 10)], readReceipts: true })`
joint la façon dont le test s'est passé (`TestMode.WRITTEN`, `TestMode.CALL`, `TestMode.LISTENING` ; 1 à 200
questions ; 8 compétences au plus). La page de vérification montre le mode, le nombre de questions, le temps total,
le score par compétence et si les confirmations de lecture WhatsApp étaient activées (`readReceipts`) : le temps est
compté depuis la lecture si oui, depuis l'envoi sinon. Jamais l'énoncé ni la réponse. Sans `run`, rien ne change.

**Une carte à partager** (0.44.0). `Reply.card(modele, { ... })` envoie une image que Technas dessine avec vos mots : un niveau, une
série, un résultat à mettre en statut WhatsApp. Elle est dessinée après la réponse de votre code : elle ne prend rien sur son
délai. Ouverte compte par compte : ailleurs la carte ne part pas, et `technas logs` le dit.

```js
return Reply.text("Bravo !").card(CardModel.KENTE_VERTICAL, { family: CardFamily.LEVEL, name: "Akossiwa KPODAR", big: "B2", language: "Anglais",
  detail: "Intermédiaire avancé", figures: [["Écoute", "78 %"]], caption: "Ton niveau estimé" });
```

`cardModels()` donne les 52 modèles : un style de `CARD_STYLES` (les huit derniers, `CARD_PREMIUM_STYLES`, sont les premium), puis
`-vertical` (1080 x 1920) ou `-carre` (1080 x 1080). `family` vaut `niveau`, `serie`, `progression`, `examen`, `theme` ou `resultat`.
Seule `resultat` (un quiz, une séance) prend `overline`, `footer` (null : « niveau estimé » ; `""` : la date seule) et `note`.
`verifiable: true` ajoute un QR vers une page publique qui confirme la carte ; `run` joint le déroulé du test, comme pour un
document. Une carte compte comme un fichier (3 par réponse) ; elle ne part ni dans un `Say`, ni après un appel.

**La page publique d'une carte** (0.44.0). `ctx.preuves` publie une carte de famille `niveau` ou `resultat`, avec l'accord EXPLICITE
de la personne, demandé juste avant. Il est null là où Technas ne l'offre pas : testez-le d'abord.

```js
if (ctx.preuves && message.choice === "publier") {
  const url = ctx.preuves.publier(carte, { consentement: true });     // carte : new Card(modele, { ... })
  return Reply.text(`Ta page : ${url}`);
}
```

La page montre la carte, le prénom seul, jamais la légende ; les moteurs de recherche ne l'indexent pas et elle vit un temps
limité. `consentement` vaut exactement `true`, sinon `ProofError` et rien n'est publié. Deux pages par réponse. La personne retire
une page par `ctx.preuves.retirer(jetonOuAdresse)` : true si elle est retirée, false si elle est inconnue ou à quelqu'un d'autre.
Dans vos essais : `bot.testMessage("oui", { proofs: true })`, puis `result.wire.preuves`.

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

`bot.pays(new Autorises(Pays.TG, Pays.BJ))`, `new Interdits(Pays.FR)` ou `new PrixMaxParMessage({ euros: 0.01 })` (à importer de "technas/functions" ; `bot.countries(new Allowed(Country.TG))`, `Blocked`, `MaxPricePerMessage` en anglais) : un message d'un pays refusé n'atteint jamais le bot, il est journalisé (`pays.refuse`) et ne coûte rien ; `{ message: new MessageDeLimite("...") }` lui répond. `t.functions.setCountries("shop", new Allowed(Country.TG))` et `t.functions.countries("shop")` le changent et le lisent sans redéployer. `bot.limits({ messageAntiAbus: new MessageDeLimite("...") })` : votre texte au plafond anti-abus de Technas, une fois par jour. Dans chaque texte, `{reprise}` devient l'heure de reprise, à l'heure de la personne.

**Rafales.** Une personne qui écrit en trois bulles, ou transfère cinq photos d'un coup, atteint `onMessage` UNE fois : Technas attend 2,5 secondes de calme, puis vous remet `message.texts` (chaque texte, dans l'ordre ; `message.text` les joint) et `message.medias` (chaque fichier ; `message.media` est le premier). Un message seul ne change pas. `bot.regrouper(new Regroupement({ attenteS: 3 }))` règle l'attente, de 0 à 5 secondes (à importer de "technas/functions" ; `bot.groupBursts(new BurstGrouping({ waitS: 3 }))` en anglais). Un clic, une position, « stop » ou un mot de paiement n'attend jamais. Le plafond anti-abus n'arrête plus que les robots (plus de 30 messages en 10 secondes).

**Pays.** `Pays.depuisLeNumero("+22890000000")` vaut `Pays.TG`, lu sur l'indicatif avec la même table que les prix (`+1` par indicatif régional : le Canada, sinon les États-Unis). `Pays.BR.nomEn(Language.FR)` vaut « Brésil » (français, anglais, allemand, espagnol, portugais, italien), `Pays.TG.fuseaux` vaut `[Timezone.AFRICA_LOME]`, `Pays.TG.indicatif` vaut « 228 » ; un `Pays` EST son code ISO (`String(Pays.TG) === "TG"`). Dans un handler, `ctx.utilisateur.pays` (ou `ctx.user.country`) est le pays de la personne qui écrit (`ctx.user.phone` : son numéro ; `ctx.user` vaut null quand personne n'a écrit). Une personne d'un pays que `bot.pays(...)` refuse reçoit une excuse qui nomme son pays dans sa langue, une fois par jour (« Désolé, ce service n'est pas encore disponible dans ton pays (Brésil). ») ; la vôtre : `bot.pays(new Autorises(Pays.TG), { messageDeRefus: new MessageDePays("Nous ne livrons pas encore {pays}.") })`, aucune : `MessageDePays.silence()`. Chaque excuse est un message de service, au prix de ce pays. `Pays`, `MessageDePays` et `User` s'importent de « technas/bot ». En anglais : `Country.fromPhone(...)`, `.nameIn(...)`, `.timezones`, `.callingCode`, `{ refusalMessage: new CountryMessage("…{country}…") }`, `CountryMessage.silent()`.

## Tests

```bash
npm install && npm test
```

Licence MIT.
