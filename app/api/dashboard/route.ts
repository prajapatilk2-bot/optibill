import { prisma } from "@/lib/db";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import { handle, ok, HttpError } from "@/lib/http";
import { monthEndStr, monthStartStr, toDateStr } from "@/lib/dates";
import { expensesBetween, outstandingDues, salesBetween } from "@/lib/stats";
import { lowStockItems } from "@/lib/stockAlerts";
import { requireUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const user = await requireUser();
  // The master deployment has no shop: its dashboard is the client / deployment overview (/api/admin/overview), never sales figures
  if (user.role === "MASTER_ADMIN") throw new HttpError(403, "The master admin has no shop dashboard");
  const today = toDateStr();
  const [todaySales, monthSales, monthExpenses, recentBills, outstanding, lowStock] = await Promise.all([
    salesBetween(today, today),
    salesBetween(monthStartStr(), monthEndStr()),
    // Expenses are only visible to Super Admin / Manager
    hasPermission(user, "manage_expenses") ? expensesBetween(monthStartStr(), monthEndStr()) : Promise.resolve(null),
    prisma.bill.findMany({ where: { type: "BILL" }, orderBy: { date: "desc" }, take: 10, include: { customer: customerDeletedSelect } }),
    outstandingDues(),
    lowStockItems(), // stock lines at or below their alert level: runs with the rest, not after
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
