# Technas pour JavaScript and TypeScript

Les paiements, les comptes de vos utilisateurs et vos parcours WhatsApp derrière **un seul client et un seul secret**.
[Read in English](README.md).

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

Le paquet complet dépend des paquets minces, jamais l'inverse : un paquet mince ne tire rien d'un
autre produit. Les entrées `technas/pay`, `technas/accounts` et `technas/whatsapp` laissent un empaqueteur ne garder que le produit que vous importez.

## Installer

```bash
npm install github:Technas-Organization/technas-node#v0.1.0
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
- `phoneNumberId` est une chaîne de 5 à 30 chiffres, lue dans `lines.list()` ; sinon `invalid_request`
  avant tout appel.

Règles pour les agents de code, avec un exemple complet : [AGENTS.md](AGENTS.md), [llms.txt](llms.txt).

## Tests

```bash
npm install && npm test
```

Licence MIT.
