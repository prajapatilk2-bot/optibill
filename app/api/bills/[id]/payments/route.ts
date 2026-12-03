import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { addBillPaymentTx, parsePaymentEntry } from "@/lib/billPayments";
import { dayStart, toDateStr } from "@/lib/dates";
import { isDateStr } from "@/lib/http";
import { isSuperAdmin } from "@/lib/roles";
import { stripCost } from "@/lib/profit";
import { readBody, paymentSchema } from "@/lib/schemas";

// Record an additional payment (collecting a due amount later). All roles.
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_bills", "create_bills");
  const id = parseId(params.id);
  const body = await readBody(req, paymentSchema);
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

  const target = await prisma.bill.findFirst({ where: { id }, select: { id: true, type: true } });
  if (!target) throw new HttpError(404, "Bill not found");
  if (target.type === "QUOTATION") throw new HttpError(400, "A quotation takes no payment. Convert it to a bill first.");

  const bill = await prisma.$transaction(async (tx) => {
    await addBillPaymentTx(tx, id, entry);
    // a balance payment the customer announced on the tracking page is settled by this payment once nothing is due any more
    await tx.bill.updateMany({ where: { id, amountDue: { lte: 0 }, balancePaymentStatus: "PENDING" }, data: { balancePaymentStatus: "CONFIRMED" } });
    return tx.bill.findUniqueOrThrow({ where: { id }, include: billInclude });
  });
  return ok(stripCost(maskDeletedCustomer(bill), isSuperAdmin(user.role)), 201);
});
