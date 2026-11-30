import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { monthEndStr, monthStartStr, toDateStr } from "@/lib/dates";
import { expensesBetween, salesBetween } from "@/lib/stats";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const today = toDateStr();
  const [todaySales, monthSales, monthExpenses, recentBills] = await Promise.all([
    salesBetween(today, today),
    salesBetween(monthStartStr(), monthEndStr()),
    expensesBetween(monthStartStr(), monthEndStr()),
    prisma.bill.findMany({ orderBy: { date: "desc" }, take: 10 }),
  ]);
  return ok({
    today: { sales: todaySales.total, bills: todaySales.count },
    month: { sales: monthSales.total, bills: monthSales.count, expenses: monthExpenses.total },
    paymentBreakdown: todaySales.byMode,
    recentBills,
  });
});
