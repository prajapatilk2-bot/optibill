-- AlterTable
ALTER TABLE "BillItem" ADD COLUMN     "gstRate" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "defaultGstRate" DOUBLE PRECISION,
ADD COLUMN     "gstEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "gstSlabs" JSONB NOT NULL DEFAULT '[{"name":"GST 5%","rate":5},{"name":"GST 12%","rate":12},{"name":"GST 18%","rate":18}]';

