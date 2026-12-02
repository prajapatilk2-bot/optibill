-- Purchases: a category tree (variant) per line, "update stock on receive" per line, "does not update stock" per purchase, and a record of
-- which stock line a receipt touched. Stock: cost price entered with or without GST. Additive: new columns with safe defaults.
ALTER TABLE "Purchase" ADD COLUMN "noStockUpdate" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "PurchaseItem" ADD COLUMN "variantId" INTEGER;
ALTER TABLE "PurchaseItem" ADD COLUMN "updateStock" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PurchaseItem" ADD COLUMN "stockItemId" INTEGER;
ALTER TABLE "PurchaseItem" ADD COLUMN "stockQty" INTEGER;
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StockItem" ADD COLUMN "costPriceIncludesGst" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StockItem" ADD COLUMN "costGstRate" DOUBLE PRECISION;
