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
  // Last visit = their latest bill; the next annual reminder is due `days` after it
  const last = customer.bills.find((b) => b.type === "BILL")?.date ?? null; // bills are newest first
  const settings = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { annualReminderEnabled: true, annualReminderDays: true } });
  const days = settings?.annualReminderDays ?? 365;
  return ok({
    ...customer,
    lastVisit: last,
    reminder: { enabled: settings?.annualReminderEnabled ?? true, days, nextDate: last ? new Date(last.getTime() + days * 86_400_000) : null },
  });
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

// Delete: the customer disappears from the app (soft delete) and their prescriptions are deleted for good with them.
// Their bills stay (they then show "Deleted Customer"). The mobile number is renamed so it can be registered again.
// Because prescriptions can't be recovered, a customer who has some is only deleted when the caller confirms with
// ?deletePrescriptions=true (the app asks the user first; see GET /api/customers/[id]/delete-preview).
export const DELETE = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser("SUPER_ADMIN", "MANAGER");
  const id = parseId(params.id);
  const existing = await prisma.customer.findFirst({ where: { id, ...scopeFilter(user), deletedAt: null } });
  if (!existing) throw new HttpError(404, "Customer not found");
  const confirmed = new URL(req.url).searchParams.get("deletePrescriptions") === "true";
  const deleted = await prisma.$transaction(async (tx) => {
    const count = await tx.prescription.count({ where: { customerId: id } });
    if (count > 0 && !confirmed) throw new HttpError(409, `${existing.name} has ${count} prescription(s). Deleting the customer also permanently deletes them; confirm to continue.`);
    // The customer row is only soft-deleted (so the database cascade never fires): remove the prescriptions explicitly.
    const { count: prescriptionsDeleted } = await tx.prescription.deleteMany({ where: { customerId: id } });
    await tx.customer.update({ where: { id }, data: { deletedAt: new Date(), mobile: `${existing.mobile}#deleted-${id}` } });
    return prescriptionsDeleted;
  });
  return ok({ deleted: true, prescriptionsDeleted: deleted });
});
