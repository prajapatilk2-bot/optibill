import { prisma } from "@/lib/db";
import { dayEndExclusive, dayStart } from "@/lib/dates";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Goods that came back / went out in returns, refunds and exchanges recorded in an inclusive YYYY-MM-DD range, for the GST and profit reports.
 *  - gstIncl: per GST rate, the GST-inclusive value of goods that came back (a credit note: taken OFF output GST). The rate is the one the item was billed at.
 *  - profitDelta: change in profit. Goods back in stock: the sale is reversed and its cost comes back. Scrapped goods: the sale is reversed but the cost is lost.
 *    Goods given in an exchange count as a sale at the price charged (no GST is recorded on them) minus their cost.
 *  - Refund-only entries have no goods; they reverse sales value, and are taken off profit in full.
 * Cost price 0 means "unknown", the same as everywhere else in the profit figures.
 */
export async function returnGoodsBetween(from: string, to: string) {
  const range = { gte: dayStart(from), lt: dayEndExclusive(to) };
  const [items, refundOnly] = await Promise.all([
    prisma.billReturnItem.findMany({ where: { ret: { date: range } }, select: { direction: true, billItemId: true, value: true, quantity: true, costPrice: true, disposition: true } }),
    prisma.billReturn.aggregate({ where: { date: range, type: "REFUND" }, _sum: { creditAmount: true } }),
  ]);
  const ids = [...new Set(items.map((i) => i.billItemId).filter((v): v is number => v != null))];
  const billed = ids.length ? await prisma.billItem.findMany({ where: { id: { in: ids } }, select: { id: true, gstRate: true } }) : [];
  const rateOf = new Map(billed.map((b) => [b.id, b.gstRate ?? 0]));
  const gstIncl = new Map<number, number>();
  let profitDelta = 0;
  for (const it of items) {
    if (it.direction === "IN") {
      const rate = (it.billItemId != null ? rateOf.get(it.billItemId) : 0) ?? 0;
      if (rate > 0) gstIncl.set(rate, (gstIncl.get(rate) ?? 0) + it.value);
      const revenueExGst = rate > 0 ? it.value - (it.value * rate) / (100 + rate) : it.value;
      profitDelta -= revenueExGst;
      if (it.disposition === "INVENTORY") profitDelta += it.costPrice * it.quantity; // back on the shelf: the cost comes back
    } else {
      profitDelta += it.value - it.costPrice * it.quantity;
    }
  }
  profitDelta -= refundOnly._sum.creditAmount ?? 0;
  return { gstIncl: [...gstIncl].map(([rate, incl]) => ({ rate, incl: r2(incl) })), profitDelta: r2(profitDelta), count: items.length };
}
