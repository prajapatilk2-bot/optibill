import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { dayEndExclusive, dayStart, toDateStr } from "@/lib/dates";
import { HttpError, isDateStr } from "@/lib/http";
import { isPaymentStatus } from "@/lib/payments";
import { subStoreBrandingSelect } from "@/lib/branding";
import { customerDeletedSelect } from "@/lib/billCustomerMask";
import { scopeFilter, type SessionUser } from "@/lib/session";

/** Next number for today: bills YYYYMMDD-0001, 0002, ... ; quotations QT-YYYYMMDD-0001 ... (a counter per kind and day). */
export async function nextBillNo(tx: Prisma.TransactionClient, now = new Date(), kind: "BILL" | "QUOTATION" = "BILL"): Promise<string> {
  // Serialise creation: concurrent saves wait here (lock is released when the transaction ends),
  // so two documents can never be given the same number.
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(481516)) AS l`;
  const prefix = `${kind === "QUOTATION" ? "QT-" : ""}${toDateStr(now).replace(/-/g, "")}-`;
  const last = await tx.bill.findFirst({
    where: { billNo: { startsWith: prefix } },
    orderBy: { billNo: "desc" },
    select: { billNo: true },
  });
  const n = last ? parseInt(last.billNo.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(n).padStart(4, "0")}`;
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
  subStore: { select: subStoreBrandingSelect }, // branch branding (logo, GST…) for the bill / PDF
  deliveryRequests: { orderBy: { requestedAt: "desc" as const } },
  // Prescription(s) entered together with this bill
  prescriptions: {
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

  const where: Prisma.BillWhereInput = { ...scopeFilter(user) };
  if (!opts.ignoreType && type !== "ALL") where.type = type === "QUOTATION" ? "QUOTATION" : "BILL";
  const date = dateRangeFilter(sp.get("startDate") ?? sp.get("from"), sp.get("endDate") ?? sp.get("to"));
  if (date) where.date = date;
  // Any bill that received a payment in this mode (split payments count under each mode used)
  if (paymentMode && PAYMENT_MODE_LIST.includes(paymentMode)) where.payments = { array_contains: [{ mode: paymentMode }] };
  if (paymentStatus && !isPaymentStatus(paymentStatus)) throw new HttpError(400, "paymentStatus must be PAID, PARTIAL or DUE");
  if (isPaymentStatus(paymentStatus)) where.paymentStatus = paymentStatus;
  if (search) {
    where.OR = [
      { billNo: { contains: search, mode: "insensitive" } },
      { customerName: { contains: search, mode: "insensitive" } },
      { customerMobile: { contains: search, mode: "insensitive" } },
    ];
  }
  return where;
}
