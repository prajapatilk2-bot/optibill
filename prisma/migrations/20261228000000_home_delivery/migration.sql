-- Home delivery v2: the shop chooses a fixed charge or a per-km rate, and the delivery request is stored on the bill itself.

-- Shop settings. Shops that already had a per-km rate keep working as "per_km"; everyone else starts "fixed".
ALTER TABLE "ShopSettings" ADD COLUMN "deliveryChargeType" TEXT NOT NULL DEFAULT 'fixed';
ALTER TABLE "ShopSettings" ADD COLUMN "deliveryFixedCharge" DOUBLE PRECISION;
UPDATE "ShopSettings" SET "deliveryChargeType" = 'per_km' WHERE "deliveryPerKm" > 0;

-- The request on the bill
ALTER TABLE "Bill" ADD COLUMN "deliveryRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bill" ADD COLUMN "deliveryAddress" TEXT;
ALTER TABLE "Bill" ADD COLUMN "deliveryPaymentMethod" TEXT;
ALTER TABLE "Bill" ADD COLUMN "deliveryStatus" TEXT;
ALTER TABLE "Bill" ADD COLUMN "deliveryCharge" DOUBLE PRECISION;
ALTER TABLE "Bill" ADD COLUMN "deliveryDistanceKm" DOUBLE PRECISION;
ALTER TABLE "Bill" ADD COLUMN "deliveryRequestedAt" TIMESTAMP(3);

-- Carry over requests that are still open from the old DeliveryRequest table (cancelled ones are dropped):
-- the latest PENDING / CONFIRMED request of each bill. Old requests were always cash on delivery.
UPDATE "Bill" b SET
  "deliveryRequested" = true,
  "deliveryAddress" = r."address",
  "deliveryPaymentMethod" = 'COD',
  "deliveryCharge" = r."deliveryCharge",
  "deliveryDistanceKm" = r."distanceKm",
  "deliveryRequestedAt" = r."requestedAt",
  "deliveryStatus" = CASE
    WHEN b."orderStatus" = 'DELIVERED' THEN 'DELIVERED'
    WHEN b."orderStatus" = 'OUT_FOR_DELIVERY' THEN 'OUT'
    WHEN r."status" = 'CONFIRMED' THEN 'CONFIRMED'
    ELSE 'REQUESTED'
  END
FROM (
  SELECT DISTINCT ON ("billId") "billId", "address", "deliveryCharge", "distanceKm", "requestedAt", "status"
  FROM "DeliveryRequest"
  WHERE "status" IN ('PENDING', 'CONFIRMED')
  ORDER BY "billId", "requestedAt" DESC
) r
WHERE b."id" = r."billId";
