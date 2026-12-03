import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser, requirePermission } from "@/lib/session";
import { softDeleteVariant } from "@/lib/categoryDelete";
import { readBody, nameSchema } from "@/lib/schemas";

// Rename a variant (the name is the only thing that can change). Past bill lines keep showing the new name.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const name = requiredStr((await readBody(req, nameSchema)).name, "Name");
  if (name.length > 60) throw new HttpError(400, "Name is too long");
  const v = await prisma.variant.findFirst({ where: { id, deletedAt: null } });
  if (!v) throw new HttpError(404, "Variant not found");
  const dup = await prisma.variant.findFirst({ where: { subCategoryId: v.subCategoryId, deletedAt: null, name: { equals: name, mode: "insensitive" }, NOT: { id } } });
  if (dup) throw new HttpError(409, "That variant already exists");
  const updated = await prisma.variant.update({ where: { id }, data: { name }, select: { id: true, name: true, subCategoryId: true } });
  await prisma.billItem.updateMany({ where: { variantId: id }, data: { variantName: name } });
  return ok(updated);
});

// Soft delete (Super Admin / Manager): gone from forms and lists; past bills and its stock lines keep their history.
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_stock");
  const id = parseId(params.id);
  if (!(await softDeleteVariant(id))) throw new HttpError(404, "Variant not found");
  return ok({ ok: true });
});
