import { gstBreakdown } from "@/lib/gst";

// Profit maths (pure: safe for the browser and the server).
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

interface ProfitItem {
  total: number; // after the item discount
  quantity: number;
  costPrice: number;
  gstRate?: number | null;
}

/**
 * Profit of one bill = what the shop really earned from the items (after item and bill discounts, GST taken out) minus what the
 * items cost. `unknownCost` counts items without a cost price: their profit is overstated until a cost is set.
 */
export function billProfit(items: ProfitItem[], billTotal: number) {
  const gst = gstBreakdown(items, billTotal).totalGst;
  const revenue = r2(billTotal - gst); // without GST
  const cost = r2(items.reduce((s, i) => s + i.costPrice * i.quantity, 0));
  const profit = r2(revenue - cost);
  return { revenue, cost, profit, margin: revenue > 0 ? r2((profit / revenue) * 100) : 0, unknownCost: items.filter((i) => !(i.costPrice > 0)).length };
}
