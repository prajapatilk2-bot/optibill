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

// The products (stock lines) a bill item can pick for a category / sub-category: GET ?categoryId=X&subcategoryId=Y.
// Same rule as stock deduction: a sub-category's own line, else its category's line. Everyone logged in may read it
// (cost prices are not included). Out-of-stock products are included (quantity 0): the bill form greys them out.
// Stock is not split by branch in this app, so there is no branch filter.
export const GET = handle(async (req: NextRequest) => {
  await requireUser();
  const categoryId = toId(req.nextUrl.searchParams.get("categoryId"), "category");
  const subCategoryId = toId(req.nextUrl.searchParams.get("subcategoryId"), "subcategory");
  if (categoryId === null && subCategoryId === null) throw new HttpError(400, "Choose a category");

  const select = { id: true, productName: true, currentStock: true, sellingPrice: true } as const;
  let rows =
    subCategoryId !== null ? await prisma.stockItem.findMany({ where: { subCategoryId, ...(categoryId !== null ? { categoryId } : {}), ...activeStock }, select, orderBy: { productName: "asc" } }) : [];
  if (rows.length === 0 && categoryId !== null) rows = await prisma.stockItem.findMany({ where: { categoryId, subCategoryId: null, ...activeStock }, select, orderBy: { productName: "asc" } });

  return ok(
    rows.map((r) => ({
      id: r.id,
      name: r.productName,
      description: null as string | null, // stock lines have a name only
      sellingPrice: r.sellingPrice,
      quantity: r.currentStock,
      unit: null as string | null,
    }))
  );
});
