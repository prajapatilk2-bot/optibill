import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, isDateStr, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { addPurchaseStock, parsePurchaseBody } from "@/lib/purchases";
import { readBody, purchaseSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// ?supplierId= &from= &to= (YYYY-MM-DD, by invoice date)
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("view_purchases");
  const sp = req.nextUrl.searchParams;
  const where: Prisma.PurchaseWhereInput = {};
  const supplierId = sp.get("supplierId");
  if (supplierId) where.supplierId = supplierId;
  const from = sp.get("from");
  const to = sp.get("to");
  if ((from && !isDateStr(from)) || (to && !isDateStr(to))) throw new HttpError(400, "Invalid date range");
  if (from || to) where.invoiceDate = { ...(from ? { gte: dayStart(from) } : {}), ...(to ? { lt: dayEndExclusive(to) } : {}) };
  const purchases = await prisma.purchase.findMany({
    where,
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    take: 1000,
    include: { supplier: { select: { id: true, name: true } }, _count: { select: { items: true } } },
  });
  return ok(purchases.map(({ _count, ...p }) => ({ ...p, itemCount: _count.items })));
});

// Save a purchase. A RECEIVED purchase also brings its goods into Stock: existing products get more, new ones are created (see addPurchaseStock).
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("edit_purchases");
  const { header, items } = await parsePurchaseBody(await readBody(req, purchaseSchema));
  const result = await prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.create({ data: { ...header, items: { create: items } }, include: { items: true, supplier: true } });
    const stock = header.status === "RECEIVED" ? await addPurchaseStock(tx, purchase, user) : null;
    return { purchase: await tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include: { items: true, supplier: true } }), stock };
  });
  return ok({ ...result.purchase, stock: result.stock }, 201);
});
