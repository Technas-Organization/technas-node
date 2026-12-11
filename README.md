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
| `t.beautygo.as(token).me` | preview | `get`, `update`, `unlink`: the BeautyGo account of the person signed in with `t.accounts`. `role` says client or provider, `scope` says how much your app may do |
| `t.beautygo.as(token).link` | preview | `request`, `confirm(code)`: consent to manage an account that existed before your app. BeautyGo e-mails a one-time code; the person types it in your interface |
| `t.beautygo.as(token).api` | preview | The whole account, by the routes the BeautyGo apps call: `get`, `post`, `put`, `patch`, `delete`, `request`. A closed catalogue (`BEAUTYGO_ROUTES`, `routeFor`): a call outside it never leaves |
| `t.beautygo.as(token).provider` | preview | Running a professional's or a salon's account: `profile`, `services`, `hours`, `timeBlocks`, `vacations`, `agenda`, `clients`, `stats`, `products`, `offers`, `portfolio`, `site`, `subscription` |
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

A professional or a salon runs the whole account from your product, never from a BeautyGo screen:

```js
const pro = t.beautygo.as(accessToken);
const me = await pro.me.get();
if (me.scope !== "account") {
  await pro.link.request();          // BeautyGo e-mails her a code
  await pro.link.confirm(codeTyped); // she types it in your interface
}
const week = await pro.provider.agenda.list({ from: "2027-01-11", to: "2027-01-17" });
await pro.provider.services.create({ name: "Braids", price: 60, duration_minutes: 180 });
// Anything else the BeautyGo apps do, by its route:
const clients = await pro.api.get("/bookings/stylist/me/clients");
```

Bodies and answers of `api` and `provider` are BeautyGo's own. Money (payouts, plan, gift cards) is read-only
for now. Every call goes through Technas with your key and her token: nothing reaches BeautyGo directly.

### Times and refusals

- **Every time carries its offset.** `startAt` is sent as `"2027-01-12T10:00:00+01:00"`, `"…Z"` or a `Date`;
  a time without an offset (`"2027-01-12T10:00"`) is refused before it leaves, because it does not say which
  instant (10:00 in Paris or in Lomé). A booking comes back with `startAt` (and `proposedStartAt`, a new time
  waiting for an answer) written at the **venue's** local time with its offset, and `timezone`, the venue's IANA
  zone (`"Europe/Paris"`). Show the venue's time to the client ("10:00, Paris time"): converting it to her phone's
  zone makes someone travelling arrive at the wrong hour.
- **A refusal has a stable `code`**, and sometimes `reason` / `reasons` (keywords, on the thrown `TechnasError`) saying why. Show your own
  sentence for the code; `message` is a fallback.

| `code` | When |
|---|---|
| `slot_unavailable` | The time is not open with this provider. `reason`: `break`, `outside_hours`, `closed_day`, `day_off`, `time_off`, `public_holiday`, `salon_closed`, `unavailable` |
| `too_many_open_bookings` | She already has a request waiting for this provider for this service, maybe made in another app or in the BeautyGo app: wait for the answer or cancel that request where it was made |
| `provider_not_found` | No such provider for this key (a test key books only demonstration providers) |
| `service_not_found` | No such service for this provider |
| `deposit_not_supported`, `salon_not_supported` | Not bookable through this API yet |
| `idempotency_key_reused` | The same `idempotencyKey` was already used for a different booking |
| `booking_not_found` | No such booking for this client in your app (other apps' bookings are never visible) |

The Technas secret and the person's token stay on your server: never in a page.

## Your usage this month (`t.usage`)

```js
const usage = await t.usage.get();              // this month, Europe/Paris calendar
// { month: "2026-12", plan: "standard", blocking: false,
//   apiCalls: { used: 17000, limit: 2000000, percent: 0, warning: false, exceeded: false },
//   bookingsCreated: { used: 3, limit: null, … }, apiCallsByFamily: { beautygo: 12000, payments: 5000 } }
await t.usage.get({ month: "2026-11" });        // a past month
```

**Nothing here is billed to you**: BeautyGo is paid by the beauty professionals' own BeautyGo plans. These counters measure what your app brings, and a generous limit only guards against abuse; bookings are never capped.
The secret decides the project: you only ever read your own counters. Every `/v1` call counts; a
BeautyGo booking counts once, even when a retry with the same `idempotencyKey` replays it. From 80 % of
a limit, answers carry `X-Usage-Warning: bookings_created=85%`. While `blocking` is false, nothing is
refused. When it is on and a limit is reached, only what STARTS something (a new payment, a new booking)
is refused with `usage_limit_reached` (the error carries `metric`, `used`, `limit`, `month`); reading,
cancelling, rescheduling and refunding always work.

## Tests

```bash
npm install && npm test
```

MIT licence.
