import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, okCached, str, round2, HttpError } from "@/lib/http";
import { buildBillWhere, nextBillNo } from "@/lib/bills";
import { expireQuotations } from "@/lib/quotations";
import { DEFAULT_VALID_DAYS, MAX_VALID_DAYS } from "@/lib/quotationDates";
import { parseDueDate, parseNewBillPayments, paymentColumns } from "@/lib/billPayments";
import { costsFor, stripCost } from "@/lib/profit";
import { isSuperAdmin } from "@/lib/roles";
import { parseBillPrescription, parseDiscount, parseItems } from "@/lib/billInput";
import { readBillCustomerInput, resolveBillCustomer } from "@/lib/billCustomer";
import { prepareMembership, type MembershipRequest } from "@/lib/billMembership";
import { moveBillStock, validStockIds } from "@/lib/billStock";
import { createBillItems } from "@/lib/offerItems";
import { checkMultipleLowStockAlerts } from "@/lib/stockAlerts";
import { summarizePayments } from "@/lib/payments";
import { toDateStr } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { newTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyNewBill } from "@/lib/whatsappNotify";
import { knownDisconnected } from "@/lib/whatsappAlerts";
import { currentWhatsappState } from "@/lib/whatsappState";
import { readBody, billSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// Bill list: search, startDate / endDate, paymentStatus (PAID | PARTIAL | DUE), type (BILL | QUOTATION | ALL), page, limit.
// Returns { bills, total, page, totalPages, counts: { all, bills, quotations } } — the counts ignore `type` (they feed the tabs).
// Without `type` only real bills are listed, so older callers never see quotations by accident.
export const GET = handle(async (req: NextRequest) => {
  const user = await requirePermission("view_bills");
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(500, Math.max(1, Math.floor(Number(sp.get("limit"))) || 20));
  const wantedType = sp.get("type")?.toUpperCase();
  const withItems = sp.get("include") === "items";
  if (wantedType === "QUOTATION" || wantedType === "ALL") await expireQuotations(); // statuses are right before they are shown

  const where = buildBillWhere(req, user);
  const whereAnyType = buildBillWhere(req, user, { ignoreType: true });
  const [total, quotes, real] = await Promise.all([
    prisma.bill.count({ where }),
    sp.get("orderStatus")?.trim() ? Promise.resolve(0) : prisma.bill.count({ where: { ...whereAnyType, type: "QUOTATION" } }), // quotations have no order status
    prisma.bill.count({ where: { ...whereAnyType, type: "BILL" } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(totalPages, Math.max(1, Math.floor(Number(sp.get("page"))) || 1));
  const rows = await prisma.bill.findMany({
    where,
    include: { customer: customerDeletedSelect, ...(withItems ? { items: { orderBy: { id: "asc" } } } : {}) },
    orderBy: { date: "desc" },
    take: limit,
    skip: (page - 1) * limit,
  });
  // ?include=items adds each bill's lines (used by the CSV exports); cost prices stay Super Admin only
  const showCost = isSuperAdmin(user.role);
  // bills whose number is shared by several customers (family / friends) get a "Same number" flag
  const mobiles = [...new Set(rows.map((r) => r.customerMobile).filter((m): m is string => !!m))];
  const sharedRows = mobiles.length > 0 ? await prisma.customer.groupBy({ by: ["mobile"], where: { deletedAt: null, mobile: { in: mobiles } }, _count: { _all: true } }) : [];
  const sharedNumbers = new Set(sharedRows.filter((s) => s._count._all > 1).map((s) => s.mobile));
  return okCached({ bills: rows.map((r) => ({ ...stripCost(maskDeletedCustomer(r) as typeof r & { items?: { costPrice?: number }[] }, showCost), sameNumber: !!r.customerMobile && sharedNumbers.has(r.customerMobile) })), total, page, totalPages, counts: { all: quotes + real, bills: real, quotations: quotes } });
});

export const POST = handle(async (req: Request) => {
  const user = await requirePermission("create_bills");
  const body = await readBody(req, billSchema);
  // A quotation (estimate): same document, but no payments, no stock change, its own numbering and a validity period.
  const isQuotation = body.type === "QUOTATION";
  const isWalkin = !isQuotation && body.isWalkin === true; // walk-in / items ready now: no automatic WhatsApp for this bill
  let validDays: number | null = null;
  if (isQuotation) {
    validDays = body.quotationValidDays === undefined || body.quotationValidDays === "" ? DEFAULT_VALID_DAYS : Number(body.quotationValidDays);
    if (!Number.isInteger(validDays) || validDays < 1 || validDays > MAX_VALID_DAYS) throw new HttpError(400, `Valid for must be a whole number of days, 1 to ${MAX_VALID_DAYS}`);
  }

  // ---- items, discount, total
  const [categories, subCategories, variants] = await Promise.all([prisma.category.findMany(), prisma.subCategory.findMany(), prisma.variant.findMany()]);
  const shopSettings = await getShop();
  const items = await validStockIds(parseItems(body.items, categories, subCategories, { enabled: shopSettings.gstEnabled, slabs: shopSettings.gstSlabs }, variants), prisma); // a picked product that no longer exists is dropped
  const costs = await costsFor(items); // what each item cost (from its stock line), for profit reports
  items.forEach((it, i) => Object.assign(it, { costPrice: costs[i] }));

  // ---- customer: pick a saved one, or use what was typed (name + mobile => saved automatically)
  const custInput = await readBillCustomerInput(body, user);

  // ---- membership: sold with this bill and / or its benefits used (after the customer's WhatsApp OTP). Decided entirely here on the server.
  const membership = body.membership
    ? await prepareMembership(body.membership as MembershipRequest, { isQuotation, mobile: custInput.linkedCustomer?.mobile ?? custInput.typedMobile, items })
    : null;
  const billItems = membership?.feeItem ? [...items, membership.feeItem as unknown as (typeof items)[number]] : items; // the fee line is never discounted
  const itemsSubtotal = round2(items.reduce((s, it) => s + it.total, 0)); // the bill discount is worked out on the items only: the membership fee is never discounted
  const subtotal = round2(billItems.reduce((s, it) => s + it.total, 0));
  const discount = parseDiscount(body, itemsSubtotal);
  const total = round2(subtotal - discount.discountAmount);

  // ---- payments (the advance is simply the first payment entry)
  const payments = isQuotation ? [] : parseNewBillPayments(body, total);
  const paySummary = isQuotation ? { amountPaid: 0, amountDue: 0, paymentStatus: "UNPAID" as const, primaryPaymentMode: null } : summarizePayments(total, payments); // a quotation owes nothing
  const dueDate = paySummary.amountDue > 0 ? parseDueDate(body.dueDate) : null;

  // ---- optional prescription typed on the bill form
  // …or an existing prescription of this customer, picked on the bill form ("Use This Prescription")
  let existingRxId: number | null = null;
  if (!isQuotation && body.prescriptionId != null && body.prescriptionId !== "") {
    const found = await prisma.prescription.findFirst({ where: { id: Number(body.prescriptionId) }, select: { id: true, customerId: true } });
    if (!found) throw new HttpError(400, "That prescription no longer exists");
    if (found.customerId && custInput.linkedCustomer && found.customerId !== custInput.linkedCustomer.id) throw new HttpError(400, "That prescription belongs to a different customer");
    existingRxId = found.id;
  }
  const rx = existingRxId || isQuotation ? null : parseBillPrescription(body.prescription);
  if (rx && !custInput.linkedCustomer && !custInput.typedName) throw new HttpError(400, "Enter the customer's name to save a prescription");

  // Bill numbers are per-day counters; retry if two bills are saved at the same instant
  // (the same retry covers two bills creating the same new customer at once).
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const { customer, customerCreated, customerName, customerMobile } = await resolveBillCustomer(tx, custInput, user);
        await membership?.consumeOtp(tx); // the customer's OTP is used up by THIS bill only (rolled back with it if anything fails)

        const billNo = await nextBillNo(tx, new Date(), isQuotation ? "QUOTATION" : "BILL");
        const bill = await tx.bill.create({
          data: {
            billNo,
            ...(isQuotation ? { type: "QUOTATION", quotationValidDays: validDays, quotationStatus: "OPEN" } : {}),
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
            trackingToken: newTrackingToken(),
            ...(isWalkin ? { isWalkin: true, orderStatus: "DELIVERED" } : {}),
            createdById: user.id,
          },
        });

        await createBillItems(tx, bill.id, billItems); // in order, offer items linked to their main line
        await membership?.record(tx, bill, customer, customerName, customerMobile ?? custInput.typedMobile ?? "", user);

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
              linkedBillId: bill.id,
            },
          });
          prescriptionId = p.id;
        }

        // Stock: deduct what was sold from the tracked stock lines (never below 0)
        const stockChanges = isQuotation ? [] : await moveBillStock(tx, billItems, "deduct");

        return { bill, customerCreated, prescriptionId, stockChanges };
      });
      // Auto-send WhatsApp (if switched on) AFTER the response, so a slow / offline WhatsApp server never delays billing.
      // (notifyNewBill itself also skips walk-in bills; checking here keeps the intent visible)
      if (!isQuotation && !isWalkin) waitUntil(notifyNewBill(result.bill.id, appBaseUrl(req)));
      waitUntil(checkMultipleLowStockAlerts(result.stockChanges)); // WhatsApp the owner if a line reached its alert level
      // What is happening with the customer's WhatsApp message, for the form's toast (the bill is saved regardless)
      const whatsapp = await whatsappOutcome(result.bill, isQuotation, isWalkin);
      return ok({ ...result.bill, customerCreated: result.customerCreated, prescriptionId: result.prescriptionId, whatsapp }, 201);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  throw new HttpError(500, "Could not generate a bill number, please try again");
});

/**
 * "sent" = WhatsApp is connected and this bill's message is going out (sent in the background right after this reply),
 * "disconnected" = it would have been sent but WhatsApp is down, "none" = no message for this bill (auto-send off, no mobile,
 * walk-in, quotation) or WhatsApp isn't set up / can't be checked quickly. Never slows or breaks saving: the check is cached
 * (60 s) and given 1.5 s at most.
 */
async function whatsappOutcome(bill: { customerMobile: string | null }, isQuotation: boolean, isWalkin: boolean): Promise<"sent" | "disconnected" | "none"> {
  if (isQuotation || isWalkin || !bill.customerMobile) return "none";
  try {
    const s = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { whatsappAutoSend: true } });
    if (!s?.whatsappAutoSend) return "none";
    const state = await Promise.race([currentWhatsappState(), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
    if (state?.status === "connected") return "sent";
    if (state?.status === "disconnected") return "disconnected";
    if (state?.status === "not_configured") return "none";
    return (await knownDisconnected()) ? "disconnected" : "none"; // could not check in time: use what the last check found
  } catch {
    return "none";
  }
}
