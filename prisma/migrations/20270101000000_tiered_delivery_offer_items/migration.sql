-- Tiered (fixed zones) delivery charge
ALTER TABLE "ShopSettings" ADD COLUMN "deliveryChargeTiers" TEXT;

-- Offer / free items printed under a main bill line
ALTER TABLE "BillItem" ADD COLUMN "parentItemId" INTEGER;
CREATE INDEX "BillItem_parentItemId_idx" ON "BillItem"("parentItemId");
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_parentItemId_fkey" FOREIGN KEY ("parentItemId") REFERENCES "BillItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
