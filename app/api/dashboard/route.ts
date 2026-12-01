import { prisma } from "@/lib/db";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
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
    prisma.bill.findMany({ where: { type: "BILL", ...scope }, orderBy: { date: "desc" }, take: 10, include: { customer: customerDeletedSelect } }),
    outstandingDues(scope),
    prisma.stockItem.findMany({ include: { category: { select: { name: true } }, subCategory: { select: { name: true } } } }),
  ]);
  // Categories at or below their alert level (stock is shared, not per branch)
  const lowStock = stockCategories
    .filter((c) => c.currentStock <= c.lowStockAlert)
    .sort((a, b) => a.currentStock - b.currentStock)
    .map((c) => ({
      id: c.id,
      name: c.productName,
      group: c.subCategory ? `${c.category.name} · ${c.subCategory.name}` : c.category.name,
      currentStock: c.currentStock,
      lowStockAlert: c.lowStockAlert,
    }));
  return ok({
    today: { sales: todaySales.total, bills: todaySales.count },
    month: { sales: monthSales.total, bills: monthSales.count, expenses: monthExpenses ? monthExpenses.total : null },
    lowStock,
    outstanding, // all partial + unpaid bills: { amount, bills }
    paymentBreakdown: todaySales.byMode,
    recentBills: recentBills.map(maskDeletedCustomer),
  });
});
