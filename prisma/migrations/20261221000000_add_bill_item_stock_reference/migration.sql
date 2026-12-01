-- AlterTable
ALTER TABLE "BillItem" ADD COLUMN     "stockItemId" INTEGER;

-- AlterTable
ALTER TABLE "StockItem" ADD COLUMN     "sellingPrice" DOUBLE PRECISION;

-- CreateIndex
CREATE INDEX "BillItem_stockItemId_idx" ON "BillItem"("stockItemId");

-- AddForeignKey
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
