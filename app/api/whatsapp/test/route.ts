import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { sendWhatsAppDetailed } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

// Sends a test message to the shop's own phone number (Settings → Shop).
export const POST = handle(async () => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const shop = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { shopName: true, phone: true } });
  if (!shop?.phone) throw new HttpError(400, "Add your shop's phone number in Settings → Shop first. The test message is sent to it.");
  const r = await sendWhatsAppDetailed(shop.phone, `✅ Test message from ${shop.shopName}.\nYour OptiBill WhatsApp is working! 🕶️`);
  if (!r.ok) throw new HttpError(502, r.error);
  return ok({ sent: true });
});
