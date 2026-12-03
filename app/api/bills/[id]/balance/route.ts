import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { stripCost } from "@/lib/profit";
import { confirmBalanceTx, rejectBalanceTx } from "@/lib/balanceServer";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyPaymentConfirmed } from "@/lib/whatsappNotify";
import { readBody, balanceActionSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// Shop side: answer a balance payment the customer announced on their tracking page. Body { action: "confirm" | "reject" }.
//   confirm ("Mark Balance Paid"): adds a payment to the bill for the balance (UPI, or Cash if it was collected at the shop / on
//           delivery); the bill becomes fully paid when nothing is left due.
//   reject  ("Not Received"):      the claim is marked rejected; the customer can pay again.
// (A balance paid together with a delivery by UPI is answered with the delivery's own Confirm / Cancel buttons.)
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_bills", "create_bills");
  const id = parseId(params.id);
  const { action } = await readBody(req, balanceActionSchema);
  if (action !== "confirm" && action !== "reject") throw new HttpError(400, 'action must be "confirm" or "reject"');
  const bill = await prisma.bill.findFirst({ where: { id }, select: { id: true, type: true } });
  if (!bill) throw new HttpError(404, "Bill not found");
  if (bill.type === "QUOTATION") throw new HttpError(400, "A quotation takes no payment");
  const received = await prisma.$transaction(async (tx) => {
    if (action === "confirm") return confirmBalanceTx(tx, id);
    await rejectBalanceTx(tx, id);
    return 0;
  });
  // the customer is told on WhatsApp (in the background): "Payment confirmed ... updated bill"
  if (action === "confirm") waitUntil(notifyPaymentConfirmed(id, appBaseUrl(req), received));
  const updated = await prisma.bill.findFirstOrThrow({ where: { id }, include: billInclude });
  return ok(stripCost(maskDeletedCustomer(updated), isSuperAdmin(user.role)));
});
