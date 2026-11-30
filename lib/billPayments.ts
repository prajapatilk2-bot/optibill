import { HttpError, isDateStr, str } from "@/lib/http";
import { dayStart } from "@/lib/dates";
import { PAYMENT_MODES } from "@/lib/types";
import { round2, summarizePayments, type PaymentEntry } from "@/lib/payments";

/** Validate one payment entry from the browser. */
export function parsePaymentEntry(raw: unknown, label: string, now: Date, keepPaidAt = false): PaymentEntry {
  const r = (raw ?? {}) as Record<string, unknown>;
  const mode = typeof r.mode === "string" ? r.mode : "";
  if (!(PAYMENT_MODES as readonly string[]).includes(mode)) throw new HttpError(400, `${label}: choose a payment mode`);
  const amount = Number(r.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) throw new HttpError(400, `${label}: enter an amount greater than 0`);
  const note = str(r.note);
  if (note && note.length > 200) throw new HttpError(400, `${label}: note is too long`);
  // When editing a bill, a payment keeps the time it was originally received
  const kept = keepPaidAt && typeof r.paidAt === "string" && !Number.isNaN(Date.parse(r.paidAt)) ? new Date(r.paidAt) : now;
  return { mode: mode as PaymentEntry["mode"], amount: round2(amount), ...(note ? { note } : {}), paidAt: kept.toISOString() };
}

/** Payments for a new bill. Accepts `payments: [...]` (may be empty = unpaid) or the old single `paymentMode`. */
export function parseNewBillPayments(body: Record<string, unknown>, total: number, now = new Date(), keepPaidAt = false): PaymentEntry[] {
  let payments: PaymentEntry[];
  if (Array.isArray(body.payments)) {
    if (body.payments.length > 20) throw new HttpError(400, "Too many payment entries");
    payments = body.payments.map((p, i) => parsePaymentEntry(p, `Payment ${i + 1}`, now, keepPaidAt));
  } else if (typeof body.paymentMode === "string") {
    payments = total > 0 ? [parsePaymentEntry({ mode: body.paymentMode, amount: total }, "Payment", now)] : [];
  } else {
    payments = [];
  }
  const { amountPaid } = summarizePayments(total, payments);
  if (Math.round(amountPaid * 100) > Math.round(total * 100)) {
    throw new HttpError(400, "The payments add up to more than the bill total");
  }
  return payments;
}

/** Optional due date (YYYY-MM-DD) -> start of that day in the shop timezone. */
export function parseDueDate(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  if (!isDateStr(s)) throw new HttpError(400, "Invalid due date");
  return dayStart(s);
}
