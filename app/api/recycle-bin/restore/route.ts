import { handle, ok, readJson, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { isBinType, restoreItem } from "@/lib/recycleBin";

export const dynamic = "force-dynamic";

/** Body { type, id }: puts the item back (a bill with its items, a customer with the prescriptions deleted with them, ...). Super Admin and Manager. */
export const POST = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const { type, id } = await readJson(req);
  if (!isBinType(type) || (typeof id !== "string" && typeof id !== "number")) throw new HttpError(400, "type and id are required");
  return ok({ restored: await restoreItem(type, String(id)) });
});
