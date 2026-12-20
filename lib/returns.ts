import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { HttpError, round2 } from "@/lib/http";
import { moveBillStock, type StockChange } from "@/lib/billStock";
import { paymentColumns } from "@/lib/billPayments";
import { readPayments, summarizePayments, type PaymentEntry } from "@/lib/payments";
import { effectiveCost } from "@/lib/gstCost";
import { REFUND_MODES, RETURN_TYPES, lineValues, paise, planReturn, rupees, scaleToTotal, unitsValuePaise, type Disposition, type Plan } from "@/lib/billReturn";
import type { SessionUser } from "@/lib/session-types";

// Returns / refunds / exchanges on a bill. The money rules are in lib/billReturn.ts (pure, shared with the screen); this file reads the bill, applies
// them inside ONE transaction (bill row locked) and moves the stock. Nothing the browser says about amounts is trusted except what the person types
// as money paid back / collected, and even that is checked against what the bill allows.

const mode = z.enum(REFUND_MODES);
const money = z.number().finite().min(0).max(100_000_000);
export const returnSchema = z.strictObject({
  type: z.enum(RETURN_TYPES as unknown as [string, ...string[]]),
  reason: z.string().trim().max(200).optional().nullable(),
  /** one random value per save attempt: saving the same attempt twice returns the first entry instead of refunding twice */
  clientKey: z.string().trim().min(8).max(64).optional().nullable(),
  /** REFUND only */
  refundOnly: money.optional(),
  /** RETURN / EXCHANGE: which lines come back, how many, and where they go */
  items: z.array(z.strictObject({ billItemId: z.number().int().positive(), quantity: z.number().int().min(1).max(10_000), disposition: z.enum(["INVENTORY", "SCRAP"]) })).max(100).default([]),
  /** EXCHANGE: what is given instead */
  newItems: z
    .array(z.strictObject({ stockItemId: z.number().int().positive().optional().nullable(), description: z.string().trim().min(1).max(200), price: z.number().finite().gt(0).max(100_000_000), quantity: z.number().int().min(1).max(10_000) }))
    .max(50)
    .default([]),
  refunds: z.array(z.strictObject({ mode, amount: money })).max(4).default([]),
  extras: z.array(z.strictObject({ mode, amount: money })).max(4).default([]),
});
export type ReturnInput = z.infer<typeof returnSchema>;

type Db = Prisma.TransactionClient | typeof prisma;

export interface ReturnableLine {
  id: number;
  description: string;
  quantity: number;
  returnedQty: number;
  remainingQty: number;
  remainingValue: number; // rupees still creditable for the remaining units
  stockItemId: number | null;
  returnable: boolean;
  whyNot: string | null;
}

/** The bill as the return screen needs it: its money, and for every line how much is still returnable and what that is worth. */
export async function loadReturnable(db: Db, billId: number) {
  const bill = await db.bill.findFirst({
    where: { id: billId, type: "BILL" },
    include: { items: { orderBy: { id: "asc" } }, membershipSold: { select: { id: true } } },
  });
  if (!bill) throw new HttpError(404, "Bill not found");
  const done = await db.billReturnItem.groupBy({
    by: ["billItemId"],
    where: { direction: "IN", billItemId: { in: bill.items.map((i) => i.id) } },
    _sum: { quantity: true, value: true },
  });
  const doneBy = new Map(done.map((d) => [d.billItemId, { qty: d._sum.quantity ?? 0, valueP: paise(d._sum.value ?? 0) }]));
  const isFee = (it: { categoryName: string | null; categoryId: number | null }) => !!bill.membershipSold && it.categoryName === "Membership" && it.categoryId == null;
  const net = lineValues(bill.items.map((i) => ({ id: i.id, total: i.total, eligible: !isFee(i) })), bill.total);
  const lines: ReturnableLine[] = bill.items.map((i) => {
    const d = doneBy.get(i.id) ?? { qty: 0, valueP: 0 };
    const remainingQty = Math.max(0, i.quantity - d.qty);
    const remainingValueP = Math.max(0, (net.get(i.id) ?? 0) - d.valueP);
    const fee = isFee(i);
    return {
      id: i.id,
      description: i.description || i.categoryName || "Item",
      quantity: i.quantity,
      returnedQty: d.qty,
      remainingQty,
      remainingValue: rupees(remainingValueP),
      stockItemId: i.stockItemId,
      returnable: !fee && remainingQty > 0,
      whyNot: fee ? "A membership can't be returned here: cancel it in Offers → Memberships" : remainingQty === 0 ? "Already returned" : null,
    };
  });
  const returns = await db.billReturn.findMany({ where: { billId }, include: { items: { select: { id: true, direction: true, billItemId: true, stockItemId: true, description: true, quantity: true, value: true, disposition: true } } }, orderBy: { id: "asc" } }) // no cost price: it is the owner's secret;
  return { bill, lines, returns };
}

