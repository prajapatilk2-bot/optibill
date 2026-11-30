import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { readPayments } from "@/lib/payments";

export const dynamic = "force-dynamic";

// PUBLIC (no login): the data for the "Download Bill" PDF on the customer's tracking page.
// The 8-character token is the secret. Not included: mobile number, payment notes, branch, internal ids.
export const GET = handle(async (_req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  const bill = await prisma.bill.findUnique({
    where: { trackingToken: params.token.toLowerCase() },
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!bill) throw new HttpError(404, "Order not found");

  return ok({
    shop: await getShop(),
    bill: {
      billNo: bill.billNo,
      date: bill.date,
      customerName: bill.customerName,
      customerMobile: null,
      trackingToken: bill.trackingToken,
      total: bill.total,
      discountAmount: bill.discountAmount,
      discountPercent: bill.discountPercent,
      amountPaid: bill.amountPaid,
      amountDue: bill.amountDue,
      paymentStatus: bill.paymentStatus,
      dueDate: bill.dueDate,
      primaryPaymentMode: bill.primaryPaymentMode,
      payments: readPayments(bill.payments).map(({ mode, amount }) => ({ mode, amount })),
      items: bill.items.map((it) => ({
        id: it.id,
        categoryName: it.categoryName,
        description: it.description,
        quantity: it.quantity,
        price: it.price,
        total: it.total,
      })),
    },
  });
});
