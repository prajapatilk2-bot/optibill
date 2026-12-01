-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "upiQr1Label" TEXT,
ADD COLUMN     "upiQr2Label" TEXT,
ADD COLUMN     "upiQrPrimary" INTEGER NOT NULL DEFAULT 1;
