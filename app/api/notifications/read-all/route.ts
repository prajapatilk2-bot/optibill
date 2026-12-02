import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { SHOP_ID } from "@/lib/whatsappAlerts";

export const dynamic = "force-dynamic";

export const POST = handle(async () => {
  await requireUser();
  const r = await prisma.notification.updateMany({ where: { shopId: SHOP_ID, read: false }, data: { read: true } });
  return ok({ marked: r.count });
});
