import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, round2 } from "@/lib/http";
import { buildBillWhere } from "@/lib/bills";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

// Stat cards for the top of the billing list. Same filters as GET /api/bills, so they follow the filters.
export const GET = handle(async (req: NextRequest) => {
  const user = await requirePermission("view_bills");
  const where = { ...buildBillWhere(req, user), type: "BILL" }; // quotations are not orders
  const [pending, outstanding] = await Promise.all([
    // AND, not a spread: when the list is filtered by an order status, that filter must stay in force (a spread would replace it)
    prisma.bill.count({ where: { AND: [where, { orderStatus: { not: "DELIVERED" } }] } }),
    prisma.bill.aggregate({ where: { ...where, amountDue: { gt: 0 } }, _sum: { amountDue: true }, _count: { _all: true } }),
  ]);
  return ok({
    pendingOrders: pending,
    outstandingBalance: round2(outstanding._sum.amountDue ?? 0),
    billsWithDue: outstanding._count._all,
  });
});
