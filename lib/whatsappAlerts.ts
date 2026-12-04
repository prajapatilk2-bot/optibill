import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";

// In-app notifications about WhatsApp (the bell in the header). Nothing here throws: a failed notification must never break
// billing or a status check.

export const SHOP_ID = "1"; // one shop per deployment
export const N_DISCONNECTED = "WHATSAPP_DISCONNECTED";
export const N_RECONNECTED = "WHATSAPP_RECONNECTED";
export const N_BILL_FAILED = "BILL_WHATSAPP_FAILED";
// A customer acting on their tracking page (the shop confirms each one on the bill page)
export const N_PAYMENT_CLAIM = "PAYMENT_CLAIM";
export const N_DELIVERY_REQUEST = "DELIVERY_REQUEST";
export const N_PAYMENT_AND_DELIVERY = "PAYMENT_AND_DELIVERY";
// WhatsApp bridge detected a UPI payment receipt and auto-confirmed a pending payment
export const N_PAYMENT_AUTO_CONFIRMED = "PAYMENT_AUTO_CONFIRMED";

export async function createNotification(type: string, message: string): Promise<void> {
  try {
    await prisma.notification.create({ data: { shopId: SHOP_ID, type, message: message.slice(0, 500) } });
  } catch (e) {
    console.warn("[notifications] could not save:", e instanceof Error ? e.message : e);
  }
}

/** The latest connection notification: DISCONNECTED means "WhatsApp is down as far as we know", RECONNECTED / null means up. */
async function lastConnectionType(): Promise<string | null> {
  const last = await prisma.notification.findFirst({
    where: { shopId: SHOP_ID, type: { in: [N_DISCONNECTED, N_RECONNECTED] } },
    orderBy: { createdAt: "desc" },
    select: { type: true },
  });
  return last?.type ?? null;
}

/** Cheap database-only check (no call to the WhatsApp server): did the last status check find WhatsApp disconnected? */
export async function knownDisconnected(): Promise<boolean> {
  try {
    return (await lastConnectionType()) === N_DISCONNECTED;
  } catch {
    return false;
  }
}

/**
 * Turns a status check into notifications. Only a real change creates one (the last connection notification is looked at
 * first, so checking again never repeats it): connected -> disconnected, and disconnected -> connected.
 * 'error' / 'not_configured' say nothing about the connection, so they never change anything.
 */
export async function syncWhatsappNotifications(status: "connected" | "disconnected" | "not_configured" | "error"): Promise<"disconnected" | "reconnected" | null> {
  if (status !== "connected" && status !== "disconnected") return null;
  try {
    const last = await lastConnectionType();
    const at = formatDateTime(new Date());
    if (status === "disconnected" && last !== N_DISCONNECTED) {
      await createNotification(N_DISCONNECTED, `WhatsApp disconnected at ${at}. Bills are not being sent. Go to Settings → WhatsApp to reconnect.`);
      return "disconnected";
    }
    if (status === "connected" && last === N_DISCONNECTED) {
      await createNotification(N_RECONNECTED, `WhatsApp reconnected at ${at}. Bills will be sent normally.`);
      return "reconnected";
    }
  } catch (e) {
    console.warn("[notifications] whatsapp sync failed:", e instanceof Error ? e.message : e);
  }
  return null;
}

/** A bill was saved but its automatic WhatsApp message could not be sent. */
export function notifyBillNotSent(b: { billNo: string; customerName: string | null }, reason: { connection: boolean; error: string }): Promise<void> {
  const who = b.customerName?.trim() || "the customer";
  const text = reason.connection
    ? `Bill #${b.billNo} for ${who} could not be sent via WhatsApp. Reconnect WhatsApp to send manually.`
    : `Bill #${b.billNo} for ${who} could not be sent via WhatsApp: ${reason.error}`;
  return createNotification(N_BILL_FAILED, text);
}

/** Notifications older than this are deleted by the cron job. */
export const KEEP_DAYS = 30;
export async function pruneNotifications(): Promise<number> {
  try {
    return (await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } })).count;
  } catch {
    return 0;
  }
}
