// The dashboard sections the owner can hide from staff. ONE list, used by the settings screen, the settings API (what may be saved),
// the dashboard page (what is drawn) and the dashboard API (what data staff are sent at all).
export const DASHBOARD_SECTIONS = [
  { key: "stats", label: "📊 Summary Stats", desc: "Top row: today's and this month's sales, collections, expenses." },
  { key: "daily_sales", label: "📅 Daily Sales", desc: "Today's total sales amount and bill count." },
  { key: "monthly_sales", label: "📆 Monthly Sales", desc: "This month's total sales amount and bill count." },
  { key: "balance_collections", label: "💰 Balance Collections", desc: "Money collected today on older bills." },
  { key: "outstanding_due", label: "⏳ Outstanding Due", desc: "Customers with unpaid balances." },
  { key: "reminders", label: "📅 Annual Reminders", desc: "Customers due for a yearly follow-up." },
  { key: "low_stock", label: "📦 Low Stock", desc: "Items running below their alert level." },
  { key: "payment_modes", label: "💳 Payment Modes", desc: "Breakdown of cash, UPI, card, etc." },
  { key: "recent_bills", label: "🧾 Recent Bills", desc: "The latest bills created in the shop." },
] as const;

export type DashboardSectionKey = (typeof DASHBOARD_SECTIONS)[number]["key"];
export const DASHBOARD_SECTION_KEYS: readonly string[] = DASHBOARD_SECTIONS.map((s) => s.key);

/** Keeps only known section keys (an unknown key is dropped, never trusted). */
export const cleanHiddenSections = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === "string" && DASHBOARD_SECTION_KEYS.includes(k)))] : [];

interface DashboardData {
  today: { sales: number; bills: number; collected: number; returns: number; refunded: number };
  balanceToday: { total: number; count: number; byMode: { mode: string; total: number; count: number }[] };
  collectedToday: number;
  month: { sales: number; bills: number; expenses: number | null; returns: number; refunded: number };
  outstanding: { amount: number; bills: number };
  lowStock: unknown[];
  paymentBreakdown: unknown[];
  recentBills: unknown[];
}

/**
 * What staff are SENT. A hidden section's figures are replaced by zeros / empty lists on the server, so they are not in the network
 * response either (hiding only in the browser would still leave the numbers visible in the page's developer tools).
 * A figure that two sections share (e.g. today's sales is in Summary Stats AND Daily Sales) is withheld only when BOTH are hidden.
 */
export function redactDashboard<T extends DashboardData>(d: T, hiddenKeys: readonly string[]): T {
  const hidden = new Set(hiddenKeys);
  const shown = (...keys: string[]) => keys.some((k) => !hidden.has(k));
  const out: T = { ...d };
  if (!shown("stats", "daily_sales")) {
    out.today = { sales: 0, bills: 0, collected: 0, returns: 0, refunded: 0 };
    out.collectedToday = 0;
  }
  if (!shown("stats", "monthly_sales")) out.month = { sales: 0, bills: 0, expenses: d.month.expenses === null ? null : 0, returns: 0, refunded: 0 };
  if (!shown("stats", "balance_collections")) out.balanceToday = { total: 0, count: 0, byMode: [] };
  if (!shown("outstanding_due")) out.outstanding = { amount: 0, bills: 0 };
  if (!shown("low_stock")) out.lowStock = [];
  if (!shown("payment_modes")) out.paymentBreakdown = [];
  if (!shown("recent_bills")) out.recentBills = [];
  return out;
}
