import { handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { bulkDelete } from "@/lib/bulk";
import { bulkIdsSchema, readBody } from "@/lib/schemas";
import { DELETE as deleteOne } from "@/app/api/purchases/[id]/route";

export const dynamic = "force-dynamic";

// DELETE /api/purchases/bulk  body { ids: [...] }: the single-row delete for each purchase (soft delete; received stock is taken back).
export const DELETE = handle(async (req: Request) => {
  await requirePermission("edit_purchases");
  const body = await readBody(req, bulkIdsSchema);
  const r = await bulkDelete(req, body.ids as (string | number)[], deleteOne);
  return ok({ deleted: r.deleted, ...(r.failed.length ? { failed: r.failed } : {}) });
});
