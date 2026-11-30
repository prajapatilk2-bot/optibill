import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { requireUser, scopeFilter } from "@/lib/session";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyStatusChange } from "@/lib/whatsappNotify";

// Shop side: confirm or cancel a PENDING delivery request. Confirming moves the order to OUT_FOR_DELIVERY.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const { status } = await readJson(req);
  if (status !== "CONFIRMED" && status !== "CANCELLED") throw new HttpError(400, "Invalid status");

  const request = await prisma.deliveryRequest.findFirst({ where: { id, bill: { ...scopeFilter(user) } } });
  if (!request) throw new HttpError(404, "Delivery request not found");
  if (request.status !== "PENDING") throw new HttpError(409, "This request has already been handled");

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    if (status === "CONFIRMED") {
      await tx.bill.update({ where: { id: request.billId }, data: { orderStatus: "OUT_FOR_DELIVERY", statusUpdatedAt: now } });
    }
    return tx.deliveryRequest.update({ where: { id }, data: { status, decidedAt: now } });
  });
  if (status === "CONFIRMED") waitUntil(notifyStatusChange(request.billId, appBaseUrl(req))); // order is now Out for Delivery
  return ok(updated);
});
