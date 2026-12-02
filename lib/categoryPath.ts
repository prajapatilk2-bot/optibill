// The category path of a bill line: "Branded Frame › VOGUE › VM1234": only the levels that were chosen (Category, Subcategory, Variant).
// The names are snapshots saved on the line, so old bills keep reading the same after a rename or delete.

type PathLine = { description?: string | null; categoryName?: string | null; subCategoryName?: string | null; variantName?: string | null };

export const PATH_SEPARATOR = " › ";

/** The chosen levels, top to bottom (the last one is the deepest level). Empty when the line has no category. */
export function categoryLevels(it: PathLine): string[] {
  return [it.categoryName, it.subCategoryName, it.variantName].map((n) => (n ?? "").trim()).filter(Boolean);
}

/** "Branded Frame › VOGUE › VM1234", or "" when the line has no category. */
export const categoryPath = (it: PathLine) => categoryLevels(it).join(PATH_SEPARATOR);

const norm = (s: string) => s.toLowerCase().replace(/[›>\s]+/g, " ").trim();

/**
 * The path to print under the item description: nothing when there is no category, and nothing when the description already IS the
 * path (the bill form fills it in as "Lens Progressive Index 1.60"): it would only repeat itself.
 */
export function pathUnderDescription(it: PathLine): string {
  const path = categoryPath(it);
  if (!path) return "";
  return norm(it.description ?? "") === norm(path) ? "" : path;
}