export interface CreatedReturn {
  id: number;
  returnNo: string;
  plan: Plan | null; // null when this save attempt had already been recorded
  duplicate?: boolean;
  stockChanges: StockChange[];
}

/** Records a return / refund / exchange. All or nothing; the bill row is locked so two people can't return the same goods at once. */
export async function createReturn(billId: number, input: ReturnInput, user: Pick<SessionUser, "id" | "name">): Promise<CreatedReturn> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${billId} FOR UPDATE`;
      const { bill, lines } = await loadReturnable(tx, billId);
      if (bill.deletedAt) throw new HttpError(404, "Bill not found");
      const type = input.type as "REFUND" | "RETURN" | "EXCHANGE";

      // the same save attempt sent twice (retry after a dropped connection, a second tab): hand back the first entry, change nothing
      if (input.clientKey) {
        const prev = await tx.billReturn.findUnique({ where: { clientKey: input.clientKey }, select: { id: true, returnNo: true, billId: true } });
        if (prev) {
          if (prev.billId !== billId) throw new HttpError(409, "This save was already used for another bill. Reload and try again.");
          return { id: prev.id, returnNo: prev.returnNo, plan: null, duplicate: true, stockChanges: [] };
        }
      }
      // a customer's UPI balance claim is waiting for the shop's answer: the due is about to change, so settle that first (otherwise the claim could be "confirmed" for nothing)
      if (bill.balancePaymentStatus === "PENDING") throw new HttpError(409, "The customer has a payment waiting for you to confirm or reject. Answer that on the bill first, then do the return.");

      // amounts are whole paise from here on, whatever the caller sent
      const cents = (n: number) => rupees(paise(n));
      const refunds = input.refunds.map((r) => ({ mode: r.mode, amount: cents(r.amount) }));
      const extras = input.extras.map((e) => ({ mode: e.mode, amount: cents(e.amount) }));

      // ---- the goods that come back
      if (type === "REFUND" && (input.items.length > 0 || input.newItems.length > 0)) throw new HttpError(400, "A money-only refund has no items");
      if (type === "RETURN" && input.newItems.length > 0) throw new HttpError(400, "Only an exchange has new items");
      const wanted = new Map<number, { quantity: number; disposition: Disposition }>();
      for (const it of input.items) {
        if (wanted.has(it.billItemId)) throw new HttpError(400, "The same item is listed twice");
        wanted.set(it.billItemId, { quantity: it.quantity, disposition: it.disposition });
      }
      const inRows: { line: ReturnableLine; qty: number; valueP: number; disposition: Disposition }[] = [];
      for (const [id, w] of wanted) {
        const line = lines.find((l) => l.id === id);
        if (!line) throw new HttpError(400, "An item you chose is not on this bill");
        if (!line.returnable) throw new HttpError(400, `${line.description}: ${line.whyNot ?? "can't be returned"}`);
        if (w.quantity > line.remainingQty) throw new HttpError(400, `${line.description}: only ${line.remainingQty} left to return`);
        inRows.push({ line, qty: w.quantity, valueP: unitsValuePaise(w.quantity, line.remainingQty, paise(line.remainingValue)), disposition: w.disposition });
      }
      if (type !== "REFUND" && inRows.length === 0) throw new HttpError(400, "Choose at least one item that came back");

      // ---- the goods given instead (exchange)
      const stockIds = [...new Set(input.newItems.map((n) => n.stockItemId).filter((v): v is number => v != null))];
      const stock = stockIds.length ? await tx.stockItem.findMany({ where: { id: { in: stockIds }, deletedAt: null }, select: { id: true, categoryId: true, subCategoryId: true, variantId: true, costPrice: true, costPriceIncludesGst: true, costGstRate: true } }) : [];
      const outRows = input.newItems.map((n) => {
        const st = n.stockItemId != null ? stock.find((s) => s.id === n.stockItemId) : undefined;
        if (n.stockItemId != null && !st) throw new HttpError(400, `${n.description}: that product no longer exists. Pick it again.`);
        return { n: { ...n, price: cents(n.price) }, st, valueP: paise(round2(cents(n.price) * n.quantity)) };
      });

      const returnedValue = rupees(inRows.reduce((a, r) => a + r.valueP, 0));
      const newItemsValue = rupees(outRows.reduce((a, r) => a + r.valueP, 0));
      const plan = planReturn({
        type,
        bill: { total: bill.total, returnCredit: bill.returnCredit, amountPaid: bill.amountPaid, refundedAmount: bill.refundedAmount },
        returnedValue,
        refundOnly: cents(input.refundOnly ?? 0),
        newItemsValue,
        refunds,
        extras,
      });
      if (!plan.ok) throw new HttpError(400, plan.errors[0]);
      // when part of the bill was already refunded, the goods are credited for less than they are worth: the recorded item values must add up to the credit
      const inValues = plan.valueCapped ? scaleToTotal(inRows.map((r) => r.valueP), paise(plan.credit)) : inRows.map((r) => r.valueP);

      // ---- record it
      const n = (await tx.billReturn.count({ where: { billId } })) + 1; // the bill row is locked: nobody else is counting now
      const returnNo = `RT-${bill.billNo}-${n}`;
      const now = new Date();
      const sumMode = (list: { mode: string; amount: number }[], m: string) => round2(list.filter((x) => x.mode === m).reduce((a, x) => a + x.amount, 0));
      const created = await tx.billReturn.create({
        data: {
          returnNo,
          clientKey: input.clientKey || null,
          billId,
          type,
          date: now,
          reason: input.reason || null,
          creditAmount: plan.credit,
          newItemsAmount: plan.newItems,
          refundAmount: plan.refundTotal,
          extraAmount: plan.extraTotal,
          refundCash: sumMode(refunds, "Cash"),
          refundUpi: sumMode(refunds, "UPI"),
          refundCard: sumMode(refunds, "Card"),
          refundOther: sumMode(refunds, "Other"),
          refunds: refunds as unknown as Prisma.InputJsonValue,
          extras: extras as unknown as Prisma.InputJsonValue,
          dueAfter: plan.dueAfter,
          createdById: user.id,
          createdByName: user.name,
          items: {
            create: [
              ...inRows.map((r, k) => {
                const bi = bill.items.find((x) => x.id === r.line.id)!;
                return {
                  direction: "IN",
                  billItemId: bi.id,
                  stockItemId: bi.stockItemId,
                  categoryId: bi.categoryId,
                  subCategoryId: bi.subCategoryId,
                  variantId: bi.variantId,
                  description: r.line.description,
                  quantity: r.qty,
                  value: rupees(inValues[k]),
                  disposition: r.disposition,
                  costPrice: bi.costPrice,
                };
              }),
              ...outRows.map((r) => ({
                direction: "OUT",
                billItemId: null,
                stockItemId: r.st?.id ?? null,
                categoryId: r.st?.categoryId ?? null,
                subCategoryId: r.st?.subCategoryId ?? null,
                variantId: r.st?.variantId ?? null,
                description: r.n.description,
                quantity: r.n.quantity,
                value: rupees(r.valueP),
                disposition: null,
                costPrice: r.st ? effectiveCost(r.st) : 0, // GST-exclusive, like every other profit figure
              })),
            ],
          },
        },
        select: { id: true },
      });

      // ---- stock: goods that go back on the shelf are added, goods given instead are taken. Scrapped goods change nothing.
      const stockChanges: StockChange[] = [];
      const back = inRows.filter((r) => r.disposition === "INVENTORY").map((r) => {
        const bi = bill.items.find((x) => x.id === r.line.id)!;
        return { categoryId: bi.categoryId, subCategoryId: bi.subCategoryId, variantId: bi.variantId, quantity: r.qty, stockItemId: bi.stockItemId };
      });
      if (back.length) stockChanges.push(...(await moveBillStock(tx, back, "restore")));
      const out = outRows.filter((r) => r.st).map((r) => ({ categoryId: null, subCategoryId: null, variantId: null, quantity: r.n.quantity, stockItemId: r.st!.id }));
      if (out.length) stockChanges.push(...(await moveBillStock(tx, out, "deduct")));
      for (const c of stockChanges) {
        await tx.stockAdjustment.create({ data: { stockItemId: c.stockItemId, previousStock: c.previous, newStock: c.next, reason: `${c.next >= c.previous ? "Customer return" : "Exchange"} ${returnNo}`, userName: user.name } });
      }

      // ---- the bill: extra money collected is an ordinary payment on it; credit / refunded totals and the due follow
      const extraEntries: PaymentEntry[] = extras.map((e) => ({ mode: e.mode, amount: e.amount, paidAt: now.toISOString(), source: "manual" as const, note: `Exchange ${returnNo}` }));
      const payments = [...readPayments(bill.payments), ...extraEntries];
      const s = summarizePayments(bill.total, payments);
      await tx.bill.update({
        where: { id: billId },
        data: {
          returnCredit: round2(bill.returnCredit + plan.returnCreditDelta),
          refundedAmount: round2(bill.refundedAmount + plan.refundTotal),
          payments: payments as unknown as Prisma.InputJsonValue,
          amountPaid: s.amountPaid,
          amountDue: plan.dueAfter,
          paymentStatus: plan.statusAfter,
          primaryPaymentMode: s.primaryPaymentMode,
          ...paymentColumns(payments, plan.dueAfter),
          ...(plan.dueAfter > 0 ? {} : { dueDate: null }),
        },
      });
      return { id: created.id, returnNo, plan, stockChanges };
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
}
