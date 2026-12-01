import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, readJson, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { parsePaymentEntry, paymentColumns } from "@/lib/billPayments";
import { dayStart, toDateStr } from "@/lib/dates";
import { isDateStr } from "@/lib/http";
import { isSuperAdmin } from "@/lib/roles";
import { stripCost } from "@/lib/profit";
import { readPayments, round2, summarizePayments } from "@/lib/payments";
import { formatMoney } from "@/lib/format";

// Record an additional payment (collecting a due amount later). All roles; branch staff only on their own bills.
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const body = await readJson(req);
  // paidAt (YYYY-MM-DD, optional): when the money really came in. Today = now; an earlier day = noon of that day.
  const now = new Date();
  let paidAt = now;
  if (typeof body.paidAt === "string" && body.paidAt.trim() !== "") {
    const d = body.paidAt.trim().slice(0, 10);
    if (!isDateStr(d)) throw new HttpError(400, "Invalid payment date");
    if (d > toDateStr(now)) throw new HttpError(400, "The payment date can't be in the future");
    if (d !== toDateStr(now)) paidAt = new Date(dayStart(d).getTime() + 12 * 3600_000);
  }
  const entry = parsePaymentEntry(body, "Payment", paidAt);

  const target = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, select: { id: true, type: true } });
  if (!target) throw new HttpError(404, "Bill not found");
  if (target.type === "QUOTATION") throw new HttpError(400, "A quotation takes no payment. Convert it to a bill first.");

  const bill = await prisma.$transaction(async (tx) => {
    // Lock the bill so two people recording payments at once can't overwrite each other.
    await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id} FOR UPDATE`;
    const fresh = await tx.bill.findUniqueOrThrow({ where: { id } });
    const due = round2(fresh.total - fresh.amountPaid);
    if (due <= 0) throw new HttpError(400, "This bill is already fully paid");
    if (Math.round(entry.amount * 100) > Math.round(due * 100)) {
      throw new HttpError(400, `Amount is more than the due amount (${formatMoney(due)})`);
    }
    const payments = [...readPayments(fresh.payments), entry];
    const s = summarizePayments(fresh.total, payments);
    return tx.bill.update({
      where: { id },
      data: {
        payments: payments as unknown as Prisma.InputJsonValue,
        amountPaid: s.amountPaid,
        amountDue: s.amountDue,
        paymentStatus: s.paymentStatus,
        primaryPaymentMode: s.primaryPaymentMode,
        ...paymentColumns(payments, s.amountDue),
        dueDate: s.amountDue > 0 ? fresh.dueDate : null, // nothing left to wait for
      },
      include: billInclude,
    });
  });
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)), 201);
});
