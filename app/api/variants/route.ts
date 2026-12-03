import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { readBody, variantCreateSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// GET /api/variants?subCategoryId=3 -> that sub-category's variants (no param: all). A variant is the third level:
// Category -> Subcategory -> Variant (e.g. Lens -> Progressive -> Index 1.60).
export const GET = handle(async (req: NextRequest) => {
  await requireUser();
  const raw = req.nextUrl.searchParams.get("subCategoryId");
  const variants = await prisma.variant.findMany({
    where: { deletedAt: null, subCategory: { deletedAt: null, category: { deletedAt: null } }, ...(raw ? { subCategoryId: parseId(raw) } : {}) },
    orderBy: [{ subCategoryId: "asc" }, { name: "asc" }],
    select: { id: true, name: true, subCategoryId: true },
  });
  return ok(variants);
});

// Add a variant: { subCategoryId, name }
export const POST = handle(async (req: Request) => {
  await requireUser();
  const body = await readBody(req, variantCreateSchema);
  const subCategoryId = parseId(String(body.subCategoryId ?? ""));
  const name = requiredStr(body.name, "Name");
  if (name.length > 60) throw new HttpError(400, "Name is too long");
  if (!(await prisma.subCategory.findFirst({ where: { id: subCategoryId, deletedAt: null, category: { deletedAt: null } } }))) throw new HttpError(404, "Sub-category not found");
  const dup = await prisma.variant.findFirst({ where: { subCategoryId, deletedAt: null, name: { equals: name, mode: "insensitive" } } });
  if (dup) throw new HttpError(409, "That variant already exists");
  const variant = await prisma.variant.create({ data: { name, subCategoryId }, select: { id: true, name: true, subCategoryId: true } });
  return ok(variant, 201);
});
