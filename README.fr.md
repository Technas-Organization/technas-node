# Technas pour JavaScript and TypeScript

Les paiements et les comptes de vos utilisateurs derrière **un seul client et un seul secret**.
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
```

## Choisir son paquet

Comme une boîte à outils livrée en plusieurs variantes, Technas se prend à la carte. Le même
code, plusieurs découpes :

| Vous voulez | Installer |
|---|---|
| Tout | `technas` (ce paquet) : `import { createTechnas } from "technas"` |
| Les paiements seuls | [`@technas/pay`](https://github.com/Technas-Organization/technas-pay-node), ou `import { createPay } from "technas/pay"` |
| Les comptes seuls | [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node), ou `import { createTechnasAccounts } from "technas/accounts"` |

Le paquet complet dépend des paquets minces, jamais l'inverse : un paquet mince ne tire rien d'un
autre produit. Les entrées `technas/pay` et `technas/accounts` laissent un empaqueteur ne garder que le produit que vous importez.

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

Chaque produit garde sa documentation : [paiements](https://github.com/Technas-Organization/technas-pay-node#readme),
[comptes](https://github.com/Technas-Organization/technas-accounts-node/blob/main/README.fr.md). La référence complète de l'API est dans
la console (**Développeurs › Référence**).

## BeautyGo dans vos propres écrans (`t.beautygo`)

Vos clientes trouvent une prestataire beauté, réservent, paient l'acompte, annulent, laissent un avis et
lui écrivent **dans votre site ou votre app**, à votre marque. Les règles (prix, quotas, pauses, acomptes)
restent décidées par les serveurs de BeautyGo : le module envoie l'appel et rend la réponse.

| | État | |
|---|---|---|
| `t.beautygo.site({ key })` | **en service** | La page d'UNE prestataire ou d'UN salon, avec la clé publique qu'elle vous donne (`bgo_pk_…`) : fiche, prestations, horaires, créneaux, portfolio, avis, offres, articles. C'est le client [`@beautygo/site`](https://github.com/Technas-Organization/beautygo-js). |
| `t.beautygo.siteServer({ secretKey })` | **en service** | Son portfolio et ses données de profil, avec sa clé secrète (`bgs_…`). Serveur seulement. |
| `t.beautygo.providers`, `.categories` | aperçu | `search`, `get`, `hours`, `slots`, `reviews` |
| `t.beautygo.as(jeton).me` | aperçu | `get`, `update`, `delete` : le compte BeautyGo de la cliente connectée avec `t.accounts` |
| `t.beautygo.as(jeton).bookings` | aperçu | `create`, `list`, `get`, `cancel`, `reschedule`, `payDeposit`, `review` |
| `t.beautygo.as(jeton).conversations` / `.notifications` | aperçu | `list`, `open`, `messages`, `send` / `list`, `markRead`, `markAllRead` |
| `t.beautygo.webhooks.verify` | aperçu | Les événements signés (`booking.created`, `payment.succeeded`…) |

**Aperçu** : la route est spécifiée, pas encore ouverte ; l'appel répond `not_found`. `STATUS` (dans
`technas/beautygo`) dit, parcours par parcours, ce qui est en service.

```js
const t = createTechnas();

// En service : la page d'une prestataire, avec sa clé.
const site = await t.beautygo.site({ key: process.env.BEAUTYGO_KEY }).site();

// Aperçu : la cliente est connectée chez vous avec Technas Comptes (t.accounts.config()).
const cliente = t.beautygo.as(jetonDAcces);
const rdv = await cliente.bookings.create({ providerId, serviceId, startAt: "2027-01-12T10:00:00+01:00" });
if (rdv.deposit.required) {
  const { checkoutUrl } = await cliente.bookings.payDeposit(rdv.id, { returnUrl: "https://votre-site.exemple/merci" });
  // Envoyez-la sur checkoutUrl. L'acompte est payé quand BeautyGo le dit (payment.succeeded), jamais au seul retour.
}
```

Le secret Technas et le jeton de la cliente restent sur votre serveur : jamais dans une page.

## Tests

```bash
npm install && npm test
```

Licence MIT.
