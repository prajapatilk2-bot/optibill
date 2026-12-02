-- Recycle Bin: deleted items are kept (hidden) for 30 days instead of being removed. Nullable, no default = not deleted.
ALTER TABLE "StockItem" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Bill" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Prescription" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Supplier" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "Purchase" ADD COLUMN "deletedAt" TIMESTAMP(3);
