import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, round2, HttpError } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";

// PUBLIC (no login): a customer asks for home delivery from their tracking page.
// The shop must confirm it on the bill page before the order goes "Out for Delivery".
export const POST = handle(async (req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  const body = await readJson(req);
  const customerName = requiredStr(body.customerName, "Name");
  const address = requiredStr(body.address, "Address");
  if (customerName.length > 100) throw new HttpError(400, "Name is too long");
  if (address.length > 500) throw new HttpError(400, "Address is too long");
  const distanceKm = Number(body.distanceKm);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 200) {
    throw new HttpError(400, "Enter the approximate distance in km (up to 200)");
  }

  const [bill, shop] = await Promise.all([
    prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() } }),
    getShop(),
  ]);
  if (!bill || bill.type !== "BILL") throw new HttpError(404, "Order not found");
  if (!shop.deliveryEnabled) throw new HttpError(400, "Home delivery is not available");
  if (bill.orderStatus !== "READY_FOR_PICKUP") throw new HttpError(400, "Delivery can be requested once the order is ready");
  if (shop.deliveryMinOrder != null && bill.total < shop.deliveryMinOrder) {
    throw new HttpError(400, "This order is below the minimum amount for home delivery");
  }

  // The charge is always computed here from the shop's rate, never trusted from the browser.
  const deliveryCharge = round2(distanceKm * shop.deliveryPerKm);
  const created = await prisma.$transaction(async (tx) => {
    const open = await tx.deliveryRequest.findFirst({ where: { billId: bill.id, status: { in: ["PENDING", "CONFIRMED"] } } });
    if (open) throw new HttpError(409, "A delivery request already exists for this order");
    return tx.deliveryRequest.create({
      data: { billId: bill.id, customerName, address, distanceKm: round2(distanceKm), deliveryCharge },
    });
  });
  return ok({ id: created.id, status: created.status, deliveryCharge: created.deliveryCharge }, 201);
});
