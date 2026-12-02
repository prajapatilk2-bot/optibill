import { prisma } from "@/lib/db";
import { SHOP_ID } from "@/lib/whatsappAlerts";

/** The bell: the last 10 notifications (newest first) and how many are unread. */
export async function listNotifications() {
  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where: { shopId: SHOP_ID }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, type: true, message: true, read: true, createdAt: true } }),
    prisma.notification.count({ where: { shopId: SHOP_ID, read: false } }),
  ]);
  return { items, unreadCount };
}
