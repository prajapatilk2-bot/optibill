-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "whatsappApiKey" TEXT,
ADD COLUMN     "whatsappAutoSend" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappAutoSendStatus" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappServerUrl" TEXT,
ADD COLUMN     "whatsappSessionId" TEXT;

