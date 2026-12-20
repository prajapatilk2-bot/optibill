// The money rules of a return / refund / exchange. PURE (no database): the server uses them to decide, and the screen uses the very same
// functions for its live preview, so what the person sees is what is saved. Everything is worked out in whole paise to avoid rounding drift.
//
// A bill keeps its original total and payments. Returns are recorded next to it, and two running totals on the bill keep the due right:
//    returnCredit   = value credited back to the customer (returned goods, or a refund-only amount) MINUS the value of exchange goods given
//    refundedAmount = money paid back
//    what the customer owes now  =  max(0, total - returnCredit - (amountPaid - refundedAmount))

export type ReturnType = "REFUND" | "RETURN" | "EXCHANGE";
export const RETURN_TYPES: readonly ReturnType[] = ["REFUND", "RETURN", "EXCHANGE"];
export const REFUND_MODES = ["Cash", "UPI", "Card", "Other"] as const;
export type RefundMode = (typeof REFUND_MODES)[number];
export type Disposition = "INVENTORY" | "SCRAP";

export const paise = (n: number) => Math.round((n + Number.EPSILON) * 100);
export const rupees = (p: number) => p / 100;

export interface BillMoney {
  total: number;
  returnCredit: number;
  amountPaid: number;
  refundedAmount: number;
}

/** What the customer still owes on the bill, in paise */
export function dueNowPaise(b: BillMoney): number {
  return Math.max(0, paise(b.total) - paise(b.returnCredit) - (paise(b.amountPaid) - paise(b.refundedAmount)));
}

/** The status the bill should show after money moves: PAID when nothing is owed, UNPAID when nothing is left paid in, else PARTIAL. */
export function statusAfter(duePaise: number, netPaidPaise: number): "PAID" | "PARTIAL" | "UNPAID" {
  if (duePaise <= 0) return "PAID";
  return netPaidPaise > 0 ? "PARTIAL" : "UNPAID";
}

/**
 * What each bill line is really worth after the bill-level discount: the difference between the lines' sum and the bill total is spread over the
 * lines that can carry it (in proportion to their amounts, the last paise to the largest), so the values always add up to EXACTLY the bill total.
 * `eligible` = false for lines that never take part in a discount (the membership fee).
 */
export function lineValues(lines: { id: number; total: number; eligible: boolean }[], billTotal: number): Map<number, number> {
  const w = lines.map((l) => paise(l.total));
  const sum = w.reduce((a, b) => a + b, 0);
  const delta = sum - paise(billTotal); // positive = a bill-level discount; negative = something added on top
  const share = new Array<number>(lines.length).fill(0);

  // spreads `amount` (paise, >= 0) over the given lines in proportion to their amounts; the last paise go to the biggest remainders
  const spread = (amount: number, pool: number[]) => {
    const base = pool.reduce((a, i) => a + w[i], 0);
    if (amount <= 0 || base <= 0) return;
    let given = 0;
    const rema: { i: number; r: number }[] = [];
    for (const i of pool) {
      const exact = (amount * w[i]) / base;
      const f = Math.floor(exact);
      share[i] += f;
      given += f;
      rema.push({ i, r: exact - f });
    }
    rema.sort((a, b) => b.r - a.r || a.i - b.i);
    for (let k = 0; k < amount - given; k++) share[rema[k % rema.length].i] += 1;
  };

  const eligible = lines.map((l, i) => (l.eligible && w[i] > 0 ? i : -1)).filter((i) => i >= 0);
  const others = lines.map((_, i) => i).filter((i) => w[i] > 0 && !eligible.includes(i));
  if (delta > 0) {
    // a discount sits on the lines that can carry it; if it is somehow bigger than they are worth, the rest goes on the other lines (never below zero)
    const eligBase = eligible.reduce((a, i) => a + w[i], 0);
    const first = eligible.length ? Math.min(delta, eligBase) : 0;
    spread(first, eligible);
    spread(delta - first, eligible.length ? others : lines.map((_, i) => i).filter((i) => w[i] > 0));
  } else if (delta < 0) {
    // something was added on top: it raises the lines that can carry it
    const pool = eligible.length ? eligible : lines.map((_, i) => i).filter((i) => w[i] > 0);
    const before = share.slice();
    spread(-delta, pool);
    for (const i of pool) share[i] = -(share[i] - before[i]);
  }
  return new Map(lines.map((l, i) => [l.id, w[i] - share[i]]));
}

/** Scales amounts (paise) down so they add up to exactly `target` (largest remainders get the spare paise). Used when a return is credited for less than the goods are worth. */
export function scaleToTotal(values: number[], target: number): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum <= 0 || target >= sum) return values.slice();
  const exact = values.map((v) => (v * target) / sum);
  const out = exact.map((x) => Math.floor(x));
  let left = target - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k].i] += 1;
  return out;
}

/** The value (paise) of `qty` units of a line that still has `remainingQty` units and `remainingValue` paise left to credit. The last units take whatever is left. */
export function unitsValuePaise(qty: number, remainingQty: number, remainingValue: number): number {
  if (qty <= 0 || qty > remainingQty) return 0;
  if (qty === remainingQty) return remainingValue;
  return Math.min(remainingValue, Math.round((remainingValue * qty) / remainingQty));
}

export interface PlanInput {
  type: ReturnType;
  bill: BillMoney;
  /** RETURN / EXCHANGE: value of the goods coming back (paise-exact rupees, as worked out from the bill's lines) */
  returnedValue: number;
  /** REFUND: the amount the customer is paid back */
  refundOnly: number;
  /** EXCHANGE: value of the goods given instead */
  newItemsValue: number;
  /** money paid back, by mode */
  refunds: { mode: RefundMode; amount: number }[];
  /** EXCHANGE: extra money collected now, by mode */
  extras: { mode: RefundMode; amount: number }[];
}

