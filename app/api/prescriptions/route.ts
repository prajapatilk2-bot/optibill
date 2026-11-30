import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, readJson } from "@/lib/http";
import { parsePrescriptionBody } from "@/lib/prescriptions";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const search = req.nextUrl.searchParams.get("search")?.trim();
  const where: Prisma.PrescriptionWhereInput = { ...scopeFilter(user) };
  if (search) {
    where.OR = [{ name: { contains: search, mode: "insensitive" } }, { mobile: { contains: search, mode: "insensitive" } }];
  }
  const list = await prisma.prescription.findMany({
    where,
    include: { subStore: { select: { name: true } } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: 500,
  });
  return ok(list);
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { data, customerSubStoreId } = await parsePrescriptionBody(await readJson(req), user);
  const subStoreId = isScoped(user) ? user.subStoreId : customerSubStoreId;
  const created = await prisma.prescription.create({ data: { ...data, subStoreId } });
  return ok(created, 201);
});
