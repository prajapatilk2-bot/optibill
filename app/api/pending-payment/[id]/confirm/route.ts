import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { readBody, pendingPaymentConfirmSchema } from "@/lib/schemas";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const APPS = ["phonepe", "gpay", "paytm", "other"];

// PUBLIC (no login; the link itself, a random id sent to the customer, is the key): POST /api/pending-payment/<id>/confirm { paymentApp? }.
// "Yes, I've paid" from the /pay page. Like the tracking page's "I have paid" it is the customer's word, so the shop sees it at once (the bell and the
// billing screen) and checks its own UPI app. Only a request that is still waiting and not expired can be confirmed; a second tap changes nothing.
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  rateLimit(req, "pending-confirm", 20, 10 * 60_000);
  const body = await readBody(req, pendingPaymentConfirmSchema);
  const app = typeof body.paymentApp === "string" && APPS.includes(body.paymentApp.toLowerCase()) ? body.paymentApp.toLowerCase() : null;
  const row = await prisma.pendingPayment.findUnique({ where: { id: params.id } });
  if (!row) throw new HttpError(404, "Payment request not found");
  if (row.status === "confirmed" || row.status === "linked") return ok({ status: row.status, alreadyConfirmed: true });
  if (row.status !== "pending" || row.expiresAt.getTime() < Date.now()) throw new HttpError(410, "This payment request has expired. Please ask the shop to send a new one.");
  const won = await prisma.pendingPayment.updateMany({ where: { id: row.id, status: "pending" }, data: { status: "confirmed", paidAt: new Date(), paymentApp: app } });
  if (won.count === 1) await createNotification("ADVANCE_PAYMENT", `Payment of ${rupees(row.amount)} received from ${row.customerName?.trim() || row.customerPhone}`);
  return ok({ status: "confirmed" });
});
