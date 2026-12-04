import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { paymentQrLink, paymentUpi } from "@/lib/upi";
import { rateLimit } from "@/lib/rateLimit";
import { appBaseUrl } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" };
const gone = (why: string) => new Response(why, { status: 410, headers: { ...NO_STORE, "Content-Type": "text/plain" } });

// PUBLIC (an <img> on the /pay page and the billing screen; the id is a random cuid): the payment QR of one advance-payment request, DRAWN NOW from the
// live request. It is never stored (not in the database, not in a file, not by the browser: no-store) and it only exists while the request is waiting:
//   - not "pending" (the shop confirmed it, it was linked to a bill, it expired) -> 410 Gone
//   - older than 30 minutes -> 410 Gone
// so a saved screenshot of it is of no use once the payment is over, and it can never be paid for a different bill or amount: the amount and the
// reference (tr=) inside it are this request's own.
export async function GET(req: Request, { params }: { params: { id: string } }) {
  rateLimit(req, "pending-qr", 120, 10 * 60_000);
  const row = /^[a-z0-9]{20,40}$/i.test(params.id) ? await prisma.pendingPayment.findUnique({ where: { id: params.id } }) : null;
  if (!row) return new Response("Not found", { status: 404, headers: NO_STORE });
  if (row.status !== "pending") return gone("This payment request is no longer open");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000 || row.expiresAt.getTime() < Date.now()) return gone("This payment request has expired");
  const shop = await getShop();
  const upi = paymentUpi(shop);
  if (!upi?.id || !row.upiReference) return new Response("This shop has no UPI ID set up", { status: 404, headers: NO_STORE });
  const png = await QRCode.toBuffer(paymentQrLink({ upiId: upi.id, shopName: upi.name || shop.shopName, amount: row.amount, reference: row.upiReference, callbackBase: appBaseUrl(req) }), { type: "png", margin: 1, width: 416, errorCorrectionLevel: "M" });
  return new Response(new Uint8Array(png), { headers: { ...NO_STORE, "Content-Type": "image/png" } });
}
