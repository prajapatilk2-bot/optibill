import { handle, ok, HttpError, isDateStr } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { dayEndExclusive, dayStart } from "@/lib/dates";
import { BIN_TYPES, RETENTION_DAYS, isBinType, listBin, type BinType } from "@/lib/recycleBin";

export const dynamic = "force-dynamic";

/**
 * The Recycle Bin: everything that was deleted in the last 30 days, grouped by type (newest first inside each group).
 * Query: type (one or several, comma-separated), from / to (YYYY-MM-DD, by deletion date), q (search). Super Admin and Manager only.
 */
export const GET = handle(async (req: Request) => {
  const user = await requirePermission("manage_recycle_bin");
  const sp = new URL(req.url).searchParams;
  const rawTypes = (sp.get("type") ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  if (rawTypes.some((t) => t !== "all" && !isBinType(t))) throw new HttpError(400, `Unknown type. Use one of: ${BIN_TYPES.join(", ")}`);
  const types = rawTypes.filter((t): t is BinType => isBinType(t));
  const from = sp.get("from"), to = sp.get("to");
  if ((from && !isDateStr(from)) || (to && !isDateStr(to))) throw new HttpError(400, "Invalid date");
  const { groups, total } = await listBin({ types, from: from ? dayStart(from) : undefined, to: to ? dayEndExclusive(to) : undefined, q: sp.get("q") ?? undefined });
  return ok({ groups, total, retentionDays: RETENTION_DAYS, canDeleteForever: hasPermission(user, "permanent_delete") });
});
