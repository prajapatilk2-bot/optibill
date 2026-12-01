-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "lastReminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "annualReminderDays" INTEGER NOT NULL DEFAULT 365,
ADD COLUMN     "annualReminderEnabled" BOOLEAN NOT NULL DEFAULT true;

