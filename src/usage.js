// What your project used this month, against your plan's limits.
//
//   const usage = await t.usage.get();                 // this month (Europe/Paris)
//   const november = await t.usage.get({ month: "2026-11" });
//
// The secret decides the project: you only ever read your own counters.
import { TechnasError } from "@technas/accounts";

import { DEFAULT_BASE_URL, parseSecret, usageDetails } from "./beautygo.js";

const VERSION = "0.3.0";
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function metric(raw) {
  return { used: raw?.used ?? 0, limit: raw?.limit ?? null, percent: raw?.percent ?? null,
    warning: raw?.warning === true, exceeded: raw?.exceeded === true };
}

/** @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options] */
export function createUsage(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  const secret = () => (parsed ??= parseSecret(options.secret));

  return {
    /** This month's usage, or a past month's (`"YYYY-MM"`). */
    async get({ month } = {}) {
      if (month !== undefined && (typeof month !== "string" || !MONTH_RE.test(month))) {
        throw new TechnasError("invalid_request", 'month: "YYYY-MM", e.g. "2026-11"');
      }
      const url = new URL(`${baseUrl}/v1/usage`);
      if (month) url.searchParams.set("month", month);
      let response;
      try {
        response = await (options.fetch ?? fetch)(url, { method: "GET", headers: {
          Authorization: `Bearer ${secret().apiKey}`, "User-Agent": `technas-node/${VERSION} usage` } });
      } catch {
        throw new TechnasError("unavailable", "Technas could not be reached");
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const error = new TechnasError(data?.code ?? (response.status >= 500 ? "unavailable" : "request_refused"),
          data?.message ?? `HTTP ${response.status}`, response.status, data?.errors ?? []);
        usageDetails(error, data);
        throw error;
      }
      return {
        month: data.month, timezone: data.timezone ?? "Europe/Paris", plan: data.plan ?? null, blocking: data.blocking === true,
        apiCalls: metric(data.metrics?.api_calls), bookingsCreated: metric(data.metrics?.bookings_created),
        apiCallsByFamily: { ...(data.api_calls_by_family ?? {}) },
      };
    },
  };
}
