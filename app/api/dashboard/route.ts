import { prisma } from "@/lib/db";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import { handle, ok, HttpError } from "@/lib/http";
import { monthEndStr, monthStartStr, toDateStr } from "@/lib/dates";
import { balanceCollectedBetween, expensesBetween, outstandingDues, salesBetween } from "@/lib/stats";
import { lowStockItems } from "@/lib/stockAlerts";
import { requireUser } from "@/lib/session";
import { round2 } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/roles";
import { getShop } from "@/lib/shop";
import { redactDashboard } from "@/lib/dashboardSections";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const user = await requireUser();
  // The master deployment has no shop: its dashboard is the client / deployment overview (/api/admin/overview), never sales figures
  if (user.role === "MASTER_ADMIN") throw new HttpError(403, "The master admin has no shop dashboard");
  const today = toDateStr();
  const [todaySales, todayBalance, monthSales, monthExpenses, recentBills, outstanding, lowStock] = await Promise.all([
    salesBetween(today, today),
    balanceCollectedBetween(today, today), // old bills paid off today: money received today that today's bills do not show
    salesBetween(monthStartStr(), monthEndStr()),
    // Expenses are only visible to Super Admin / Manager
    hasPermission(user, "manage_expenses") ? expensesBetween(monthStartStr(), monthEndStr()) : Promise.resolve(null),
    prisma.bill.findMany({ where: { type: "BILL" }, orderBy: { date: "desc" }, take: 10, include: { customer: customerDeletedSelect } }),
    outstandingDues(),
    lowStockItems(), // stock lines at or below their alert level: runs with the rest, not after
  ]);
  const hide = isSuperAdmin(user.role) ? [] : (await getShop()).staffDashboardHide ?? [];
  const data = {
    today: { sales: todaySales.total, bills: todaySales.count, collected: todaySales.collected },
    // money received TODAY on bills from earlier days (balance payments), and everything received today = new bills' collections + these
    balanceToday: { total: todayBalance.total, count: todayBalance.count, byMode: todayBalance.byMode },
    collectedToday: round2(todaySales.collected + todayBalance.total),
    month: { sales: monthSales.total, bills: monthSales.count, expenses: monthExpenses ? monthExpenses.total : null },
    lowStock,
    outstanding, // all partial + unpaid bills: { amount, bills }
    // "Today's Payment Modes" = money received today: today's bills plus balance payments received today
    paymentBreakdown: todaySales.byMode.map((m) => {
      const b = todayBalance.byMode.find((x) => x.mode === m.mode);
      return { ...m, total: round2(m.total + (b?.total ?? 0)), count: m.count + (b?.count ?? 0) };
    }),
    recentBills: recentBills.map(maskDeletedCustomer),
  };
  // sections the owner hid from staff are not sent to them at all (see lib/dashboardSections.ts)
  return ok(hide.length ? redactDashboard(data, hide) : data);
});
