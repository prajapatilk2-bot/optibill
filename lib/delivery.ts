// Home delivery rules, shared by the tracking page, its API and the settings page (pure functions: safe for the browser too).
//
// The shop chooses how delivery is charged: a FIXED amount per order, or a rate PER KM (the customer then says roughly how far
// they are). "Minimum order for delivery" is INTERNAL: it only decides whether delivery is offered for a bill; its value is
// never shown to customers nor sent to their browser.

export type DeliveryChargeType = "fixed" | "per_km";
export const DELIVERY_PAYMENT_METHODS = ["COD", "UPI"] as const;
export type DeliveryPaymentMethod = (typeof DELIVERY_PAYMENT_METHODS)[number];
export const DELIVERY_STATUSES = ["REQUESTED", "CONFIRMED", "OUT", "DELIVERED"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const isDeliveryChargeType = (v: unknown): v is DeliveryChargeType => v === "fixed" || v === "per_km";
export const isDeliveryPaymentMethod = (v: unknown): v is DeliveryPaymentMethod => v === "COD" || v === "UPI";

export interface DeliverySettings {
  deliveryEnabled: boolean;
  deliveryChargeType: DeliveryChargeType | string;
  deliveryFixedCharge: number | null;
  deliveryPerKm: number;
  deliveryMinOrder: number | null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Delivery is switched on and the shop has set a charge. */
export function deliveryConfigured(s: DeliverySettings): boolean {
  if (!s.deliveryEnabled) return false;
  return s.deliveryChargeType === "per_km" ? s.deliveryPerKm > 0 : (s.deliveryFixedCharge ?? 0) > 0;
}

/** Should delivery be offered for a bill of this total? (The minimum order is only used here, never displayed.) */
export function deliveryOffered(s: DeliverySettings, billTotal: number): boolean {
  if (!deliveryConfigured(s)) return false;
  return s.deliveryMinOrder == null || billTotal >= s.deliveryMinOrder;
}

/** The delivery charge: the fixed amount, or distance x rate. null = it can't be worked out yet (per-km without a valid distance). */
export function deliveryChargeFor(s: DeliverySettings, distanceKm?: number | null): number | null {
  if (s.deliveryChargeType === "per_km") {
    if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm <= 0) return null;
    return round2(distanceKm * s.deliveryPerKm);
  }
  return s.deliveryFixedCharge != null && s.deliveryFixedCharge > 0 ? round2(s.deliveryFixedCharge) : null;
}

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  OUT: "Out for delivery",
  DELIVERED: "Delivered",
};
export const PAYMENT_METHOD_LABELS: Record<DeliveryPaymentMethod, string> = { COD: "Cash on delivery", UPI: "Paid by UPI" };

/** The payment reference put in the UPI note (tn=) for the delivery charge; the shop looks for it in their UPI app to match a payment to a bill. */
export const deliveryPaymentRef = (billNo: string) => `OPTIBILL-${billNo}-DELIVERY`;
