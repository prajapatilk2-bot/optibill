-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('NOT_DEPLOYED', 'CREATING_DB', 'CREATING_PROJECT', 'DEPLOYING', 'LIVE', 'FAILED');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "dbProjectId" TEXT,
ADD COLUMN     "deployedAt" TIMESTAMP(3),
ADD COLUMN     "deploymentError" TEXT,
ADD COLUMN     "deploymentStartedAt" TIMESTAMP(3),
ADD COLUMN     "deploymentStatus" "DeploymentStatus" NOT NULL DEFAULT 'NOT_DEPLOYED',
ADD COLUMN     "vercelDeploymentId" TEXT,
ADD COLUMN     "vercelProjectId" TEXT;
