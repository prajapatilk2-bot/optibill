import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, readJson, round2, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";
import { isOrderStatus } from "@/lib/orderStatus";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { getShop } from "@/lib/shop";
import { parseBillPrescription, parseDiscount, parseItems } from "@/lib/billInput";
import { readBillCustomerInput, resolveBillCustomer } from "@/lib/billCustomer";
import { moveBillStock } from "@/lib/billStock";
import { parseDueDate, parseNewBillPayments, paymentColumns } from "@/lib/billPayments";
import { costsFor, stripCost } from "@/lib/profit";
import { isSuperAdmin } from "@/lib/roles";
import { summarizePayments } from "@/lib/payments";
import { toDateStr } from "@/lib/dates";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyStatusChange } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const bill = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, include: billInclude });
  if (!bill) throw new HttpError(404, "Bill not found");
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)));
});

// Update the order status (all roles may do this).
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const { orderStatus } = await readJson(req);
  if (!isOrderStatus(orderStatus)) throw new HttpError(400, "Invalid order status");
  const existing = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, select: { id: true, orderStatus: true } });
  if (!existing) throw new HttpError(404, "Bill not found");
  const bill = await prisma.bill.update({
    where: { id },
    data: existing.orderStatus === orderStatus ? {} : { orderStatus, statusUpdatedAt: new Date() },
    include: billInclude,
  });
  if (existing.orderStatus !== orderStatus) waitUntil(notifyStatusChange(id, appBaseUrl(req)));
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)));
});

// Edit a bill (Super Admin / Manager): its items, customer, payments, discount and prescription are replaced by what the
// form sends, and every total is recalculated. Bill number, date and tracking link stay the same.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const body = await readJson(req);
  const existing = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, include: { items: true, prescriptions: { orderBy: { id: "asc" }, take: 1 } } });
  if (!existing) throw new HttpError(404, "Bill not found");

  const [categories, subCategories] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany()]);
  const shopSettings = await getShop();
  const items = parseItems(body.items, categories, subCategories, { enabled: shopSettings.gstEnabled, slabs: shopSettings.gstSlabs });
  const costs = await costsFor(items, existing.items);
  items.forEach((it, i) => Object.assign(it, { costPrice: costs[i] }));
  const subtotal = round2(items.reduce((s, it) => s + it.total, 0));
  const discount = parseDiscount(body, subtotal);
  const total = round2(subtotal - discount.discountAmount);

  const payments = parseNewBillPayments(body, total, new Date(), true); // payments keep the time they were received
  const paySummary = summarizePayments(total, payments);
  const dueDate = paySummary.amountDue > 0 ? parseDueDate(body.dueDate) : null;

  const custInput = await readBillCustomerInput(body, user);
  const rx = parseBillPrescription(body.prescription);
  if (rx && !custInput.linkedCustomer && !custInput.typedName) throw new HttpError(400, "Enter the customer's name to save a prescription");

  const bill = await prisma.$transaction(async (tx) => {
    const { customer, customerName, customerMobile } = await resolveBillCustomer(tx, custInput, user);

    // Stock: put the old items back, then take the new ones out
    await moveBillStock(tx, existing.items, "restore");
    await moveBillStock(tx, items, "deduct");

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
        items: { create: items },
      },
    });

    // The prescription entered with this bill: update it, or create it if there wasn't one. (Remove one from the
    // Prescriptions page.)
    if (rx) {
      const link = { customerId: customer?.id ?? null, name: customerName!, mobile: customerMobile };
      const current = existing.prescriptions[0];
      if (current) await tx.prescription.update({ where: { id: current.id }, data: { ...rx, ...link } });
      else await tx.prescription.create({ data: { ...rx, ...link, date: toDateStr(existing.date), subStoreId: existing.subStoreId, linkedBillId: id } });
    }
    return tx.bill.findUniqueOrThrow({ where: { id }, include: billInclude });
  });
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)));
});

// Delete a bill for good (Super Admin / Manager). Its items go with it, the stock it used is put back, and a
// prescription that was entered with it stays (just no longer linked to a bill).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const existing = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, include: { items: true } });
  if (!existing) throw new HttpError(404, "Bill not found");
  await prisma.$transaction(async (tx) => {
    await moveBillStock(tx, existing.items, "restore");
    await tx.bill.delete({ where: { id } }); // BillItems and delivery requests are removed with it
  });
  return ok({ deleted: true, billNo: existing.billNo });
});
