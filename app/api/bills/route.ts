import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, str, round2, HttpError } from "@/lib/http";
import { buildBillWhere, nextBillNo } from "@/lib/bills";
import { parseDueDate, parseNewBillPayments } from "@/lib/billPayments";
import { parseBillPrescription, parseDiscount, parseGender, parseItems } from "@/lib/billInput";
import { summarizePayments } from "@/lib/payments";
import { normalizeMobile, validMobile } from "@/lib/customers";
import { toDateStr } from "@/lib/dates";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";
import { newTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyNewBill } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const bills = await prisma.bill.findMany({
    where: buildBillWhere(req, user),
    include: { subStore: { select: { name: true } } },
    orderBy: { date: "desc" },
    take: 500,
  });
  return ok(bills);
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = await readJson(req);

  // ---- items, discount, total
  const [categories, subCategories] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany()]);
  const shopSettings = await getShop();
  const items = parseItems(body.items, categories, subCategories, { enabled: shopSettings.gstEnabled, slabs: shopSettings.gstSlabs });
  const subtotal = round2(items.reduce((s, it) => s + it.total, 0));
  const discount = parseDiscount(body, subtotal);
  const total = round2(subtotal - discount.discountAmount);

  // ---- payments (the advance is simply the first payment entry)
  const payments = parseNewBillPayments(body, total);
  const paySummary = summarizePayments(total, payments);
  const dueDate = paySummary.amountDue > 0 ? parseDueDate(body.dueDate) : null;

  // ---- customer: pick a saved one, or use what was typed (name + mobile => saved automatically)
  let linkedCustomer: { id: number; name: string; mobile: string; subStoreId: number | null } | null = null;
  if (body.customerId != null && body.customerId !== "") {
    const c = await prisma.customer.findFirst({ where: { id: Number(body.customerId), ...scopeFilter(user) } });
    if (!c) throw new HttpError(400, "Selected customer no longer exists");
    linkedCustomer = c;
  }
  const typedName = str(body.customerName);
  const typedMobile = str(body.customerMobile) ? normalizeMobile(str(body.customerMobile)!) : null;
  const autoSave = !linkedCustomer && !!typedName && !!typedMobile;
  if (autoSave && !validMobile(typedMobile!)) throw new HttpError(400, "Enter a valid mobile number (or leave it empty)");
  const gender = parseGender(body.customerGender);

  // ---- optional prescription typed on the bill form
  const rx = parseBillPrescription(body.prescription);
  if (rx && !linkedCustomer && !typedName) throw new HttpError(400, "Enter the customer's name to save a prescription");

  // Bill numbers are per-day counters; retry if two bills are saved at the same instant
  // (the same retry covers two bills creating the same new customer at once).
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        let customer = linkedCustomer;
        let customerCreated = false;

        if (autoSave) {
          const existing = await tx.customer.findUnique({ where: { mobile: typedMobile! } });
          if (existing) {
            // Branch staff can't see (or link to) another branch's customer: the bill just keeps the typed details.
            if (!isScoped(user) || existing.subStoreId === user.subStoreId) customer = existing;
          } else {
            customer = await tx.customer.create({
              data: { name: typedName!, mobile: typedMobile!, gender, subStoreId: isScoped(user) ? user.subStoreId : null },
            });
            customerCreated = true;
          }
        }

        const customerName = customer?.name ?? typedName;
        const customerMobile = customer?.mobile ?? typedMobile;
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
            paymentStatus: paySummary.paymentStatus,
            payments: payments as unknown as Prisma.InputJsonValue,
            dueDate,
            subStoreId,
            trackingToken: newTrackingToken(),
            items: { create: items },
          },
        });

        // Prescription linked to this bill (and the customer, when there is one)
        let prescriptionId: number | null = null;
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

        // Stock: deduct what was sold from the tracked stock line (never below 0). A sub-category's own line wins;
        // otherwise the category's line. Items whose category / sub-category isn't tracked are left alone.
        const catIds = [...new Set(items.map((it) => it.categoryId).filter((v): v is number => v != null))];
        if (catIds.length > 0) {
          const lines = await tx.stockItem.findMany({ where: { categoryId: { in: catIds } } });
          const sold = new Map<number, number>();
          for (const it of items) {
            if (it.categoryId == null) continue;
            const line =
              (it.subCategoryId != null ? lines.find((l) => l.subCategoryId === it.subCategoryId) : undefined) ??
              lines.find((l) => l.categoryId === it.categoryId && l.subCategoryId === null);
            if (line) sold.set(line.id, (sold.get(line.id) ?? 0) + it.quantity);
          }
          for (const [id, qty] of sold) {
            await tx.$executeRaw`UPDATE "StockItem" SET "currentStock" = GREATEST(0, "currentStock" - ${qty}) WHERE "id" = ${id}`;
          }
        }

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
