import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { parsePrescriptionBody } from "@/lib/prescriptions";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const id = parseId(params.id);
  const p = await prisma.prescription.findUnique({ where: { id } });
  if (!p) throw new HttpError(404, "Prescription not found");
  return ok(p);
});

export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const id = parseId(params.id);
  const existing = await prisma.prescription.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Prescription not found");
  const data = await parsePrescriptionBody(await readJson(req));
  const updated = await prisma.prescription.update({ where: { id }, data });
  return ok(updated);
});
