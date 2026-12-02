import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart, toDateStr } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { DELETED_CUSTOMER } from "@/lib/billCustomerMask";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

/**
 * Outstanding dues: every bill that still has a balance. Query: startDate, endDate (by bill date, YYYY-MM-DD), minAmount,
 * search (customer name / mobile / bill no). Oldest first (most days overdue). daysOverdue = days since the bill was made.
 */
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("view_outstanding");
  const sp = req.nextUrl.searchParams;
  const start = sp.get("startDate");
  const end = sp.get("endDate");
  if ((start && !isDateStr(start)) || (end && !isDateStr(end))) throw new HttpError(400, "Invalid date");
  if (start && end && start > end) throw new HttpError(400, "'From' date must be before 'To' date");
  const min = sp.get("minAmount") ? Number(sp.get("minAmount")) : 0;
  if (!Number.isFinite(min) || min < 0) throw new HttpError(400, "Invalid minimum amount");
  const search = sp.get("search")?.trim();

  const where: Prisma.BillWhereInput = { type: "BILL", amountDue: min > 0 ? { gte: min } : { gt: 0 } };
  if (start || end) where.date = { ...(start ? { gte: dayStart(start) } : {}), ...(end ? { lt: dayEndExclusive(end) } : {}) };
  if (search) {
    where.OR = [
      { customerName: { contains: search, mode: "insensitive" } },
      { customerMobile: { contains: search, mode: "insensitive" } },
      { billNo: { contains: search, mode: "insensitive" } },
    ];
  }
  const bills = await prisma.bill.findMany({
    where,
    take: 2000,
    select: {
      id: true, billNo: true, date: true, dueDate: true, customerId: true, customerName: true, customerMobile: true,
      total: true, amountPaid: true, amountDue: true, customer: { select: { deletedAt: true } },
    },
  });

  const todayStart = dayStart(toDateStr()).getTime();
  const rows = bills
    .map((b) => {
      const deleted = !!b.customer?.deletedAt;
      return {
        id: b.id,
        billNo: b.billNo,
        date: b.date,
        dueDate: b.dueDate,
        customerId: deleted ? null : b.customerId,
        customerName: deleted ? DELETED_CUSTOMER : b.customerName,
        customerPhone: deleted ? null : b.customerMobile,
        totalAmount: round2(b.total),
        paidAmount: round2(b.amountPaid),
        dueAmount: round2(b.amountDue),
        daysOverdue: Math.max(0, Math.floor((todayStart - dayStart(toDateStr(b.date)).getTime()) / DAY_MS)),
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.dueAmount - a.dueAmount);

  return ok({ bills: rows, count: rows.length, totalOutstanding: round2(rows.reduce((s, r) => s + r.dueAmount, 0)) });
});
