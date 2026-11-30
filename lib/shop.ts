import { prisma } from "@/lib/db";
import type { ShopInfo } from "@/lib/types";

export const DEFAULT_SHOP: ShopInfo = {
  shopName: "Optical Shop",
  tagline: null,
  phone: null,
  address: null,
  email: null,
  gstNumber: null,
  logo: null,
  favicon: null,
  upiId: null,
  upiName: null,
  upiQrEnabled: false,
  deliveryEnabled: false,
  deliveryPerKm: 0,
  deliveryMinOrder: null,
  deliveryNote: null,
};

/** Shop profile + delivery + payment settings (single row). Falls back to defaults if never saved. */
export async function getShop(): Promise<ShopInfo> {
  const r = await prisma.shopSettings.findUnique({ where: { id: 1 } });
  if (!r) return DEFAULT_SHOP;
  return {
    shopName: r.shopName,
    tagline: r.tagline,
    phone: r.phone,
    address: r.address,
    email: null,
    gstNumber: r.gstNumber,
    logo: r.logo,
    favicon: r.faviconBase64,
    upiId: r.upiId,
    upiName: r.upiName,
    upiQrEnabled: r.upiQrEnabled,
    deliveryEnabled: r.deliveryEnabled,
    deliveryPerKm: r.deliveryPerKm,
    deliveryMinOrder: r.deliveryMinOrder,
    deliveryNote: r.deliveryNote,
  };
}
