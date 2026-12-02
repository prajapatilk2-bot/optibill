import { prisma } from "@/lib/db";
import { handle, ok, readJson, parseId, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { stripCost } from "@/lib/profit";

export const dynamic = "force-dynamic";

// Shop side: answer the customer's home-delivery request. Body { action: "confirm" | "cancel" }.
//   confirm: REQUESTED -> CONFIRMED (the shop will deliver; the order itself is moved to Out for Delivery with the status buttons).
//   cancel:  the request is withdrawn (not once the order is out for delivery / delivered) and the customer may ask again.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requireUser();
  const id = parseId(params.id);
  const { action } = await readJson(req);
  if (action !== "confirm" && action !== "cancel") throw new HttpError(400, 'action must be "confirm" or "cancel"');
  const bill = await prisma.bill.findFirst({ where: { id }, select: { id: true, deliveryRequested: true, deliveryStatus: true } });
  if (!bill) throw new HttpError(404, "Bill not found");
  if (!bill.deliveryRequested) throw new HttpError(409, "This order has no delivery request");

  if (action === "confirm") {
    if (bill.deliveryStatus !== "REQUESTED") throw new HttpError(409, "This request has already been handled");
    await prisma.bill.update({ where: { id }, data: { deliveryStatus: "CONFIRMED" } });
  } else {
    if (bill.deliveryStatus === "OUT" || bill.deliveryStatus === "DELIVERED") throw new HttpError(409, "The order is already out for delivery or delivered");
    await prisma.bill.update({
      where: { id },
      data: { deliveryRequested: false, deliveryStatus: null, deliveryAddress: null, deliveryPaymentMethod: null, deliveryCharge: null, deliveryDistanceKm: null, deliveryRequestedAt: null },
    });
  }
  const updated = await prisma.bill.findFirstOrThrow({ where: { id }, include: billInclude });
  return ok(stripCost(maskDeletedCustomer(updated), isSuperAdmin(user.role)));
});
