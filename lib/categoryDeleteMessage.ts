/** What deleting a category / sub-category affects (GET /api/categories/[id]/usage, /api/subcategories/[id]/usage). */
export interface CategoryUsage {
  name: string;
  subCategories: string[];
  /** variants that go with a sub-category */
  variants?: string[];
  stockLines: number;
  billItems: number;
  purchaseItems: number;
  hasRecords: boolean;
}

const RECORDS = "Deleting will remove it from future bills but keep history.";

export function categoryDeleteMessage(u: CategoryUsage): string {
  const n = u.subCategories.length;
  const subs = n > 0 ? `Deleting '${u.name}' also removes its ${n} subcategor${n === 1 ? "y" : "ies"} (${u.subCategories.join(", ")}). ` : "";
  if (u.hasRecords) return `${subs}This category has existing records. ${RECORDS}`;
  return n > 0 ? `${subs}It will no longer appear in forms.` : `Delete category '${u.name}'? It will no longer appear in forms.`;
}

export function subCategoryDeleteMessage(u: CategoryUsage): string {
  const n = u.variants?.length ?? 0;
  const vars = n > 0 ? `Deleting '${u.name}' also removes its ${n} variant${n === 1 ? "" : "s"} (${u.variants!.join(", ")}). ` : "";
  if (u.hasRecords) return `${vars}This subcategory has existing records. ${RECORDS}`;
  return n > 0 ? `${vars}It will no longer appear in forms.` : `Delete subcategory '${u.name}'? It will no longer appear in forms.`;
}

export function variantDeleteMessage(u: CategoryUsage): string {
  return u.hasRecords ? `This variant has existing records. ${RECORDS}` : `Delete variant '${u.name}'? It will no longer appear in forms.`;
}
