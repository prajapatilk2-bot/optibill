-- The UPI transaction reference (tr=) of an advance payment request. Only the reference text is stored; the QR code is drawn from it on request.
ALTER TABLE "PendingPayment" ADD COLUMN "upiReference" TEXT;
CREATE UNIQUE INDEX "PendingPayment_upiReference_key" ON "PendingPayment"("upiReference");
