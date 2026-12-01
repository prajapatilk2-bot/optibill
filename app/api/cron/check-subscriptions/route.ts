import crypto from "crypto";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { logClient, sendRenewalReminder } from "@/lib/clients";
import { WARN_DAYS, daysLeftUntil } from "@/lib/subscriptionDates";
import { expireQuotations } from "@/lib/quotations";
import { sendAnnualCheckupReminders } from "@/lib/annualReminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // the reminder step sends WhatsApp messages one by one

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Without CRON_SECRET set, the route stays closed. */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

// Runs daily (vercel.json). First: open quotations past their validity -> EXPIRED. Then, for every client: ends that have passed -> EXPIRED; ends exactly 7 days away -> a WhatsApp + email reminder.
export const GET = handle(async (req: Request) => {
  if (!authorized(req)) throw new HttpError(401, "Unauthorized");
  // Quotations past their validity become EXPIRED (every deployment has quotations; only the vendor's has clients)
  const expiredQuotations = await expireQuotations();
  console.log(`[quotations] ${expiredQuotations} expired`);
  const now = new Date();
  const clients = await prisma.client.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } } });
  const summary = { checked: clients.length, expiredQuotations, expired: [] as string[], reminded: [] as string[], failed: [] as string[] };

  for (const c of clients) {
    try {
      const left = daysLeftUntil(c.subscriptionEnd, now) ?? 0;
      if (left === 0) {
        await prisma.client.update({ where: { id: c.id }, data: { status: "EXPIRED" } });
        await logClient(c.id, "EXPIRED", "Subscription ended");
        console.log(`[subscriptions] ${c.shopName} expired`);
        summary.expired.push(c.shopName);
      } else if (left === WARN_DAYS) {
        // once per approach (guards against the cron firing twice in a day)
        const recent = await prisma.clientLog.findFirst({ where: { clientId: c.id, action: "REMINDER", createdAt: { gt: new Date(now.getTime() - 3 * 86_400_000) } } });
        if (recent) continue;
        const r = await sendRenewalReminder(c);
        await logClient(c.id, "REMINDER", `Automatic (7 days) · WhatsApp ${r.whatsapp}, email ${r.email}`);
        console.log(`[subscriptions] reminded ${c.shopName}: WhatsApp ${r.whatsapp}, email ${r.email}`);
        summary.reminded.push(c.shopName);
      }
    } catch (e) {
      console.error(`[subscriptions] ${c.shopName}:`, e instanceof Error ? e.message : e);
      summary.failed.push(c.shopName);
    }
  }
  // Annual eye-checkup reminders to customers (one shop per deployment). Never lets a failure here hide the rest of the report.
  let annualReminders: { sent: number; eligible: number; failed: number; skipped?: string } | { error: string };
  try {
    annualReminders = await sendAnnualCheckupReminders();
    console.log(`[annual reminders] sent ${annualReminders.sent}, due ${annualReminders.eligible}, failed ${annualReminders.failed}${annualReminders.skipped ? ` (${annualReminders.skipped})` : ""}`);
  } catch (err) {
    console.error("Annual reminders cron error:", err);
    annualReminders = { error: "failed" };
  }
  return ok({ ...summary, annualReminders });
});
