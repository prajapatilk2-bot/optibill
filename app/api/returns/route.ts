import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart, monthEndStr, monthStartStr } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

// GET /api/returns?from=&to= — every return / refund / exchange in a date range, with totals (owner, and anyone with the Returns permission)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  if (!hasPermission(user, "manage_returns")) throw new HttpError(403, "You do not have permission to see returns and refunds");
  const from = req.nextUrl.searchParams.get("from") || monthStartStr();
  const to = req.nextUrl.searchParams.get("to") || monthEndStr();
  if (!isDateStr(from) || !isDateStr(to)) throw new HttpError(400, "Invalid date range");
  if (from > to) throw new HttpError(400, "'From' date must be before 'To' date");
  const where = { date: { gte: dayStart(from), lt: dayEndExclusive(to) } };
  const [found, agg, count] = await Promise.all([
    prisma.billReturn.findMany({ where, orderBy: { id: "desc" }, take: 500, include: { items: true, bill: { select: { id: true, billNo: true, customerName: true } } } }),
    // totals come from the database over the WHOLE range, not from the 500 rows shown
    prisma.billReturn.aggregate({ where, _sum: { creditAmount: true, newItemsAmount: true, refundAmount: true, extraAmount: true, refundCash: true, refundUpi: true, refundCard: true, refundOther: true } }),
    prisma.billReturn.count({ where }),
  ]);
  const owner = isSuperAdmin(user.role);
  let scrap = 0;
  if (owner) {
    // what the scrapped goods cost the shop: the cost price is the owner's secret, so only the owner gets it
    const scrapped = await prisma.billReturnItem.findMany({ where: { direction: "IN", disposition: "SCRAP", ret: where }, select: { costPrice: true, quantity: true } });
    scrap = round2(scrapped.reduce((a, i) => a + i.costPrice * i.quantity, 0));
  }
  const rows = found.map((r) => ({ ...r, items: r.items.map(({ costPrice: _c, ...i }) => i) }));
  const s = agg._sum;
  return ok({
    from,
    to,
    rows,
    totals: {
      count,
      credit: round2(s.creditAmount ?? 0),
      newItems: round2(s.newItemsAmount ?? 0),
      refunded: round2(s.refundAmount ?? 0),
      extra: round2(s.extraAmount ?? 0),
      refundCash: round2(s.refundCash ?? 0),
      refundUpi: round2(s.refundUpi ?? 0),
      refundCard: round2(s.refundCard ?? 0),
      refundOther: round2(s.refundOther ?? 0),
      scrapCost: owner ? scrap : null,
    },
    truncated: count > rows.length,
  });
});
