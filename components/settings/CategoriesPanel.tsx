"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Category, StockItem } from "@/lib/types";
import { ConfirmDialog, EmptyState, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

type Sub = { id: number; name: string; categoryId: number; itemCount: number; hasStock: boolean };

/**
 * Settings → Categories: two separate flat lists on one page.
 *  1. Categories (add, rename in place, delete)
 *  2. Subcategories (add under a chosen category, delete), each tagged with its category.
 */
export default function CategoriesPanel() {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [busy, setBusy] = useState(false);

  // section 1
  const [addingCat, setAddingCat] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [deletingCat, setDeletingCat] = useState<Category | null>(null);
  // section 2
  const [addingSub, setAddingSub] = useState(false);
  const [parentId, setParentId] = useState("");
  const [newSub, setNewSub] = useState("");
  const [deletingSub, setDeletingSub] = useState<Sub | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, s, st] = await Promise.all([api<Category[]>("/api/categories"), api<Sub[]>("/api/subcategories"), api<StockItem[]>("/api/stock").catch(() => [] as StockItem[])]);
      setCategories(c);
      setSubs(s);
      setStock(st);
    } catch (e) {
      toast.error((e as Error).message);
      setCategories([]);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, done: string, after?: () => void) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      after?.();
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const addCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCat.trim();
    if (!name) return toast.error("Enter a category name");
    run(() => api("/api/categories", { method: "POST", json: { name } }), `Added ${name}`, () => {
      setNewCat("");
      setAddingCat(false);
    });
  };

  const saveRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    const name = renaming.name.trim();
    if (!name) return toast.error("Name is required");
    run(() => api(`/api/categories/${renaming.id}`, { method: "PUT", json: { name } }), "Category renamed", () => setRenaming(null));
  };

  const addSubcategory = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSub.trim();
    if (!parentId) return toast.error("Choose the category it belongs to");
    if (!name) return toast.error("Enter a subcategory name");
    run(() => api("/api/subcategories", { method: "POST", json: { categoryId: Number(parentId), name } }), `Added ${name}`, () => setNewSub("")); // the form stays open, with the same category, for the next one
  };

  if (categories === null) return <Spinner />;

  const subsOf = (c: Category) => c.subCategories ?? [];
  const nameOf = (id: number) => categories.find((c) => c.id === id)?.name ?? "—";
  const orderedSubs = [...subs].sort((a, b) => nameOf(a.categoryId).localeCompare(nameOf(b.categoryId)) || a.name.localeCompare(b.name));

  // ---- delete messages
  const catMessage = (c: Category) => {
    const kids = subsOf(c);
    const hasLine = stock.some((s) => s.categoryId === c.id && !s.subCategoryId);
    if (kids.length > 0) {
      return `Warning: Deleting '${c.name}' will also delete its ${kids.length} subcategor${kids.length === 1 ? "y" : "ies"} (${kids.map((k) => k.name).join(", ")}) and may affect existing stock lines. This cannot be undone. Delete anyway?`;
    }
    return `Delete category '${c.name}'? This cannot be undone.${hasLine ? " Its stock line is removed too." : ""}`;
  };
  const subMessage = (s: Sub) => {
    const line = stock.find((l) => l.subCategoryId === s.id);
    return line
      ? `Delete subcategory '${s.name}'? Its stock line (${line.currentStock} in stock) is removed too, and it will no longer appear in forms. Past bills keep the name.`
      : `Delete subcategory '${s.name}'? Existing stock lines using it will be unaffected but it will no longer appear in forms.`;
  };

  return (
    <div>
      {/* ───────────── Section 1: Categories ───────────── */}
      <section aria-label="Categories" className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">Categories</h2>
          <button type="button" className="btn-primary" onClick={() => setAddingCat((v) => !v)} aria-expanded={addingCat}>
            + Add Category
          </button>
        </div>

        {addingCat && (
          <form onSubmit={addCategory} className="mt-3 flex gap-2 rounded-lg bg-gray-50 p-3">
            <input className="input-sm" placeholder="Category name" aria-label="New category name" value={newCat} maxLength={60} onChange={(e) => setNewCat(e.target.value)} autoFocus />
            <button type="submit" className="btn-primary min-h-0 h-10 shrink-0 px-4 text-sm" disabled={busy}>Add</button>
            <button type="button" className="btn-secondary min-h-0 h-10 shrink-0 px-3 text-sm" onClick={() => setAddingCat(false)}>Cancel</button>
          </form>
        )}

        {categories.length === 0 ? (
          <EmptyState icon="🏷️" title="No categories yet" hint="Add one, e.g. Frame, Lens or Sunglasses." />
        ) : (
          <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
            {categories.map((c) => {
              const n = subsOf(c).length;
              const editing = renaming?.id === c.id;
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  {editing ? (
                    <form onSubmit={saveRename} className="flex min-w-0 flex-1 items-center gap-2">
                      <input className="input-sm" aria-label={`Rename ${c.name}`} value={renaming!.name} maxLength={60} onChange={(e) => setRenaming({ id: c.id, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === "Escape" && setRenaming(null)} />
                      <button type="submit" className="btn-primary min-h-0 h-9 px-3 text-sm" disabled={busy}>Save</button>
                      <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenaming(null)}>Cancel</button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900">{c.name}</p>
                        <p className="text-xs text-gray-500">{n} subcategor{n === 1 ? "y" : "ies"}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenaming({ id: c.id, name: c.name })} aria-label={`Edit ${c.name}`}>✏️ Edit</button>
                        <button type="button" className="btn-secondary min-h-0 h-9 border-red-300 px-3 text-sm text-red-600 hover:bg-red-50" onClick={() => setDeletingCat(c)} aria-label={`Delete ${c.name}`}>🗑️ Delete</button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ───────────── divider ───────────── */}
      <div className="my-8 flex items-center gap-3 text-xs font-semibold uppercase tracking-widest text-gray-400" role="separator">
        <span className="h-px flex-1 bg-gray-300" />
        Subcategories
        <span className="h-px flex-1 bg-gray-300" />
      </div>

      {/* ───────────── Section 2: Subcategories ───────────── */}
      <section aria-label="Subcategories" className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900">Subcategories</h2>
          <button type="button" className="btn-primary" onClick={() => setAddingSub((v) => !v)} aria-expanded={addingSub}>
            + Add Subcategory
          </button>
        </div>

        {addingSub && (
          <form onSubmit={addSubcategory} className="mt-3 grid gap-2 rounded-lg bg-gray-50 p-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]" aria-label="Add subcategory">
            <div>
              <label className="label" htmlFor="sub-parent">Category *</label>
              <select id="sub-parent" className="input-sm" value={parentId} onChange={(e) => setParentId(e.target.value)} autoFocus>
                <option value="">Select category…</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sub-name">Subcategory name *</label>
              <input id="sub-name" className="input-sm" placeholder="e.g. Metal Frames" value={newSub} maxLength={60} onChange={(e) => setNewSub(e.target.value)} />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn-primary min-h-0 h-10 px-4 text-sm" disabled={busy || categories.length === 0}>Add</button>
              <button type="button" className="btn-secondary min-h-0 h-10 px-3 text-sm" onClick={() => setAddingSub(false)}>Close</button>
            </div>
            {categories.length === 0 && <p className="text-xs text-amber-700 sm:col-span-3">Add a category first.</p>}
          </form>
        )}

        {orderedSubs.length === 0 ? (
          <EmptyState icon="🏷️" title="No subcategories yet" hint="Use “+ Add Subcategory” to add Metal Frames, Plastic Frames and so on." />
        ) : (
          <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
            {orderedSubs.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate font-medium text-gray-900">{s.name}</span>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600" title="Category">{nameOf(s.categoryId)}</span>
                </div>
                <button type="button" className="btn-secondary min-h-0 h-9 shrink-0 border-red-300 px-3 text-sm text-red-600 hover:bg-red-50" onClick={() => setDeletingSub(s)} aria-label={`Delete ${s.name}`}>🗑️ Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {deletingCat && (
        <ConfirmDialog
          title="Delete category?"
          message={catMessage(deletingCat)}
          busy={busy}
          onConfirm={() => run(() => api(`/api/categories/${deletingCat.id}`, { method: "DELETE" }), `Deleted ${deletingCat.name}`, () => setDeletingCat(null))}
          onCancel={() => setDeletingCat(null)}
        />
      )}
      {deletingSub && (
        <ConfirmDialog
          title="Delete subcategory?"
          message={subMessage(deletingSub)}
          busy={busy}
          onConfirm={() => run(() => api(`/api/subcategories/${deletingSub.id}`, { method: "DELETE" }), `Deleted ${deletingSub.name}`, () => setDeletingSub(null))}
          onCancel={() => setDeletingSub(null)}
        />
      )}
    </div>
  );
}
