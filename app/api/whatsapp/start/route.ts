import { handle, ok } from "@/lib/http";
import { requireWhatsAppAccess } from "@/lib/session";
import { getWhatsappStatus, startWhatsappSession } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

// Start this shop's WhatsApp session on the server; the QR code then shows up in /status.
export const POST = handle(async () => {
  await requireWhatsAppAccess();
  await startWhatsappSession();
  return ok(await getWhatsappStatus());
});
