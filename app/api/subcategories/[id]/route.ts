import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser, requirePermission } from "@/lib/session";
import { softDeleteSubCategory } from "@/lib/categoryDelete";
import { readBody, subCategoryUpdateSchema } from "@/lib/schemas";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const name = requiredStr((await readBody(req, subCategoryUpdateSchema)).name, "Name");
  if (name.length > 60) throw new HttpError(400, "Name is too long");
  const sub = await prisma.subCategory.findFirst({ where: { id, deletedAt: null } });
  if (!sub) throw new HttpError(404, "Sub-category not found");
  const dup = await prisma.subCategory.findFirst({ where: { categoryId: sub.categoryId, deletedAt: null, name: { equals: name, mode: "insensitive" }, NOT: { id } } });
  if (dup) throw new HttpError(409, "That sub-category already exists");
  const updated = await prisma.subCategory.update({ where: { id }, data: { name }, select: { id: true, name: true, categoryId: true } });
  await prisma.billItem.updateMany({ where: { subCategoryId: id }, data: { subCategoryName: name } });
  return ok(updated);
});

// Soft delete (Super Admin / Manager): gone from forms and lists; past bills and its stock line keep their history.
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_stock");
  const id = parseId(params.id);
  if (!(await softDeleteSubCategory(id))) throw new HttpError(404, "Sub-category not found");
  return ok({ ok: true });
});
