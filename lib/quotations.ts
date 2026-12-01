import { prisma } from "@/lib/db";

/**
 * Marks every OPEN quotation that is past its validity (created + validDays x 24 h) as EXPIRED. Returns how many.
 * The daily cron does this; it is also called when quotations are listed / opened / converted, so a shop whose cron
 * is not running still sees the right status.
 */
export async function expireQuotations(): Promise<number> {
  return prisma.$executeRaw`
    UPDATE "Bill" SET "quotationStatus" = 'EXPIRED'
    WHERE "type" = 'QUOTATION' AND "quotationStatus" = 'OPEN' AND "quotationValidDays" IS NOT NULL
      AND "createdAt" + ("quotationValidDays" * INTERVAL '1 day') < NOW()`;
}
