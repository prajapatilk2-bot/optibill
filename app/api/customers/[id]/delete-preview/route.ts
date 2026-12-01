import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

// What deleting this customer would also remove: the number of their prescriptions (shown in the confirmation dialog).
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const customer = await prisma.customer.findFirst({ where: { id, ...scopeFilter(user), deletedAt: null }, select: { id: true, name: true } });
  if (!customer) throw new HttpError(404, "Customer not found");
  const prescriptionCount = await prisma.prescription.count({ where: { customerId: id } });
  return ok({ id: customer.id, name: customer.name, prescriptionCount });
});
