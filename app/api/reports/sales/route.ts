import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart, monthEndStr, monthStartStr } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { DELETED_CUSTOMER } from "@/lib/billCustomerMask";
import { CHANNELS, bucketsOf, emptyBuckets, methodsText, type SalesReport } from "@/lib/salesReport";

export const dynamic = "force-dynamic";
const LIMIT = 5000;

/**
 * Sales report: every bill made between `from` and `to` (YYYY-MM-DD, default: this month), oldest first, with what was paid and what is
 * still owed, and how the money came in. The summary counts exactly the bills listed (what they have been paid so far, by whatever
 * method and whenever it was paid), so the channels add up to "collected". Deleted bills and quotations are not included.
 */
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("view_sales_report");
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from") || monthStartStr();
  const to = sp.get("to") || monthEndStr();
  if (!isDateStr(from) || !isDateStr(to)) throw new HttpError(400, "Invalid date range");
  if (from > to) throw new HttpError(400, "'From' date must be before 'To' date");

  const bills = await prisma.bill.findMany({
    where: { type: "BILL", date: { gte: dayStart(from), lt: dayEndExclusive(to) } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: LIMIT + 1,
    select: { id: true, billNo: true, date: true, customerName: true, total: true, amountPaid: true, amountDue: true, payments: true, customer: { select: { deletedAt: true } } },
  });
  if (bills.length > LIMIT) throw new HttpError(400, `That range has more than ${LIMIT} bills. Choose a shorter range.`);

  const byChannel = emptyBuckets();
  const rows = bills.map((b) => {
    const buckets = bucketsOf(b.payments);
    for (const c of CHANNELS) byChannel[c] = round2(byChannel[c] + buckets[c]);
    return {
      id: b.id,
      billNo: b.billNo,
      date: b.date.toISOString(),
      customerName: b.customer?.deletedAt ? DELETED_CUSTOMER : b.customerName,
      total: round2(b.total),
      paid: round2(b.amountPaid),
      balance: round2(b.amountDue),
      methods: methodsText(buckets),
    };
  });
  const report: SalesReport = {
    from,
    to,
    rows,
    summary: {
      bills: rows.length,
      total: round2(rows.reduce((s, r) => s + r.total, 0)),
      collected: round2(rows.reduce((s, r) => s + r.paid, 0)),
      outstanding: round2(rows.reduce((s, r) => s + r.balance, 0)),
      byChannel,
    },
  };
  return ok(report);
});
