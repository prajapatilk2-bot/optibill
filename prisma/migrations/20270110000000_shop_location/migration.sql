-- The shop's position, for GPS-based delivery distance
ALTER TABLE "ShopSettings" ADD COLUMN "shopLat" DOUBLE PRECISION;
ALTER TABLE "ShopSettings" ADD COLUMN "shopLng" DOUBLE PRECISION;
