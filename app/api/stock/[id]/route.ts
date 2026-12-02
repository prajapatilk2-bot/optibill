import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { costFields, priceOrNull, stockInclude, wholeNumber } from "@/lib/stockApi";

// Rename the product label, set its cost / selling price and/or change the low-stock alert level.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const body = await readJson(req);
  const current = await prisma.stockItem.findUnique({ where: { id } });
  if (!current) throw new HttpError(404, "Stock line not found");
  const data: { productName?: string; lowStockAlert?: number; costPrice?: number; costPriceIncludesGst?: boolean; costGstRate?: number | null; sellingPrice?: number | null } = {};
  if ("productName" in body) {
    data.productName = requiredStr(body.productName, "Product name");
    if (data.productName.length > 80) throw new HttpError(400, "Product name is too long");
  }
  if ("lowStockAlert" in body) data.lowStockAlert = wholeNumber(body.lowStockAlert, "Low alert", 5);
  if ("costPrice" in body || "costPriceIncludesGst" in body || "costGstRate" in body) Object.assign(data, costFields(body, current));
  if ("sellingPrice" in body) data.sellingPrice = priceOrNull(body.sellingPrice);
  return ok(await prisma.stockItem.update({ where: { id }, data, include: stockInclude }));
});

// Stop tracking: the stock line goes to the Recycle Bin (its adjustment log stays with it; restorable for 30 days).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  if (!(await prisma.stockItem.findUnique({ where: { id } }))) throw new HttpError(404, "Stock line not found");
  await prisma.stockItem.update({ where: { id }, data: { deletedAt: new Date() } });
  return ok({ ok: true });
});
