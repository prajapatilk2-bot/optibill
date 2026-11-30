import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const name = requiredStr((await readJson(req)).name, "Name");
  const dup = await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" }, NOT: { id } } });
  if (dup) throw new HttpError(409, "Category already exists");
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Category not found");
  const category = await prisma.category.update({ where: { id }, data: { name } });
  // Keep the denormalised name on past bill lines in sync for linked rows only.
  await prisma.billItem.updateMany({ where: { categoryId: id }, data: { categoryName: name } });
  return ok(category);
});

export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Category not found");
  // Its sub-categories and stock lines go with it; past bill lines keep their name snapshots (FK set to null).
  await prisma.category.delete({ where: { id } });
  return ok({ ok: true });
});
