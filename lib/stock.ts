import type { Category, StockItem, SubCategory } from "@/lib/types";

export type StockState = "off" | "ok" | "low" | "out";

export function stockState(s: Pick<StockItem, "currentStock" | "lowStockAlert"> | null | undefined): StockState {
  if (!s) return "off";
  if (s.currentStock <= 0) return "out";
  return s.currentStock <= s.lowStockAlert ? "low" : "ok";
}

/** The stock line a bill item uses: the variant's own line, else the sub-category's own line, else the category's line. */
export function stockFor(stock: StockItem[], categoryId: number | null | undefined, subCategoryId: number | null | undefined, variantId?: number | null): StockItem | null {
  if (!categoryId) return null;
  const variant = variantId ? stock.find((s) => s.variantId === variantId) : undefined;
  const sub = subCategoryId ? stock.find((s) => s.subCategoryId === subCategoryId && !s.variantId) : undefined;
  return variant ?? sub ?? stock.find((s) => s.categoryId === categoryId && s.subCategoryId === null) ?? null;
}

/** "Frame (12 in stock)", "Frame (2 left!)", "Frame (Out of stock)" — or just the name when stock isn't tracked. */
export function withStockHint(name: string, s: StockItem | null | undefined): string {
  switch (stockState(s)) {
    case "out":
      return `${name} (Out of stock)`;
    case "low":
      return `${name} (${s!.currentStock} left!)`;
    case "ok":
      return `${name} (${s!.currentStock} in stock)`;
    default:
      return name;
  }
}

export const categoryOptionLabel = (c: Category, stock: StockItem[]) => withStockHint(c.name, stockFor(stock, c.id, null));
export const subCategoryOptionLabel = (sc: SubCategory, stock: StockItem[]) =>
  withStockHint(sc.name, stock.find((s) => s.subCategoryId === sc.id && !s.variantId));

export const STOCK_REASONS = ["Restock", "Correction", "Damaged", "Other"] as const;
