-- Account lockout + session versioning
ALTER TABLE "User" ADD COLUMN "lockedUntil" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- Security event log
CREATE TABLE "SecurityLog" (
    "id" SERIAL NOT NULL,
    "eventType" TEXT NOT NULL,
    "ip" TEXT NOT NULL,
    "userId" TEXT,
    "shopId" TEXT,
    "details" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SecurityLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SecurityLog_createdAt_idx" ON "SecurityLog"("createdAt");
CREATE INDEX "SecurityLog_eventType_createdAt_idx" ON "SecurityLog"("eventType", "createdAt");

-- Support tickets (shop side)
CREATE TABLE "SupportTicket" (
    "id" SERIAL NOT NULL,
    "ticketCode" TEXT NOT NULL,
    "shopId" TEXT,
    "userId" INTEGER,
    "issueType" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "screenshotUrl" TEXT,
    "contactEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "masterNote" TEXT,
    "syncedAt" TIMESTAMP(3),
    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SupportTicket_ticketCode_key" ON "SupportTicket"("ticketCode");
CREATE INDEX "SupportTicket_createdAt_idx" ON "SupportTicket"("createdAt");

-- Support tickets received from client deployments (master side)
CREATE TABLE "ClientSupportTicket" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientLicenseKey" TEXT NOT NULL,
    "shopName" TEXT NOT NULL,
    "deployedUrl" TEXT NOT NULL,
    "ticketCode" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "screenshotUrl" TEXT,
    "contactEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "masterNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "ClientSupportTicket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClientSupportTicket_clientId_ticketCode_key" ON "ClientSupportTicket"("clientId", "ticketCode");
CREATE INDEX "ClientSupportTicket_status_createdAt_idx" ON "ClientSupportTicket"("status", "createdAt");
ALTER TABLE "ClientSupportTicket" ADD CONSTRAINT "ClientSupportTicket_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
