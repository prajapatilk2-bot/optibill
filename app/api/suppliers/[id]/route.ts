import { prisma } from "@/lib/db";
import { handle, ok, round2, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { parseSupplierBody } from "@/lib/purchases";
import { readBody, supplierSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// One supplier with all their purchases, plus the totals: money spent and the GST paid (input tax credit).
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("view_purchases");
  const supplier = await prisma.supplier.findUnique({
    where: { id: params.id },
    include: { purchases: { where: { deletedAt: null }, orderBy: { invoiceDate: "desc" }, include: { _count: { select: { items: true } } } } },
  });
  if (!supplier) throw new HttpError(404, "Supplier not found");
  const { purchases, ...s } = supplier;
  return ok({
    ...s,
    purchases: purchases.map(({ _count, ...p }) => ({ ...p, itemCount: _count.items })),
    totals: {
      count: purchases.length,
      spent: round2(purchases.reduce((t, p) => t + p.totalAmount, 0)),
      gst: round2(purchases.reduce((t, p) => t + p.totalGst, 0)),
    },
  });
});

// Edit the details, or { isActive } alone to deactivate / reactivate (suppliers are never deleted, to keep the purchase history).
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requirePermission("edit_purchases");
  const body = await readBody(req, supplierSchema.partial());
  if (!(await prisma.supplier.findUnique({ where: { id: params.id } }))) throw new HttpError(404, "Supplier not found");
  const data = "name" in body ? parseSupplierBody(body) : {};
  const supplier = await prisma.supplier.update({
    where: { id: params.id },
    data: { ...data, ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}) },
  });
  return ok(supplier);
});
