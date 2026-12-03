-- Bills are numbered YYYY-0001, 0002 ... (a counter per year) instead of YYYYMMDD-0001 (a counter per day). Old bills keep their numbers.
ALTER TABLE "ShopSettings" ADD COLUMN "billYear" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ShopSettings" ADD COLUMN "billCounter" INTEGER NOT NULL DEFAULT 0;
