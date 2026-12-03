import { cleanText } from "@/lib/textSafe";
import { prisma } from "@/lib/db";
import { DAY_MS } from "@/lib/subscriptionDates";
import { getWhatsappConfig, isConfigured, sendWhatsAppDetailed } from "@/lib/whatsappServer";

// Annual eye-checkup reminders: WhatsApp customers about a year after their last bill. Sent from the shop's own WhatsApp.

const WINDOW_DAYS = 3; // a customer is due when the last visit was `days` ago, give or take this many days
const REPEAT_AFTER_DAYS = 30; // never remind the same customer twice within this time
const MAX_PER_RUN = 40; // keeps one run short and polite to WhatsApp
const PAUSE_MS = 1000;

export interface ReminderSettings {
  shopName: string;
  phone: string | null;
  address: string | null;
  annualReminderDays: number;
}

/** "1 year", "2 years" or "about 6 months" for a number of days */
export function sincePhrase(days: number): string {
  if (days >= 330) return `${Math.max(1, Math.round(days / 365))} year${Math.round(days / 365) > 1 ? "s" : ""}`;
  return `about ${Math.max(1, Math.round(days / 30))} months`;
}

/** The reminder WhatsApp. The time since the visit is worked out from the visit itself (a customer last seen 3 years ago reads "3 years"). */
export function reminderMessage(customer: { name: string }, lastVisit: Date, s: ReminderSettings, now = new Date()): string {
  const visit = lastVisit.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Kolkata" });
  const shop = cleanText(s.shopName, 80) || "our store";
  const since = sincePhrase(Math.max(0, Math.round((now.getTime() - lastVisit.getTime()) / DAY_MS)));
  return (
    `Dear ${cleanText(customer.name)}, it has been ${since} since your last eye checkup at ${shop} (${visit}).\n\n` +
    `🕐 Time for your annual eye examination!\n\n` +
    (s.phone ? `📞 Call us: ${s.phone}\n` : "") +
    (s.address ? `📍 Address: ${s.address}\n` : "") +
    `\n- ${s.shopName || "Your Optical Store"}`
  );
}

export interface RunResult {
  sent: number;
  eligible: number;
  failed: number;
  skipped?: string; // why nothing was done
}

/**
 * Sends the reminders that are due now (what the daily cron does). A customer is due when their latest bill is `annualReminderDays`
 * old (± 3 days), they have a mobile number, are not deleted, and haven't been reminded in the last 30 days. `dryRun` only counts.
 * Stops early when WhatsApp itself is unreachable instead of waiting on every customer.
 */
export async function sendAnnualCheckupReminders(opts: { dryRun?: boolean; now?: Date } = {}): Promise<RunResult> {
  const settings = await prisma.shopSettings.findUnique({ where: { id: 1 } });
  if (!settings) return { sent: 0, eligible: 0, failed: 0, skipped: "Shop settings are not saved yet" };
  if (!settings.annualReminderEnabled) return { sent: 0, eligible: 0, failed: 0, skipped: "Annual reminders are switched off" };
  if (!isConfigured(await getWhatsappConfig())) return { sent: 0, eligible: 0, failed: 0, skipped: "WhatsApp is not set up" };

  const now = opts.now ?? new Date();
  const days = settings.annualReminderDays;
  const cutoff = now.getTime() - days * DAY_MS;
  const windowStart = new Date(cutoff - WINDOW_DAYS * DAY_MS);
  const windowEnd = new Date(cutoff + WINDOW_DAYS * DAY_MS);
  const repeatBefore = new Date(now.getTime() - REPEAT_AFTER_DAYS * DAY_MS);

  const candidates = await prisma.customer.findMany({
    where: {
      deletedAt: null,
      mobile: { not: "" },
      OR: [{ lastReminderSentAt: null }, { lastReminderSentAt: { lt: repeatBefore } }],
      bills: { some: { type: "BILL", deletedAt: null, date: { gte: windowStart, lte: windowEnd } } },
    },
    select: { id: true, name: true, mobile: true, bills: { where: { type: "BILL", deletedAt: null }, orderBy: { date: "desc" }, take: 1, select: { date: true } } },
    take: 500,
  });
  // Only when the latest bill is the one in the window (a customer who came back since is not due)
  const due = candidates.filter((c) => c.bills[0] && c.bills[0].date >= windowStart && c.bills[0].date <= windowEnd);
  const result: RunResult = { sent: 0, eligible: due.length, failed: 0 };
  if (opts.dryRun) return result;

  const s: ReminderSettings = { shopName: settings.shopName, phone: settings.phone, address: settings.address, annualReminderDays: days };
  let unreachable = 0;
  for (const c of due.slice(0, MAX_PER_RUN)) {
    const r = await sendWhatsAppDetailed(c.mobile, reminderMessage(c, c.bills[0].date, s));
    if (r.ok) {
      await prisma.customer.update({ where: { id: c.id }, data: { lastReminderSentAt: new Date() } });
      result.sent++;
      unreachable = 0;
      await new Promise((res) => setTimeout(res, PAUSE_MS));
    } else {
      result.failed++;
      console.warn(`Annual reminder for customer ${c.id} not sent: ${r.error}`);
      // WhatsApp down / not linked: every other customer would fail the same way
      if (/reach the WhatsApp server|isn't connected|rejected the API key|not set up/.test(r.error) && ++unreachable >= 2) break;
    }
  }
  return result;
}

/** The latest visit (bill date) of a customer, or null */
export async function lastVisitOf(customerId: number): Promise<Date | null> {
  const b = await prisma.bill.findFirst({ where: { customerId, type: "BILL" }, orderBy: { date: "desc" }, select: { date: true } });
  return b?.date ?? null;
}

/** Sends one customer's reminder right now (the "Send Checkup Reminder Now" button). Returns an error text, or null when sent. */
export async function sendReminderNow(customer: { id: number; name: string; mobile: string }): Promise<string | null> {
  const settings = await prisma.shopSettings.findUnique({ where: { id: 1 } });
  if (!settings) return "Shop settings are not saved yet";
  if (!customer.mobile?.trim()) return "This customer has no mobile number";
  const last = await lastVisitOf(customer.id);
  if (!last) return "This customer has no bills yet, so there is no last visit to remind about";
  const r = await sendWhatsAppDetailed(
    customer.mobile,
    reminderMessage(customer, last, { shopName: settings.shopName, phone: settings.phone, address: settings.address, annualReminderDays: settings.annualReminderDays })
  );
  if (!r.ok) return r.error;
  await prisma.customer.update({ where: { id: customer.id }, data: { lastReminderSentAt: new Date() } });
  return null;
}
