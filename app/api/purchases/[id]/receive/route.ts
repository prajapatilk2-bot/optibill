import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addPurchaseStock } from "@/lib/purchases";

export const dynamic = "force-dynamic";

const include = { items: { orderBy: { createdAt: "asc" as const } }, supplier: true };

// Marks a purchase as RECEIVED and, in the same transaction, adds its lines to Stock (a line is skipped when it has "update stock" off, when
// the whole purchase is "does not update stock", or when its unit isn't a count unit). Nothing happens twice: a purchase that is already
// RECEIVED already added its stock. -> { purchase, stock: { updated, created, skipped, notes }, stockItems: updated + created }
export const POST = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_purchases");
  const existing = await prisma.purchase.findUnique({ where: { id: params.id }, include: { items: true } });
  if (!existing) throw new HttpError(404, "Purchase not found");
  if (existing.status === "RECEIVED") throw new HttpError(409, "This purchase is already marked as received");
  const result = await prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.update({ where: { id: existing.id }, data: { status: "RECEIVED" }, include: { items: true } });
    const stock = await addPurchaseStock(tx, purchase, user);
    return { purchase: await tx.purchase.findUniqueOrThrow({ where: { id: existing.id }, include }), stock };
  });
  return ok({ purchase: result.purchase, stock: result.stock, stockItems: result.stock.updated + result.stock.created });
});
