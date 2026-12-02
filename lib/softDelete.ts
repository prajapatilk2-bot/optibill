import { Prisma } from "@prisma/client";

// Recycle Bin: Bill, Prescription, StockItem, Supplier and Purchase are never removed when "deleted": they get deletedAt and
// disappear from the app. This client extension adds `deletedAt: null` to EVERY read of those models (findMany / findFirst /
// findUnique / count / aggregate / groupBy), so a deleted record can't show up in a list, a search, a picker, a report or a total
// by accident. (Customer, Category and SubCategory already filter on deletedAt where they are read.)
//
// A query that mentions `deletedAt` itself is left alone: the Recycle Bin asks for `deletedAt: { not: null }`, and code that
// must see every record (e.g. the next bill number: a deleted bill keeps its number) uses includeDeleted().
// Reads through a RELATION (an include / select / relation filter) are not touched by this: those say `deletedAt: null` themselves.

export const SOFT_DELETE_MODELS = ["Bill", "Prescription", "StockItem", "Supplier", "Purchase"] as const;
const MODELS = new Set<string>(SOFT_DELETE_MODELS);
const READS = new Set(["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "aggregate", "groupBy"]);

export const softDeleteExtension = Prisma.defineExtension({
  name: "soft-delete",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (model && MODELS.has(model) && READS.has(operation)) {
          const a = args as { where?: Record<string, unknown> };
          if (!a.where || !("deletedAt" in a.where)) a.where = { ...(a.where ?? {}), deletedAt: null };
        }
        return query(args);
      },
    },
  },
});

/** Marks a `where` as "deleted or not, I want both" (the key is present but undefined, so Prisma ignores it). */
export const includeDeleted = <T extends object>(where: T): T & { deletedAt: undefined } => ({ ...where, deletedAt: undefined });

/** A prescription whose bill is in the Recycle Bin is shown without that bill link (the bill is gone from the app until restored). */
export function hideDeletedLink<T extends { linkedBill?: ({ deletedAt?: Date | null } & Record<string, unknown>) | null }>(rx: T): Omit<T, "linkedBill"> & { linkedBill: Omit<NonNullable<T["linkedBill"]>, "deletedAt"> | null } {
  const { linkedBill, ...rest } = rx;
  if (!linkedBill || linkedBill.deletedAt) return { ...rest, linkedBill: null };
  const { deletedAt: _d, ...bill } = linkedBill;
  void _d;
  return { ...rest, linkedBill: bill } as never;
}
