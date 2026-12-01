import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { readPayments } from "@/lib/payments";
import { subStoreBrandingSelect } from "@/lib/branding";

export const dynamic = "force-dynamic";

// PUBLIC (no login): the data for the "Download Bill" PDF on the customer's tracking page.
// The 8-character token is the secret. Not included: mobile number, payment notes, branch, internal ids.
export const GET = handle(async (_req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  const bill = await prisma.bill.findUnique({
    where: { trackingToken: params.token.toLowerCase() },
    include: {
      items: { orderBy: { id: "asc" } },
      prescriptions: { orderBy: { id: "asc" }, take: 1 },
      subStore: { select: subStoreBrandingSelect }, // the branch's own name / logo / GST, when the bill belongs to one
    },
  });
  if (!bill || bill.type !== "BILL") throw new HttpError(404, "Order not found"); // a quotation has no tracking page

  return ok({
    shop: await getShop(),
    bill: {
      billNo: bill.billNo,
      date: bill.date,
      customerName: bill.customerName,
      customerMobile: null,
      trackingToken: bill.trackingToken,
      isWalkin: bill.isWalkin, // only a small "Walk-in" label on the PDF
      subStore: bill.subStore,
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
        description: it.description, // customers only ever see what was typed (no category / sub-category)
        quantity: it.quantity,
        price: it.price,
        itemDiscount: it.itemDiscount,
        itemDiscountType: it.itemDiscountType,
        gstRate: it.gstRate, // the GST % included in the price (for the tax breakdown on the PDF)
        total: it.total,
      })),
      prescriptions: bill.prescriptions.map((p) => ({
        id: p.id,
        date: p.date,
        odSph: p.odSph,
        odCyl: p.odCyl,
        odAxis: p.odAxis,
        osSph: p.osSph,
        osCyl: p.osCyl,
        osAxis: p.osAxis,
        add: p.add,
        pd: p.pd,
        remarks: p.remarks,
      })),
    },
  });
});
