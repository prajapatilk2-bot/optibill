import { HttpError, isDateStr, str } from "@/lib/http";
import { dayStart } from "@/lib/dates";
import { PAYMENT_MODES } from "@/lib/types";
import { Prisma } from "@prisma/client";
import { readPayments, round2, summarizePayments, type PaymentEntry } from "@/lib/payments";
import { formatMoney } from "@/lib/format";

/** Validate one payment entry from the browser. */
export function parsePaymentEntry(raw: unknown, label: string, now: Date, keepPaidAt = false): PaymentEntry {
  const r = (raw ?? {}) as Record<string, unknown>;
  const mode = typeof r.mode === "string" ? r.mode : "";
  if (!(PAYMENT_MODES as readonly string[]).includes(mode)) throw new HttpError(400, `${label}: choose a payment mode`);
  const amount = Number(r.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) throw new HttpError(400, `${label}: enter an amount greater than 0`);
  const note = str(r.note ?? r.notes);
  if (note && note.length > 200) throw new HttpError(400, `${label}: note is too long`);
  // When editing a bill, a payment keeps the time it was originally received
  const kept = keepPaidAt && typeof r.paidAt === "string" && !Number.isNaN(Date.parse(r.paidAt)) ? new Date(r.paidAt) : now;
  // Editing a bill sends its existing payments back: one that came in through the tracking link keeps that mark, its reference and its
  // claimed time. A payment entered by hand is always "manual": nobody can add a "paid via tracking link" payment from a form.
  const tracked = keepPaidAt && (r.source === "tracking_link" || r.via === "TRACKING_LINK");
  const ref = tracked && typeof r.ref === "string" && r.ref.trim() ? r.ref.trim().slice(0, 80) : null;
  const claimedAt = tracked && typeof r.claimedAt === "string" && !Number.isNaN(Date.parse(r.claimedAt)) ? new Date(r.claimedAt).toISOString() : null;
  return {
    mode: mode as PaymentEntry["mode"],
    amount: round2(amount),
    ...(note ? { note } : {}),
    paidAt: kept.toISOString(),
    source: tracked ? ("tracking_link" as const) : ("manual" as const),
    ...(keepPaidAt && r.channel === "cod" ? { channel: "cod" as const } : {}), // cash collected on delivery keeps its mark when a bill is edited
    ...(ref ? { ref } : {}),
    ...(claimedAt ? { claimedAt } : {}),
  };
}

/** Payments for a new bill. Accepts `payments: [...]` (may be empty = unpaid) or the old single `paymentMode`. */
export function parseNewBillPayments(body: Record<string, unknown>, total: number, now = new Date(), keepPaidAt = false): PaymentEntry[] {
  let payments: PaymentEntry[];
  if (Array.isArray(body.payments)) {
    if (body.payments.length > 20) throw new HttpError(400, "Too many payment entries");
    payments = body.payments.map((p, i) => parsePaymentEntry(p, `Payment ${i + 1}`, now, keepPaidAt));
  } else if (["cashAmount", "upiAmount", "cardAmount"].some((k) => body[k] !== undefined)) {
    // New-bill form: how much came in as Cash / UPI / Card (the balance is simply what is still due)
    payments = [["Cash", body.cashAmount], ["UPI", body.upiAmount], ["Card", body.cardAmount]]
      .filter(([, v]) => v !== undefined && v !== null && v !== "" && Number(v) !== 0)
      .map(([mode, amount]) => parsePaymentEntry({ mode, amount }, `${mode} amount`, now));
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

/**
 * The per-mode columns kept on the bill next to its `payments` list (used by the daily report): cash / UPI / card sums and
 * dueAmount (= amountDue). Money taken in another mode ("Other") is only in amountPaid.
 */
export function paymentColumns(payments: PaymentEntry[], amountDue: number) {
  const sum = (mode: string) => round2(payments.filter((p) => p.mode === mode).reduce((t, p) => t + p.amount, 0));
  return { cashAmount: sum("Cash"), upiAmount: sum("UPI"), cardAmount: sum("Card"), dueAmount: amountDue };
}

/**
 * Adds one payment to a bill inside a transaction: locks the bill, appends the entry and recalculates paid / due / status.
 * `capToDue` = the amount may be more than what is still due (it is then reduced to the due amount; returns null when nothing is due).
 * Without it, an amount above the due amount is refused (the "record a payment" dialog).
 */
export async function addBillPaymentTx(tx: Prisma.TransactionClient, id: number, entry: PaymentEntry, opts: { capToDue?: boolean } = {}) {
  await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id} FOR UPDATE`; // two people recording payments at once can't overwrite each other
  const fresh = await tx.bill.findUniqueOrThrow({ where: { id } });
  // what is owed now: the bill's worth after returns, minus what the customer has paid and not had back (returnCredit / refundedAmount stay 0 on bills without returns)
  const due = round2(fresh.total - fresh.returnCredit - (fresh.amountPaid - fresh.refundedAmount));
  let amount = entry.amount;
  if (due <= 0) {
    if (opts.capToDue) return null;
    throw new HttpError(400, "This bill is already fully paid");
  }
  if (Math.round(amount * 100) > Math.round(due * 100)) {
    if (!opts.capToDue) throw new HttpError(400, `Amount is more than the due amount (${formatMoney(due)})`);
    amount = due;
  }
  const payments = [...readPayments(fresh.payments), { ...entry, amount }];
  const s = summarizePayments(fresh.total, payments);
  const netPaid = round2(s.amountPaid - fresh.refundedAmount);
  const amountDue = Math.max(0, round2(fresh.total - fresh.returnCredit - netPaid));
  const paymentStatus = amountDue <= 0 ? "PAID" : netPaid > 0 ? "PARTIAL" : "UNPAID";
  return tx.bill.update({
    where: { id },
    data: {
      payments: payments as unknown as Prisma.InputJsonValue,
      amountPaid: s.amountPaid,
      amountDue,
      paymentStatus,
      primaryPaymentMode: s.primaryPaymentMode,
      ...paymentColumns(payments, amountDue),
      dueDate: amountDue > 0 ? fresh.dueDate : null, // nothing left to wait for
    },
  });
}
