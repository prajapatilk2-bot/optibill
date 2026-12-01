import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { lowStockItems } from "@/lib/stockAlerts";

export const dynamic = "force-dynamic";

// Stock lines at or below their alert level (alert level above 0): id, name, category, quantity, minimumStock, unit, status.
export const GET = handle(async () => {
  await requireUser();
  return ok(await lowStockItems());
});
