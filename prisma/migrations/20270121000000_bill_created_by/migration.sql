-- Add createdById to Bill for auditing which user created each bill (admin-only)
ALTER TABLE "Bill" ADD COLUMN "createdById" INTEGER REFERENCES "User"("id") ON DELETE SET NULL;
