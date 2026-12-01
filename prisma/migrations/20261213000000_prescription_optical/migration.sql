-- AlterTable
ALTER TABLE "Prescription" ADD COLUMN     "doctorName" TEXT,
ADD COLUMN     "frameSize" TEXT,
ADD COLUMN     "lensCoating" TEXT,
ADD COLUMN     "lensType" TEXT,
ADD COLUMN     "odAdd" TEXT,
ADD COLUMN     "odVision" TEXT,
ADD COLUMN     "osAdd" TEXT,
ADD COLUMN     "osVision" TEXT,
ADD COLUMN     "pdFar" TEXT,
ADD COLUMN     "pdNear" TEXT;


-- Existing prescriptions: their single ADD applies to both eyes and their PD becomes the far PD.
UPDATE "Prescription" SET "odAdd" = "add", "osAdd" = "add", "pdFar" = "pd";
