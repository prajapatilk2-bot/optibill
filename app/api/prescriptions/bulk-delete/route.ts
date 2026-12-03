import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { readBody, idListSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const MAX_IDS = 500;

// Delete several prescriptions in one call. Body: { ids: string[] } (numbers are accepted too).
// Super Admin and Manager only. The reply says how many were deleted.
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("delete_customers");
  const { ids } = await readBody(req, idListSchema);
  if (!Array.isArray(ids) || ids.length === 0) throw new HttpError(400, "Choose at least one prescription");
  if (ids.length > MAX_IDS) throw new HttpError(400, `Delete at most ${MAX_IDS} prescriptions at a time`);
  const parsed = ids.map((v: unknown) => (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v.trim())) ? Number(v) : NaN));
  if (parsed.some((n) => !Number.isSafeInteger(n) || n <= 0)) throw new HttpError(400, "Invalid prescription id");
  const unique = Array.from(new Set(parsed));
  const { count } = await prisma.prescription.updateMany({ where: { id: { in: unique }, deletedAt: null }, data: { deletedAt: new Date() } }); // to the Recycle Bin
  return ok({ deleted: count, requested: unique.length });
});
