import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { isTrackingToken } from "@/lib/tracking";
import { paymentQrLink, paymentUpi } from "@/lib/upi";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" };

// PUBLIC (an <img> on the tracking page): the payment QR for the balance still due on a bill, DRAWN NOW from the bill. Never stored, never cached.
// The amount is the bill's balance, read here; once nothing is due (or the document is not a bill) there is no QR: 410 Gone.
export async function GET(req: Request, { params }: { params: { token: string } }) {
  rateLimit(req, "track-qr", 120, 10 * 60_000);
  if (!isTrackingToken(params.token)) return new Response("Not found", { status: 404, headers: NO_STORE });
  const bill = await prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() }, select: { billNo: true, type: true, amountDue: true } });
  if (!bill || bill.type !== "BILL") return new Response("Not found", { status: 404, headers: NO_STORE });
  if (!(bill.amountDue > 0)) return new Response("Nothing is due on this bill", { status: 410, headers: NO_STORE });
  const shop = await getShop();
  const upi = paymentUpi(shop);
  if (!upi?.id) return new Response("This shop has no UPI ID set up", { status: 404, headers: NO_STORE });
  const reference = `OB-${bill.billNo.replace(/[^A-Za-z0-9]/g, "")}-BAL`; // e.g. OB-20260005-BAL
  const png = await QRCode.toBuffer(paymentQrLink({ upiId: upi.id, shopName: upi.name || shop.shopName, amount: bill.amountDue, reference }), { type: "png", margin: 1, width: 416, errorCorrectionLevel: "M" });
  return new Response(new Uint8Array(png), { headers: { ...NO_STORE, "Content-Type": "image/png" } });
}
