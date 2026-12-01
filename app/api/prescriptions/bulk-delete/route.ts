import { prisma } from "@/lib/db";
import { handle, ok, readJson, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_IDS = 500;

// Delete several prescriptions in one call. Body: { ids: string[] } (numbers are accepted too).
// Super Admin and Manager only. Ids outside the caller's branch are skipped; the reply says how many were deleted.
export const POST = handle(async (req: Request) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const { ids } = await readJson(req);
  if (!Array.isArray(ids) || ids.length === 0) throw new HttpError(400, "Choose at least one prescription");
  if (ids.length > MAX_IDS) throw new HttpError(400, `Delete at most ${MAX_IDS} prescriptions at a time`);
  const parsed = ids.map((v: unknown) => (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v.trim())) ? Number(v) : NaN));
  if (parsed.some((n) => !Number.isSafeInteger(n) || n <= 0)) throw new HttpError(400, "Invalid prescription id");
  const unique = Array.from(new Set(parsed));
  const { count } = await prisma.prescription.deleteMany({ where: { id: { in: unique }, ...scopeFilter(user) } });
  return ok({ deleted: count, requested: unique.length });
});
