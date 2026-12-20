import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, round2, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { isOrderStatus } from "@/lib/orderStatus";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { getShop } from "@/lib/shop";
import { parseBillPrescription, parseDiscount, parseItems } from "@/lib/billInput";
import { readBillCustomerInput, resolveBillCustomer } from "@/lib/billCustomer";
import { moveBillStock, validStockIds, type StockChange } from "@/lib/billStock";
import { createBillItems } from "@/lib/offerItems";
import { checkMultipleLowStockAlerts } from "@/lib/stockAlerts";
import { parseDueDate, parseNewBillPayments, paymentColumns } from "@/lib/billPayments";
import { costsFor, stripCost } from "@/lib/profit";
import { isSuperAdmin } from "@/lib/roles";
import { MAX_VALID_DAYS } from "@/lib/quotationDates";
import { summarizePayments } from "@/lib/payments";
import { toDateStr } from "@/lib/dates";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyStatusChange } from "@/lib/whatsappNotify";
import { readBody, billPatchSchema, billSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("view_bills");
  const id = parseId(params.id);
  const bill = await prisma.bill.findFirst({ where: { id }, include: { ...billInclude, returns: { include: { items: { select: { id: true, direction: true, billItemId: true, stockItemId: true, description: true, quantity: true, value: true, disposition: true } } }, orderBy: { id: "asc" } }, createdBy: { select: { name: true, username: true } }, membershipSold: { select: { planName: true, endsAt: true } }, membershipUses: { select: { discountAmount: true, membership: { select: { planName: true } } } } } });
  if (!bill) throw new HttpError(404, "Bill not found");
  // A bill made by converting a quotation says where it came from
  const convertedFrom = bill.type === "BILL" ? await prisma.bill.findFirst({ where: { convertedToBillId: id }, select: { id: true, billNo: true } }) : null;
  // createdBy is admin-only: strip it for non-super-admins
  const { createdBy, ...billRest } = bill;
  const adminOnlyFields = isSuperAdmin(user.role) ? { createdBy } : {};
  return ok({ ...stripCost(maskDeletedCustomer(billRest), isSuperAdmin(user.role)), ...adminOnlyFields, convertedFrom });
});

// Update the order status (all roles may do this).
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_bills", "create_bills");
  const id = parseId(params.id);
  const { orderStatus } = await readBody(req, billPatchSchema);
  if (!isOrderStatus(orderStatus)) throw new HttpError(400, "Invalid order status");
  const existing = await prisma.bill.findFirst({ where: { id }, select: { id: true, orderStatus: true, type: true, deliveryRequested: true, deliveryStatus: true } });
  if (!existing) throw new HttpError(404, "Bill not found");
  if (existing.type === "QUOTATION") throw new HttpError(400, "A quotation has no order status. Convert it to a bill first.");
  if (orderStatus === "OUT_FOR_DELIVERY" && !existing.deliveryRequested && existing.orderStatus !== orderStatus) {
    throw new HttpError(400, "This customer has not requested home delivery, so the order cannot be marked Out for Delivery.");
  }
  // The delivery request (when there is one) follows the order: Out for Delivery -> OUT, Delivered -> DELIVERED; going back
  // from either returns it to CONFIRMED.
  let deliveryStatus: string | undefined;
  if (existing.deliveryRequested) {
    if (orderStatus === "OUT_FOR_DELIVERY") deliveryStatus = "OUT";
    else if (orderStatus === "DELIVERED") deliveryStatus = "DELIVERED";
    else if (existing.deliveryStatus === "OUT" || existing.deliveryStatus === "DELIVERED") deliveryStatus = "CONFIRMED";
  }
  const bill = await prisma.bill.update({
    where: { id },
    data: existing.orderStatus === orderStatus ? {} : { orderStatus, statusUpdatedAt: new Date(), ...(deliveryStatus ? { deliveryStatus } : {}) },
    include: billInclude,
  });
  if (existing.orderStatus !== orderStatus) waitUntil(notifyStatusChange(id, appBaseUrl(req)));
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)));
});

