import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, okCached, HttpError } from "@/lib/http";
import { findByNameAndMobile, parseCustomerBody } from "@/lib/customers";
import { requirePermission } from "@/lib/session";
import { readBody, customerSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requirePermission("view_customers", "create_bills", "edit_bills");
  const search = req.nextUrl.searchParams.get("search")?.trim();
  const limit = Number(req.nextUrl.searchParams.get("limit")) || undefined;
  const where: Prisma.CustomerWhereInput = { deletedAt: null };
  if (search) {
    where.OR = [{ name: { contains: search, mode: "insensitive" } }, { mobile: { contains: search, mode: "insensitive" } }];
  }
  const customers = await prisma.customer.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit ? Math.min(limit, 100) : 500,
  });
  // Several customers can share one number (family, friends): each row says how many OTHER customers are on its number
  const shared = customers.length > 0 ? await prisma.customer.groupBy({ by: ["mobile"], where: { deletedAt: null, mobile: { in: [...new Set(customers.map((c) => c.mobile))] } }, _count: { _all: true } }) : [];
  const onNumber = new Map(shared.map((s) => [s.mobile, s._count._all]));
  const withShared = customers.map((c) => ({ ...c, sameNumber: Math.max(0, (onNumber.get(c.mobile) ?? 1) - 1) }));
  // ?withStats=true adds billCount / totalSpent (real bills only), used by the CSV export
  if (req.nextUrl.searchParams.get("withStats") === "true" && customers.length > 0) {
    const sums = await prisma.bill.groupBy({ by: ["customerId"], where: { type: "BILL", customerId: { in: customers.map((c) => c.id) } }, _count: { _all: true }, _sum: { total: true } });
    const byId = new Map(sums.map((s) => [s.customerId, s]));
    return okCached(withShared.map((c) => ({ ...c, billCount: byId.get(c.id)?._count._all ?? 0, totalSpent: Math.round((byId.get(c.id)?._sum.total ?? 0) * 100) / 100 })));
  }
  return okCached(withShared);
});

export const POST = handle(async (req: Request) => {
  await requirePermission("edit_customers", "create_bills");
  const data = parseCustomerBody(await readBody(req, customerSchema));
  const dup = await findByNameAndMobile(prisma, data.name, data.mobile);
  if (dup) throw new HttpError(409, `${dup.name} is already registered on this number. Use a different name for another person on the same number.`);
  const customer = await prisma.customer.create({ data });
  return ok(customer, 201);
});
