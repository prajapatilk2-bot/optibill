-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "cardAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "cashAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "dueAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "upiAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "BillItem" ADD COLUMN     "costPrice" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockItem" ADD COLUMN     "costPrice" DOUBLE PRECISION NOT NULL DEFAULT 0;


-- Fill the per-mode columns for bills that already exist, from their payments (due = the existing amountDue).
UPDATE "Bill" SET
  "cashAmount" = CASE WHEN jsonb_typeof("payments") = 'array' THEN COALESCE((SELECT SUM((p->>'amount')::double precision) FROM jsonb_array_elements("payments") p WHERE p->>'mode' = 'Cash'), 0) ELSE 0 END,
  "upiAmount"  = CASE WHEN jsonb_typeof("payments") = 'array' THEN COALESCE((SELECT SUM((p->>'amount')::double precision) FROM jsonb_array_elements("payments") p WHERE p->>'mode' = 'UPI'), 0) ELSE 0 END,
  "cardAmount" = CASE WHEN jsonb_typeof("payments") = 'array' THEN COALESCE((SELECT SUM((p->>'amount')::double precision) FROM jsonb_array_elements("payments") p WHERE p->>'mode' = 'Card'), 0) ELSE 0 END,
  "dueAmount"  = "amountDue";
