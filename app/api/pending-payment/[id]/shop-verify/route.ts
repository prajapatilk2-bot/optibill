import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

// POST /api/pending-payment/<id>/shop-verify: ONLY the shop can say a payment arrived. The shop owner has seen the money in THEIR OWN UPI / bank app
// and taps "I checked my UPI app ... Confirm" on the billing screen. Nothing a customer does anywhere can set this status.
//   pending -> shop_verified (not expired). Asking again is harmless.
export const POST = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("create_bills", "edit_bills");
  const row = await prisma.pendingPayment.findUnique({ where: { id: params.id } });
  if (!row) throw new HttpError(404, "Payment request not found");
  if (row.status === "shop_verified" || row.status === "linked") return ok({ status: row.status, amount: row.amount });
  if (row.status !== "pending") throw new HttpError(410, "This payment request has expired. Send a new one, or just enter the amount.");
  // (a request past its 30 minutes can still be confirmed by the shop: the money may well have arrived; it only matters that the SHOP says so)
  await prisma.pendingPayment.update({ where: { id: row.id }, data: { status: "shop_verified", paidAt: new Date(), confirmedVia: "manual" } });
  return ok({ status: "shop_verified", amount: row.amount });
});
