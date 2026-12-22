import { waitUntil } from "@vercel/functions";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { createReturn, loadReturnable, returnSchema } from "@/lib/returns";
import { prisma } from "@/lib/db";
import { checkMultipleLowStockAlerts } from "@/lib/stockAlerts";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

// Returns, refunds and exchanges move money: the owner, and anyone the owner gave the "Returns, Refunds & Exchanges" permission (managers have it by default).
async function who() {
  const user = await requireUser();
  if (!hasPermission(user, "manage_returns")) throw new HttpError(403, "You do not have permission to handle returns and refunds");
  return user;
}

// GET /api/bills/:id/returns — what can still be returned on this bill, its money, and the returns already made
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await who();
  const { bill, lines, returns } = await loadReturnable(prisma, parseId(params.id));
  if (bill.deletedAt) throw new HttpError(404, "Bill not found");
  return ok({
    bill: { id: bill.id, billNo: bill.billNo, date: bill.date, customerName: bill.customerName, customerMobile: bill.customerMobile, total: bill.total, amountPaid: bill.amountPaid, amountDue: bill.amountDue, returnCredit: bill.returnCredit, refundedAmount: bill.refundedAmount },
    lines,
    returns,
  });
});

// POST /api/bills/:id/returns — record a return / refund / exchange
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await who();
  rateLimit(req, "return", 30, 3600_000, user.id);
  const body = await req.json().catch(() => null);
  const parsed = returnSchema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "Please check the return details and try again");
  const input = parsed.data;
  const r = await createReturn(parseId(params.id), input, user);
  if (r.stockChanges.length) waitUntil(checkMultipleLowStockAlerts(r.stockChanges)); // WhatsApp the owner if an exchange took a line down to its alert level
  return ok({ id: r.id, returnNo: r.returnNo, duplicate: r.duplicate === true });
});
