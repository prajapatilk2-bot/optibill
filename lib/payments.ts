import { PAYMENT_MODES, type PaymentMode } from "@/lib/types";

// Payment rules shared by the server and the screens.

export const PAYMENT_STATUSES = ["PAID", "PARTIAL", "UNPAID"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = { PAID: "Paid", PARTIAL: "Partial", UNPAID: "Unpaid" };
export const PAYMENT_STATUS_STYLES: Record<PaymentStatus, string> = {
  PAID: "bg-green-100 text-green-800",
  PARTIAL: "bg-orange-100 text-orange-800",
  UNPAID: "bg-red-100 text-red-800",
};

export interface PaymentEntry {
  mode: PaymentMode;
  amount: number;
  note?: string;
  paidAt?: string; // ISO time the payment was recorded
  /**
   * How the payment was received (audit trail): "tracking_link" = the customer paid online from their tracking page and the shop
   * confirmed it; "manual" = recorded by the shop (a missing value, on older payments, means the same).
   */
  source?: "tracking_link" | "manual";
  /** the reference the customer's UPI payment carried, e.g. OPTIBILL-<bill>-BALANCE (tracking_link only) */
  ref?: string;
  /** tracking_link only: when the customer said they had paid (paidAt is when the shop confirmed it) */
  claimedAt?: string;
  /** "cod" = cash collected when the order was delivered (reports show it apart from other cash) */
  channel?: "cod";
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const cents = (n: number) => Math.round(n * 100);

export const isPaymentStatus = (v: unknown): v is PaymentStatus => typeof v === "string" && (PAYMENT_STATUSES as readonly string[]).includes(v);

/** Paid / due / status / primary mode for a bill total and its payment entries. */
export function summarizePayments(total: number, payments: PaymentEntry[]) {
  const paidC = payments.reduce((s, p) => s + cents(p.amount), 0);
  const totalC = cents(total);
  const amountPaid = paidC / 100;
  const amountDue = Math.max(0, totalC - paidC) / 100;
  const paymentStatus: PaymentStatus = paidC >= totalC ? "PAID" : paidC <= 0 ? "UNPAID" : "PARTIAL";

  // Primary mode = the mode that received the most money (first one wins a tie).
  const byMode = new Map<PaymentMode, number>();
  for (const p of payments) byMode.set(p.mode, (byMode.get(p.mode) ?? 0) + cents(p.amount));
  let primaryPaymentMode: PaymentMode | null = null;
  let best = -1;
  for (const [mode, c] of byMode) {
    if (c > best) {
      best = c;
      primaryPaymentMode = mode;
    }
  }
  return { amountPaid, amountDue, paymentStatus, primaryPaymentMode };
}

/** Defensive read of the stored JSON (ignores anything malformed). */
export function readPayments(json: unknown): PaymentEntry[] {
  if (!Array.isArray(json)) return [];
  const out: PaymentEntry[] = [];
  for (const r of json) {
    const e = r as Partial<PaymentEntry> | null;
    if (!e || !(PAYMENT_MODES as readonly string[]).includes(e.mode as string)) continue;
    const amount = Number(e.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const tracked = e.source === "tracking_link" || (e as { via?: unknown }).via === "TRACKING_LINK"; // "via" = the first version of this field
    out.push({
      mode: e.mode as PaymentMode,
      amount: round2(amount),
      ...(typeof e.note === "string" && e.note ? { note: e.note } : {}),
      ...(typeof e.paidAt === "string" ? { paidAt: e.paidAt } : {}),
      ...(tracked ? { source: "tracking_link" as const } : e.source === "manual" ? { source: "manual" as const } : {}),
      ...(tracked && typeof e.ref === "string" && e.ref ? { ref: e.ref.slice(0, 80) } : {}),
      ...(e.channel === "cod" ? { channel: "cod" as const } : {}),
      ...(tracked && typeof e.claimedAt === "string" && !Number.isNaN(Date.parse(e.claimedAt)) ? { claimedAt: e.claimedAt } : {}),
    });
  }
  return out;
}

/** "Advance Received" while a balance is still due, "Amount Paid" once the bill is settled. */
export const paidLabel = (amountDue: number) => (amountDue > 0 ? "Advance Received" : "Amount Paid");

/** Items subtotal before the discount (the stored total is already after the discount). */
export const subtotalOf = (total: number, discountAmount: number) => round2(total + discountAmount);

/** "Cash", "Cash +1" (two modes) or "—" (nothing paid) */
export function modesLabel(payments: PaymentEntry[]): string {
  const modes = [...new Set(payments.map((p) => p.mode))];
  if (modes.length === 0) return "—";
  return modes.length === 1 ? modes[0] : `${modes[0]} +${modes.length - 1}`;
}
