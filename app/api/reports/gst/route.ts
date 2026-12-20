import { NextRequest } from "next/server";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { dayEndExclusive, dayStart, monthEndStr, monthStartStr } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { gstBreakdown } from "@/lib/gst";
import { returnGoodsBetween } from "@/lib/returnReports";

export const dynamic = "force-dynamic";

interface Row {
  rate: number;
  outputTaxable: number;
  outputGst: number;
  inputTaxable: number;
  inputGst: number;
  net: number;
}

/**
 * GST summary for a date range (default: this month) to help with the monthly return.
 *  - Output GST: tax collected from customers, taken out of the GST-inclusive bill amounts (by bill date).
 *  - Input GST: tax paid to suppliers on purchases (by invoice date) — the input tax credit.
 *  - Net GST payable = output - input (negative = credit to carry forward).
 */
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("view_gst_report");
  const from = req.nextUrl.searchParams.get("from") || monthStartStr();
  const to = req.nextUrl.searchParams.get("to") || monthEndStr();
  if (!isDateStr(from) || !isDateStr(to)) throw new HttpError(400, "Invalid date range");
  if (from > to) throw new HttpError(400, "'From' date must be before 'To' date");
  const range = { gte: dayStart(from), lt: dayEndExclusive(to) };

  const [bills, purchaseItems, credit] = await Promise.all([
    prisma.bill.findMany({ where: { type: "BILL", date: range }, select: { total: true, items: { select: { total: true, gstRate: true } } } }),
    prisma.purchaseItem.findMany({
      where: { purchase: { invoiceDate: range, deletedAt: null } },
      select: { costPrice: true, qty: true, gstRate: true, gstAmount: true },
    }),
    returnGoodsBetween(from, to),
  ]);

  const rows = new Map<number, Row>();
  const row = (rate: number) => {
    let r = rows.get(rate);
    if (!r) rows.set(rate, (r = { rate, outputTaxable: 0, outputGst: 0, inputTaxable: 0, inputGst: 0, net: 0 }));
    return r;
  };
  for (const b of bills) {
    for (const g of gstBreakdown(b.items, b.total).rows) {
      const r = row(g.rate);
      r.outputTaxable += g.taxable;
      r.outputGst += g.gst;
    }
  }
  // credit notes: goods that came back in this period take their GST off (at the rate they were billed at)
  for (const c of credit.gstIncl) {
    const gst = round2((c.incl * c.rate) / (100 + c.rate));
    const r = row(c.rate);
    r.outputTaxable -= round2(c.incl - gst);
    r.outputGst -= gst;
  }
  for (const it of purchaseItems) {
    if (it.gstRate <= 0) continue;
    const r = row(it.gstRate);
    r.inputTaxable += it.costPrice * it.qty;
    r.inputGst += it.gstAmount;
  }
  const list = [...rows.values()]
    .sort((a, b) => a.rate - b.rate)
    .map((r) => ({
      rate: r.rate,
      outputTaxable: round2(r.outputTaxable),
      outputGst: round2(r.outputGst),
      inputTaxable: round2(r.inputTaxable),
      inputGst: round2(r.inputGst),
      net: round2(r.outputGst - r.inputGst),
    }));
  const sum = (f: (r: Row) => number) => round2(list.reduce((s, r) => s + f(r), 0));
  const outputGst = sum((r) => r.outputGst);
  const inputGst = sum((r) => r.inputGst);
  return ok({
    from,
    to,
    outputGst,
    inputGst,
    netPayable: round2(outputGst - inputGst),
    outputTaxable: sum((r) => r.outputTaxable),
    inputTaxable: sum((r) => r.inputTaxable),
    byRate: list,
  });
});
