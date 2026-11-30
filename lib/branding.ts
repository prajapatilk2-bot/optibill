import type { ShopInfo, SubStoreBranding } from "@/lib/types";

/**
 * The branding (name, logo, address, phone, GST…) a bill should carry: the sub-store's own when the bill belongs to
 * a branch, otherwise the main shop's. A branch without its own logo/tagline falls back to the main shop's; address,
 * phone, GST and email never fall back (they belong to that location).
 */
export function resolveBranding(shop: ShopInfo, sub?: Partial<SubStoreBranding> | null): ShopInfo {
  if (!sub || !sub.name) return shop;
  return {
    ...shop,
    shopName: sub.name,
    tagline: sub.tagline ?? shop.tagline,
    logo: sub.logoBase64 ?? shop.logo,
    address: sub.address ?? null,
    phone: sub.phone ?? null,
    email: sub.email ?? null,
    gstNumber: sub.gstNumber ?? null,
  };
}

/** Fields of a sub-store that billing outputs need (select this in Prisma queries). */
export const subStoreBrandingSelect = {
  name: true,
  tagline: true,
  phone: true,
  address: true,
  email: true,
  gstNumber: true,
  logoBase64: true,
} as const;
