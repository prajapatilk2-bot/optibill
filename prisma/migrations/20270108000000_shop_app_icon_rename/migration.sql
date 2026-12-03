-- The shop's app icon column is called shopAppIcon (renamed: the data is kept)
ALTER TABLE "ShopSettings" RENAME COLUMN "shopIcon" TO "shopAppIcon";
ALTER TABLE "ShopSettings" RENAME COLUMN "shopIconUpdatedAt" TO "shopAppIconUpdatedAt";
