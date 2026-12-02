import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { subCategoryUsage } from "@/lib/categoryDelete";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_stock");
  const u = await subCategoryUsage(parseId(params.id));
  if (!u) throw new HttpError(404, "Sub-category not found");
  return ok(u);
});
