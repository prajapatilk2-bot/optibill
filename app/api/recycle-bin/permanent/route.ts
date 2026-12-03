import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { isBinType, purgeItem } from "@/lib/recycleBin";
import { readBody, binItemSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/** Body { type, id }: removes the item from the database for good. Super Admin only (a Manager gets 403). */
export const DELETE = handle(async (req: Request) => {
  await requirePermission("permanent_delete");
  const { type, id } = await readBody(req, binItemSchema);
  if (!isBinType(type) || (typeof id !== "string" && typeof id !== "number")) throw new HttpError(400, "type and id are required");
  await purgeItem(type, String(id));
  return ok({ deleted: true });
});
