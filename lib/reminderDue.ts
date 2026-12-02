import { prisma } from "@/lib/db";
import { DAY_MS } from "@/lib/subscriptionDates";
import { maskMobile, type DueCustomer } from "@/lib/reminderTypes";

/**
 * Customers due for their annual eye checkup: not deleted, with a mobile number, whose latest bill (not a quotation) is at least
 * `minDays` old, and who were not reminded in the last `notRemindedDays` days. Most overdue first.
 * (Shared by the Reminders page, the sidebar count and the dashboard card.)
 */
export async function dueCustomers(opts: { minDays: number; notRemindedDays: number; now?: Date; limit?: number }): Promise<DueCustomer[]> {
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - opts.minDays * DAY_MS);
  const remindedBefore = new Date(now.getTime() - opts.notRemindedDays * DAY_MS);
  const rows = await prisma.customer.findMany({
    where: {
      deletedAt: null,
      mobile: { not: "" },
      OR: [{ lastReminderSentAt: null }, { lastReminderSentAt: { lt: remindedBefore } }],
      bills: { some: { type: "BILL", deletedAt: null, date: { lte: cutoff } } },
    },
    select: { id: true, name: true, mobile: true, lastReminderSentAt: true, bills: { where: { type: "BILL", deletedAt: null }, orderBy: { date: "desc" }, take: 1, select: { date: true } } },
    take: 2000,
  });
  return rows
    .filter((c) => c.bills[0] && c.bills[0].date <= cutoff) // the LATEST bill must be old enough: someone who came back is not due
    .map((c) => {
      const since = Math.floor((now.getTime() - c.bills[0].date.getTime()) / DAY_MS);
      return {
        id: c.id,
        name: c.name,
        mobileMasked: maskMobile(c.mobile),
        lastVisit: c.bills[0].date.toISOString(),
        lastReminderSentAt: c.lastReminderSentAt?.toISOString() ?? null,
        daysSinceVisit: since,
        daysOverdue: since - opts.minDays,
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue || a.name.localeCompare(b.name))
    .slice(0, opts.limit ?? 1000);
}

/** The page's starting values: the shop's own "after N days" setting, a reminder at most once a month */
export async function reminderDefaults() {
  const s = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { annualReminderEnabled: true, annualReminderDays: true } });
  return { enabled: s?.annualReminderEnabled ?? true, minDays: s?.annualReminderDays ?? 365, notRemindedDays: 30 };
}
