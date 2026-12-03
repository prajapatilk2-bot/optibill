import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { readBody, nameSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser();
  const categories = await prisma.category.findMany({
    where: { deletedAt: null }, // deleted categories are gone from every form (see lib/categoryDelete.ts)
    orderBy: { name: "asc" },
    include: {
      subCategories: {
        where: { deletedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true, categoryId: true, variants: { where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, subCategoryId: true } } },
      },
    },
  });
  return ok(categories);
});

export const POST = handle(async (req: Request) => {
  await requireUser();
  const body = await readBody(req, nameSchema);
  const name = requiredStr(body.name, "Name");
  const exists = await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (exists) throw new HttpError(409, "Category already exists");
  const category = await prisma.category.create({ data: { name } });
  return ok(category, 201);
});
