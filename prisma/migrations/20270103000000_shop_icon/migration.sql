-- The shop's own app icon (favicon / home-screen / PWA icon)
ALTER TABLE "ShopSettings" ADD COLUMN "shopIcon" TEXT;
ALTER TABLE "ShopSettings" ADD COLUMN "shopIconUpdatedAt" TIMESTAMP(3);
