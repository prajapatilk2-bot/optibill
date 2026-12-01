import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { parseCustomerBody } from "@/lib/customers";
import { isScoped, requireUser, scopeFilter } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const scope = scopeFilter(user);
  const customer = await prisma.customer.findFirst({
    where: { id, ...scope, deletedAt: null },
    include: {
      subStore: { select: { name: true } },
      bills: { where: { type: "BILL", ...scope }, orderBy: { date: "desc" }, include: { prescriptions: { select: { id: true }, take: 1 } } },
      prescriptions: {
        where: scope,
        orderBy: [{ date: "desc" }, { id: "desc" }],
        include: { linkedBill: { select: { id: true, billNo: true } } },
      },
    },
  });
  if (!customer) throw new HttpError(404, "Customer not found");
  return ok(customer);
});

// Edit / delete: Super Admin and Manager only.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const data = parseCustomerBody(await readJson(req));
  const existing = await prisma.customer.findFirst({ where: { id, ...scopeFilter(user), deletedAt: null } });
  if (!existing) throw new HttpError(404, "Customer not found");
  const dup = await prisma.customer.findFirst({ where: { mobile: data.mobile, NOT: { id } } });
  if (dup) {
    const visible = !isScoped(user) || dup.subStoreId === user.subStoreId;
    throw new HttpError(409, visible ? `Mobile already registered to ${dup.name}` : "This mobile number is already registered at another location");
  }
  const customer = await prisma.customer.update({ where: { id }, data });
  return ok(customer);
});

// Soft delete: the customer disappears from the app, their bills / prescriptions stay (bills then show "Deleted Customer").
// The mobile number is renamed so it can be registered again (it must stay unique).
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const existing = await prisma.customer.findFirst({ where: { id, ...scopeFilter(user), deletedAt: null } });
  if (!existing) throw new HttpError(404, "Customer not found");
  await prisma.customer.update({ where: { id }, data: { deletedAt: new Date(), mobile: `${existing.mobile}#deleted-${id}` } });
  return ok({ deleted: true });
});
