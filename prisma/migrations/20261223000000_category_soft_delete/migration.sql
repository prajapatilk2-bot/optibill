-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SubCategory" ADD COLUMN     "deletedAt" TIMESTAMP(3);
