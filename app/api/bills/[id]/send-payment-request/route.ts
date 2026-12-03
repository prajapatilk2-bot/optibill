import { prisma } from "@/lib/db";
import { HttpError, handle, ok, parseId } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { getWhatsappConfig, isConfigured, sendWhatsAppDetailed } from "@/lib/whatsappServer";
import { appBaseUrl } from "@/lib/whatsappNotify";
import { paymentRequestMessage } from "@/lib/whatsappTemplates";
import { newTrackingToken } from "@/lib/tracking";

export const dynamic = "force-dynamic";

// "Request Payment on WhatsApp": sends the customer ONE message with the bill's tracking link, where they can pay the balance (UPI, any UPI app,
// QR), choose to pay at the shop or ask for home delivery. Only for a bill that still has a balance, a customer with a number and a connected
// WhatsApp. (The WhatsApp server takes text only, so the UPI QR is not sent as an image: the tracking page shows it.)
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("edit_bills", "create_bills");
  const id = parseId(params.id);
  rateLimit(req, "payment-request", 5, 10 * 60_000, id); // no flooding one customer
  let bill = await prisma.bill.findFirst({ where: { id }, select: { id: true, billNo: true, type: true, customerName: true, customerMobile: true, total: true, amountPaid: true, amountDue: true, trackingToken: true, customer: { select: { deletedAt: true } } } });
  if (!bill) throw new HttpError(404, "Bill not found");
  if (bill.type !== "BILL") throw new HttpError(400, "A quotation has nothing to pay yet");
  if (!(bill.amountDue > 0)) throw new HttpError(400, "This bill has no balance due");
  const phone = bill.customerMobile;
  if (!phone || bill.customer?.deletedAt) throw new HttpError(400, "This customer has no phone number saved");
  if (!isConfigured(await getWhatsappConfig())) throw new HttpError(400, "WhatsApp not connected. Please check Settings.");
  // a bill made before tracking links existed has none yet: make it now
  if (!bill.trackingToken) {
    const updated = await prisma.bill.update({ where: { id }, data: { trackingToken: newTrackingToken() }, select: { trackingToken: true } });
    bill = { ...bill, trackingToken: updated.trackingToken };
  }
  const shop = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { shopName: true } });
  const base = appBaseUrl(req);
  const message = paymentRequestMessage({
    customerName: bill.customerName,
    billNumber: bill.billNo,
    shopName: shop?.shopName ?? "Our shop",
    trackUrl: `${base}/track/${bill.trackingToken}`,
    total: bill.total,
    paid: bill.amountPaid,
    due: bill.amountDue,
  });
  const r = await sendWhatsAppDetailed(phone, message);
  if (!r.ok) throw new HttpError(502, "WhatsApp not connected. Please check Settings.");
  console.log(`[payment-request] sent for bill ${bill.billNo}`);
  return ok({ sent: true });
});
