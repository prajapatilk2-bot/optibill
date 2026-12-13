import { handle, ok, HttpError } from "@/lib/http";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/membershipPlans";

export const dynamic = "force-dynamic";

// GET /api/memberships — sold memberships, newest first (manager+): who, which plan, valid till, how many times used
export const GET = handle(async () => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not authenticated");
  if (!canManage(user.role)) throw new HttpError(403, "Only managers and owners can see sold memberships");
  const rows = await prisma.customerMembership.findMany({
    where: { soldBill: { is: { deletedAt: null } } },
    orderBy: { id: "desc" },
    take: 300,
    include: { soldBill: { select: { billNo: true } }, _count: { select: { redemptions: { where: { bill: { is: { deletedAt: null } } } } } } },
  });
  return ok(rows.map((m) => ({ id: m.id, planName: m.planName, customerName: m.customerName, mobile: m.mobile, price: m.price, startsAt: m.startsAt, endsAt: m.endsAt, status: m.status, maxUses: m.maxUses, usesCount: m._count.redemptions, soldBillNo: m.soldBill?.billNo ?? null })));
});
