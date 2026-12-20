-- Returns, refunds and exchanges on bills.
ALTER TABLE "Bill" ADD COLUMN "returnCredit" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Bill" ADD COLUMN "refundedAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE "BillReturn" (
    "id" SERIAL NOT NULL,
    "returnNo" TEXT NOT NULL,
    "clientKey" TEXT,
    "billId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "creditAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "newItemsAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "refundAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "extraAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "refundCash" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "refundUpi" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "refundCard" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "refundOther" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "refunds" JSONB NOT NULL DEFAULT '[]',
    "extras" JSONB NOT NULL DEFAULT '[]',
    "dueAfter" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdById" INTEGER,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BillReturn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BillReturnItem" (
    "id" SERIAL NOT NULL,
    "returnId" INTEGER NOT NULL,
    "direction" TEXT NOT NULL,
    "billItemId" INTEGER,
    "stockItemId" INTEGER,
    "categoryId" INTEGER,
    "subCategoryId" INTEGER,
    "variantId" INTEGER,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "disposition" TEXT,
    "costPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "BillReturnItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BillReturn_returnNo_key" ON "BillReturn"("returnNo");
CREATE UNIQUE INDEX "BillReturn_clientKey_key" ON "BillReturn"("clientKey");
CREATE INDEX "BillReturn_billId_idx" ON "BillReturn"("billId");
CREATE INDEX "BillReturn_date_idx" ON "BillReturn"("date");
CREATE INDEX "BillReturnItem_returnId_idx" ON "BillReturnItem"("returnId");
CREATE INDEX "BillReturnItem_billItemId_idx" ON "BillReturnItem"("billItemId");

-- Restrict: a bill that has returns can never be removed by accident (the Recycle Bin only hides it, so this only guards hard deletes)
ALTER TABLE "BillReturn" ADD CONSTRAINT "BillReturn_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BillReturnItem" ADD CONSTRAINT "BillReturnItem_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "BillReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
