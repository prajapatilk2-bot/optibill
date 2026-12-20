import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { dayEndExclusive, dayStart } from "@/lib/dates";
import { round2 } from "@/lib/http";
import { PAYMENT_MODE_LIST } from "@/lib/bills";

/**
 * Sales for an inclusive YYYY-MM-DD range:
 *  - total / count: what was billed
 *  - collected / due: money received vs still owed on those bills
 *  - byMode: money received per payment mode (a split bill counts under each mode used)
 */
export async function salesBetween(from: string, to: string) {
  const start = dayStart(from);
  const end = dayEndExclusive(to);

  const [agg, rows] = await Promise.all([
    prisma.bill.aggregate({
      where: { date: { gte: start, lt: end }, type: "BILL" }, // quotations are not sales
      _sum: { total: true, amountPaid: true, amountDue: true },
      _count: { _all: true },
    }),
    prisma.$queryRaw<{ mode: string; total: number; count: bigint }[]>(Prisma.sql`
      SELECT p->>'mode' AS mode,
             SUM((p->>'amount')::double precision) AS total,
             COUNT(DISTINCT b."id") AS count
      FROM "Bill" b, jsonb_array_elements(b."payments") AS p
      WHERE b."type" = 'BILL' AND b."deletedAt" IS NULL AND b."date" >= ${start} AND b."date" < ${end}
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

/**
 * Balance payments RECEIVED in an inclusive YYYY-MM-DD range on bills that were made BEFORE the range (a customer paying off an old bill):
 * each payment entry on a bill carries its own paidAt, so money counts on the day it came in, whatever day the bill is from. (Payments on a bill
 * made inside the range are already part of that bill's `collected`, so they are not counted twice.) Same rule as "dues collected" in the daily report.
 *  - total / count: money and number of payments; byMode: per payment mode
 */
export async function balanceCollectedBetween(from: string, to: string) {
  const start = dayStart(from);
  const end = dayEndExclusive(to);
  const rows = await prisma.$queryRaw<{ mode: string; total: number; count: bigint }[]>(Prisma.sql`
    SELECT p->>'mode' AS mode, SUM((p->>'amount')::double precision) AS total, COUNT(*) AS count
    FROM "Bill" b, jsonb_array_elements(b."payments") AS p
    WHERE b."type" = 'BILL' AND b."deletedAt" IS NULL AND b."date" < ${start}
      AND p->>'paidAt' IS NOT NULL AND (p->>'paidAt')::timestamptz >= ${start} AND (p->>'paidAt')::timestamptz < ${end}
    GROUP BY 1`);
  const byMode = PAYMENT_MODE_LIST.map((mode) => {
    const r = rows.find((x) => x.mode === mode);
    return { mode, total: round2(Number(r?.total ?? 0)), count: Number(r?.count ?? 0) };
  });
  return { total: round2(byMode.reduce((a, m) => a + m.total, 0)), count: byMode.reduce((a, m) => a + m.count, 0), byMode };
}

/**
 * Returns, refunds and exchanges that HAPPENED in an inclusive YYYY-MM-DD range (by the day they were recorded, not the day of the bill).
 *  - credit: value of goods that came back (or a money-only refund) = sales taken back;  newItems: value of goods given in exchange = sales added
 *  - refunded: money paid out, and byMode the same per payment mode (cash / UPI that left the till or the account)
 * Net sales of a period = salesBetween().total - credit + newItems. Extra money collected on an exchange is an ordinary payment on the bill, so the
 * payment figures already include it.
 */
export async function returnsBetween(from: string, to: string, onlyBillsInRange = false) {
  const range = { gte: dayStart(from), lt: dayEndExclusive(to) };
  const agg = await prisma.billReturn.aggregate({
    // onlyBillsInRange: every return on bills billed in the range, whenever it was made (to net "money received on these bills", which counts all their payments)
    where: onlyBillsInRange ? { bill: { date: range } } : { date: range },
    _sum: { creditAmount: true, newItemsAmount: true, refundAmount: true, refundCash: true, refundUpi: true, refundCard: true, refundOther: true },
    _count: { _all: true },
  });
  const s = agg._sum;
  return {
    count: agg._count._all,
    credit: round2(s.creditAmount ?? 0),
    newItems: round2(s.newItemsAmount ?? 0),
    refunded: round2(s.refundAmount ?? 0),
    byMode: { Cash: round2(s.refundCash ?? 0), UPI: round2(s.refundUpi ?? 0), Card: round2(s.refundCard ?? 0), Other: round2(s.refundOther ?? 0) } as Record<string, number>,
  };
}

/** Everything still owed across ALL partial + unpaid bills (not limited to a date range). */
export async function outstandingDues() {
  const agg = await prisma.bill.aggregate({
    where: { type: "BILL", paymentStatus: { in: ["PARTIAL", "UNPAID"] }, amountDue: { gt: 0 } },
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
