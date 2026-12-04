import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { isTrackingToken } from "@/lib/tracking";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" };

// PUBLIC — the QR shown on the tracking page when a desktop visitor wants to pay the balance from their phone.
// IMPORTANT: this is NOT a UPI intent QR. It is a URL QR that opens /track/<token> in the customer's browser.
// On the tracking page the customer picks their UPI app, pays, and taps "✅ I paid – tap to confirm".
// The page also polls every 3 seconds: when the shop confirms, it auto-flips to "Payment confirmed!" —
// exactly the same experience as a restaurant payment QR.
//
// Why a URL QR:
//   A UPI intent QR (upi://pay?…) sends the customer straight into their UPI app.  When they finish
//   paying they land on their home screen with no way to confirm.  A URL QR opens the tracking page, which
//   has the confirm button AND the auto-poll, so confirmation is fully linked to this bill.
export async function GET(req: Request, { params }: { params: { token: string } }) {
  rateLimit(req, "track-qr", 120, 10 * 60_000);
  if (!isTrackingToken(params.token)) return new Response("Not found", { status: 404, headers: NO_STORE });
  const bill = await prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() }, select: { type: true, amountDue: true } });
  if (!bill || bill.type !== "BILL") return new Response("Not found", { status: 404, headers: NO_STORE });
  if (!(bill.amountDue > 0)) return new Response("Nothing is due on this bill", { status: 410, headers: NO_STORE });

  // Build the /track/<token> URL from the incoming request host so it works on localhost, staging and production.
  const reqHost = (req as Request & { headers: Headers }).headers.get("host") || "optibill.vercel.app";
  const proto = reqHost.startsWith("localhost") ? "http" : "https";
  const trackUrl = `${proto}://${reqHost}/track/${params.token.toLowerCase()}`;

  const png = await QRCode.toBuffer(trackUrl, { type: "png", margin: 1, width: 416, errorCorrectionLevel: "M" });
  return new Response(new Uint8Array(png), { headers: { ...NO_STORE, "Content-Type": "image/png" } });
}
