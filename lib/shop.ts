import { unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ShopInfo } from "@/lib/types";
import { DEFAULT_GST_SLABS, readSlabs } from "@/lib/gst";
import { parseTiers } from "@/lib/delivery";

export const DEFAULT_SHOP: ShopInfo = {
  shopName: "Optical Shop",
  tagline: null,
  phone: null,
  address: null,
  email: null,
  shopLat: null,
  shopLng: null,
  gstNumber: null,
  logo: null,
  favicon: null,
  shopAppIconVersion: null,
  upiId: null,
  upiName: null,
  upiQrEnabled: false,
  upiId2: null,
  upiName2: null,
  upiQrPrimary: 1,
  bankAlertNumbers: null,
  gstEnabled: false,
  gstSlabs: DEFAULT_GST_SLABS,
  defaultGstRate: null,
  deliveryEnabled: false,
  deliveryChargeType: "fixed",
  deliveryChargeTiers: null,
  deliveryFixedCharge: null,
  deliveryPerKm: 0,
  deliveryMinOrder: null,
  deliveryNote: null,
  staffDashboardHide: null,
};

const NO_ICON = Object.fromEntries(Object.values(Prisma.ShopSettingsScalarFieldEnum).filter((f) => f !== "shopAppIcon").map((f) => [f, true])) as Prisma.ShopSettingsSelect & { [K in Prisma.ShopSettingsScalarFieldEnum]?: true };

/** Shop profile + delivery + payment settings (single row). Cached for 4 hours to save Neon CU. */
export const getShop = unstable_cache(
  async (): Promise<ShopInfo> => {
    // every column except the (large) app icon: that is only read by /api/favicon
    const r = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: NO_ICON });
    if (!r) return DEFAULT_SHOP;
    return {
      shopName: r.shopName,
      tagline: r.tagline,
      phone: r.phone,
      address: r.address,
      email: r.email,
      shopLat: r.shopLat,
      shopLng: r.shopLng,
      gstNumber: r.gstNumber,
      logo: r.logo,
      favicon: r.faviconBase64,
      shopAppIconVersion: r.shopAppIconUpdatedAt ? r.shopAppIconUpdatedAt.getTime() : null,
      upiId: r.upiId,
      upiName: r.upiName,
      upiQrEnabled: r.upiQrEnabled,
      upiId2: r.upiId2,
      upiName2: r.upiName2,
      upiQrPrimary: r.upiQrPrimary === 2 ? 2 : 1,
      bankAlertNumbers: r.bankAlertNumbers,
      gstEnabled: r.gstEnabled,
      gstSlabs: readSlabs(r.gstSlabs),
      defaultGstRate: r.defaultGstRate,
      deliveryEnabled: r.deliveryEnabled,
      deliveryChargeType: r.deliveryChargeType === "per_km" || r.deliveryChargeType === "tiered" ? r.deliveryChargeType : "fixed",
      deliveryChargeTiers: r.deliveryChargeType === "tiered" ? parseTiers(r.deliveryChargeTiers) : null,
      deliveryFixedCharge: r.deliveryFixedCharge,
      deliveryPerKm: r.deliveryPerKm,
      deliveryMinOrder: r.deliveryMinOrder,
      deliveryNote: r.deliveryNote,
      staffDashboardHide: (() => {
        try { const a = JSON.parse(r.staffDashboardHide ?? "null"); return Array.isArray(a) ? a.filter((s: unknown) => typeof s === "string") : null; }
        catch { return null; }
      })(),
    };
  },
  ["shop-settings"],
  {
    revalidate: 14400, // 4 hours in seconds
    tags: ["shop-settings"],
  }
);

/**
- The shop as customers may see it (the public tracking page's PDF data): without any delivery settings. In particular the
- "minimum order for delivery" is internal and must never reach a customer's browser.
 */
export function publicShop(shop: ShopInfo): ShopInfo {
  return { ...shop, bankAlertNumbers: null, shopLat: null, shopLng: null, deliveryEnabled: false, deliveryChargeType: "fixed", deliveryChargeTiers: null, deliveryFixedCharge: null, deliveryPerKm: 0, deliveryMinOrder: null, deliveryNote: null };
}
