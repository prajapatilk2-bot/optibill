-- Store-level promotions (offers, coupons, memberships)
CREATE TABLE "StoreOffer" (
  "id"            SERIAL PRIMARY KEY,
  "name"          TEXT NOT NULL,
  "type"          TEXT NOT NULL DEFAULT 'OFFER',
  "description"   TEXT,
  "discountType"  TEXT NOT NULL DEFAULT 'PERCENT',
  "discountValue" DOUBLE PRECISION NOT NULL,
  "code"          TEXT,
  "isActive"      BOOLEAN NOT NULL DEFAULT false,
  "validFrom"     TIMESTAMP(3),
  "validTo"       TIMESTAMP(3),
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
