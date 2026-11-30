import { prisma } from "@/lib/db";
import { handle, ok, parseId, readJson, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";
import { isOrderStatus } from "@/lib/orderStatus";
import { billInclude } from "@/lib/bills";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyStatusChange } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const bill = await prisma.bill.findFirst({ where: { id, ...scopeFilter(user) }, include: billInclude });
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
    include: billInclude,
  });
  if (existing.orderStatus !== orderStatus) waitUntil(notifyStatusChange(id, appBaseUrl(req)));
  return ok(bill);
});
