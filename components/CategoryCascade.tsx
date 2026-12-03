"use client";

import type { Category } from "@/lib/types";
import SearchSelect from "@/components/SearchSelect";
import { api } from "@/lib/api";

export interface CascadeValue {
  categoryId: string; // "" = nothing chosen
  subCategoryId: string; // "" = none
  variantId: string; // "" = none
}
export const EMPTY_CASCADE: CascadeValue = { categoryId: "", subCategoryId: "", variantId: "" };

/** "Lens Progressive Index 1.60": the names of the chosen levels (only the ones chosen) joined by a space. */
export function cascadeText(categories: Category[], v: CascadeValue): string {
  const cat = categories.find((c) => String(c.id) === v.categoryId);
  const sub = cat?.subCategories?.find((s) => String(s.id) === v.subCategoryId);
  const variant = sub?.variants?.find((x) => String(x.id) === v.variantId);
  return [cat?.name, sub?.name, variant?.name].filter(Boolean).join(" ");
}

/**
 * Three searchable dropdowns (type to filter), one after the other: Category, then its Subcategory, then that Subcategory's Variant. Only the first is
 * required to go on: a level is offered once the one above is chosen (and only when it has choices), and changing a level
 * clears the ones below it. Used by the bill form and the stock form.
 */
export default function CategoryCascade({
  categories,
  value,
  onChange,
  className = "input-sm",
  disabled = false,
  idPrefix,
  labelPrefix = "",
  autoFocus,
  placeholder = "Category…",
  onCategoriesChange,
}: {
  categories: Category[];
  value: CascadeValue;
  onChange: (v: CascadeValue) => void;
  className?: string;
  disabled?: boolean;
  idPrefix?: string;
  labelPrefix?: string; // e.g. "Item 2 " for screen readers
  autoFocus?: boolean;
  placeholder?: string;
  /** Give the parent's category list: the variant dropdown then offers "+ Create variant '…'" and the new variant is added to the list */
  onCategoriesChange?: (update: (list: Category[]) => Category[]) => void;
}) {
  const cat = categories.find((c) => String(c.id) === value.categoryId);
  const subs = cat?.subCategories ?? [];
  const sub = subs.find((s) => String(s.id) === value.subCategoryId);
  const variants = sub?.variants ?? [];
  const id = (s: string) => (idPrefix ? `${idPrefix}-${s}` : undefined);

  const opts = (list: { id: number; name: string }[]) => list.map((x) => ({ value: String(x.id), label: x.name }));
  return (
    <div className="space-y-1">
      <SearchSelect
        id={id("cat")}
        autoFocus={autoFocus}
        disabled={disabled}
        className={className}
        ariaLabel={`${labelPrefix}Category`}
        placeholder={placeholder}
        emptyLabel="— None —"
        options={opts(categories)}
        value={value.categoryId}
        onChange={(v) => onChange({ categoryId: v, subCategoryId: "", variantId: "" })}
      />
      {cat && subs.length > 0 && (
        <SearchSelect
          id={id("sub")}
          disabled={disabled}
          className={className}
          ariaLabel={`${labelPrefix}Subcategory`}
          placeholder="Subcategory (optional)…"
          emptyLabel="— None —"
          options={opts(subs)}
          value={value.subCategoryId}
          onChange={(v) => onChange({ categoryId: value.categoryId, subCategoryId: v, variantId: "" })}
        />
      )}
      {sub && (variants.length > 0 || !!onCategoriesChange) && (
        <SearchSelect
          id={id("variant")}
          disabled={disabled}
          className={className}
          ariaLabel={`${labelPrefix}Variant`}
          placeholder="Variant (optional)…"
          emptyLabel="— None —"
          options={opts(variants)}
          value={value.variantId}
          onChange={(v) => onChange({ ...value, variantId: v })}
          createLabel="variant"
          onCreateNew={
            onCategoriesChange
              ? async (name) => {
                  // POST /api/variants { subCategoryId, name }: the new variant is added to the category list and then picked
                  const made = await api<{ id: number; name: string; subCategoryId: number }>("/api/variants", { method: "POST", json: { subCategoryId: sub.id, name } });
                  onCategoriesChange((list) => list.map((c) => ({ ...c, subCategories: (c.subCategories ?? []).map((s) => (s.id === sub.id ? { ...s, variants: [...(s.variants ?? []), { id: made.id, name: made.name, subCategoryId: made.subCategoryId }] } : s)) })));
                  return made;
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
