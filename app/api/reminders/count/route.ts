import { handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { dueCustomers, reminderDefaults } from "@/lib/reminderDue";

export const dynamic = "force-dynamic";

// How many customers are due right now (with the shop's settings): the sidebar badge and the dashboard card. 0 when the list is switched off.
export const GET = handle(async () => {
  await requirePermission("edit_customers");
  const d = await reminderDefaults();
  if (!d.enabled) return ok({ count: 0 });
  return ok({ count: (await dueCustomers({ minDays: d.minDays, notRemindedDays: d.notRemindedDays })).length });
});
