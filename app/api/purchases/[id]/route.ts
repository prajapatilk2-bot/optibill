import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { addPurchaseStock, parsePurchaseBody, undoPurchaseStock } from "@/lib/purchases";
import { readBody, purchaseSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const include = { items: { orderBy: { createdAt: "asc" as const } }, supplier: true };

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("view_purchases");
  const purchase = await prisma.purchase.findUnique({ where: { id: params.id }, include });
  if (!purchase) throw new HttpError(404, "Purchase not found");
  return ok(purchase);
});

// Edit a purchase (Super Admin / Manager): items and totals are replaced. If the old version had added stock, that is taken
// back first, and the new version adds its own (when RECEIVED).
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_purchases");
  const existing = await prisma.purchase.findUnique({ where: { id: params.id }, include: { items: true } });
  if (!existing) throw new HttpError(404, "Purchase not found");
  const { header, items } = await parsePurchaseBody(await readBody(req, purchaseSchema));
  const result = await prisma.$transaction(async (tx) => {
    if (existing.status === "RECEIVED") await undoPurchaseStock(tx, existing, user);
    await tx.purchaseItem.deleteMany({ where: { purchaseId: existing.id } });
    const purchase = await tx.purchase.update({ where: { id: existing.id }, data: { ...header, items: { create: items } }, include });
    const stock = header.status === "RECEIVED" ? await addPurchaseStock(tx, purchase, user) : null;
    return { purchase: await tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include }), stock };
  });
  return ok({ ...result.purchase, stock: result.stock });
});

// Delete a purchase: it goes to the Recycle Bin (soft delete). If it had added stock, that stock is taken back; restoring it adds it again.
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_purchases");
  const existing = await prisma.purchase.findUnique({ where: { id: params.id }, include: { items: true } });
  if (!existing) throw new HttpError(404, "Purchase not found");
  await prisma.$transaction(async (tx) => {
    if (existing.status === "RECEIVED") await undoPurchaseStock(tx, existing, user);
    await tx.purchase.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
  });
  return ok({ deleted: true });
});
