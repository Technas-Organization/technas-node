# Changelog

## 0.27.0

The limits of calls, as for messages.

- `bot.limits(new PerUser({ calls | callMinutes, per }), new PerBot({ calls | callMinutes, per }), new MaxCallDuration({ minutes }), { callAlerts, callMessage })`
  writes `limites_d_appel` in the manifest. The values are checked against the caps Technas keeps (`LIMIT_CAPS`): per
  person 20 calls a day, 200 a month, 120 minutes a day, 1,200 a month; for the whole bot 2,000 calls a day, 30,000 a
  month, 6,000 minutes a day, 100,000 a month; one call from 1 to 30 minutes; up to five alerts from 1 to 99 percent.
- `new PerUser({ messages, per })` declares the limit of messages of each person (`limites`).
- `bot.onLimit((hit, ctx) => ...)` receives `limit.reached` for a message or a call: a `LimitHit` with `channel`,
  `scope`, `calls`, `callMinutes`, `messages`, `period`, `count`, `resetsAt`, `first`, `reprise` and `localResume()`.
- `bot.onLimitNear((near, ctx) => ...)` receives `limit.near`: a `LimitNear` with `limit`, `percent`, `used`,
  `remaining`, `resetsAt`, `channel`, `scope`. It needs `callAlerts`.
- `ctx.limits.grant(person, { calls | callMinutes | unlimitedCalls | revokeCalls | messages | unlimited | revoke })`,
  `ctx.limits.revokeCalls(person)`, `ctx.limits.revoke(person)`: one thing per grant.
- `MaxPricePerMinute` (`PrixMaxParMinute`) in `bot.countries(...)`: `prix_max_minute_ueur`, whole micro-euros.
- `Period`, `LimitScope`, `PerUser`, `PerBot`, `MaxCallDuration`, `LimitMessage`, `LimitHit`, `LimitNear` are exported
  by `technas/bot`, so a hosted bot written with `technas/bot` alone can use them; `technas/functions` exports them too.
- Fixed: `technas check` and `technas deploy` refused a bot with `bot.onEnvelope` (`envelope.threshold` was not in the
  events the command knows).

Not in this version: reading the price and the usage of calls over HTTP.
