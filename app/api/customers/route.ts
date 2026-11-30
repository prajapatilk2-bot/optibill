import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, HttpError } from "@/lib/http";
import { parseCustomerBody } from "@/lib/customers";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const search = req.nextUrl.searchParams.get("search")?.trim();
  const limit = Number(req.nextUrl.searchParams.get("limit")) || undefined;
  const customers = await prisma.customer.findMany({
    where: search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { mobile: { contains: search, mode: "insensitive" } }] } : undefined,
    orderBy: { createdAt: "desc" },
    take: limit ? Math.min(limit, 100) : 500,
  });
  return ok(customers);
});

export const POST = handle(async (req: Request) => {
  const data = parseCustomerBody(await readJson(req));
  const dup = await prisma.customer.findUnique({ where: { mobile: data.mobile } });
  if (dup) throw new HttpError(409, `Mobile already registered to ${dup.name}`);
  const customer = await prisma.customer.create({ data });
  return ok(customer, 201);
});
