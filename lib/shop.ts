import { prisma } from "@/lib/db";
import type { ShopInfo } from "@/lib/types";

export const DEFAULT_SHOP: ShopInfo = {
  shopName: "Optical Shop",
  tagline: null,
  phone: null,
  address: null,
  logo: null,
  deliveryEnabled: false,
  deliveryPerKm: 0,
  deliveryMinOrder: null,
  deliveryNote: null,
};

/** Shop profile + delivery settings (single row). Falls back to defaults if never saved. */
export async function getShop(): Promise<ShopInfo> {
  const r = await prisma.shopSettings.findUnique({ where: { id: 1 } });
  if (!r) return DEFAULT_SHOP;
  return {
    shopName: r.shopName,
    tagline: r.tagline,
    phone: r.phone,
    address: r.address,
    logo: r.logo,
    deliveryEnabled: r.deliveryEnabled,
    deliveryPerKm: r.deliveryPerKm,
    deliveryMinOrder: r.deliveryMinOrder,
    deliveryNote: r.deliveryNote,
  };
}
