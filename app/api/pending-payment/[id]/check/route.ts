import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// PUBLIC — polled by the customer's /pay/<id> page every 3 seconds.
// Returns only the status, amount, and confirmedVia — nothing private.
// The id is a random cuid (22+ chars, not guessable), so there is nothing to protect beyond the obscurity of the id itself.
//
// The /pay page uses this to auto-show "Payment confirmed!" when the shop confirms
// (manually or via WhatsApp bank alert), without the customer having to tap anything.
// This mirrors how restaurant / business QR payment pages work: the page polls and
// flips to "paid" the moment the shop-side confirmation lands.
//
// Responses:
//   200 { status: "pending" | "shop_verified" | "linked" | "expired", amount, confirmedVia }
//   404 { error: "Not found" }
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!/^[a-z0-9]{20,40}$/i.test(params.id)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const row = await prisma.pendingPayment.findUnique({
    where: { id: params.id },
    select: { status: true, amount: true, confirmedVia: true, expiresAt: true },
  });
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });

  // treat overdue pending as expired (same logic as the shop-side status endpoint)
  const status = row.status === "pending" && row.expiresAt.getTime() < Date.now() ? "expired" : row.status;

  return Response.json(
    { status, amount: row.amount, confirmedVia: row.confirmedVia },
    { headers: { "Cache-Control": "no-store" } },
  );
}
