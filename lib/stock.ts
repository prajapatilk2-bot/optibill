import type { Category } from "@/lib/types";

export type StockState = "off" | "ok" | "low" | "out";

export function stockState(c: Pick<Category, "stockEnabled" | "currentStock" | "lowStockAlert">): StockState {
  if (!c.stockEnabled) return "off";
  if (c.currentStock <= 0) return "out";
  return c.currentStock <= c.lowStockAlert ? "low" : "ok";
}

/** Text for the category dropdown on the bill form: "Frame (12 in stock)", "Frame (2 left!)", "Frame (Out of stock)". */
export function categoryOptionLabel(c: Category): string {
  switch (stockState(c)) {
    case "out":
      return `${c.name} (Out of stock)`;
    case "low":
      return `${c.name} (${c.currentStock} left!)`;
    case "ok":
      return `${c.name} (${c.currentStock} in stock)`;
    default:
      return c.name;
  }
}

export const STOCK_REASONS = ["Restock", "Correction", "Damaged", "Other"] as const;
