import { Prisma } from "@prisma/client";
import { HttpError } from "@/lib/http";
import { addBillPaymentTx } from "@/lib/billPayments";
import { upiReference } from "@/lib/balance";

/**
 * The shop has checked and the customer's balance payment is real: a normal payment is added to the bill (UPI for an online payment,
 * Cash for money collected at the shop / on delivery), exactly like recording a payment by hand, and the claim becomes CONFIRMED.
 * The amount is the balance that was read from the bill when the customer asked, reduced to what is still due if the bill changed.
 * Only ever called from a signed-in shop action: nothing here is reachable from the public tracking page.
 */
export async function confirmBalanceTx(tx: Prisma.TransactionClient, billId: number): Promise<number> {
  const b = await tx.bill.findFirst({ where: { id: billId } });
  if (!b) throw new HttpError(404, "Bill not found");
  if (b.balancePaymentStatus !== "PENDING") throw new HttpError(409, "There is no balance payment waiting for confirmation");
  const online = b.balancePaymentMethod === "UPI";
  const amount = b.balancePaymentAmount ?? b.amountDue;
  const ref = upiReference(b.billNo, { balance: true, delivery: b.balancePaidWithDelivery });
  // One payment record, exactly like adding a payment by hand; an online one also carries its reference and the tracking-link mark
  const before = b.amountPaid;
  const updated = await addBillPaymentTx(
    tx,
    billId,
    {
      mode: online ? "UPI" : "Cash",
      amount,
      note: online ? `Paid via UPI (tracking link) - Ref: ${ref}` : b.balancePaymentMethod === "COD" ? "Balance collected on delivery" : "Balance collected at the shop",
      paidAt: new Date().toISOString(),
      ...(b.balancePaymentMethod === "COD" ? { channel: "cod" as const } : {}),
      source: online ? ("tracking_link" as const) : ("manual" as const), // cash collected at the shop / on delivery is a normal manual payment
      ...(online ? { ref, ...(b.balancePaymentAt ? { claimedAt: b.balancePaymentAt.toISOString() } : {}) } : {}),
    },
    { capToDue: true }
  );
  await tx.bill.update({ where: { id: billId }, data: { balancePaymentStatus: "CONFIRMED" } });
  return updated ? Math.round((updated.amountPaid - before) * 100) / 100 : 0; // what was really received (capped to what was due)
}

/** "Not received": the customer's UPI claim is rejected. (They can pay again from the tracking page.) */
export async function rejectBalanceTx(tx: Prisma.TransactionClient, billId: number): Promise<void> {
  const b = await tx.bill.findFirst({ where: { id: billId }, select: { balancePaymentStatus: true } });
  if (!b) throw new HttpError(404, "Bill not found");
  if (b.balancePaymentStatus !== "PENDING") throw new HttpError(409, "There is no balance payment waiting for confirmation");
  await tx.bill.update({ where: { id: billId }, data: { balancePaymentStatus: "REJECTED", balancePaidWithDelivery: false } });
}
