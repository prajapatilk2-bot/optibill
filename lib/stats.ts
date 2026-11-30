import { prisma } from "@/lib/db";
import { dayEndExclusive, dayStart } from "@/lib/dates";
import { round2 } from "@/lib/http";
import { PAYMENT_MODE_LIST } from "@/lib/bills";

/** Sales total + count + per-payment-mode breakdown for an inclusive YYYY-MM-DD range. */
export async function salesBetween(from: string, to: string, scope: { subStoreId?: number } = {}) {
  const range = { gte: dayStart(from), lt: dayEndExclusive(to) };
  const groups = await prisma.bill.groupBy({
    by: ["paymentMode"],
    where: { date: range, ...scope },
    _sum: { total: true },
    _count: { _all: true },
  });
  const byMode = PAYMENT_MODE_LIST.map((mode) => {
    const g = groups.find((x) => x.paymentMode === mode);
    return { mode, total: round2(g?._sum.total ?? 0), count: g?._count._all ?? 0 };
  });
  return {
    total: round2(byMode.reduce((s, m) => s + m.total, 0)),
    count: byMode.reduce((s, m) => s + m.count, 0),
    byMode,
  };
}

export async function expensesBetween(from: string, to: string) {
  const agg = await prisma.expense.aggregate({
    where: { date: { gte: from, lte: to } },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return { total: round2(agg._sum.amount ?? 0), count: agg._count._all };
}
