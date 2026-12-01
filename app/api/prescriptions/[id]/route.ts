import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { parsePrescriptionBody } from "@/lib/prescriptions";
import { requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const p = await prisma.prescription.findFirst({
    where: { id, ...scopeFilter(user) },
    include: {
      linkedBill: { select: { id: true, billNo: true, date: true, total: true } },
      customer: { select: { id: true, name: true, mobile: true, dob: true, gender: true } },
    },
  });
  if (!p) throw new HttpError(404, "Prescription not found");
  return ok(p);
});

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const existing = await prisma.prescription.findFirst({ where: { id, ...scopeFilter(user) } });
  if (!existing) throw new HttpError(404, "Prescription not found");
  const { data } = await parsePrescriptionBody(await readJson(req), user);
  const updated = await prisma.prescription.update({ where: { id }, data: data as Prisma.PrescriptionUncheckedUpdateInput });
  return ok(updated);
});

// Delete one prescription: Super Admin and Manager only (a branch manager only reaches their own branch's).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const existing = await prisma.prescription.findFirst({ where: { id, ...scopeFilter(user) }, select: { id: true } });
  if (!existing) throw new HttpError(404, "Prescription not found");
  await prisma.prescription.delete({ where: { id } });
  return ok({ deleted: true });
});
