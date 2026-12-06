import { handle, ok } from "@/lib/http";
import { requireWhatsAppAccess, requireUser } from "@/lib/session";
import { getWhatsappStatus } from "@/lib/whatsappServer";
import { currentWhatsappState, rememberWhatsappStatus } from "@/lib/whatsappState";

export const dynamic = "force-dynamic";

/**
 * GET /api/whatsapp/status -> { connected, status: 'connected' | 'disconnected' | 'not_configured' | 'error' }
 * Asks the WhatsApp server (WHATSAPP_SERVER_URL / WHATSAPP_API_KEY, this shop's Session ID) and keeps the answer for 60 seconds.
 * Any logged-in user may ask: the banner and the sidebar dot are for everybody who bills.
 *
 * GET /api/whatsapp/status?full=1 -> the detailed status with the QR code (Settings → WhatsApp, Super Admin / Manager). Never cached;
 * it refreshes the 60-second answer above so the banner follows a (re)connect at once.
 */
export const GET = handle(async (req: Request) => {
  if (new URL(req.url).searchParams.get("full") === "1") {
    await requireWhatsAppAccess();
    const status = await getWhatsappStatus();
    await rememberWhatsappStatus(status).catch(() => {});
    return ok(status);
  }
  await requireUser();
  return ok(await currentWhatsappState());
});
