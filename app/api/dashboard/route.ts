import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { monthEndStr, monthStartStr, toDateStr } from "@/lib/dates";
import { expensesBetween, outstandingDues, salesBetween } from "@/lib/stats";
import { requireUser, scopeFilter } from "@/lib/session";
import { canSeeFinance } from "@/lib/roles";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const user = await requireUser();
  const scope = scopeFilter(user); // branch staff only see their own branch's numbers
  const today = toDateStr();
  const [todaySales, monthSales, monthExpenses, recentBills, outstanding, stockCategories] = await Promise.all([
    salesBetween(today, today, scope),
    salesBetween(monthStartStr(), monthEndStr(), scope),
    // Expenses are only visible to Super Admin / Manager
    canSeeFinance(user.role) ? expensesBetween(monthStartStr(), monthEndStr()) : Promise.resolve(null),
    prisma.bill.findMany({ where: scope, orderBy: { date: "desc" }, take: 10 }),
    outstandingDues(scope),
    prisma.category.findMany({ where: { stockEnabled: true }, select: { id: true, name: true, currentStock: true, lowStockAlert: true } }),
  ]);
  // Categories at or below their alert level (stock is shared, not per branch)
  const lowStock = stockCategories.filter((c) => c.currentStock <= c.lowStockAlert).sort((a, b) => a.currentStock - b.currentStock);
  return ok({
    today: { sales: todaySales.total, bills: todaySales.count },
    month: { sales: monthSales.total, bills: monthSales.count, expenses: monthExpenses ? monthExpenses.total : null },
    lowStock,
    outstanding, // all partial + unpaid bills: { amount, bills }
    paymentBreakdown: todaySales.byMode,
    recentBills,
  });
});
