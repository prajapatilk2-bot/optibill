import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/*
 * POST /api/pending-payment/<id>/customer-confirm   (PUBLIC: the /pay/<id> page's "Paid ₹X? Tap to confirm" button)
 *
 * The CUSTOMER says they paid. Nothing here can check it: it is the customer's word, exactly as trusted as the old "I have paid" button (the shop decided that is
 * acceptable where goods are handed over after the confirmation, and it still sees who confirmed). So the request becomes shop_verified with confirmedVia
 * = "customer", which the new-bill screen shows as "confirmed by customer" (not "detected"), and the bell tells the shop to look at its UPI app.
 * Only a request that is still waiting and not expired can be confirmed; asking again changes nothing.
 */
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  rateLimit(req, "customer-confirm", 20, 10 * 60_000);
  const row = /^[a-z0-9]{20,40}$/i.test(params.id) ? await prisma.pendingPayment.findUnique({ where: { id: params.id } }) : null;
  if (!row) throw new HttpError(404, "Payment request not found");
  if (row.status === "shop_verified" || row.status === "linked") return ok({ status: row.status, alreadyConfirmed: true });
  if (row.status !== "pending" || row.expiresAt.getTime() < Date.now()) throw new HttpError(410, "This payment request has expired. Please ask the shop to send a new one.");
  const won = await prisma.pendingPayment.updateMany({ where: { id: row.id, status: "pending" }, data: { status: "shop_verified", paidAt: new Date(), confirmedVia: "customer" } });
  if (won.count === 1) await createNotification("PAYMENT_CUSTOMER_CONFIRMED", `${row.customerName?.trim() || "Customer"} confirmed they paid ${rupees(row.amount)}. Check your UPI app.`);
  return ok({ status: "shop_verified" });
});
