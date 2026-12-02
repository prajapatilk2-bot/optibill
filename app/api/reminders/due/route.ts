import { NextRequest } from "next/server";
import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { dueCustomers, reminderDefaults } from "@/lib/reminderDue";

export const dynamic = "force-dynamic";

// Customers due for the annual eye checkup (Super Admin / Manager). ?minDays= (default: the shop's setting, 365) and
// ?notRemindedDays= (default 30). Returns { enabled, minDays, notRemindedDays, total, customers } most overdue first.
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("edit_customers");
  const d = await reminderDefaults();
  const num = (k: string, fallback: number) => {
    const raw = req.nextUrl.searchParams.get(k);
    if (raw === null || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 3650) throw new HttpError(400, `${k} must be a whole number of days`);
    return n;
  };
  const minDays = num("minDays", d.minDays);
  const notRemindedDays = num("notRemindedDays", d.notRemindedDays);
  const customers = d.enabled ? await dueCustomers({ minDays, notRemindedDays }) : [];
  return ok({ enabled: d.enabled, minDays, notRemindedDays, total: customers.length, customers });
});
