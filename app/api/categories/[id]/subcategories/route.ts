import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { readBody, nameSchema } from "@/lib/schemas";

// Add a sub-category (e.g. Rimless) under a category (e.g. Frame).
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const categoryId = parseId(params.id);
  const name = requiredStr((await readBody(req, nameSchema)).name, "Name");
  if (name.length > 60) throw new HttpError(400, "Name is too long");
  if (!(await prisma.category.findFirst({ where: { id: categoryId, deletedAt: null } }))) throw new HttpError(404, "Category not found");
  const dup = await prisma.subCategory.findFirst({ where: { categoryId, deletedAt: null, name: { equals: name, mode: "insensitive" } } });
  if (dup) throw new HttpError(409, "That sub-category already exists");
  const sub = await prisma.subCategory.create({ data: { name, categoryId }, select: { id: true, name: true, categoryId: true } });
  return ok(sub, 201);
});
