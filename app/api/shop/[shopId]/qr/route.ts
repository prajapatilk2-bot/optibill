import QRCode from "qrcode";
import { NextRequest } from "next/server";
import { getShop } from "@/lib/shop";
import { upiPa, upiSlots } from "@/lib/upi";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" };

// PUBLIC: the shop's own counter QR, DRAWN NOW from its UPI ID in Settings: upi://pay?pa=<UPI ID>&pn=<name> (no amount, no reference). It is used for
// "Show QR" at the counter and for Settings' live preview. Nothing is stored (no image in the database, none cached by the browser).
//   ?slot=1 (default: the primary UPI) | ?slot=2 (the second UPI)
// One shop per deployment: the only shop id is 1. No UPI ID set up -> 404.
export async function GET(req: NextRequest, { params }: { params: { shopId: string } }) {
  rateLimit(req, "shop-qr", 120, 10 * 60_000);
  if (params.shopId !== "1") return new Response("Not found", { status: 404, headers: NO_STORE });
  const shop = await getShop();
  const slots = upiSlots(shop);
  const want = req.nextUrl.searchParams.get("slot");
  const slot = want === "1" || want === "2" ? slots.find((s) => s.slot === Number(want)) : (shop.upiQrPrimary === 2 ? slots.find((s) => s.slot === 2) : slots.find((s) => s.slot === 1)) ?? slots[0];
  if (!slot) return new Response("No UPI ID is set up", { status: 404, headers: NO_STORE });
  const pn = encodeURIComponent(slot.name?.trim() || shop.shopName || slot.id);
  // ?test=bare|cu|tn|encoded : ₹1 test QRs for finding out which fields a UPI app refuses (Settings -> Payments -> "Test QR codes"); same shop UPI ID
  const test = req.nextUrl.searchParams.get("test");
  const tests: Record<string, string> = {
    bare: `upi://pay?pa=${upiPa(slot.id)}&am=1&pn=${pn}`,
    cu: `upi://pay?pa=${upiPa(slot.id)}&am=1&pn=${pn}&cu=INR`,
    tn: `upi://pay?pa=${upiPa(slot.id)}&am=1&pn=${pn}&cu=INR&tn=test`,
    encoded: `upi://pay?pa=${encodeURIComponent(slot.id)}&am=1&pn=${pn}`, // the old way: the @ written as %40
  };
  const link = test && tests[test] ? tests[test] : `upi://pay?pa=${upiPa(slot.id)}&pn=${pn}&cu=INR`;
  const png = await QRCode.toBuffer(link, { type: "png", margin: 1, width: 416, errorCorrectionLevel: "M" });
  return new Response(new Uint8Array(png), { headers: { ...NO_STORE, "Content-Type": "image/png" } });
}
