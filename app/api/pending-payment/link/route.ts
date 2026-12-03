import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { readBody, pendingPaymentLinkSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// POST /api/pending-payment/link { sessionKey, billId }: the bill was saved, so the advance payment(s) of that billing screen are tied to it (an audit
// trail: status "linked", billId set). Requests that expired are left as they are.
export const POST = handle(async (req: Request) => {
  await requirePermission("create_bills", "edit_bills");
  const body = await readBody(req, pendingPaymentLinkSchema);
  const key = String(body.sessionKey);
  if (!/^[A-Za-z0-9]{6,40}$/.test(key)) throw new HttpError(400, "Invalid session key");
  const billId = Number(body.billId);
  if (!(await prisma.bill.findFirst({ where: { id: billId }, select: { id: true } }))) throw new HttpError(404, "Bill not found");
  const r = await prisma.pendingPayment.updateMany({ where: { sessionKey: key, billId: null, status: { in: ["pending", "shop_verified"] } }, data: { billId, status: "linked" } });
  return ok({ linked: r.count });
});
