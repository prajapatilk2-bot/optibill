import { Prisma } from "@prisma/client";

type Line = { categoryId: number | null; subCategoryId: number | null; quantity: number };

/** A stock line whose count changed: what it was and what it is now (used for low-stock alerts). */
export interface StockChange {
  stockItemId: number;
  previous: number;
  next: number;
}

/**
 * Moves tracked stock for the items of a bill. "deduct" = items were sold (never below 0); "restore" = the sale is
 * undone (bill deleted, or its items replaced when it is edited). A sub-category's own stock line wins, otherwise the
 * category's line. Items whose category / sub-category isn't tracked are left alone. Returns the lines that changed.
 */
export async function moveBillStock(tx: Prisma.TransactionClient, items: Line[], direction: "deduct" | "restore"): Promise<StockChange[]> {
  const catIds = [...new Set(items.map((it) => it.categoryId).filter((v): v is number => v != null))];
  if (catIds.length === 0) return [];
  const lines = await tx.stockItem.findMany({ where: { categoryId: { in: catIds } } });
  const qtyByLine = new Map<number, number>();
  for (const it of items) {
    if (it.categoryId == null) continue;
    const line =
      (it.subCategoryId != null ? lines.find((l) => l.subCategoryId === it.subCategoryId) : undefined) ??
      lines.find((l) => l.categoryId === it.categoryId && l.subCategoryId === null);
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
