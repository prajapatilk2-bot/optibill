-- Gift price options on offers / coupons, and display-only flags on bill lines.
ALTER TABLE "StoreOffer" ADD COLUMN "giftChargeInBill" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "StoreOffer" ADD COLUMN "giftShowPrice" BOOLEAN NOT NULL DEFAULT true;
-- Offers made before this change: a gift with price 0 was free, a gift with a price was charged. Keep exactly that.
UPDATE "StoreOffer" SET "giftChargeInBill" = ("giftPrice" > 0);

ALTER TABLE "BillItem" ADD COLUMN "hidePrice" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BillItem" ADD COLUMN "listPrice" DOUBLE PRECISION;
