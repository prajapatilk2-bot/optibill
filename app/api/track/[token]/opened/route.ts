import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { rateLimit } from "@/lib/rateLimit";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

// PUBLIC: the tracking page tells the shop that the customer opened the payment options of a bill with a balance, so the owner knows to watch their
// UPI app. It records NO payment and changes nothing on the bill. At most one bell message per bill per half hour.
export const POST = handle(async (req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  rateLimit(req, "track-opened", 30, 10 * 60_000);
  const bill = await prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() }, select: { billNo: true, type: true, amountDue: true } });
  if (!bill || bill.type !== "BILL" || !(bill.amountDue > 0)) return ok({ noted: false });
  const message = `Customer opened payment link for Bill #${bill.billNo} (${rupees(bill.amountDue)}). Watch your UPI app for the payment.`;
  const seen = await prisma.notification.findFirst({ where: { type: "PAYMENT_LINK_OPENED", message, createdAt: { gt: new Date(Date.now() - 30 * 60_000) } }, select: { id: true } });
  if (!seen) await createNotification("PAYMENT_LINK_OPENED", message);
  return ok({ noted: !seen });
});
