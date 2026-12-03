import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser, requirePermission } from "@/lib/session";
import { softDeleteCategory } from "@/lib/categoryDelete";
import { readBody, nameSchema } from "@/lib/schemas";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const name = requiredStr((await readBody(req, nameSchema)).name, "Name");
  const dup = await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" }, NOT: { id } } });
  if (dup) throw new HttpError(409, "Category already exists");
  const existing = await prisma.category.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new HttpError(404, "Category not found");
  const category = await prisma.category.update({ where: { id }, data: { name } });
  // Keep the denormalised name on past bill lines in sync for linked rows only.
  await prisma.billItem.updateMany({ where: { categoryId: id }, data: { categoryName: name } });
  return ok(category);
});

// Soft delete (Super Admin / Manager): the category and its sub-categories disappear from forms and lists; past bills, purchases
// and stock lines keep their history. (Also reachable as DELETE /api/stock/categories/[id].)
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_stock");
  const id = parseId(params.id);
  if (!(await softDeleteCategory(id))) throw new HttpError(404, "Category not found");
  return ok({ ok: true });
});
