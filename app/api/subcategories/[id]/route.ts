import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const name = requiredStr((await readJson(req)).name, "Name");
  if (name.length > 60) throw new HttpError(400, "Name is too long");
  const sub = await prisma.subCategory.findUnique({ where: { id } });
  if (!sub) throw new HttpError(404, "Sub-category not found");
  const dup = await prisma.subCategory.findFirst({ where: { categoryId: sub.categoryId, name: { equals: name, mode: "insensitive" }, NOT: { id } } });
  if (dup) throw new HttpError(409, "That sub-category already exists");
  const updated = await prisma.subCategory.update({ where: { id }, data: { name }, select: { id: true, name: true, categoryId: true } });
  await prisma.billItem.updateMany({ where: { subCategoryId: id }, data: { subCategoryName: name } });
  return ok(updated);
});

export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  if (!(await prisma.subCategory.findUnique({ where: { id } }))) throw new HttpError(404, "Sub-category not found");
  // Its stock line (if any) is removed with it; past bill lines keep the sub-category name.
  await prisma.subCategory.delete({ where: { id } });
  return ok({ ok: true });
});
