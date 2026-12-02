-- Customers can pay the balance of a bill from the tracking page (the shop verifies and confirms). Additive: new nullable columns.
ALTER TABLE "Bill" ADD COLUMN "balancePaymentMethod" TEXT;
ALTER TABLE "Bill" ADD COLUMN "balancePaymentStatus" TEXT;
ALTER TABLE "Bill" ADD COLUMN "balancePaymentAmount" DOUBLE PRECISION;
ALTER TABLE "Bill" ADD COLUMN "balancePaidWithDelivery" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bill" ADD COLUMN "balancePaymentAt" TIMESTAMP(3);
