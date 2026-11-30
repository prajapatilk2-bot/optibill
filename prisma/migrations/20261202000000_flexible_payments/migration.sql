-- Keep the existing payment mode (renamed) instead of dropping it, then add the new payment columns.
ALTER TABLE "Bill" RENAME COLUMN "paymentMode" TO "primaryPaymentMode";
-- A bill with nothing paid yet has no payment mode.
ALTER TABLE "Bill" ALTER COLUMN "primaryPaymentMode" DROP NOT NULL;

ALTER TABLE "Bill"
ADD COLUMN     "amountDue" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "amountPaid" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "dueDate" TIMESTAMP(3),
ADD COLUMN     "paymentStatus" TEXT NOT NULL DEFAULT 'PAID',
ADD COLUMN     "payments" JSONB NOT NULL DEFAULT '[]';

-- Backfill: every existing bill was fully paid in one mode -> one payment entry for the whole total.
UPDATE "Bill"
SET "amountPaid" = "total",
    "amountDue" = 0,
    "paymentStatus" = 'PAID',
    "payments" = jsonb_build_array(jsonb_build_object(
      'mode', "primaryPaymentMode",
      'amount', "total",
      'paidAt', to_char("date" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ));

-- CreateIndex
CREATE INDEX "Bill_paymentStatus_idx" ON "Bill"("paymentStatus");
