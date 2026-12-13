-- Offers / coupons: product links and gift product
ALTER TABLE "StoreOffer" ADD COLUMN "scopeType" TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE "StoreOffer" ADD COLUMN "scopeId" INTEGER;
ALTER TABLE "StoreOffer" ADD COLUMN "scopeName" TEXT;
ALTER TABLE "StoreOffer" ADD COLUMN "giftStockItemId" INTEGER;
ALTER TABLE "StoreOffer" ADD COLUMN "giftName" TEXT;
ALTER TABLE "StoreOffer" ADD COLUMN "giftQuantity" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "StoreOffer" ADD COLUMN "giftPrice" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Membership plans
CREATE TABLE "MembershipPlan" (
  "id" SERIAL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "durationValue" INTEGER NOT NULL DEFAULT 6,
  "durationUnit" TEXT NOT NULL DEFAULT 'MONTHS',
  "price" DOUBLE PRECISION NOT NULL,
  "maxUses" INTEGER,
  "benefits" JSONB NOT NULL DEFAULT '[]',
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Sold memberships
CREATE TABLE "CustomerMembership" (
  "id" SERIAL PRIMARY KEY,
  "planId" INTEGER REFERENCES "MembershipPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "customerId" INTEGER REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "mobile" TEXT NOT NULL,
  "mobileKey" TEXT NOT NULL,
  "customerName" TEXT,
  "planName" TEXT NOT NULL,
  "price" DOUBLE PRECISION NOT NULL,
  "maxUses" INTEGER,
  "benefits" JSONB NOT NULL DEFAULT '[]',
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "soldBillId" INTEGER REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "soldById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CustomerMembership_soldBillId_key" ON "CustomerMembership"("soldBillId");
CREATE INDEX "CustomerMembership_mobileKey_idx" ON "CustomerMembership"("mobileKey");

-- Bills that used a membership
CREATE TABLE "MembershipRedemption" (
  "id" SERIAL PRIMARY KEY,
  "membershipId" INTEGER NOT NULL REFERENCES "CustomerMembership"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "billId" INTEGER NOT NULL REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "otpChallengeId" INTEGER,
  "userId" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MembershipRedemption_membershipId_idx" ON "MembershipRedemption"("membershipId");
CREATE INDEX "MembershipRedemption_billId_idx" ON "MembershipRedemption"("billId");

-- One-time codes for membership use
CREATE TABLE "OtpChallenge" (
  "id" SERIAL PRIMARY KEY,
  "purpose" TEXT NOT NULL DEFAULT 'MEMBERSHIP',
  "mobileKey" TEXT NOT NULL,
  "membershipId" INTEGER,
  "planId" INTEGER,
  "codeHash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "tokenHash" TEXT,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OtpChallenge_mobileKey_createdAt_idx" ON "OtpChallenge"("mobileKey", "createdAt");
