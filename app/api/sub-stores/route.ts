import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { optionalText } from "@/lib/users";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN");
  return ok(await prisma.subStore.findMany({ orderBy: { name: "asc" } }));
});

export const POST = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN");
  const body = await readJson(req);
  const store = await prisma.subStore.create({
    data: {
      name: requiredStr(body.name, "Name"),
      address: optionalText(body.address, 500, "Address"),
      phone: optionalText(body.phone, 30, "Phone"),
    },
  });
  return ok(store, 201);
});
