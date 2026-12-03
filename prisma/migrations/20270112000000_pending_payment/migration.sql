-- Advance payments asked for on WhatsApp before the bill is saved
CREATE TABLE "PendingPayment" (
    "id" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerName" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "billId" INTEGER,
    "sessionKey" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "paymentApp" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PendingPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PendingPayment_sessionKey_idx" ON "PendingPayment"("sessionKey");
CREATE INDEX "PendingPayment_status_expiresAt_idx" ON "PendingPayment"("status", "expiresAt");
