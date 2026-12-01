-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "convertedToBillId" INTEGER,
ADD COLUMN     "quotationStatus" TEXT,
ADD COLUMN     "quotationValidDays" INTEGER,
ADD COLUMN     "type" TEXT NOT NULL DEFAULT 'BILL';

-- CreateIndex
CREATE INDEX "Bill_type_date_idx" ON "Bill"("type", "date");

-- CreateIndex
CREATE INDEX "Bill_convertedToBillId_idx" ON "Bill"("convertedToBillId");

