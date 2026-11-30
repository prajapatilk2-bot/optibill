import { prisma } from "@/lib/db";
import { handle, ok, parseId, readJson, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";
import { isOrderStatus } from "@/lib/orderStatus";

export const dynamic = "force-dynamic";

const include = {
  items: { orderBy: { id: "asc" as const } },
  subStore: { select: { name: true } },
  deliveryRequests: { orderBy: { requestedAt: "desc" as const } },
};

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const bill = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, include });
  if (!bill) throw new HttpError(404, "Bill not found");
  return ok(bill);
});

// Update the order status (all roles may do this).
export const PATCH = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const { orderStatus } = await readJson(req);
  if (!isOrderStatus(orderStatus)) throw new HttpError(400, "Invalid order status");
  const existing = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, select: { id: true, orderStatus: true } });
  if (!existing) throw new HttpError(404, "Bill not found");
  const bill = await prisma.bill.update({
    where: { id },
    data: existing.orderStatus === orderStatus ? {} : { orderStatus, statusUpdatedAt: new Date() },
    include,
  });
  return ok(bill);
});
