-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubCategory" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockItem" (
    "id" SERIAL NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "subCategoryId" INTEGER,
    "productName" TEXT NOT NULL,
    "currentStock" INTEGER NOT NULL DEFAULT 0,
    "lowStockAlert" INTEGER NOT NULL DEFAULT 5,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockItem_pkey" PRIMARY KEY ("id")
);

-- ===== Stock: move per-category stock into the new StockItem table (data is preserved) =====
-- Every category that had stock tracking on becomes one StockItem (product name = the category name).
INSERT INTO "StockItem" ("categoryId", "productName", "currentStock", "lowStockAlert")
SELECT "id", "name", "currentStock", "lowStockAlert" FROM "Category" WHERE "stockEnabled" = true ORDER BY "id";

-- Re-point the adjustment log from the category to its StockItem.
ALTER TABLE "StockAdjustment" ADD COLUMN "stockItemId" INTEGER;
UPDATE "StockAdjustment" a SET "stockItemId" = s."id"
FROM "StockItem" s WHERE s."categoryId" = a."categoryId" AND s."subCategoryId" IS NULL;
-- Log lines of categories that are no longer tracked have nothing to attach to.
DELETE FROM "StockAdjustment" WHERE "stockItemId" IS NULL;
ALTER TABLE "StockAdjustment" ALTER COLUMN "stockItemId" SET NOT NULL;

ALTER TABLE "StockAdjustment" DROP CONSTRAINT "StockAdjustment_categoryId_fkey";
DROP INDEX "StockAdjustment_categoryId_idx";
ALTER TABLE "StockAdjustment" DROP COLUMN "categoryId";
ALTER TABLE "Category" DROP COLUMN "currentStock", DROP COLUMN "lowStockAlert", DROP COLUMN "stockEnabled";


-- AlterTable
ALTER TABLE "BillItem" ADD COLUMN     "subCategoryId" INTEGER,
ADD COLUMN     "subCategoryName" TEXT;

-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "faviconBase64" TEXT,
ADD COLUMN     "gstNumber" TEXT,
ADD COLUMN     "upiId" TEXT,
ADD COLUMN     "upiName" TEXT,
ADD COLUMN     "upiQrEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SubStore" ADD COLUMN     "email" TEXT,
ADD COLUMN     "faviconBase64" TEXT,
ADD COLUMN     "gstNumber" TEXT,
ADD COLUMN     "logoBase64" TEXT,
ADD COLUMN     "tagline" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "email" TEXT,
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_token_key" ON "PasswordResetToken"("token");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE INDEX "SubCategory_categoryId_idx" ON "SubCategory"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "SubCategory_categoryId_name_key" ON "SubCategory"("categoryId", "name");

-- CreateIndex
CREATE INDEX "StockItem_categoryId_idx" ON "StockItem"("categoryId");

-- CreateIndex
CREATE INDEX "StockItem_subCategoryId_idx" ON "StockItem"("subCategoryId");

-- CreateIndex
CREATE INDEX "StockAdjustment_stockItemId_idx" ON "StockAdjustment"("stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubCategory" ADD CONSTRAINT "SubCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "SubCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "SubCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockAdjustment" ADD CONSTRAINT "StockAdjustment_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
