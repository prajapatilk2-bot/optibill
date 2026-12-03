import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { createNotification } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

// PUBLIC: the /pay/<id> page tells the shop it was opened, so the owner knows to watch their UPI app. It records NO payment and changes no status.
// (The page calls this from the browser, so a link preview robot that never runs the page does not trigger it.) At most one bell message per half hour.
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  rateLimit(req, "pending-opened", 30, 10 * 60_000);
  const row = await prisma.pendingPayment.findUnique({ where: { id: params.id } });
  if (!row || row.status !== "pending" || row.expiresAt.getTime() < Date.now()) return ok({ noted: false });
  const who = row.customerName?.trim();
  const message = `Customer${who ? ` ${who}` : ""} opened the payment link for the advance of ${rupees(row.amount)}. Watch your UPI app for the payment.`;
  const seen = await prisma.notification.findFirst({ where: { type: "PAYMENT_LINK_OPENED", message, createdAt: { gt: new Date(Date.now() - 30 * 60_000) } }, select: { id: true } });
  if (!seen) await createNotification("PAYMENT_LINK_OPENED", message);
  return ok({ noted: !seen });
});
