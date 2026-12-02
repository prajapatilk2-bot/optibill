"use client";

import type { Category } from "@/lib/types";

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
 * Three dropdowns, one after the other: Category, then its Subcategory, then that Subcategory's Variant. Only the first is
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
}) {
  const cat = categories.find((c) => String(c.id) === value.categoryId);
  const subs = cat?.subCategories ?? [];
  const sub = subs.find((s) => String(s.id) === value.subCategoryId);
  const variants = sub?.variants ?? [];
  const id = (s: string) => (idPrefix ? `${idPrefix}-${s}` : undefined);

  return (
    <div className="space-y-1">
      <select
        id={id("cat")}
        autoFocus={autoFocus}
        disabled={disabled}
        className={className}
        aria-label={`${labelPrefix}Category`}
        value={value.categoryId}
        onChange={(e) => onChange({ categoryId: e.target.value, subCategoryId: "", variantId: "" })}
      >
        <option value="">{placeholder}</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
      {cat && subs.length > 0 && (
        <select
          id={id("sub")}
          disabled={disabled}
          className={className}
          aria-label={`${labelPrefix}Subcategory`}
          value={value.subCategoryId}
          onChange={(e) => onChange({ categoryId: value.categoryId, subCategoryId: e.target.value, variantId: "" })}
        >
          <option value="">Subcategory (optional)…</option>
          {subs.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      )}
      {sub && variants.length > 0 && (
        <select
          id={id("variant")}
          disabled={disabled}
          className={className}
          aria-label={`${labelPrefix}Variant`}
          value={value.variantId}
          onChange={(e) => onChange({ ...value, variantId: e.target.value })}
        >
          <option value="">Variant (optional)…</option>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
      )}
    </div>
  );
}
