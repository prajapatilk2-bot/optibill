"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Category, StockItem } from "@/lib/types";
import { ConfirmDialog, EmptyState, Spinner } from "@/components/ui";
import { categoryDeleteMessage, subCategoryDeleteMessage, variantDeleteMessage, type CategoryUsage } from "@/lib/categoryDeleteMessage";
import { useToast } from "@/components/Toast";
import { BulkBar, HeaderCheck, RowCheck, bulkDeleteRequest, useBulk } from "@/components/Bulk";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";

type Named = { id: number; name: string };

/**
 * Settings → Categories: one nested tree, three levels (Category → Subcategory → Variant, e.g. Lens → Progressive → Index 1.60).
 * Every category is a collapsible section holding only its own subcategories (with "+ Add Subcategory" inside it), and every
 * subcategory holds only its own variants (with "+ Add Variant" inside it). Rename in place and delete work at every level.
 */
export default function CategoriesPanel() {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [busy, setBusy] = useState(false);
  const canBulk = hasPermission(useUser(), "delete_stock");
  const bulk = useBulk(); // ids are "c:<id>" (category), "s:<id>" (subcategory), "v:<id>" (variant)
  const seen = useRef(false);
  const known = useRef<Set<number>>(new Set());

  // section 1
  const [addingCat, setAddingCat] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [deletingCat, setDeletingCat] = useState<Category | null>(null);
  // subcategories (inside their category)
  const [addingSubFor, setAddingSubFor] = useState<number | null>(null);
  const [newSub, setNewSub] = useState("");
  const [deletingSub, setDeletingSub] = useState<Named | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set()); // the expanded categories
  const [renamingSub, setRenamingSub] = useState<{ id: number; name: string } | null>(null);
  // variants (the third level, shown under their subcategory)
  const [subOpen, setSubOpen] = useState<Set<number>>(new Set()); // the expanded subcategories (their variants are shown)
  const [addingVariantFor, setAddingVariantFor] = useState<number | null>(null);
  const [newVariant, setNewVariant] = useState("");
  const [renamingVariant, setRenamingVariant] = useState<{ id: number; name: string } | null>(null);
  const [deletingVariant, setDeletingVariant] = useState<{ id: number; name: string } | null>(null);
  const [deleteMsg, setDeleteMsg] = useState(""); // the warning shown in the delete confirmation

  const load = useCallback(async () => {
    try {
      const [c, st] = await Promise.all([api<Category[]>("/api/categories"), api<StockItem[]>("/api/stock").catch(() => [] as StockItem[])]);
      setCategories(c);
      setStock(st);
      // the first time: everything open when the list is short, all collapsed when it is long (the user's own toggles are kept)
      // (a category added later opens at once, so its first subcategory can be added)
      setOpen((cur) => {
        const first = !seen.current;
        seen.current = true;
        const next = new Set(cur);
        for (const x of c) if (!known.current.has(x.id) && (!first || c.length <= 4)) next.add(x.id);
        known.current = new Set(c.map((x) => x.id));
        return next;
      });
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
    if (addingSubFor === null) return;
    if (!name) return toast.error("Enter a subcategory name");
    const categoryId = addingSubFor;
    run(() => api("/api/subcategories", { method: "POST", json: { categoryId, name } }), `Added ${name}`, () => setNewSub("")); // the form stays open, for the next one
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
  const subsOf = (c: Category) => c.subCategories ?? [];
  const toggleSub = (id: number) => setSubOpen((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggle = (id: number) => setOpen((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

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
  async function askSub(sub: Named) {
    try {
      setDeleteMsg(subCategoryDeleteMessage(await api<CategoryUsage>(`/api/subcategories/${sub.id}/usage`)));
      setDeletingSub(sub);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div>
      <section aria-label="Categories" className="card p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-gray-900">Categories</h2>
        {canBulk && categories.length > 0 && (
          <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-xs text-gray-600">
            <HeaderCheck bulk={bulk} ids={categories.flatMap((c) => [`c:${c.id}`, ...(open.has(c.id) ? subsOf(c).flatMap((s) => [`s:${s.id}`, ...(subOpen.has(s.id) ? s.variants ?? [] : []).map((v) => `v:${v.id}`)]) : [])])} />
            Select all on this page
          </label>
        )}
        <p className="mt-0.5 text-xs text-gray-500">Category → Subcategory → Variant. Open a category to see and add its subcategories; add variants under a subcategory.</p>

        {categories.length === 0 && !addingCat && <EmptyState icon="🏷️" title="No categories yet" hint="Add one, e.g. Frame, Lens or Sunglasses." />}

        <ul className="mt-3 space-y-3">
          {categories.map((c) => {
            const subsList = subsOf(c);
            const n = subsList.length;
            const isOpen = open.has(c.id);
            const editing = renaming?.id === c.id;
            return (
              <li key={c.id} className="group rounded-lg border border-gray-200" aria-label={`Category ${c.name}`}>
                {/* ── category row ── */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-lg bg-gray-50 px-3 py-2">
                  {editing ? (
                    <form onSubmit={saveRename} className="flex min-w-0 flex-1 items-center gap-2">
                      <input className="input-sm" aria-label={`Rename ${c.name}`} value={renaming!.name} maxLength={60} onChange={(e) => setRenaming({ id: c.id, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === "Escape" && setRenaming(null)} />
                      <button type="submit" className="btn-primary min-h-0 h-9 px-3 text-sm" disabled={busy}>Save</button>
                      <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenaming(null)}>Cancel</button>
                    </form>
                  ) : (
                    <>
                      {canBulk && <RowCheck bulk={bulk} id={`c:${c.id}`} label={`category ${c.name}`} />}
                      <button type="button" className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left" onClick={() => toggle(c.id)} aria-expanded={isOpen} aria-label={`${isOpen ? "Collapse" : "Expand"} ${c.name}`}>
                        <span aria-hidden className={`text-xs text-gray-500 transition-transform ${isOpen ? "rotate-90" : ""}`}>▶</span>
                        <span aria-hidden>📂</span>
                        <span className="truncate font-semibold text-gray-900">{c.name}</span>
                        <span className="shrink-0 text-xs text-gray-500">{n} subcategor{n === 1 ? "y" : "ies"}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenaming({ id: c.id, name: c.name })} aria-label={`Edit ${c.name}`}>✏️ Edit</button>
                        <button type="button" className="btn-secondary min-h-0 h-9 border-red-300 px-3 text-sm text-red-600 hover:bg-red-50" onClick={() => askCategory(c)} aria-label={`Delete ${c.name}`}>🗑️ Delete</button>
                      </div>
                    </>
                  )}
                </div>

                {isOpen && (
                  <div className="px-3 pb-3 pt-2">
                    {/* ── this category's subcategories, each with its variants ── */}
                    {n > 0 && (
                      <ul className="ml-2 space-y-2 border-l-2 border-gray-200 pl-3 sm:ml-4">
                        {subsList.map((sub) => {
                          const vs = sub.variants ?? [];
                          const subIsOpen = subOpen.has(sub.id);
                          const editingSub = renamingSub?.id === sub.id;
                          return (
                            <li key={sub.id} className="group" aria-label={`Subcategory ${sub.name}`}>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                {editingSub ? (
                                  <form onSubmit={saveSubRename} className="flex min-w-0 flex-1 items-center gap-2">
                                    <input className="input-sm" aria-label={`Rename ${sub.name}`} value={renamingSub!.name} maxLength={60} onChange={(e) => setRenamingSub({ id: sub.id, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === "Escape" && setRenamingSub(null)} />
                                    <button type="submit" className="btn-primary min-h-0 h-9 px-3 text-sm" disabled={busy}>Save</button>
                                    <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenamingSub(null)}>Cancel</button>
                                  </form>
                                ) : (
                                  <>
                                    <span className="flex min-w-0 items-center gap-1.5 truncate font-medium text-gray-900">
                                      {canBulk && <RowCheck bulk={bulk} id={`s:${sub.id}`} label={`subcategory ${sub.name}`} />}
                                      <button type="button" className="flex min-h-[32px] min-w-[24px] items-center justify-center text-xs text-gray-500 hover:text-indigo-700" onClick={() => toggleSub(sub.id)} aria-expanded={subIsOpen} aria-label={`${subIsOpen ? "Collapse" : "Expand"} ${sub.name}`}>{subIsOpen ? "▼" : "▶"}</button>
                                      <button type="button" className="min-w-0 truncate text-left" onClick={() => toggleSub(sub.id)} tabIndex={-1}>{sub.name}</button>
                                      <span className="shrink-0 text-xs font-normal text-gray-500">· {vs.length} variant{vs.length === 1 ? "" : "s"}</span>
                                    </span>
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => setRenamingSub({ id: sub.id, name: sub.name })} aria-label={`Edit ${sub.name}`} title="Edit">✏️</button>
                                      <button type="button" className="btn-secondary min-h-0 h-9 border-red-300 px-3 text-sm text-red-600 hover:bg-red-50" onClick={() => askSub(sub)} aria-label={`Delete ${sub.name}`} title="Delete">🗑️</button>
                                    </div>
                                  </>
                                )}
                              </div>

                              {/* ── this subcategory's variants ── */}
                              {subIsOpen && <div className="ml-6 mt-1.5 border-l-2 border-indigo-100 pl-3" aria-label={`Variants of ${sub.name}`}>
                                {vs.length > 0 && (
                                  <ul className="space-y-1">
                                    {vs.map((v) => (
                                      <li key={v.id} className="group flex flex-wrap items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1">
                                        {renamingVariant?.id === v.id ? (
                                          <form onSubmit={saveVariantRename} className="flex min-w-0 flex-1 items-center gap-2">
                                            <input className="input-sm" aria-label={`Rename ${v.name}`} value={renamingVariant.name} maxLength={60} onChange={(e) => setRenamingVariant({ id: v.id, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === "Escape" && setRenamingVariant(null)} />
                                            <button type="submit" className="btn-primary min-h-0 h-8 px-3 text-sm" disabled={busy}>Save</button>
                                            <button type="button" className="btn-secondary min-h-0 h-8 px-3 text-sm" onClick={() => setRenamingVariant(null)}>Cancel</button>
                                          </form>
                                        ) : (
                                          <>
                                            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm text-gray-800">
                                              {canBulk && <RowCheck bulk={bulk} id={`v:${v.id}`} label={`variant ${v.name}`} />}
                                              <span aria-hidden className="text-gray-400">└─</span>
                                              {v.name}
                                            </span>
                                            <span className="flex shrink-0 items-center gap-1">
                                              <button type="button" className="btn-secondary min-h-0 h-8 px-2.5 text-xs" onClick={() => setRenamingVariant({ id: v.id, name: v.name })} aria-label={`Edit variant ${v.name}`} title="Edit">✏️</button>
                                              <button type="button" className="btn-secondary min-h-0 h-8 border-red-300 px-2.5 text-xs text-red-600 hover:bg-red-50" onClick={() => askVariant(v)} aria-label={`Delete variant ${v.name}`} title="Delete">🗑️</button>
                                            </span>
                                          </>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {addingVariantFor === sub.id ? (
                                  <form onSubmit={addVariant} className="mt-2 flex gap-2" aria-label={`Add variant to ${sub.name}`}>
                                    <input className="input-sm" placeholder={`Add variant under ${sub.name}`} aria-label={`New variant name for ${sub.name}`} value={newVariant} maxLength={60} onChange={(e) => setNewVariant(e.target.value)} autoFocus />
                                    <button type="submit" className="btn-primary min-h-0 h-9 shrink-0 px-3 text-sm" disabled={busy}>+ Add</button>
                                    <button type="button" className="btn-secondary min-h-0 h-9 shrink-0 px-3 text-sm" onClick={() => { setAddingVariantFor(null); setNewVariant(""); }}>Close</button>
                                  </form>
                                ) : (
                                  <button type="button" className="mt-1 min-h-[32px] text-sm font-medium text-indigo-600 hover:underline" onClick={() => { setAddingVariantFor(sub.id); setNewVariant(""); }}>
                                    + Add Variant{vs.length === 0 ? " (e.g. Index 1.60)" : ""}
                                  </button>
                                )}
                              </div>}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {/* ── add a subcategory to THIS category ── */}
                    {addingSubFor === c.id ? (
                      <form onSubmit={addSubcategory} className="ml-2 mt-2 flex gap-2 sm:ml-4" aria-label={`Add subcategory to ${c.name}`}>
                        <input className="input-sm" placeholder="e.g. Metal Frames" aria-label={`New subcategory name for ${c.name}`} value={newSub} maxLength={60} onChange={(e) => setNewSub(e.target.value)} autoFocus />
                        <button type="submit" className="btn-primary min-h-0 h-9 shrink-0 px-3 text-sm" disabled={busy}>Add</button>
                        <button type="button" className="btn-secondary min-h-0 h-9 shrink-0 px-3 text-sm" onClick={() => { setAddingSubFor(null); setNewSub(""); }}>Close</button>
                      </form>
                    ) : (
                      <button type="button" className="ml-2 mt-2 min-h-[36px] text-sm font-semibold text-indigo-600 hover:underline sm:ml-4" onClick={() => { setAddingSubFor(c.id); setNewSub(""); }} aria-label={`Add subcategory to ${c.name}`}>
                        + Add Subcategory
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {/* ── add a category ── */}
        {addingCat ? (
          <form onSubmit={addCategory} className="mt-3 flex gap-2 rounded-lg bg-gray-50 p-3">
            <input className="input-sm" placeholder="Category name" aria-label="New category name" value={newCat} maxLength={60} onChange={(e) => setNewCat(e.target.value)} autoFocus />
            <button type="submit" className="btn-primary min-h-0 h-10 shrink-0 px-4 text-sm" disabled={busy}>Add</button>
            <button type="button" className="btn-secondary min-h-0 h-10 shrink-0 px-3 text-sm" onClick={() => setAddingCat(false)}>Cancel</button>
          </form>
        ) : (
          <button type="button" className="btn-primary mt-3" onClick={() => setAddingCat(true)} aria-expanded={addingCat}>
            + Add Category
          </button>
        )}
      </section>

      {canBulk && (
        <BulkBar
          bulk={bulk}
          noun="item"
          note="Deleting a category also removes its subcategories and variants."
          onDelete={async (ids) => {
            const of = (p: string) => ids.filter((i) => i.startsWith(p)).map((i) => i.slice(2));
            let deleted = 0;
            const failed: string[] = [];
            // variants first, then subcategories, then categories (so a category and its children can be ticked together)
            for (const [prefix, url] of [["v:", "/api/variants/bulk"], ["s:", "/api/subcategories/bulk"], ["c:", "/api/categories/bulk"]] as const) {
              const list = of(prefix);
              if (list.length === 0) continue;
              const r = await bulkDeleteRequest(url, list);
              deleted += r.deleted;
              failed.push(...(r.failed ?? []).map((f) => f.reason));
            }
            if (failed.length) toast.error(`${failed.length} could not be deleted: ${failed[0]}`);
            if (deleted > 0) toast.success(`${deleted} deleted`);
            await load();
          }}
        />
      )}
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
