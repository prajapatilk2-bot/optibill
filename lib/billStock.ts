import { Prisma } from "@prisma/client";

type Line = { categoryId: number | null; subCategoryId: number | null; variantId?: number | null; quantity: number; stockItemId?: number | null };

/** A stock line whose count changed: what it was and what it is now (used for low-stock alerts). */
export interface StockChange {
  stockItemId: number;
  previous: number;
  next: number;
}

/**
 * The stock line a bill item takes from. The product picked on the bill (stockItemId) wins. Otherwise (a line typed by hand,
 * or an old bill) it is the most specific line: the variant's own line, else the sub-category's own line (no variant), else the
 * category's line, as long as that is a single line: with several candidates it is unclear which one is meant, so nothing is taken.
 */
export function lineFor<T extends { id: number; categoryId: number; subCategoryId: number | null; variantId?: number | null }>(it: Line, lines: T[]): T | undefined {
  if (it.stockItemId != null) {
    const picked = lines.find((l) => l.id === it.stockItemId);
    if (picked) return picked;
  }
  if (it.categoryId == null) return undefined;
  const one = (c: T[]) => (c.length === 1 ? c[0] : undefined);
  const variantLines = it.variantId != null ? lines.filter((l) => l.variantId === it.variantId) : [];
  if (variantLines.length > 0) return one(variantLines);
  const subLines = it.subCategoryId != null ? lines.filter((l) => l.subCategoryId === it.subCategoryId && (l.variantId ?? null) === null) : [];
  if (subLines.length > 0) return one(subLines);
  return one(lines.filter((l) => l.categoryId === it.categoryId && l.subCategoryId === null));
}

/** Product references that no longer exist (the stock line was removed) are dropped, so a bill never points at a missing line. */
export async function validStockIds<T extends { stockItemId?: number | null }>(items: T[], db: Prisma.TransactionClient | { stockItem: Prisma.TransactionClient["stockItem"] }): Promise<T[]> {
  const ids = [...new Set(items.map((i) => i.stockItemId).filter((v): v is number => v != null))];
  if (ids.length === 0) return items.map((i) => ({ ...i, stockItemId: null }));
  const found = new Set((await db.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
  return items.map((i) => ({ ...i, stockItemId: i.stockItemId != null && found.has(i.stockItemId) ? i.stockItemId : null }));
}

/**
 * Moves tracked stock for the items of a bill. "deduct" = items were sold (never below 0); "restore" = the sale is
 * undone (bill deleted, or its items replaced when it is edited). See lineFor() for which line an item uses; items with
 * no stock line are left alone. Returns the lines that changed.
 */
export async function moveBillStock(tx: Prisma.TransactionClient, items: Line[], direction: "deduct" | "restore"): Promise<StockChange[]> {
  const catIds = [...new Set(items.map((it) => it.categoryId).filter((v): v is number => v != null))];
  const pickedIds = [...new Set(items.map((it) => it.stockItemId).filter((v): v is number => v != null))];
  if (catIds.length === 0 && pickedIds.length === 0) return [];
  const lines = await tx.stockItem.findMany({ where: { OR: [{ categoryId: { in: catIds } }, { id: { in: pickedIds } }] } });
  const qtyByLine = new Map<number, number>();
  for (const it of items) {
    const line = lineFor(it, lines);
    if (line) qtyByLine.set(line.id, (qtyByLine.get(line.id) ?? 0) + it.quantity);
  }
  const changes: StockChange[] = [];
  for (const [id, qty] of qtyByLine) {
    const previous = lines.find((l) => l.id === id)!.currentStock;
    changes.push({ stockItemId: id, previous, next: direction === "deduct" ? Math.max(0, previous - qty) : previous + qty });
    if (direction === "deduct") {
      await tx.$executeRaw`UPDATE "StockItem" SET "currentStock" = GREATEST(0, "currentStock" - ${qty}) WHERE "id" = ${id}`;
    } else {
      await tx.$executeRaw`UPDATE "StockItem" SET "currentStock" = "currentStock" + ${qty} WHERE "id" = ${id}`;
    }
  }
  return changes;
}
