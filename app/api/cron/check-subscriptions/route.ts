import crypto from "crypto";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { logClient, sendRenewalReminder } from "@/lib/clients";
import { WARN_DAYS, daysLeftUntil } from "@/lib/subscriptionDates";
import { expireQuotations } from "@/lib/quotations";
import { purgeExpired } from "@/lib/recycleBin";
import { purgeSecurityLogs } from "@/lib/securityLog";
import { purgeStaleCodes } from "@/lib/membershipOtp";
import { retryUnsyncedTickets } from "@/lib/supportTicket";

export const dynamic = "force-dynamic";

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
  // Recycle Bin: whatever has been in the bin for more than 30 days is removed for good (every deployment has a bin)
  let purged = { total: 0, byType: {} as Record<string, number>, kept: 0 };
  try {
    const p = await purgeExpired();
    purged = { total: p.done, byType: p.byType, kept: p.skipped.length };
    console.log(`[recycle-bin] purged ${p.done} record(s) older than 30 days:`, JSON.stringify(p.byType), p.skipped.length ? `(${p.skipped.length} kept: still in use)` : "");
  } catch (e) {
    console.error("[recycle-bin] purge failed:", e instanceof Error ? e.message : e);
  }
  // Support tickets the vendor's master panel has not received yet are sent again
  try {
    const sent = await retryUnsyncedTickets();
    if (sent > 0) console.log(`[support] ${sent} ticket(s) sent to the master panel`);
  } catch (e) {
    console.error("[support] retry failed:", e instanceof Error ? e.message : e);
  }
  // Security log: entries older than 90 days are removed (every deployment has one)
  try {
    console.log(`[security-log] purged ${await purgeSecurityLogs()} entr(ies) older than 90 days`);
  } catch (e) {
    console.error("[security-log] purge failed:", e instanceof Error ? e.message : e);
  }
  // One-time codes / reset links that can never be used again are removed (these tables only ever grew)
  try {
    const c = await purgeStaleCodes();
    console.log(`[codes] purged ${c.otp} one-time code(s), ${c.resets} reset link(s)`);
  } catch (e) {
    console.error("[codes] purge failed:", e instanceof Error ? e.message : e);
  }
  const now = new Date();
  const clients = await prisma.client.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } } });
  const summary = { checked: clients.length, expiredQuotations, purged, expired: [] as string[], reminded: [] as string[], failed: [] as string[] };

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
  // Annual eye-checkup reminders are NOT sent from here any more: the team sends them by hand from the Reminders page
  // (lib/annualReminders.ts keeps the logic; sendAnnualCheckupReminders could be called here again to automate it).
  return ok(summary);
});
