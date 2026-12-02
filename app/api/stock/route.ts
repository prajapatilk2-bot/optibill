import { prisma } from "@/lib/db";
import { handle, ok, okCached, readJson, requiredStr, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { activeStock } from "@/lib/categoryDelete";
import { canSeeFinance } from "@/lib/roles";
import { costNumber, priceOrNull, stockInclude, wholeNumber } from "@/lib/stockApi";

export const dynamic = "force-dynamic";

// Everyone logged in can read stock (the bill form shows hints); only Super Admin / Manager change it.
export const GET = handle(async () => {
  const user = await requireUser();
  const rows = await prisma.stockItem.findMany({
    where: activeStock, // lines of deleted categories are hidden
    include: stockInclude,
    orderBy: [{ category: { name: "asc" } }, { subCategory: { name: "asc" } }, { variant: { name: "asc" } }, { id: "asc" }],
  });
  // Cost prices are for Super Admin / Manager (staff only need the counts)
  return okCached(canSeeFinance(user.role) ? rows : rows.map(({ costPrice: _c, ...r }) => r));
});

// Start tracking stock for a category, one of its sub-categories, or one of that sub-category's variants.
export const POST = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const body = await readJson(req);
  const categoryId = Number(body.categoryId);
  if (!Number.isInteger(categoryId)) throw new HttpError(400, "Choose a category");
  const subCategoryId = body.subCategoryId == null || body.subCategoryId === "" ? null : Number(body.subCategoryId);
  const variantId = body.variantId == null || body.variantId === "" ? null : Number(body.variantId);
  if (variantId != null && (!Number.isInteger(variantId) || variantId <= 0)) throw new HttpError(400, "Invalid variant");
  const productName = requiredStr(body.productName, "Product name");
  if (productName.length > 80) throw new HttpError(400, "Product name is too long");
  const currentStock = wholeNumber(body.currentStock, "Stock count", 0);
  const lowStockAlert = wholeNumber(body.lowStockAlert, "Low alert", 5);
  const costPrice = costNumber(body.costPrice, 0);
  const sellingPrice = priceOrNull(body.sellingPrice);

  const created = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(481517)) AS l`; // one stock line per category / sub-category
    if (!(await tx.category.findFirst({ where: { id: categoryId, deletedAt: null } }))) throw new HttpError(404, "Category not found");
    if (subCategoryId != null) {
      const sub = await tx.subCategory.findFirst({ where: { id: subCategoryId, deletedAt: null } });
      if (!sub || sub.categoryId !== categoryId) throw new HttpError(400, "That sub-category does not belong to the chosen category");
    }
    if (variantId != null) {
      const v = subCategoryId != null ? await tx.variant.findFirst({ where: { id: variantId, deletedAt: null } }) : null;
      if (!v || v.subCategoryId !== subCategoryId) throw new HttpError(400, "That variant does not belong to the chosen sub-category");
    }
    const dup = await tx.stockItem.findFirst({ where: { categoryId, subCategoryId, variantId } });
    if (dup) throw new HttpError(409, variantId ? "Stock is already tracked for this variant" : subCategoryId ? "Stock is already tracked for this sub-category" : "Stock is already tracked for this category");
    return tx.stockItem.create({ data: { categoryId, subCategoryId, variantId, productName, currentStock, lowStockAlert, costPrice, sellingPrice }, include: stockInclude });
  });
  return ok(created, 201);
});
