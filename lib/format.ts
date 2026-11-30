const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatMoney = (n: number) => `₹${money.format(n || 0)}`;

import { APP_TIMEZONE } from "./dates";

const isDateOnly = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Accepts an ISO datetime (shown in the shop timezone) or a plain YYYY-MM-DD date. */
export function formatDate(v: string | Date | null | undefined): string {
  if (!v) return "—";
  const opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" };
  if (isDateOnly(v)) return new Date(`${v}T00:00:00`).toLocaleDateString("en-IN", opts);
  return new Date(v).toLocaleDateString("en-IN", { ...opts, timeZone: APP_TIMEZONE });
}

export function formatTime(v: string | Date): string {
  return new Date(v).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: APP_TIMEZONE });
}

export const formatDateTime = (v: string | Date) => `${formatDate(v)}, ${formatTime(v)}`;

export { toDateStr as todayStr, monthStartStr } from "./dates";

/** "-1.25 / -0.50 × 90" style summary for one eye */
export function eyeSummary(sph?: string | null, cyl?: string | null, axis?: string | null) {
  if (!sph && !cyl && !axis) return "—";
  const parts = [`SPH ${sph || "—"}`, `CYL ${cyl || "—"}`];
  if (axis) parts.push(`AXIS ${axis}`);
  return parts.join("  ");
}
