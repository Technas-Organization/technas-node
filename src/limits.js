// A limit reached is a typed error, never raw JSON (18/12/2026). Every limit that can stop a bot or a call is
// shown in the Console (Developers › Limits); a call that hits one throws `LimitReached`, whatever the product,
// with the limit as a constant. `LimitReached` is also a `TechnasError` (and `PayLimitReached` a `TechnasPayError`):
// code that already catches those keeps working. `err instanceof LimitReached` is true for both.

/** The limits, with the codes the Console shows. */
export const Limit = Object.freeze({
  // WhatsApp messages (per person: the bot stops answering that person until midnight UTC)
  MESSAGES_PER_PERSON_DAY: "messages_per_person_day",
  TEAM_MESSAGES_PER_PERSON_DAY: "team_messages_per_person_day",
  BURST_PER_PERSON: "burst_per_person",
  MESSAGE_SIZE: "message_size",
  HANDOFF_NOTICES_PER_HOUR: "handoff_notices_per_hour",
  // AI
  AI_TOKENS_PER_DAY: "ai_tokens_per_day",
  AI_CREDITS: "ai_credits",
  // Hosted bots and functions
  FUNCTION_CALLS_PER_DAY: "function_calls_per_day",
  FUNCTION_CALLS_PER_MINUTE: "function_calls_per_minute",
  FUNCTION_CONCURRENT_CALLS: "function_concurrent_calls",
  PENDING_REMINDERS: "pending_reminders",
  // Web addresses of hosted bots
  WEB_REQUESTS_PER_DAY: "web_requests_per_day",
  WEB_REQUESTS_PER_MINUTE: "web_requests_per_minute",
  WEB_REQUESTS_PER_VISITOR_MINUTE: "web_requests_per_visitor_minute",
  // API
  API_REQUESTS_PER_MINUTE: "api_requests_per_minute",
  SANDBOX_REQUESTS_PER_MINUTE: "sandbox_requests_per_minute",
  SANDBOX_REQUESTS_PER_DAY: "sandbox_requests_per_day",
  // Technas Pay
  COLLECT_CAP_INDIVIDUAL: "collect_cap_individual",
});

export const Period = Object.freeze({ MINUTE: "minute", HOUR: "hour", DAY: "day", MONTH: "month" });

// The error codes that mean "a limit was reached" when the server names no limit.
const CODES = new Set(["rate_limited", "sandbox_rate_limited", "too_many_requests", "limit_reached"]);

/** @internal Whether a refusal is a limit reached: a 429, or a body that names a limit. */
export function isLimit(status, data) {
  if (status === 429) return true;
  return data !== null && typeof data === "object" && (Boolean(data.limit_code) || CODES.has(data.code));
}

function whole(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.trunc(raw);
  if (typeof raw === "string" && /^\s*\d+\s*$/.test(raw)) return Number(raw.trim());
  return null;
}

/** @internal Sets `limit`, `value`, `period`, `retryAfter` from the body of the refusal and the Retry-After header. */
export function fill(error, data, retryAfter) {
  const body = data !== null && typeof data === "object" ? data : {};
  error.isLimitReached = true;
  error.limit = typeof body.limit_code === "string" && body.limit_code ? body.limit_code : null;
  error.value = whole(body.limit);
  error.period = typeof body.period === "string" && body.period ? body.period : null;
  error.retryAfter = whole(retryAfter) ?? whole(body.retry_after);
  return error;
}

export { LimitReached } from "./whatsapp.js";
