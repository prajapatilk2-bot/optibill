"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, qs } from "@/lib/api";

export interface ProductOption {
  id: number;
  name: string;
  description: string | null;
  sellingPrice: number | null;
  quantity: number;
  unit: string | null;
  /** where the product lives (it may be under a deeper level than the one chosen on the bill row) */
  categoryId?: number;
  subCategoryId?: number | null;
  variantId?: number | null;
}

// One fetch per category / sub-category for the whole page (every bill row shares it)
const cache = new Map<string, Promise<ProductOption[]>>();
function loadProducts(categoryId: string, subCategoryId: string, variantId: string): Promise<ProductOption[]> {
  const key = `${categoryId}:${subCategoryId}:${variantId}`;
  let p = cache.get(key);
  if (!p) {
    p = api<ProductOption[]>(`/api/stock/by-category${qs({ categoryId, subcategoryId: subCategoryId, variantId })}`).catch((e) => {
      cache.delete(key); // try again next time
      throw e;
    });
    cache.set(key, p);
  }
  return p;
}
/** Forget the cached lists (call after stock changes, e.g. when a bill is saved). */
export const resetProductCache = () => cache.clear();

/**
 * Product combobox for a bill row: the stock products of the row's category / sub-category, searchable, with
 * "— Enter manually —" first. Picking one reports it (the row fills description and price); ✕ Clear goes back to manual.
 */
export default function ProductPicker({
  categoryId,
  subCategoryId,
  variantId = "",
  value,
  onPick,
  ariaLabel = "Product",
}: {
  categoryId: string;
  subCategoryId: string;
  variantId?: string;
  value: string; // the picked stock line id ("" = none)
  onPick: (p: ProductOption | null) => void;
  ariaLabel?: string;
}) {
  const [options, setOptions] = useState<ProductOption[] | null>(null); // null = loading
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!categoryId) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    setOptions(null);
    loadProducts(categoryId, subCategoryId, variantId)
      .then((o) => !cancelled && setOptions(o))
      .catch(() => !cancelled && setOptions([]));
    return () => {
      cancelled = true;
    };
  }, [categoryId, subCategoryId, variantId]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    searchRef.current?.focus();
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const shown = useMemo(() => (options ?? []).filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase())), [options, query]);
  const selected = options?.find((o) => String(o.id) === value) ?? null;
  const label = (o: ProductOption) => (o.quantity > 0 ? `${o.name} (${o.quantity} in stock)` : `${o.name} (out of stock)`);

  if (!categoryId) return <p className="px-1 text-xs text-gray-400">Choose a category first</p>;
  if (options === null) return <p className="px-1 text-xs text-gray-400" role="status">Loading products…</p>;
  if (options.length === 0 && !value) return <p className="px-1 text-xs text-gray-500" title="No product is set up in Stock for this category">No products in stock — enter manually</p>;

  function choose(o: ProductOption | null) {
    onPick(o);
    setOpen(false);
    setQuery("");
  }
  // option 0 is "— Enter manually —", then the filtered products
  const count = shown.length + 1;
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(count - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active === 0 ? null : shown[active - 1] ?? null);
    }
  }

  return (
    <div ref={root} className="relative" onKeyDown={onKey}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={`input-sm flex min-w-0 flex-1 items-center justify-between gap-1 text-left ${selected ? "font-medium text-gray-900" : "text-gray-500"}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel}
          title={selected ? label(selected) : undefined}
          onClick={() => {
            setOpen((v) => !v);
            setActive(0);
          }}
        >
          <span className="truncate">{selected ? label(selected) : "— Enter manually —"}</span>
          <span aria-hidden className="text-xs text-gray-400">▾</span>
        </button>
        {value && (
          <button type="button" className="shrink-0 rounded px-1 text-xs font-medium text-gray-500 hover:bg-red-50 hover:text-red-600" onClick={() => choose(null)} aria-label="Clear product">
            ✕ Clear
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 min-w-[14rem] rounded-lg border border-gray-200 bg-white p-1 shadow-lg" role="presentation">
          <input
            ref={searchRef}
            className="input-sm mb-1"
            placeholder="Search products…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            aria-label="Search products"
          />
          <ul role="listbox" aria-label="Products" className="max-h-56 overflow-y-auto">
            <li role="option" aria-selected={!value} className={`cursor-pointer rounded px-2 py-1.5 text-sm text-gray-600 ${active === 0 ? "bg-indigo-50" : "hover:bg-gray-50"}`} onMouseEnter={() => setActive(0)} onClick={() => choose(null)}>
              — Enter manually —
            </li>
            {shown.map((o, i) => (
              <li
                key={o.id}
                role="option"
                aria-selected={String(o.id) === value}
                className={`cursor-pointer rounded px-2 py-1.5 text-sm ${o.quantity > 0 ? "text-gray-900" : "text-gray-400"} ${active === i + 1 ? "bg-indigo-50" : "hover:bg-gray-50"}`}
                onMouseEnter={() => setActive(i + 1)}
                onClick={() => choose(o)}
              >
                {label(o)}
                {o.sellingPrice != null && <span className="ml-2 text-xs text-gray-500">₹{o.sellingPrice}</span>}
              </li>
            ))}
            {shown.length === 0 && <li className="px-2 py-1.5 text-xs text-gray-400">No product matches “{query}”</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
