// Paying the balance (what is still due on a bill) from the public tracking page. Pure helpers shared by the page, its APIs and the bill page.
//
// Rules (same as the delivery payment): the amount is ALWAYS read from the bill on the server, never from the browser; a UPI payment is
// only a claim until the shop has checked its own UPI app and marks it paid; nothing is ever confirmed automatically.

export const BALANCE_METHODS = ["UPI", "COD", "STORE"] as const;
export type BalanceMethod = (typeof BALANCE_METHODS)[number];
export const BALANCE_STATUSES = ["PENDING", "CONFIRMED", "REJECTED"] as const;
export type BalanceStatus = (typeof BALANCE_STATUSES)[number];

export const isBalanceMethod = (v: unknown): v is BalanceMethod => typeof v === "string" && (BALANCE_METHODS as readonly string[]).includes(v);

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * The UPI note (tn=) that lets the shop match a payment to a bill in their UPI app:
 * OPTIBILL-<bill>-DELIVERY, OPTIBILL-<bill>-BALANCE or OPTIBILL-<bill>-BALANCE+DELIVERY.
 */
export function upiReference(billNo: string, parts: { balance: boolean; delivery: boolean }): string {
  const tail = parts.balance && parts.delivery ? "BALANCE+DELIVERY" : parts.balance ? "BALANCE" : "DELIVERY";
  return `OPTIBILL-${billNo}-${tail}`;
}

/**
 * The balance a NEW payment should include: everything still due, unless the customer has already said how they will pay it
 * (a PENDING payment): then it must not be asked for twice. After a REJECTED claim it is asked for again.
 */
export function balanceToCollect(bill: { amountDue: number; balancePaymentStatus: string | null }): number {
  if (bill.balancePaymentStatus === "PENDING") return 0;
  return bill.amountDue > 0 ? round2(bill.amountDue) : 0;
}

export const BALANCE_METHOD_LABELS: Record<BalanceMethod, string> = { UPI: "UPI", COD: "Cash on delivery", STORE: "At the shop" };
