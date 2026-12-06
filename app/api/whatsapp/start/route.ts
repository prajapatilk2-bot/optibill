import { handle, ok } from "@/lib/http";
import { requireWhatsAppAccess } from "@/lib/session";
import { getWhatsappStatus, startWhatsappSession } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

// Start this shop's WhatsApp session on the server; the QR code then shows up in /status.
// The bridge's start endpoint now returns immediately (fire-and-forget) and keeps the session
// in its `starting` set until the QR appears, so the first status call reliably returns
// { loading: true } while initialization is in progress.
export const POST = handle(async () => {
  await requireWhatsAppAccess();
  await startWhatsappSession();
  return ok(await getWhatsappStatus());
});
