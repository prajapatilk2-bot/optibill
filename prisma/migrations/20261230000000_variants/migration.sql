-- Third level of the item tree: Category -> Subcategory -> Variant. Additive: a new table and nullable columns.
CREATE TABLE "Variant" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "subCategoryId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Variant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Variant_subCategoryId_name_key" ON "Variant"("subCategoryId", "name");
CREATE INDEX "Variant_subCategoryId_idx" ON "Variant"("subCategoryId");

ALTER TABLE "Variant" ADD CONSTRAINT "Variant_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "SubCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockItem" ADD COLUMN "variantId" INTEGER;
CREATE INDEX "StockItem_variantId_idx" ON "StockItem"("variantId");
ALTER TABLE "StockItem" ADD CONSTRAINT "StockItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BillItem" ADD COLUMN "variantId" INTEGER;
ALTER TABLE "BillItem" ADD COLUMN "variantName" TEXT;
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
