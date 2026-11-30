-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "orderStatus" TEXT NOT NULL DEFAULT 'ORDER_RECEIVED',
ADD COLUMN     "statusUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "subStoreId" INTEGER,
ADD COLUMN     "trackingToken" TEXT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "subStoreId" INTEGER;

-- AlterTable
ALTER TABLE "Prescription" ADD COLUMN     "subStoreId" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "name" TEXT,
ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'STAFF',
ADD COLUMN     "subStoreId" INTEGER;

-- Backfill existing rows ---------------------------------------------------
-- Existing bills get an 8-character tracking token and keep their original timestamp as "last updated".
UPDATE "Bill" SET "trackingToken" = substr(md5(random()::text || clock_timestamp()::text || "id"::text), 1, 8), "statusUpdatedAt" = "createdAt";
ALTER TABLE "Bill" ALTER COLUMN "trackingToken" SET NOT NULL;

-- The single pre-existing (hard-coded) admin becomes the SUPER_ADMIN.
UPDATE "User" SET "role" = 'SUPER_ADMIN', "name" = 'Admin';
ALTER TABLE "User" ALTER COLUMN "name" SET NOT NULL;
-- ---------------------------------------------------------------------------

-- CreateTable
CREATE TABLE "SubStore" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubStore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "shopName" TEXT NOT NULL DEFAULT 'Optical Shop',
    "tagline" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "logo" TEXT,
    "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "deliveryPerKm" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "deliveryMinOrder" DOUBLE PRECISION,
    "deliveryNote" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryRequest" (
    "id" SERIAL NOT NULL,
    "billId" INTEGER NOT NULL,
    "customerName" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "distanceKm" DOUBLE PRECISION NOT NULL,
    "deliveryCharge" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "DeliveryRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeliveryRequest_billId_idx" ON "DeliveryRequest"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_trackingToken_key" ON "Bill"("trackingToken");

-- CreateIndex
CREATE INDEX "Bill_subStoreId_idx" ON "Bill"("subStoreId");

-- CreateIndex
CREATE INDEX "Customer_subStoreId_idx" ON "Customer"("subStoreId");

-- CreateIndex
CREATE INDEX "Prescription_subStoreId_idx" ON "Prescription"("subStoreId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_subStoreId_fkey" FOREIGN KEY ("subStoreId") REFERENCES "SubStore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_subStoreId_fkey" FOREIGN KEY ("subStoreId") REFERENCES "SubStore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_subStoreId_fkey" FOREIGN KEY ("subStoreId") REFERENCES "SubStore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryRequest" ADD CONSTRAINT "DeliveryRequest_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prescription" ADD CONSTRAINT "Prescription_subStoreId_fkey" FOREIGN KEY ("subStoreId") REFERENCES "SubStore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

