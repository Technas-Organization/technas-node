// A limit reached is a typed error, never raw JSON (18/12/2026). That day the WhatsApp hub cut a number without a
// word; now every limit is in the Console, and a call that hits one throws `LimitReached` with the limit as a
// `Limit` constant, whatever the product. It stays the error of its product: code that catches it keeps working.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Limit, LimitReached, Period, createTechnas } from "../src/index.js";
import { PayLimitReached, TechnasPayError } from "../src/pay.js";
import { TechnasError } from "../src/whatsapp.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const SANDBOX_DAY = { code: "sandbox_rate_limited", message: "Test keys are limited to 5000 requests per day.", limit: 5000,
  period: "day", limit_code: "sandbox_requests_per_day", retry_after: 3600 };

const refusing = (status, body, headers = {}) => createTechnas({ secret: SECRET,
  fetch: async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } }) });

test("WhatsApp: a test key out of requests for the day", async () => {
  const t = refusing(429, SANDBOX_DAY);
  const error = await t.whatsapp.lines.list().catch((e) => e);
  assert.ok(error instanceof LimitReached && error instanceof TechnasError);
  assert.equal(error.limit, Limit.SANDBOX_REQUESTS_PER_DAY);
  assert.equal(error.value, 5000);
  assert.equal(error.period, Period.DAY);
  assert.equal(error.retryAfter, 3600);
  assert.equal(error.code, "sandbox_rate_limited");
  assert.equal(error.status, 429);
});

test("AI: Retry-After is read from the header, the limit stays null when the server names none", async () => {
  const t = refusing(429, { code: "rate_limited", message: "Too many requests" }, { "Retry-After": "17" });
  const error = await t.llm.chat({ model: "fast", messages: [{ role: "user", content: "Bonjour" }] }).catch((e) => e);
  assert.ok(error instanceof LimitReached);
  assert.equal(error.retryAfter, 17);
  assert.equal(error.limit, null);
});

test("other refusals are not limits", async () => {
  const t = refusing(404, { code: "not_found", message: "No such line" });
  const error = await t.whatsapp.lines.list().catch((e) => e);
  assert.ok(error instanceof TechnasError && !(error instanceof LimitReached));
});

test("Pay: a 429 is a limit and still a TechnasPayError", async () => {
  const t = refusing(429, SANDBOX_DAY, { "Retry-After": "3600" });
  const error = await t.pay.payments.get("9c1f0a10-2222-4333-8444-555566667777").catch((e) => e);
  assert.ok(error instanceof PayLimitReached && error instanceof TechnasPayError && error instanceof LimitReached);
  assert.equal(error.status, 429);
});

test("Pay: the other refusals pass unchanged", async () => {
  const t = refusing(409, { code: "reference_conflict", message: "Reference already used" });
  const error = await t.pay.payments.getByReference("order-42").catch((e) => e);
  assert.ok(error instanceof TechnasPayError && !(error instanceof LimitReached));
});

test("each limit of the Console is a constant", () => {
  assert.deepEqual(new Set(Object.values(Limit)), new Set([
    "messages_per_person_day", "team_messages_per_person_day", "burst_per_person", "message_size", "handoff_notices_per_hour",
    "ai_tokens_per_day", "ai_credits", "function_calls_per_day", "function_calls_per_minute", "function_concurrent_calls",
    "pending_reminders", "web_requests_per_day", "web_requests_per_minute", "web_requests_per_visitor_minute",
    "api_requests_per_minute", "sandbox_requests_per_minute", "sandbox_requests_per_day", "collect_cap_individual",
    "images_per_day", "images_concurrent", "scheduled_sends_per_run", "account_messages_per_day", "account_messages_per_month",
    "bot_messages_per_user_day", "bot_messages_per_user_month", "group_turns_per_hour",
    "group_taps_per_person_hour", "group_taps_per_day"]));
  assert.ok(Object.isFrozen(Limit) && Object.isFrozen(Period));
});
