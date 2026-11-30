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
