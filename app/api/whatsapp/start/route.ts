import { handle, ok } from "@/lib/http";
import { requireWhatsAppAccess } from "@/lib/session";
import { getWhatsappStatus, startWhatsappSession } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

// Start this shop's WhatsApp session on the server; the QR code then shows up in /status.
// The bridge registers the session asynchronously, so we wait a moment before reading the
// initial status — this avoids returning noSession:true immediately after start, which
// would confuse the client's polling logic.  The client also has its own grace period.
export const POST = handle(async () => {
  await requireWhatsAppAccess();
  await startWhatsappSession();
  await new Promise((r) => setTimeout(r, 1500)); // give the bridge ~1.5 s to register the session
  return ok(await getWhatsappStatus());
});
