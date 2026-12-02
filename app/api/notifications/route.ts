import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { SHOP_ID } from "@/lib/whatsappAlerts";

export const dynamic = "force-dynamic";

/** The bell: the last 10 notifications and how many are unread. Everybody in the shop sees the same list. */
export const GET = handle(async () => {
  await requireUser();
  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where: { shopId: SHOP_ID }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, type: true, message: true, read: true, createdAt: true } }),
    prisma.notification.count({ where: { shopId: SHOP_ID, read: false } }),
  ]);
  return ok({ items, unreadCount });
});
