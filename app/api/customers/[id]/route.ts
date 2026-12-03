import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { findByNameAndMobile, parseCustomerBody } from "@/lib/customers";
import { requirePermission } from "@/lib/session";
import { hideDeletedLink } from "@/lib/softDelete";
import { readBody, customerSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("view_customers", "create_bills", "edit_bills");
  const id = parseId(params.id);
  // the reminder settings are read while the customer is being loaded
  const settingsQuery = prisma.shopSettings.findUnique({ where: { id: 1 }, select: { annualReminderEnabled: true, annualReminderDays: true } });
  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    include: {
      bills: { where: { type: "BILL", deletedAt: null }, orderBy: { date: "desc" }, include: { prescriptions: { where: { deletedAt: null }, select: { id: true }, take: 1 } } },
      prescriptions: {
        where: { deletedAt: null },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        include: { linkedBill: { select: { id: true, billNo: true, deletedAt: true } } },
      },
    },
  });
  if (!customer) throw new HttpError(404, "Customer not found");
  // Last visit = their latest bill; the next annual reminder is due `days` after it
  const last = customer.bills.find((b) => b.type === "BILL")?.date ?? null; // bills are newest first
  const settings = await settingsQuery;
  // the other customers on the same number (family / friends who share one phone)
  const sameNumber = await prisma.customer.findMany({ where: { mobile: customer.mobile, deletedAt: null, NOT: { id } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const days = settings?.annualReminderDays ?? 365;
  return ok({
    ...customer,
    prescriptions: customer.prescriptions.map(hideDeletedLink),
    lastVisit: last,
    sameNumber,
    reminder: { enabled: settings?.annualReminderEnabled ?? true, days, nextDate: last ? new Date(last.getTime() + days * 86_400_000) : null },
  });
});

// Edit / delete: Super Admin and Manager only.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("edit_customers");
  const id = parseId(params.id);
  const data = parseCustomerBody(await readBody(req, customerSchema));
  const existing = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new HttpError(404, "Customer not found");
  const dup = await findByNameAndMobile(prisma, data.name, data.mobile, id);
  if (dup) throw new HttpError(409, `${dup.name} is already registered on this number. Use a different name for another person on the same number.`);
  const customer = await prisma.customer.update({ where: { id }, data });
  return ok(customer);
});

// Delete: the customer goes to the Recycle Bin (soft delete) together with their prescriptions; restoring the customer brings the
// prescriptions back. Their bills stay (they then show "Deleted Customer"). The mobile number is renamed so it can be registered
// again; restoring puts it back (if nobody else has taken it meanwhile). A customer who has prescriptions is only deleted when the
// caller confirms with ?deletePrescriptions=true (the app asks first; see GET /api/customers/[id]/delete-preview).
export const DELETE = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("delete_customers");
  const id = parseId(params.id);
  const existing = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new HttpError(404, "Customer not found");
  const confirmed = new URL(req.url).searchParams.get("deletePrescriptions") === "true";
  const moved = await prisma.$transaction(async (tx) => {
    const count = await tx.prescription.count({ where: { customerId: id } });
    if (count > 0 && !confirmed) throw new HttpError(409, `${existing.name} has ${count} prescription(s). Deleting the customer also moves them to the Recycle Bin; confirm to continue.`);
    // Same timestamp on the customer and its prescriptions: that is how a restore knows which prescriptions went with the customer.
    const at = new Date();
    const { count: prescriptionsDeleted } = await tx.prescription.updateMany({ where: { customerId: id, deletedAt: null }, data: { deletedAt: at } });
    await tx.customer.update({ where: { id }, data: { deletedAt: at, mobile: `${existing.mobile}#deleted-${id}` } });
    return prescriptionsDeleted;
  });
  return ok({ deleted: true, prescriptionsDeleted: moved });
});
