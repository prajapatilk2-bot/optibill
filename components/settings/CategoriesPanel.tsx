"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Category, StockItem } from "@/lib/types";
import { ConfirmDialog, EmptyState, Spinner } from "@/components/ui";
import { categoryDeleteMessage, subCategoryDeleteMessage, variantDeleteMessage, type CategoryUsage } from "@/lib/categoryDeleteMessage";
import { useToast } from "@/components/Toast";

type Sub = { id: number; name: string; categoryId: number; itemCount: number; hasStock: boolean };

/**
 * Settings → Categories: two lists on one page, three levels in all (Category → Subcategory → Variant).
 *  1. Categories (add, rename in place, delete)
 *  2. Subcategories (add under a chosen category, edit the name, delete), each tagged with its category, with its Variants
 *     underneath (add, edit, delete), e.g. Lens → Progressive → Index 1.60.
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
  const [renamingSub, setRenamingSub] = useState<{ id: number; name: string } | null>(null);
  // variants (the third level, shown under their subcategory)
  const [addingVariantFor, setAddingVariantFor] = useState<number | null>(null);
  const [newVariant, setNewVariant] = useState("");
  const [renamingVariant, setRenamingVariant] = useState<{ id: number; name: string } | null>(null);
  const [deletingVariant, setDeletingVariant] = useState<{ id: number; name: string } | null>(null);
  const [deleteMsg, setDeleteMsg] = useState(""); // the warning shown in the delete confirmation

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

  const saveSubRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingSub) return;
    const name = renamingSub.name.trim();
    if (!name) return toast.error("Name is required");
    run(() => api(`/api/subcategories/${renamingSub.id}`, { method: "PUT", json: { name } }), "Subcategory renamed", () => setRenamingSub(null));
  };
  const addVariant = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newVariant.trim();
    if (addingVariantFor === null) return;
    if (!name) return toast.error("Enter a variant name");
    run(() => api("/api/variants", { method: "POST", json: { subCategoryId: addingVariantFor, name } }), `Added ${name}`, () => setNewVariant("")); // stays open for the next one
  };
  const saveVariantRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingVariant) return;
    const name = renamingVariant.name.trim();
    if (!name) return toast.error("Name is required");
    run(() => api(`/api/variants/${renamingVariant.id}`, { method: "PUT", json: { name } }), "Variant renamed", () => setRenamingVariant(null));
  };

  if (categories === null) return <Spinner />;
  const variantsOf = (s: Sub) => categories.find((c) => c.id === s.categoryId)?.subCategories?.find((x) => x.id === s.id)?.variants ?? [];

  const subsOf = (c: Category) => c.subCategories ?? [];
  const nameOf = (id: number) => categories.find((c) => c.id === id)?.name ?? "—";
  const orderedSubs = [...subs].sort((a, b) => nameOf(a.categoryId).localeCompare(nameOf(b.categoryId)) || a.name.localeCompare(b.name));

  // ---- delete: ask the server what the category / subcategory is used by, then confirm with the right warning
  async function askCategory(c: Category) {
    try {
      setDeleteMsg(categoryDeleteMessage(await api<CategoryUsage>(`/api/categories/${c.id}/usage`)));
      setDeletingCat(c);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function askVariant(v: { id: number; name: string }) {
    try {
      setDeleteMsg(variantDeleteMessage(await api<CategoryUsage>(`/api/variants/${v.id}/usage`)));
      setDeletingVariant(v);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function askSub(sub: Sub) {
    try {
      setDeleteMsg(subCategoryDeleteMessage(await api<CategoryUsage>(`/api/subcategories/${sub.id}/usage`)));
      setDeletingSub(sub);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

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
                        <button type="button" className="btn-secondary min-h-0 h-9 border-red-300 px-3 text-sm text-red-600 hover:bg-red-50" onClick={() => askCategory(c)} aria-label={`Delete ${c.name}`}>🗑️ Delete</button>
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
            {orderedSubs.map((s) => {
              const vs = variantsOf(s);
              const editingSub = renamingSub?.id === s.id;
              return (
                <li key={s.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {editingSub ? (
                      <form onSubmit={saveSubRename} className="flex min-w-0 flex-1 items-center gap-2">
                        <input className="input-sm" aria-label={`Rename ${s.name}`} value={renamingSub!.name} maxLength={60} onChange={(e) => setRenamingSub({ id: s.id, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === "Escape" && setRenamingSub(null)} />
                        <button type="submit" className="btn-primary min-h-0 h-9 px-3 text-sm" disabled={busy}>Save</button>
                        <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenamingSub(null)}>Cancel</button>
                      </form>
                    ) : (
                      <>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="truncate font-medium text-gray-900">{s.name}</span>
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600" title="Category">{nameOf(s.categoryId)}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenamingSub({ id: s.id, name: s.name })} aria-label={`Edit ${s.name}`}>✏️ Edit</button>
                          <button type="button" className="btn-secondary min-h-0 h-9 border-red-300 px-3 text-sm text-red-600 hover:bg-red-50" onClick={() => askSub(s)} aria-label={`Delete ${s.name}`}>🗑️ Delete</button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Variants of this subcategory (third level) */}
                  <div className="ml-3 mt-2 border-l-2 border-indigo-100 pl-3" aria-label={`Variants of ${s.name}`}>
                    {vs.length > 0 && (
                      <ul className="space-y-1">
                        {vs.map((v) => (
                          <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1">
                            {renamingVariant?.id === v.id ? (
                              <form onSubmit={saveVariantRename} className="flex min-w-0 flex-1 items-center gap-2">
                                <input className="input-sm" aria-label={`Rename ${v.name}`} value={renamingVariant.name} maxLength={60} onChange={(e) => setRenamingVariant({ id: v.id, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === "Escape" && setRenamingVariant(null)} />
                                <button type="submit" className="btn-primary min-h-0 h-8 px-3 text-sm" disabled={busy}>Save</button>
                                <button type="button" className="btn-secondary min-h-0 h-8 px-3 text-sm" onClick={() => setRenamingVariant(null)}>Cancel</button>
                              </form>
                            ) : (
                              <>
                                <span className="min-w-0 truncate text-sm text-gray-800">{v.name}</span>
                                <span className="flex shrink-0 items-center gap-1">
                                  <button type="button" className="btn-secondary min-h-0 h-8 px-2.5 text-xs" onClick={() => setRenamingVariant({ id: v.id, name: v.name })} aria-label={`Edit variant ${v.name}`}>✏️ Edit</button>
                                  <button type="button" className="btn-secondary min-h-0 h-8 border-red-300 px-2.5 text-xs text-red-600 hover:bg-red-50" onClick={() => askVariant(v)} aria-label={`Delete variant ${v.name}`}>🗑️ Delete</button>
                                </span>
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {addingVariantFor === s.id ? (
                      <form onSubmit={addVariant} className="mt-2 flex gap-2" aria-label={`Add variant to ${s.name}`}>
                        <input className="input-sm" placeholder="e.g. Index 1.60" aria-label={`New variant name for ${s.name}`} value={newVariant} maxLength={60} onChange={(e) => setNewVariant(e.target.value)} autoFocus />
                        <button type="submit" className="btn-primary min-h-0 h-9 shrink-0 px-3 text-sm" disabled={busy}>Add</button>
                        <button type="button" className="btn-secondary min-h-0 h-9 shrink-0 px-3 text-sm" onClick={() => { setAddingVariantFor(null); setNewVariant(""); }}>Close</button>
                      </form>
                    ) : (
                      <button type="button" className="mt-1.5 text-sm font-medium text-indigo-600 hover:underline" onClick={() => { setAddingVariantFor(s.id); setNewVariant(""); }}>
                        + Add Variant{vs.length === 0 ? " (e.g. Index 1.60)" : ""}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {deletingCat && (
        <ConfirmDialog
          title="Delete category?"
          message={deleteMsg}
          busy={busy}
          onConfirm={() => run(() => api(`/api/categories/${deletingCat.id}`, { method: "DELETE" }), `Deleted ${deletingCat.name}`, () => setDeletingCat(null))}
          onCancel={() => setDeletingCat(null)}
        />
      )}
      {deletingVariant && (
        <ConfirmDialog
          title="Delete variant?"
          message={deleteMsg}
          busy={busy}
          onConfirm={() => run(() => api(`/api/variants/${deletingVariant.id}`, { method: "DELETE" }), `Deleted ${deletingVariant.name}`, () => setDeletingVariant(null))}
          onCancel={() => setDeletingVariant(null)}
        />
      )}
      {deletingSub && (
        <ConfirmDialog
          title="Delete subcategory?"
          message={deleteMsg}
          busy={busy}
          onConfirm={() => run(() => api(`/api/subcategories/${deletingSub.id}`, { method: "DELETE" }), `Deleted ${deletingSub.name}`, () => setDeletingSub(null))}
          onCancel={() => setDeletingSub(null)}
        />
      )}
    </div>
  );
}
