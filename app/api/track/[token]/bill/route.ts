import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { getShop, publicShop } from "@/lib/shop";
import { readPayments } from "@/lib/payments";

export const dynamic = "force-dynamic";

// PUBLIC (no login): the data for the "Download Bill" PDF on the customer's tracking page.
// The 8-character token is the secret. Not included: mobile number, payment notes, internal ids.
export const GET = handle(async (_req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  const bill = await prisma.bill.findUnique({
    where: { trackingToken: params.token.toLowerCase() },
    include: {
      items: { orderBy: { id: "asc" } },
      prescriptions: { where: { deletedAt: null }, orderBy: { id: "asc" }, take: 1 },
    },
  });
  if (!bill || bill.type !== "BILL") throw new HttpError(404, "Order not found"); // a quotation has no tracking page

  return ok({
    shop: publicShop(await getShop()), // never the delivery settings (the minimum order is internal)
    bill: {
      billNo: bill.billNo,
      date: bill.date,
      customerName: bill.customerName,
      customerMobile: null,
      trackingToken: bill.trackingToken,
      isWalkin: bill.isWalkin, // only a small "Walk-in" label on the PDF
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
        categoryName: it.categoryName, // the category path is printed under the item (Category › Sub › Variant)
        subCategoryName: it.subCategoryName,
        variantName: it.variantName,
        parentItemId: it.parentItemId, // an offer / free item: printed under its main line
        description: it.description, // customers only ever see what was typed (no category / sub-category)
        quantity: it.quantity,
        price: it.price,
        itemDiscount: it.itemDiscount,
        itemDiscountType: it.itemDiscountType,
        gstRate: it.gstRate, // the GST % included in the price (for the tax breakdown on the PDF)
        total: it.total,
        hidePrice: it.hidePrice,
        listPrice: it.listPrice,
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
        odAdd: p.odAdd,
        osAdd: p.osAdd,
        pd: p.pd,
        remarks: p.remarks,
      })),
    },
  });
});
