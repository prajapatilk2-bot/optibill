// Home delivery rules, shared by the tracking page, its API and the settings page (pure functions: safe for the browser too).
//
// The shop chooses how delivery is charged: a FIXED amount per order, or a rate PER KM (the customer then says roughly how far
// they are). "Minimum order for delivery" is INTERNAL: it only decides whether delivery is offered for a bill; its value is
// never shown to customers nor sent to their browser.

export type DeliveryChargeType = "fixed" | "per_km" | "tiered";
export const DELIVERY_PAYMENT_METHODS = ["COD", "UPI"] as const;
export type DeliveryPaymentMethod = (typeof DELIVERY_PAYMENT_METHODS)[number];
export const DELIVERY_STATUSES = ["REQUESTED", "CONFIRMED", "OUT", "DELIVERED"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const isDeliveryChargeType = (v: unknown): v is DeliveryChargeType => v === "fixed" || v === "per_km" || v === "tiered";

/**
 * Tiered (fixed zones) delivery: 2 or 3 zones. Every zone but the last is "up to N km" (N rising); the last is "beyond that" (upToKm null).
 * Stored as JSON in ShopSettings.deliveryChargeTiers.
 */
export interface DeliveryTier {
  upToKm: number | null;
  charge: number;
}
export const MAX_DELIVERY_TIERS = 3;

/** Checks a list of zones (from the settings form or the database). Returns the cleaned zones, or a message saying what is wrong. */
export function checkTiers(raw: unknown): { tiers: DeliveryTier[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length < 2) return { error: "Add at least 2 delivery zones" };
  if (raw.length > MAX_DELIVERY_TIERS) return { error: `Use at most ${MAX_DELIVERY_TIERS} delivery zones` };
  const tiers: DeliveryTier[] = [];
  let prev = 0;
  for (const [i, t] of raw.entries()) {
    const r = (t ?? {}) as Record<string, unknown>;
    const last = i === raw.length - 1;
    const charge = Number(r.charge);
    if (r.charge === "" || r.charge == null || !Number.isFinite(charge) || charge <= 0) return { error: `Zone ${i + 1}: enter the delivery charge` };
    if (charge > 100000) return { error: `Zone ${i + 1}: the charge is too large` };
    if (last) {
      tiers.push({ upToKm: null, charge: round2(charge) });
      continue;
    }
    const km = Number(r.upToKm);
    if (r.upToKm === "" || r.upToKm == null || !Number.isFinite(km) || km <= 0) return { error: `Zone ${i + 1}: enter the distance limit in km` };
    if (km <= prev) return { error: `Zone ${i + 1}: the distance must be more than the zone before it (${prev} km)` };
    if (km > 1000) return { error: `Zone ${i + 1}: the distance is too large` };
    prev = km;
    tiers.push({ upToKm: round2(km), charge: round2(charge) });
  }
  return { tiers };
}

/** The saved zones (JSON text from the database), or [] when missing / invalid. */
export function parseTiers(json: string | null | undefined): DeliveryTier[] {
  if (!json) return [];
  try {
    const r = checkTiers(JSON.parse(json));
    return "tiers" in r ? r.tiers : [];
  } catch {
    return [];
  }
}

/** "Up to 5 km" / "Beyond 5 km" for zone i of a list */
export function tierLabel(tiers: DeliveryTier[], i: number): string {
  const t = tiers[i];
  if (!t) return "";
  if (t.upToKm != null) return `Up to ${t.upToKm} km`;
  return `Beyond ${i > 0 ? tiers[i - 1].upToKm : 0} km`;
}

/** The zone (index) a distance falls in. */
export function tierIndexFor(tiers: DeliveryTier[], distanceKm: number): number {
  const i = tiers.findIndex((t) => t.upToKm != null && distanceKm <= t.upToKm);
  return i === -1 ? tiers.length - 1 : i;
}
export const isDeliveryPaymentMethod = (v: unknown): v is DeliveryPaymentMethod => v === "COD" || v === "UPI";

export interface DeliverySettings {
  deliveryEnabled: boolean;
  deliveryChargeType: DeliveryChargeType | string;
  deliveryFixedCharge: number | null;
  deliveryPerKm: number;
  deliveryMinOrder: number | null;
  /** only for deliveryChargeType "tiered" */
  deliveryChargeTiers?: DeliveryTier[] | null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Delivery is switched on and the shop has set a charge. */
export function deliveryConfigured(s: DeliverySettings): boolean {
  if (!s.deliveryEnabled) return false;
  if (s.deliveryChargeType === "tiered") return !!s.deliveryChargeTiers && "tiers" in checkTiers(s.deliveryChargeTiers);
  return s.deliveryChargeType === "per_km" ? s.deliveryPerKm > 0 : (s.deliveryFixedCharge ?? 0) > 0;
}

/** Should delivery be offered for a bill of this total? (The minimum order is only used here, never displayed.) */
export function deliveryOffered(s: DeliverySettings, billTotal: number): boolean {
  if (!deliveryConfigured(s)) return false;
  return s.deliveryMinOrder == null || billTotal >= s.deliveryMinOrder;
}

/**
 * The delivery charge: the fixed amount, distance x rate, or the zone's charge. null = it can't be worked out yet (per-km or
 * tiered without a valid distance: for a tiered shop the shop then picks the zone when it confirms the delivery).
 */
export function deliveryChargeFor(s: DeliverySettings, distanceKm?: number | null): number | null {
  if (s.deliveryChargeType === "tiered") {
    const tiers = s.deliveryChargeTiers;
    if (!tiers || !("tiers" in checkTiers(tiers))) return null;
    if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm <= 0) return null;
    return tiers[tierIndexFor(tiers, distanceKm)].charge;
  }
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

