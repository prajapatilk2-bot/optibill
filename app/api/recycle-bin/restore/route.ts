import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { isBinType, restoreItem } from "@/lib/recycleBin";
import { readBody, binItemSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/** Body { type, id }: puts the item back (a bill with its items, a customer with the prescriptions deleted with them, ...). Super Admin and Manager. */
export const POST = handle(async (req: Request) => {
  await requirePermission("manage_recycle_bin");
  const { type, id } = await readBody(req, binItemSchema);
  if (!isBinType(type) || (typeof id !== "string" && typeof id !== "number")) throw new HttpError(400, "type and id are required");
  return ok({ restored: await restoreItem(type, String(id)) });
});
