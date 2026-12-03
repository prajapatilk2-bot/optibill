import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { maskDeletedCustomer } from "@/lib/billCustomerMask";
import { billInclude } from "@/lib/bills";
import { stripCost } from "@/lib/profit";
import { confirmBalanceTx, rejectBalanceTx } from "@/lib/balanceServer";
import { waitUntil } from "@vercel/functions";
import { appBaseUrl, notifyDeliveryScheduled } from "@/lib/whatsappNotify";
import { getShop } from "@/lib/shop";
import { readBody, deliveryActionSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// Shop side: answer the customer's home-delivery request. Body { action: "confirm" | "cancel" }.
//   confirm: REQUESTED -> CONFIRMED. Tiered (fixed zones) shops also send { zone: index }: required when the customer gave no distance (the
//            charge is then not known yet), and the shop may change it for a cash-on-delivery request. (the shop will deliver; the order itself is moved to Out for Delivery with the status buttons).
//   (a balance asked together with the delivery is settled / rejected with it, see below)
//   cancel:  the request is withdrawn (not once the order is out for delivery / delivered) and the customer may ask again.
export const PUT = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_bills", "create_bills");
  const id = parseId(params.id);
  const { action, zone } = await readBody(req, deliveryActionSchema);
  if (action !== "confirm" && action !== "cancel") throw new HttpError(400, 'action must be "confirm" or "cancel"');
  const bill = await prisma.bill.findFirst({
    where: { id },
    select: { id: true, deliveryRequested: true, deliveryStatus: true, deliveryPaymentMethod: true, deliveryCharge: true, balancePaymentStatus: true, balancePaymentMethod: true, balancePaidWithDelivery: true },
  });
  if (!bill) throw new HttpError(404, "Bill not found");
  if (!bill.deliveryRequested) throw new HttpError(409, "This order has no delivery request");
  // a balance that was asked together with this delivery (one combined payment)
  const combined = bill.balancePaidWithDelivery && bill.balancePaymentStatus === "PENDING";

  if (action === "confirm") {
    if (bill.deliveryStatus !== "REQUESTED") throw new HttpError(409, "This request has already been handled");
    // Tiered zones: set the charge from the zone the shop chose
    let newCharge: number | null = null;
    const hasZone = zone !== undefined && zone !== null && zone !== "";
    if (bill.deliveryCharge == null || hasZone) {
      const shop = await getShop();
      const tiers = shop.deliveryChargeType === "tiered" ? shop.deliveryChargeTiers ?? [] : [];
      if (tiers.length === 0) {
        if (bill.deliveryCharge == null) throw new HttpError(409, "This request has no delivery charge and the delivery zones are not set up. Set them in Settings → Delivery.");
      } else {
        if (!hasZone) throw new HttpError(400, "Choose the delivery zone");
        const i = Number(zone);
        if (!Number.isInteger(i) || i < 0 || i >= tiers.length) throw new HttpError(400, "Choose a valid delivery zone");
        if (bill.deliveryCharge != null && bill.deliveryPaymentMethod === "UPI" && tiers[i].charge !== bill.deliveryCharge) {
          throw new HttpError(409, "The customer already paid this delivery charge by UPI, so it can't be changed");
        }
        newCharge = tiers[i].charge;
      }
    }
    const balanceReceived = await prisma.$transaction(async (tx) => {
      await tx.bill.update({ where: { id }, data: { deliveryStatus: "CONFIRMED", ...(newCharge != null ? { deliveryCharge: newCharge } : {}) } });
      // "Payment Verified - Confirm Delivery": a combined UPI payment is checked once, so it settles the balance too.
      // (Cash on delivery: the balance is collected when the order arrives, then marked paid.)
      return combined && bill.balancePaymentMethod === "UPI" ? confirmBalanceTx(tx, id) : 0;
    });
    // A verified UPI payment + the delivery: tell the customer (background). A cash-on-delivery request gets no message yet.
    if (bill.deliveryPaymentMethod === "UPI") waitUntil(notifyDeliveryScheduled(id, appBaseUrl(req), Math.round((balanceReceived + (bill.deliveryCharge ?? 0)) * 100) / 100));
  } else {
    if (bill.deliveryStatus === "OUT" || bill.deliveryStatus === "DELIVERED") throw new HttpError(409, "The order is already out for delivery or delivered");
    await prisma.$transaction(async (tx) => {
      await tx.bill.update({
        where: { id },
        data: { deliveryRequested: false, deliveryStatus: null, deliveryAddress: null, deliveryPaymentMethod: null, deliveryCharge: null, deliveryDistanceKm: null, deliveryRequestedAt: null },
      });
      if (combined) {
        if (bill.balancePaymentMethod === "UPI") await rejectBalanceTx(tx, id); // "Not Received - Cancel" rejects both
        else await tx.bill.update({ where: { id }, data: { balancePaymentMethod: "STORE", balancePaidWithDelivery: false } }); // no delivery any more: they pay at the shop
      }
    });
  }
  const updated = await prisma.bill.findFirstOrThrow({ where: { id }, include: billInclude });
  return ok(stripCost(maskDeletedCustomer(updated), isSuperAdmin(user.role)));
});
