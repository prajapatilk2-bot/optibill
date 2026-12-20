import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { listNotifications } from "@/lib/notificationsList";
import { currentWhatsappState } from "@/lib/whatsappState";
import { dueCustomers, reminderDefaults } from "@/lib/reminderDue";

export const dynamic = "force-dynamic";

/** Customers due for the annual checkup (the sidebar badge / dashboard card): 0 when the list is off or the user can't see it. */
// It scans customers and their latest bill, and it only changes when a day passes or a reminder is sent, so it is kept for 5 minutes
// (per server instance) instead of being recomputed on every poll of every open page.
let reminderCache: { at: number; count: number } | null = null;
async function reminderCount(): Promise<number> {
  if (reminderCache && Date.now() - reminderCache.at < 5 * 60_000) return reminderCache.count;
  const d = await reminderDefaults();
  const count = d.enabled ? (await dueCustomers({ minDays: d.minDays, notRemindedDays: d.notRemindedDays })).length : 0;
  reminderCache = { at: Date.now(), count };
  return count;
}

/** One part failing must not blank the others: log it and use a harmless default. */
async function part<T>(name: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.warn(`[app-state] ${name} failed:`, e instanceof Error ? e.message : e);
    return fallback;
  }
}

/**
 * Everything every page needs besides its own data, in ONE request (so one serverless function wakes up instead of three):
 *   notifications: the bell, whatsapp: the banner / sidebar dot, reminders: the sidebar badge.
 * Same rules as the separate endpoints it replaces: any logged-in user gets notifications and the WhatsApp state; the reminder
 * count is for Super Admin / Manager (others get 0).
 */
export const GET = handle(async () => {
  const user = await requireUser();
  const [notifications, whatsapp, count] = await Promise.all([
    part("notifications", listNotifications, { items: [], unreadCount: 0 }),
    currentWhatsappState(), // never throws, kept for 60 s
    hasPermission(user, "edit_customers") ? part("reminders", reminderCount, 0) : Promise.resolve(0),
  ]);
  return ok({ notifications, whatsapp, reminders: { count } });
});
