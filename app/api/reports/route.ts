import { NextRequest } from "next/server";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart, monthEndStr, monthStartStr } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { expensesBetween, returnsBetween, salesBetween } from "@/lib/stats";

export const dynamic = "force-dynamic";

// Aggregates for the Reports page. The bill list itself comes from GET /api/bills?from=&to=
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("view_gst_report");
  const from = req.nextUrl.searchParams.get("from") || monthStartStr();
  const to = req.nextUrl.searchParams.get("to") || monthEndStr();
  if (!isDateStr(from) || !isDateStr(to)) throw new HttpError(400, "Invalid date range");
  if (from > to) throw new HttpError(400, "'From' date must be before 'To' date");
  const [sales, expenses, lines, returns, returnsOnTheseBills] = await Promise.all([
    salesBetween(from, to),
    expensesBetween(from, to),
    // Internal view: what sold per category / sub-category (after item discounts, before any bill-level discount)
    prisma.billItem.groupBy({
      by: ["categoryName", "subCategoryName"],
      where: { parentItemId: null, bill: { type: "BILL", deletedAt: null, date: { gte: dayStart(from), lt: dayEndExclusive(to) } } }, // offer / free items are not sales of their own
      _sum: { quantity: true, total: true },
    }),
    returnsBetween(from, to),
    returnsBetween(from, to, true),
  ]);
  const netSales = round2(sales.total - returns.credit + returns.newItems); // goods that came back are taken off, goods given in exchange added, on the day it happened
  const byCategory = lines
    .map((l) => ({
      category: l.categoryName ?? "Uncategorised",
      subCategory: l.subCategoryName,
      quantity: l._sum.quantity ?? 0,
      amount: round2(l._sum.total ?? 0),
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || (a.subCategory ?? "").localeCompare(b.subCategory ?? ""));
  return ok({
    from,
    to,
    sales: { total: netSales, grossTotal: sales.total, bills: sales.count, collected: round2(sales.collected - returnsOnTheseBills.refunded), due: sales.due },
    returns: { count: returns.count, credit: returns.credit, newItems: returns.newItems, refunded: returns.refunded, byMode: returns.byMode },
    paymentBreakdown: sales.byMode.map((m) => ({ ...m, total: round2(m.total - (returnsOnTheseBills.byMode[m.mode] ?? 0)) })), // money received on these bills minus money paid back on them
    byCategory,
    expenses,
    net: round2(netSales - expenses.total),
  });
});