export interface Plan {
  ok: boolean;
  errors: string[];
  credit: number; // BillReturn.creditAmount
  newItems: number;
  refundTotal: number;
  extraTotal: number;
  /** what the refund may be at most (RETURN / EXCHANGE) */
  maxRefund: number;
  /** EXCHANGE: what the customer owes for the exchange before paying anything */
  maxExtra: number;
  returnCreditDelta: number; // goes onto Bill.returnCredit
  dueAfter: number;
  statusAfter: "PAID" | "PARTIAL" | "UNPAID";
  netPaidAfter: number;
  /** RETURN / EXCHANGE: the value of the goods was reduced because part of the bill had already been refunded */
  valueCapped: boolean;
}

/** Works out the money side of a return and checks it. `errors` is empty when it can be saved. */
export function planReturn(p: PlanInput): Plan {
  const errors: string[] = [];
  const B = {
    total: paise(p.bill.total),
    credit: paise(p.bill.returnCredit),
    paid: paise(p.bill.amountPaid),
    refunded: paise(p.bill.refundedAmount),
  };
  const refundsP = p.refunds.map((r) => paise(r.amount));
  const extrasP = p.extras.map((e) => paise(e.amount));
  const refundTotal = refundsP.reduce((a, b) => a + b, 0);
  const extraTotal = extrasP.reduce((a, b) => a + b, 0);
  if (refundsP.some((x) => !(x > 0)) || extrasP.some((x) => !(x > 0))) errors.push("Every payment line needs an amount above 0");

  let credit = 0;
  let newItems = 0;
  if (p.type === "REFUND") credit = paise(p.refundOnly);
  else credit = paise(p.returnedValue);
  const newItemsGiven = paise(p.newItemsValue);
  if (p.type === "EXCHANGE") newItems = newItemsGiven;
  else if (newItemsGiven !== 0 || extraTotal !== 0) errors.push("Only an exchange can have new items or extra money");

  const effBefore = B.total - B.credit; // what the bill is worth now
  const netPaidBefore = B.paid - B.refunded;
  // The bill can never be credited for more than it is still worth: a refund-only entry already used up part of it, so goods returned later are
  // credited only up to what is left (the rest was already paid back). This also keeps "bill worth after" from going below zero, so money paid out can never pass money held.
  const room = Math.max(0, effBefore);
  let valueCapped = false;
  if (p.type !== "REFUND" && credit > room) {
    credit = room;
    valueCapped = true;
    if (credit <= 0) errors.push("This bill has already been refunded in full, so nothing is left to return");
  }
  if (p.type === "REFUND" && credit > room) errors.push(`This bill has only ₹${rupees(room).toFixed(2)} left to credit`);
  const effAfter = effBefore - credit + newItems;

  // money that may go out: what the customer has paid in beyond what the bill is worth after this change (extra money collected now counts as paid)
  const maxExtra = p.type === "EXCHANGE" ? Math.max(0, effAfter - netPaidBefore) : 0;
  const held = netPaidBefore + extraTotal; // money the shop actually holds for this bill once any extra is collected
  const maxRefund = p.type === "REFUND" ? Math.max(0, Math.min(room, netPaidBefore)) : Math.max(0, Math.min(held, held - effAfter));

  if (p.type === "REFUND") {
    if (credit <= 0) errors.push("Enter the amount to refund");
    if (refundTotal !== credit) errors.push("The refund lines must add up to the refund amount");
    if (credit > maxRefund) errors.push(`You can refund at most ₹${rupees(maxRefund).toFixed(2)} (what the customer has paid and not had back yet)`);
  } else {
    if (credit <= 0 && p.type === "RETURN") errors.push("Choose at least one item that came back");
    if (refundTotal > maxRefund) errors.push(`You can refund at most ₹${rupees(maxRefund).toFixed(2)} for this ${p.type === "RETURN" ? "return" : "exchange"}`);
  }
  if (p.type === "EXCHANGE") {
    if (credit <= 0) errors.push("Choose at least one item that came back");
    if (newItems <= 0) errors.push("Add the item(s) given instead");
    if (extraTotal > maxExtra) errors.push(`The customer owes at most ₹${rupees(maxExtra).toFixed(2)} for this exchange`);
    if (extraTotal > 0 && refundTotal > 0) errors.push("An exchange either collects extra money or pays money back, not both");
  }

  const netPaidAfter = netPaidBefore + extraTotal - refundTotal;
  const dueAfter = Math.max(0, effAfter - netPaidAfter);
  return {
    ok: errors.length === 0,
    errors,
    credit: rupees(credit),
    newItems: rupees(newItems),
    refundTotal: rupees(refundTotal),
    extraTotal: rupees(extraTotal),
    maxRefund: rupees(maxRefund),
    maxExtra: rupees(maxExtra),
    returnCreditDelta: rupees(credit - newItems),
    dueAfter: rupees(dueAfter),
    statusAfter: statusAfter(dueAfter, netPaidAfter),
    netPaidAfter: rupees(netPaidAfter),
    valueCapped,
  };
}

/** Sums money lines per mode: { Cash, UPI, Card, Other } in rupees */
export function byMode(lines: { mode: string; amount: number }[]): Record<RefundMode, number> {
  const out: Record<RefundMode, number> = { Cash: 0, UPI: 0, Card: 0, Other: 0 };
  for (const l of lines) if ((REFUND_MODES as readonly string[]).includes(l.mode)) out[l.mode as RefundMode] += paise(l.amount);
  for (const m of REFUND_MODES) out[m] = rupees(out[m]);
  return out;
}
