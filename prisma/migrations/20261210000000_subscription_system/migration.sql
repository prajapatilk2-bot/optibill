-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "licenseKey" TEXT,
ADD COLUMN     "ownerEmail" TEXT,
ADD COLUMN     "ownerPhone" TEXT,
ADD COLUMN     "subscriptionEnd" TIMESTAMP(3),
ADD COLUMN     "subscriptionStatus" TEXT NOT NULL DEFAULT 'TRIAL',
ADD COLUMN     "trialDays" INTEGER NOT NULL DEFAULT 14;

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "shopName" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "ownerEmail" TEXT NOT NULL,
    "ownerPhone" TEXT NOT NULL,
    "deploymentUrl" TEXT NOT NULL,
    "licenseKey" TEXT NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'BASIC',
    "subscriptionStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subscriptionEnd" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "settingsPrefill" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientLog" (
    "id" SERIAL NOT NULL,
    "clientId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Client_licenseKey_key" ON "Client"("licenseKey");

-- CreateIndex
CREATE INDEX "ClientLog_clientId_createdAt_idx" ON "ClientLog"("clientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShopSettings_licenseKey_key" ON "ShopSettings"("licenseKey");

-- AddForeignKey
ALTER TABLE "ClientLog" ADD CONSTRAINT "ClientLog_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Shops that already exist keep working: no trial clock, no expiry (only new deployments start on a trial).
UPDATE "ShopSettings" SET "subscriptionStatus" = 'ACTIVE';
