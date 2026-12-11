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
| `t.beautygo.as(jeton).me` | aperçu | `get`, `update`, `unlink` : le compte BeautyGo de la personne connectée avec `t.accounts`. `role` dit cliente ou prestataire, `scope` dit ce que votre application peut faire |
| `t.beautygo.as(jeton).link` | aperçu | `request`, `confirm(code)` : l'accord pour gérer un compte qui existait avant votre application. BeautyGo envoie un code à usage unique par e-mail ; la personne le saisit dans votre interface |
| `t.beautygo.as(jeton).api` | aperçu | Tout le compte, par les routes que les apps BeautyGo appellent : `get`, `post`, `put`, `patch`, `delete`, `request`. Un catalogue fermé (`BEAUTYGO_ROUTES`, `routeFor`) : un appel hors catalogue ne part jamais |
| `t.beautygo.as(jeton).provider` | aperçu | Gérer le compte d'un prestataire ou d'un salon : `profile`, `services`, `hours`, `timeBlocks`, `vacations`, `agenda`, `clients`, `stats`, `products`, `offers`, `portfolio`, `site`, `subscription` |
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

### Heures et refus

- **Toute heure porte son décalage.** `startAt` s'envoie sous la forme `"2027-01-12T10:00:00+01:00"`, `"…Z"` ou une
  `Date` ; une heure sans décalage (`"2027-01-12T10:00"`) est refusée avant de partir : elle ne dit pas quel instant
  (10 h à Paris ou à Lomé). Une réservation revient avec `startAt` (et `proposedStartAt`, une nouvelle heure en
  attente de réponse) écrite à l'heure **du lieu**, avec son décalage, et `timezone`, le fuseau IANA du lieu
  (`"Europe/Paris"`). Montrez à la cliente l'heure du lieu (« 10 h, heure de Paris ») : la convertir dans le fuseau
  de son téléphone ferait arriver à la mauvaise heure quelqu'un qui voyage.
- **Un refus a un `code` stable**, et parfois `reason` / `reasons` (des mots-clés, sur la `TechnasError` levée) qui
  disent pourquoi. Affichez votre propre phrase pour le code ; `message` est un repli.

| `code` | Quand |
|---|---|
| `slot_unavailable` | L'heure n'est pas ouverte chez cette prestataire. `reason` : `break`, `outside_hours`, `closed_day`, `day_off`, `time_off`, `public_holiday`, `salon_closed`, `unavailable` |
| `too_many_open_bookings` | Elle a déjà une demande qui attend la réponse de cette prestataire pour cette prestation, peut-être faite dans une autre application ou dans l'app BeautyGo : attendre la réponse, ou annuler cette demande là où elle a été faite |
| `provider_not_found` | Pas de telle prestataire pour cette clé (une clé de test ne réserve que des prestataires de démonstration) |
| `service_not_found` | Pas de telle prestation chez cette prestataire |
| `deposit_not_supported`, `salon_not_supported` | Pas encore réservable par cette API |
| `idempotency_key_reused` | La même `idempotencyKey` a déjà servi pour une autre réservation |
| `booking_not_found` | Pas de telle réservation pour cette cliente dans votre application (celles des autres applications ne sont jamais visibles) |

Le secret Technas et le jeton de la cliente restent sur votre serveur : jamais dans une page.

Un prestataire ou un salon gère tout son compte depuis votre produit, jamais depuis un écran BeautyGo :

```js
const pro = t.beautygo.as(jetonDAcces);
const moi = await pro.me.get();
if (moi.scope !== "account") {
  await pro.link.request();           // BeautyGo lui envoie un code par e-mail
  await pro.link.confirm(codeSaisi);  // elle le saisit dans votre interface
}
const semaine = await pro.provider.agenda.list({ from: "2027-01-11", to: "2027-01-17" });
await pro.provider.services.create({ name: "Tresses", price: 60, duration_minutes: 180 });
// Tout le reste de ce que font les apps BeautyGo, par sa route :
const clientes = await pro.api.get("/bookings/stylist/me/clients");
```

Les corps et les réponses de `api` et de `provider` sont ceux de BeautyGo. L'argent (versements, formule,
cartes cadeaux) est en lecture seule pour l'instant. Chaque appel passe par Technas avec votre clé et son
jeton : rien n'atteint BeautyGo en direct.

## Votre usage du mois (`t.usage`)

```js
const usage = await t.usage.get();              // ce mois-ci, mois calendaire de Paris
await t.usage.get({ month: "2026-11" });        // un mois passé
```

**Rien ici ne vous est facturé** : BeautyGo est payé par la formule BeautyGo des prestataires beauté. Ces compteurs mesurent ce que votre application apporte, et un plafond large ne sert qu'à se garder des abus ; les réservations ne sont jamais plafonnées.
Le secret désigne le projet : vous ne lisez jamais que vos propres compteurs. Chaque appel `/v1` compte ;
une réservation BeautyGo compte une fois, même quand un réessai avec la même `idempotencyKey` la rejoue.
Dès 80 % d'un plafond, les réponses portent `X-Usage-Warning: bookings_created=85%`. Tant que `blocking`
vaut false, rien n'est refusé. Allumé et plafond atteint, seul ce qui DÉMARRE quelque chose (un nouveau
paiement, une nouvelle réservation) est refusé avec `usage_limit_reached` (l'erreur porte `metric`,
`used`, `limit`, `month`) ; lire, annuler, déplacer, rembourser marchent toujours.

## Tests

```bash
npm install && npm test
```

Licence MIT.
