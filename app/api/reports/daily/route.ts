import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart, toDateStr } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { expensesBetween, returnsBetween } from "@/lib/stats";
import { returnGoodsBetween } from "@/lib/returnReports";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billProfit } from "@/lib/profit";

export const dynamic = "force-dynamic";

/**
 * Daily sales summary (?date=YYYY-MM-DD, default today).
 *  - bills / revenue / creditGiven: the bills made that day (credit = what is still unpaid on them)
 *  - cash / UPI / card: money RECEIVED that day, including dues collected on older bills (by payment time)
 *  - netCash = money received - expenses of the day
 *  - profit (Super Admin only): earned on that day's bills (discounts and GST taken out) minus item cost prices
 */
export const GET = handle(async (req: NextRequest) => {
  const user = await requirePermission("view_daily_sales");
  const date = req.nextUrl.searchParams.get("date") || toDateStr();
  if (!isDateStr(date)) throw new HttpError(400, "Invalid date");
  const start = dayStart(date);
  const end = dayEndExclusive(date);

  const [bills, received, expenses, returns, returnGoods] = await Promise.all([
    prisma.bill.findMany({
      where: { type: "BILL", date: { gte: start, lt: end } },
      orderBy: { date: "desc" },
      include: { customer: { select: { deletedAt: true } }, items: { select: { total: true, quantity: true, costPrice: true, gstRate: true } } },
    }),
    prisma.$queryRaw<{ mode: string; total: number; older: number; online: number }[]>(Prisma.sql`
      SELECT p->>'mode' AS mode, SUM((p->>'amount')::double precision) AS total,
             SUM(CASE WHEN p->>'source' = 'tracking_link' OR p->>'via' = 'TRACKING_LINK' THEN (p->>'amount')::double precision ELSE 0 END) AS online,
             SUM(CASE WHEN b."date" < ${start} THEN (p->>'amount')::double precision ELSE 0 END) AS older
      FROM "Bill" b, jsonb_array_elements(b."payments") AS p
      WHERE b."deletedAt" IS NULL AND COALESCE((p->>'paidAt')::timestamptz, b."date") >= ${start} AND COALESCE((p->>'paidAt')::timestamptz, b."date") < ${end}
      GROUP BY 1`),
    expensesBetween(date, date),
    returnsBetween(date, date),
    returnGoodsBetween(date, date),
  ]);

  // money paid back to customers today comes out of the same cash / UPI / card, so the figures below are NET of refunds
  const mode = (m: string) => round2(Number(received.find((r) => r.mode === m)?.total ?? 0) - (returns.byMode[m] ?? 0));
  const cashTotal = mode("Cash");
  // UPI is split: money the shop recorded itself (in the shop, on pickup, ...) and money customers paid online from their tracking link
  // (confirmed by the shop). Together they are all the UPI received today.
  const onlineUpiTotal = round2(Number(received.find((r) => r.mode === "UPI")?.online ?? 0));
  const upiTotal = round2(mode("UPI") - onlineUpiTotal); // mode("UPI") is already net of UPI refunds, so a refund reduces the shop-recorded part
  const cardTotal = mode("Card");
  const otherTotal = mode("Other");
  // money received today on bills made on an earlier day = dues collected
  const dueCollected = round2(received.reduce((s, r) => s + Number(r.older ?? 0), 0));
  const receivedTotal = round2(cashTotal + upiTotal + onlineUpiTotal + cardTotal + otherTotal);

  let totalProfit: number | null = null;
  let itemsWithoutCost = 0;
  if (isSuperAdmin(user.role)) {
    totalProfit = 0;
    for (const b of bills) {
      const p = billProfit(b.items, b.total);
      totalProfit += p.profit;
      itemsWithoutCost += p.unknownCost;
    }
    totalProfit = round2(totalProfit + returnGoods.profitDelta); // returns / exchanges done today, whatever day the bill was made
  }

  return ok({
    date,
    totalBills: bills.length,
    totalRevenue: round2(bills.reduce((s, b) => s + b.total, 0) - returns.credit + returns.newItems), // sales of the day after returns, refunds and exchanges made today
    returnsCount: returns.count,
    refundedTotal: returns.refunded,
    cashTotal,
    upiTotal, // UPI recorded by the shop (not via the tracking link)
    onlineUpiTotal, // UPI paid online from the tracking link
    cardTotal,
    otherTotal,
    creditGiven: round2(bills.reduce((s, b) => s + b.dueAmount, 0)),
    dueCollected,
    receivedTotal,
    totalExpenses: expenses.total,
    netCash: round2(receivedTotal - expenses.total),
    totalProfit,
    itemsWithoutCost,
    bills: bills.map(({ items: _items, ...b }) => maskDeletedCustomer(b)),
  });
});
