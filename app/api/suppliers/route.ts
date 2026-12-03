import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { parseSupplierBody } from "@/lib/purchases";
import { readBody, supplierSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// Suppliers (Super Admin / Manager). ?search= matches name, phone, GSTIN and city; ?active=1 hides deactivated ones.
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("view_purchases");
  const search = req.nextUrl.searchParams.get("search")?.trim();
  const where: Prisma.SupplierWhereInput = {};
  if (req.nextUrl.searchParams.get("active") === "1") where.isActive = true;
  if (search) {
    where.OR = ["name", "phone", "gstin", "city"].map((f) => ({ [f]: { contains: search, mode: "insensitive" } }));
  }
  const suppliers = await prisma.supplier.findMany({
    where,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    take: 1000,
    include: { _count: { select: { purchases: { where: { deletedAt: null } } } } },
  });
  return ok(suppliers.map(({ _count, ...s }) => ({ ...s, purchaseCount: _count.purchases })));
});

export const POST = handle(async (req: Request) => {
  await requirePermission("edit_purchases");
  const supplier = await prisma.supplier.create({ data: parseSupplierBody(await readBody(req, supplierSchema)) });
  return ok(supplier, 201);
});
