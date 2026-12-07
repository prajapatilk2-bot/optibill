import { handle, ok } from "@/lib/http";
import { requireWhatsAppAccess } from "@/lib/session";
import { startWhatsappSession, type WhatsappStatus } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

// Start this shop's WhatsApp session on the server; the QR code then shows up in /status.
//
// WHY we return { loading: true } hardcoded instead of calling getWhatsappStatus():
//   After calling startWhatsappSession() the bridge's start endpoint has fired startSession()
//   asynchronously and returns immediately.  At this exact moment the session is "in-flight":
//   the WebSocket is connecting, QR has not been generated yet.
//
//   If we immediately call getWhatsappStatus() (a second bridge HTTP request) there is a race:
//   any microtask rejection from startSession() can clear the bridge's `starting` set before
//   that second request arrives, so getWhatsappStatus() would return { noSession: true }.
//   The client would then try to show the spinner only during the grace period (20 s) and
//   stop polling — the QR would never appear.
//
//   Returning { loading: true } hardcoded is safe: the client will start polling the real
//   status every 3 s, and the bridge will return the actual QR (or connected state) when ready.
export const POST = handle(async () => {
  await requireWhatsAppAccess();
  await startWhatsappSession();
  return ok({ connected: false, qr: null, loading: true, noSession: false } satisfies WhatsappStatus);
});
