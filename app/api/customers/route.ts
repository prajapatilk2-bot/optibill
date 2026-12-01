import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, okCached, readJson, HttpError } from "@/lib/http";
import { parseCustomerBody } from "@/lib/customers";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const search = req.nextUrl.searchParams.get("search")?.trim();
  const limit = Number(req.nextUrl.searchParams.get("limit")) || undefined;
  const where: Prisma.CustomerWhereInput = { ...scopeFilter(user), deletedAt: null };
  if (search) {
    where.OR = [{ name: { contains: search, mode: "insensitive" } }, { mobile: { contains: search, mode: "insensitive" } }];
  }
  const customers = await prisma.customer.findMany({
    where,
    include: { subStore: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: limit ? Math.min(limit, 100) : 500,
  });
  // ?withStats=true adds billCount / totalSpent (real bills only), used by the CSV export
  if (req.nextUrl.searchParams.get("withStats") === "true" && customers.length > 0) {
    const sums = await prisma.bill.groupBy({ by: ["customerId"], where: { type: "BILL", customerId: { in: customers.map((c) => c.id) } }, _count: { _all: true }, _sum: { total: true } });
    const byId = new Map(sums.map((s) => [s.customerId, s]));
    return okCached(customers.map((c) => ({ ...c, billCount: byId.get(c.id)?._count._all ?? 0, totalSpent: Math.round((byId.get(c.id)?._sum.total ?? 0) * 100) / 100 })));
  }
  return okCached(customers);
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const data = parseCustomerBody(await readJson(req));
  const dup = await prisma.customer.findUnique({ where: { mobile: data.mobile } });
  if (dup) {
    // Branch staff must not learn who a customer of another branch is.
    const visible = !isScoped(user) || dup.subStoreId === user.subStoreId;
    throw new HttpError(409, visible ? `Mobile already registered to ${dup.name}` : "This mobile number is already registered at another location");
  }
  const customer = await prisma.customer.create({ data: { ...data, subStoreId: isScoped(user) ? user.subStoreId : null } });
  return ok(customer, 201);
});
