import { Prisma } from "@prisma/client";
import { dayEndExclusive, dayStart, toDateStr } from "@/lib/dates";
import { HttpError, isDateStr } from "@/lib/http";

/** Next bill number for today: YYYYMMDD-0001, 0002, ... (per-day counter). */
export async function nextBillNo(tx: Prisma.TransactionClient, now = new Date()): Promise<string> {
  // Serialise bill creation: concurrent saves wait here (lock is released when the transaction ends),
  // so two bills can never be given the same number.
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(481516)) AS l`;
  const prefix = toDateStr(now).replace(/-/g, "");
  const last = await tx.bill.findFirst({
    where: { billNo: { startsWith: `${prefix}-` } },
    orderBy: { billNo: "desc" },
    select: { billNo: true },
  });
  const n = last ? parseInt(last.billNo.split("-")[1], 10) + 1 : 1;
  return `${prefix}-${String(n).padStart(4, "0")}`;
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
  items: { orderBy: { id: "asc" as const } },
  subStore: { select: { name: true } },
  deliveryRequests: { orderBy: { requestedAt: "desc" as const } },
};
