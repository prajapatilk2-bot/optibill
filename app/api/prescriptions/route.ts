import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, HttpError } from "@/lib/http";
import { parsePrescriptionBody } from "@/lib/prescriptions";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

// Query: customerId, search (name / mobile), limit (default 500, max 500), page (1-based). Newest exam first.
// Branch staff only ever get their own branch's prescriptions (scopeFilter).
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const sp = req.nextUrl.searchParams;
  const where: Prisma.PrescriptionWhereInput = { ...scopeFilter(user) };
  const customerId = sp.get("customerId");
  if (customerId) {
    if (!Number.isInteger(Number(customerId))) throw new HttpError(400, "Invalid customer");
    where.customerId = Number(customerId);
  }
  const search = sp.get("search")?.trim();
  if (search) where.OR = [{ name: { contains: search, mode: "insensitive" } }, { mobile: { contains: search, mode: "insensitive" } }];
  const limit = Math.min(500, Math.max(1, Math.floor(Number(sp.get("limit"))) || 500));
  const page = Math.max(1, Math.floor(Number(sp.get("page"))) || 1);
  const list = await prisma.prescription.findMany({
    where,
    include: { subStore: { select: { name: true } }, linkedBill: { select: { id: true, billNo: true } } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: limit,
    skip: (page - 1) * limit,
  });
  return ok(list);
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { data, customerSubStoreId } = await parsePrescriptionBody(await readJson(req), user);
  const subStoreId = isScoped(user) ? user.subStoreId : customerSubStoreId;
  const created = await prisma.prescription.create({ data: { ...(data as Prisma.PrescriptionUncheckedCreateInput), subStoreId } });
  return ok(created, 201);
});
