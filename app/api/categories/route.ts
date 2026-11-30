import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, HttpError } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const categories = await prisma.category.findMany({ orderBy: { name: "asc" } });
  return ok(categories);
});

export const POST = handle(async (req: Request) => {
  const body = await readJson(req);
  const name = requiredStr(body.name, "Name");
  const exists = await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (exists) throw new HttpError(409, "Category already exists");
  const category = await prisma.category.create({ data: { name } });
  return ok(category, 201);
});
