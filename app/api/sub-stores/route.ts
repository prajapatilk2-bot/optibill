import { prisma } from "@/lib/db";
import { handle, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { parseSubStoreBody } from "@/lib/subStoreInput";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN");
  return ok(await prisma.subStore.findMany({ orderBy: { name: "asc" } }));
});

export const POST = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN");
  const store = await prisma.subStore.create({ data: parseSubStoreBody(await readJson(req)) });
  return ok(store, 201);
});
