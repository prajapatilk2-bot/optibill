-- One client = one deployment = one shop: the multi-store / sub-store (branch) feature is removed.

-- Branch staff become ordinary staff (they now see the shop's records like any other staff member).
UPDATE "User" SET "role" = 'STAFF' WHERE "role" = 'SUB_STORE_STAFF';

-- DropForeignKey
ALTER TABLE "User" DROP CONSTRAINT "User_subStoreId_fkey";
ALTER TABLE "Customer" DROP CONSTRAINT "Customer_subStoreId_fkey";
ALTER TABLE "Bill" DROP CONSTRAINT "Bill_subStoreId_fkey";
ALTER TABLE "Prescription" DROP CONSTRAINT "Prescription_subStoreId_fkey";

-- DropIndex
DROP INDEX "Bill_subStoreId_idx";
DROP INDEX "Customer_subStoreId_idx";
DROP INDEX "Prescription_subStoreId_idx";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "subStoreId";
ALTER TABLE "Customer" DROP COLUMN "subStoreId";
ALTER TABLE "Bill" DROP COLUMN "subStoreId";
ALTER TABLE "Prescription" DROP COLUMN "subStoreId";

-- DropTable
DROP TABLE "SubStore";
