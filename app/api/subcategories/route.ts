import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { readBody, subCategoryCreateSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// GET /api/subcategories            -> every sub-category
// GET /api/subcategories?categoryId=3 -> only that category's (what the item form's SubCategory dropdown uses)
// Each comes with `itemCount`: how many bill lines used it (shown as a warning before deleting).
export const GET = handle(async (req: NextRequest) => {
  await requireUser();
  const raw = req.nextUrl.searchParams.get("categoryId");
  const where = { deletedAt: null, category: { deletedAt: null }, ...(raw ? { categoryId: parseId(raw) } : {}) };
  const subs = await prisma.subCategory.findMany({
    where,
    orderBy: [{ categoryId: "asc" }, { name: "asc" }],
    select: { id: true, name: true, categoryId: true, _count: { select: { items: { where: { bill: { deletedAt: null } } }, stockItems: { where: { deletedAt: null } } } } },
  });
  return ok(subs.map(({ _count, ...s }) => ({ ...s, itemCount: _count.items, hasStock: _count.stockItems > 0 })));
});

// Add a sub-category: { categoryId, name }
export const POST = handle(async (req: Request) => {
  await requireUser();
  const body = await readBody(req, subCategoryCreateSchema);
  const categoryId = parseId(String(body.categoryId ?? ""));
  const name = requiredStr(body.name, "Name");
  if (name.length > 60) throw new HttpError(400, "Name is too long");
  if (!(await prisma.category.findFirst({ where: { id: categoryId, deletedAt: null } }))) throw new HttpError(404, "Category not found");
  const dup = await prisma.subCategory.findFirst({ where: { categoryId, deletedAt: null, name: { equals: name, mode: "insensitive" } } });
  if (dup) throw new HttpError(409, "That sub-category already exists");
  const sub = await prisma.subCategory.create({ data: { name, categoryId }, select: { id: true, name: true, categoryId: true } });
  return ok(sub, 201);
});