// Edit a bill (Super Admin / Manager): its items, customer, payments, discount and prescription are replaced by what the
// form sends, and every total is recalculated. Bill number, date and tracking link stay the same.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_bills");
  const id = parseId(params.id);
  const body = await readBody(req, billSchema);
  if (body.membership) throw new HttpError(400, "A membership can only be sold or used when the bill is first created");
  const existing = await prisma.bill.findFirst({ where: { id }, include: { items: true, prescriptions: { where: { deletedAt: null }, orderBy: { id: "asc" }, take: 1 } } });
  if (existing && (await prisma.billReturn.count({ where: { billId: id } })) > 0) throw new HttpError(409, "This bill has a return, refund or exchange recorded, so it can no longer be edited");
  if (!existing) throw new HttpError(404, "Bill not found");
  const isQuotation = existing.type === "QUOTATION";
  if (isQuotation && existing.quotationStatus === "CONVERTED") throw new HttpError(400, "This quotation was converted to a bill. Edit the bill instead.");
  let validDays = existing.quotationValidDays;
  if (isQuotation && body.quotationValidDays !== undefined && body.quotationValidDays !== "") {
    validDays = Number(body.quotationValidDays);
    if (!Number.isInteger(validDays) || validDays < 1 || validDays > MAX_VALID_DAYS) throw new HttpError(400, `Valid for must be a whole number of days, 1 to ${MAX_VALID_DAYS}`);
  }

  const [categories, subCategories, variants] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany(), prisma.variant.findMany()]);
  const shopSettings = await getShop();
  const items = await validStockIds(parseItems(body.items, categories, subCategories, { enabled: shopSettings.gstEnabled, slabs: shopSettings.gstSlabs }, variants), prisma);
  const costs = await costsFor(items, existing.items);
  items.forEach((it, i) => Object.assign(it, { costPrice: costs[i] }));
  const subtotal = round2(items.reduce((s, it) => s + it.total, 0));
  const discount = parseDiscount(body, subtotal);
  const total = round2(subtotal - discount.discountAmount);

  const payments = isQuotation ? [] : parseNewBillPayments(body, total, new Date(), true); // payments keep the time they were received
  const paySummary = isQuotation ? { amountPaid: 0, amountDue: 0, paymentStatus: "UNPAID" as const, primaryPaymentMode: null } : summarizePayments(total, payments);
  const dueDate = paySummary.amountDue > 0 ? parseDueDate(body.dueDate) : null;

  const custInput = await readBillCustomerInput(body, user);
  const rx = isQuotation ? null : parseBillPrescription(body.prescription);
  if (rx && !custInput.linkedCustomer && !custInput.typedName) throw new HttpError(400, "Enter the customer's name to save a prescription");

  let stockChanges: StockChange[] = [];
  const bill = await prisma.$transaction(async (tx) => {
    // A return being saved right now holds this lock: wait for it, then look again (otherwise this edit could overwrite the money and lines it just wrote)
    await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id} FOR UPDATE`;
    if ((await tx.billReturn.count({ where: { billId: id } })) > 0) throw new HttpError(409, "A return, refund or exchange was just recorded on this bill, so it can no longer be edited");
    const live = await tx.bill.findFirst({ where: { id }, include: { items: true } }); // read again under the lock, so the stock put back is what the bill holds right now
    if (!live) throw new HttpError(404, "Bill not found");
    const { customer, customerName, customerMobile } = await resolveBillCustomer(tx, custInput, user);

    // Stock: put the old items back, then take the new ones out
    if (!isQuotation) {
      await moveBillStock(tx, live.items, "restore");
      stockChanges = await moveBillStock(tx, items, "deduct");
    }

    await tx.billItem.deleteMany({ where: { billId: id } });
    await tx.bill.update({
      where: { id },
      data: {
        customerId: customer?.id ?? null,
        customerName,
        customerMobile,
        total,
        discountAmount: discount.discountAmount,
        discountPercent: discount.discountPercent,
        primaryPaymentMode: paySummary.primaryPaymentMode,
        amountPaid: paySummary.amountPaid,
        amountDue: paySummary.amountDue,
        ...paymentColumns(payments, paySummary.amountDue),
        paymentStatus: paySummary.paymentStatus,
        payments: payments as unknown as Prisma.InputJsonValue,
        dueDate,
        ...(isQuotation ? { quotationValidDays: validDays } : {}),
      },
    });

    await createBillItems(tx, id, items);

    // The prescription entered with this bill: update it, or create it if there wasn't one. (Remove one from the
    // Prescriptions page.)
    if (rx) {
      const link = { customerId: customer?.id ?? null, name: customerName!, mobile: customerMobile };
      const current = existing.prescriptions[0];
      if (current) await tx.prescription.update({ where: { id: current.id }, data: { ...rx, ...link } });
      else await tx.prescription.create({ data: { ...rx, ...link, date: toDateStr(existing.date), linkedBillId: id } });
    }
    return tx.bill.findUniqueOrThrow({ where: { id }, include: billInclude });
  });
  waitUntil(checkMultipleLowStockAlerts(stockChanges));
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)));
});

// Delete a bill (Super Admin / Manager): it goes to the Recycle Bin and can be restored for 30 days. Its items, payments and
// delivery requests stay attached (they come back with it); the stock it used is put back now and taken again if it is restored.
// A prescription that was entered with it stays (its bill link is simply hidden while the bill is deleted).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_bills");
  const id = parseId(params.id);
  const existing = await prisma.bill.findFirst({ where: { id }, include: { items: true } });
  if (!existing) throw new HttpError(404, "Bill not found");
  if ((await prisma.billReturn.count({ where: { billId: id } })) > 0) throw new HttpError(409, "This bill has a return, refund or exchange recorded, so it can't be deleted");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id} FOR UPDATE`;
    if ((await tx.billReturn.count({ where: { billId: id } })) > 0) throw new HttpError(409, "A return, refund or exchange was just recorded on this bill, so it can't be deleted");
    const live = await tx.bill.findFirst({ where: { id }, include: { items: true } }); // read again under the lock: a second click or tab may have deleted it already
    if (!live) throw new HttpError(404, "Bill not found");
    if (live.type !== "QUOTATION") await moveBillStock(tx, live.items, "restore"); // a quotation never took any stock
    await tx.bill.update({ where: { id }, data: { deletedAt: new Date() } });
  });
  return ok({ deleted: true, billNo: existing.billNo });
});
