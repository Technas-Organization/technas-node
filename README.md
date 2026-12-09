# Technas for JavaScript and TypeScript

Payments and user accounts behind **one client and one secret**. [Lire en français](README.fr.md).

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
```

## Pick your package

Like a toolkit that ships in several builds, Technas comes in variants. Same code, different cuts:

| You want | Install |
|---|---|
| Everything | `technas` (this package): `import { createTechnas } from "technas"` |
| Payments only | [`@technas/pay`](https://github.com/Technas-Organization/technas-pay-node), or `import { createPay } from "technas/pay"` |
| User accounts only | [`@technas/accounts`](https://github.com/Technas-Organization/technas-accounts-node), or `import { createTechnasAccounts } from "technas/accounts"` |

The full package depends on the thin ones, never the reverse: a thin package pulls in nothing from
another product. The entry points `technas/pay` and `technas/accounts` let a bundler keep only the product you import.

## Install

```bash
npm install github:Technas-Organization/technas-node#v0.1.0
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

Each product keeps its own documentation: [payments](https://github.com/Technas-Organization/technas-pay-node#readme),
[accounts](https://github.com/Technas-Organization/technas-accounts-node#readme). The full API reference lives in the console
(**Developers › Reference**).

## BeautyGo behind your own screens (`t.beautygo`)

Your clients find a beauty professional, book, pay the deposit, cancel, leave a review and write to her
**inside your site or app**, under your brand. The rules (prices, quotas, pauses, deposits) stay decided by
BeautyGo's servers: the module sends the call and gives the answer back.

| | Status | |
|---|---|---|
| `t.beautygo.site({ key })` | **live** | The page of ONE professional or ONE salon, with the public key she gives you (`bgo_pk_…`): profile, services, hours, slots, portfolio, reviews, offers, products. It is the [`@beautygo/site`](https://github.com/Technas-Organization/beautygo-js) client. |
| `t.beautygo.siteServer({ secretKey })` | **live** | Her portfolio and profile data, with her secret key (`bgs_…`). Server only. |
| `t.beautygo.providers`, `.categories` | preview | `search`, `get`, `hours`, `slots`, `reviews` |
| `t.beautygo.as(token).me` | preview | `get`, `update`, `delete`: the BeautyGo account of the client signed in with `t.accounts` |
| `t.beautygo.as(token).bookings` | preview | `create`, `list`, `get`, `cancel`, `reschedule`, `payDeposit`, `review` |
| `t.beautygo.as(token).conversations` / `.notifications` | preview | `list`, `open`, `messages`, `send` / `list`, `markRead`, `markAllRead` |
| `t.beautygo.webhooks.verify` | preview | Signed events (`booking.created`, `payment.succeeded`…) |

**Preview**: the route is specified, not open yet; the call answers `not_found`. `STATUS` (in
`technas/beautygo`) says, journey by journey, what is live.

```js
const t = createTechnas();

// Live: one professional's page, with her key.
const site = await t.beautygo.site({ key: process.env.BEAUTYGO_KEY }).site();

// Preview: the client is signed in on your side with Technas Accounts (t.accounts.config()).
const client = t.beautygo.as(accessToken);
const booking = await client.bookings.create({ providerId, serviceId, startAt: "2027-01-12T10:00:00+01:00" });
if (booking.deposit.required) {
  const { checkoutUrl } = await client.bookings.payDeposit(booking.id, { returnUrl: "https://your-site.example/thanks" });
  // Send her to checkoutUrl. The deposit is paid when BeautyGo says so (payment.succeeded), never on the return alone.
}
```

The Technas secret and the client's token stay on your server: never in a page.

## Tests

```bash
npm install && npm test
```

MIT licence.
