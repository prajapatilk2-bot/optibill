"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Category } from "@/lib/types";
import { ConfirmDialog, EmptyState, Modal, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import CategoryStock from "@/components/CategoryStock";

export default function CategoriesPage() {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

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

  const filtered = useMemo(
    () => (categories ?? []).filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase())),
    [categories, search]
  );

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

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/categories/${deleting.id}`, { method: "DELETE" });
      toast.success("Category deleted");
      setDeleting(null);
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
        <SearchInput value={search} onChange={setSearch} placeholder="Search categories" />
      </div>

      {categories === null ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="🏷️"
            title={search ? "No categories match your search" : "No categories yet"}
            hint={search ? undefined : "Categories group the items on a bill (Lens, Frame…)."}
            action={!search && <button className="btn-primary" onClick={() => openForm("new")}>+ Add Category</button>}
          />
        </div>
      ) : (
        <ul className="card divide-y divide-gray-100">
          {filtered.map((c) => (
            <li key={c.id} className="px-4 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-gray-800">{c.name}</span>
                <div className="flex">
                  <button className="btn-icon" onClick={() => openForm(c)} aria-label={`Edit ${c.name}`}>
                    ✏️
                  </button>
                  <button className="btn-icon" onClick={() => setDeleting(c)} aria-label={`Delete ${c.name}`}>
                    🗑️
                  </button>
                </div>
              </div>
              <CategoryStock
                category={c}
                onChange={(updated) => setCategories((list) => (list ? list.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) : list))}
              />
            </li>
          ))}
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

      {deleting && (
        <ConfirmDialog
          title="Delete category?"
          message={`"${deleting.name}" will be removed. Past bills keep showing this category name.`}
          busy={busy}
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
