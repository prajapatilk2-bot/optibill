import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { activeStock } from "@/lib/categoryDelete";

export const dynamic = "force-dynamic";

const toId = (v: string | null, label: string): number | null => {
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Invalid ${label}`);
  return n;
};

// The products (stock lines) a bill item can pick: GET ?categoryId=X&subcategoryId=Y&variantId=Z (each level optional below the category).
// Everyone logged in may read it (cost prices are not included). Out-of-stock products are included (quantity 0): the bill form greys them out.
//   variant chosen  -> that variant's products; none -> the sub-category's own products; none -> the category's own products
//   sub-category    -> every product under it (its variants' too); none -> the category's own products
//   category only   -> every product under the category
export const GET = handle(async (req: NextRequest) => {
  await requireUser();
  const categoryId = toId(req.nextUrl.searchParams.get("categoryId"), "category");
  const subCategoryId = toId(req.nextUrl.searchParams.get("subcategoryId"), "subcategory");
  const variantId = toId(req.nextUrl.searchParams.get("variantId"), "variant");
  if (categoryId === null && subCategoryId === null) throw new HttpError(400, "Choose a category");

  const select = { id: true, categoryId: true, subCategoryId: true, variantId: true, productName: true, currentStock: true, sellingPrice: true } as const;
  const find = (where: Record<string, unknown>) => prisma.stockItem.findMany({ where: { ...where, ...(categoryId !== null ? { categoryId } : {}), ...activeStock }, select, orderBy: { productName: "asc" } });
  let rows: Awaited<ReturnType<typeof find>> = [];
  if (variantId !== null) rows = await find({ variantId });
  if (rows.length === 0 && variantId !== null && subCategoryId !== null) rows = await find({ subCategoryId, variantId: null });
  else if (rows.length === 0 && variantId === null && subCategoryId !== null) rows = await find({ subCategoryId });
  if (rows.length === 0 && categoryId !== null && (subCategoryId !== null || variantId !== null)) rows = await find({ subCategoryId: null });
  if (rows.length === 0 && categoryId !== null && subCategoryId === null && variantId === null) rows = await find({});

  return ok(
    rows.map((r) => ({
      id: r.id,
      name: r.productName,
      description: null as string | null, // stock lines have a name only
      sellingPrice: r.sellingPrice,
      quantity: r.currentStock,
      unit: null as string | null,
      // where the product lives, so a bill line picked from a broader level can be filed under its own sub-category / variant
      categoryId: r.categoryId,
      subCategoryId: r.subCategoryId,
      variantId: r.variantId,
    }))
  );
});
