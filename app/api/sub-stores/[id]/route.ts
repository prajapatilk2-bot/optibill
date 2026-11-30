import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { parseSubStoreBody } from "@/lib/subStoreInput";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser("SUPER_ADMIN");
  const id = parseId(params.id);
  if (!(await prisma.subStore.findUnique({ where: { id } }))) throw new HttpError(404, "Sub-store not found");
  const store = await prisma.subStore.update({ where: { id }, data: parseSubStoreBody(await readJson(req)) });
  return ok(store);
});
