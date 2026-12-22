import { prisma } from "@/lib/db";
import { customerDeletedSelect, maskDeletedCustomer } from "@/lib/billCustomerMask";
import { handle, ok, HttpError } from "@/lib/http";
import { monthEndStr, monthStartStr, toDateStr } from "@/lib/dates";
import { balanceCollectedBetween, expensesBetween, outstandingDues, returnsBetween, salesBetween } from "@/lib/stats";
import { lowStockItems } from "@/lib/stockAlerts";
import { requireUser } from "@/lib/session";
import { round2 } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/roles";
import { getShop } from "@/lib/shop";
import { cleanHiddenSections, redactDashboard } from "@/lib/dashboardSections";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const user = await requireUser();
  // The master deployment has no shop: its dashboard is the client / deployment overview (/api/admin/overview), never sales figures
  if (user.role === "MASTER_ADMIN") throw new HttpError(403, "The master admin has no shop dashboard");
  const today = toDateStr();
  const [todaySales, todayBalance, monthSales, monthExpenses, recentBills, outstanding, lowStock, todayReturns, monthReturns] = await Promise.all([
    salesBetween(today, today),
    balanceCollectedBetween(today, today), // old bills paid off today: money received today that today's bills do not show
    salesBetween(monthStartStr(), monthEndStr()),
    // Expenses are only visible to Super Admin / Manager
    hasPermission(user, "manage_expenses") ? expensesBetween(monthStartStr(), monthEndStr()) : Promise.resolve(null),
    prisma.bill.findMany({ where: { type: "BILL" }, orderBy: { date: "desc" }, take: 10, include: { customer: customerDeletedSelect } }),
    outstandingDues(),
    lowStockItems(), // stock lines at or below their alert level: runs with the rest, not after
    returnsBetween(today, today),
    returnsBetween(monthStartStr(), monthEndStr()),
  ]);
  // the owner sees everything; staff follow their OWN setting if the owner made one for them, else the shop-wide default
  let hide: string[] = [];
  if (!isSuperAdmin(user.role)) {
    const [mine, shop] = await Promise.all([prisma.user.findUnique({ where: { id: user.id }, select: { dashboardHide: true } }), getShop()]);
    hide = mine?.dashboardHide != null ? cleanHiddenSections(mine.dashboardHide) : shop.staffDashboardHide ?? [];
  }
  const data = {
    // Sales are NET of returns: goods that came back (or a money-only refund) are taken off on the day it happened, goods given in an exchange added
    today: { sales: round2(todaySales.total - todayReturns.credit + todayReturns.newItems), bills: todaySales.count, collected: todaySales.collected, returns: todayReturns.count, refunded: todayReturns.refunded },
    // money received TODAY on bills from earlier days (balance payments), and everything received today = new bills' collections + these
    balanceToday: { total: todayBalance.total, count: todayBalance.count, byMode: todayBalance.byMode },
    collectedToday: round2(todaySales.collected + todayBalance.total - todayReturns.refunded), // money received today minus money paid back today
    month: { sales: round2(monthSales.total - monthReturns.credit + monthReturns.newItems), bills: monthSales.count, expenses: monthExpenses ? monthExpenses.total : null, returns: monthReturns.count, refunded: monthReturns.refunded },
    lowStock,
    outstanding, // all partial + unpaid bills: { amount, bills }
    // "Today's Payment Modes" = money received today: today's bills plus balance payments received today
    paymentBreakdown: todaySales.byMode.map((m) => {
      const b = todayBalance.byMode.find((x) => x.mode === m.mode);
      return { ...m, total: round2(m.total + (b?.total ?? 0) - (todayReturns.byMode[m.mode] ?? 0)), count: m.count + (b?.count ?? 0) }; // money in minus money paid back, per mode
    }),
    recentBills: recentBills.map(maskDeletedCustomer),
  };
  // sections the owner hid from staff are not sent to them at all (see lib/dashboardSections.ts)
  return ok({ ...(hide.length ? redactDashboard(data, hide) : data), hidden: hide }); // "hidden" tells the page which sections to leave out for THIS person
});
