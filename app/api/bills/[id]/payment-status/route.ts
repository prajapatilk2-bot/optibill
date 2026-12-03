import { prisma } from "@/lib/db";
import { HttpError, handle, ok, parseId } from "@/lib/http";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

// A tiny read for the "Record Payment" dialog: it asks this every few seconds after a payment request went out on WhatsApp, to see whether the
// balance has been paid (amountDue 0) or the customer has said they paid (balancePaymentStatus PENDING, waiting for the shop to confirm).
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("view_bills");
  const id = parseId(params.id);
  const b = await prisma.bill.findFirst({ where: { id }, select: { amountDue: true, amountPaid: true, paymentStatus: true, balancePaymentMethod: true, balancePaymentStatus: true, balancePaymentAmount: true } });
  if (!b) throw new HttpError(404, "Bill not found");
  return ok({ ...b, paid: b.amountDue <= 0.004 });
});
