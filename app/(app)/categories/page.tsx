"use client";

import { categoryDeleteMessage, subCategoryDeleteMessage, type CategoryUsage } from "@/lib/categoryDeleteMessage";
import { useUser } from "@/components/SessionContext";
import { canEditRecords } from "@/lib/roles";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Category, SubCategory } from "@/lib/types";
import { ConfirmDialog, EmptyState, Modal, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

type SubEdit = { category: Category; sub: SubCategory | null }; // sub = null -> adding

export default function CategoriesPage() {
  const canDelete = canEditRecords(useUser().role); // Super Admin and Manager (the server enforces it too)
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [subEdit, setSubEdit] = useState<SubEdit | null>(null);
  const [subDelete, setSubDelete] = useState<SubCategory | null>(null);
  const [deleteMsg, setDeleteMsg] = useState(""); // the warning shown in the delete confirmation
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [quickSub, setQuickSub] = useState<Record<number, string>>({}); // the "add subcategory" box under each category

  const load = useCallback(async () => {
    try {
      setCategories(await api<Category[]>("/api/categories"));
    } catch (e) {
      toast.error((e as Error).message);
      setCategories([]);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (categories ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || (c.subCategories ?? []).some((s) => s.name.toLowerCase().includes(q)));
  }, [categories, search]);

  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ---------------- categories
  function openForm(c: Category | "new") {
    setEditing(c);
    setName(c === "new" ? "" : c.name);
    setFormError("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setFormError("Name is required");
    setBusy(true);
    setFormError("");
    try {
      if (editing === "new") {
        await api("/api/categories", { method: "POST", json: { name } });
        toast.success("Category added");
      } else if (editing) {
        await api(`/api/categories/${editing.id}`, { method: "PUT", json: { name } });
        toast.success("Category updated");
      }
      setEditing(null);
      await load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Ask the server what the category / subcategory is used by, then confirm with the right warning
  async function askDelete(c: Category) {
    try {
      setDeleteMsg(categoryDeleteMessage(await api<CategoryUsage>(`/api/categories/${c.id}/usage`)));
      setDeleting(c);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function askDeleteSub(sub: SubCategory) {
    try {
      setDeleteMsg(subCategoryDeleteMessage(await api<CategoryUsage>(`/api/subcategories/${sub.id}/usage`)));
      setSubDelete(sub);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/categories/${deleting.id}`, { method: "DELETE" });
      toast.success("Category deleted (past bills keep their history)");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // ---------------- subcategories
  async function addQuickSub(c: Category) {
    const n = (quickSub[c.id] ?? "").trim();
    if (!n) return toast.error("Enter a subcategory name");
    setBusy(true);
    try {
      await api(`/api/categories/${c.id}/subcategories`, { method: "POST", json: { name: n } });
      setQuickSub((q) => ({ ...q, [c.id]: "" }));
      toast.success(`Added ${n}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveSub(e: React.FormEvent) {
    e.preventDefault();
    if (!subEdit) return;
    if (!name.trim()) return setFormError("Name is required");
    setBusy(true);
    setFormError("");
    try {
      await api(`/api/subcategories/${subEdit.sub!.id}`, { method: "PUT", json: { name } });
      toast.success("Subcategory updated");
      setSubEdit(null);
      await load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeSub() {
    if (!subDelete) return;
    setBusy(true);
    try {
      await api(`/api/subcategories/${subDelete.id}`, { method: "DELETE" });
      toast.success("Subcategory deleted");
      setSubDelete(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Categories">
        <button className="btn-primary" onClick={() => openForm("new")}>
          + Add Category
        </button>
      </PageHeader>

      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search categories or subcategories" />
      </div>

      {categories === null ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="🏷️"
            title={search ? "Nothing matches your search" : "No categories yet"}
            hint={search ? undefined : "Categories (and optional subcategories) group the items on a bill — they stay internal and never show on the customer's bill."}
            action={!search && <button className="btn-primary" onClick={() => openForm("new")}>+ Add Category</button>}
          />
        </div>
      ) : (
        <ul className="card divide-y divide-gray-100">
          {filtered.map((c) => {
            const subs = c.subCategories ?? [];
            // searching for a subcategory opens its category
            const open = expanded.has(c.id) || (!!search.trim() && subs.some((s) => s.name.toLowerCase().includes(search.trim().toLowerCase())));
            return (
              <li key={c.id}>
                <div className="flex items-center justify-between gap-2 px-2 py-2 sm:px-4">
                  <button
                    type="button"
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-left"
                    aria-expanded={open}
                    aria-label={`${open ? "Collapse" : "Expand"} ${c.name}`}
                    onClick={() => toggle(c.id)}
                  >
                    <span className={`inline-block w-5 text-center text-gray-400 transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-gray-800">{c.name}</span>
                      <span className="block text-xs text-gray-500">
                        {subs.length} subcategor{subs.length === 1 ? "y" : "ies"} · Created {formatDate(c.createdAt)}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center">
                    <button
                      className="btn-secondary mr-1 min-h-0 h-9 px-3 text-sm"
                      onClick={() => {
                        // open the row and put the cursor in its "new subcategory" box
                        setExpanded((prev) => new Set(prev).add(c.id));
                        setTimeout(() => (document.getElementById(`sub-name-${c.id}`) as HTMLInputElement | null)?.focus(), 50);
                      }}
                    >
                      + Add Subcategory
                    </button>
                    <button className="btn-icon" onClick={() => openForm(c)} aria-label={`Edit ${c.name}`}>
                      ✏️
                    </button>
                    {canDelete && (
                      <button className="btn-icon" onClick={() => askDelete(c)} aria-label={`Delete ${c.name}`}>
                        🗑️
                      </button>
                    )}
                  </div>
                </div>

                {open && (
                  <div className="border-t border-gray-100 bg-gray-50 px-3 py-3 sm:pl-12 sm:pr-4">
                    {subs.length === 0 ? (
                      <p className="mb-2 text-sm text-gray-500">No subcategories yet. Add one below (optional), e.g. Rimless, Half Rim, Full Rim.</p>
                    ) : (
                      <ul className="mb-3 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
                        {subs.map((s) => (
                          <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-1">
                            <span className="truncate text-sm text-gray-800">{s.name}</span>
                            <span className="flex shrink-0">
                              <button
                                className="btn-icon h-10 w-10"
                                aria-label={`Edit ${s.name}`}
                                onClick={() => {
                                  setSubEdit({ category: c, sub: s });
                                  setName(s.name);
                                  setFormError("");
                                }}
                              >
                                ✏️
                              </button>
                              {canDelete && (
                                <button className="btn-icon h-10 w-10" aria-label={`Delete ${s.name}`} onClick={() => askDeleteSub(s)}>
                                  🗑️
                                </button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addQuickSub(c);
                      }}
                    >
                      <input
                        id={`sub-name-${c.id}`}
                        className="input-sm"
                        placeholder={`Add subcategory under ${c.name}`}
                        aria-label={`New subcategory name for ${c.name}`}
                        value={quickSub[c.id] ?? ""}
                        maxLength={60}
                        onChange={(e) => setQuickSub((q) => ({ ...q, [c.id]: e.target.value }))}
                      />
                      <button type="submit" className="btn-primary min-h-0 h-10 shrink-0 px-4 text-sm" disabled={busy}>
                        + Add
                      </button>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <Modal title={editing === "new" ? "Add Category" : "Edit Category"} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <label className="label" htmlFor="cat-name">Category name</label>
            <input id="cat-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {subEdit && (
        <Modal title={`Edit subcategory — ${subEdit.category.name}`} onClose={() => setSubEdit(null)}>
          <form onSubmit={saveSub}>
            <label className="label" htmlFor="sub-name">Subcategory name</label>
            <input id="sub-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
            {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setSubEdit(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete category?"
          message={deleteMsg}
          busy={busy}
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}

      {subDelete && (
        <ConfirmDialog
          title="Delete subcategory?"
          message={deleteMsg}
          busy={busy}
          onConfirm={removeSub}
          onCancel={() => setSubDelete(null)}
        />
      )}
    </>
  );
}
