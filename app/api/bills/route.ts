import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, str, round2, HttpError } from "@/lib/http";
import { dateRangeFilter, nextBillNo, PAYMENT_MODE_LIST } from "@/lib/bills";
import { parseDueDate, parseNewBillPayments } from "@/lib/billPayments";
import { isPaymentStatus, summarizePayments } from "@/lib/payments";
import { normalizeMobile } from "@/lib/customers";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";
import { newTrackingToken } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const sp = req.nextUrl.searchParams;
  const search = sp.get("search")?.trim();
  const paymentMode = sp.get("paymentMode")?.trim();
  const paymentStatus = sp.get("paymentStatus")?.trim();

  const where: Prisma.BillWhereInput = { ...scopeFilter(user) };
  const date = dateRangeFilter(sp.get("from"), sp.get("to"));
  if (date) where.date = date;
  // Any bill that received a payment in this mode (split payments count under each mode used)
  if (paymentMode && PAYMENT_MODE_LIST.includes(paymentMode)) where.payments = { array_contains: [{ mode: paymentMode }] };
  if (isPaymentStatus(paymentStatus)) where.paymentStatus = paymentStatus;
  if (search) {
    where.OR = [
      { billNo: { contains: search, mode: "insensitive" } },
      { customerName: { contains: search, mode: "insensitive" } },
      { customerMobile: { contains: search, mode: "insensitive" } },
    ];
  }

  const bills = await prisma.bill.findMany({
    where,
    include: { subStore: { select: { name: true } } },
    orderBy: { date: "desc" },
    take: 500,
  });
  return ok(bills);
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = await readJson(req);

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) throw new HttpError(400, "Add at least one item");
  if (rawItems.length > 100) throw new HttpError(400, "Too many items");

  // Category names are snapshotted onto each line.
  const categories = await prisma.category.findMany();
  const catName = new Map(categories.map((c) => [c.id, c.name]));

  const items = rawItems.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const price = Number(r.price);
    const quantity = Number(r.quantity);
    const categoryId = r.categoryId == null || r.categoryId === "" ? null : Number(r.categoryId);
    const description = str(r.description) ?? "";
    const categoryName = categoryId != null ? catName.get(categoryId) ?? null : null;
    const row = i + 1;
    if (!Number.isFinite(price) || price < 0) throw new HttpError(400, `Item ${row}: enter a valid price`);
    if (!Number.isInteger(quantity) || quantity < 1) throw new HttpError(400, `Item ${row}: quantity must be 1 or more`);
    if (!description && !categoryName) throw new HttpError(400, `Item ${row}: choose a category or enter a description`);
    return {
      categoryId: categoryName ? categoryId : null,
      categoryName,
      description,
      price: round2(price),
      quantity,
      total: round2(price * quantity),
    };
  });
  const total = round2(items.reduce((s, it) => s + it.total, 0));

  // Payments: zero or more entries (cash + UPI …). Anything not paid is "due".
  const payments = parseNewBillPayments(body, total);
  const paySummary = summarizePayments(total, payments);
  const dueDate = paySummary.amountDue > 0 ? parseDueDate(body.dueDate) : null;

  // Customer: linked saved customer, or manually typed name / mobile.
  let customerId: number | null = null;
  let customerName = str(body.customerName);
  let customerMobile = str(body.customerMobile);
  let customerSubStoreId: number | null = null;
  if (customerMobile) customerMobile = normalizeMobile(customerMobile);
  if (body.customerId != null && body.customerId !== "") {
    const c = await prisma.customer.findFirst({ where: { id: Number(body.customerId), ...scopeFilter(user) } });
    if (!c) throw new HttpError(400, "Selected customer no longer exists");
    customerId = c.id;
    customerSubStoreId = c.subStoreId;
    customerName = c.name;
    customerMobile = c.mobile;
  }

  // Branch staff always tag their own branch; others inherit the branch of the linked customer (if any).
  const subStoreId = isScoped(user) ? user.subStoreId : customerSubStoreId;

  // Bill numbers are per-day counters; retry if two bills are saved at the same instant.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const bill = await prisma.$transaction(async (tx) => {
        const billNo = await nextBillNo(tx);
        return tx.bill.create({
          data: {
            billNo,
            customerId,
            customerName,
            customerMobile,
            total,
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
      });
      return ok(bill, 201);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  throw new HttpError(500, "Could not generate a bill number, please try again");
});
