-- Which channel confirmed a payment request, and the "UPI app may have returned" hint (never a confirmation)
ALTER TABLE "PendingPayment" ADD COLUMN "confirmedVia" TEXT;
ALTER TABLE "PendingPayment" ADD COLUMN "returnedAt" TIMESTAMP(3);
