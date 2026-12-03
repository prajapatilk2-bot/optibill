import { handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { bulkDelete } from "@/lib/bulk";
import { bulkIdsSchema, readBody } from "@/lib/schemas";
import { DELETE as deleteOne } from "@/app/api/customers/[id]/route";

export const dynamic = "force-dynamic";

// DELETE customers/bulk  body { ids: [...] }: deletes every listed row the same way the single-row DELETE does (soft delete: the Recycle Bin
// where this section has one). Needs the same permission. -> { deleted: number, failed?: [{ id, reason }] }
export const DELETE = handle(async (req: Request) => {
  await requirePermission("delete_customers");
  const body = await readBody(req, bulkIdsSchema);
  const r = await bulkDelete(req, body.ids as (string | number)[], deleteOne, body.deletePrescriptions === true ? "deletePrescriptions=true" : "");
  return ok({ deleted: r.deleted, ...(r.failed.length ? { failed: r.failed } : {}) });
});
