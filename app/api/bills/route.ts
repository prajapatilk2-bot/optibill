import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, str, round2, HttpError } from "@/lib/http";
import { buildBillWhere, nextBillNo } from "@/lib/bills";
import { parseDueDate, parseNewBillPayments, paymentColumns } from "@/lib/billPayments";
import { costsFor } from "@/lib/profit";
import { parseBillPrescription, parseDiscount, parseItems } from "@/lib/billInput";
import { readBillCustomerInput, resolveBillCustomer } from "@/lib/billCustomer";
import { moveBillStock } from "@/lib/billStock";
import { summarizePayments } from "@/lib/payments";
import { toDateStr } from "@/lib/dates";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";
import { newTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyNewBill } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const bills = await prisma.bill.findMany({
    where: buildBillWhere(req, user),
    include: { subStore: { select: { name: true } }, customer: customerDeletedSelect },
    orderBy: { date: "desc" },
    take: 500,
  });
  return ok(bills.map(maskDeletedCustomer));
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = await readJson(req);

  // ---- items, discount, total
  const [categories, subCategories] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany()]);
  const shopSettings = await getShop();
  const items = parseItems(body.items, categories, subCategories, { enabled: shopSettings.gstEnabled, slabs: shopSettings.gstSlabs });
  const costs = await costsFor(items); // what each item cost (from its stock line), for profit reports
  items.forEach((it, i) => Object.assign(it, { costPrice: costs[i] }));
  const subtotal = round2(items.reduce((s, it) => s + it.total, 0));
  const discount = parseDiscount(body, subtotal);
  const total = round2(subtotal - discount.discountAmount);

  // ---- payments (the advance is simply the first payment entry)
  const payments = parseNewBillPayments(body, total);
  const paySummary = summarizePayments(total, payments);
  const dueDate = paySummary.amountDue > 0 ? parseDueDate(body.dueDate) : null;

  // ---- customer: pick a saved one, or use what was typed (name + mobile => saved automatically)
  const custInput = await readBillCustomerInput(body, user);

  // ---- optional prescription typed on the bill form
  // …or an existing prescription of this customer, picked on the bill form ("Use This Prescription")
  let existingRxId: number | null = null;
  if (body.prescriptionId != null && body.prescriptionId !== "") {
    const found = await prisma.prescription.findFirst({ where: { id: Number(body.prescriptionId), ...scopeFilter(user) }, select: { id: true, customerId: true } });
    if (!found) throw new HttpError(400, "That prescription no longer exists");
    if (found.customerId && custInput.linkedCustomer && found.customerId !== custInput.linkedCustomer.id) throw new HttpError(400, "That prescription belongs to a different customer");
    existingRxId = found.id;
  }
  const rx = existingRxId ? null : parseBillPrescription(body.prescription);
  if (rx && !custInput.linkedCustomer && !custInput.typedName) throw new HttpError(400, "Enter the customer's name to save a prescription");

  // Bill numbers are per-day counters; retry if two bills are saved at the same instant
  // (the same retry covers two bills creating the same new customer at once).
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const { customer, customerCreated, customerName, customerMobile } = await resolveBillCustomer(tx, custInput, user);
        // Branch staff always tag their own branch; others inherit the branch of the linked customer (if any).
        const subStoreId = isScoped(user) ? user.subStoreId : customer?.subStoreId ?? null;

        const billNo = await nextBillNo(tx);
        const bill = await tx.bill.create({
          data: {
            billNo,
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
            subStoreId,
            trackingToken: newTrackingToken(),
            items: { create: items },
          },
        });

        // Prescription linked to this bill (and the customer, when there is one)
        let prescriptionId: number | null = existingRxId;
        if (existingRxId) await tx.prescription.update({ where: { id: existingRxId }, data: { linkedBillId: bill.id } });
        if (rx) {
          const p = await tx.prescription.create({
            data: {
              ...rx,
              customerId: customer?.id ?? null,
              name: customerName!,
              mobile: customerMobile,
              date: toDateStr(bill.date),
              subStoreId,
              linkedBillId: bill.id,
            },
          });
          prescriptionId = p.id;
        }

        // Stock: deduct what was sold from the tracked stock lines (never below 0)
        await moveBillStock(tx, items, "deduct");

        return { bill, customerCreated, prescriptionId };
      });
      // Auto-send WhatsApp (if switched on) AFTER the response, so a slow / offline WhatsApp server never delays billing.
      waitUntil(notifyNewBill(result.bill.id, appBaseUrl(req)));
      return ok({ ...result.bill, customerCreated: result.customerCreated, prescriptionId: result.prescriptionId }, 201);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  throw new HttpError(500, "Could not generate a bill number, please try again");
});
