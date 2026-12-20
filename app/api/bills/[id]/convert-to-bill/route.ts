import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { nextBillNo } from "@/lib/bills";
import { createBillItems } from "@/lib/offerItems";
import { moveBillStock } from "@/lib/billStock";
import { checkMultipleLowStockAlerts } from "@/lib/stockAlerts";
import { costsFor } from "@/lib/profit";
import { expireQuotations } from "@/lib/quotations";
import { quotationState } from "@/lib/quotationDates";
import { newTrackingToken } from "@/lib/tracking";
import { appBaseUrl, notifyNewBill } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";

/**
 * Turn an OPEN quotation into a real bill: a new bill (own number, tracking link) with the same customer, items and prices,
 * unpaid until payments are collected. Stock is deducted now, like any new bill. The quotation is marked CONVERTED and points
 * at the new bill.
 */
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("create_bills");
  const id = parseId(params.id);
  await expireQuotations();

  const created = await prisma.$transaction(async (tx) => {
    // Lock the quotation so two people can't convert it twice
    await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id} FOR UPDATE`;
    const q = await tx.bill.findFirst({ where: { id }, include: { items: { orderBy: { id: "asc" } } } });
    if (!q) throw new HttpError(404, "Quotation not found");
    if (q.type !== "QUOTATION") throw new HttpError(400, "This is not a quotation");
    if (q.quotationStatus === "CONVERTED") throw new HttpError(409, "This quotation was already converted to a bill");
    const state = quotationState(q);
    if (state.expired) throw new HttpError(400, `This quotation expired ${state.expiredDaysAgo} day${state.expiredDaysAgo === 1 ? "" : "s"} ago. Make a new quotation or bill.`);
    if (q.items.length === 0) throw new HttpError(400, "The quotation has no items");

    const costs = await costsFor(q.items);
    const bill = await tx.bill.create({
      data: {
        billNo: await nextBillNo(tx),
        customerId: q.customerId,
        customerName: q.customerName,
        customerMobile: q.customerMobile,
        total: q.total,
        discountAmount: q.discountAmount,
        discountPercent: q.discountPercent,
        amountPaid: 0,
        amountDue: q.total,
        dueAmount: q.total,
        paymentStatus: q.total > 0 ? "UNPAID" : "PAID",
        payments: [],
        trackingToken: newTrackingToken(),
      },
    });
    await createBillItems(
      tx,
      bill.id,
      q.items.map((it, i) => ({
        categoryId: it.categoryId, categoryName: it.categoryName, subCategoryId: it.subCategoryId, subCategoryName: it.subCategoryName,
        description: it.description, price: it.price, quantity: it.quantity, itemDiscount: it.itemDiscount, itemDiscountType: it.itemDiscountType,
        gstRate: it.gstRate, costPrice: costs[i] || it.costPrice, total: it.total, stockItemId: it.stockItemId, hidePrice: it.hidePrice, listPrice: it.listPrice,
        parentIndex: it.parentItemId != null ? q.items.findIndex((p) => p.id === it.parentItemId) : null, // offer items stay under their main line
      }))
    );
    const stockChanges = await moveBillStock(tx, q.items, "deduct");
    await tx.bill.update({ where: { id }, data: { convertedToBillId: bill.id, quotationStatus: "CONVERTED" } });
    return { bill, stockChanges };
  });

  waitUntil(notifyNewBill(created.bill.id, appBaseUrl(req)));
  waitUntil(checkMultipleLowStockAlerts(created.stockChanges));
  return ok({ id: created.bill.id, billNo: created.bill.billNo }, 201);
});
