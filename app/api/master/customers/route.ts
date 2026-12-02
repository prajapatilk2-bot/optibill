import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { cityFromAddress, masterRateLimit, requireMasterKey } from "@/lib/masterAccess";

export const dynamic = "force-dynamic";

// GET /api/master/customers: this shop's customer base for the vendor's master panel (analytics). Header X-Master-Key must equal this
// deployment's LICENSE_KEY (else 403). One request per minute per caller IP. Only the fields below are returned: no prescriptions,
// no bill items, no notes, no address (the city is worked out from it).
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const GET = handle(async (req: Request) => {
  requireMasterKey(req);
  masterRateLimit(req, "customers", 1);
  const [customers, sums] = await Promise.all([
    prisma.customer.findMany({ where: { deletedAt: null }, select: { id: true, name: true, mobile: true, gender: true, dob: true, address: true, createdAt: true }, orderBy: { id: "asc" } }),
    prisma.bill.groupBy({
      by: ["customerId"],
      where: { type: "BILL", customerId: { not: null } }, // deleted bills are left out by the soft-delete filter
      _count: { _all: true },
      _sum: { total: true, amountPaid: true, amountDue: true },
      _max: { date: true },
    }),
  ]);
  const byId = new Map(sums.map((s) => [s.customerId, s]));
  return ok(
    customers.map((c) => {
      const s = byId.get(c.id);
      return {
        id: c.id,
        name: c.name,
        phone: c.mobile,
        email: null, // customers have no email address in OptiBill
        city: cityFromAddress(c.address),
        gender: c.gender,
        dob: c.dob, // for the age
        totalBilled: r2(s?._sum.total ?? 0),
        totalPaid: r2(s?._sum.amountPaid ?? 0),
        totalDue: r2(s?._sum.amountDue ?? 0),
        lastBillDate: s?._max.date ? s._max.date.toISOString() : null,
        billCount: s?._count._all ?? 0,
        createdAt: c.createdAt.toISOString(),
      };
    })
  );
});
