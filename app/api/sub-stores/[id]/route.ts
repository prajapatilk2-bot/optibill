import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { optionalText } from "@/lib/users";

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser("SUPER_ADMIN");
  const id = parseId(params.id);
  const body = await readJson(req);
  if (!(await prisma.subStore.findUnique({ where: { id } }))) throw new HttpError(404, "Sub-store not found");
  const store = await prisma.subStore.update({
    where: { id },
    data: {
      name: requiredStr(body.name, "Name"),
      address: optionalText(body.address, 500, "Address"),
      phone: optionalText(body.phone, 30, "Phone"),
    },
  });
  return ok(store);
});
