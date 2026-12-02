import { prisma } from "@/lib/db";

// Deleting a category or sub-category is a SOFT delete: it is marked deleted and renamed "<name>#deleted-<id>" (so the name
// can be used again). It then disappears from the forms and lists, while past bills, purchases and stock lines keep their history.

const SUFFIX = /#deleted-\d+$/;
/** A name as people know it (without the soft-delete suffix); used for the names copied onto bill / purchase lines. */
export const cleanName = (n: string) => n.replace(SUFFIX, "");

/** Stock lines that are still in use: their category and sub-category are not deleted. */
export const activeStock = {
  category: { deletedAt: null },
  OR: [{ subCategoryId: null }, { subCategory: { deletedAt: null } }],
};

export async function softDeleteSubCategory(id: number): Promise<boolean> {
  const sub = await prisma.subCategory.findFirst({ where: { id, deletedAt: null } });
  if (!sub) return false;
  await prisma.subCategory.update({ where: { id }, data: { deletedAt: new Date(), name: `${sub.name}#deleted-${id}` } });
  return true;
}

/** Deletes the category and its sub-categories. Returns false when it doesn't exist (or is already deleted). */
export async function softDeleteCategory(id: number): Promise<boolean> {
  const cat = await prisma.category.findFirst({ where: { id, deletedAt: null }, include: { subCategories: { where: { deletedAt: null } } } });
  if (!cat) return false;
  const now = new Date();
  await prisma.$transaction([
    ...cat.subCategories.map((s) => prisma.subCategory.update({ where: { id: s.id }, data: { deletedAt: now, name: `${s.name}#deleted-${s.id}` } })),
    prisma.category.update({ where: { id }, data: { deletedAt: now, name: `${cat.name}#deleted-${id}` } }),
  ]);
  return true;
}

/** What still uses a category: stock lines, bill lines and purchase lines that are NOT in the Recycle Bin. */
const LIVE_COUNT = {
  stockItems: { where: { deletedAt: null } },
  items: { where: { bill: { deletedAt: null } } },
  purchaseItems: { where: { purchase: { deletedAt: null } } },
};

export interface Usage {
  name: string;
  /** sub-categories that would go with it (category only) */
  subCategories: string[];
  stockLines: number;
  billItems: number;
  purchaseItems: number;
  hasRecords: boolean;
}

export async function categoryUsage(id: number): Promise<Usage | null> {
  const c = await prisma.category.findFirst({
    where: { id, deletedAt: null },
    select: { name: true, subCategories: { where: { deletedAt: null }, select: { name: true }, orderBy: { name: "asc" } }, _count: { select: LIVE_COUNT } },
  });
  if (!c) return null;
  const n = c._count;
  return { name: c.name, subCategories: c.subCategories.map((s) => s.name), stockLines: n.stockItems, billItems: n.items, purchaseItems: n.purchaseItems, hasRecords: n.stockItems + n.items + n.purchaseItems > 0 };
}

export async function subCategoryUsage(id: number): Promise<Usage | null> {
  const s = await prisma.subCategory.findFirst({ where: { id, deletedAt: null }, select: { name: true, _count: { select: LIVE_COUNT } } });
  if (!s) return null;
  const n = s._count;
  return { name: s.name, subCategories: [], stockLines: n.stockItems, billItems: n.items, purchaseItems: n.purchaseItems, hasRecords: n.stockItems + n.items + n.purchaseItems > 0 };
}
