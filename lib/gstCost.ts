// A stock line's cost price can be typed WITH or WITHOUT GST. Profit reports always use the GST-exclusive cost, so every reader goes
// through effectiveCost(): pure functions, safe for the browser and the server.

export interface CostFields {
  /** the per-unit price as it was entered */
  costPrice: number;
  /** true = the entered price already includes GST */
  costPriceIncludesGst?: boolean | null;
  /** the GST % to take out of an entered price that includes it */
  costGstRate?: number | null;
}

/** Up to 4 decimals, so that dividing by 1.18 and multiplying back over many units doesn't drift. */
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10_000) / 10_000;

/** The GST-exclusive cost per unit: the entered price, or (price including GST) / (1 + rate / 100). */
export function effectiveCost(c: CostFields): number {
  const price = c.costPrice ?? 0;
  if (c.costPriceIncludesGst && c.costGstRate && c.costGstRate > 0) return r4(price / (1 + c.costGstRate / 100));
  return price;
}

/** "₹84.75" style hint under the cost field. */
export const effectiveCostText = (c: CostFields) => `₹${effectiveCost(c).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
