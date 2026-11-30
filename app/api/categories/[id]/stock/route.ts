import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, str, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { STOCK_REASONS } from "@/lib/stock";

export const dynamic = "force-dynamic";

const MAX_STOCK = 1_000_000;

// Recent manual adjustments for the "Adjust Stock" dialog
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const categoryId = parseId(params.id);
  const rows = await prisma.stockAdjustment.findMany({ where: { categoryId }, orderBy: { id: "desc" }, take: 5 });
  return ok(rows);
});

/**
 * Change stock. Either
 *  - { quantity, reason? }  -> SET stock to this exact number (logged), or
 *  - { delta }              -> add / subtract (quick +/- buttons; atomic, never below 0).
 */
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const body = await readJson(req);
  const cat = await prisma.category.findUnique({ where: { id } });
  if (!cat) throw new HttpError(404, "Category not found");
  if (!cat.stockEnabled) throw new HttpError(400, "Turn on stock tracking for this category first");

  if (body.delta !== undefined) {
    const delta = Number(body.delta);
    if (!Number.isInteger(delta) || Math.abs(delta) > MAX_STOCK) throw new HttpError(400, "Invalid change");
    await prisma.$executeRaw`UPDATE "Category" SET "currentStock" = LEAST(${MAX_STOCK}, GREATEST(0, "currentStock" + ${delta})) WHERE "id" = ${id}`;
    return ok(await prisma.category.findUniqueOrThrow({ where: { id } }));
  }

  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK) throw new HttpError(400, "Enter the stock as a whole number, 0 or more");
  const reason = str(body.reason);
  if (reason && !(STOCK_REASONS as readonly string[]).includes(reason)) throw new HttpError(400, "Invalid reason");

  const updated = await prisma.$transaction(async (tx) => {
    const before = await tx.category.findUniqueOrThrow({ where: { id } });
    await tx.stockAdjustment.create({
      data: { categoryId: id, previousStock: before.currentStock, newStock: quantity, reason, userName: user.name },
    });
    return tx.category.update({ where: { id }, data: { currentStock: quantity } });
  });
  return ok(updated);
});
