import { Prisma } from "@prisma/client";

type Line = { categoryId: number | null; subCategoryId: number | null; quantity: number };

/**
 * Moves tracked stock for the items of a bill. "deduct" = items were sold (never below 0); "restore" = the sale is
 * undone (bill deleted, or its items replaced when it is edited). A sub-category's own stock line wins, otherwise the
 * category's line. Items whose category / sub-category isn't tracked are left alone.
 */
export async function moveBillStock(tx: Prisma.TransactionClient, items: Line[], direction: "deduct" | "restore") {
  const catIds = [...new Set(items.map((it) => it.categoryId).filter((v): v is number => v != null))];
  if (catIds.length === 0) return;
  const lines = await tx.stockItem.findMany({ where: { categoryId: { in: catIds } } });
  const qtyByLine = new Map<number, number>();
  for (const it of items) {
    if (it.categoryId == null) continue;
    const line =
      (it.subCategoryId != null ? lines.find((l) => l.subCategoryId === it.subCategoryId) : undefined) ??
      lines.find((l) => l.categoryId === it.categoryId && l.subCategoryId === null);
    if (line) qtyByLine.set(line.id, (qtyByLine.get(line.id) ?? 0) + it.quantity);
  }
  for (const [id, qty] of qtyByLine) {
    if (direction === "deduct") {
      await tx.$executeRaw`UPDATE "StockItem" SET "currentStock" = GREATEST(0, "currentStock" - ${qty}) WHERE "id" = ${id}`;
    } else {
      await tx.$executeRaw`UPDATE "StockItem" SET "currentStock" = "currentStock" + ${qty} WHERE "id" = ${id}`;
    }
  }
}
