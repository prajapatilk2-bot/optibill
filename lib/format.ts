const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatMoney = (n: number) => `₹${money.format(n || 0)}`;

/** Accepts ISO datetime or YYYY-MM-DD */
export function formatDate(v: string | Date | null | undefined): string {
  if (!v) return "—";
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatTime(v: string | Date): string {
  return new Date(v).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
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
