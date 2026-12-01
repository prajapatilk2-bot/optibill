import { dayEndExclusive, toDateStr } from "@/lib/dates";

// Pure date helpers for subscriptions (safe for client and server code).
// A subscription "ends on" a calendar day (shop timezone) and still works through that whole day: it is stored as
// the first moment AFTER that day.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WARN_DAYS = 7;

/** YYYY-MM-DD picked as the last valid day -> the stored end instant */
export const endFromDateStr = (s: string): Date => dayEndExclusive(s);

/** The last valid day (YYYY-MM-DD) of a stored end instant */
export const endToDateStr = (end: Date | string): string => toDateStr(new Date(new Date(end).getTime() - 1));

/** Whole days left (rounded up): 0 = already over. */
export function daysLeftUntil(end: Date | string | null | undefined, now = new Date()): number | null {
  if (!end) return null;
  const ms = new Date(end).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY_MS);
}

/** Today + N months as YYYY-MM-DD (day clamped to the month's length, e.g. 31 Jan + 1 month = 28/29 Feb). */
export function addMonthsStr(months: number, now = new Date()): string {
  const [y, m, d] = toDateStr(now).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

export const addDaysStr = (days: number, now = new Date()): string => toDateStr(new Date(now.getTime() + days * DAY_MS));

export const DURATIONS = [
  { value: "1m", label: "1 month", months: 1 },
  { value: "3m", label: "3 months", months: 3 },
  { value: "6m", label: "6 months", months: 6 },
  { value: "1y", label: "1 year", months: 12 },
  { value: "custom", label: "Custom date", months: 0 },
] as const;
export type Duration = (typeof DURATIONS)[number]["value"];

/** Plans are not used: a new client gets this far-off end date, i.e. it never expires (full access). Older clients keep their real dates. */
export const NO_EXPIRY_DATE = "2099-12-31";
/** true when a client's end date (YYYY-MM-DD) is a real expiry, false for the "never expires" placeholder */
export const hasExpiry = (endDate: string) => endDate < "2090-01-01";

export const PLANS = ["BASIC", "STANDARD", "PREMIUM"] as const;
export const PLAN_LABELS: Record<(typeof PLANS)[number], string> = { BASIC: "Basic", STANDARD: "Standard", PREMIUM: "Premium" };
export const planLabel = (p: string) => PLAN_LABELS[p as (typeof PLANS)[number]] ?? p;
export const TRIAL_DAYS = 14;

export type ClientStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "EXPIRED";

/** What a client really is right now: suspended stays suspended, anything past its end is expired. */
export function effectiveStatus(c: { status: string; subscriptionEnd: Date | string }, now = new Date()): ClientStatus {
  if (c.status === "SUSPENDED") return "SUSPENDED";
  if (new Date(c.subscriptionEnd).getTime() <= now.getTime()) return "EXPIRED";
  return c.status === "TRIAL" ? "TRIAL" : "ACTIVE";
}
