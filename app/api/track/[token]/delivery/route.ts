import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, round2, HttpError } from "@/lib/http";
import { isTrackingToken } from "@/lib/tracking";
import { getShop } from "@/lib/shop";
import { deliveryChargeFor, deliveryOffered, isDeliveryPaymentMethod } from "@/lib/delivery";
import { paymentUpi } from "@/lib/upi";
import { createNotification, N_DELIVERY_REQUEST, N_PAYMENT_AND_DELIVERY } from "@/lib/whatsappAlerts";
import { balanceToCollect, upiReference } from "@/lib/balance";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyShopOwner } from "@/lib/whatsappNotify";
import { shopCombinedMessage, shopDeliveryRequestMessage } from "@/lib/whatsappTemplates";
import { readBody, trackDeliverySchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// PUBLIC (no login): a customer asks for home delivery from their tracking page. Body: { address, paymentMethod: "COD" | "UPI",
// distanceKm (only for per-km shops) }. The request is stored on the bill (deliveryStatus REQUESTED) and the shop is told through the
// notification bell; the shop confirms it on the bill page. The charge is always worked out here from the shop's settings, never
// taken from the browser, and the shop's minimum order is only checked here, never revealed.
export const POST = handle(async (req: Request, { params }: { params: { token: string } }) => {
  if (!isTrackingToken(params.token)) throw new HttpError(404, "Order not found");
  const body = await readBody(req, trackDeliverySchema);
  const address = requiredStr(body.address, "Address");
  if (address.length > 500) throw new HttpError(400, "Address is too long");
  if (!isDeliveryPaymentMethod(body.paymentMethod)) throw new HttpError(400, "Choose how you will pay: cash on delivery or UPI");

  const [bill, shop] = await Promise.all([prisma.bill.findUnique({ where: { trackingToken: params.token.toLowerCase() } }), getShop()]);
  if (!bill || bill.type !== "BILL") throw new HttpError(404, "Order not found");
  if (!deliveryOffered(shop, bill.total)) throw new HttpError(400, "Home delivery is not available for this order");
  if (bill.orderStatus === "OUT_FOR_DELIVERY" || bill.orderStatus === "DELIVERED") throw new HttpError(400, "Delivery can no longer be requested: the order is already out for delivery or delivered");
  if (body.paymentMethod === "UPI" && !paymentUpi(shop)) throw new HttpError(400, "UPI payment is not available. Please choose cash on delivery.");

  let distanceKm: number | null = null;
  const tiered = shop.deliveryChargeType === "tiered";
  const gaveDistance = body.distanceKm !== undefined && body.distanceKm !== null && body.distanceKm !== "";
  if (shop.deliveryChargeType === "per_km" || (tiered && gaveDistance)) {
    distanceKm = Number(body.distanceKm);
    if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 200) throw new HttpError(400, "Enter the approximate distance in km (up to 200)");
    distanceKm = round2(distanceKm);
  }
  // Tiered shop: the distance is optional. Without it the charge is unknown until the shop picks the zone when it confirms,
  // so only cash on delivery is possible (a UPI amount can't be asked for yet).
  const charge = deliveryChargeFor(shop, distanceKm);
  if (charge == null && !tiered) throw new HttpError(400, "Home delivery is not available for this order");
  if (charge == null && body.paymentMethod === "UPI") throw new HttpError(400, "Enter the distance to pay by UPI now, or choose cash on delivery: the shop will confirm the delivery charge");

  // The balance still due is paid together with the delivery (one combined payment), unless the customer has already said how they will
  // pay it. Read from the database here, never from the request.
  const balance = balanceToCollect(bill);
  const total = Math.round(((charge ?? 0) + balance) * 100) / 100; // a tiered request without a distance: the delivery charge is still to be set
  const now = new Date();

  // only one request per order: the first one wins (two taps at once can't make two)
  const claimed = await prisma.bill.updateMany({
    where: { id: bill.id, deliveryRequested: false },
    data: {
      deliveryRequested: true,
      deliveryAddress: address,
      deliveryPaymentMethod: body.paymentMethod,
      deliveryStatus: "REQUESTED",
      deliveryCharge: charge,
      deliveryDistanceKm: distanceKm,
      deliveryRequestedAt: now,
      ...(balance > 0
        ? { balancePaymentMethod: body.paymentMethod, balancePaymentStatus: "PENDING", balancePaymentAmount: balance, balancePaidWithDelivery: true, balancePaymentAt: now }
        : {}),
    },
  });
  if (claimed.count === 0) throw new HttpError(409, "A delivery request already exists for this order");

  // Tell the shop at once: the bell (short) and WhatsApp to the owner (in the background; if WhatsApp is down the bell is all they get)
  const customer = bill.customerName?.trim() || "A customer";
  await createNotification(
    balance > 0 ? N_PAYMENT_AND_DELIVERY : N_DELIVERY_REQUEST,
    balance > 0
      ? `${customer} submitted payment and requested delivery for Bill ${bill.billNo} — ₹${total}${charge == null ? " + delivery (zone to be set)" : ""} via ${body.paymentMethod === "UPI" ? "UPI" : "COD"}`
      : `${customer} requested delivery for Bill ${bill.billNo} — ${address.length > 100 ? `${address.slice(0, 100)}…` : address}`
  );
  const link = `${appBaseUrl(req)}/billing/${bill.id}`;
  waitUntil(
    notifyShopOwner(
      balance > 0
        ? shopCombinedMessage({ customerName: bill.customerName, billNo: bill.billNo, balance, delivery: charge, method: body.paymentMethod, reference: upiReference(bill.billNo, { balance: true, delivery: true }), link })
        : shopDeliveryRequestMessage({ customerName: bill.customerName, billNo: bill.billNo, address, method: body.paymentMethod, charge, link })
    )
  );
  return ok({ requested: true, deliveryStatus: "REQUESTED", deliveryCharge: charge, chargePending: charge == null, balance, total, paymentMethod: body.paymentMethod }, 201);
});
