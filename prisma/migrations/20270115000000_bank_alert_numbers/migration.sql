-- The bank WhatsApp numbers whose credit alerts may auto-confirm a payment request (owner-set; empty = off)
ALTER TABLE "ShopSettings" ADD COLUMN "bankAlertNumbers" TEXT;
