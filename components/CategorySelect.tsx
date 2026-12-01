"use client";

import type { Category, StockItem } from "@/lib/types";
import { categoryOptionLabel, subCategoryOptionLabel } from "@/lib/stock";

export interface CategoryChoice {
  categoryId: string; // "" = nothing chosen
  subCategoryId: string; // "" = none
}

/**
 * One dropdown for category + subcategory:
 *   ── Frames ──            (group heading, not selectable)
 *      Metal Frames         (selectable)
 *      Plastic Frames       (selectable)
 *   Accessories             (no subcategories: the category itself is the option)
 * Picking a subcategory sets both ids. An older item saved with only a category that has subcategories stays selectable as
 * "<Category> (no subcategory)" so editing it doesn't lose the choice.
 */
export default function CategorySelect({
  categories,
  value,
  onChange,
  stock,
  placeholder = "Category…",
  ariaLabel = "Category",
  className = "input-sm",
  disabled = false,
  id,
  autoFocus,
}: {
  categories: Category[];
  value: CategoryChoice;
  onChange: (v: CategoryChoice) => void;
  stock?: StockItem[]; // adds "(12 in stock)" style hints to the options
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  autoFocus?: boolean;
}) {
  const encode = (v: CategoryChoice) => (v.subCategoryId ? `s:${v.subCategoryId}` : v.categoryId ? `c:${v.categoryId}` : "");
  const decode = (raw: string): CategoryChoice => {
    if (raw.startsWith("s:")) {
      const sid = Number(raw.slice(2));
      const cat = categories.find((c) => (c.subCategories ?? []).some((s) => s.id === sid));
      return cat ? { categoryId: String(cat.id), subCategoryId: String(sid) } : { categoryId: "", subCategoryId: "" };
    }
    if (raw.startsWith("c:")) return { categoryId: raw.slice(2), subCategoryId: "" };
    return { categoryId: "", subCategoryId: "" };
  };
  const cur = encode(value);

  return (
    <select id={id} autoFocus={autoFocus} disabled={disabled} className={className} value={cur} onChange={(e) => onChange(decode(e.target.value))} aria-label={ariaLabel}>
      <option value="">{placeholder}</option>
      {categories.map((c) => {
        const subs = c.subCategories ?? [];
        if (subs.length === 0) {
          return (
            <option key={c.id} value={`c:${c.id}`}>
              {stock ? categoryOptionLabel(c, stock) : c.name}
            </option>
          );
        }
        return (
          <optgroup key={c.id} label={`── ${c.name} ──`}>
            {cur === `c:${c.id}` && <option value={`c:${c.id}`}>{c.name} (no subcategory)</option>}
            {subs.map((s) => (
              <option key={s.id} value={`s:${s.id}`}>
                {stock ? subCategoryOptionLabel(s, stock) : s.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}
