// Discount maths shared by the bill form and the server.
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Fixed amount for a percentage of the subtotal (never more than the subtotal). */
export function amountFromPercent(subtotal: number, percent: number): number {
  if (!(subtotal > 0) || !(percent > 0)) return 0;
  return Math.min(subtotal, round2((subtotal * percent) / 100));
}

/** Percentage (2 decimals) that a fixed amount represents of the subtotal. */
export function percentFromAmount(subtotal: number, amount: number): number {
  if (!(subtotal > 0) || !(amount > 0)) return 0;
  return round2((amount / subtotal) * 100);
}

export type DiscountType = "PERCENT" | "AMOUNT";

/** Rupee discount for one bill line, from what was typed: a percentage or a fixed amount (never more than the line). */
export function lineDiscountAmount(gross: number, type: DiscountType, value: number): number {
  if (!(gross > 0) || !(value > 0)) return 0;
  return type === "PERCENT" ? amountFromPercent(gross, value) : Math.min(gross, round2(value));
}

interface PricedLine {
  price: number;
  quantity: number;
  itemDiscount?: number;
}

/**
 * Every number a bill's totals section needs.
 *   gross        = price x quantity of all lines, before any discount ("Subtotal")
 *   itemDiscounts= sum of the per-line discounts
 *   billDiscount = discount on the whole bill (applied after the item discounts)
 *   grandTotal   = gross - itemDiscounts - billDiscount (the stored bill total)
 */
export function billAmounts(bill: { total: number; discountAmount: number; items?: PricedLine[] }) {
  const itemDiscounts = round2((bill.items ?? []).reduce((s, it) => s + (it.itemDiscount ?? 0), 0));
  const billDiscount = bill.discountAmount;
  const grandTotal = bill.total;
  const gross = round2(grandTotal + billDiscount + itemDiscounts);
  const savings = round2(itemDiscounts + billDiscount);
  const savingsPercent = gross > 0 ? round2((savings / gross) * 100) : 0;
  return { gross, itemDiscounts, billDiscount, grandTotal, savings, savingsPercent };
}
