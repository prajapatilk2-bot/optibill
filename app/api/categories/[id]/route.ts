import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { canManageStock } from "@/lib/roles";

// Rename and/or change stock settings. Send only the fields you want to change.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const body = await readJson(req);
  // Stock settings belong to the Stock module: Super Admin / Manager only (renaming stays open to everyone)
  if (("stockEnabled" in body || "lowStockAlert" in body) && !canManageStock(user.role)) {
    throw new HttpError(403, "You don't have permission to manage stock");
  }
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Category not found");

  const data: { name?: string; stockEnabled?: boolean; lowStockAlert?: number } = {};
  if ("name" in body) {
    const name = requiredStr(body.name, "Name");
    const dup = await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" }, NOT: { id } } });
    if (dup) throw new HttpError(409, "Category already exists");
    data.name = name;
  }
  if ("stockEnabled" in body) data.stockEnabled = body.stockEnabled === true;
  if ("lowStockAlert" in body) {
    const n = Number(body.lowStockAlert);
    if (!Number.isInteger(n) || n < 0 || n > 100000) throw new HttpError(400, "Low-stock alert must be a whole number, 0 or more");
    data.lowStockAlert = n;
  }

  const category = await prisma.category.update({ where: { id }, data });
  // Keep the denormalised name on past bill lines in sync for linked rows only.
  if (data.name) await prisma.billItem.updateMany({ where: { categoryId: id }, data: { categoryName: data.name } });
  return ok(category);
});

export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser();
  const id = parseId(params.id);
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Category not found");
  // Past bill lines keep their categoryName snapshot; the FK is set to null.
  await prisma.category.delete({ where: { id } });
  return ok({ ok: true });
});
