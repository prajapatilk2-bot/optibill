import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { dayEndExclusive, dayStart } from "@/lib/dates";
import { round2 } from "@/lib/http";
import { PAYMENT_MODE_LIST } from "@/lib/bills";

type Scope = { subStoreId?: number };

/**
 * Sales for an inclusive YYYY-MM-DD range:
 *  - total / count: what was billed
 *  - collected / due: money received vs still owed on those bills
 *  - byMode: money received per payment mode (a split bill counts under each mode used)
 */
export async function salesBetween(from: string, to: string, scope: Scope = {}) {
  const start = dayStart(from);
  const end = dayEndExclusive(to);
  const branch = scope.subStoreId !== undefined ? Prisma.sql`AND b."subStoreId" = ${scope.subStoreId}` : Prisma.empty;

  const [agg, rows] = await Promise.all([
    prisma.bill.aggregate({
      where: { date: { gte: start, lt: end }, type: "BILL", ...scope }, // quotations are not sales
      _sum: { total: true, amountPaid: true, amountDue: true },
      _count: { _all: true },
    }),
    prisma.$queryRaw<{ mode: string; total: number; count: bigint }[]>(Prisma.sql`
      SELECT p->>'mode' AS mode,
             SUM((p->>'amount')::double precision) AS total,
             COUNT(DISTINCT b."id") AS count
      FROM "Bill" b, jsonb_array_elements(b."payments") AS p
      WHERE b."type" = 'BILL' AND b."date" >= ${start} AND b."date" < ${end} ${branch}
      GROUP BY 1`),
  ]);

  const byMode = PAYMENT_MODE_LIST.map((mode) => {
    const r = rows.find((x) => x.mode === mode);
    return { mode, total: round2(Number(r?.total ?? 0)), count: Number(r?.count ?? 0) };
  });
  return {
    total: round2(agg._sum.total ?? 0),
    count: agg._count._all,
    collected: round2(agg._sum.amountPaid ?? 0),
    due: round2(agg._sum.amountDue ?? 0),
    byMode,
  };
}

/** Everything still owed across ALL partial + unpaid bills (not limited to a date range). */
export async function outstandingDues(scope: Scope = {}) {
  const agg = await prisma.bill.aggregate({
    where: { type: "BILL", paymentStatus: { in: ["PARTIAL", "UNPAID"] }, amountDue: { gt: 0 }, ...scope },
    _sum: { amountDue: true },
    _count: { _all: true },
  });
  return { amount: round2(agg._sum.amountDue ?? 0), bills: agg._count._all };
}

export async function expensesBetween(from: string, to: string) {
  const agg = await prisma.expense.aggregate({
    where: { date: { gte: from, lte: to } },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return { total: round2(agg._sum.amount ?? 0), count: agg._count._all };
}
