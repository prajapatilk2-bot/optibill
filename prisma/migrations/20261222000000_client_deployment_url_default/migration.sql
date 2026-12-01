-- A client is created without an address; the deployment pipeline fills it in when the deployment goes live.
-- AlterTable
ALTER TABLE "Client" ALTER COLUMN "deploymentUrl" SET DEFAULT '';
