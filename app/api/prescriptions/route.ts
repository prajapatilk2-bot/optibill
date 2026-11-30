import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, readJson } from "@/lib/http";
import { parsePrescriptionBody } from "@/lib/prescriptions";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const search = req.nextUrl.searchParams.get("search")?.trim();
  const list = await prisma.prescription.findMany({
    where: search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { mobile: { contains: search, mode: "insensitive" } }] } : undefined,
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: 500,
  });
  return ok(list);
});

export const POST = handle(async (req: Request) => {
  const data = await parsePrescriptionBody(await readJson(req));
  const created = await prisma.prescription.create({ data });
  return ok(created, 201);
});
