import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { categoryUsage } from "@/lib/categoryDelete";

export const dynamic = "force-dynamic";

// What deleting this category affects (shown in the confirmation): its sub-categories and how many stock lines, bill lines and purchase lines use it.
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_stock");
  const u = await categoryUsage(parseId(params.id));
  if (!u) throw new HttpError(404, "Category not found");
  return ok(u);
});
