import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { parsePrescriptionBody } from "@/lib/prescriptions";
import { requireUser, requirePermission } from "@/lib/session";
import { hideDeletedLink } from "@/lib/softDelete";
import { readBody, prescriptionSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const p = await prisma.prescription.findFirst({
    where: { id },
    include: {
      linkedBill: { select: { id: true, billNo: true, date: true, total: true, deletedAt: true } },
      customer: { select: { id: true, name: true, mobile: true, dob: true, gender: true } },
    },
  });
  if (!p) throw new HttpError(404, "Prescription not found");
  return ok(hideDeletedLink(p));
});

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const existing = await prisma.prescription.findFirst({ where: { id } });
  if (!existing) throw new HttpError(404, "Prescription not found");
  const { data } = await parsePrescriptionBody(await readBody(req, prescriptionSchema));
  const updated = await prisma.prescription.update({ where: { id }, data: data as Prisma.PrescriptionUncheckedUpdateInput });
  return ok(updated);
});

// Delete one prescription: Super Admin and Manager only. It goes to the Recycle Bin (restorable for 30 days).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("delete_customers");
  const id = parseId(params.id);
  const existing = await prisma.prescription.findFirst({ where: { id }, select: { id: true } });
  if (!existing) throw new HttpError(404, "Prescription not found");
  await prisma.prescription.update({ where: { id }, data: { deletedAt: new Date() } });
  return ok({ deleted: true });
});
