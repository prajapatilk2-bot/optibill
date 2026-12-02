import { prisma } from "@/lib/db";
import { handle, ok, parseId } from "@/lib/http";
import { masterRateLimit, requireMasterKey } from "@/lib/masterAccess";

export const dynamic = "force-dynamic";

// GET /api/master/customers/{id}/bills: that customer's last 3 bills (number, date, amounts: no items, no prescriptions). Same key as
// /api/master/customers; up to 30 requests a minute per caller IP.
export const GET = handle(async (req: Request, { params }: { params: { id: string } }) => {
  requireMasterKey(req);
  masterRateLimit(req, "bills", 30);
  const id = parseId(params.id);
  const bills = await prisma.bill.findMany({
    where: { customerId: id, type: "BILL" },
    orderBy: { date: "desc" },
    take: 3,
    select: { id: true, billNo: true, date: true, total: true, amountPaid: true, amountDue: true, paymentStatus: true },
  });
  return ok(bills.map((b) => ({ ...b, date: b.date.toISOString() })));
});
