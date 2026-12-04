import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" };
const gone = (why: string) => new Response(why, { status: 410, headers: { ...NO_STORE, "Content-Type": "text/plain" } });

// PUBLIC — the QR the shop shows to the customer (in the advance-payment panel after clicking "Request Payment").
// IMPORTANT: this is NOT a UPI intent QR. It is a URL QR that opens the /pay/<id> page in the customer's browser.
// The /pay page shows the payment amount, app buttons (PhonePe / GPay / Paytm) and — after the customer pays — a
// "✅ I Paid – tap to confirm" button. That button is what tells the shop money arrived.
//
// Why a URL QR instead of a UPI intent QR:
//   - UPI intent QR (upi://pay?…) sends the customer straight into their UPI app. When they pay, they come back to
//     their own phone's home screen, NOT to OptiBill. There is no path back to the confirm button.
//   - A URL QR opens a web page. The customer pays via the app buttons on the page and then taps confirm. The shop
//     gets an instant bell notification. The confirmation is internally linked to this exact payment request.
//
// Validity: same as the payment request — pending, not older than 30 minutes, not expired.
export async function GET(req: Request, { params }: { params: { id: string } }) {
  rateLimit(req, "pending-qr", 120, 10 * 60_000);
  const row = /^[a-z0-9]{20,40}$/i.test(params.id) ? await prisma.pendingPayment.findUnique({ where: { id: params.id } }) : null;
  if (!row) return new Response("Not found", { status: 404, headers: NO_STORE });
  if (row.status !== "pending") return gone("This payment request is no longer open");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000 || row.expiresAt.getTime() < Date.now()) return gone("This payment request has expired");

  // Build the /pay/<id> URL using the incoming request's host so this works on localhost, staging and production.
  const reqHost = (req as Request & { headers: Headers }).headers.get("host") || "optibill.vercel.app";
  const proto = reqHost.startsWith("localhost") ? "http" : "https";
  const payUrl = `${proto}://${reqHost}/pay/${row.id}`;

  const png = await QRCode.toBuffer(payUrl, { type: "png", margin: 1, width: 416, errorCorrectionLevel: "M" });
  return new Response(new Uint8Array(png), { headers: { ...NO_STORE, "Content-Type": "image/png" } });
}
