-- Dashboard customization: JSON array of section keys hidden from non-owner users (null = show all)
ALTER TABLE "ShopSettings" ADD COLUMN "staffDashboardHide" TEXT;
