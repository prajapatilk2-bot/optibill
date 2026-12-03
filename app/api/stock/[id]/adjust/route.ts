import { prisma } from "@/lib/db";
import { handle, ok, parseId, str, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { STOCK_REASONS } from "@/lib/stock";
import { stockInclude } from "@/lib/stockApi";
import { waitUntil } from "@vercel/functions";
import { checkLowStockAlert } from "@/lib/stockAlerts";
import { readBody, stockAdjustSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const MAX_STOCK = 1_000_000;

// Recent manual adjustments for the "Adjust Stock" dialog
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("view_stock", "edit_stock");
  const stockItemId = parseId(params.id);
  return ok(await prisma.stockAdjustment.findMany({ where: { stockItemId }, orderBy: { id: "desc" }, take: 5 }));
});

/**
 * Change stock. Either
 *  - { quantity, reason? }  -> SET stock to this exact number (logged), or
 *  - { delta }              -> add / subtract (quick +/- buttons; atomic, never below 0).
 */
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_stock");
  const id = parseId(params.id);
  const body = await readBody(req, stockAdjustSchema);
  const current = await prisma.stockItem.findUnique({ where: { id } });
  if (!current) throw new HttpError(404, "Stock line not found");
  const previousStock = current.currentStock;

  if (body.delta !== undefined) {
    const delta = Number(body.delta);
    if (!Number.isInteger(delta) || Math.abs(delta) > MAX_STOCK) throw new HttpError(400, "Invalid change");
    await prisma.$executeRaw`UPDATE "StockItem" SET "currentStock" = LEAST(${MAX_STOCK}, GREATEST(0, "currentStock" + ${delta})) WHERE "id" = ${id}`;
    waitUntil(checkLowStockAlert(id, previousStock)); // WhatsApp the owner if the line just reached its alert level
    return ok(await prisma.stockItem.findUniqueOrThrow({ where: { id }, include: stockInclude }));
  }

  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK) throw new HttpError(400, "Enter the stock as a whole number, 0 or more");
  const reason = str(body.reason);
  if (reason && !(STOCK_REASONS as readonly string[]).includes(reason)) throw new HttpError(400, "Invalid reason");

  const updated = await prisma.$transaction(async (tx) => {
    const before = await tx.stockItem.findUniqueOrThrow({ where: { id } });
    await tx.stockAdjustment.create({
      data: { stockItemId: id, previousStock: before.currentStock, newStock: quantity, reason, userName: user.name },
    });
    return tx.stockItem.update({ where: { id }, data: { currentStock: quantity }, include: stockInclude });
  });
  waitUntil(checkLowStockAlert(id, previousStock));
  return ok(updated);
});
