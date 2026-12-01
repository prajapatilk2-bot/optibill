import { prisma } from "@/lib/db";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import { handle, ok } from "@/lib/http";
import { monthEndStr, monthStartStr, toDateStr } from "@/lib/dates";
import { expensesBetween, outstandingDues, salesBetween } from "@/lib/stats";
import { lowStockItems } from "@/lib/stockAlerts";
import { requireUser, scopeFilter } from "@/lib/session";
import { canSeeFinance } from "@/lib/roles";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const user = await requireUser();
  const scope = scopeFilter(user); // branch staff only see their own branch's numbers
  const today = toDateStr();
  const [todaySales, monthSales, monthExpenses, recentBills, outstanding, lowStock] = await Promise.all([
    salesBetween(today, today, scope),
    salesBetween(monthStartStr(), monthEndStr(), scope),
    // Expenses are only visible to Super Admin / Manager
    canSeeFinance(user.role) ? expensesBetween(monthStartStr(), monthEndStr()) : Promise.resolve(null),
    prisma.bill.findMany({ where: { type: "BILL", ...scope }, orderBy: { date: "desc" }, take: 10, include: { customer: customerDeletedSelect } }),
    outstandingDues(scope),
    lowStockItems(), // stock lines at or below their alert level (stock is shared, not per branch): runs with the rest, not after
  ]);
  return ok({
    today: { sales: todaySales.total, bills: todaySales.count },
    month: { sales: monthSales.total, bills: monthSales.count, expenses: monthExpenses ? monthExpenses.total : null },
    lowStock,
    outstanding, // all partial + unpaid bills: { amount, bills }
    paymentBreakdown: todaySales.byMode,
    recentBills: recentBills.map(maskDeletedCustomer),
  });
});
