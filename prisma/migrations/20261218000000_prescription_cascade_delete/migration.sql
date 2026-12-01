-- A prescription belongs to its customer: deleting the customer removes the prescription too (was ON DELETE SET NULL).
-- DropForeignKey
ALTER TABLE "Prescription" DROP CONSTRAINT "Prescription_customerId_fkey";

-- AddForeignKey
ALTER TABLE "Prescription" ADD CONSTRAINT "Prescription_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
