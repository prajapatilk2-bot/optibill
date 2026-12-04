import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { isTrackingToken } from "@/lib/tracking";

export const dynamic = "force-dynamic";

// PUBLIC — polled by BalancePaymentCard on the tracking page every 3 seconds while the customer is waiting.
// Returns only the balance payment status and amount — nothing private.
// The token is already in the customer's tracking URL, so no extra secret is needed.
//
// When the shop confirms the balance payment (via "Mark Balance Paid" on the billing page), the status
// changes to "CONFIRMED" and the tracking page auto-flips to "✅ Payment confirmed!" without the customer
// needing to reload — the same auto-detection behaviour as the advance /pay/<id> page.
//
// Responses:
//   200 { balancePaymentStatus: "PENDING"|"CONFIRMED"|"REJECTED"|null, amountDue, balancePaymentAmount }
//   404 { error: "Not found" }
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  if (!isTrackingToken(params.token)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const bill = await prisma.bill.findUnique({
    where: { trackingToken: params.token.toLowerCase() },
    select: { balancePaymentStatus: true, amountDue: true, balancePaymentAmount: true },
  });
  if (!bill) return Response.json({ error: "Not found" }, { status: 404 });

  return Response.json(
    {
      balancePaymentStatus: bill.balancePaymentStatus,
      amountDue: bill.amountDue,
      balancePaymentAmount: bill.balancePaymentAmount,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
