import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { dayEndExclusive, dayStart, toDateStr } from "@/lib/dates";
import { HttpError, isDateStr } from "@/lib/http";
import { isPaymentStatus } from "@/lib/payments";
import { isOrderStatus } from "@/lib/orderStatus";
import { customerDeletedSelect } from "@/lib/billCustomerMask";
import { includeDeleted } from "@/lib/softDelete";
import type { SessionUser } from "@/lib/session";

/**
 * Next number. Bills are numbered per YEAR: 2026-0001, 2026-0002 ... (the counter lives in Settings: billYear / billCounter, and starts again at 1
 * on the first bill of a new year). Quotations keep QT-YYYYMMDD-0001 (a counter per day). Old bills keep their old numbers.
 */
export async function nextBillNo(tx: Prisma.TransactionClient, now = new Date(), kind: "BILL" | "QUOTATION" = "BILL"): Promise<string> {
  // Serialise creation: concurrent saves wait here (lock is released when the transaction ends),
  // so two documents can never be given the same number.
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(481516)) AS l`;
  if (kind === "QUOTATION") {
    const prefix = `QT-${toDateStr(now).replace(/-/g, "")}-`;
    const last = await tx.bill.findFirst({
      where: includeDeleted({ billNo: { startsWith: prefix } }), // a document in the Recycle Bin keeps its number: never hand it out again
      orderBy: { billNo: "desc" },
      select: { billNo: true },
    });
    return `${prefix}${String((last ? parseInt(last.billNo.slice(prefix.length), 10) : 0) + 1).padStart(4, "0")}`;
  }
  const year = Number(toDateStr(now).slice(0, 4));
  const settings = await tx.shopSettings.findUnique({ where: { id: 1 }, select: { billYear: true, billCounter: true } });
  let counter = settings && settings.billYear === year ? settings.billCounter + 1 : 1;
  // never hand out a number that exists (even one in the Recycle Bin), e.g. after a restored backup
  while (await tx.bill.findFirst({ where: includeDeleted({ billNo: `${year}-${String(counter).padStart(4, "0")}` }), select: { id: true } })) counter++;
  if (settings) await tx.shopSettings.update({ where: { id: 1 }, data: { billYear: year, billCounter: counter } });
  else await tx.shopSettings.create({ data: { id: 1, billYear: year, billCounter: counter } });
  return `${year}-${String(counter).padStart(4, "0")}`;
}

/** Prisma `date` filter from optional from/to (YYYY-MM-DD, inclusive). */
export function dateRangeFilter(from: string | null, to: string | null): Prisma.DateTimeFilter | undefined {
  if (from && !isDateStr(from)) throw new HttpError(400, "Invalid from date");
  if (to && !isDateStr(to)) throw new HttpError(400, "Invalid to date");
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: dayStart(from) } : {}),
    ...(to ? { lt: dayEndExclusive(to) } : {}),
  };
}

export const PAYMENT_MODE_LIST = ["Cash", "UPI", "Card", "Other"];

/** What the bill detail endpoints return alongside the bill itself. */
export const billInclude = {
  customer: customerDeletedSelect, // to show "Deleted Customer" for a deleted customer
  items: { orderBy: { id: "asc" as const } },
  // Prescription(s) entered together with this bill
  prescriptions: {
    where: { deletedAt: null },
    select: {
      id: true, date: true, odSph: true, odCyl: true, odAxis: true, osSph: true, osCyl: true, osAxis: true, add: true, pd: true, remarks: true,
      odAdd: true, osAdd: true, odVision: true, osVision: true, pdFar: true, pdNear: true, lensType: true, lensCoating: true, frameSize: true, doctorName: true,
    },
    orderBy: { id: "asc" as const },
  },
};

/**
 * The `where` clause for the bill list (and its stat cards) from the query string:
 * search (customer name / mobile / bill no), startDate / endDate (or from / to), paymentMode, paymentStatus
 * (PAID | PARTIAL | DUE, or UNPAID), type (BILL | QUOTATION | ALL; bills only when it is missing).
 * `ignoreType` leaves the type out (used for the tab counts).
 */
export function buildBillWhere(req: NextRequest, user: SessionUser, opts: { ignoreType?: boolean } = {}): Prisma.BillWhereInput {
  const sp = req.nextUrl.searchParams;
  const search = sp.get("search")?.trim();
  const paymentMode = sp.get("paymentMode")?.trim();
  const rawStatus = sp.get("paymentStatus")?.trim().toUpperCase();
  const paymentStatus = rawStatus === "DUE" ? "UNPAID" : rawStatus; // "DUE" = nothing paid yet
  const type = sp.get("type")?.trim().toUpperCase();
  const orderStatus = sp.get("orderStatus")?.trim().toUpperCase();

  const where: Prisma.BillWhereInput = {};
  if (!opts.ignoreType && type !== "ALL") where.type = type === "QUOTATION" ? "QUOTATION" : "BILL";
  const date = dateRangeFilter(sp.get("startDate") ?? sp.get("from"), sp.get("endDate") ?? sp.get("to"));
  if (date) where.date = date;
  // Any bill that received a payment in this mode (split payments count under each mode used)
  if (paymentMode && PAYMENT_MODE_LIST.includes(paymentMode)) where.payments = { array_contains: [{ mode: paymentMode }] };
  if (paymentStatus && !isPaymentStatus(paymentStatus)) throw new HttpError(400, "paymentStatus must be PAID, PARTIAL or DUE");
  if (isPaymentStatus(paymentStatus)) where.paymentStatus = paymentStatus;
  if (orderStatus) {
    if (!isOrderStatus(orderStatus)) throw new HttpError(400, "orderStatus is not a valid order status");
    where.orderStatus = orderStatus;
    where.type = "BILL"; // a quotation is not an order: it never has a real order status
  }
  if (search) {
    where.OR = [
      { billNo: { contains: search, mode: "insensitive" } },
      { customerName: { contains: search, mode: "insensitive" } },
      { customerMobile: { contains: search, mode: "insensitive" } },
    ];
  }
  return where;
}
