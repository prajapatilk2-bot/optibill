import { prisma } from "@/lib/db";
import { billProfit } from "@/lib/profit-math";
import { lineFor } from "@/lib/billStock";
import { effectiveCost } from "@/lib/gstCost";

export { billProfit };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

type CostLine = { categoryId: number | null; subCategoryId: number | null; variantId?: number | null; stockItemId?: number | null };

/**
 * Cost price (per unit, without GST) for bill items: from the stock line of the item's sub-category, else of its category
 * ("the product"). Set in Stock, or taken from the latest received purchase. 0 = unknown. When a bill is edited, an item that
 * is still the same keeps the cost it had, so editing doesn't rewrite old profit.
 */
export async function costsFor<T extends CostLine & { description?: string }>(
  items: T[],
  previous: (CostLine & { description: string; costPrice: number })[] = []
): Promise<number[]> {
  const catIds = [...new Set(items.map((i) => i.categoryId).filter((v): v is number => v != null))];
  const pickedIds = [...new Set(items.map((i) => i.stockItemId).filter((v): v is number => v != null))];
  const lines = catIds.length + pickedIds.length > 0 ? await prisma.stockItem.findMany({ where: { OR: [{ categoryId: { in: catIds } }, { id: { in: pickedIds } }] }, select: { id: true, categoryId: true, subCategoryId: true, variantId: true, costPrice: true, costPriceIncludesGst: true, costGstRate: true } }) : [];
  return items.map((it) => {
    const old = previous.find((p) => p.categoryId === it.categoryId && p.subCategoryId === it.subCategoryId && p.description === it.description && p.costPrice > 0);
    if (old) return old.costPrice;
    const line = lineFor({ ...it, quantity: 1 }, lines);
    return line ? effectiveCost(line) : 0; // profit always uses the GST-exclusive cost
  });
}

/** Cost prices are for the owner only: removed from what other roles receive. */
export function stripCost<T extends { items?: { costPrice?: number }[] }>(bill: T, allowed: boolean): T {
  if (allowed || !bill.items) return bill;
  return { ...bill, items: bill.items.map(({ costPrice: _c, ...rest }) => rest) } as T;
}

